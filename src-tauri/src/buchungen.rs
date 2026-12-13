//! Buchungen (ANLEITUNG §5, §6.3, §6.4): Anlegen, Ändern, Stornieren und Löschen als Rust-Commands.
//! Jeder Vorgang läuft in EINER Transaktion (CLAUDE.md „Mehrschritt-Vorgänge als Rust-Command mit Transaktion“):
//! Nummer vergeben, ggf. neuen Kunden anlegen, Buchung schreiben, GoBD-Protokoll schreiben, alles oder nichts.
//!
//! VORZEICHEN-REGEL (gilt überall, auch später in Summen, EÜR, Auswertung, Export):
//! `betrag_cent` ist IMMER positiv (Endbetrag brutto). Eine Zeile mit `storno_von_id IS NOT NULL` (Storno-Buchung)
//! zählt in allen Summen NEGATIV, z. B.
//! `SUM(CASE WHEN storno_von_id IS NULL THEN betrag_cent ELSE -betrag_cent END)`.
//!
//! Festgeschriebene Zeiträume (zahlungsdatum <= max(festschreibungen.bis_datum)) sind schreibgeschützt: hier geprüft
//! (verständliche Meldung) und zusätzlich per Trigger (Migration 0004).
//!
//! Löschen (`loeschen`) nur vor der Festschreibung und ohne ausgestellten eigenen Beleg, ein Storno-Paar nur gemeinsam;
//! angehängte Dateien bleiben (nur die Verknüpfung wird gelöst), die Nummer wird nie neu vergeben.
//!
//! Die Kernfunktionen (`anlegen`, `aendern`, `stornieren`, `loeschen`) nehmen eine Verbindung und öffnen selbst die
//! Transaktion, damit die Tests sie ohne Tauri gegen eine migrierte Datenbank im Arbeitsspeicher prüfen können.
//! Die `#[tauri::command]`-Funktionen holen nur die Verbindung aus dem Pool des SQL-Plugins.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::{Connection, SqliteConnection};
use tauri_plugin_sql::DbInstances;

use std::path::Path;

use crate::belege;
use crate::buchungspositionen::{self, BuchungsPosition};
use crate::datenbank::{self, db_fehler};
use crate::kunden;
use crate::liquiditaet;
use crate::nummern;
use crate::papierbelege;
use crate::termine;

/// Eingabe aus der Erfassen-Schublade (src/lib/…). Feldnamen exakt so (snake_case).
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuchungEingabe {
    /// 'einnahme' | 'ausgabe'
    pub typ: String,
    /// 'YYYY-MM-DD', maßgeblich für die EÜR
    pub zahlungsdatum: String,
    pub belegdatum: Option<String>,
    /// > 0, immer positiv (brutto)
    pub betrag_cent: i64,
    /// 0 bis 100
    pub privatanteil_prozent: i64,
    pub kategorie_id: i64,
    /// nur bei Einnahmen
    pub kunde_id: Option<i64>,
    /// nur bei Einnahmen: Name eines neuen Kunden (wird in derselben Transaktion angelegt), schließt kunde_id aus
    pub neuer_kunde: Option<String>,
    /// nur bei Ausgaben: Geschäft als Freitext
    pub lieferant: Option<String>,
    /// 'bar' | 'bank' | 'paypal'
    pub zahlungsart: String,
    pub belegnummer: Option<String>,
    pub beschreibung: String,
    /// heutiges lokales Datum 'YYYY-MM-DD' (Jahr für die Buchungsnummer, siehe nummern::vergeben_fortlaufend)
    pub heute: String,
    /// Belege als absolute Quellpfade (Datei-Drop, Dateiauswahl); werden in derselben Transaktion unverändert
    /// abgelegt (src/belege.rs). Fehlt der Schlüssel, keine.
    #[serde(default)]
    pub belege: Vec<String>,
    /// nur beim Anlegen einer Einnahme: Termin, den sie „ohne eigenen Beleg“ abschließt (termine.rs, §6.5)
    #[serde(default)]
    pub termin_id: Option<i64>,
    /// nur bei Ausgaben: Häkchen „Papierbeleg abgeheftet“ (src/papierbelege.rs, Tabelle `papierbelege`).
    /// None (fehlt) = beim Ändern unverändert, beim Anlegen ohne Vermerk.
    #[serde(default)]
    pub papier: Option<bool>,
    /// nur bei freien Zahlungen ohne eigenen Beleg: Aufteilung in Positionen (src/buchungspositionen.rs, Tabelle
    /// `buchungspositionen`). None (fehlt) = beim Ändern unverändert, beim Anlegen keine; leere Liste = keine bzw.
    /// entfernen; sonst mindestens zwei, Summe genau `betrag_cent`.
    #[serde(default)]
    pub positionen: Option<Vec<BuchungsPosition>>,
    /// nur beim Anlegen: fällige wiederkehrende Zahlung, die damit gebucht wird (Ein- & Ausgänge › Fällig › „Buchen“).
    /// Setzt `wiederkehrend_id` und rückt in derselben Transaktion ihre Fälligkeit weiter (liquiditaet::gebucht_in).
    #[serde(default)]
    pub wiederkehrend: Option<liquiditaet::WiederkehrendBezug>,
    /// „Wiederholen“ (Anlegen und Ändern): aus dieser Buchung eine wiederkehrende Zahlung anlegen oder sie einer
    /// vorhandenen zuordnen – in derselben Transaktion nach dem Speichern (liquiditaet::wiederholen_in).
    #[serde(default)]
    pub wiederholen: Option<liquiditaet::Wiederholen>,
}

/// Antwort an das Frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct BuchungErgebnis {
    /// ID der angelegten bzw. geänderten Buchung (beim Stornieren: der Storno-Buchung)
    pub id: i64,
    /// ihre Nummer, z. B. 2026-0001
    pub nummer: String,
    /// Kunde der Buchung (falls vorhanden)
    pub kunde_id: Option<i64>,
    /// dessen Kundennummer, z. B. K-0012
    pub kunde_nummer: Option<String>,
    /// true, wenn der Kunde in diesem Vorgang neu angelegt wurde (`neuer_kunde`)
    pub kunde_neu: bool,
    /// Anzahl der in diesem Vorgang angelegten Zeilen in `belege`
    pub belege_neu: i64,
    /// nur bei „Wiederholen“: die wiederkehrende Zahlung, zu der die Buchung jetzt gehört
    #[serde(skip_serializing_if = "Option::is_none")]
    pub wiederholen: Option<liquiditaet::WkVerknuepfung>,
}

/* ---------- Prüfen ohne Datenbank ---------- */

/// Geprüfte und bereinigte Eingabe.
#[derive(Debug, Clone)]
struct Geprueft {
    typ: String,
    zahlungsdatum: String,
    belegdatum: Option<String>,
    betrag_cent: i64,
    privatanteil_prozent: i64,
    kategorie_id: i64,
    kunde_id: Option<i64>,
    neuer_kunde: Option<String>,
    lieferant: Option<String>,
    zahlungsart: String,
    belegnummer: Option<String>,
    beschreibung: String,
    jahr_heute: i64,
    belege: Vec<String>,
    termin_id: Option<i64>,
    papier: Option<bool>,
    /// geprüft (buchungspositionen::pruefen): leer = keine
    positionen: Option<Vec<BuchungsPosition>>,
    wiederkehrend: Option<liquiditaet::WiederkehrendBezug>,
    wiederholen: Option<liquiditaet::Wiederholen>,
}

/// Getrimmter Text, leer ⇒ None.
pub(crate) fn text_oder_nichts(t: &Option<String>) -> Option<String> {
    t.as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
}

/// Liest ein Datum 'YYYY-MM-DD' und prüft, ob es den Tag im Kalender gibt. Liefert (Jahr, Monat, Tag).
pub fn datum_lesen(feld: &str, text: &str) -> Result<(i64, u32, u32), String> {
    let fehler = || format!("{feld} „{text}“ ist kein gültiges Datum.");
    let b = text.as_bytes();
    let form_ok = b.len() == 10
        && b[4] == b'-'
        && b[7] == b'-'
        && b.iter()
            .enumerate()
            .all(|(i, c)| i == 4 || i == 7 || c.is_ascii_digit());
    if !form_ok {
        return Err(fehler());
    }
    let jahr: i64 = text[0..4].parse().map_err(|_| fehler())?;
    let monat: u32 = text[5..7].parse().map_err(|_| fehler())?;
    let tag: u32 = text[8..10].parse().map_err(|_| fehler())?;
    let schalt = (jahr % 4 == 0 && jahr % 100 != 0) || jahr % 400 == 0;
    let tage = match monat {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if schalt => 29,
        2 => 28,
        _ => return Err(fehler()),
    };
    if jahr < 1000 || tag < 1 || tag > tage {
        return Err(fehler());
    }
    Ok((jahr, monat, tag))
}

/// 'YYYY-MM-DD' ⇒ 'TT.MM.JJJJ' für Meldungen.
pub(crate) fn datum_de(iso: &str) -> String {
    match datum_lesen("Datum", iso) {
        Ok((j, m, t)) => format!("{t:02}.{m:02}.{j:04}"),
        Err(_) => iso.to_string(),
    }
}

fn pruefen(d: &BuchungEingabe) -> Result<Geprueft, String> {
    if d.typ != "einnahme" && d.typ != "ausgabe" {
        return Err(format!("Unbekannter Typ „{}“.", d.typ));
    }
    let einnahme = d.typ == "einnahme";
    datum_lesen("Zahlungsdatum", &d.zahlungsdatum)?;
    let belegdatum = text_oder_nichts(&d.belegdatum);
    if let Some(b) = &belegdatum {
        datum_lesen("Belegdatum", b)?;
    }
    let (jahr_heute, _, _) = datum_lesen("Heutiges Datum", &d.heute)?;
    if d.betrag_cent <= 0 {
        return Err("Der Betrag muss größer als 0 sein.".into());
    }
    if !(0..=100).contains(&d.privatanteil_prozent) {
        return Err("Der Privatanteil muss zwischen 0 und 100 % liegen.".into());
    }
    if !matches!(d.zahlungsart.as_str(), "bar" | "bank" | "paypal") {
        return Err(format!("Unbekannter Zahlungsweg „{}“.", d.zahlungsart));
    }
    let beschreibung = d.beschreibung.trim().to_string();
    if beschreibung.is_empty() {
        return Err("Bitte eine Beschreibung eingeben.".into());
    }
    let neuer_kunde = text_oder_nichts(&d.neuer_kunde);
    let lieferant = text_oder_nichts(&d.lieferant);
    if einnahme {
        if lieferant.is_some() {
            return Err("Ein Geschäft gibt es nur bei Ausgaben.".into());
        }
        if neuer_kunde.is_some() && d.kunde_id.is_some() {
            return Err(
                "Entweder einen vorhandenen Kunden wählen oder einen neuen anlegen.".into(),
            );
        }
    } else if d.kunde_id.is_some() || neuer_kunde.is_some() {
        return Err("Einen Kunden gibt es nur bei Einnahmen.".into());
    }
    if d.termin_id.is_some() && !einnahme {
        return Err("Ein Termin gehört nur zu einer Einnahme.".into());
    }
    if einnahme && d.papier == Some(true) {
        return Err(
            "„Papierbeleg abgeheftet“ gibt es nur bei Ausgaben – bei Einnahmen heißt es „Papierquittung“.".into(),
        );
    }
    let positionen = match &d.positionen {
        Some(l) => Some(buchungspositionen::pruefen(l, d.betrag_cent)?),
        None => None,
    };
    if let Some(w) = &d.wiederkehrend {
        datum_lesen("Fälligkeit", &w.faellig)?;
        if d.termin_id.is_some() {
            return Err(
                "Eine Buchung gehört entweder zu einem Termin oder zu einer wiederkehrenden Zahlung.".into(),
            );
        }
    }
    if let Some(w) = &d.wiederholen {
        liquiditaet::wiederholen_pruefen(w)?;
        if d.wiederkehrend.is_some() {
            return Err(
                "Eine fällige Zahlung wird gebucht – „Wiederholen“ ist dabei schon festgelegt."
                    .into(),
            );
        }
    }
    Ok(Geprueft {
        typ: d.typ.clone(),
        zahlungsdatum: d.zahlungsdatum.clone(),
        belegdatum,
        betrag_cent: d.betrag_cent,
        privatanteil_prozent: d.privatanteil_prozent,
        kategorie_id: d.kategorie_id,
        kunde_id: d.kunde_id,
        neuer_kunde,
        lieferant,
        zahlungsart: d.zahlungsart.clone(),
        belegnummer: text_oder_nichts(&d.belegnummer),
        beschreibung,
        jahr_heute,
        belege: d.belege.clone(),
        termin_id: d.termin_id,
        papier: d.papier,
        positionen,
        wiederkehrend: d.wiederkehrend.clone(),
        wiederholen: d.wiederholen.clone(),
    })
}

/* ---------- Prüfen mit Datenbank ---------- */

/// Ende des festgeschriebenen Zeitraums (None = nichts festgeschrieben).
pub(crate) async fn festgeschrieben_bis(
    conn: &mut SqliteConnection,
) -> Result<Option<String>, String> {
    sqlx::query_scalar("SELECT max(bis_datum) FROM festschreibungen")
        .fetch_one(conn)
        .await
        .map_err(db_fehler)
}

pub(crate) fn ist_festgeschrieben(bis: &Option<String>, datum: &str) -> bool {
    bis.as_deref().is_some_and(|b| datum <= b)
}

pub(crate) fn festgeschrieben_meldung(bis: &Option<String>) -> String {
    format!(
        "Der Zeitraum bis {} ist festgeschrieben.",
        datum_de(bis.as_deref().unwrap_or_default())
    )
}

/// Kategorie muss existieren, zum Typ passen und darf nicht archiviert sein
/// (außer sie ist schon die Kategorie der Buchung, die geändert wird: `bisher`).
pub(crate) async fn kategorie_pruefen(
    conn: &mut SqliteConnection,
    id: i64,
    typ: &str,
    bisher: Option<i64>,
) -> Result<(), String> {
    let zeile: Option<(String, String, i64)> =
        sqlx::query_as("SELECT name, typ, archiviert FROM kategorien WHERE id = ?")
            .bind(id)
            .fetch_optional(conn)
            .await
            .map_err(db_fehler)?;
    let Some((name, kat_typ, archiviert)) = zeile else {
        return Err("Die gewählte Kategorie gibt es nicht.".into());
    };
    if kat_typ != typ {
        let art = if typ == "einnahme" {
            "Einnahmen"
        } else {
            "Ausgaben"
        };
        return Err(format!("Die Kategorie „{name}“ passt nicht zu {art}."));
    }
    if archiviert != 0 && bisher != Some(id) {
        return Err(format!("Die Kategorie „{name}“ ist archiviert."));
    }
    Ok(())
}

async fn kunden_nummer(conn: &mut SqliteConnection, id: i64) -> Result<Option<String>, String> {
    sqlx::query_scalar("SELECT nummer FROM kunden WHERE id = ?")
        .bind(id)
        .fetch_optional(conn)
        .await
        .map_err(db_fehler)
}

/* ---------- Protokoll und Hilfen ---------- */

/// Ganze Zeile als JSON-Objekt (Spaltennamen als Schlüssel). Die Spalten kommen aus dem Schema selbst, so sind
/// auch Spalten späterer Migrationen im Protokoll. `tabelle` ist immer ein fester Name aus diesem Modul.
pub(crate) async fn zeile_json(
    conn: &mut SqliteConnection,
    tabelle: &str,
    id: i64,
) -> Result<Option<Map<String, Value>>, String> {
    let spalten: Vec<String> =
        sqlx::query_scalar("SELECT name FROM pragma_table_info(?) ORDER BY cid")
            .bind(tabelle)
            .fetch_all(&mut *conn)
            .await
            .map_err(db_fehler)?;
    let felder: Vec<String> = spalten.iter().map(|s| format!("'{s}', \"{s}\"")).collect();
    let sql = format!(
        "SELECT json_object({}) FROM \"{tabelle}\" WHERE id = ?",
        felder.join(", ")
    );
    let text: Option<String> = sqlx::query_scalar(&sql)
        .bind(id)
        .fetch_optional(&mut *conn)
        .await
        .map_err(db_fehler)?;
    match text {
        None => Ok(None),
        Some(t) => match serde_json::from_str(&t) {
            Ok(Value::Object(m)) => Ok(Some(m)),
            _ => Err(format!("{tabelle} {id}: Zeile nicht lesbar.")),
        },
    }
}

/// Eintrag ins GoBD-Protokoll (wie protokollSql in src/lib/queries/protokoll.ts, schluessel NULL).
pub(crate) async fn protokollieren(
    conn: &mut SqliteConnection,
    zeitpunkt: &str,
    tabelle: &str,
    datensatz_id: i64,
    aktion: &str,
    alt: Option<&Map<String, Value>>,
    neu: Option<&Map<String, Value>>,
) -> Result<(), String> {
    let json = |m: Option<&Map<String, Value>>| m.map(|m| Value::Object(m.clone()).to_string());
    sqlx::query(
        "INSERT INTO protokoll (zeitpunkt, tabelle, datensatz_id, aktion, alt_json, neu_json, schluessel)
         VALUES (?, ?, ?, ?, ?, ?, NULL)",
    )
    .bind(zeitpunkt)
    .bind(tabelle)
    .bind(datensatz_id)
    .bind(aktion)
    .bind(json(alt))
    .bind(json(neu))
    .execute(conn)
    .await
    .map_err(db_fehler)?;
    Ok(())
}

/// Kunde der Buchung: vorhandener (muss existieren) oder neu angelegter. (id, nummer, neu?)
async fn kunde_bestimmen(
    conn: &mut SqliteConnection,
    g: &Geprueft,
    zeitpunkt: &str,
) -> Result<(Option<i64>, Option<String>, bool), String> {
    if let Some(name) = &g.neuer_kunde {
        let stamm = kunden::Stammdaten::nur_name(name);
        let (id, nummer) = kunden::anlegen_in(conn, &stamm, g.jahr_heute, zeitpunkt).await?;
        return Ok((Some(id), Some(nummer), true));
    }
    match g.kunde_id {
        None => Ok((None, None, false)),
        Some(id) => match kunden_nummer(conn, id).await? {
            Some(nummer) => Ok((Some(id), Some(nummer), false)),
            None => Err("Den gewählten Kunden gibt es nicht.".into()),
        },
    }
}

fn feld_i64(m: &Map<String, Value>, k: &str) -> Option<i64> {
    m.get(k).and_then(Value::as_i64)
}

fn feld_text(m: &Map<String, Value>, k: &str) -> Option<String> {
    m.get(k).and_then(Value::as_str).map(String::from)
}

/// Führt `arbeit` in einer Transaktion aus: Erfolg ⇒ COMMIT, Fehler ⇒ ROLLBACK (nichts bleibt zurück).
/// BEGIN IMMEDIATE: Die Schreibsperre wird sofort geholt, so kann zwischen dem Lesen des Nummernkreises und dem
/// UPDATE niemand dazwischenschreiben.
pub(crate) async fn in_transaktion<T>(
    conn: &mut SqliteConnection,
    arbeit: impl AsyncFnOnce(&mut SqliteConnection) -> Result<T, String>,
) -> Result<T, String> {
    let mut tx = conn
        .begin_with("BEGIN IMMEDIATE")
        .await
        .map_err(db_fehler)?;
    match arbeit(&mut tx).await {
        Ok(wert) => {
            tx.commit().await.map_err(db_fehler)?;
            Ok(wert)
        }
        Err(e) => {
            let _ = tx.rollback().await;
            Err(e)
        }
    }
}

/* ---------- Anlegen ---------- */

/// Legt eine Buchung an (art 'zahlung'), ggf. mit neuem Kunden und Belegen (abgelegt in `ablage`),
/// und protokolliert alles.
pub async fn anlegen(
    conn: &mut SqliteConnection,
    ablage: &Path,
    daten: &BuchungEingabe,
    zeitpunkt: &str,
) -> Result<BuchungErgebnis, String> {
    let g = pruefen(daten)?;
    belege::in_transaktion_mit_ablage(conn, ablage, async |tx, neue| {
        anlegen_in(tx, ablage, &g, zeitpunkt, neue).await
    })
    .await
}

async fn anlegen_in(
    tx: &mut SqliteConnection,
    ablage: &Path,
    g: &Geprueft,
    zeitpunkt: &str,
    neue_dateien: &mut Vec<String>,
) -> Result<BuchungErgebnis, String> {
    let bis = festgeschrieben_bis(tx).await?;
    if ist_festgeschrieben(&bis, &g.zahlungsdatum) {
        return Err(festgeschrieben_meldung(&bis));
    }
    kategorie_pruefen(tx, g.kategorie_id, &g.typ, None).await?;
    if let Some(t) = g.termin_id {
        termine::abschluss_pruefen(tx, t).await?;
    }
    if let Some(w) = &g.wiederkehrend {
        liquiditaet::buchbar_pruefen(tx, w, &g.typ).await?;
    }
    let (kunde_id, kunde_nummer, kunde_neu) = kunde_bestimmen(tx, g, zeitpunkt).await?;
    let nummer = nummern::vergeben_fortlaufend(tx, "buchung", g.jahr_heute).await?;
    let id = sqlx::query(
        "INSERT INTO buchungen (nummer, typ, zahlungsdatum, belegdatum, betrag_cent, privatanteil_prozent,
           kategorie_id, kunde_id, lieferant, art, zahlungsart, belegnummer, beschreibung, termin_id, wiederkehrend_id,
           erstellt_am, geaendert_am)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'zahlung', ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&nummer)
    .bind(&g.typ)
    .bind(&g.zahlungsdatum)
    .bind(&g.belegdatum)
    .bind(g.betrag_cent)
    .bind(g.privatanteil_prozent)
    .bind(g.kategorie_id)
    .bind(kunde_id)
    .bind(&g.lieferant)
    .bind(&g.zahlungsart)
    .bind(&g.belegnummer)
    .bind(&g.beschreibung)
    .bind(g.termin_id)
    .bind(g.wiederkehrend.as_ref().map(|w| w.id))
    .bind(zeitpunkt)
    .bind(zeitpunkt)
    .execute(&mut *tx)
    .await
    .map_err(db_fehler)?
    .last_insert_rowid();
    // Positionen in derselben Transaktion; sie stehen mit im Protokolleintrag der Buchung
    let positionen = g.positionen.as_deref().unwrap_or_default();
    buchungspositionen::ersetzen_in(tx, id, positionen).await?;
    let mut neu = zeile_json(tx, "buchungen", id).await?;
    if let Some(m) = neu.as_mut().filter(|_| !positionen.is_empty()) {
        m.insert(
            "positionen".into(),
            buchungspositionen::als_json(positionen),
        );
    }
    protokollieren(tx, zeitpunkt, "buchungen", id, "neu", None, neu.as_ref()).await?;
    // Ausgabe mit Papierbeleg im Ordner: Ablagevermerk in derselben Transaktion (eigene Tabelle, eigenes Protokoll)
    if g.papier == Some(true) {
        papierbelege::angleichen_in(tx, id, true, zeitpunkt).await?;
    }
    // Einnahme ohne eigenen Beleg zum Termin: Termin erledigt „ohne Beleg“, sein Entwurf wird verworfen
    if let Some(t) = g.termin_id {
        termine::abschliessen_in(tx, t, true, zeitpunkt).await?;
    }
    // fällige wiederkehrende Zahlung: eine Fälligkeit weiter (nur wenn sie noch fällig ist, sonst alles zurück)
    if let Some(w) = &g.wiederkehrend {
        liquiditaet::gebucht_in(tx, w, id, zeitpunkt).await?;
    }
    // „Wiederholen“: neue wiederkehrende Zahlung aus dieser Buchung bzw. einer vorhandenen zuordnen
    let wiederholen = match &g.wiederholen {
        Some(w) => Some(liquiditaet::wiederholen_in(tx, id, w, zeitpunkt).await?),
        None => None,
    };
    let belege = belege::belege_ablegen(
        tx,
        ablage,
        id,
        &g.zahlungsdatum,
        &g.belege,
        zeitpunkt,
        neue_dateien,
    )
    .await?;
    Ok(BuchungErgebnis {
        id,
        nummer,
        kunde_id,
        kunde_nummer,
        kunde_neu,
        belege_neu: belege.len() as i64,
        wiederholen,
    })
}

/* ---------- Ändern ---------- */

/// Liest eine Buchung und prüft, ob sie als freie Zahlung geändert bzw. storniert werden darf.
async fn aenderbare_buchung(
    tx: &mut SqliteConnection,
    id: i64,
    vorgang: &str,
) -> Result<Map<String, Value>, String> {
    let Some(alt) = zeile_json(tx, "buchungen", id).await? else {
        return Err("Die Buchung gibt es nicht.".into());
    };
    let nummer = feld_text(&alt, "nummer").unwrap_or_default();
    if feld_text(&alt, "art").as_deref() != Some("zahlung") {
        return Err(format!(
            "Die Buchung {nummer} ist eine Abschreibung oder Pauschale und kann nur über ihr Modul {vorgang} werden."
        ));
    }
    if feld_i64(&alt, "storno_von_id").is_some() {
        return Err(format!(
            "Die Buchung {nummer} ist selbst ein Storno und kann nicht {vorgang} werden."
        ));
    }
    if feld_i64(&alt, "rechnung_id").is_some() {
        return Err(format!(
            "Die Buchung {nummer} gehört zu einem Beleg, nur per Storno des Belegs änderbar."
        ));
    }
    let storno: Option<String> =
        sqlx::query_scalar("SELECT nummer FROM buchungen WHERE storno_von_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_fehler)?;
    if let Some(s) = storno {
        return Err(format!(
            "Die Buchung {nummer} ist bereits storniert ({s}) und kann nicht {vorgang} werden."
        ));
    }
    Ok(alt)
}

/// Ändert eine freie Zahlung. Die Nummer bleibt. Protokolliert nur die geänderten Felder;
/// hat sich nichts geändert, wird weder geschrieben noch protokolliert. Neue Belege (`daten.belege`) kommen dazu;
/// ändert sich das Zahlungsdatum, verlängert sich die Frist der vorhandenen Belege (nie kürzer).
pub async fn aendern(
    conn: &mut SqliteConnection,
    ablage: &Path,
    id: i64,
    daten: &BuchungEingabe,
    zeitpunkt: &str,
) -> Result<BuchungErgebnis, String> {
    let g = pruefen(daten)?;
    if g.termin_id.is_some() {
        return Err("Einen Termin verknüpft nur das Erfassen einer neuen Einnahme.".into());
    }
    if g.wiederkehrend.is_some() {
        return Err(
            "Eine wiederkehrende Zahlung verknüpft nur das Erfassen einer neuen Buchung.".into(),
        );
    }
    belege::in_transaktion_mit_ablage(conn, ablage, async |tx, neue| {
        aendern_in(tx, ablage, id, &g, zeitpunkt, neue).await
    })
    .await
}

/// Ändert eine freie Zahlung in der Transaktion des Aufrufers, ohne Dateien (rechnungen.rs: Beleg nachträglich zu
/// einer Einnahme – eine Änderung von Betrag, Kunde usw. läuft über denselben Weg samt Protokoll wie `aendern`).
pub(crate) async fn aendern_ohne_dateien_in(
    tx: &mut SqliteConnection,
    id: i64,
    daten: &BuchungEingabe,
    zeitpunkt: &str,
) -> Result<BuchungErgebnis, String> {
    let g = pruefen(daten)?;
    if g.termin_id.is_some() {
        return Err("Einen Termin verknüpft nur das Erfassen einer neuen Einnahme.".into());
    }
    if g.wiederkehrend.is_some() {
        return Err(
            "Eine wiederkehrende Zahlung verknüpft nur das Erfassen einer neuen Buchung.".into(),
        );
    }
    if g.wiederholen.is_some() {
        return Err("„Wiederholen“ gibt es hier nicht.".into());
    }
    if !g.belege.is_empty() {
        return Err("Dateien gehören hier an den Beleg, nicht an die Buchung.".into());
    }
    if g.positionen.is_some() {
        return Err("Positionen gehören hier an den Beleg, nicht an die Buchung.".into());
    }
    let mut keine = Vec::new();
    aendern_in(tx, Path::new(""), id, &g, zeitpunkt, &mut keine).await
}

async fn aendern_in(
    tx: &mut SqliteConnection,
    ablage: &Path,
    id: i64,
    g: &Geprueft,
    zeitpunkt: &str,
    neue_dateien: &mut Vec<String>,
) -> Result<BuchungErgebnis, String> {
    let alt = aenderbare_buchung(tx, id, "geändert").await?;
    let nummer = feld_text(&alt, "nummer").unwrap_or_default();
    let bis = festgeschrieben_bis(tx).await?;
    let alt_datum = feld_text(&alt, "zahlungsdatum").unwrap_or_default();
    if ist_festgeschrieben(&bis, &alt_datum) || ist_festgeschrieben(&bis, &g.zahlungsdatum) {
        return Err(festgeschrieben_meldung(&bis));
    }
    if feld_i64(&alt, "wiederkehrend_id").is_some()
        && feld_text(&alt, "typ").as_deref() != Some(g.typ.as_str())
    {
        return Err(format!(
            "Die Buchung {nummer} gehört zu einer wiederkehrenden Zahlung – Einnahme/Ausgabe erst nach „Verknüpfung lösen“ ändern."
        ));
    }
    kategorie_pruefen(tx, g.kategorie_id, &g.typ, feld_i64(&alt, "kategorie_id")).await?;
    let (kunde_id, kunde_nummer, kunde_neu) = kunde_bestimmen(tx, g, zeitpunkt).await?;

    let mut neu = Map::new();
    neu.insert("typ".into(), g.typ.clone().into());
    neu.insert("zahlungsdatum".into(), g.zahlungsdatum.clone().into());
    neu.insert("belegdatum".into(), g.belegdatum.clone().into());
    neu.insert("betrag_cent".into(), g.betrag_cent.into());
    neu.insert("privatanteil_prozent".into(), g.privatanteil_prozent.into());
    neu.insert("kategorie_id".into(), g.kategorie_id.into());
    neu.insert("kunde_id".into(), kunde_id.into());
    neu.insert("lieferant".into(), g.lieferant.clone().into());
    neu.insert("zahlungsart".into(), g.zahlungsart.clone().into());
    neu.insert("belegnummer".into(), g.belegnummer.clone().into());
    neu.insert("beschreibung".into(), g.beschreibung.clone().into());

    // wie aenderungen() in protokoll.ts: nur Felder, die sich wirklich geändert haben
    let mut diff_alt = Map::new();
    let mut diff_neu = Map::new();
    for (k, v) in &neu {
        let vorher = alt.get(k).cloned().unwrap_or(Value::Null);
        if &vorher != v {
            diff_alt.insert(k.clone(), vorher);
            diff_neu.insert(k.clone(), v.clone());
        }
    }
    let spalten_geaendert = !diff_neu.is_empty();
    // Positionen: None = unverändert lassen, sonst ersetzen (leer = entfernen); als "positionen" im selben Eintrag
    let alte_positionen = buchungspositionen::lesen(tx, id).await?;
    let neue_positionen = g.positionen.as_ref().filter(|l| **l != alte_positionen);
    if let Some(l) = neue_positionen {
        diff_alt.insert(
            "positionen".into(),
            buchungspositionen::als_json(&alte_positionen),
        );
        diff_neu.insert("positionen".into(), buchungspositionen::als_json(l));
    }
    if !diff_neu.is_empty() {
        sqlx::query(
            "UPDATE buchungen SET typ = ?, zahlungsdatum = ?, belegdatum = ?, betrag_cent = ?,
               privatanteil_prozent = ?, kategorie_id = ?, kunde_id = ?, lieferant = ?, zahlungsart = ?,
               belegnummer = ?, beschreibung = ?, geaendert_am = ?
             WHERE id = ?",
        )
        .bind(&g.typ)
        .bind(&g.zahlungsdatum)
        .bind(&g.belegdatum)
        .bind(g.betrag_cent)
        .bind(g.privatanteil_prozent)
        .bind(g.kategorie_id)
        .bind(kunde_id)
        .bind(&g.lieferant)
        .bind(&g.zahlungsart)
        .bind(&g.belegnummer)
        .bind(&g.beschreibung)
        .bind(zeitpunkt)
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
        match neue_positionen {
            Some(l) => buchungspositionen::ersetzen_in(tx, id, l).await?,
            // unveränderte Positionen müssen weiter zum (evtl. neuen) Betrag passen – nie still anpassen
            None if spalten_geaendert => buchungspositionen::summe_pruefen(tx, id).await?,
            None => {}
        }
        protokollieren(
            tx,
            zeitpunkt,
            "buchungen",
            id,
            "geaendert",
            Some(&diff_alt),
            Some(&diff_neu),
        )
        .await?;
        if diff_neu.contains_key("zahlungsdatum") {
            belege::aufbewahrung_verlaengern(tx, id, &g.zahlungsdatum, zeitpunkt).await?;
        }
    }
    // Ablagevermerk „Papierbeleg abgeheftet“ (kein Buchungsinhalt, eigenes Protokoll); Einnahmen tragen keinen
    let papier = if g.typ == "ausgabe" {
        g.papier
    } else {
        Some(false)
    };
    if let Some(p) = papier {
        papierbelege::angleichen_in(tx, id, p, zeitpunkt).await?;
    }
    let wiederholen = match &g.wiederholen {
        Some(w) => Some(liquiditaet::wiederholen_in(tx, id, w, zeitpunkt).await?),
        None => None,
    };
    let belege = belege::belege_ablegen(
        tx,
        ablage,
        id,
        &g.zahlungsdatum,
        &g.belege,
        zeitpunkt,
        neue_dateien,
    )
    .await?;
    Ok(BuchungErgebnis {
        id,
        nummer,
        kunde_id,
        kunde_nummer,
        kunde_neu,
        belege_neu: belege.len() as i64,
        wiederholen,
    })
}

/* ---------- Stornieren ---------- */

/// Storniert eine freie Zahlung per Gegenbuchung (GoBD: nie löschen). Die Storno-Buchung bekommt eine neue Nummer,
/// denselben (positiven!) Betrag und `storno_von_id`; sie zählt in Summen negativ (siehe Vorzeichen-Regel oben).
/// Zahlungsdatum = das der ursprünglichen Buchung; liegt es im festgeschriebenen Zeitraum, `heute`
/// (Korrektur im offenen Zeitraum).
pub async fn stornieren(
    conn: &mut SqliteConnection,
    id: i64,
    heute: &str,
    zeitpunkt: &str,
) -> Result<BuchungErgebnis, String> {
    let (jahr_heute, _, _) = datum_lesen("Heutiges Datum", heute)?;
    in_transaktion(conn, async |tx| {
        stornieren_in(tx, id, heute, jahr_heute, zeitpunkt).await
    })
    .await
}

async fn stornieren_in(
    tx: &mut SqliteConnection,
    id: i64,
    heute: &str,
    jahr_heute: i64,
    zeitpunkt: &str,
) -> Result<BuchungErgebnis, String> {
    let alt = aenderbare_buchung(tx, id, "storniert").await?;
    let (storno_id, nummer) = gegenbuchung_in(tx, id, &alt, heute, jahr_heute, zeitpunkt).await?;
    let kunde_id = feld_i64(&alt, "kunde_id");
    let kunde_nummer = match kunde_id {
        Some(k) => kunden_nummer(tx, k).await?,
        None => None,
    };
    Ok(BuchungErgebnis {
        id: storno_id,
        nummer,
        kunde_id,
        kunde_nummer,
        kunde_neu: false,
        belege_neu: 0,
        wiederholen: None,
    })
}

/// Gegenbuchung zur Buchung `id` (ganze Zeile `alt`) anlegen und beides protokollieren; liefert (ID, Nummer) der
/// Gegenbuchung. Ob die Buchung storniert werden darf, prüft der Aufrufer: hier `aenderbare_buchung`, bei Zahlungen zu
/// einem Beleg rechnungen.rs (dort nur über den Beleg).
pub(crate) async fn gegenbuchung_in(
    tx: &mut SqliteConnection,
    id: i64,
    alt: &Map<String, Value>,
    heute: &str,
    jahr_heute: i64,
    zeitpunkt: &str,
) -> Result<(i64, String), String> {
    let alt_datum = feld_text(alt, "zahlungsdatum").unwrap_or_default();
    let bis = festgeschrieben_bis(tx).await?;
    let datum = if ist_festgeschrieben(&bis, &alt_datum) {
        heute
    } else {
        alt_datum.as_str()
    };
    if ist_festgeschrieben(&bis, datum) {
        return Err(festgeschrieben_meldung(&bis));
    }
    let nummer = nummern::vergeben_fortlaufend(tx, "buchung", jahr_heute).await?;
    // Übernommen wird alles, was die Wirkung der Buchung bestimmt (auch USt und Anlage), damit sich beide aufheben.
    // Auch wiederkehrend_id: die Liquidität zählt die Gegenbuchung gegen (lib/liquiditaet.ts), die Zahlung selbst bleibt
    // unverändert (ihre Fälligkeit rückt durch ein Storno nicht zurück).
    let storno_id = sqlx::query(
        "INSERT INTO buchungen (nummer, typ, zahlungsdatum, betrag_cent, ust_satz, ust_cent, privatanteil_prozent,
           kategorie_id, kunde_id, lieferant, art, zahlungsart, belegnummer, beschreibung, anlage_id, storno_von_id,
           wiederkehrend_id, erstellt_am, geaendert_am)
         SELECT ?, typ, ?, betrag_cent, ust_satz, ust_cent, privatanteil_prozent,
           kategorie_id, kunde_id, lieferant, art, zahlungsart, nummer, 'Storno von ' || nummer || ': ' || beschreibung,
           anlage_id, id, wiederkehrend_id, ?, ?
         FROM buchungen WHERE id = ?",
    )
    .bind(&nummer)
    .bind(datum)
    .bind(zeitpunkt)
    .bind(zeitpunkt)
    .bind(id)
    .execute(&mut *tx)
    .await
    .map_err(db_fehler)?
    .last_insert_rowid();
    let neu = zeile_json(tx, "buchungen", storno_id).await?;
    protokollieren(
        tx,
        zeitpunkt,
        "buchungen",
        storno_id,
        "neu",
        None,
        neu.as_ref(),
    )
    .await?;
    let mut vermerk = Map::new();
    vermerk.insert("storniert_durch".into(), storno_id.into());
    vermerk.insert("storno_nummer".into(), nummer.clone().into());
    protokollieren(
        tx,
        zeitpunkt,
        "buchungen",
        id,
        "storniert",
        None,
        Some(&vermerk),
    )
    .await?;
    Ok((storno_id, nummer))
}

/* ---------- Löschen ---------- */

/// Was das Löschen einer Buchung umfasst – für den Bestätigungsdialog (`buchung_loeschbar`). Dieselben Prüfungen
/// laufen beim Löschen selbst noch einmal in der Transaktion.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct Loeschbarkeit {
    pub loeschbar: bool,
    /// warum nicht (deutscher Satz für die Oberfläche), None wenn löschbar
    pub grund: Option<String>,
    /// Nummern der Buchungen, die gelöscht werden (Original zuerst, dann die Storno-Buchung)
    pub nummern: Vec<String>,
    /// true: Buchung und ihre Storno-Buchung werden nur gemeinsam gelöscht
    pub storno_paar: bool,
    /// angehängte Dateien: Zeilen und Dateien bleiben, nur die Verknüpfung wird gelöst
    pub dateien: i64,
    /// Beleg-Entwürfe (ohne Nummer), die mit der Zahlung verknüpft waren (entwurf_json.buchung_id): bleiben, ohne Verknüpfung
    pub entwuerfe: i64,
    /// die Buchung hatte einen Termin „ohne Beleg“ abgeschlossen; der Termin bleibt erledigt
    pub termin: bool,
}

/// Antwort von `buchung_loeschen`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct LoeschErgebnis {
    /// gelöschte Buchungsnummern (Original zuerst); sie werden nie neu vergeben
    pub nummern: Vec<String>,
    /// entknüpfte Dateien (bleiben in der Belegablage)
    pub dateien: i64,
    /// Beleg-Entwürfe, deren Verknüpfung zur Zahlung gelöst wurde
    pub entwuerfe: i64,
}

/// Geprüfter Plan: welche Zeilen weg, welche Verweise gelöst werden.
struct Loeschplan {
    /// (ID, ganze Zeile), Original zuerst, ggf. dann seine Storno-Buchung
    zeilen: Vec<(i64, Map<String, Value>)>,
    /// IDs in `belege`, die auf eine der Zeilen verweisen
    dateien: Vec<i64>,
    /// (ID, entwurf_json) der Entwürfe mit `buchung_id` auf eine der Zeilen
    entwuerfe: Vec<(i64, String)>,
    termin: bool,
}

/// Belegart mit Artikel und passendem Pronomen („die Quittung“, „Sie“).
fn beleg_mit_artikel(art: &str) -> (&'static str, &'static str) {
    match art {
        "quittung" => ("die Quittung", "Sie"),
        "rechnung" => ("die Rechnung", "Sie"),
        "gutschrift" => ("die Gutschrift", "Sie"),
        "angebot" => ("das Angebot", "Es"),
        "storno" => ("der Stornobeleg", "Er"),
        _ => ("der Eigenbeleg", "Er"),
    }
}

/// Warum diese Zeile nicht gelöscht werden darf (None = darf). `gewaehlt`: die Buchung, die der Nutzer löschen will
/// (sonst ihr Storno-Partner); `paar`: Original und Storno gehen nur gemeinsam.
async fn loesch_hindernis(
    tx: &mut SqliteConnection,
    id: i64,
    z: &Map<String, Value>,
    bis: &Option<String>,
    gewaehlt: bool,
    paar: bool,
) -> Result<Option<String>, String> {
    let nummer = feld_text(z, "nummer").unwrap_or_default();
    let wer = if gewaehlt {
        if feld_text(z, "typ").as_deref() == Some("einnahme") {
            "dieser Einnahme".to_string()
        } else {
            "dieser Ausgabe".to_string()
        }
    } else if feld_i64(z, "storno_von_id").is_some() {
        format!("der Storno-Buchung {nummer}")
    } else {
        format!("der Buchung {nummer}")
    };
    let folge = if paar {
        ", deshalb auch Buchung und Storno."
    } else {
        " – bitte stornieren."
    };
    if feld_text(z, "art").as_deref() != Some("zahlung") {
        return Ok(Some(format!(
            "Die Buchung {nummer} ist eine Abschreibung oder Pauschale und kann nur über ihr Modul gelöscht werden."
        )));
    }
    let datum = feld_text(z, "zahlungsdatum").unwrap_or_default();
    if feld_i64(z, "festgeschrieben").unwrap_or(0) != 0 || ist_festgeschrieben(bis, &datum) {
        return Ok(Some(match (paar, gewaehlt) {
            (false, _) => {
                "Der Zeitraum ist festgeschrieben – Korrektur nur per Storno.".to_string()
            }
            (true, true) => {
                "Der Zeitraum ist festgeschrieben – Buchung und Storno bleiben erhalten."
                    .to_string()
            }
            (true, false) => {
                let teil = wer.strip_prefix("der ").unwrap_or(&wer);
                format!(
                    "Die {teil} liegt im festgeschriebenen Zeitraum – Buchung und Storno bleiben erhalten."
                )
            }
        }));
    }
    // ausgestellter eigener Beleg: über rechnung_id oder als „verknüpfte Zahlung“ im Entwurf, aus dem er entstand
    let beleg: Option<(String, String)> = sqlx::query_as(
        "SELECT art, nummer FROM rechnungen
          WHERE nummer IS NOT NULL
            AND (id = ? OR (json_valid(entwurf_json) AND json_extract(entwurf_json, '$.buchung_id') = ?))
          ORDER BY id LIMIT 1",
    )
    .bind(feld_i64(z, "rechnung_id"))
    .bind(id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_fehler)?;
    if let Some((art, beleg_nr)) = beleg {
        let (art_text, pronomen) = beleg_mit_artikel(&art);
        let zu = match wer.strip_prefix("der ") {
            Some(rest) => format!("Zur {rest}"),
            None => format!("Zu {wer}"),
        };
        return Ok(Some(format!(
            "{zu} ist {art_text} {} ausgestellt. {pronomen} bleibt erhalten{folge}",
            crate::nummern::nummer_anzeige(&beleg_nr)
        )));
    }
    let anlage: Option<String> = sqlx::query_scalar(
        "SELECT bezeichnung FROM anlagen WHERE id = ? OR buchung_id = ? ORDER BY id LIMIT 1",
    )
    .bind(feld_i64(z, "anlage_id"))
    .bind(id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_fehler)?;
    if let Some(bezeichnung) = anlage {
        return Ok(Some(format!(
            "Die Buchung {nummer} gehört zum Anlagegut „{bezeichnung}“{}",
            if paar {
                " – Buchung und Storno bleiben erhalten."
            } else {
                " – bitte stornieren."
            }
        )));
    }
    Ok(None)
}

/// Prüft, ob die Buchung (samt Storno-Partner) gelöscht werden darf, und sammelt alle Verweise, die gelöst werden.
/// Verweise auf `buchungen` (Fremdschlüssel): `belege.buchung_id` (wird gelöst), `buchungen.storno_von_id` (Paar wird
/// gemeinsam gelöscht, Storno zuerst), `anlagen.buchung_id` (Hindernis). Ohne Fremdschlüssel: `entwurf_json.buchung_id`
/// von Entwürfen (wird gelöst) bzw. ausgestellten Belegen (Hindernis).
async fn loeschplan(tx: &mut SqliteConnection, id: i64) -> Result<Loeschplan, String> {
    let Some(gewaehlt) = zeile_json(tx, "buchungen", id).await? else {
        return Err("Die Buchung gibt es nicht (mehr).".into());
    };
    let storno_von = feld_i64(&gewaehlt, "storno_von_id");
    let partner_id: Option<i64> = match storno_von {
        Some(o) => Some(o),
        None => sqlx::query_scalar("SELECT id FROM buchungen WHERE storno_von_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_fehler)?,
    };
    let partner = match partner_id {
        Some(p) => zeile_json(tx, "buchungen", p).await?.map(|z| (p, z)),
        None => None,
    };
    let paar = partner.is_some();
    let mut zeilen = vec![(id, gewaehlt)];
    if let Some(p) = partner {
        if storno_von.is_some() {
            zeilen.insert(0, p); // Original zuerst
        } else {
            zeilen.push(p);
        }
    }
    let bis = festgeschrieben_bis(tx).await?;
    for (zid, z) in &zeilen {
        if let Some(grund) = loesch_hindernis(tx, *zid, z, &bis, *zid == id, paar).await? {
            return Err(grund);
        }
    }
    let mut dateien = Vec::new();
    let mut entwuerfe = Vec::new();
    let mut termin = false;
    for (zid, z) in &zeilen {
        termin |= feld_i64(z, "termin_id").is_some();
        let ids: Vec<i64> =
            sqlx::query_scalar("SELECT id FROM belege WHERE buchung_id = ? ORDER BY id")
                .bind(zid)
                .fetch_all(&mut *tx)
                .await
                .map_err(db_fehler)?;
        dateien.extend(ids);
        let e: Vec<(i64, String)> = sqlx::query_as(
            "SELECT id, entwurf_json FROM rechnungen
              WHERE nummer IS NULL AND json_valid(entwurf_json)
                AND json_extract(entwurf_json, '$.buchung_id') = ?
              ORDER BY id",
        )
        .bind(zid)
        .fetch_all(&mut *tx)
        .await
        .map_err(db_fehler)?;
        entwuerfe.extend(e);
    }
    Ok(Loeschplan {
        zeilen,
        dateien,
        entwuerfe,
        termin,
    })
}

/// Für den Bestätigungsdialog: Darf gelöscht werden, und was hängt daran? Ändert nichts.
pub async fn loeschbar(conn: &mut SqliteConnection, id: i64) -> Result<Loeschbarkeit, String> {
    Ok(match loeschplan(conn, id).await {
        Ok(p) => Loeschbarkeit {
            loeschbar: true,
            grund: None,
            nummern: p
                .zeilen
                .iter()
                .map(|(_, z)| feld_text(z, "nummer").unwrap_or_default())
                .collect(),
            storno_paar: p.zeilen.len() > 1,
            dateien: p.dateien.len() as i64,
            entwuerfe: p.entwuerfe.len() as i64,
            termin: p.termin,
        },
        Err(grund) => Loeschbarkeit {
            grund: Some(grund),
            ..Loeschbarkeit::default()
        },
    })
}

/// Löscht eine Buchung endgültig – nur vor der Festschreibung und ohne ausgestellten eigenen Beleg; ein Storno-Paar
/// nur gemeinsam. Angehängte Dateien bleiben (Zeile und Datei, GoBD-Aufbewahrung), nur `buchung_id` wird NULL
/// (Migration 0012); Entwürfe verlieren ihre Verknüpfung zur Zahlung. Protokoll: 'geaendert' je gelöstem Verweis,
/// 'geloescht' mit der ganzen Zeile je Buchung. Der Nummernkreis bleibt, wie er ist (Nummern nie wiederverwenden).
pub async fn loeschen(
    conn: &mut SqliteConnection,
    id: i64,
    zeitpunkt: &str,
) -> Result<LoeschErgebnis, String> {
    in_transaktion(conn, async |tx| loeschen_in(tx, id, zeitpunkt).await).await
}

async fn loeschen_in(
    tx: &mut SqliteConnection,
    id: i64,
    zeitpunkt: &str,
) -> Result<LoeschErgebnis, String> {
    let plan = loeschplan(tx, id).await?;
    for beleg in &plan.dateien {
        let alt_id: Option<i64> = sqlx::query_scalar("SELECT buchung_id FROM belege WHERE id = ?")
            .bind(beleg)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_fehler)?;
        sqlx::query("UPDATE belege SET buchung_id = NULL WHERE id = ?")
            .bind(beleg)
            .execute(&mut *tx)
            .await
            .map_err(db_fehler)?;
        let mut alt = Map::new();
        alt.insert("buchung_id".into(), alt_id.into());
        let mut neu = Map::new();
        neu.insert("buchung_id".into(), Value::Null);
        protokollieren(
            tx,
            zeitpunkt,
            "belege",
            *beleg,
            "geaendert",
            Some(&alt),
            Some(&neu),
        )
        .await?;
    }
    for (entwurf, vorher) in &plan.entwuerfe {
        let nachher: String = sqlx::query_scalar("SELECT json_remove(?, '$.buchung_id')")
            .bind(vorher)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_fehler)?;
        sqlx::query(
            "UPDATE rechnungen SET entwurf_json = ?, geaendert_am = ? WHERE id = ? AND nummer IS NULL",
        )
        .bind(&nachher)
        .bind(zeitpunkt)
        .bind(entwurf)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
        let mut alt = Map::new();
        alt.insert("entwurf_json".into(), vorher.clone().into());
        let mut neu = Map::new();
        neu.insert("entwurf_json".into(), nachher.into());
        protokollieren(
            tx,
            zeitpunkt,
            "rechnungen",
            *entwurf,
            "geaendert",
            Some(&alt),
            Some(&neu),
        )
        .await?;
    }
    // Ablagevermerk „Papierbeleg abgeheftet“: mit Protokoll entfernen (Fremdschlüssel auf die Buchung)
    for (zid, _) in &plan.zeilen {
        papierbelege::angleichen_in(tx, *zid, false, zeitpunkt).await?;
    }
    // Storno-Buchung zuerst (sie verweist auf das Original); Positionen gehen mit, im Protokoll unter "positionen"
    for (zid, z) in plan.zeilen.iter().rev() {
        let positionen = buchungspositionen::lesen(tx, *zid).await?;
        let mut alt = z.clone();
        if !positionen.is_empty() {
            sqlx::query("DELETE FROM buchungspositionen WHERE buchung_id = ?")
                .bind(zid)
                .execute(&mut *tx)
                .await
                .map_err(db_fehler)?;
            alt.insert(
                "positionen".into(),
                buchungspositionen::als_json(&positionen),
            );
        }
        sqlx::query("DELETE FROM buchungen WHERE id = ?")
            .bind(zid)
            .execute(&mut *tx)
            .await
            .map_err(db_fehler)?;
        protokollieren(
            tx,
            zeitpunkt,
            "buchungen",
            *zid,
            "geloescht",
            Some(&alt),
            None,
        )
        .await?;
    }
    Ok(LoeschErgebnis {
        nummern: plan
            .zeilen
            .iter()
            .map(|(_, z)| feld_text(z, "nummer").unwrap_or_default())
            .collect(),
        dateien: plan.dateien.len() as i64,
        entwuerfe: plan.entwuerfe.len() as i64,
    })
}

/* ---------- Tauri-Commands (dünne Hüllen) ---------- */

pub(crate) async fn verbindung(
    instanzen: &DbInstances,
) -> Result<sqlx::pool::PoolConnection<sqlx::Sqlite>, String> {
    datenbank::pool(instanzen)
        .await?
        .acquire()
        .await
        .map_err(db_fehler)
}

/// Frontend: `invoke('buchung_anlegen', { daten })`.
#[tauri::command]
pub async fn buchung_anlegen(
    app: tauri::AppHandle,
    instanzen: tauri::State<'_, DbInstances>,
    daten: BuchungEingabe,
) -> Result<BuchungErgebnis, String> {
    let ablage = belege::ablage_ordner(&app)?;
    let mut c = verbindung(&instanzen).await?;
    anlegen(&mut c, &ablage, &daten, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('buchung_aendern', { id, daten })`.
#[tauri::command]
pub async fn buchung_aendern(
    app: tauri::AppHandle,
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    daten: BuchungEingabe,
) -> Result<BuchungErgebnis, String> {
    let ablage = belege::ablage_ordner(&app)?;
    let mut c = verbindung(&instanzen).await?;
    aendern(&mut c, &ablage, id, &daten, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('buchung_stornieren', { id, heute })`.
#[tauri::command]
pub async fn buchung_stornieren(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    heute: String,
) -> Result<BuchungErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    stornieren(&mut c, id, &heute, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('buchung_loeschbar', { id })` – nur lesen (Bestätigungsdialog, Knopf „Löschen“).
#[tauri::command]
pub async fn buchung_loeschbar(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
) -> Result<Loeschbarkeit, String> {
    let mut c = verbindung(&instanzen).await?;
    loeschbar(&mut c, id).await
}

/// Frontend: `invoke('buchung_loeschen', { id })`.
#[tauri::command]
pub async fn buchung_loeschen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
) -> Result<LoeschErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    loeschen(&mut c, id, &datenbank::zeitstempel()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::datenbank::testhilfe::test_db;

    const JETZT: &str = "2026-10-15T08:00:00Z";
    const SPAETER: &str = "2026-10-16T09:30:00Z";

    fn einnahme() -> BuchungEingabe {
        BuchungEingabe {
            typ: "einnahme".into(),
            zahlungsdatum: "2026-10-14".into(),
            belegdatum: None,
            betrag_cent: 12_000,
            privatanteil_prozent: 0,
            kategorie_id: 1,
            kunde_id: None,
            neuer_kunde: None,
            lieferant: None,
            zahlungsart: "bar".into(),
            belegnummer: None,
            beschreibung: " Rasen mähen ".into(),
            heute: "2026-10-15".into(),
            belege: vec![],
            termin_id: None,
            papier: None,
            positionen: None,
            wiederkehrend: None,
            wiederholen: None,
        }
    }

    /// Ablageordner für Tests ohne Belege (wird nie angefasst).
    fn ohne() -> &'static Path {
        Path::new("/kladdy-test-ohne-belegablage")
    }

    fn ausgabe() -> BuchungEingabe {
        BuchungEingabe {
            typ: "ausgabe".into(),
            kategorie_id: 3,
            lieferant: Some(" Aral Tankstelle ".into()),
            belegnummer: Some("  ".into()),
            zahlungsart: "bank".into(),
            beschreibung: "Diesel".into(),
            betrag_cent: 6_543,
            ..einnahme()
        }
    }

    async fn anzahl(c: &mut SqliteConnection, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(c).await.unwrap()
    }

    async fn kreis(c: &mut SqliteConnection, id: &str) -> (i64, i64) {
        sqlx::query_as("SELECT jahr, naechste FROM nummernkreise WHERE id = ?")
            .bind(id)
            .fetch_one(c)
            .await
            .unwrap()
    }

    async fn protokoll(
        c: &mut SqliteConnection,
    ) -> Vec<(String, i64, String, Option<String>, Option<String>)> {
        sqlx::query_as(
            "SELECT tabelle, datensatz_id, aktion, alt_json, neu_json FROM protokoll ORDER BY id",
        )
        .fetch_all(c)
        .await
        .unwrap()
    }

    fn json(t: &Option<String>) -> Value {
        serde_json::from_str(t.as_deref().unwrap()).unwrap()
    }

    fn lauf<F: std::future::Future<Output = ()>>(f: F) {
        tauri::async_runtime::block_on(f);
    }

    #[test]
    fn datum_pruefen() {
        assert_eq!(datum_lesen("D", "2026-02-28"), Ok((2026, 2, 28)));
        assert_eq!(datum_lesen("D", "2024-02-29"), Ok((2024, 2, 29)));
        assert_eq!(datum_lesen("D", "2000-02-29"), Ok((2000, 2, 29)));
        for falsch in [
            "2026-02-29",
            "1900-02-29",
            "2026-13-01",
            "2026-00-10",
            "2026-04-31",
            "2026-1-01",
            "26-01-01",
            "2026/01/01",
            "",
            "2026-01-01 ",
            "0999-01-01",
            "２０２６-01-01",
        ] {
            assert!(datum_lesen("Zahlungsdatum", falsch).is_err(), "{falsch}");
        }
        assert_eq!(
            datum_lesen("Zahlungsdatum", "2026-02-30").unwrap_err(),
            "Zahlungsdatum „2026-02-30“ ist kein gültiges Datum."
        );
        assert_eq!(datum_de("2025-12-31"), "31.12.2025");
    }

    #[test]
    fn anlegen_mit_und_ohne_neuen_kunden() {
        lauf(async {
            let mut c = test_db().await;
            let e1 = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    neuer_kunde: Some("  Anna Schmidt ".into()),
                    ..einnahme()
                },
                JETZT,
            )
            .await
            .unwrap();
            assert_eq!(e1.nummer, "2026-0001");
            assert_eq!(e1.kunde_nummer.as_deref(), Some("K-0001"));
            assert!(e1.kunde_neu);
            let kunde_id = e1.kunde_id.unwrap();

            let e2 = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            assert_eq!(
                e2,
                BuchungErgebnis {
                    id: e2.id,
                    nummer: "2026-0002".into(),
                    kunde_id: None,
                    kunde_nummer: None,
                    kunde_neu: false,
                    belege_neu: 0,
                    wiederholen: None,
                }
            );

            // vorhandener Kunde
            let e3 = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    kunde_id: Some(kunde_id),
                    ..einnahme()
                },
                JETZT,
            )
            .await
            .unwrap();
            assert_eq!(e3.nummer, "2026-0003");
            assert_eq!(e3.kunde_nummer.as_deref(), Some("K-0001"));
            assert!(!e3.kunde_neu);

            let (name, nummer, erstellt): (String, String, String) =
                sqlx::query_as("SELECT name, nummer, erstellt_am FROM kunden WHERE id = ?")
                    .bind(kunde_id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(
                (name.as_str(), nummer.as_str(), erstellt.as_str()),
                ("Anna Schmidt", "K-0001", JETZT)
            );

            let zeile: (String, String, i64, Option<String>, Option<String>, String, String, String, String) =
                sqlx::query_as(
                    "SELECT typ, art, betrag_cent, lieferant, belegnummer, beschreibung, zahlungsart, erstellt_am, geaendert_am
                     FROM buchungen WHERE id = ?",
                )
                .bind(e2.id)
                .fetch_one(&mut c)
                .await
                .unwrap();
            assert_eq!(
                zeile,
                (
                    "ausgabe".into(),
                    "zahlung".into(),
                    6_543,
                    Some("Aral Tankstelle".into()),
                    None,
                    "Diesel".into(),
                    "bank".into(),
                    JETZT.into(),
                    JETZT.into()
                )
            );

            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 4);
            assert_eq!(
                (p[0].0.as_str(), p[0].1, p[0].2.as_str()),
                ("kunden", kunde_id, "neu")
            );
            assert_eq!(
                (p[1].0.as_str(), p[1].1, p[1].2.as_str()),
                ("buchungen", e1.id, "neu")
            );
            assert!(p[1].3.is_none());
            let neu = json(&p[1].4);
            assert_eq!(neu["nummer"], "2026-0001");
            assert_eq!(neu["betrag_cent"], 12_000);
            assert_eq!(neu["kunde_id"], kunde_id);
            assert_eq!(neu["beschreibung"], "Rasen mähen");
            assert_eq!(neu["storno_von_id"], Value::Null);
            assert!(neu.as_object().unwrap().contains_key("geaendert_am"));
            assert_eq!(kreis(&mut c, "buchung").await, (2026, 4));
            assert_eq!(kreis(&mut c, "kunde").await, (0, 2));
        });
    }

    #[test]
    fn buchungsnummer_im_januar_fuer_dezember() {
        lauf(async {
            let mut c = test_db().await;
            let alt = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            assert_eq!(alt.nummer, "2026-0001");
            // Zahlung vom Dezember, erfasst im Januar: Nummer des neuen Jahres
            let jan = BuchungEingabe {
                zahlungsdatum: "2026-12-30".into(),
                heute: "2027-01-05".into(),
                ..einnahme()
            };
            assert_eq!(
                anlegen(&mut c, ohne(), &jan, JETZT).await.unwrap().nummer,
                "2027-0001"
            );
            // falsche Rechneruhr (zurück in 2026): Nummern laufen trotzdem nicht zurück
            assert_eq!(
                anlegen(&mut c, ohne(), &einnahme(), JETZT)
                    .await
                    .unwrap()
                    .nummer,
                "2027-0002"
            );
        });
    }

    #[test]
    fn pruefungen() {
        lauf(async {
            let mut c = test_db().await;
            let faelle: Vec<(BuchungEingabe, &str)> = vec![
                (
                    BuchungEingabe {
                        kategorie_id: 2,
                        ..einnahme()
                    },
                    "passt nicht zu Einnahmen",
                ),
                (
                    BuchungEingabe {
                        kategorie_id: 1,
                        ..ausgabe()
                    },
                    "passt nicht zu Ausgaben",
                ),
                (
                    BuchungEingabe {
                        kategorie_id: 99,
                        ..einnahme()
                    },
                    "gibt es nicht",
                ),
                (
                    BuchungEingabe {
                        kunde_id: Some(1),
                        ..ausgabe()
                    },
                    "nur bei Einnahmen",
                ),
                (
                    BuchungEingabe {
                        neuer_kunde: Some("Bob".into()),
                        ..ausgabe()
                    },
                    "nur bei Einnahmen",
                ),
                (
                    BuchungEingabe {
                        lieferant: Some("Aral".into()),
                        ..einnahme()
                    },
                    "nur bei Ausgaben",
                ),
                (
                    BuchungEingabe {
                        kunde_id: Some(1),
                        neuer_kunde: Some("Bob".into()),
                        ..einnahme()
                    },
                    "Entweder",
                ),
                (
                    BuchungEingabe {
                        kunde_id: Some(42),
                        ..einnahme()
                    },
                    "Kunden gibt es nicht",
                ),
                (
                    BuchungEingabe {
                        betrag_cent: 0,
                        ..einnahme()
                    },
                    "größer als 0",
                ),
                (
                    BuchungEingabe {
                        betrag_cent: -5,
                        ..einnahme()
                    },
                    "größer als 0",
                ),
                (
                    BuchungEingabe {
                        privatanteil_prozent: 101,
                        ..einnahme()
                    },
                    "Privatanteil",
                ),
                (
                    BuchungEingabe {
                        zahlungsdatum: "2026-02-30".into(),
                        ..einnahme()
                    },
                    "kein gültiges Datum",
                ),
                (
                    BuchungEingabe {
                        belegdatum: Some("gestern".into()),
                        ..einnahme()
                    },
                    "Belegdatum",
                ),
                (
                    BuchungEingabe {
                        heute: "".into(),
                        ..einnahme()
                    },
                    "Heutiges Datum",
                ),
                (
                    BuchungEingabe {
                        zahlungsart: "karte".into(),
                        ..einnahme()
                    },
                    "Zahlungsweg",
                ),
                (
                    BuchungEingabe {
                        typ: "umbuchung".into(),
                        ..einnahme()
                    },
                    "Typ",
                ),
                (
                    BuchungEingabe {
                        beschreibung: "   ".into(),
                        ..einnahme()
                    },
                    "Beschreibung",
                ),
            ];
            for (d, teil) in faelle {
                let f = anlegen(&mut c, ohne(), &d, JETZT).await.unwrap_err();
                assert!(f.contains(teil), "„{f}“ enthält nicht „{teil}“");
            }
            // archivierte Kategorie
            sqlx::query("UPDATE kategorien SET archiviert = 1 WHERE id = 4")
                .execute(&mut c)
                .await
                .unwrap();
            let f = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    kategorie_id: 4,
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap_err();
            assert!(f.contains("archiviert"));
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM protokoll").await, 0);
            assert_eq!(kreis(&mut c, "buchung").await, (0, 1));
        });
    }

    #[test]
    fn fehler_mitten_in_der_transaktion_hinterlaesst_nichts() {
        lauf(async {
            let mut c = test_db().await;
            // Kaputtes Muster: Die Buchungsnummer scheitert, NACHDEM der neue Kunde schon angelegt ist.
            sqlx::query("UPDATE nummernkreise SET muster = 'X' WHERE id = 'buchung'")
                .execute(&mut c)
                .await
                .unwrap();
            let d = BuchungEingabe {
                neuer_kunde: Some("Anna Schmidt".into()),
                ..einnahme()
            };
            let f = anlegen(&mut c, ohne(), &d, JETZT).await.unwrap_err();
            assert!(f.contains("Ungültiges Muster"), "{f}");
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM kunden").await, 0);
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM protokoll").await, 0);
            assert_eq!(
                kreis(&mut c, "kunde").await,
                (0, 1),
                "Kundenkreis nicht weitergezählt"
            );
            // danach geht es normal weiter, ohne Lücke
            sqlx::query("UPDATE nummernkreise SET muster = '{JJJJ}-{NNNN}' WHERE id = 'buchung'")
                .execute(&mut c)
                .await
                .unwrap();
            let e = anlegen(&mut c, ohne(), &d, JETZT).await.unwrap();
            assert_eq!(
                (e.nummer.as_str(), e.kunde_nummer.as_deref()),
                ("2026-0001", Some("K-0001"))
            );
        });
    }

    #[test]
    fn festgeschriebener_zeitraum() {
        lauf(async {
            let mut c = test_db().await;
            let alt = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    zahlungsdatum: "2025-12-20".into(),
                    ..einnahme()
                },
                JETZT,
            )
            .await
            .unwrap();
            let offen = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            sqlx::query("INSERT INTO festschreibungen (bis_datum, am) VALUES ('2025-12-31', ?)")
                .bind(JETZT)
                .execute(&mut c)
                .await
                .unwrap();
            let f = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    zahlungsdatum: "2025-12-31".into(),
                    ..einnahme()
                },
                JETZT,
            )
            .await
            .unwrap_err();
            assert_eq!(f, "Der Zeitraum bis 31.12.2025 ist festgeschrieben.");
            // alte Buchung ändern: nein
            let f = aendern(
                &mut c,
                ohne(),
                alt.id,
                &BuchungEingabe {
                    betrag_cent: 1,
                    ..einnahme()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(f.contains("festgeschrieben"), "{f}");
            // offene Buchung in den festgeschriebenen Zeitraum verschieben: nein
            let f = aendern(
                &mut c,
                ohne(),
                offen.id,
                &BuchungEingabe {
                    zahlungsdatum: "2025-06-01".into(),
                    ..einnahme()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(f.contains("festgeschrieben"), "{f}");
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 2);
            assert_eq!(kreis(&mut c, "buchung").await, (2026, 3));
        });
    }

    #[test]
    fn aendern_protokolliert_nur_geaenderte_felder() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            // nichts geändert (nur Leerraum): kein UPDATE, kein Protokoll
            let gleich = BuchungEingabe {
                beschreibung: " Diesel ".into(),
                ..ausgabe()
            };
            let r = aendern(&mut c, ohne(), e.id, &gleich, SPAETER)
                .await
                .unwrap();
            assert_eq!((r.id, r.nummer.as_str()), (e.id, "2026-0001"));
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM protokoll").await, 1);
            let geaendert_am: String = sqlx::query_scalar("SELECT geaendert_am FROM buchungen")
                .fetch_one(&mut c)
                .await
                .unwrap();
            assert_eq!(geaendert_am, JETZT);

            let neu = BuchungEingabe {
                betrag_cent: 7_000,
                lieferant: None,
                belegnummer: Some("R-77".into()),
                ..ausgabe()
            };
            let r = aendern(&mut c, ohne(), e.id, &neu, SPAETER).await.unwrap();
            assert_eq!(r.nummer, "2026-0001", "Nummer bleibt");
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 2);
            assert_eq!(
                (p[1].0.as_str(), p[1].1, p[1].2.as_str()),
                ("buchungen", e.id, "geaendert")
            );
            assert_eq!(
                json(&p[1].3),
                serde_json::json!({"betrag_cent": 6543, "lieferant": "Aral Tankstelle", "belegnummer": null})
            );
            assert_eq!(
                json(&p[1].4),
                serde_json::json!({"betrag_cent": 7000, "lieferant": null, "belegnummer": "R-77"})
            );
            let (betrag, geaendert_am, erstellt_am): (i64, String, String) =
                sqlx::query_as("SELECT betrag_cent, geaendert_am, erstellt_am FROM buchungen")
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(
                (betrag, geaendert_am.as_str(), erstellt_am.as_str()),
                (7_000, SPAETER, JETZT)
            );

            // Umwandeln in eine Einnahme mit neuem Kunden
            let r = aendern(
                &mut c,
                ohne(),
                e.id,
                &BuchungEingabe {
                    neuer_kunde: Some("Bob Bauer".into()),
                    ..einnahme()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert_eq!(r.kunde_nummer.as_deref(), Some("K-0001"));
            assert!(r.kunde_neu);
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 4);
            assert_eq!((p[2].0.as_str(), p[2].2.as_str()), ("kunden", "neu"));
            assert_eq!(json(&p[3].4)["typ"], "einnahme");
            assert_eq!(json(&p[3].4)["kunde_id"], r.kunde_id.unwrap());

            assert!(
                aendern(&mut c, ohne(), 999, &einnahme(), SPAETER)
                    .await
                    .unwrap_err()
                    .contains("gibt es nicht")
            );
        });
    }

    #[test]
    fn archivierte_kategorie_bleibt_beim_aendern_erlaubt() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    kategorie_id: 4,
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            sqlx::query("UPDATE kategorien SET archiviert = 1 WHERE id = 4")
                .execute(&mut c)
                .await
                .unwrap();
            aendern(
                &mut c,
                ohne(),
                e.id,
                &BuchungEingabe {
                    kategorie_id: 4,
                    betrag_cent: 1,
                    ..ausgabe()
                },
                SPAETER,
            )
            .await
            .unwrap();
        });
    }

    #[test]
    fn aendern_verweigert_storno_storniert_und_beleg() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            let s = stornieren(&mut c, e.id, "2026-10-16", SPAETER)
                .await
                .unwrap();
            let f = aendern(&mut c, ohne(), e.id, &einnahme(), SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("bereits storniert (2026-0002)"), "{f}");
            let f = aendern(&mut c, ohne(), s.id, &einnahme(), SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("selbst ein Storno"), "{f}");

            let b = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            sqlx::query(
                "INSERT INTO rechnungen (id, art, nummer, status, erstellt_am, geaendert_am)
                 VALUES (1, 'quittung', 'QU-2026-001', 'bezahlt', ?, ?)",
            )
            .bind(JETZT)
            .bind(JETZT)
            .execute(&mut c)
            .await
            .unwrap();
            sqlx::query("UPDATE buchungen SET rechnung_id = 1 WHERE id = ?")
                .bind(b.id)
                .execute(&mut c)
                .await
                .unwrap();
            let f = aendern(&mut c, ohne(), b.id, &einnahme(), SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("nur per Storno des Belegs änderbar"), "{f}");
            let f = stornieren(&mut c, b.id, "2026-10-16", SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("nur per Storno des Belegs änderbar"), "{f}");

            sqlx::query("UPDATE buchungen SET art = 'afa', zahlungsart = NULL, rechnung_id = NULL WHERE id = ?")
                .bind(b.id)
                .execute(&mut c)
                .await
                .unwrap();
            let f = aendern(&mut c, ohne(), b.id, &einnahme(), SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("Abschreibung oder Pauschale"), "{f}");
        });
    }

    #[test]
    fn stornieren_legt_gegenbuchung_an() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    neuer_kunde: Some("Anna".into()),
                    privatanteil_prozent: 10,
                    ..einnahme()
                },
                JETZT,
            )
            .await
            .unwrap();
            let s = stornieren(&mut c, e.id, "2026-10-16", SPAETER)
                .await
                .unwrap();
            assert_eq!(s.nummer, "2026-0002");
            assert_eq!(
                (s.kunde_id, s.kunde_nummer.as_deref(), s.kunde_neu),
                (e.kunde_id, Some("K-0001"), false)
            );
            let zeile = Value::Object(
                zeile_json(&mut c, "buchungen", s.id)
                    .await
                    .unwrap()
                    .unwrap(),
            );
            for (feld, wert) in [
                ("typ", serde_json::json!("einnahme")),
                ("zahlungsdatum", serde_json::json!("2026-10-14")),
                ("betrag_cent", serde_json::json!(12_000)),
                ("privatanteil_prozent", serde_json::json!(10)),
                ("kategorie_id", serde_json::json!(1)),
                ("kunde_id", serde_json::json!(e.kunde_id)),
                ("zahlungsart", serde_json::json!("bar")),
                ("art", serde_json::json!("zahlung")),
                ("belegnummer", serde_json::json!("2026-0001")),
                (
                    "beschreibung",
                    serde_json::json!("Storno von 2026-0001: Rasen mähen"),
                ),
                ("storno_von_id", serde_json::json!(e.id)),
                ("erstellt_am", serde_json::json!(SPAETER)),
            ] {
                assert_eq!(zeile[feld], wert, "{feld}");
            }
            // Summe nach der Vorzeichen-Regel: hebt sich auf
            let summe = anzahl(
                &mut c,
                "SELECT SUM(CASE WHEN storno_von_id IS NULL THEN betrag_cent ELSE -betrag_cent END) FROM buchungen",
            )
            .await;
            assert_eq!(summe, 0);

            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 4); // kunde neu, buchung neu, storno neu, original storniert
            assert_eq!((p[2].1, p[2].2.as_str()), (s.id, "neu"));
            assert_eq!(json(&p[2].4)["storno_von_id"], e.id);
            assert_eq!(
                (p[3].0.as_str(), p[3].1, p[3].2.as_str()),
                ("buchungen", e.id, "storniert")
            );
            assert!(p[3].3.is_none());
            assert_eq!(
                json(&p[3].4),
                serde_json::json!({"storniert_durch": s.id, "storno_nummer": "2026-0002"})
            );

            // doppelt stornieren, Storno stornieren: nein
            let f = stornieren(&mut c, e.id, "2026-10-16", SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("bereits storniert"), "{f}");
            let f = stornieren(&mut c, s.id, "2026-10-16", SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("selbst ein Storno"), "{f}");
            assert!(
                stornieren(&mut c, 999, "2026-10-16", SPAETER)
                    .await
                    .unwrap_err()
                    .contains("gibt es nicht")
            );
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 2);
            assert_eq!(kreis(&mut c, "buchung").await, (2026, 3));
        });
    }

    #[test]
    fn storno_im_festgeschriebenen_zeitraum_mit_heutigem_datum() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    zahlungsdatum: "2025-12-20".into(),
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            sqlx::query("INSERT INTO festschreibungen (bis_datum, am) VALUES ('2025-12-31', ?)")
                .bind(JETZT)
                .execute(&mut c)
                .await
                .unwrap();
            let s = stornieren(&mut c, e.id, "2026-10-16", SPAETER)
                .await
                .unwrap();
            let datum: String =
                sqlx::query_scalar("SELECT zahlungsdatum FROM buchungen WHERE id = ?")
                    .bind(s.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(datum, "2026-10-16");
            // heute selbst festgeschrieben (sollte nie vorkommen): abgelehnt
            let e2 = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            sqlx::query("INSERT INTO festschreibungen (bis_datum, am) VALUES ('2026-12-31', ?)")
                .bind(JETZT)
                .execute(&mut c)
                .await
                .unwrap();
            assert!(
                stornieren(&mut c, e2.id, "2026-10-16", SPAETER)
                    .await
                    .unwrap_err()
                    .contains("festgeschrieben")
            );
            assert!(
                stornieren(&mut c, e2.id, "16.10.2026", SPAETER)
                    .await
                    .unwrap_err()
                    .contains("kein gültiges Datum")
            );
        });
    }

    #[test]
    fn eingabe_aus_json() {
        // so schickt das Frontend die Daten (fehlende Option-Felder ⇒ None, unbekannte Felder ⇒ Fehler)
        let d: BuchungEingabe = serde_json::from_value(serde_json::json!({
            "typ": "ausgabe", "zahlungsdatum": "2026-10-14", "betrag_cent": 4783, "privatanteil_prozent": 0,
            "kategorie_id": 2, "lieferant": "Bauhaus", "zahlungsart": "bank", "beschreibung": "Erde", "heute": "2026-10-15"
        }))
        .unwrap();
        assert_eq!(d.lieferant.as_deref(), Some("Bauhaus"));
        assert!(d.kunde_id.is_none() && d.belegdatum.is_none() && d.belege.is_empty());
        let mit: BuchungEingabe = serde_json::from_value(serde_json::json!({
            "typ": "ausgabe", "zahlungsdatum": "2026-10-14", "betrag_cent": 4783, "privatanteil_prozent": 0,
            "kategorie_id": 2, "zahlungsart": "bank", "beschreibung": "Erde", "heute": "2026-10-15",
            "belege": ["/Users/x/Downloads/bauhaus.pdf"]
        }))
        .unwrap();
        assert_eq!(
            mit.belege,
            vec!["/Users/x/Downloads/bauhaus.pdf".to_string()]
        );
        let falsch = serde_json::from_value::<BuchungEingabe>(serde_json::json!({
            "typ": "ausgabe", "zahlungsdatum": "2026-10-14", "betrag_cent": 1, "privatanteil_prozent": 0,
            "kategorie_id": 2, "zahlungsart": "bank", "beschreibung": "x", "heute": "2026-10-15", "betrag": 1
        }));
        assert!(falsch.is_err());
        let aus = serde_json::to_value(BuchungErgebnis {
            id: 3,
            nummer: "2026-0003".into(),
            kunde_id: Some(1),
            kunde_nummer: Some("K-0001".into()),
            kunde_neu: true,
            belege_neu: 2,
            wiederholen: None,
        })
        .unwrap();
        assert_eq!(
            aus,
            serde_json::json!({"id": 3, "nummer": "2026-0003", "kunde_id": 1, "kunde_nummer": "K-0001", "kunde_neu": true, "belege_neu": 2})
        );
    }

    /* ---------- Löschen ---------- */

    async fn sql(c: &mut SqliteConnection, sql: &str) {
        sqlx::query(sql)
            .execute(c)
            .await
            .unwrap_or_else(|e| panic!("{e}\n{sql}"));
    }

    #[test]
    fn loeschen_einer_einnahme_mit_protokoll_ohne_neue_nummer() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            let l = loeschbar(&mut c, e.id).await.unwrap();
            assert_eq!(
                l,
                Loeschbarkeit {
                    loeschbar: true,
                    grund: None,
                    nummern: vec!["2026-0001".into()],
                    storno_paar: false,
                    dateien: 0,
                    entwuerfe: 0,
                    termin: false,
                }
            );
            let alt = Value::Object(
                zeile_json(&mut c, "buchungen", e.id)
                    .await
                    .unwrap()
                    .unwrap(),
            );
            let r = loeschen(&mut c, e.id, SPAETER).await.unwrap();
            assert_eq!(
                r,
                LoeschErgebnis {
                    nummern: vec!["2026-0001".into()],
                    dateien: 0,
                    entwuerfe: 0,
                }
            );
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 2);
            assert_eq!(
                (p[1].0.as_str(), p[1].1, p[1].2.as_str()),
                ("buchungen", e.id, "geloescht")
            );
            assert_eq!(json(&p[1].3), alt, "ganze alte Zeile im Protokoll");
            assert!(p[1].4.is_none());
            // Nummer wird nie neu vergeben, der Kreis läuft weiter
            assert_eq!(kreis(&mut c, "buchung").await, (2026, 2));
            let n = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            assert_eq!(n.nummer, "2026-0002");
            // (die interne ID vergibt SQLite ohne AUTOINCREMENT ggf. erneut – maßgeblich ist die Nummer; im Protokoll
            // trennt 'geloescht' die beiden Datensätze)
            let f = loeschen(&mut c, 999, SPAETER).await.unwrap_err();
            assert_eq!(f, "Die Buchung gibt es nicht (mehr).");
            let l = loeschbar(&mut c, 999).await.unwrap();
            assert!(!l.loeschbar && l.nummern.is_empty());
            assert_eq!(
                l.grund.as_deref(),
                Some("Die Buchung gibt es nicht (mehr).")
            );
        });
    }

    #[test]
    fn loeschen_einer_ausgabe_laesst_die_datei_in_der_ablage() {
        let o = crate::datenbank::testhilfe::testordner("buchung-loeschen");
        let ablage = o.join("ablage");
        let pdf = o.join("aral.pdf");
        std::fs::write(&pdf, b"PDF").unwrap();
        lauf(async {
            let mut c = test_db().await;
            let a = anlegen(
                &mut c,
                &ablage,
                &BuchungEingabe {
                    belege: vec![pdf.to_string_lossy().into_owned()],
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            assert_eq!(a.belege_neu, 1);
            let (beleg_id, pfad): (i64, String) =
                sqlx::query_as("SELECT id, pfad FROM belege WHERE buchung_id = ?")
                    .bind(a.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(loeschbar(&mut c, a.id).await.unwrap().dateien, 1);
            let r = loeschen(&mut c, a.id, SPAETER).await.unwrap();
            assert_eq!(r.dateien, 1);
            // Zeile bleibt (entknüpft), Datei bleibt
            let (buchung, pfad_nachher): (Option<i64>, String) =
                sqlx::query_as("SELECT buchung_id, pfad FROM belege WHERE id = ?")
                    .bind(beleg_id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!((buchung, pfad_nachher.as_str()), (None, pfad.as_str()));
            assert!(
                ablage.join(&pfad).is_file(),
                "Datei liegt weiter in der Ablage"
            );
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            let p = protokoll(&mut c).await;
            // neu (Buchung), neu (Beleg), Beleg entknüpft, Buchung gelöscht
            let letzte: Vec<(&str, i64, &str)> = p[p.len() - 2..]
                .iter()
                .map(|z| (z.0.as_str(), z.1, z.2.as_str()))
                .collect();
            assert_eq!(
                letzte,
                vec![
                    ("belege", beleg_id, "geaendert"),
                    ("buchungen", a.id, "geloescht")
                ]
            );
            let beleg_eintrag = &p[p.len() - 2];
            assert_eq!(
                json(&beleg_eintrag.3),
                serde_json::json!({"buchung_id": a.id})
            );
            assert_eq!(
                json(&beleg_eintrag.4),
                serde_json::json!({"buchung_id": null})
            );
        });
        let _ = std::fs::remove_dir_all(&o);
    }

    #[test]
    fn storno_paar_nur_gemeinsam() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            let s = stornieren(&mut c, e.id, "2026-10-16", SPAETER)
                .await
                .unwrap();
            // Fremdschlüssel sind an: das Original allein ginge nicht
            assert!(
                sqlx::query("DELETE FROM buchungen WHERE id = ?")
                    .bind(e.id)
                    .execute(&mut c)
                    .await
                    .is_err()
            );
            for id in [e.id, s.id] {
                let l = loeschbar(&mut c, id).await.unwrap();
                assert!(l.loeschbar && l.storno_paar, "{id}");
                assert_eq!(l.nummern, vec!["2026-0001", "2026-0002"]);
            }
            let r = loeschen(&mut c, s.id, SPAETER).await.unwrap();
            assert_eq!(r.nummern, vec!["2026-0001", "2026-0002"]);
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            let p = protokoll(&mut c).await;
            let n = p.len();
            assert_eq!(
                (
                    p[n - 2].1,
                    p[n - 2].2.as_str(),
                    p[n - 1].1,
                    p[n - 1].2.as_str()
                ),
                (s.id, "geloescht", e.id, "geloescht"),
                "Storno zuerst"
            );
            assert_eq!(json(&p[n - 2].3)["storno_von_id"], e.id);
            assert_eq!(kreis(&mut c, "buchung").await, (2026, 3));
        });
    }

    #[test]
    fn loeschen_verweigert_ausgestellten_beleg() {
        lauf(async {
            let mut c = test_db().await;
            let b = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            sql(
                &mut c,
                "INSERT INTO rechnungen (id, art, nummer, status, erstellt_am, geaendert_am)
                 VALUES (1, 'quittung', 'QU-2026-012', 'bezahlt', 'a', 'a')",
            )
            .await;
            sql(&mut c, "UPDATE buchungen SET rechnung_id = 1 WHERE id = 1").await;
            let meldung = "Zu dieser Einnahme ist die Quittung QU-2026-012 ausgestellt. Sie bleibt erhalten – bitte stornieren.";
            let l = loeschbar(&mut c, b.id).await.unwrap();
            assert_eq!((l.loeschbar, l.grund.as_deref()), (false, Some(meldung)));
            assert_eq!(loeschen(&mut c, b.id, SPAETER).await.unwrap_err(), meldung);
            // Storno der Zahlung (wie beim Storno des Belegs, ohne rechnung_id): auch nicht, das Paar bleibt
            let alt = zeile_json(&mut c, "buchungen", b.id)
                .await
                .unwrap()
                .unwrap();
            let (sid, _) = in_transaktion(&mut c, async |tx| {
                gegenbuchung_in(tx, b.id, &alt, "2026-10-16", 2026, SPAETER).await
            })
            .await
            .unwrap();
            assert_eq!(
                loeschen(&mut c, sid, SPAETER).await.unwrap_err(),
                "Zur Buchung 2026-0001 ist die Quittung QU-2026-012 ausgestellt. Sie bleibt erhalten, deshalb auch Buchung und Storno."
            );
            // Eigenbeleg zu einer Ausgabe, verknüpft über den Entwurf, aus dem er ausgestellt wurde
            let a = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            sql(
                &mut c,
                &format!(
                    "INSERT INTO rechnungen (id, art, nummer, status, entwurf_json, erstellt_am, geaendert_am)
                     VALUES (2, 'eigenbeleg', 'EB-2026-001', 'bezahlt', '{{\"buchung_id\":{}}}', 'a', 'a')",
                    a.id
                ),
            )
            .await;
            assert_eq!(
                loeschbar(&mut c, a.id).await.unwrap().grund.as_deref(),
                Some(
                    "Zu dieser Ausgabe ist der Eigenbeleg EB-2026-001 ausgestellt. Er bleibt erhalten – bitte stornieren."
                )
            );
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 3);
            // Entwurf (ohne Nummer) über rechnung_id ist kein Hindernis
            sql(
                &mut c,
                "INSERT INTO rechnungen (id, art, status, erstellt_am, geaendert_am) VALUES (3, 'quittung', 'entwurf', 'a', 'a')",
            )
            .await;
            let d = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            sqlx::query("UPDATE buchungen SET rechnung_id = 3 WHERE id = ?")
                .bind(d.id)
                .execute(&mut c)
                .await
                .unwrap();
            loeschen(&mut c, d.id, SPAETER).await.unwrap();
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM rechnungen").await, 3);
        });
    }

    #[test]
    fn loeschen_verweigert_festgeschriebenes() {
        lauf(async {
            let mut c = test_db().await;
            let alt = anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    zahlungsdatum: "2025-12-20".into(),
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            let offen = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            sql(
                &mut c,
                "INSERT INTO festschreibungen (bis_datum, am) VALUES ('2025-12-31', 'x')",
            )
            .await;
            let f = loeschen(&mut c, alt.id, SPAETER).await.unwrap_err();
            assert_eq!(
                f,
                "Der Zeitraum ist festgeschrieben – Korrektur nur per Storno."
            );
            // Storno im offenen Zeitraum: nur gemeinsam mit dem festgeschriebenen Original ⇒ nein
            let s = stornieren(&mut c, alt.id, "2026-10-16", SPAETER)
                .await
                .unwrap();
            assert_eq!(
                loeschbar(&mut c, s.id).await.unwrap().grund.as_deref(),
                Some(
                    "Die Buchung 2026-0001 liegt im festgeschriebenen Zeitraum – Buchung und Storno bleiben erhalten."
                )
            );
            assert_eq!(
                loeschbar(&mut c, alt.id).await.unwrap().grund.as_deref(),
                Some("Der Zeitraum ist festgeschrieben – Buchung und Storno bleiben erhalten.")
            );
            // Spalte festgeschrieben zählt auch
            sqlx::query("UPDATE buchungen SET festgeschrieben = 1 WHERE id = ?")
                .bind(offen.id)
                .execute(&mut c)
                .await
                .unwrap();
            assert_eq!(
                loeschen(&mut c, offen.id, SPAETER).await.unwrap_err(),
                "Der Zeitraum ist festgeschrieben – Korrektur nur per Storno."
            );
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 3);
        });
    }

    #[test]
    fn loeschen_mit_sonstigen_verweisen() {
        lauf(async {
            let mut c = test_db().await;
            // Anlagegut: Hindernis
            let a = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            sqlx::query(
                "INSERT INTO anlagen (id, bezeichnung, anschaffung_datum, kosten_cent, nutzungsdauer_jahre, buchung_id)
                 VALUES (1, 'Rasenmäher', '2026-10-14', 100000, 4, ?)",
            )
            .bind(a.id)
            .execute(&mut c)
            .await
            .unwrap();
            assert_eq!(
                loeschen(&mut c, a.id, SPAETER).await.unwrap_err(),
                "Die Buchung 2026-0001 gehört zum Anlagegut „Rasenmäher“ – bitte stornieren."
            );
            // Kauf mit anlage_id an der Buchung: ebenso
            let k = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            sqlx::query("UPDATE buchungen SET anlage_id = 1 WHERE id = ?")
                .bind(k.id)
                .execute(&mut c)
                .await
                .unwrap();
            assert!(
                loeschbar(&mut c, k.id)
                    .await
                    .unwrap()
                    .grund
                    .unwrap()
                    .contains("Anlagegut „Rasenmäher“")
            );
            // AfA/Pauschale: nur über ihr Modul
            sqlx::query("UPDATE buchungen SET art = 'afa', zahlungsart = NULL, anlage_id = NULL WHERE id = ?")
                .bind(k.id)
                .execute(&mut c)
                .await
                .unwrap();
            assert!(
                loeschen(&mut c, k.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("Abschreibung oder Pauschale")
            );
            // Entwurf mit verknüpfter Zahlung: bleibt, verliert nur die Verknüpfung; Termin bleibt erledigt
            let e = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            sql(
                &mut c,
                "INSERT INTO termine (id, datum, leistung, status, ohne_beleg, erstellt_am, geaendert_am)
                 VALUES (1, '2026-10-14', 'Rasen mähen', 'erledigt', 1, 'a', 'a')",
            )
            .await;
            sqlx::query("UPDATE buchungen SET termin_id = 1 WHERE id = ?")
                .bind(e.id)
                .execute(&mut c)
                .await
                .unwrap();
            sqlx::query(
                "INSERT INTO rechnungen (id, art, status, entwurf_json, erstellt_am, geaendert_am)
                 VALUES (5, 'quittung', 'entwurf', json_object('grund', 'kein', 'buchung_id', ?), 'a', 'a')",
            )
            .bind(e.id)
            .execute(&mut c)
            .await
            .unwrap();
            let l = loeschbar(&mut c, e.id).await.unwrap();
            assert!(l.loeschbar && l.termin);
            assert_eq!(l.entwuerfe, 1);
            let r = loeschen(&mut c, e.id, SPAETER).await.unwrap();
            assert_eq!(r.entwuerfe, 1);
            let (entwurf, geaendert): (String, String) =
                sqlx::query_as("SELECT entwurf_json, geaendert_am FROM rechnungen WHERE id = 5")
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(
                (
                    serde_json::from_str::<Value>(&entwurf).unwrap(),
                    geaendert.as_str()
                ),
                (serde_json::json!({"grund": "kein"}), SPAETER)
            );
            let status: String = sqlx::query_scalar("SELECT status FROM termine WHERE id = 1")
                .fetch_one(&mut c)
                .await
                .unwrap();
            assert_eq!(status, "erledigt");
            let p = protokoll(&mut c).await;
            let n = p.len();
            assert_eq!(
                (p[n - 2].0.as_str(), p[n - 2].1, p[n - 2].2.as_str()),
                ("rechnungen", 5, "geaendert")
            );
            assert_eq!(
                json(&p[n - 2].4)["entwurf_json"],
                serde_json::json!("{\"grund\":\"kein\"}")
            );
            assert!(
                sqlx::query("PRAGMA foreign_key_check")
                    .fetch_all(&mut c)
                    .await
                    .unwrap()
                    .is_empty()
            );
        });
    }

    /* ---------- Buchungspositionen (Entscheidung vom 11.12.2026) ---------- */

    fn pos(text: &str, cent: i64) -> BuchungsPosition {
        BuchungsPosition {
            text: text.into(),
            betrag_cent: cent,
        }
    }

    fn baumarkt() -> BuchungEingabe {
        BuchungEingabe {
            lieferant: Some("Bauhaus".into()),
            beschreibung: "Baumarkt".into(),
            betrag_cent: 4_850,
            positionen: Some(vec![
                pos("Schrauben", 1_250),
                pos(" Blumenerde ", 2_400),
                pos("Arbeitshandschuhe", 1_200),
            ]),
            ..ausgabe()
        }
    }

    async fn positionen(c: &mut SqliteConnection, id: i64) -> Vec<(i64, String, i64)> {
        sqlx::query_as(
            "SELECT pos, text, betrag_cent FROM buchungspositionen WHERE buchung_id = ? ORDER BY pos",
        )
        .bind(id)
        .fetch_all(c)
        .await
        .unwrap()
    }

    #[test]
    fn positionen_anlegen_aendern_entfernen() {
        lauf(async {
            let mut c = test_db().await;
            let b = anlegen(&mut c, ohne(), &baumarkt(), JETZT).await.unwrap();
            assert_eq!(
                positionen(&mut c, b.id).await,
                vec![
                    (1, "Schrauben".into(), 1_250),
                    (2, "Blumenerde".into(), 2_400),
                    (3, "Arbeitshandschuhe".into(), 1_200)
                ]
            );
            // Protokoll 'neu' trägt die Positionen mit
            let p = protokoll(&mut c).await;
            let neu = p
                .iter()
                .find(|z| z.0 == "buchungen" && z.2 == "neu")
                .unwrap();
            assert_eq!(
                json(&neu.4)["positionen"],
                serde_json::json!([
                    {"text": "Schrauben", "betrag_cent": 1250},
                    {"text": "Blumenerde", "betrag_cent": 2400},
                    {"text": "Arbeitshandschuhe", "betrag_cent": 1200}
                ])
            );
            // ohne Positionen: kein Schlüssel im Protokoll, keine Zeilen
            let ohne_pos = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            assert!(positionen(&mut c, ohne_pos.id).await.is_empty());
            let p = protokoll(&mut c).await;
            assert!(json(&p.last().unwrap().4).get("positionen").is_none());

            // None beim Ändern: Positionen bleiben, solange der Betrag gleich bleibt
            let vorher = protokoll(&mut c).await.len();
            aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    positionen: None,
                    ..baumarkt()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert_eq!(positionen(&mut c, b.id).await.len(), 3);
            assert_eq!(protokoll(&mut c).await.len(), vorher, "nichts geändert");
            // gleiche Liste: ebenfalls kein Eintrag
            aendern(&mut c, ohne(), b.id, &baumarkt(), SPAETER)
                .await
                .unwrap();
            assert_eq!(protokoll(&mut c).await.len(), vorher);

            // Betrag ändern ohne neue Positionen: nie still angepasst
            let f = aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    betrag_cent: 5_000,
                    positionen: None,
                    ..baumarkt()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(f.contains("Die Positionen ergeben 48,50"), "{f}");
            let betrag: i64 =
                anzahl(&mut c, "SELECT betrag_cent FROM buchungen WHERE id = 1").await;
            assert_eq!(betrag, 4_850, "zurückgerollt");

            // ersetzen samt Betrag: ein Protokolleintrag mit alt/neu "positionen"
            aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    betrag_cent: 5_000,
                    positionen: Some(vec![pos("Schrauben", 1_400), pos("Blumenerde", 3_600)]),
                    ..baumarkt()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert_eq!(
                positionen(&mut c, b.id).await,
                vec![
                    (1, "Schrauben".into(), 1_400),
                    (2, "Blumenerde".into(), 3_600)
                ]
            );
            let p = protokoll(&mut c).await;
            let z = p.last().unwrap();
            assert_eq!(
                (z.0.as_str(), z.1, z.2.as_str()),
                ("buchungen", b.id, "geaendert")
            );
            assert_eq!(json(&z.3)["betrag_cent"], 4_850);
            assert_eq!(json(&z.3)["positionen"].as_array().unwrap().len(), 3);
            assert_eq!(
                json(&z.4)["positionen"],
                serde_json::json!([
                    {"text": "Schrauben", "betrag_cent": 1400},
                    {"text": "Blumenerde", "betrag_cent": 3600}
                ])
            );

            // leere Liste: Positionen entfernen (nur dieser Schlüssel im Eintrag)
            aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    betrag_cent: 5_000,
                    positionen: Some(vec![]),
                    ..baumarkt()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert!(positionen(&mut c, b.id).await.is_empty());
            let p = protokoll(&mut c).await;
            let z = p.last().unwrap();
            assert_eq!(json(&z.4), serde_json::json!({"positionen": []}));
            assert_eq!(json(&z.3)["positionen"].as_array().unwrap().len(), 2);
            // danach ist der Betrag wieder frei
            aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    betrag_cent: 5_100,
                    positionen: None,
                    ..baumarkt()
                },
                SPAETER,
            )
            .await
            .unwrap();
            // nachträglich aufteilen geht auch bei Einnahmen
            let e = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            aendern(
                &mut c,
                ohne(),
                e.id,
                &BuchungEingabe {
                    positionen: Some(vec![pos("Rasen mähen", 8_000), pos("Hecke", 4_000)]),
                    ..einnahme()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert_eq!(positionen(&mut c, e.id).await.len(), 2);
        });
    }

    #[test]
    fn positionen_ablehnungen() {
        lauf(async {
            let mut c = test_db().await;
            for (liste, betrag, erwartet) in [
                (vec![pos("Schrauben", 4_850)], 4_850, "mindestens zwei"),
                (
                    vec![pos("Schrauben", 4_850), pos("  ", 0)],
                    4_850,
                    "Position 2:",
                ),
                (vec![pos("", 4_850), pos("Dübel", 1)], 4_851, "Position 1:"),
                (
                    vec![pos("Schrauben", 4_900), pos("Dübel", -50)],
                    4_850,
                    "Position 2:",
                ),
                (
                    vec![pos("Schrauben", 1_000), pos("Dübel", 1_000)],
                    4_850,
                    "Die Positionen ergeben 20,00",
                ),
            ] {
                let f = anlegen(
                    &mut c,
                    ohne(),
                    &BuchungEingabe {
                        betrag_cent: betrag,
                        positionen: Some(liste),
                        ..ausgabe()
                    },
                    JETZT,
                )
                .await
                .unwrap_err();
                assert!(f.contains(erwartet), "{f}");
            }
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM protokoll").await, 0);
            // unbekannte Felder einer Position lehnt schon serde ab
            assert!(
                serde_json::from_str::<BuchungsPosition>(
                    r#"{"text":"a","betrag_cent":1,"menge":2}"#
                )
                .is_err()
            );

            // nicht an Buchungen mit eigenem Beleg, Abschreibungen oder Storno-Gegenbuchungen
            let b = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            let zwei = [pos("Diesel", 6_000), pos("AdBlue", 543)];
            sql(
                &mut c,
                "INSERT INTO rechnungen (id, art, nummer, status, erstellt_am, geaendert_am)
                 VALUES (1, 'quittung', 'QU-2026-001', 'bezahlt', 'a', 'a')",
            )
            .await;
            sql(&mut c, "UPDATE buchungen SET rechnung_id = 1 WHERE id = 1").await;
            let f = buchungspositionen::ersetzen_in(&mut c, b.id, &zwei)
                .await
                .unwrap_err();
            assert!(f.contains("eigenen Beleg"), "{f}");
            let f = aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    positionen: Some(zwei.to_vec()),
                    ..ausgabe()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(f.contains("nur per Storno des Belegs änderbar"), "{f}");
            sql(
                &mut c,
                "UPDATE buchungen SET art = 'afa', zahlungsart = NULL, rechnung_id = NULL WHERE id = 1",
            )
            .await;
            let f = buchungspositionen::ersetzen_in(&mut c, b.id, &zwei)
                .await
                .unwrap_err();
            assert!(f.contains("Abschreibung oder Pauschale"), "{f}");
            let o = anlegen(&mut c, ohne(), &ausgabe(), JETZT).await.unwrap();
            let s = stornieren(&mut c, o.id, "2026-10-15", SPAETER)
                .await
                .unwrap();
            let f = buchungspositionen::ersetzen_in(&mut c, s.id, &zwei)
                .await
                .unwrap_err();
            assert!(f.contains("Storno-Buchung"), "{f}");
            // Beleg nachträglich zu einer Einnahme: Positionen gehören dort an den Beleg
            let e = anlegen(&mut c, ohne(), &einnahme(), JETZT).await.unwrap();
            let mut tx = c.begin().await.unwrap();
            let f = aendern_ohne_dateien_in(
                &mut tx,
                e.id,
                &BuchungEingabe {
                    positionen: Some(vec![]),
                    ..einnahme()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(f.contains("an den Beleg"), "{f}");
            tx.rollback().await.unwrap();
        });
    }

    #[test]
    fn positionen_festschreibung_storno_loeschen() {
        lauf(async {
            let mut c = test_db().await;
            // Storno: die Positionen bleiben am Original, die Gegenbuchung hat keine
            let b = anlegen(&mut c, ohne(), &baumarkt(), JETZT).await.unwrap();
            let s = stornieren(&mut c, b.id, "2026-10-15", SPAETER)
                .await
                .unwrap();
            assert_eq!(positionen(&mut c, b.id).await.len(), 3);
            assert!(positionen(&mut c, s.id).await.is_empty());

            // Löschen (Original samt Storno): Positionen gehen mit, im Protokoll unter "positionen"
            let l = loeschen(&mut c, b.id, SPAETER).await.unwrap();
            assert_eq!(l.nummern.len(), 2);
            assert_eq!(
                anzahl(&mut c, "SELECT count(*) FROM buchungspositionen").await,
                0
            );
            let p = protokoll(&mut c).await;
            let geloescht = p
                .iter()
                .find(|z| z.1 == b.id && z.2 == "geloescht")
                .unwrap();
            assert_eq!(
                json(&geloescht.3)["positionen"].as_array().unwrap().len(),
                3
            );
            let storno = p
                .iter()
                .find(|z| z.1 == s.id && z.2 == "geloescht")
                .unwrap();
            assert!(json(&storno.3).get("positionen").is_none());

            // Festschreibung: Positionen gesperrt wie die Buchung (Rust und Trigger)
            let f = anlegen(&mut c, ohne(), &baumarkt(), JETZT).await.unwrap();
            sql(
                &mut c,
                "INSERT INTO festschreibungen (bis_datum, am) VALUES ('2026-10-31', 'x')",
            )
            .await;
            let fehler = aendern(
                &mut c,
                ohne(),
                f.id,
                &BuchungEingabe {
                    positionen: Some(vec![]),
                    ..baumarkt()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(fehler.contains("festgeschrieben"), "{fehler}");
            let fehler = buchungspositionen::ersetzen_in(&mut c, f.id, &[])
                .await
                .unwrap_err();
            assert!(
                fehler.contains("Positionen können nicht gelöscht"),
                "{fehler}"
            );
            let id = f.id;
            for falsch in [
                format!(
                    "INSERT INTO buchungspositionen (buchung_id, pos, text, betrag_cent) VALUES ({id}, 9, 'x', 1)"
                ),
                format!("UPDATE buchungspositionen SET betrag_cent = 1 WHERE buchung_id = {id}"),
                format!("DELETE FROM buchungspositionen WHERE buchung_id = {id}"),
            ] {
                assert!(
                    sqlx::query(&falsch).execute(&mut c).await.is_err(),
                    "müsste scheitern: {falsch}"
                );
            }
            assert_eq!(positionen(&mut c, f.id).await.len(), 3);
            assert!(loeschen(&mut c, f.id, SPAETER).await.is_err());
            assert_eq!(positionen(&mut c, f.id).await.len(), 3);
        });
    }
}

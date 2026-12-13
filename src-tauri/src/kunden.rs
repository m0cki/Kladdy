//! Kunden (ANLEITUNG §6.8, §2.10): Anlegen, Ändern (Stammdaten und Notiz) und Löschen als Rust-Commands.
//! Jeder Vorgang läuft in EINER Transaktion zusammen mit seinem GoBD-Protokolleintrag (jede Änderung, auch an der Notiz).
//!
//! - Die Kundennummer (Kreis 'kunde', z. B. K-0012) wird beim Anlegen vergeben und nie geändert oder wiederverwendet.
//!   Dieselbe Funktion (`anlegen_in`) legt auch neue Kunden aus der Erfassen-Schublade an (buchungen.rs).
//! - Ausgestellte Belege behalten ihren Schnappschuss (rechnungen.kunde_name …); Änderungen hier gelten nur für Neues.
//! - Löschen nur, solange nichts am Kunden hängt (Buchungen, Belege, Entwürfe, Termine, Fahrten); geprüft in der
//!   Transaktion über `sql/kunde_bezuege.sql` (dieselbe Datei liest die Kundenliste im Frontend). Nicht mehr halten
//!   neutralisierte Paare (Entscheidung vom 10.12.2026): stornierter Beleg samt Stornobeleg und Buchung samt
//!   Gegenbuchung außerhalb des festgeschriebenen Zeitraums. Sie bleiben (GoBD) mit ihrem Schnappschuss (Name, Adresse,
//!   Nummer), nur `kunde_id` wird in derselben Transaktion NULL (je Zeile protokolliert; Trigger aus 0015). Sonst
//!   bleiben die Daten bis zum Ablauf der Aufbewahrungsfrist und werden dann anonymisiert (Phase 5).
//! - `link_oeffnen`: Karten-, Telefon- und Mail-Links der Kunden-Schublade mit der Standard-App des Macs öffnen.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::{Row, SqliteConnection};
use tauri_plugin_sql::DbInstances;

use crate::buchungen::{
    datum_lesen, in_transaktion, protokollieren, text_oder_nichts, verbindung, zeile_json,
};
use crate::datenbank::{self, db_fehler};
use crate::nummern;

/// Eingabe aus der Kunden-Schublade (src/lib/kunden.ts → KundeDaten). Feldnamen exakt so (snake_case).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct KundeEingabe {
    pub name: String,
    pub zusatz: Option<String>,
    pub strasse: Option<String>,
    pub plz: Option<String>,
    pub ort: Option<String>,
    pub email: Option<String>,
    pub telefon: Option<String>,
    pub notiz: Option<String>,
}

/// Geprüfte Stammdaten: getrimmt, leere Felder als None (NULL).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Stammdaten {
    pub name: String,
    pub zusatz: Option<String>,
    pub strasse: Option<String>,
    pub plz: Option<String>,
    pub ort: Option<String>,
    pub email: Option<String>,
    pub telefon: Option<String>,
    pub notiz: Option<String>,
}

impl Stammdaten {
    /// Nur ein Name (neuer Kunde aus der Erfassen-Schublade). `name` ist dort schon getrimmt und nicht leer.
    pub fn nur_name(name: &str) -> Self {
        Stammdaten {
            name: name.to_string(),
            zusatz: None,
            strasse: None,
            plz: None,
            ort: None,
            email: None,
            telefon: None,
            notiz: None,
        }
    }

    /// Spalte ⇒ Wert, in fester Reihenfolge (UPDATE und Protokoll). Spaltennamen sind feste Texte, nie Eingaben.
    fn felder(&self) -> Vec<(&'static str, Value)> {
        let t = |v: &Option<String>| v.clone().map_or(Value::Null, Value::String);
        vec![
            ("name", Value::String(self.name.clone())),
            ("zusatz", t(&self.zusatz)),
            ("strasse", t(&self.strasse)),
            ("plz", t(&self.plz)),
            ("ort", t(&self.ort)),
            ("email", t(&self.email)),
            ("telefon", t(&self.telefon)),
            ("notiz", t(&self.notiz)),
        ]
    }
}

/// Prüfen und bereinigen: Name Pflicht, alles getrimmt, leer ⇒ NULL.
pub fn pruefen(d: &KundeEingabe) -> Result<Stammdaten, String> {
    let name = d.name.trim();
    if name.is_empty() {
        return Err("Bitte einen Namen eingeben.".into());
    }
    Ok(Stammdaten {
        name: name.to_string(),
        zusatz: text_oder_nichts(&d.zusatz),
        strasse: text_oder_nichts(&d.strasse),
        plz: text_oder_nichts(&d.plz),
        ort: text_oder_nichts(&d.ort),
        email: text_oder_nichts(&d.email),
        telefon: text_oder_nichts(&d.telefon),
        notiz: text_oder_nichts(&d.notiz),
    })
}

/// Antwort an das Frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct KundeErgebnis {
    pub id: i64,
    /// feste Kundennummer, z. B. K-0012
    pub nummer: String,
    /// false, wenn sich nichts geändert hat (dann wurde weder geschrieben noch protokolliert)
    pub geaendert: bool,
}

/* ---------- Anlegen ---------- */

/// Legt einen Kunden an (Nummer aus dem Kreis 'kunde') und protokolliert ihn. Läuft in der Transaktion des Aufrufers
/// (auch `buchung_anlegen` mit neuem Kunden). Gibt (id, nummer) zurück.
pub(crate) async fn anlegen_in(
    conn: &mut SqliteConnection,
    s: &Stammdaten,
    jahr_heute: i64,
    zeitpunkt: &str,
) -> Result<(i64, String), String> {
    let nummer = nummern::vergeben(conn, "kunde", jahr_heute).await?;
    let id = sqlx::query(
        "INSERT INTO kunden (nummer, name, zusatz, strasse, plz, ort, email, telefon, notiz, erstellt_am)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
    )
    .bind(&nummer)
    .bind(&s.name)
    .bind(&s.zusatz)
    .bind(&s.strasse)
    .bind(&s.plz)
    .bind(&s.ort)
    .bind(&s.email)
    .bind(&s.telefon)
    .bind(&s.notiz)
    .bind(zeitpunkt)
    .execute(&mut *conn)
    .await
    .map_err(db_fehler)?
    .last_insert_rowid();
    let neu = zeile_json(conn, "kunden", id).await?;
    protokollieren(conn, zeitpunkt, "kunden", id, "neu", None, neu.as_ref()).await?;
    Ok((id, nummer))
}

/// Kunde von Hand anlegen („+ Kunde anlegen“). `heute` = lokales Datum (Jahr, falls das Muster eins enthält).
pub async fn anlegen(
    conn: &mut SqliteConnection,
    daten: &KundeEingabe,
    heute: &str,
    zeitpunkt: &str,
) -> Result<KundeErgebnis, String> {
    let s = pruefen(daten)?;
    let (jahr_heute, _, _) = datum_lesen("Heutiges Datum", heute)?;
    in_transaktion(conn, async |tx| {
        let (id, nummer) = anlegen_in(tx, &s, jahr_heute, zeitpunkt).await?;
        Ok(KundeErgebnis {
            id,
            nummer,
            geaendert: true,
        })
    })
    .await
}

/* ---------- Ändern ---------- */

fn feld_text(m: &Map<String, Value>, k: &str) -> String {
    m.get(k)
        .and_then(Value::as_str)
        .unwrap_or_default()
        .to_string()
}

/// Übernimmt `neu` (Spalte ⇒ Wert) und protokolliert nur die Felder, die sich wirklich geändert haben
/// (wie buchungen::aendern und aenderungen() in protokoll.ts). Ohne Änderung: nichts schreiben, nichts protokollieren.
async fn felder_aendern(
    tx: &mut SqliteConnection,
    id: i64,
    neu: &[(&'static str, Value)],
    zeitpunkt: &str,
) -> Result<KundeErgebnis, String> {
    let Some(alt) = zeile_json(tx, "kunden", id).await? else {
        return Err("Den Kunden gibt es nicht (mehr).".into());
    };
    let nummer = feld_text(&alt, "nummer");
    let mut diff_alt = Map::new();
    let mut diff_neu = Map::new();
    let mut spalten = Vec::new();
    for (k, v) in neu {
        let vorher = alt.get(*k).cloned().unwrap_or(Value::Null);
        if &vorher != v {
            diff_alt.insert((*k).into(), vorher);
            diff_neu.insert((*k).into(), v.clone());
            spalten.push((*k, v.as_str().map(String::from)));
        }
    }
    if spalten.is_empty() {
        return Ok(KundeErgebnis {
            id,
            nummer,
            geaendert: false,
        });
    }
    let sql = format!(
        "UPDATE kunden SET {} WHERE id = ?",
        spalten
            .iter()
            .map(|(k, _)| format!("{k} = ?"))
            .collect::<Vec<_>>()
            .join(", ")
    );
    let mut q = sqlx::query(&sql);
    for (_, v) in spalten {
        q = q.bind(v);
    }
    q.bind(id).execute(&mut *tx).await.map_err(db_fehler)?;
    protokollieren(
        tx,
        zeitpunkt,
        "kunden",
        id,
        "geaendert",
        Some(&diff_alt),
        Some(&diff_neu),
    )
    .await?;
    Ok(KundeErgebnis {
        id,
        nummer,
        geaendert: true,
    })
}

/// Stammdaten und Notiz ändern. Die Nummer bleibt; ausgestellte Belege behalten ihren Schnappschuss.
pub async fn aendern(
    conn: &mut SqliteConnection,
    id: i64,
    daten: &KundeEingabe,
    zeitpunkt: &str,
) -> Result<KundeErgebnis, String> {
    let s = pruefen(daten)?;
    let neu = s.felder();
    in_transaktion(conn, async |tx| {
        felder_aendern(tx, id, &neu, zeitpunkt).await
    })
    .await
}

/// Nur die Notiz (speichert automatisch aus der Schublade, ohne halb bearbeitete Stammdaten mitzunehmen).
pub async fn notiz(
    conn: &mut SqliteConnection,
    id: i64,
    notiz: &Option<String>,
    zeitpunkt: &str,
) -> Result<KundeErgebnis, String> {
    let wert = text_oder_nichts(notiz).map_or(Value::Null, Value::String);
    let neu = [("notiz", wert)];
    in_transaktion(conn, async |tx| {
        felder_aendern(tx, id, &neu, zeitpunkt).await
    })
    .await
}

/* ---------- Löschen ---------- */

/// Spaltenausdrücke „was hängt am Kunden“ (für `SELECT … FROM kunden k`). Dieselbe Datei nutzt die Kundenliste im
/// Frontend (src/lib/queries/kunden.ts), damit Liste, Schublade und Löschen dieselbe Regel haben.
pub const BEZUEGE_SQL: &str = include_str!("../sql/kunde_bezuege.sql");

/// Was am Kunden hängt (Anzahl Zeilen). `bez_*` halten ihn, `frei_*` sind neutralisierte Paare, die beim Löschen nur
/// entknüpft werden. Spiegel: `Bezuege` in src/lib/kunden.ts.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Bezuege {
    pub rechnungen: i64,
    pub quittungen: i64,
    pub angebote: i64,
    pub eigenbelege: i64,
    pub entwuerfe: i64,
    pub buchungen: i64,
    /// stornierte Buchungen im festgeschriebenen Zeitraum (dort lässt sich nichts mehr entknüpfen)
    pub storno_fest: i64,
    pub termine: i64,
    pub fahrten: i64,
    pub frei_belege: i64,
    pub frei_buchungen: i64,
    pub frist_datum: Option<String>,
}

impl Bezuege {
    /// Was den Kunden hält, als Teile für den Satz („1 Rechnung“, „2 Termine“). Leer ⇒ löschbar.
    pub fn haltend(&self) -> Vec<String> {
        [
            (self.rechnungen, "Rechnung", "Rechnungen"),
            (self.quittungen, "Quittung", "Quittungen"),
            (self.angebote, "Angebot", "Angebote"),
            (self.eigenbelege, "Eigenbeleg", "Eigenbelege"),
            (self.entwuerfe, "Entwurf", "Entwürfe"),
            (self.buchungen, "Buchung", "Buchungen"),
            (
                self.storno_fest,
                "stornierte Buchung im festgeschriebenen Zeitraum",
                "stornierte Buchungen im festgeschriebenen Zeitraum",
            ),
            (self.termine, "Termin", "Termine"),
            (self.fahrten, "Fahrt", "Fahrten"),
        ]
        .into_iter()
        .filter(|(n, _, _)| *n > 0)
        .map(|(n, eins, mehr)| format!("{n} {}", if n == 1 { eins } else { mehr }))
        .collect()
    }

    /// Halten Buchungen oder ausgestellte Belege den Kunden (dann gilt die Aufbewahrungsfrist)?
    fn aufbewahren(&self) -> bool {
        self.rechnungen
            + self.quittungen
            + self.angebote
            + self.eigenbelege
            + self.buchungen
            + self.storno_fest
            > 0
    }
}

/// Was am Kunden hängt (`sql/kunde_bezuege.sql`). None, wenn es den Kunden nicht gibt.
pub async fn bezuege(tx: &mut SqliteConnection, id: i64) -> Result<Option<Bezuege>, String> {
    let sql = format!("SELECT\n{BEZUEGE_SQL}\n  FROM kunden k WHERE k.id = ?");
    let Some(z) = sqlx::query(&sql)
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db_fehler)?
    else {
        return Ok(None);
    };
    let n = |spalte: &str| z.try_get::<i64, _>(spalte).map_err(db_fehler);
    Ok(Some(Bezuege {
        rechnungen: n("bez_rechnungen")?,
        quittungen: n("bez_quittungen")?,
        angebote: n("bez_angebote")?,
        eigenbelege: n("bez_eigenbelege")?,
        entwuerfe: n("bez_entwuerfe")?,
        buchungen: n("bez_buchungen")?,
        storno_fest: n("bez_storno_fest")?,
        termine: n("bez_termine")?,
        fahrten: n("bez_fahrten")?,
        frei_belege: n("frei_belege")?,
        frei_buchungen: n("frei_buchungen")?,
        frist_datum: z.try_get("frist_datum").map_err(db_fehler)?,
    }))
}

/// Satz, warum der Kunde nicht gelöscht werden kann (None = löschbar).
fn loeschen_gesperrt(nummer: &str, b: &Bezuege) -> Option<String> {
    let teile = b.haltend();
    if teile.is_empty() {
        return None;
    }
    let teile: Vec<&str> = teile.iter().map(String::as_str).collect();
    let mut satz = format!(
        "{nummer} kann nicht gelöscht werden: Es hängen noch {} daran.",
        und_liste(&teile)
    );
    if b.entwuerfe > 0 {
        satz.push_str(" Entwürfe lassen sich vorher verwerfen.");
    }
    if b.aufbewahren() {
        satz.push_str(" Die Daten bleiben bis zum Ende der Aufbewahrungsfrist.");
    }
    Some(satz)
}

/// Löst die neutralisierten Paare vom Kunden (`kunde_id` ⇒ NULL, je Zeile protokolliert). Läuft nur, wenn nichts
/// mehr hält (`bezuege`): Dann sind alle Belege und Buchungen dieses Kunden neutralisiert. Schnappschüsse bleiben.
async fn entknuepfen(tx: &mut SqliteConnection, id: i64, zeitpunkt: &str) -> Result<(), String> {
    for tabelle in ["rechnungen", "buchungen"] {
        // Tabellennamen sind feste Texte, nie Eingaben
        let ids: Vec<i64> = sqlx::query_scalar(&format!(
            "SELECT id FROM {tabelle} WHERE kunde_id = ? ORDER BY id"
        ))
        .bind(id)
        .fetch_all(&mut *tx)
        .await
        .map_err(db_fehler)?;
        for zeile in ids {
            sqlx::query(&format!(
                "UPDATE {tabelle} SET kunde_id = NULL, geaendert_am = ? WHERE id = ?"
            ))
            .bind(zeitpunkt)
            .bind(zeile)
            .execute(&mut *tx)
            .await
            .map_err(db_fehler)?;
            let mut alt = Map::new();
            alt.insert("kunde_id".into(), id.into());
            let mut neu = Map::new();
            neu.insert("kunde_id".into(), Value::Null);
            protokollieren(
                tx,
                zeitpunkt,
                tabelle,
                zeile,
                "geaendert",
                Some(&alt),
                Some(&neu),
            )
            .await?;
        }
    }
    Ok(())
}

/// Löscht einen Kunden, an dem nichts mehr hängt (§2.10), und protokolliert die ganze Zeile ('geloescht'). Neutralisierte
/// Paare (stornierte Belege, Storno-Buchungen) werden vorher in derselben Transaktion entknüpft.
/// Die Nummer wird nie wieder vergeben (der Kreis läuft nur vorwärts).
pub async fn loeschen(
    conn: &mut SqliteConnection,
    id: i64,
    zeitpunkt: &str,
) -> Result<KundeErgebnis, String> {
    in_transaktion(conn, async |tx| {
        let Some(alt) = zeile_json(tx, "kunden", id).await? else {
            return Err("Den Kunden gibt es nicht (mehr).".into());
        };
        let nummer = feld_text(&alt, "nummer");
        let b = bezuege(tx, id).await?.unwrap_or_default();
        if let Some(grund) = loeschen_gesperrt(&nummer, &b) {
            return Err(grund);
        }
        entknuepfen(tx, id, zeitpunkt).await?;
        sqlx::query("DELETE FROM kunden WHERE id = ?")
            .bind(id)
            .execute(&mut *tx)
            .await
            .map_err(db_fehler)?;
        protokollieren(tx, zeitpunkt, "kunden", id, "geloescht", Some(&alt), None).await?;
        Ok(KundeErgebnis {
            id,
            nummer,
            geaendert: true,
        })
    })
    .await
}

/// „Buchungen“, „Buchungen und Termine“, „Buchungen, Belege und Termine“.
fn und_liste(teile: &[&str]) -> String {
    match teile {
        [] => String::new(),
        [eins] => (*eins).to_string(),
        [vorne @ .., letztes] => format!("{} und {letztes}", vorne.join(", ")),
    }
}

/* ---------- Links (Karte, Telefon, E-Mail) ---------- */

/// Nur diese Links öffnet die App nach außen: Apple Karten mit Suchanfrage, `tel:` mit Ziffern, `mailto:` mit Adresse
/// (bei Belegen „Per Mail senden“ zusätzlich Betreff und Text, vollständig prozentkodiert; dann darf die Adresse fehlen).
/// Keine Leer- oder Steuerzeichen; so kann über die Kundendaten nichts anderes gestartet werden.
pub fn link_erlaubt(url: &str) -> bool {
    if url.len() > 8192 || url.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return false;
    }
    if let Some(rest) = url.strip_prefix("https://maps.apple.com/?q=") {
        return !rest.is_empty() && rest.len() <= 2048;
    }
    if let Some(rest) = url.strip_prefix("tel:") {
        let ziffern = rest.trim_start_matches('+');
        return ziffern.len() >= 3 && ziffern.chars().all(|c| c.is_ascii_digit());
    }
    if let Some(rest) = url.strip_prefix("mailto:") {
        let (adresse, abfrage) = rest.split_once('?').unwrap_or((rest, ""));
        let adresse_ok = mail_adresse_ok(adresse) || (adresse.is_empty() && !abfrage.is_empty());
        return adresse_ok && mail_abfrage_ok(abfrage);
    }
    false
}

/// `anna@example.de`: genau ein @, Domain mit Punkt, keine Zeichen, die den Link verändern könnten.
fn mail_adresse_ok(adresse: &str) -> bool {
    let mut teile = adresse.splitn(2, '@');
    let (lokal, domain) = (teile.next().unwrap_or(""), teile.next().unwrap_or(""));
    !lokal.is_empty()
        && domain.contains('.')
        && !domain.contains('@')
        && !adresse.contains(['?', '&', '<', '>', '"', '\\'])
}

/// Nur `subject` und `body`, jeweils vollständig prozentkodiert (wie encodeURIComponent).
fn mail_abfrage_ok(abfrage: &str) -> bool {
    if abfrage.is_empty() {
        return true;
    }
    for teil in abfrage.split('&') {
        match teil.split_once('=') {
            Some(("subject" | "body", wert)) if prozentkodiert(wert) => {}
            _ => return false,
        }
    }
    true
}

/// Nur unreservierte Zeichen und `%` mit zwei Hex-Ziffern.
fn prozentkodiert(wert: &str) -> bool {
    let b = wert.as_bytes();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' {
            let hex = b.get(i + 1..i + 3);
            if !hex.is_some_and(|h| h.iter().all(u8::is_ascii_hexdigit)) {
                return false;
            }
            i += 3;
        } else if b[i].is_ascii_alphanumeric() || b"-_.!~*'()".contains(&b[i]) {
            i += 1;
        } else {
            return false;
        }
    }
    true
}

/* ---------- Tauri-Commands (dünne Hüllen) ---------- */

/// Frontend: `invoke('kunde_anlegen', { daten, heute })`.
#[tauri::command]
pub async fn kunde_anlegen(
    instanzen: tauri::State<'_, DbInstances>,
    daten: KundeEingabe,
    heute: String,
) -> Result<KundeErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    anlegen(&mut c, &daten, &heute, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('kunde_aendern', { id, daten })`.
#[tauri::command]
pub async fn kunde_aendern(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    daten: KundeEingabe,
) -> Result<KundeErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    aendern(&mut c, id, &daten, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('kunde_notiz', { id, notiz })` (null oder leer ⇒ keine Notiz).
#[tauri::command]
pub async fn kunde_notiz(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    notiz: Option<String>,
) -> Result<KundeErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    self::notiz(&mut c, id, &notiz, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('kunde_loeschen', { id })`.
#[tauri::command]
pub async fn kunde_loeschen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
) -> Result<KundeErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    loeschen(&mut c, id, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('link_oeffnen', { url })` – Karten-, Telefon- oder Mail-Link mit der Standard-App öffnen.
#[tauri::command]
pub fn link_oeffnen(url: String) -> Result<(), String> {
    if !link_erlaubt(&url) {
        return Err("Dieser Link kann nicht geöffnet werden.".into());
    }
    let status = std::process::Command::new("/usr/bin/open")
        .arg(&url)
        .status()
        .map_err(|e| format!("Der Link konnte nicht geöffnet werden: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("Der Link konnte nicht geöffnet werden.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::buchungen::{self, BuchungEingabe};
    use crate::datenbank::testhilfe::test_db;
    use std::path::Path;

    const JETZT: &str = "2026-10-15T08:00:00Z";
    const SPAETER: &str = "2026-10-16T09:30:00Z";

    fn lauf<F: std::future::Future<Output = ()>>(f: F) {
        tauri::async_runtime::block_on(f);
    }

    fn anna() -> KundeEingabe {
        KundeEingabe {
            name: "  Anna Schmidt ".into(),
            zusatz: Some("".into()),
            strasse: Some(" Gartenweg 3 ".into()),
            plz: Some("12345".into()),
            ort: Some("Musterstadt".into()),
            email: None,
            telefon: Some("  ".into()),
            notiz: Some("Hund im Garten, Tor schließen".into()),
        }
    }

    type KundeZeile = (
        String,
        String,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        Option<String>,
        String,
    );

    async fn kunde(c: &mut SqliteConnection, id: i64) -> Option<KundeZeile> {
        sqlx::query_as(
            "SELECT nummer, name, zusatz, strasse, plz, ort, email, telefon, notiz, erstellt_am FROM kunden WHERE id = ?",
        )
        .bind(id)
        .fetch_optional(c)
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

    async fn naechste_kundennummer(c: &mut SqliteConnection) -> i64 {
        sqlx::query_scalar("SELECT naechste FROM nummernkreise WHERE id = 'kunde'")
            .fetch_one(c)
            .await
            .unwrap()
    }

    #[test]
    fn anlegen_bereinigt_und_protokolliert() {
        lauf(async {
            let mut c = test_db().await;
            let e = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            assert_eq!(
                e,
                KundeErgebnis {
                    id: e.id,
                    nummer: "K-0001".into(),
                    geaendert: true
                }
            );
            assert_eq!(
                kunde(&mut c, e.id).await.unwrap(),
                (
                    "K-0001".into(),
                    "Anna Schmidt".into(),
                    None,
                    Some("Gartenweg 3".into()),
                    Some("12345".into()),
                    Some("Musterstadt".into()),
                    None,
                    None,
                    Some("Hund im Garten, Tor schließen".into()),
                    JETZT.into()
                )
            );
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 1);
            assert_eq!(
                (p[0].0.as_str(), p[0].1, p[0].2.as_str()),
                ("kunden", e.id, "neu")
            );
            let neu = json(&p[0].4);
            assert_eq!(neu["nummer"], "K-0001");
            assert_eq!(neu["telefon"], Value::Null);
            assert_eq!(neu["land"], "DE");

            // Zweiter Kunde mit gleichem Namen: eigene Nummer, kein Problem
            let e2 = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            assert_eq!(e2.nummer, "K-0002");

            // ohne Namen: Fehler, keine Nummer verbraucht, nichts geschrieben
            let leer = KundeEingabe {
                name: "   ".into(),
                ..anna()
            };
            assert_eq!(
                anlegen(&mut c, &leer, "2026-10-15", JETZT)
                    .await
                    .unwrap_err(),
                "Bitte einen Namen eingeben."
            );
            assert!(
                anlegen(&mut c, &anna(), "gestern", JETZT)
                    .await
                    .unwrap_err()
                    .contains("kein gültiges Datum")
            );
            assert_eq!(naechste_kundennummer(&mut c).await, 3);
            assert_eq!(protokoll(&mut c).await.len(), 2);
        });
    }

    #[test]
    fn aendern_protokolliert_nur_geaenderte_felder() {
        lauf(async {
            let mut c = test_db().await;
            let id = anlegen(&mut c, &anna(), "2026-10-15", JETZT)
                .await
                .unwrap()
                .id;
            let neu = KundeEingabe {
                ort: Some(" Neustadt ".into()),
                telefon: Some("0171 2345678".into()),
                strasse: Some("Gartenweg 3".into()),
                ..anna()
            };
            let e = aendern(&mut c, id, &neu, SPAETER).await.unwrap();
            assert_eq!(
                e,
                KundeErgebnis {
                    id,
                    nummer: "K-0001".into(),
                    geaendert: true
                }
            );
            let k = kunde(&mut c, id).await.unwrap();
            assert_eq!(k.5.as_deref(), Some("Neustadt"));
            assert_eq!(k.7.as_deref(), Some("0171 2345678"));
            assert_eq!(k.9, JETZT, "erstellt_am bleibt");
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 2);
            assert_eq!(
                (p[1].0.as_str(), p[1].1, p[1].2.as_str()),
                ("kunden", id, "geaendert")
            );
            assert_eq!(
                json(&p[1].3),
                serde_json::json!({ "ort": "Musterstadt", "telefon": null })
            );
            assert_eq!(
                json(&p[1].4),
                serde_json::json!({ "ort": "Neustadt", "telefon": "0171 2345678" })
            );

            // nichts geändert: kein Protokoll
            let e = aendern(&mut c, id, &neu, SPAETER).await.unwrap();
            assert!(!e.geaendert);
            assert_eq!(protokoll(&mut c).await.len(), 2);

            // Name leeren geht nicht, unbekannter Kunde auch nicht
            let ohne_name = KundeEingabe {
                name: "".into(),
                ..neu.clone()
            };
            assert!(aendern(&mut c, id, &ohne_name, SPAETER).await.is_err());
            assert_eq!(
                aendern(&mut c, 999, &neu, SPAETER).await.unwrap_err(),
                "Den Kunden gibt es nicht (mehr)."
            );
            assert_eq!(protokoll(&mut c).await.len(), 2);
        });
    }

    #[test]
    fn notiz_speichern_und_leeren() {
        lauf(async {
            let mut c = test_db().await;
            let id = anlegen(
                &mut c,
                &KundeEingabe {
                    name: "Bob".into(),
                    ..Default::default()
                },
                "2026-10-15",
                JETZT,
            )
            .await
            .unwrap()
            .id;
            let e = notiz(
                &mut c,
                id,
                &Some(" Schlüssel beim Nachbarn \n".into()),
                SPAETER,
            )
            .await
            .unwrap();
            assert!(e.geaendert);
            assert_eq!(
                kunde(&mut c, id).await.unwrap().8.as_deref(),
                Some("Schlüssel beim Nachbarn")
            );
            // gleiche Notiz: nichts
            assert!(
                !notiz(&mut c, id, &Some("Schlüssel beim Nachbarn".into()), SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );
            // leeren ⇒ NULL
            assert!(
                notiz(&mut c, id, &Some("  ".into()), SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );
            assert_eq!(kunde(&mut c, id).await.unwrap().8, None);
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 3);
            assert_eq!(json(&p[1].3), serde_json::json!({ "notiz": null }));
            assert_eq!(
                json(&p[1].4),
                serde_json::json!({ "notiz": "Schlüssel beim Nachbarn" })
            );
            assert_eq!(json(&p[2].4), serde_json::json!({ "notiz": null }));
            // Name und Adresse bleiben unberührt
            assert_eq!(kunde(&mut c, id).await.unwrap().1, "Bob");
        });
    }

    #[test]
    fn loeschen_nur_ohne_bezuege() {
        lauf(async {
            let mut c = test_db().await;
            let frei = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            let e = loeschen(&mut c, frei.id, SPAETER).await.unwrap();
            assert_eq!(e.nummer, "K-0001");
            assert!(kunde(&mut c, frei.id).await.is_none());
            let p = protokoll(&mut c).await;
            assert_eq!(
                (p[1].0.as_str(), p[1].1, p[1].2.as_str()),
                ("kunden", frei.id, "geloescht")
            );
            let alt = json(&p[1].3);
            assert_eq!(alt["nummer"], "K-0001");
            assert_eq!(alt["name"], "Anna Schmidt");
            assert!(p[1].4.is_none());
            assert_eq!(
                loeschen(&mut c, frei.id, SPAETER).await.unwrap_err(),
                "Den Kunden gibt es nicht (mehr)."
            );

            // Nummer wird nie wiederverwendet
            let mit_buchung = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            assert_eq!(mit_buchung.nummer, "K-0002");
            buchungen::anlegen(
                &mut c,
                Path::new("/kladdy-test-ohne-belegablage"),
                &BuchungEingabe {
                    typ: "einnahme".into(),
                    zahlungsdatum: "2026-10-14".into(),
                    belegdatum: None,
                    betrag_cent: 12_000,
                    privatanteil_prozent: 0,
                    kategorie_id: 1,
                    kunde_id: Some(mit_buchung.id),
                    neuer_kunde: None,
                    lieferant: None,
                    zahlungsart: "bar".into(),
                    belegnummer: None,
                    beschreibung: "Rasen mähen".into(),
                    heute: "2026-10-15".into(),
                    belege: vec![],
                    termin_id: None,
                    papier: None,
                    positionen: None,
                    wiederkehrend: None,
                    wiederholen: None,
                },
                JETZT,
            )
            .await
            .unwrap();
            let f = loeschen(&mut c, mit_buchung.id, SPAETER).await.unwrap_err();
            assert_eq!(
                f,
                "K-0002 kann nicht gelöscht werden: Es hängen noch 1 Buchung daran. Die Daten bleiben bis zum Ende der Aufbewahrungsfrist."
            );
            assert!(kunde(&mut c, mit_buchung.id).await.is_some());

            // Termine und Fahrten zählen auch
            let mit_termin = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            sqlx::query(
                "INSERT INTO termine (kunde_id, datum, leistung, erstellt_am, geaendert_am) VALUES (?, '2026-10-20', 'Hecke', 'x', 'x')",
            )
            .bind(mit_termin.id)
            .execute(&mut c)
            .await
            .unwrap();
            sqlx::query(
                "INSERT INTO fahrten (datum, ziel, zweck, km, kunde_id) VALUES ('2026-10-20', 'Musterstadt', 'Hecke', 12.5, ?)",
            )
            .bind(mit_termin.id)
            .execute(&mut c)
            .await
            .unwrap();
            let f = loeschen(&mut c, mit_termin.id, SPAETER).await.unwrap_err();
            assert_eq!(
                f,
                "K-0003 kann nicht gelöscht werden: Es hängen noch 1 Termin und 1 Fahrt daran."
            );
            let anzahl: i64 =
                sqlx::query_scalar("SELECT count(*) FROM protokoll WHERE aktion = 'geloescht'")
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(anzahl, 1);
        });
    }

    /// Einnahme für einen Kunden (bar, Kategorie 1).
    async fn einnahme(c: &mut SqliteConnection, kunde_id: i64, datum: &str) -> i64 {
        buchungen::anlegen(
            c,
            Path::new("/kladdy-test-ohne-belegablage"),
            &BuchungEingabe {
                typ: "einnahme".into(),
                zahlungsdatum: datum.into(),
                belegdatum: None,
                betrag_cent: 12_000,
                privatanteil_prozent: 0,
                kategorie_id: 1,
                kunde_id: Some(kunde_id),
                neuer_kunde: None,
                lieferant: None,
                zahlungsart: "bar".into(),
                belegnummer: None,
                beschreibung: "Rasen mähen".into(),
                heute: "2026-10-15".into(),
                belege: vec![],
                termin_id: None,
                papier: None,
                positionen: None,
                wiederkehrend: None,
                wiederholen: None,
            },
            JETZT,
        )
        .await
        .unwrap()
        .id
    }

    /// Stornierte Rechnung samt Stornobeleg (ausgestellt, mit Schnappschuss) für einen Kunden; gibt die ids zurück.
    async fn storno_paar(c: &mut SqliteConnection, kunde_id: i64, nr: &str) -> (i64, i64) {
        let rein = |art: &str, nummer: &str, datum: &str, summe: i64, von: Option<i64>| {
            sqlx::query(
                "INSERT INTO rechnungen (art, nummer, status, kunde_id, kunde_name, kunde_adresse, kunde_nummer, datum, summe_cent, storno_von_id, snapshot_json, erstellt_am, geaendert_am)
                 VALUES (?, ?, 'storniert', ?, 'Anna Schmidt', 'Gartenweg 3', 'K-0001', ?, ?, ?, '{\"v\":2}', 'x', 'x')",
            )
            .bind(art.to_string())
            .bind(nummer.to_string())
            .bind(kunde_id)
            .bind(datum.to_string())
            .bind(summe)
            .bind(von)
        };
        let original = rein("rechnung", nr, "2026-10-12", 9_000, None)
            .execute(&mut *c)
            .await
            .unwrap()
            .last_insert_rowid();
        let storno = rein("storno", "", "2026-10-13", -9_000, Some(original))
            .execute(&mut *c)
            .await
            .unwrap()
            .last_insert_rowid();
        (original, storno)
    }

    async fn kunde_ids(c: &mut SqliteConnection, tabelle: &str) -> Vec<(i64, Option<i64>)> {
        sqlx::query_as(&format!("SELECT id, kunde_id FROM {tabelle} ORDER BY id"))
            .fetch_all(c)
            .await
            .unwrap()
    }

    /// Hängen nur stornierte Belege und Storno-Buchungen am Kunden, wird er gelöscht: erst entknüpfen (je Zeile
    /// protokolliert), dann löschen. Belege und Buchungen bleiben mit Schnappschuss.
    #[test]
    fn loeschen_entknuepft_neutralisierte_paare() {
        lauf(async {
            let mut c = test_db().await;
            let k = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            let (re, st) = storno_paar(&mut c, k.id, "RE-1").await;
            let b = einnahme(&mut c, k.id, "2026-10-14").await;
            let gb = buchungen::stornieren(&mut c, b, "2026-10-15", JETZT)
                .await
                .unwrap()
                .id;
            assert_eq!(
                bezuege(&mut c, k.id).await.unwrap().unwrap(),
                Bezuege {
                    frei_belege: 2,
                    frei_buchungen: 2,
                    ..Bezuege::default()
                }
            );
            let vorher: Vec<(String, String, String, String)> = sqlx::query_as(
                "SELECT kunde_name, kunde_adresse, kunde_nummer, snapshot_json FROM rechnungen ORDER BY id",
            )
            .fetch_all(&mut c)
            .await
            .unwrap();
            let p0 = protokoll(&mut c).await.len();

            loeschen(&mut c, k.id, SPAETER).await.unwrap();
            assert!(kunde(&mut c, k.id).await.is_none());
            assert_eq!(
                kunde_ids(&mut c, "rechnungen").await,
                vec![(re, None), (st, None)]
            );
            assert_eq!(
                kunde_ids(&mut c, "buchungen").await,
                vec![(b, None), (gb, None)]
            );
            let nachher: Vec<(String, String, String, String)> = sqlx::query_as(
                "SELECT kunde_name, kunde_adresse, kunde_nummer, snapshot_json FROM rechnungen ORDER BY id",
            )
            .fetch_all(&mut c)
            .await
            .unwrap();
            assert_eq!(vorher, nachher);

            let p = protokoll(&mut c).await.split_off(p0);
            let kurz: Vec<(&str, i64, &str)> = p
                .iter()
                .map(|z| (z.0.as_str(), z.1, z.2.as_str()))
                .collect();
            assert_eq!(
                kurz,
                vec![
                    ("rechnungen", re, "geaendert"),
                    ("rechnungen", st, "geaendert"),
                    ("buchungen", b, "geaendert"),
                    ("buchungen", gb, "geaendert"),
                    ("kunden", k.id, "geloescht"),
                ]
            );
            for z in &p[..4] {
                assert_eq!(json(&z.3), serde_json::json!({ "kunde_id": k.id }));
                assert_eq!(json(&z.4), serde_json::json!({ "kunde_id": null }));
            }
        });
    }

    /// Alles andere hält den Kunden; dann wird nichts entknüpft und nichts protokolliert.
    #[test]
    fn loeschen_verweigert_bei_haltenden_bezuegen() {
        lauf(async {
            let mut c = test_db().await;

            // stornierte Rechnung und eine aktive Quittung
            let k = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            storno_paar(&mut c, k.id, "RE-1").await;
            sqlx::query(
                "INSERT INTO rechnungen (art, nummer, status, kunde_id, kunde_name, datum, summe_cent, snapshot_json, erstellt_am, geaendert_am)
                 VALUES ('quittung', 'QU-1', 'bezahlt', ?, 'Anna Schmidt', '2026-10-11', 6500, '{}', 'x', 'x')",
            )
            .bind(k.id)
            .execute(&mut c)
            .await
            .unwrap();
            let p0 = protokoll(&mut c).await.len();
            assert_eq!(
                loeschen(&mut c, k.id, SPAETER).await.unwrap_err(),
                "K-0001 kann nicht gelöscht werden: Es hängen noch 1 Quittung daran. Die Daten bleiben bis zum Ende der Aufbewahrungsfrist."
            );
            assert!(
                kunde_ids(&mut c, "rechnungen")
                    .await
                    .iter()
                    .all(|(_, kid)| *kid == Some(k.id))
            );
            assert_eq!(protokoll(&mut c).await.len(), p0);
            // Frist nur aus der Quittung, nicht aus dem jüngeren stornierten Paar
            let b = bezuege(&mut c, k.id).await.unwrap().unwrap();
            assert_eq!(b.frist_datum.as_deref(), Some("2026-10-11"));
            assert_eq!((b.quittungen, b.frei_belege), (1, 2));

            // Entwurf: Hinweis zum Verwerfen, keine Aufbewahrungsfrist
            let k2 = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            sqlx::query(
                "INSERT INTO rechnungen (art, status, kunde_id, datum, summe_cent, erstellt_am, geaendert_am)
                 VALUES ('rechnung', 'entwurf', ?, '2026-10-15', 500, 'x', 'x')",
            )
            .bind(k2.id)
            .execute(&mut c)
            .await
            .unwrap();
            assert_eq!(
                loeschen(&mut c, k2.id, SPAETER).await.unwrap_err(),
                "K-0002 kann nicht gelöscht werden: Es hängen noch 1 Entwurf daran. Entwürfe lassen sich vorher verwerfen."
            );
            assert_eq!(
                bezuege(&mut c, k2.id).await.unwrap().unwrap().frist_datum,
                None
            );

            // Storno-Buchungspaar im festgeschriebenen Zeitraum: lässt sich nicht entknüpfen
            let k3 = anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            let b = einnahme(&mut c, k3.id, "2026-10-14").await;
            buchungen::stornieren(&mut c, b, "2026-10-15", JETZT)
                .await
                .unwrap();
            assert_eq!(
                bezuege(&mut c, k3.id)
                    .await
                    .unwrap()
                    .unwrap()
                    .frei_buchungen,
                2
            );
            sqlx::query("INSERT INTO festschreibungen (bis_datum, am) VALUES ('2026-10-31', 'x')")
                .execute(&mut c)
                .await
                .unwrap();
            let b3 = bezuege(&mut c, k3.id).await.unwrap().unwrap();
            assert_eq!((b3.storno_fest, b3.frei_buchungen), (2, 0));
            assert!(b3.frist_datum.is_some());
            assert_eq!(
                loeschen(&mut c, k3.id, SPAETER).await.unwrap_err(),
                "K-0003 kann nicht gelöscht werden: Es hängen noch 2 stornierte Buchungen im festgeschriebenen Zeitraum daran. Die Daten bleiben bis zum Ende der Aufbewahrungsfrist."
            );
            assert!(kunde(&mut c, k3.id).await.is_some());

            assert_eq!(bezuege(&mut c, 999).await.unwrap(), None);
        });
    }

    #[test]
    fn haltend_nennt_anzahl_und_einzahl() {
        let b = Bezuege {
            rechnungen: 1,
            angebote: 2,
            entwuerfe: 2,
            termine: 1,
            frei_belege: 4,
            ..Bezuege::default()
        };
        assert_eq!(
            b.haltend(),
            vec!["1 Rechnung", "2 Angebote", "2 Entwürfe", "1 Termin"]
        );
        assert!(b.aufbewahren());
        let nur_frei = Bezuege {
            frei_belege: 2,
            frei_buchungen: 2,
            ..Bezuege::default()
        };
        assert!(nur_frei.haltend().is_empty());
        assert_eq!(loeschen_gesperrt("K-0001", &nur_frei), None);
    }

    #[test]
    fn neuer_kunde_aus_der_erfassung_bekommt_die_naechste_nummer() {
        lauf(async {
            let mut c = test_db().await;
            anlegen(&mut c, &anna(), "2026-10-15", JETZT).await.unwrap();
            let id = in_transaktion(&mut c, async |tx| {
                anlegen_in(tx, &Stammdaten::nur_name("Bob"), 2026, JETZT).await
            })
            .await
            .unwrap();
            assert_eq!(id.1, "K-0002");
            let k = kunde(&mut c, id.0).await.unwrap();
            assert_eq!((k.1.as_str(), k.3.clone()), ("Bob", None));
        });
    }

    #[test]
    fn liste_mit_und() {
        assert_eq!(und_liste(&[]), "");
        assert_eq!(und_liste(&["Buchungen"]), "Buchungen");
        assert_eq!(und_liste(&["Buchungen", "Belege"]), "Buchungen und Belege");
        assert_eq!(
            und_liste(&["Buchungen", "Belege", "Termine"]),
            "Buchungen, Belege und Termine"
        );
    }

    #[test]
    fn nur_erlaubte_links() {
        for ok in [
            "https://maps.apple.com/?q=Gartenweg%203%2C%2012345%20Musterstadt",
            "tel:+491712345678",
            "tel:0301234",
            "mailto:anna@example.de",
            "mailto:anna@example.de?subject=x",
            "mailto:anna@example.de?subject=Rechnung%20RE-2026-001&body=Guten%20Tag%2C%0Aanbei%20(PDF)",
            "mailto:?subject=Quittung%20QU-2026-001",
        ] {
            assert!(link_erlaubt(ok), "{ok}");
        }
        for nein in [
            "",
            "https://maps.apple.com/?q=",
            "https://example.com/?q=x",
            "http://maps.apple.com/?q=x",
            "https://maps.apple.com/?q=a b",
            "file:///etc/passwd",
            "tel:12",
            "tel:0171 234",
            "tel:0171-234",
            "mailto:anna",
            "mailto:@example.de",
            "mailto:anna@example.de?cc=boss@example.de",
            "mailto:anna@example.de?subject=x&attach=/etc/passwd",
            "mailto:anna@example.de?subject=%zz",
            "mailto:anna@example.de?subject=%4",
            "mailto:anna@example.de?subject=<b>",
            "mailto:anna@example.de?subject",
            "mailto:?",
            "mailto:anna@ex@ample.de",
            "mailto:anna@example.de\n",
            "-a /Applications/Calculator.app",
        ] {
            assert!(!link_erlaubt(nein), "{nein}");
        }
    }
}

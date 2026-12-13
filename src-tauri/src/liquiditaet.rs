//! Liquidität (ANLEITUNG §6.9.2) und wiederkehrende Zahlungen (§6.3, §6.10): Planposten und wiederkehrende Zahlungen
//! anlegen, ändern und löschen als Rust-Commands. Jeder Vorgang läuft in EINER Transaktion zusammen mit seinem
//! Protokolleintrag (wie kunden.rs).
//!
//! - Beides sind Planungsdaten, keine GoBD-Aufzeichnungen: Löschen ist erlaubt (Protokoll-Aktion 'geloescht' aus
//!   Migration 0006, alt_json = ganze Zeile). Wiederkehrende Zahlungen, auf die schon eine Buchung verweist
//!   (buchungen.wiederkehrend_id), werden nicht gelöscht, sondern pausiert.
//! - Planposten: datum nach heute, text 1–80 Zeichen, betrag_cent ≠ 0 (negativ = Ausgabe).
//! - Wiederkehrend: rhythmus 'monatlich' | 'vierteljaehrlich' | 'halbjaehrlich' | 'jaehrlich', naechstes_datum = nächste
//!   Fälligkeit (ab da alle 1/3/6/12 Monate am Tag aus der Vorlage, Monatsende gekappt), aktiv 0/1, vorlage_json
//!   (dokumentiert in src/lib/liquiditaet.ts → WiederkehrendVorlage):
//!   `{"name": …, "betrag_cent": > 0, "typ": "einnahme"|"ausgabe", "kategorie_id": null|ID, "tag": 1–31,
//!     "lieferant": null|Text (nur Ausgaben), "kunde_id": null|ID (nur Einnahmen), "zahlungsart": null|"bar"|"bank"|"paypal"}`.
//!   Die letzten drei kamen mit den wiederkehrenden Zahlungen (Entscheidung vom 13.12.2026); ältere Zeilen ohne sie
//!   gelten weiter (fehlt = null). Beim Ändern bleiben unbekannte Felder der alten Vorlage erhalten.
//! - Fällig ist eine aktive Zahlung, sobald naechstes_datum ≤ heute (Ein- & Ausgänge › „Fällig“). Gebucht wird NIE
//!   automatisch (Ist-Prinzip): „Buchen“ öffnet die Erfassen-Schublade, buchungen.rs legt die Buchung mit
//!   wiederkehrend_id an und rückt hier in derselben Transaktion die Fälligkeit um einen Schritt weiter
//!   (`gebucht_in`); „Überspringen“ rückt ohne Buchung weiter (`wk_ueberspringen`), „Rückgängig“ setzt zurück
//!   (`wk_zuruecksetzen`). Weitergerückt wird nur, wenn naechstes_datum noch die gemeldete Fälligkeit ist – sonst Fehler
//!   (kein doppeltes Buchen aus einer veralteten Liste). Ein Storno der Buchung ändert die Zahlung nicht.
//! - Vorhandene Buchungen (Entscheidung vom 13.12.2026): „Wiederholen“ in der Erfassen-Schublade legt aus der Buchung
//!   eine neue Zahlung an oder ordnet sie einer vorhandenen zu (`wiederholen_in`, in der Transaktion des Speicherns);
//!   „Schon gebucht? Zuordnen“ an einer fälligen Zahlung verknüpft eine vorhandene Buchung und rückt weiter
//!   (`wk_zuordnen`, gleiche Sperre wie „Buchen“); „Verknüpfung lösen“ (`verknuepfung_loesen`) setzt nur
//!   buchungen.wiederkehrend_id zurück, die Fälligkeit bleibt. Festgeschriebene (Trigger aus 0004), stornierte Buchungen
//!   und Storno-Gegenbuchungen werden nie umgehängt.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::SqliteConnection;
use tauri_plugin_sql::DbInstances;

use crate::buchungen::{
    datum_de, datum_lesen, festgeschrieben_bis, in_transaktion, ist_festgeschrieben,
    protokollieren, verbindung, zeile_json,
};
use crate::datenbank::{self, db_fehler};

/// Höchstbetrag je Posten (1 Mio. €) – schützt vor Tippfehlern mit vielen Nullen.
const BETRAG_MAX: i64 = 100_000_000;
const TEXT_MAX: usize = 80;
pub const RHYTHMEN: &[&str] = &[
    "monatlich",
    "vierteljaehrlich",
    "halbjaehrlich",
    "jaehrlich",
];
const ZAHLUNGSARTEN: &[&str] = &["bar", "bank", "paypal"];

/// Monate je Schritt; None bei unbekanntem Rhythmus.
pub fn rhythmus_monate(rhythmus: &str) -> Option<i64> {
    match rhythmus {
        "monatlich" => Some(1),
        "vierteljaehrlich" => Some(3),
        "halbjaehrlich" => Some(6),
        "jaehrlich" => Some(12),
        _ => None,
    }
}

/// Nächste Fälligkeit nach `datum`: ein Schritt des Rhythmus weiter, am Tag `tag` (1–31) bzw. am Monatsende
/// (31. ⇒ 28./29.2., 30.4.). Wie `wiederkehrTermine` in src/lib/liquiditaet.ts.
pub fn naechster_termin(datum: &str, rhythmus: &str, tag: u32) -> Result<String, String> {
    let (jahr, monat, _) = datum_lesen("Fälligkeit", datum)?;
    let schritt =
        rhythmus_monate(rhythmus).ok_or_else(|| format!("Unbekannter Rhythmus „{rhythmus}“."))?;
    let i = jahr * 12 + i64::from(monat) - 1 + schritt;
    let (j, m) = (i.div_euclid(12), (i.rem_euclid(12) + 1) as u32);
    let t = tag.clamp(1, 31).min(tage_im_monat(j, m));
    Ok(format!("{j:04}-{m:02}-{t:02}"))
}

/// Antwort an das Frontend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct PostenErgebnis {
    pub id: i64,
    /// false, wenn sich nichts geändert hat (dann wurde weder geschrieben noch protokolliert)
    pub geaendert: bool,
}

fn text_pruefen(feld: &str, t: &str) -> Result<String, String> {
    let t = t.trim();
    if t.is_empty() {
        return Err(format!("Bitte {feld} eingeben."));
    }
    if t.chars().count() > TEXT_MAX {
        return Err(format!(
            "{feld} ist zu lang (höchstens {TEXT_MAX} Zeichen)."
        ));
    }
    Ok(t.to_string())
}

fn tage_im_monat(jahr: i64, monat: u32) -> u32 {
    let schalt = (jahr % 4 == 0 && jahr % 100 != 0) || jahr % 400 == 0;
    match monat {
        2 if schalt => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        _ => 31,
    }
}

/* ---------- Planposten ---------- */

/// Eingabe aus der Liquidität (src/lib/queries/liquiditaet.ts → PlanpostenDaten).
#[derive(Debug, Clone, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PlanpostenEingabe {
    pub datum: String,
    pub text: String,
    /// negativ = Ausgabe
    pub betrag_cent: i64,
}

/// Geprüft: (datum, text, betrag_cent).
pub fn planposten_pruefen(
    d: &PlanpostenEingabe,
    heute: &str,
) -> Result<(String, String, i64), String> {
    datum_lesen("Datum", &d.datum)?;
    datum_lesen("Heutiges Datum", heute)?;
    if d.datum.as_str() <= heute {
        return Err("Planposten liegen in der Zukunft: bitte ein Datum nach heute wählen.".into());
    }
    let text = text_pruefen("eine Beschreibung", &d.text)?;
    if d.betrag_cent == 0 || d.betrag_cent.abs() > BETRAG_MAX {
        return Err("Bitte einen Betrag zwischen 0,01 € und 1.000.000 € eingeben.".into());
    }
    Ok((d.datum.clone(), text, d.betrag_cent))
}

fn planposten_felder(g: &(String, String, i64)) -> Vec<(&'static str, Value)> {
    vec![
        ("datum", Value::from(g.0.clone())),
        ("text", Value::from(g.1.clone())),
        ("betrag_cent", Value::from(g.2)),
    ]
}

pub async fn plan_anlegen(
    conn: &mut SqliteConnection,
    d: &PlanpostenEingabe,
    heute: &str,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    let g = planposten_pruefen(d, heute)?;
    in_transaktion(conn, async |tx| {
        let id = sqlx::query("INSERT INTO planposten (datum, text, betrag_cent) VALUES (?, ?, ?)")
            .bind(&g.0)
            .bind(&g.1)
            .bind(g.2)
            .execute(&mut *tx)
            .await
            .map_err(db_fehler)?
            .last_insert_rowid();
        neu_protokollieren(tx, "planposten", id, zeitpunkt).await
    })
    .await
}

pub async fn plan_aendern(
    conn: &mut SqliteConnection,
    id: i64,
    d: &PlanpostenEingabe,
    heute: &str,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    let neu = planposten_felder(&planposten_pruefen(d, heute)?);
    in_transaktion(conn, async |tx| {
        felder_aendern(tx, "planposten", id, &neu, zeitpunkt, PLAN_FEHLT).await
    })
    .await
}

const PLAN_FEHLT: &str = "Den Planposten gibt es nicht (mehr).";
const WK_FEHLT: &str = "Die wiederkehrende Zahlung gibt es nicht (mehr).";

pub async fn plan_loeschen(
    conn: &mut SqliteConnection,
    id: i64,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    in_transaktion(conn, async |tx| {
        loeschen_in(tx, "planposten", id, zeitpunkt, PLAN_FEHLT).await
    })
    .await
}

/* ---------- Wiederkehrende Zahlungen ---------- */

/// Eingabe aus Einstellungen › Ein- & Ausgänge › Wiederkehrende Zahlungen (src/lib/queries/liquiditaet.ts →
/// WiederkehrendDaten). Die drei optionalen Felder am Ende dürfen fehlen (ältere Aufrufer, Demo-Daten).
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WiederkehrendEingabe {
    pub name: String,
    /// > 0, Richtung über `typ`
    pub betrag_cent: i64,
    /// 'einnahme' | 'ausgabe'
    pub typ: String,
    pub kategorie_id: Option<i64>,
    pub rhythmus: String,
    /// Anker: erster (nächster) Termin
    pub naechstes_datum: String,
    /// Tag im Monat (1–31); fehlt er, der Tag von `naechstes_datum`
    #[serde(default)]
    pub tag: Option<u32>,
    pub aktiv: bool,
    /// nur Ausgaben: Geschäft (Freitext wie buchungen.lieferant)
    #[serde(default)]
    pub lieferant: Option<String>,
    /// nur Einnahmen: Kunde per ID (nie per Name)
    #[serde(default)]
    pub kunde_id: Option<i64>,
    /// 'bar' | 'bank' | 'paypal'; None = beim Buchen die Vorgabe der Schublade
    #[serde(default)]
    pub zahlungsart: Option<String>,
}

/// Geprüfte Eingabe: Vorlage (nur die Felder von Version 1), rhythmus, naechstes_datum, aktiv.
#[derive(Debug, Clone, PartialEq)]
pub struct WiederkehrendGeprueft {
    pub vorlage: Map<String, Value>,
    pub rhythmus: String,
    pub naechstes_datum: String,
    pub aktiv: bool,
}

/// Prüft ohne Datenbank (Kategorie prüft `kategorie_pruefen` in der Transaktion).
pub fn wiederkehrend_pruefen(d: &WiederkehrendEingabe) -> Result<WiederkehrendGeprueft, String> {
    let name = text_pruefen("einen Namen", &d.name)?;
    if d.betrag_cent <= 0 || d.betrag_cent > BETRAG_MAX {
        return Err("Bitte einen Betrag zwischen 0,01 € und 1.000.000 € eingeben.".into());
    }
    if d.typ != "einnahme" && d.typ != "ausgabe" {
        return Err(format!("Unbekannter Typ „{}“.", d.typ));
    }
    if !RHYTHMEN.contains(&d.rhythmus.as_str()) {
        return Err(format!("Unbekannter Rhythmus „{}“.", d.rhythmus));
    }
    let (jahr, monat, tag_datum) = datum_lesen("Nächste Zahlung", &d.naechstes_datum)?;
    let tag = d.tag.unwrap_or(tag_datum);
    // Der Anker muss zum Tag passen: 31. ⇒ im Februar der 28./29., sonst genau der Tag
    if !(1..=31).contains(&tag) || tag.min(tage_im_monat(jahr, monat)) != tag_datum {
        return Err("Tag und Datum der nächsten Zahlung passen nicht zusammen.".into());
    }
    if let Some(k) = d.kategorie_id
        && k < 1
    {
        return Err("Unbekannte Kategorie.".into());
    }
    let lieferant = d
        .lieferant
        .as_deref()
        .map(str::trim)
        .filter(|t| !t.is_empty());
    if let Some(l) = lieferant {
        if d.typ != "ausgabe" {
            return Err("Ein Geschäft gibt es nur bei Ausgaben.".into());
        }
        if l.chars().count() > TEXT_MAX {
            return Err(format!(
                "Das Geschäft ist zu lang (höchstens {TEXT_MAX} Zeichen)."
            ));
        }
    }
    if let Some(k) = d.kunde_id {
        if d.typ != "einnahme" {
            return Err("Einen Kunden gibt es nur bei Einnahmen.".into());
        }
        if k < 1 {
            return Err("Den gewählten Kunden gibt es nicht.".into());
        }
    }
    if let Some(z) = &d.zahlungsart
        && !ZAHLUNGSARTEN.contains(&z.as_str())
    {
        return Err(format!("Unbekannter Zahlungsweg „{z}“."));
    }
    let mut vorlage = Map::new();
    vorlage.insert("name".into(), Value::from(name));
    vorlage.insert("betrag_cent".into(), Value::from(d.betrag_cent));
    vorlage.insert("typ".into(), Value::from(d.typ.clone()));
    vorlage.insert(
        "kategorie_id".into(),
        d.kategorie_id.map_or(Value::Null, Value::from),
    );
    vorlage.insert("tag".into(), Value::from(tag));
    // immer geschrieben (auch null), damit Ändern ein entferntes Geschäft usw. wirklich entfernt
    vorlage.insert(
        "lieferant".into(),
        lieferant.map_or(Value::Null, Value::from),
    );
    vorlage.insert(
        "kunde_id".into(),
        d.kunde_id.map_or(Value::Null, Value::from),
    );
    vorlage.insert(
        "zahlungsart".into(),
        d.zahlungsart.clone().map_or(Value::Null, Value::from),
    );
    Ok(WiederkehrendGeprueft {
        vorlage,
        rhythmus: d.rhythmus.clone(),
        naechstes_datum: d.naechstes_datum.clone(),
        aktiv: d.aktiv,
    })
}

/// Kategorie muss es geben und zum Typ passen.
pub async fn kategorie_pruefen(
    tx: &mut SqliteConnection,
    vorlage: &Map<String, Value>,
) -> Result<(), String> {
    let Some(k) = vorlage.get("kategorie_id").and_then(Value::as_i64) else {
        return Ok(());
    };
    let typ: Option<String> = sqlx::query_scalar("SELECT typ FROM kategorien WHERE id = ?")
        .bind(k)
        .fetch_optional(&mut *tx)
        .await
        .map_err(db_fehler)?;
    match typ {
        Some(t) if vorlage.get("typ").and_then(Value::as_str) == Some(t.as_str()) => {}
        Some(_) => return Err("Die Kategorie passt nicht zu Einnahme/Ausgabe.".into()),
        None => return Err("Unbekannte Kategorie.".into()),
    }
    Ok(())
}

/// Kategorie (siehe oben) und Kunde (muss es geben) der Vorlage prüfen.
pub async fn bezuege_pruefen(
    tx: &mut SqliteConnection,
    vorlage: &Map<String, Value>,
) -> Result<(), String> {
    kategorie_pruefen(tx, vorlage).await?;
    if let Some(k) = vorlage.get("kunde_id").and_then(Value::as_i64) {
        let da: Option<i64> = sqlx::query_scalar("SELECT id FROM kunden WHERE id = ?")
            .bind(k)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_fehler)?;
        if da.is_none() {
            return Err("Den gewählten Kunden gibt es nicht.".into());
        }
    }
    Ok(())
}

fn als_json(m: &Map<String, Value>) -> String {
    Value::Object(m.clone()).to_string()
}

pub async fn wk_anlegen(
    conn: &mut SqliteConnection,
    d: &WiederkehrendEingabe,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    let g = wiederkehrend_pruefen(d)?;
    in_transaktion(conn, async |tx| {
        bezuege_pruefen(tx, &g.vorlage).await?;
        let id = einfuegen_in(tx, &g).await?;
        neu_protokollieren(tx, "wiederkehrend", id, zeitpunkt).await
    })
    .await
}

async fn einfuegen_in(tx: &mut SqliteConnection, g: &WiederkehrendGeprueft) -> Result<i64, String> {
    Ok(sqlx::query(
        "INSERT INTO wiederkehrend (vorlage_json, rhythmus, naechstes_datum, aktiv) VALUES (?, ?, ?, ?)",
    )
    .bind(als_json(&g.vorlage))
    .bind(&g.rhythmus)
    .bind(&g.naechstes_datum)
    .bind(i64::from(g.aktiv))
    .execute(&mut *tx)
    .await
    .map_err(db_fehler)?
    .last_insert_rowid())
}

pub async fn wk_aendern(
    conn: &mut SqliteConnection,
    id: i64,
    d: &WiederkehrendEingabe,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    let g = wiederkehrend_pruefen(d)?;
    in_transaktion(conn, async |tx| {
        bezuege_pruefen(tx, &g.vorlage).await?;
        let Some(alt) = zeile_json(tx, "wiederkehrend", id).await? else {
            return Err(WK_FEHLT.into());
        };
        // Zusatzfelder späterer Versionen behalten, die bekannten überschreiben
        let mut vorlage = alt
            .get("vorlage_json")
            .and_then(Value::as_str)
            .and_then(|t| serde_json::from_str::<Map<String, Value>>(t).ok())
            .unwrap_or_default();
        vorlage.extend(g.vorlage.clone());
        let neu = [
            ("vorlage_json", Value::from(als_json(&vorlage))),
            ("rhythmus", Value::from(g.rhythmus.clone())),
            ("naechstes_datum", Value::from(g.naechstes_datum.clone())),
            ("aktiv", Value::from(i64::from(g.aktiv))),
        ];
        felder_aendern(tx, "wiederkehrend", id, &neu, zeitpunkt, WK_FEHLT).await
    })
    .await
}

/// Nur ein-/ausschalten (Schalter in der Liste).
pub async fn wk_aktiv(
    conn: &mut SqliteConnection,
    id: i64,
    aktiv: bool,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    let neu = [("aktiv", Value::from(i64::from(aktiv)))];
    in_transaktion(conn, async |tx| {
        felder_aendern(tx, "wiederkehrend", id, &neu, zeitpunkt, WK_FEHLT).await
    })
    .await
}

pub async fn wk_loeschen(
    conn: &mut SqliteConnection,
    id: i64,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    in_transaktion(conn, async |tx| {
        let gebucht: i64 =
            sqlx::query_scalar("SELECT count(*) FROM buchungen WHERE wiederkehrend_id = ?")
                .bind(id)
                .fetch_one(&mut *tx)
                .await
                .map_err(db_fehler)?;
        if gebucht > 0 {
            return Err(
                "Auf diese wiederkehrende Zahlung verweisen schon Buchungen. Bitte pausieren statt löschen."
                    .into(),
            );
        }
        loeschen_in(tx, "wiederkehrend", id, zeitpunkt, WK_FEHLT).await
    })
    .await
}

/* ---------- Fällig: buchen, überspringen, zurücksetzen ---------- */

/// Bezug einer neuen Buchung auf eine fällige wiederkehrende Zahlung (BuchungEingabe.wiederkehrend).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct WiederkehrendBezug {
    pub id: i64,
    /// die Fälligkeit, die gebucht wird ('YYYY-MM-DD') – muss noch naechstes_datum der Zahlung sein
    pub faellig: String,
}

/// Ergebnis eines Schritts (gebucht, übersprungen, zurückgesetzt): Fälligkeit vorher und jetzt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WkSchritt {
    pub id: i64,
    pub vorher: String,
    pub naechstes_datum: String,
}

/// Name, Typ, Rhythmus, nächste Fälligkeit und Tag einer wiederkehrenden Zahlung.
struct WkStand {
    name: String,
    typ: String,
    rhythmus: String,
    naechstes: String,
    tag: u32,
}

async fn wk_stand(tx: &mut SqliteConnection, id: i64) -> Result<WkStand, String> {
    let Some(z) = zeile_json(tx, "wiederkehrend", id).await? else {
        return Err(WK_FEHLT.into());
    };
    let text = |k: &str| {
        z.get(k)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let vorlage: Map<String, Value> =
        serde_json::from_str(&text("vorlage_json")).unwrap_or_default();
    let naechstes = text("naechstes_datum");
    let (_, _, tag_datum) = datum_lesen("Nächste Fälligkeit", &naechstes)?;
    let tag = vorlage
        .get("tag")
        .and_then(Value::as_u64)
        .and_then(|t| u32::try_from(t).ok())
        .filter(|t| (1..=31).contains(t))
        .unwrap_or(tag_datum);
    Ok(WkStand {
        name: vorlage
            .get("name")
            .and_then(Value::as_str)
            .unwrap_or("Wiederkehrende Zahlung")
            .to_string(),
        typ: vorlage
            .get("typ")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string(),
        rhythmus: text("rhythmus"),
        naechstes,
        tag,
    })
}

/// Setzt naechstes_datum von `vorher` auf `neu` und protokolliert es mit Anlass ('gebucht', 'uebersprungen',
/// 'rueckgaengig'; bei 'gebucht' mit der Buchung).
async fn faelligkeit_setzen(
    tx: &mut SqliteConnection,
    id: i64,
    vorher: &str,
    neu: &str,
    anlass: &str,
    buchung_id: Option<i64>,
    zeitpunkt: &str,
) -> Result<WkSchritt, String> {
    sqlx::query("UPDATE wiederkehrend SET naechstes_datum = ? WHERE id = ?")
        .bind(neu)
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    let mut alt = Map::new();
    alt.insert("naechstes_datum".into(), Value::from(vorher));
    let mut nachher = Map::new();
    nachher.insert("naechstes_datum".into(), Value::from(neu));
    nachher.insert("anlass".into(), Value::from(anlass));
    if let Some(b) = buchung_id {
        nachher.insert("buchung_id".into(), Value::from(b));
    }
    protokollieren(
        tx,
        zeitpunkt,
        "wiederkehrend",
        id,
        "geaendert",
        Some(&alt),
        Some(&nachher),
    )
    .await?;
    Ok(WkSchritt {
        id,
        vorher: vorher.to_string(),
        naechstes_datum: neu.to_string(),
    })
}

/// Rückt die Fälligkeit um einen Schritt weiter – nur, wenn sie noch `faellig` ist. Sonst Fehler (nichts geändert):
/// so bucht eine veraltete Liste bzw. ein zweiter Klick nie dieselbe Fälligkeit doppelt.
async fn weiterruecken_in(
    tx: &mut SqliteConnection,
    id: i64,
    faellig: &str,
    anlass: &str,
    buchung_id: Option<i64>,
    zeitpunkt: &str,
) -> Result<(WkStand, WkSchritt), String> {
    datum_lesen("Fälligkeit", faellig)?;
    let s = wk_stand(tx, id).await?;
    if s.naechstes != faellig {
        return Err(schon_erledigt(&s, faellig));
    }
    let neu = naechster_termin(&s.naechstes, &s.rhythmus, s.tag)?;
    let schritt =
        faelligkeit_setzen(tx, id, &s.naechstes, &neu, anlass, buchung_id, zeitpunkt).await?;
    Ok((s, schritt))
}

/// Aus buchungen.rs (`anlegen_in`), in DERSELBEN Transaktion VOR dem Anlegen der Buchung: Zahlung gibt es, Typ passt,
/// `faellig` ist noch ihre nächste Fälligkeit (sonst Fehler, es wird nichts gebucht).
pub(crate) async fn buchbar_pruefen(
    tx: &mut SqliteConnection,
    bezug: &WiederkehrendBezug,
    typ: &str,
) -> Result<(), String> {
    datum_lesen("Fälligkeit", &bezug.faellig)?;
    let s = wk_stand(tx, bezug.id).await?;
    typ_pruefen(&s, typ)?;
    if s.naechstes != bezug.faellig {
        return Err(schon_erledigt(&s, &bezug.faellig));
    }
    Ok(())
}

/// Die Buchung muss dieselbe Art haben wie die wiederkehrende Zahlung.
fn typ_pruefen(s: &WkStand, typ: &str) -> Result<(), String> {
    if s.typ == typ {
        return Ok(());
    }
    let art = if s.typ == "einnahme" {
        "eine Einnahme"
    } else {
        "eine Ausgabe"
    };
    Err(format!(
        "„{}“ ist {art} – bitte den Typ nicht ändern oder ohne Bezug neu erfassen.",
        s.name
    ))
}

fn schon_erledigt(s: &WkStand, faellig: &str) -> String {
    format!(
        "„{}“ ist für den {} schon gebucht oder übersprungen (nächste Fälligkeit: {}). Bitte die Liste neu laden.",
        s.name,
        datum_de(faellig),
        datum_de(&s.naechstes)
    )
}

/// Aus buchungen.rs (`anlegen_in`), in DERSELBEN Transaktion nach dem Anlegen der Buchung `buchung_id` (die schon
/// wiederkehrend_id trägt): eine Fälligkeit weiter.
pub(crate) async fn gebucht_in(
    tx: &mut SqliteConnection,
    bezug: &WiederkehrendBezug,
    buchung_id: i64,
    zeitpunkt: &str,
) -> Result<WkSchritt, String> {
    let (_, schritt) = weiterruecken_in(
        tx,
        bezug.id,
        &bezug.faellig,
        "gebucht",
        Some(buchung_id),
        zeitpunkt,
    )
    .await?;
    Ok(schritt)
}

/* ---------- Vorhandene Buchungen: wiederholen, zuordnen, lösen ---------- */

/// „Wiederholen“ aus der Erfassen-Schublade (BuchungEingabe.wiederholen): `art` 'neu' = aus dieser Buchung eine neue
/// wiederkehrende Zahlung im `rhythmus` anlegen; 'zuordnen' = einer vorhandenen (`id`) zuordnen.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Wiederholen {
    pub art: String,
    #[serde(default)]
    pub rhythmus: Option<String>,
    #[serde(default)]
    pub id: Option<i64>,
}

/// Prüft ohne Datenbank.
pub fn wiederholen_pruefen(w: &Wiederholen) -> Result<(), String> {
    match (w.art.as_str(), w.rhythmus.as_deref(), w.id) {
        ("neu", Some(r), None) if RHYTHMEN.contains(&r) => Ok(()),
        ("neu", Some(r), None) => Err(format!("Unbekannter Rhythmus „{r}“.")),
        ("zuordnen", None, Some(i)) if i >= 1 => Ok(()),
        ("neu" | "zuordnen", _, _) => Err(
            "Bitte bei „Wiederholen“ einen Rhythmus oder eine wiederkehrende Zahlung wählen."
                .into(),
        ),
        (a, _, _) => Err(format!("Unbekannte Auswahl „{a}“ bei „Wiederholen“.")),
    }
}

/// Antwort an das Frontend (Toast): zu welcher Zahlung die Buchung jetzt gehört.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WkVerknuepfung {
    pub id: i64,
    pub name: String,
    pub naechstes_datum: String,
    /// true = eben aus der Buchung angelegt
    pub neu: bool,
    /// true = die Fälligkeit ist dabei einen Schritt weitergerückt
    pub weitergerueckt: bool,
}

/// Was von einer Buchung für die Verknüpfung gebraucht wird.
struct VerknuepfbareBuchung {
    nummer: String,
    typ: String,
    datum: String,
    wiederkehrend_id: Option<i64>,
    zeile: Map<String, Value>,
}

/// Liest eine Buchung, deren Verknüpfung sich ändern darf: freie Zahlung (auch mit Beleg), kein Storno, nicht
/// storniert, nicht festgeschrieben (dort sperrt der Trigger aus 0004 jedes UPDATE).
async fn verknuepfbare_buchung(
    tx: &mut SqliteConnection,
    id: i64,
) -> Result<VerknuepfbareBuchung, String> {
    let Some(z) = zeile_json(tx, "buchungen", id).await? else {
        return Err("Die Buchung gibt es nicht (mehr).".into());
    };
    let text = |k: &str| {
        z.get(k)
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string()
    };
    let nummer = text("nummer");
    if text("art") != "zahlung" {
        return Err(format!(
            "Die Buchung {nummer} ist eine Abschreibung oder Pauschale und gehört zu keiner wiederkehrenden Zahlung."
        ));
    }
    if z.get("storno_von_id").and_then(Value::as_i64).is_some() {
        return Err(format!(
            "Die Buchung {nummer} ist ein Storno – ihre Verknüpfung folgt der stornierten Buchung."
        ));
    }
    let storniert: Option<i64> =
        sqlx::query_scalar("SELECT id FROM buchungen WHERE storno_von_id = ? LIMIT 1")
            .bind(id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_fehler)?;
    if storniert.is_some() {
        return Err(format!(
            "Die Buchung {nummer} ist storniert – ihre Verknüpfung bleibt, wie sie ist."
        ));
    }
    let datum = text("zahlungsdatum");
    let bis = festgeschrieben_bis(tx).await?;
    if z.get("festgeschrieben")
        .and_then(Value::as_i64)
        .unwrap_or(0)
        != 0
        || ist_festgeschrieben(&bis, &datum)
    {
        return Err(format!(
            "Die Buchung {nummer} liegt im festgeschriebenen Zeitraum – ihre Verknüpfung lässt sich nicht mehr ändern. \
             Eine neue wiederkehrende Zahlung lässt sich in den Einstellungen anlegen."
        ));
    }
    Ok(VerknuepfbareBuchung {
        nummer,
        typ: text("typ"),
        datum,
        wiederkehrend_id: z.get("wiederkehrend_id").and_then(Value::as_i64),
        zeile: z,
    })
}

/// Setzt buchungen.wiederkehrend_id und protokolliert es an der Buchung.
async fn verknuepfung_setzen(
    tx: &mut SqliteConnection,
    buchung_id: i64,
    alt: Option<i64>,
    neu: Option<i64>,
    zeitpunkt: &str,
) -> Result<(), String> {
    sqlx::query("UPDATE buchungen SET wiederkehrend_id = ? WHERE id = ?")
        .bind(neu)
        .bind(buchung_id)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    let mut a = Map::new();
    a.insert(
        "wiederkehrend_id".into(),
        alt.map_or(Value::Null, Value::from),
    );
    let mut n = Map::new();
    n.insert(
        "wiederkehrend_id".into(),
        neu.map_or(Value::Null, Value::from),
    );
    protokollieren(
        tx,
        zeitpunkt,
        "buchungen",
        buchung_id,
        "geaendert",
        Some(&a),
        Some(&n),
    )
    .await
}

/// Tage seit 1970-01-01 (proleptischer Gregorianischer Kalender).
fn tag_nummer(iso: &str) -> Result<i64, String> {
    let (j, m, t) = datum_lesen("Datum", iso)?;
    let (j, m) = if m <= 2 {
        (j - 1, i64::from(m) + 9)
    } else {
        (j, i64::from(m) - 3)
    };
    let era = j.div_euclid(400);
    let yoe = j - era * 400;
    let doy = (153 * m + 2) / 5 + i64::from(t) - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Ok(era * 146_097 + doe - 719_468)
}

/// Gehört eine Buchung vom `datum` zur Fälligkeit `naechstes`? Ja, wenn sie höchstens einen halben Schritt davor oder
/// danach liegt (monatlich 15, vierteljährlich 45, halbjährlich 91, jährlich 182 Tage). Dann rückt „Zuordnen“ aus der
/// Schublade die Fälligkeit weiter, damit sie nicht noch einmal unter „Fällig“ steht; eine ältere Buchung nicht.
pub fn im_fenster(datum: &str, naechstes: &str, rhythmus: &str) -> Result<bool, String> {
    let monate =
        rhythmus_monate(rhythmus).ok_or_else(|| format!("Unbekannter Rhythmus „{rhythmus}“."))?;
    Ok((tag_nummer(datum)? - tag_nummer(naechstes)?).abs() <= monate * 365 / 24)
}

/// Aus buchungen.rs nach dem Anlegen bzw. Ändern der Buchung `buchung_id`, in DERSELBEN Transaktion: „Wiederholen“.
/// 'neu': Zahlung aus Art, Beschreibung, Betrag, Kategorie, Geschäft bzw. Kunde und Zahlungsweg der Buchung, nächste
/// Fälligkeit = Zahlungsdatum + ein Schritt (Monatsende gekappt, Tag = Tag des Zahlungsdatums), Buchung verknüpft.
/// 'zuordnen': Buchung verknüpft; liegt sie im Fenster der nächsten Fälligkeit (`im_fenster`), einen Schritt weiter.
pub(crate) async fn wiederholen_in(
    tx: &mut SqliteConnection,
    buchung_id: i64,
    w: &Wiederholen,
    zeitpunkt: &str,
) -> Result<WkVerknuepfung, String> {
    wiederholen_pruefen(w)?;
    let b = verknuepfbare_buchung(tx, buchung_id).await?;
    if w.art == "neu" {
        if let Some(v) = b.wiederkehrend_id {
            let s = wk_stand(tx, v).await?;
            return Err(format!(
                "Die Buchung {} gehört schon zu „{}“ – erst die Verknüpfung lösen.",
                b.nummer, s.name
            ));
        }
        let text = |k: &str| b.zeile.get(k).and_then(Value::as_str).map(String::from);
        let zahl = |k: &str| b.zeile.get(k).and_then(Value::as_i64);
        let name = text("beschreibung").unwrap_or_default().trim().to_string();
        if name.chars().count() > TEXT_MAX {
            return Err(format!(
                "Für „Wiederholen“ ist die Beschreibung zu lang (höchstens {TEXT_MAX} Zeichen)."
            ));
        }
        let rhythmus = w.rhythmus.clone().unwrap_or_default();
        let (_, _, tag) = datum_lesen("Zahlungsdatum", &b.datum)?;
        let einnahme = b.typ == "einnahme";
        let d = WiederkehrendEingabe {
            name: name.clone(),
            betrag_cent: zahl("betrag_cent").unwrap_or(0),
            typ: b.typ.clone(),
            kategorie_id: zahl("kategorie_id"),
            naechstes_datum: naechster_termin(&b.datum, &rhythmus, tag)?,
            rhythmus,
            tag: Some(tag),
            aktiv: true,
            lieferant: if einnahme { None } else { text("lieferant") },
            kunde_id: if einnahme { zahl("kunde_id") } else { None },
            zahlungsart: text("zahlungsart"),
        };
        let g = wiederkehrend_pruefen(&d)?;
        bezuege_pruefen(tx, &g.vorlage).await?;
        let id = einfuegen_in(tx, &g).await?;
        neu_protokollieren(tx, "wiederkehrend", id, zeitpunkt).await?;
        verknuepfung_setzen(tx, buchung_id, None, Some(id), zeitpunkt).await?;
        return Ok(WkVerknuepfung {
            id,
            name,
            naechstes_datum: g.naechstes_datum,
            neu: true,
            weitergerueckt: false,
        });
    }
    let id = w.id.unwrap_or_default();
    let s = wk_stand(tx, id).await?;
    typ_pruefen(&s, &b.typ)?;
    let fertig = |naechstes: &str, weiter: bool| WkVerknuepfung {
        id,
        name: s.name.clone(),
        naechstes_datum: naechstes.to_string(),
        neu: false,
        weitergerueckt: weiter,
    };
    match b.wiederkehrend_id {
        Some(v) if v == id => return Ok(fertig(&s.naechstes, false)),
        Some(v) => {
            let andere = wk_stand(tx, v).await?;
            return Err(format!(
                "Die Buchung {} gehört schon zu „{}“ – erst die Verknüpfung lösen.",
                b.nummer, andere.name
            ));
        }
        None => {}
    }
    verknuepfung_setzen(tx, buchung_id, None, Some(id), zeitpunkt).await?;
    if im_fenster(&b.datum, &s.naechstes, &s.rhythmus)? {
        let neu = naechster_termin(&s.naechstes, &s.rhythmus, s.tag)?;
        faelligkeit_setzen(
            tx,
            id,
            &s.naechstes,
            &neu,
            "zugeordnet",
            Some(buchung_id),
            zeitpunkt,
        )
        .await?;
        return Ok(fertig(&neu, true));
    }
    Ok(fertig(&s.naechstes, false))
}

/// Ein- & Ausgänge › Fällig › „Schon gebucht? Zuordnen“: die vorhandene Buchung `buchung_id` gehört zur Fälligkeit
/// `faellig` – verknüpfen und einen Schritt weiter, nur wenn `faellig` noch die nächste Fälligkeit ist (wie „Buchen“).
pub async fn wk_zuordnen(
    conn: &mut SqliteConnection,
    id: i64,
    faellig: &str,
    buchung_id: i64,
    zeitpunkt: &str,
) -> Result<WkSchritt, String> {
    in_transaktion(conn, async |tx| {
        let b = verknuepfbare_buchung(tx, buchung_id).await?;
        if b.wiederkehrend_id.is_some() {
            return Err(format!(
                "Die Buchung {} gehört schon zu einer wiederkehrenden Zahlung.",
                b.nummer
            ));
        }
        let bezug = WiederkehrendBezug {
            id,
            faellig: faellig.to_string(),
        };
        buchbar_pruefen(tx, &bezug, &b.typ).await?;
        verknuepfung_setzen(tx, buchung_id, None, Some(id), zeitpunkt).await?;
        let (_, schritt) =
            weiterruecken_in(tx, id, faellig, "zugeordnet", Some(buchung_id), zeitpunkt).await?;
        Ok(schritt)
    })
    .await
}

/// „Verknüpfung lösen“ (Erfassen-Schublade): die Buchung gehört zu keiner wiederkehrenden Zahlung mehr. Die Zahlung
/// und ihre Fälligkeit bleiben unverändert. Antwort: die ID der bisherigen Zahlung.
pub async fn verknuepfung_loesen(
    conn: &mut SqliteConnection,
    buchung_id: i64,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    in_transaktion(conn, async |tx| {
        let b = verknuepfbare_buchung(tx, buchung_id).await?;
        let Some(v) = b.wiederkehrend_id else {
            return Err(format!(
                "Die Buchung {} gehört zu keiner wiederkehrenden Zahlung.",
                b.nummer
            ));
        };
        verknuepfung_setzen(tx, buchung_id, Some(v), None, zeitpunkt).await?;
        Ok(PostenErgebnis {
            id: v,
            geaendert: true,
        })
    })
    .await
}

/// „Überspringen“: eine Fälligkeit weiter, ohne Buchung.
pub async fn wk_ueberspringen(
    conn: &mut SqliteConnection,
    id: i64,
    faellig: &str,
    zeitpunkt: &str,
) -> Result<WkSchritt, String> {
    in_transaktion(conn, async |tx| {
        let (_, schritt) =
            weiterruecken_in(tx, id, faellig, "uebersprungen", None, zeitpunkt).await?;
        Ok(schritt)
    })
    .await
}

/// „Rückgängig“ (nach Überspringen bzw. nach dem Storno einer eben gebuchten Fälligkeit): zurück auf `vorher`, nur wenn
/// die Fälligkeit seitdem unverändert `nachher` ist.
pub async fn wk_zuruecksetzen(
    conn: &mut SqliteConnection,
    id: i64,
    vorher: &str,
    nachher: &str,
    zeitpunkt: &str,
) -> Result<WkSchritt, String> {
    datum_lesen("Fälligkeit", vorher)?;
    datum_lesen("Fälligkeit", nachher)?;
    in_transaktion(conn, async |tx| {
        let s = wk_stand(tx, id).await?;
        if s.naechstes != nachher {
            return Err(format!(
                "„{}“ wurde inzwischen geändert (nächste Fälligkeit: {}) – nicht zurückgesetzt.",
                s.name,
                datum_de(&s.naechstes)
            ));
        }
        faelligkeit_setzen(tx, id, nachher, vorher, "rueckgaengig", None, zeitpunkt).await
    })
    .await
}

/* ---------- Gemeinsam: Protokoll, Ändern, Löschen ---------- */

async fn neu_protokollieren(
    tx: &mut SqliteConnection,
    tabelle: &'static str,
    id: i64,
    zeitpunkt: &str,
) -> Result<PostenErgebnis, String> {
    let neu = zeile_json(tx, tabelle, id).await?;
    protokollieren(tx, zeitpunkt, tabelle, id, "neu", None, neu.as_ref()).await?;
    Ok(PostenErgebnis {
        id,
        geaendert: true,
    })
}

/// Übernimmt `neu` (Spalte ⇒ Wert) und protokolliert nur die wirklich geänderten Felder (wie kunden.rs).
/// Spalten- und Tabellennamen sind feste Texte, nie Eingaben.
async fn felder_aendern(
    tx: &mut SqliteConnection,
    tabelle: &'static str,
    id: i64,
    neu: &[(&'static str, Value)],
    zeitpunkt: &str,
    fehlt: &str,
) -> Result<PostenErgebnis, String> {
    let Some(alt) = zeile_json(tx, tabelle, id).await? else {
        return Err(fehlt.into());
    };
    let mut diff_alt = Map::new();
    let mut diff_neu = Map::new();
    for (k, v) in neu {
        let vorher = alt.get(*k).cloned().unwrap_or(Value::Null);
        if &vorher != v {
            diff_alt.insert((*k).into(), vorher);
            diff_neu.insert((*k).into(), v.clone());
        }
    }
    if diff_neu.is_empty() {
        return Ok(PostenErgebnis {
            id,
            geaendert: false,
        });
    }
    let sql = format!(
        "UPDATE {tabelle} SET {} WHERE id = ?",
        diff_neu
            .keys()
            .map(|k| format!("{k} = ?"))
            .collect::<Vec<_>>()
            .join(", ")
    );
    let mut q = sqlx::query(&sql);
    for v in diff_neu.values() {
        q = match v {
            Value::String(s) => q.bind(s.clone()),
            Value::Number(n) if n.is_i64() => q.bind(n.as_i64()),
            Value::Null => q.bind(None::<i64>),
            _ => {
                return Err(format!(
                    "{tabelle}: Wert {v} kann nicht gespeichert werden."
                ));
            }
        };
    }
    q.bind(id).execute(&mut *tx).await.map_err(db_fehler)?;
    protokollieren(
        tx,
        zeitpunkt,
        tabelle,
        id,
        "geaendert",
        Some(&diff_alt),
        Some(&diff_neu),
    )
    .await?;
    Ok(PostenErgebnis {
        id,
        geaendert: true,
    })
}

async fn loeschen_in(
    tx: &mut SqliteConnection,
    tabelle: &'static str,
    id: i64,
    zeitpunkt: &str,
    fehlt: &str,
) -> Result<PostenErgebnis, String> {
    let Some(alt) = zeile_json(tx, tabelle, id).await? else {
        return Err(fehlt.into());
    };
    sqlx::query(&format!("DELETE FROM {tabelle} WHERE id = ?"))
        .bind(id)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    protokollieren(tx, zeitpunkt, tabelle, id, "geloescht", Some(&alt), None).await?;
    Ok(PostenErgebnis {
        id,
        geaendert: true,
    })
}

/* ---------- Tauri-Commands (dünne Hüllen) ---------- */

/// Frontend: `invoke('planposten_anlegen', { daten, heute })`.
#[tauri::command]
pub async fn planposten_anlegen(
    instanzen: tauri::State<'_, DbInstances>,
    daten: PlanpostenEingabe,
    heute: String,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    plan_anlegen(&mut c, &daten, &heute, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('planposten_aendern', { id, daten, heute })`.
#[tauri::command]
pub async fn planposten_aendern(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    daten: PlanpostenEingabe,
    heute: String,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    plan_aendern(&mut c, id, &daten, &heute, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('planposten_loeschen', { id })`.
#[tauri::command]
pub async fn planposten_loeschen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    plan_loeschen(&mut c, id, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_anlegen', { daten })`.
#[tauri::command]
pub async fn wiederkehrend_anlegen(
    instanzen: tauri::State<'_, DbInstances>,
    daten: WiederkehrendEingabe,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_anlegen(&mut c, &daten, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_aendern', { id, daten })`.
#[tauri::command]
pub async fn wiederkehrend_aendern(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    daten: WiederkehrendEingabe,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_aendern(&mut c, id, &daten, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_aktiv', { id, aktiv })`.
#[tauri::command]
pub async fn wiederkehrend_aktiv(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    aktiv: bool,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_aktiv(&mut c, id, aktiv, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_loeschen', { id })`.
#[tauri::command]
pub async fn wiederkehrend_loeschen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_loeschen(&mut c, id, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_ueberspringen', { id, faellig })`.
#[tauri::command]
pub async fn wiederkehrend_ueberspringen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    faellig: String,
) -> Result<WkSchritt, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_ueberspringen(&mut c, id, &faellig, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_zuordnen', { id, faellig, buchungId })`.
#[tauri::command]
pub async fn wiederkehrend_zuordnen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    faellig: String,
    buchung_id: i64,
) -> Result<WkSchritt, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_zuordnen(&mut c, id, &faellig, buchung_id, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('buchung_wiederkehrend_loesen', { id })` (id = Buchung).
#[tauri::command]
pub async fn buchung_wiederkehrend_loesen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
) -> Result<PostenErgebnis, String> {
    let mut c = verbindung(&instanzen).await?;
    verknuepfung_loesen(&mut c, id, &datenbank::zeitstempel()).await
}

/// Frontend: `invoke('wiederkehrend_zuruecksetzen', { id, vorher, nachher })`.
#[tauri::command]
pub async fn wiederkehrend_zuruecksetzen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    vorher: String,
    nachher: String,
) -> Result<WkSchritt, String> {
    let mut c = verbindung(&instanzen).await?;
    wk_zuruecksetzen(&mut c, id, &vorher, &nachher, &datenbank::zeitstempel()).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::datenbank::testhilfe::test_db;

    const HEUTE: &str = "2026-10-18";
    const JETZT: &str = "2026-10-18T08:00:00Z";
    const SPAETER: &str = "2026-10-19T09:30:00Z";

    fn lauf<F: std::future::Future<Output = ()>>(f: F) {
        tauri::async_runtime::block_on(f);
    }

    fn maeher() -> PlanpostenEingabe {
        PlanpostenEingabe {
            datum: "2026-11-14".into(),
            text: "  Aufsitzmäher (gebraucht) ".into(),
            betrag_cent: -149_000,
        }
    }

    fn handy() -> WiederkehrendEingabe {
        WiederkehrendEingabe {
            name: " Handyvertrag ".into(),
            betrag_cent: 2_999,
            typ: "ausgabe".into(),
            kategorie_id: Some(4),
            rhythmus: "monatlich".into(),
            naechstes_datum: "2026-10-20".into(),
            tag: None,
            aktiv: true,
            ..Default::default()
        }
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

    #[test]
    fn planposten_anlegen_aendern_loeschen_mit_protokoll() {
        lauf(async {
            let mut c = test_db().await;
            let e = plan_anlegen(&mut c, &maeher(), HEUTE, JETZT).await.unwrap();
            assert!(e.geaendert);
            let z: (String, String, i64) =
                sqlx::query_as("SELECT datum, text, betrag_cent FROM planposten WHERE id = ?")
                    .bind(e.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(
                z,
                (
                    "2026-11-14".into(),
                    "Aufsitzmäher (gebraucht)".into(),
                    -149_000
                )
            );

            // nur das Datum ändern: nur das Datum im Protokoll
            let spaeter = PlanpostenEingabe {
                datum: "2026-12-14".into(),
                ..maeher()
            };
            assert!(
                plan_aendern(&mut c, e.id, &spaeter, HEUTE, SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );
            // gleiche Daten: nichts
            assert!(
                !plan_aendern(&mut c, e.id, &spaeter, HEUTE, SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );
            plan_loeschen(&mut c, e.id, SPAETER).await.unwrap();
            let anzahl: i64 = sqlx::query_scalar("SELECT count(*) FROM planposten")
                .fetch_one(&mut c)
                .await
                .unwrap();
            assert_eq!(anzahl, 0);

            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 3);
            assert_eq!(
                (p[0].0.as_str(), p[0].1, p[0].2.as_str()),
                ("planposten", e.id, "neu")
            );
            assert_eq!(json(&p[0].4)["betrag_cent"], -149_000);
            assert_eq!(p[1].2, "geaendert");
            assert_eq!(json(&p[1].3), serde_json::json!({ "datum": "2026-11-14" }));
            assert_eq!(json(&p[1].4), serde_json::json!({ "datum": "2026-12-14" }));
            assert_eq!(p[2].2, "geloescht");
            assert_eq!(json(&p[2].3)["text"], "Aufsitzmäher (gebraucht)");
            assert!(p[2].4.is_none());

            assert_eq!(
                plan_loeschen(&mut c, e.id, SPAETER).await.unwrap_err(),
                PLAN_FEHLT
            );
            assert_eq!(
                plan_aendern(&mut c, 99, &maeher(), HEUTE, SPAETER)
                    .await
                    .unwrap_err(),
                PLAN_FEHLT
            );
        });
    }

    #[test]
    fn planposten_pruefen_lehnt_ungueltiges_ab() {
        let p = |datum: &str, text: &str, betrag_cent| PlanpostenEingabe {
            datum: datum.into(),
            text: text.into(),
            betrag_cent,
        };
        assert!(planposten_pruefen(&p("2026-10-19", "x", 1), HEUTE).is_ok());
        assert!(planposten_pruefen(&p("2026-10-18", "x", 1), HEUTE).is_err());
        assert!(planposten_pruefen(&p("2026-02-30", "x", 1), HEUTE).is_err());
        assert!(planposten_pruefen(&p("2026-11-01", "  ", 1), HEUTE).is_err());
        assert!(planposten_pruefen(&p("2026-11-01", &"x".repeat(81), 1), HEUTE).is_err());
        assert!(planposten_pruefen(&p("2026-11-01", "x", 0), HEUTE).is_err());
        assert!(planposten_pruefen(&p("2026-11-01", "x", -100_000_001), HEUTE).is_err());
        assert!(planposten_pruefen(&p("2026-11-01", "x", -100_000_000), HEUTE).is_ok());
    }

    #[test]
    fn wiederkehrend_pruefen_tag_und_datum() {
        let g = wiederkehrend_pruefen(&handy()).unwrap();
        assert_eq!(
            Value::Object(g.vorlage),
            serde_json::json!({ "name": "Handyvertrag", "betrag_cent": 2999, "typ": "ausgabe", "kategorie_id": 4, "tag": 20,
                "lieferant": null, "kunde_id": null, "zahlungsart": null })
        );
        // der 31. mit Anker im Februar
        let ende = WiederkehrendEingabe {
            naechstes_datum: "2027-02-28".into(),
            tag: Some(31),
            ..handy()
        };
        assert_eq!(wiederkehrend_pruefen(&ende).unwrap().vorlage["tag"], 31);
        for kaputt in [
            WiederkehrendEingabe {
                tag: Some(21),
                ..handy()
            },
            WiederkehrendEingabe {
                naechstes_datum: "2027-02-27".into(),
                tag: Some(31),
                ..handy()
            },
            WiederkehrendEingabe {
                tag: Some(0),
                naechstes_datum: "2026-10-01".into(),
                ..handy()
            },
            WiederkehrendEingabe {
                rhythmus: "woechentlich".into(),
                ..handy()
            },
            WiederkehrendEingabe {
                typ: "privat".into(),
                ..handy()
            },
            WiederkehrendEingabe {
                betrag_cent: 0,
                ..handy()
            },
            WiederkehrendEingabe {
                betrag_cent: -2_999,
                ..handy()
            },
            WiederkehrendEingabe {
                name: " ".into(),
                ..handy()
            },
            WiederkehrendEingabe {
                naechstes_datum: "20.10.2026".into(),
                ..handy()
            },
        ] {
            assert!(wiederkehrend_pruefen(&kaputt).is_err(), "{kaputt:?}");
        }
    }

    #[test]
    fn wiederkehrend_anlegen_aendern_pausieren_loeschen() {
        lauf(async {
            let mut c = test_db().await;
            let e = wk_anlegen(&mut c, &handy(), JETZT).await.unwrap();
            let (vorlage, rhythmus, naechstes, aktiv): (String, String, String, i64) =
                sqlx::query_as(
                    "SELECT vorlage_json, rhythmus, naechstes_datum, aktiv FROM wiederkehrend WHERE id = ?",
                )
                .bind(e.id)
                .fetch_one(&mut c)
                .await
                .unwrap();
            let v: Value = serde_json::from_str(&vorlage).unwrap();
            assert_eq!(v["name"], "Handyvertrag");
            assert_eq!(v["tag"], 20);
            assert_eq!(
                (rhythmus.as_str(), naechstes.as_str(), aktiv),
                ("monatlich", "2026-10-20", 1)
            );

            // Zusatzfeld einer späteren Version bleibt beim Ändern erhalten
            sqlx::query("UPDATE wiederkehrend SET vorlage_json = json_set(vorlage_json, '$.notiz', 'Vertrag bis 2028') WHERE id = ?")
                .bind(e.id)
                .execute(&mut c)
                .await
                .unwrap();
            let teurer = WiederkehrendEingabe {
                betrag_cent: 3_499,
                ..handy()
            };
            assert!(
                wk_aendern(&mut c, e.id, &teurer, SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );
            let vorlage: String =
                sqlx::query_scalar("SELECT vorlage_json FROM wiederkehrend WHERE id = ?")
                    .bind(e.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            let v: Value = serde_json::from_str(&vorlage).unwrap();
            assert_eq!(v["betrag_cent"], 3_499);
            assert_eq!(v["notiz"], "Vertrag bis 2028");
            assert!(
                !wk_aendern(&mut c, e.id, &teurer, SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );

            // pausieren
            assert!(
                wk_aktiv(&mut c, e.id, false, SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );
            assert!(
                !wk_aktiv(&mut c, e.id, false, SPAETER)
                    .await
                    .unwrap()
                    .geaendert
            );

            let p = protokoll(&mut c).await;
            assert_eq!(
                p.iter().map(|x| x.2.as_str()).collect::<Vec<_>>(),
                ["neu", "geaendert", "geaendert"]
            );
            assert!(p.iter().all(|x| x.0 == "wiederkehrend" && x.1 == e.id));
            assert_eq!(json(&p[2].3), serde_json::json!({ "aktiv": 1 }));
            assert_eq!(json(&p[2].4), serde_json::json!({ "aktiv": 0 }));

            // Löschen geht nicht, sobald eine Buchung darauf verweist (Phase 7)
            sqlx::query(
                "INSERT INTO buchungen (nummer, typ, zahlungsdatum, betrag_cent, kategorie_id, zahlungsart, beschreibung,
                   wiederkehrend_id, erstellt_am, geaendert_am)
                 VALUES ('2026-0001', 'ausgabe', '2026-09-20', 2999, 4, 'bank', 'Handy', ?, 'x', 'x')",
            )
            .bind(e.id)
            .execute(&mut c)
            .await
            .unwrap();
            assert!(
                wk_loeschen(&mut c, e.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("pausieren")
            );
            sqlx::query("DELETE FROM buchungen")
                .execute(&mut c)
                .await
                .unwrap();
            wk_loeschen(&mut c, e.id, SPAETER).await.unwrap();
            let p = protokoll(&mut c).await;
            assert_eq!(p.last().unwrap().2, "geloescht");
            assert_eq!(
                wk_loeschen(&mut c, e.id, SPAETER).await.unwrap_err(),
                WK_FEHLT
            );
        });
    }

    #[test]
    fn wiederkehrend_kategorie_muss_passen() {
        lauf(async {
            let mut c = test_db().await;
            // 1 = Dienstleistungen (Einnahme), 4 = Sonstiges (Ausgabe) aus 0002
            let falsch = WiederkehrendEingabe {
                kategorie_id: Some(1),
                ..handy()
            };
            assert!(
                wk_anlegen(&mut c, &falsch, JETZT)
                    .await
                    .unwrap_err()
                    .contains("passt nicht")
            );
            let unbekannt = WiederkehrendEingabe {
                kategorie_id: Some(999),
                ..handy()
            };
            assert_eq!(
                wk_anlegen(&mut c, &unbekannt, JETZT).await.unwrap_err(),
                "Unbekannte Kategorie."
            );
            let ohne = WiederkehrendEingabe {
                kategorie_id: None,
                ..handy()
            };
            assert!(wk_anlegen(&mut c, &ohne, JETZT).await.is_ok());
            assert_eq!(protokoll(&mut c).await.len(), 1);
        });
    }

    #[test]
    fn naechster_termin_kappt_das_monatsende() {
        let n = |d: &str, r: &str, t: u32| naechster_termin(d, r, t).unwrap();
        assert_eq!(n("2026-10-20", "monatlich", 20), "2026-11-20");
        assert_eq!(n("2026-12-20", "monatlich", 20), "2027-01-20");
        assert_eq!(n("2027-01-31", "monatlich", 31), "2027-02-28");
        assert_eq!(n("2027-02-28", "monatlich", 31), "2027-03-31");
        assert_eq!(n("2028-01-31", "monatlich", 31), "2028-02-29");
        assert_eq!(n("2027-03-31", "monatlich", 31), "2027-04-30");
        assert_eq!(n("2026-11-30", "vierteljaehrlich", 30), "2027-02-28");
        assert_eq!(n("2026-08-31", "halbjaehrlich", 31), "2027-02-28");
        assert_eq!(n("2027-02-28", "halbjaehrlich", 31), "2027-08-31");
        assert_eq!(n("2028-02-29", "jaehrlich", 29), "2029-02-28");
        assert_eq!(n("2029-02-28", "jaehrlich", 29), "2030-02-28");
        assert!(naechster_termin("2026-10-20", "woechentlich", 20).is_err());
        assert!(naechster_termin("20.10.2026", "monatlich", 20).is_err());
    }

    #[test]
    fn wiederkehrend_pruefen_zusatzfelder() {
        let g = wiederkehrend_pruefen(&WiederkehrendEingabe {
            lieferant: Some("  Telekom  ".into()),
            zahlungsart: Some("bank".into()),
            rhythmus: "halbjaehrlich".into(),
            ..handy()
        })
        .unwrap();
        assert_eq!(g.vorlage["lieferant"], "Telekom");
        assert_eq!(g.vorlage["zahlungsart"], "bank");
        assert_eq!(g.vorlage["kunde_id"], Value::Null);
        assert_eq!(g.rhythmus, "halbjaehrlich");
        // leeres Geschäft = keins
        let leer = wiederkehrend_pruefen(&WiederkehrendEingabe {
            lieferant: Some("   ".into()),
            ..handy()
        })
        .unwrap();
        assert_eq!(leer.vorlage["lieferant"], Value::Null);
        let winterdienst = WiederkehrendEingabe {
            typ: "einnahme".into(),
            kategorie_id: Some(1),
            kunde_id: Some(1),
            ..handy()
        };
        assert_eq!(
            wiederkehrend_pruefen(&winterdienst).unwrap().vorlage["kunde_id"],
            1
        );
        for kaputt in [
            WiederkehrendEingabe {
                lieferant: Some("Telekom".into()),
                ..winterdienst.clone()
            },
            WiederkehrendEingabe {
                kunde_id: Some(1),
                ..handy()
            },
            WiederkehrendEingabe {
                kunde_id: Some(0),
                ..winterdienst.clone()
            },
            WiederkehrendEingabe {
                zahlungsart: Some("karte".into()),
                ..handy()
            },
            WiederkehrendEingabe {
                lieferant: Some("x".repeat(81)),
                ..handy()
            },
        ] {
            assert!(wiederkehrend_pruefen(&kaputt).is_err(), "{kaputt:?}");
        }
    }

    #[test]
    fn wiederkehrend_kunde_muss_es_geben() {
        lauf(async {
            let mut c = test_db().await;
            let winterdienst = WiederkehrendEingabe {
                name: "Winterdienst Hausverwaltung".into(),
                typ: "einnahme".into(),
                kategorie_id: Some(1),
                kunde_id: Some(999),
                ..handy()
            };
            assert_eq!(
                wk_anlegen(&mut c, &winterdienst, JETZT).await.unwrap_err(),
                "Den gewählten Kunden gibt es nicht."
            );
            let (kunde, _) = crate::kunden::anlegen_in(
                &mut c,
                &crate::kunden::Stammdaten::nur_name("Hausverwaltung Kaiser"),
                2026,
                JETZT,
            )
            .await
            .unwrap();
            let ok = WiederkehrendEingabe {
                kunde_id: Some(kunde),
                ..winterdienst
            };
            let e = wk_anlegen(&mut c, &ok, JETZT).await.unwrap();
            let v: String =
                sqlx::query_scalar("SELECT vorlage_json FROM wiederkehrend WHERE id = ?")
                    .bind(e.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&v).unwrap()["kunde_id"],
                kunde
            );
        });
    }

    /* ---------- Fällig: buchen, überspringen, zurücksetzen ---------- */

    fn handy_buchung(faellig: &str, id: i64) -> crate::buchungen::BuchungEingabe {
        crate::buchungen::BuchungEingabe {
            typ: "ausgabe".into(),
            zahlungsdatum: faellig.into(),
            belegdatum: None,
            betrag_cent: 3_199, // diesen Monat teurer – die Vorlage bleibt
            privatanteil_prozent: 0,
            kategorie_id: 4,
            kunde_id: None,
            neuer_kunde: None,
            lieferant: Some("Telekom".into()),
            zahlungsart: "bank".into(),
            belegnummer: None,
            beschreibung: "Handyvertrag".into(),
            heute: "2027-03-01".into(),
            belege: vec![],
            termin_id: None,
            papier: None,
            positionen: None,
            wiederholen: None,
            wiederkehrend: Some(WiederkehrendBezug {
                id,
                faellig: faellig.into(),
            }),
        }
    }

    const OHNE_ABLAGE: &str = "/kladdy-test-ohne-belegablage";

    async fn naechstes(c: &mut SqliteConnection, id: i64) -> String {
        sqlx::query_scalar("SELECT naechstes_datum FROM wiederkehrend WHERE id = ?")
            .bind(id)
            .fetch_one(c)
            .await
            .unwrap()
    }

    async fn anzahl_buchungen(c: &mut SqliteConnection) -> i64 {
        sqlx::query_scalar("SELECT count(*) FROM buchungen")
            .fetch_one(c)
            .await
            .unwrap()
    }

    #[test]
    fn buchen_rueckt_in_derselben_transaktion_weiter_und_nur_einmal() {
        lauf(async {
            let mut c = test_db().await;
            let ablage = std::path::Path::new(OHNE_ABLAGE);
            // am 31. – im Februar der 28.
            let ende = WiederkehrendEingabe {
                naechstes_datum: "2027-01-31".into(),
                ..handy()
            };
            let w = wk_anlegen(&mut c, &ende, JETZT).await.unwrap().id;

            let b =
                crate::buchungen::anlegen(&mut c, ablage, &handy_buchung("2027-01-31", w), SPAETER)
                    .await
                    .unwrap();
            let (wid, betrag): (Option<i64>, i64) =
                sqlx::query_as("SELECT wiederkehrend_id, betrag_cent FROM buchungen WHERE id = ?")
                    .bind(b.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!((wid, betrag), (Some(w), 3_199));
            assert_eq!(naechstes(&mut c, w).await, "2027-02-28");
            // die Vorlage bleibt (anderer Betrag nur in dieser Buchung)
            let v: String =
                sqlx::query_scalar("SELECT vorlage_json FROM wiederkehrend WHERE id = ?")
                    .bind(w)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(
                serde_json::from_str::<Value>(&v).unwrap()["betrag_cent"],
                2_999
            );

            // Protokoll: Zahlung neu · Buchung neu · Fälligkeit weiter (mit Anlass und Buchung)
            let p = protokoll(&mut c).await;
            assert_eq!(
                p.iter()
                    .map(|x| (x.0.as_str(), x.2.as_str()))
                    .collect::<Vec<_>>(),
                [
                    ("wiederkehrend", "neu"),
                    ("buchungen", "neu"),
                    ("wiederkehrend", "geaendert")
                ]
            );
            assert_eq!(json(&p[1].4)["wiederkehrend_id"], w);
            assert_eq!(
                json(&p[2].3),
                serde_json::json!({ "naechstes_datum": "2027-01-31" })
            );
            assert_eq!(
                json(&p[2].4),
                serde_json::json!({ "naechstes_datum": "2027-02-28", "anlass": "gebucht", "buchung_id": b.id })
            );

            // dieselbe Fälligkeit noch einmal (veraltete Liste, Doppelklick): Fehler, nichts gebucht, nichts weiter
            let doppelt =
                crate::buchungen::anlegen(&mut c, ablage, &handy_buchung("2027-01-31", w), SPAETER)
                    .await
                    .unwrap_err();
            assert!(
                doppelt.contains("schon gebucht oder übersprungen"),
                "{doppelt}"
            );
            assert!(doppelt.contains("28.02.2027"), "{doppelt}");
            assert_eq!(anzahl_buchungen(&mut c).await, 1);
            assert_eq!(naechstes(&mut c, w).await, "2027-02-28");
            assert_eq!(protokoll(&mut c).await.len(), 3);

            // nächste Fälligkeit: wieder der 31.
            crate::buchungen::anlegen(&mut c, ablage, &handy_buchung("2027-02-28", w), SPAETER)
                .await
                .unwrap();
            assert_eq!(naechstes(&mut c, w).await, "2027-03-31");
            // die Buchungsnummern sind fortlaufend (die abgelehnte hat keine verbraucht)
            let nummern: Vec<String> =
                sqlx::query_scalar("SELECT nummer FROM buchungen ORDER BY id")
                    .fetch_all(&mut c)
                    .await
                    .unwrap();
            assert_eq!(nummern, ["2027-0001", "2027-0002"]);

            // Typ passt nicht: Einnahme auf eine Ausgabe-Zahlung
            let einnahme = crate::buchungen::BuchungEingabe {
                typ: "einnahme".into(),
                kategorie_id: 1,
                lieferant: None,
                ..handy_buchung("2027-03-31", w)
            };
            assert!(
                crate::buchungen::anlegen(&mut c, ablage, &einnahme, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("eine Ausgabe")
            );
            // unbekannte Zahlung
            assert_eq!(
                crate::buchungen::anlegen(
                    &mut c,
                    ablage,
                    &handy_buchung("2027-03-31", 99),
                    SPAETER
                )
                .await
                .unwrap_err(),
                WK_FEHLT
            );
            assert_eq!(anzahl_buchungen(&mut c).await, 2);
            assert_eq!(naechstes(&mut c, w).await, "2027-03-31");

            // Ändern nimmt keinen Bezug an
            assert!(
                crate::buchungen::aendern(
                    &mut c,
                    ablage,
                    b.id,
                    &handy_buchung("2027-03-31", w),
                    SPAETER
                )
                .await
                .unwrap_err()
                .contains("nur das Erfassen einer neuen Buchung")
            );

            // Storno: Gegenbuchung trägt den Bezug mit, die Zahlung bleibt, wie sie ist
            crate::buchungen::stornieren(&mut c, b.id, "2027-03-01", SPAETER)
                .await
                .unwrap();
            let storno: Option<i64> = sqlx::query_scalar(
                "SELECT wiederkehrend_id FROM buchungen WHERE storno_von_id = ?",
            )
            .bind(b.id)
            .fetch_one(&mut c)
            .await
            .unwrap();
            assert_eq!(storno, Some(w));
            assert_eq!(naechstes(&mut c, w).await, "2027-03-31");
            // gebucht ⇒ löschen geht nicht mehr, pausieren schon
            assert!(
                wk_loeschen(&mut c, w, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("pausieren")
            );
        });
    }

    #[test]
    fn ueberspringen_und_rueckgaengig() {
        lauf(async {
            let mut c = test_db().await;
            let quartal = WiederkehrendEingabe {
                rhythmus: "vierteljaehrlich".into(),
                naechstes_datum: "2026-11-30".into(),
                ..handy()
            };
            let w = wk_anlegen(&mut c, &quartal, JETZT).await.unwrap().id;
            let s = wk_ueberspringen(&mut c, w, "2026-11-30", SPAETER)
                .await
                .unwrap();
            assert_eq!(
                s,
                WkSchritt {
                    id: w,
                    vorher: "2026-11-30".into(),
                    naechstes_datum: "2027-02-28".into()
                }
            );
            assert_eq!(naechstes(&mut c, w).await, "2027-02-28");
            assert_eq!(anzahl_buchungen(&mut c).await, 0);
            // zweimal dieselbe Fälligkeit überspringen geht nicht
            assert!(
                wk_ueberspringen(&mut c, w, "2026-11-30", SPAETER)
                    .await
                    .unwrap_err()
                    .contains("schon gebucht oder übersprungen")
            );
            // Rückgängig: zurück auf den 30.11.
            let r = wk_zuruecksetzen(&mut c, w, "2026-11-30", "2027-02-28", SPAETER)
                .await
                .unwrap();
            assert_eq!(r.naechstes_datum, "2026-11-30");
            assert_eq!(naechstes(&mut c, w).await, "2026-11-30");
            // ein zweites Rückgängig (oder nach einer Änderung) setzt nichts mehr
            assert!(
                wk_zuruecksetzen(&mut c, w, "2026-11-30", "2027-02-28", SPAETER)
                    .await
                    .unwrap_err()
                    .contains("inzwischen geändert")
            );
            assert_eq!(naechstes(&mut c, w).await, "2026-11-30");
            assert!(
                wk_ueberspringen(&mut c, 99, "2026-11-30", SPAETER)
                    .await
                    .unwrap_err()
                    == WK_FEHLT
            );

            let p = protokoll(&mut c).await;
            let anlaesse: Vec<Value> = p
                .iter()
                .skip(1)
                .map(|x| json(&x.4)["anlass"].clone())
                .collect();
            assert_eq!(anlaesse, ["uebersprungen", "rueckgaengig"]);
            assert_eq!(
                json(&p[2].3),
                serde_json::json!({ "naechstes_datum": "2027-02-28" })
            );
            assert_eq!(json(&p[2].4)["naechstes_datum"], "2026-11-30");
        });
    }

    /* ---------- Vorhandene Buchungen: wiederholen, zuordnen, lösen ---------- */

    /// Freie Ausgabe ohne Bezug (Kategorie 4 = Ausgabe in den Testdaten).
    fn freie(datum: &str, wiederholen: Option<Wiederholen>) -> crate::buchungen::BuchungEingabe {
        crate::buchungen::BuchungEingabe {
            wiederkehrend: None,
            wiederholen,
            zahlungsdatum: datum.into(),
            betrag_cent: 2_999,
            ..handy_buchung(datum, 0)
        }
    }

    fn neu(rhythmus: &str) -> Option<Wiederholen> {
        Some(Wiederholen {
            art: "neu".into(),
            rhythmus: Some(rhythmus.into()),
            id: None,
        })
    }

    fn zu(id: i64) -> Option<Wiederholen> {
        Some(Wiederholen {
            art: "zuordnen".into(),
            rhythmus: None,
            id: Some(id),
        })
    }

    async fn bezug(c: &mut SqliteConnection, buchung: i64) -> Option<i64> {
        sqlx::query_scalar("SELECT wiederkehrend_id FROM buchungen WHERE id = ?")
            .bind(buchung)
            .fetch_one(c)
            .await
            .unwrap()
    }

    #[test]
    fn wiederholen_pruefen_und_fenster() {
        assert!(wiederholen_pruefen(&neu("halbjaehrlich").unwrap()).is_ok());
        assert!(wiederholen_pruefen(&zu(3).unwrap()).is_ok());
        assert!(wiederholen_pruefen(&neu("woechentlich").unwrap()).is_err());
        assert!(
            wiederholen_pruefen(&Wiederholen {
                art: "neu".into(),
                rhythmus: None,
                id: None
            })
            .is_err()
        );
        assert!(
            wiederholen_pruefen(&Wiederholen {
                art: "zuordnen".into(),
                rhythmus: Some("monatlich".into()),
                id: Some(1)
            })
            .is_err()
        );
        assert!(
            wiederholen_pruefen(&Wiederholen {
                art: "loeschen".into(),
                rhythmus: None,
                id: None
            })
            .is_err()
        );
        assert_eq!(tag_nummer("1970-01-01").unwrap(), 0);
        assert_eq!(
            tag_nummer("2028-03-01").unwrap() - tag_nummer("2028-02-28").unwrap(),
            2
        );
        // halber Schritt: monatlich 15, vierteljährlich 45, halbjährlich 91, jährlich 182 Tage
        let f = |d: &str, n: &str, r: &str| im_fenster(d, n, r).unwrap();
        assert!(f("2026-12-05", "2026-12-20", "monatlich"));
        assert!(!f("2026-12-04", "2026-12-20", "monatlich"));
        assert!(f("2027-01-04", "2026-12-20", "monatlich"));
        assert!(!f("2027-01-05", "2026-12-20", "monatlich"));
        assert!(f("2026-10-16", "2026-11-30", "vierteljaehrlich"));
        assert!(!f("2026-10-15", "2026-11-30", "vierteljaehrlich"));
        assert!(f("2026-12-01", "2027-03-01", "halbjaehrlich"));
        assert!(!f("2026-11-29", "2027-03-01", "halbjaehrlich"));
        assert!(f("2026-07-01", "2026-12-30", "jaehrlich"));
        assert!(im_fenster("2026-07-01", "2026-12-30", "woechentlich").is_err());
    }

    #[test]
    fn wiederholen_legt_aus_der_buchung_eine_zahlung_an() {
        lauf(async {
            let mut c = test_db().await;
            let ablage = std::path::Path::new(OHNE_ABLAGE);
            // monatlich am 31.1. ⇒ nächste Fälligkeit 28.2., Tag 31 bleibt
            let b = crate::buchungen::anlegen(
                &mut c,
                ablage,
                &freie("2027-01-31", neu("monatlich")),
                SPAETER,
            )
            .await
            .unwrap();
            let v = b.wiederholen.clone().unwrap();
            assert_eq!(
                (
                    v.name.as_str(),
                    v.naechstes_datum.as_str(),
                    v.neu,
                    v.weitergerueckt
                ),
                ("Handyvertrag", "2027-02-28", true, false)
            );
            assert_eq!(bezug(&mut c, b.id).await, Some(v.id));
            let (vorlage, rhythmus): (String, String) =
                sqlx::query_as("SELECT vorlage_json, rhythmus FROM wiederkehrend WHERE id = ?")
                    .bind(v.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert_eq!(rhythmus, "monatlich");
            assert_eq!(
                serde_json::from_str::<Value>(&vorlage).unwrap(),
                serde_json::json!({"name": "Handyvertrag", "betrag_cent": 2_999, "typ": "ausgabe", "kategorie_id": 4,
                    "tag": 31, "lieferant": "Telekom", "kunde_id": null, "zahlungsart": "bank"})
            );
            // Protokoll: Buchung neu · Zahlung neu · Buchung verknüpft
            let p = protokoll(&mut c).await;
            assert_eq!(
                p.iter()
                    .map(|x| (x.0.as_str(), x.2.as_str()))
                    .collect::<Vec<_>>(),
                [
                    ("buchungen", "neu"),
                    ("wiederkehrend", "neu"),
                    ("buchungen", "geaendert")
                ]
            );
            assert_eq!(
                json(&p[2].3),
                serde_json::json!({ "wiederkehrend_id": null })
            );
            assert_eq!(
                json(&p[2].4),
                serde_json::json!({ "wiederkehrend_id": v.id })
            );
            // Ergebnis im JSON nur, wenn es eins gibt
            assert!(
                serde_json::to_value(&b)
                    .unwrap()
                    .get("wiederholen")
                    .is_some()
            );

            // halbjährlich am 31.8. ⇒ 28.2. ⇒ (gebucht) 31.8.
            let h = crate::buchungen::anlegen(
                &mut c,
                ablage,
                &freie("2026-08-31", neu("halbjaehrlich")),
                SPAETER,
            )
            .await
            .unwrap()
            .wiederholen
            .unwrap();
            assert_eq!(h.naechstes_datum, "2027-02-28");
            crate::buchungen::anlegen(&mut c, ablage, &handy_buchung("2027-02-28", h.id), SPAETER)
                .await
                .unwrap();
            assert_eq!(naechstes(&mut c, h.id).await, "2027-08-31");

            // schon verknüpft ⇒ noch einmal „neu“ beim Ändern: abgelehnt, nichts geändert
            let n_vorher = protokoll(&mut c).await.len();
            assert!(
                crate::buchungen::aendern(
                    &mut c,
                    ablage,
                    b.id,
                    &freie("2027-01-31", neu("jaehrlich")),
                    SPAETER
                )
                .await
                .unwrap_err()
                .contains("gehört schon zu „Handyvertrag“")
            );
            assert_eq!(protokoll(&mut c).await.len(), n_vorher);
            // Art wechseln, solange verknüpft: nein
            let einnahme = crate::buchungen::BuchungEingabe {
                typ: "einnahme".into(),
                kategorie_id: 1,
                lieferant: None,
                ..freie("2027-01-31", None)
            };
            assert!(
                crate::buchungen::aendern(&mut c, ablage, b.id, &einnahme, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("Verknüpfung lösen")
            );
            // ändern ohne „Wiederholen“ lässt die Verknüpfung stehen
            crate::buchungen::aendern(
                &mut c,
                ablage,
                b.id,
                &crate::buchungen::BuchungEingabe {
                    betrag_cent: 3_100,
                    ..freie("2027-01-31", None)
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert_eq!(bezug(&mut c, b.id).await, Some(v.id));
            // Beschreibung zu lang für eine Zahlung
            let lang = crate::buchungen::BuchungEingabe {
                beschreibung: "x".repeat(81),
                ..freie("2027-01-15", neu("monatlich"))
            };
            assert!(
                crate::buchungen::anlegen(&mut c, ablage, &lang, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("zu lang")
            );
        });
    }

    #[test]
    fn zuordnen_aus_der_schublade_rueckt_nur_im_fenster_weiter() {
        lauf(async {
            let mut c = test_db().await;
            let ablage = std::path::Path::new(OHNE_ABLAGE);
            let w = wk_anlegen(
                &mut c,
                &WiederkehrendEingabe {
                    naechstes_datum: "2026-12-20".into(),
                    ..handy()
                },
                JETZT,
            )
            .await
            .unwrap()
            .id;
            // Buchung vom 18.12. gehört zur Fälligkeit 20.12. ⇒ weiter auf 20.1.
            let b = crate::buchungen::anlegen(&mut c, ablage, &freie("2026-12-18", zu(w)), SPAETER)
                .await
                .unwrap();
            let v = b.wiederholen.unwrap();
            assert!(!v.neu && v.weitergerueckt);
            assert_eq!(v.naechstes_datum, "2027-01-20");
            assert_eq!(naechstes(&mut c, w).await, "2027-01-20");
            assert_eq!(bezug(&mut c, b.id).await, Some(w));
            let p = protokoll(&mut c).await;
            assert_eq!(json(&p.last().unwrap().4)["anlass"], "zugeordnet");
            assert_eq!(json(&p.last().unwrap().4)["buchung_id"], b.id);
            // eine ältere Buchung (Oktober) nur verknüpfen, nicht weiterrücken
            let alt =
                crate::buchungen::anlegen(&mut c, ablage, &freie("2026-10-20", None), SPAETER)
                    .await
                    .unwrap();
            let v2 = crate::buchungen::aendern(
                &mut c,
                ablage,
                alt.id,
                &freie("2026-10-20", zu(w)),
                SPAETER,
            )
            .await
            .unwrap()
            .wiederholen
            .unwrap();
            assert!(!v2.weitergerueckt);
            assert_eq!(naechstes(&mut c, w).await, "2027-01-20");
            assert_eq!(bezug(&mut c, alt.id).await, Some(w));
            // noch einmal zuordnen: nichts passiert
            let n = protokoll(&mut c).await.len();
            crate::buchungen::aendern(&mut c, ablage, alt.id, &freie("2026-10-20", zu(w)), SPAETER)
                .await
                .unwrap();
            assert_eq!(protokoll(&mut c).await.len(), n);
            // falsche Art
            let einnahme = crate::buchungen::BuchungEingabe {
                typ: "einnahme".into(),
                kategorie_id: 1,
                lieferant: None,
                ..freie("2027-01-20", zu(w))
            };
            assert!(
                crate::buchungen::anlegen(&mut c, ablage, &einnahme, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("eine Ausgabe")
            );

            // lösen: Verknüpfung weg, Zahlung und Fälligkeit bleiben, im Protokoll
            let r = verknuepfung_loesen(&mut c, alt.id, SPAETER).await.unwrap();
            assert_eq!(r.id, w);
            assert_eq!(bezug(&mut c, alt.id).await, None);
            assert_eq!(naechstes(&mut c, w).await, "2027-01-20");
            let p = protokoll(&mut c).await;
            assert_eq!(
                json(&p.last().unwrap().4),
                serde_json::json!({ "wiederkehrend_id": null })
            );
            assert!(
                verknuepfung_loesen(&mut c, alt.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("zu keiner wiederkehrenden Zahlung")
            );

            // storniert ⇒ Verknüpfung bleibt, wie sie ist
            crate::buchungen::stornieren(&mut c, b.id, "2026-12-20", SPAETER)
                .await
                .unwrap();
            assert!(
                verknuepfung_loesen(&mut c, b.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("storniert")
            );
            let storno: i64 =
                sqlx::query_scalar("SELECT id FROM buchungen WHERE storno_von_id = ?")
                    .bind(b.id)
                    .fetch_one(&mut c)
                    .await
                    .unwrap();
            assert!(
                verknuepfung_loesen(&mut c, storno, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("ein Storno")
            );
        });
    }

    #[test]
    fn faellig_zuordnen_und_festgeschrieben() {
        lauf(async {
            let mut c = test_db().await;
            let ablage = std::path::Path::new(OHNE_ABLAGE);
            let w = wk_anlegen(
                &mut c,
                &WiederkehrendEingabe {
                    rhythmus: "halbjaehrlich".into(),
                    naechstes_datum: "2026-08-31".into(),
                    ..handy()
                },
                JETZT,
            )
            .await
            .unwrap()
            .id;
            // von Hand erfasst (ohne Bezug), dann „Schon gebucht? Zuordnen“
            let b = crate::buchungen::anlegen(&mut c, ablage, &freie("2026-09-02", None), SPAETER)
                .await
                .unwrap();
            let s = wk_zuordnen(&mut c, w, "2026-08-31", b.id, SPAETER)
                .await
                .unwrap();
            assert_eq!(
                (s.vorher.as_str(), s.naechstes_datum.as_str()),
                ("2026-08-31", "2027-02-28")
            );
            assert_eq!(bezug(&mut c, b.id).await, Some(w));
            // dieselbe Fälligkeit noch einmal (veraltete Liste): abgelehnt
            let b2 = crate::buchungen::anlegen(&mut c, ablage, &freie("2026-09-03", None), SPAETER)
                .await
                .unwrap();
            assert!(
                wk_zuordnen(&mut c, w, "2026-08-31", b2.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("schon gebucht oder übersprungen")
            );
            assert_eq!(bezug(&mut c, b2.id).await, None);
            // schon verknüpfte Buchung: abgelehnt
            assert!(
                wk_zuordnen(&mut c, w, "2027-02-28", b.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("gehört schon")
            );
            assert_eq!(naechstes(&mut c, w).await, "2027-02-28");

            // festgeschrieben: weder zuordnen noch lösen noch „Wiederholen“ beim Ändern
            sqlx::query("INSERT INTO festschreibungen (bis_datum, am) VALUES ('2026-09-30', ?)")
                .bind(SPAETER)
                .execute(&mut c)
                .await
                .unwrap();
            let f = wk_zuordnen(&mut c, w, "2027-02-28", b2.id, SPAETER)
                .await
                .unwrap_err();
            assert!(f.contains("festgeschriebenen Zeitraum"), "{f}");
            assert!(
                verknuepfung_loesen(&mut c, b.id, SPAETER)
                    .await
                    .unwrap_err()
                    .contains("festgeschriebenen Zeitraum")
            );
            assert_eq!(bezug(&mut c, b.id).await, Some(w));
            assert_eq!(naechstes(&mut c, w).await, "2027-02-28");
        });
    }
}

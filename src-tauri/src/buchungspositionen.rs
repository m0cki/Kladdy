//! Buchungspositionen (ANLEITUNG §5, §6.3, §6.4, Entscheidung vom 11.12.2026): Eine Ausgabe oder eine Einnahme ohne
//! eigenen Beleg darf in Positionen aufgeteilt sein – Text und Zeilenbetrag (brutto, wie auf dem Bon), keine Menge,
//! keine Kategorie je Zeile. Tabelle `buchungspositionen` (Migration 0016).
//!
//! Regeln (hier durchgesetzt, Gegenstück im Frontend: src/lib/buchungspositionen.ts):
//! - optional: keine Zeilen = Buchung wie bisher; gespeichert wird nur ab zwei Positionen (eine einzige Position ist
//!   einfach Betrag und Beschreibung);
//! - jeder Text nicht leer, jeder Betrag > 0 (ganze Cent), Summe == `buchungen.betrag_cent` – nie still angepasst;
//! - nur an echten Zahlungen (`art` 'zahlung') ohne eigenen Beleg (`rechnung_id`: dort gelten die Belegpositionen) und
//!   nicht an Storno-Gegenbuchungen (die Positionen bleiben am Original).
//!
//! Geschrieben wird nur in den Transaktionen von `buchungen::anlegen`, `aendern` und `loeschen` (und beim Ausstellen
//! eines Belegs zu einer Einnahme: `entfernen_in`). Protokolliert wird unter `tabelle` 'buchungen' mit dem Schlüssel
//! "positionen" in alt/neu – die Positionen sind Inhalt der Buchung. Festgeschriebene Buchungen sperren zusätzlich die
//! Trigger aus 0016.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use sqlx::SqliteConnection;

use crate::buchungen::protokollieren;
use crate::datenbank::db_fehler;
use crate::rechnungen::euro;

/// Eine Position, wie sie das Frontend schickt und wie sie im Protokoll steht.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BuchungsPosition {
    pub text: String,
    /// Zeilenbetrag in Cent, > 0
    pub betrag_cent: i64,
}

/// Höchstlänge eines Positionstexts (wie eine Beschreibung; längere Texte sind fast sicher ein Einfügefehler).
const TEXT_MAX: usize = 500;

/// Prüft eine Liste ohne Datenbank und liefert sie bereinigt (Texte getrimmt, Zeilenumbrüche zu Leerzeichen).
/// Leer = keine Positionen. Sonst mindestens zwei, jede mit Text und Betrag > 0, Summe genau `betrag_cent`.
pub(crate) fn pruefen(
    liste: &[BuchungsPosition],
    betrag_cent: i64,
) -> Result<Vec<BuchungsPosition>, String> {
    if liste.is_empty() {
        return Ok(Vec::new());
    }
    if liste.len() == 1 {
        return Err(
            "Eine einzelne Position ist einfach der Betrag – bitte mindestens zwei Positionen oder zu einem Betrag zusammenfassen."
                .into(),
        );
    }
    let mut summe: i64 = 0;
    let mut sauber = Vec::with_capacity(liste.len());
    for (i, p) in liste.iter().enumerate() {
        let nr = i + 1;
        let text = p
            .text
            .split(['\n', '\r', '\t'])
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .collect::<Vec<_>>()
            .join(" ");
        if text.is_empty() {
            return Err(format!("Position {nr}: Bitte einen Text eingeben."));
        }
        if text.chars().count() > TEXT_MAX {
            return Err(format!(
                "Position {nr}: Der Text ist zu lang (höchstens {TEXT_MAX} Zeichen)."
            ));
        }
        if text.chars().any(char::is_control) {
            return Err(format!("Position {nr}: Der Text enthält Steuerzeichen."));
        }
        if p.betrag_cent <= 0 {
            return Err(format!("Position {nr}: Der Betrag muss größer als 0 sein."));
        }
        summe = summe
            .checked_add(p.betrag_cent)
            .ok_or_else(|| "Die Positionen ergeben einen zu großen Betrag.".to_string())?;
        sauber.push(BuchungsPosition {
            text,
            betrag_cent: p.betrag_cent,
        });
    }
    if summe != betrag_cent {
        return Err(summen_meldung(summe, betrag_cent));
    }
    Ok(sauber)
}

fn summen_meldung(summe: i64, betrag_cent: i64) -> String {
    format!(
        "Die Positionen ergeben {}, der Betrag ist {} – bitte die Positionen anpassen.",
        euro(summe),
        euro(betrag_cent)
    )
}

/// Summe der Positionen in Cent.
pub(crate) fn summe(liste: &[BuchungsPosition]) -> i64 {
    liste.iter().map(|p| p.betrag_cent).sum()
}

/// Positionen fürs Protokoll: `[{"text": …, "betrag_cent": …}, …]` in ihrer Reihenfolge.
pub(crate) fn als_json(liste: &[BuchungsPosition]) -> Value {
    Value::Array(
        liste
            .iter()
            .map(|p| {
                let mut m = Map::new();
                m.insert("text".into(), p.text.clone().into());
                m.insert("betrag_cent".into(), p.betrag_cent.into());
                Value::Object(m)
            })
            .collect(),
    )
}

/// Die Positionen einer Buchung in ihrer Reihenfolge (leer = keine).
pub(crate) async fn lesen(
    tx: &mut SqliteConnection,
    buchung_id: i64,
) -> Result<Vec<BuchungsPosition>, String> {
    let zeilen: Vec<(String, i64)> = sqlx::query_as(
        "SELECT text, betrag_cent FROM buchungspositionen WHERE buchung_id = ? ORDER BY pos",
    )
    .bind(buchung_id)
    .fetch_all(&mut *tx)
    .await
    .map_err(db_fehler)?;
    Ok(zeilen
        .into_iter()
        .map(|(text, betrag_cent)| BuchungsPosition { text, betrag_cent })
        .collect())
}

/// Darf diese Buchung Positionen tragen? Nur echte Zahlungen ohne eigenen Beleg, keine Storno-Gegenbuchung.
async fn zulaessig(tx: &mut SqliteConnection, buchung_id: i64) -> Result<(), String> {
    let z: Option<(String, String, Option<i64>, Option<i64>)> = sqlx::query_as(
        "SELECT nummer, art, rechnung_id, storno_von_id FROM buchungen WHERE id = ?",
    )
    .bind(buchung_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_fehler)?;
    let Some((nummer, art, rechnung_id, storno_von)) = z else {
        return Err("Die Buchung gibt es nicht (mehr).".into());
    };
    if art != "zahlung" {
        return Err(format!(
            "Die Buchung {nummer} ist eine Abschreibung oder Pauschale – Positionen gibt es nur bei Zahlungen."
        ));
    }
    if rechnung_id.is_some() {
        return Err(format!(
            "Die Buchung {nummer} gehört zu einem eigenen Beleg – dort stehen die Positionen auf dem Beleg."
        ));
    }
    if storno_von.is_some() {
        return Err(format!(
            "Die Buchung {nummer} ist eine Storno-Buchung und trägt keine eigenen Positionen."
        ));
    }
    Ok(())
}

/// Ersetzt die Positionen einer Buchung (geprüfte Liste aus `pruefen`; leer = alle entfernen), ohne Protokoll – das
/// schreibt der Aufrufer als Teil der Buchungsänderung. Prüft Zulässigkeit und danach die Summe gegen den gespeicherten
/// Betrag der Buchung (Invariante).
pub(crate) async fn ersetzen_in(
    tx: &mut SqliteConnection,
    buchung_id: i64,
    liste: &[BuchungsPosition],
) -> Result<(), String> {
    if !liste.is_empty() {
        zulaessig(tx, buchung_id).await?;
    }
    sqlx::query("DELETE FROM buchungspositionen WHERE buchung_id = ?")
        .bind(buchung_id)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    for (i, p) in liste.iter().enumerate() {
        sqlx::query(
            "INSERT INTO buchungspositionen (buchung_id, pos, text, betrag_cent) VALUES (?, ?, ?, ?)",
        )
        .bind(buchung_id)
        .bind(i as i64 + 1)
        .bind(&p.text)
        .bind(p.betrag_cent)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    }
    summe_pruefen(tx, buchung_id).await
}

/// Invariante: Hat die Buchung Positionen, ergeben sie genau ihren Betrag.
pub(crate) async fn summe_pruefen(
    tx: &mut SqliteConnection,
    buchung_id: i64,
) -> Result<(), String> {
    let liste = lesen(tx, buchung_id).await?;
    if liste.is_empty() {
        return Ok(());
    }
    let betrag: i64 = sqlx::query_scalar("SELECT betrag_cent FROM buchungen WHERE id = ?")
        .bind(buchung_id)
        .fetch_one(&mut *tx)
        .await
        .map_err(db_fehler)?;
    let s = summe(&liste);
    if s != betrag {
        return Err(summen_meldung(s, betrag));
    }
    Ok(())
}

/// Entfernt alle Positionen einer Buchung mit eigenem Protokolleintrag ('geaendert' an der Buchung, alt/neu
/// `positionen`). Für das nachträgliche Ausstellen eines Belegs: danach gelten die Belegpositionen. Liefert, ob es
/// welche gab.
pub(crate) async fn entfernen_in(
    tx: &mut SqliteConnection,
    buchung_id: i64,
    zeitpunkt: &str,
) -> Result<bool, String> {
    let alt = lesen(tx, buchung_id).await?;
    if alt.is_empty() {
        return Ok(false);
    }
    sqlx::query("DELETE FROM buchungspositionen WHERE buchung_id = ?")
        .bind(buchung_id)
        .execute(&mut *tx)
        .await
        .map_err(db_fehler)?;
    let mut a = Map::new();
    a.insert("positionen".into(), als_json(&alt));
    let mut n = Map::new();
    n.insert("positionen".into(), Value::Array(Vec::new()));
    protokollieren(
        tx,
        zeitpunkt,
        "buchungen",
        buchung_id,
        "geaendert",
        Some(&a),
        Some(&n),
    )
    .await?;
    Ok(true)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn p(text: &str, cent: i64) -> BuchungsPosition {
        BuchungsPosition {
            text: text.into(),
            betrag_cent: cent,
        }
    }

    #[test]
    fn pruefen_ohne_datenbank() {
        assert_eq!(pruefen(&[], 1234), Ok(vec![]));
        let ok = pruefen(&[p(" Schrauben ", 1000), p("Dübel\nSet", 234)], 1234).unwrap();
        assert_eq!(ok, vec![p("Schrauben", 1000), p("Dübel Set", 234)]);
        assert!(
            pruefen(&[p("Schrauben", 1234)], 1234)
                .unwrap_err()
                .contains("mindestens zwei")
        );
        assert!(
            pruefen(&[p("  ", 1000), p("Dübel", 234)], 1234)
                .unwrap_err()
                .starts_with("Position 1:")
        );
        assert!(
            pruefen(&[p("Schrauben", 1234), p("Dübel", 0)], 1234)
                .unwrap_err()
                .starts_with("Position 2:")
        );
        assert!(pruefen(&[p("Schrauben", 1300), p("Dübel", -66)], 1234).is_err());
        let falsch = pruefen(&[p("Schrauben", 1000), p("Dübel", 235)], 1234).unwrap_err();
        assert_eq!(
            falsch,
            "Die Positionen ergeben 12,35\u{a0}€, der Betrag ist 12,34\u{a0}€ – bitte die Positionen anpassen."
        );
        assert!(pruefen(&[p("a", i64::MAX), p("b", 1)], 1).is_err());
        assert!(pruefen(&[p(&"x".repeat(TEXT_MAX + 1), 1000), p("b", 234)], 1234).is_err());
        assert!(pruefen(&[p("a\u{7}b", 1000), p("b", 234)], 1234).is_err());
    }

    #[test]
    fn json_fuers_protokoll() {
        assert_eq!(
            als_json(&[p("Schrauben", 1000), p("Dübel", 234)]),
            serde_json::json!([
                {"text": "Schrauben", "betrag_cent": 1000},
                {"text": "Dübel", "betrag_cent": 234}
            ])
        );
    }
}

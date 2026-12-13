//! Papierbelege (ANLEITUNG §5, §6.3, §6.4, Entscheidung vom 11.12.2026): Ablagevermerk „Papierbeleg abgeheftet“ an
//! einer Ausgabe. Der Beleg liegt dann auf Papier im Ordner statt als Datei in Kladdy; die Ausgabe gilt nicht mehr als
//! „Beleg fehlt“ (lib/buchungen.ts `fehltBeleg`).
//!
//! Der Vermerk ist wie eine angehängte Datei kein Buchungsinhalt und steht deshalb in der eigenen Tabelle
//! `papierbelege` (Migration 0016): Er bleibt jederzeit änderbar, auch an festgeschriebenen Buchungen (deren Zeile die
//! Trigger aus 0004 sperren). Jedes Setzen und Entfernen kommt ins Protokoll (Tabelle `papierbelege`, `datensatz_id` =
//! Buchungs-ID, 'neu' mit der neuen Zeile bzw. 'geloescht' mit der alten).
//!
//! Wege: beim Anlegen (`buchungen::anlegen`) und Ändern (`buchungen::aendern`) in deren Transaktion über
//! `angleichen_in`; bei gesperrten Buchungen (festgeschrieben) über den eigenen Command `papierbeleg_setzen`, der die
//! Buchung selbst nie anfasst; beim Löschen einer Buchung entfernt `buchungen::loeschen` den Vermerk mit.

use serde_json::{Map, Value};
use sqlx::SqliteConnection;
use tauri_plugin_sql::DbInstances;

use crate::buchungen::{in_transaktion, protokollieren, verbindung};
use crate::datenbank::{self, db_fehler};

/// Tabelle (auch für das Protokoll).
const TABELLE: &str = "papierbelege";

/// Die Zeile als JSON-Objekt (fürs Protokoll), None wenn es keinen Vermerk gibt.
async fn zeile(
    tx: &mut SqliteConnection,
    buchung_id: i64,
) -> Result<Option<Map<String, Value>>, String> {
    let z: Option<(i64, String)> =
        sqlx::query_as("SELECT buchung_id, vermerkt_am FROM papierbelege WHERE buchung_id = ?")
            .bind(buchung_id)
            .fetch_optional(&mut *tx)
            .await
            .map_err(db_fehler)?;
    Ok(z.map(|(id, am)| {
        let mut m = Map::new();
        m.insert("buchung_id".into(), id.into());
        m.insert("vermerkt_am".into(), am.into());
        m
    }))
}

/// Setzt bzw. entfernt den Vermerk ohne weitere Prüfung, in der Transaktion des Aufrufers, mit Protokoll.
/// Liefert, ob sich etwas geändert hat (gleicher Stand ⇒ weder geschrieben noch protokolliert).
pub(crate) async fn angleichen_in(
    tx: &mut SqliteConnection,
    buchung_id: i64,
    papier: bool,
    zeitpunkt: &str,
) -> Result<bool, String> {
    let alt = zeile(tx, buchung_id).await?;
    match (alt, papier) {
        (None, true) => {
            sqlx::query("INSERT INTO papierbelege (buchung_id, vermerkt_am) VALUES (?, ?)")
                .bind(buchung_id)
                .bind(zeitpunkt)
                .execute(&mut *tx)
                .await
                .map_err(db_fehler)?;
            let neu = zeile(tx, buchung_id).await?;
            protokollieren(
                tx,
                zeitpunkt,
                TABELLE,
                buchung_id,
                "neu",
                None,
                neu.as_ref(),
            )
            .await?;
            Ok(true)
        }
        (Some(alt), false) => {
            sqlx::query("DELETE FROM papierbelege WHERE buchung_id = ?")
                .bind(buchung_id)
                .execute(&mut *tx)
                .await
                .map_err(db_fehler)?;
            protokollieren(
                tx,
                zeitpunkt,
                TABELLE,
                buchung_id,
                "geloescht",
                Some(&alt),
                None,
            )
            .await?;
            Ok(true)
        }
        _ => Ok(false),
    }
}

/// Darf an dieser Buchung der Vermerk gesetzt (`papier`) bzw. entfernt werden? Gesetzt nur an Ausgaben, die echte
/// Zahlungen sind, weder Storno-Gegenbuchung noch storniert. Entfernen geht immer, wenn es ihn gibt. Die Festschreibung
/// spielt bewusst keine Rolle: Der Vermerk ist kein Buchungsinhalt.
async fn pruefen(tx: &mut SqliteConnection, buchung_id: i64, papier: bool) -> Result<(), String> {
    let z: Option<(String, String, String, Option<i64>, i64)> = sqlx::query_as(
        "SELECT b.nummer, b.typ, b.art, b.storno_von_id,
                EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id)
           FROM buchungen b WHERE b.id = ?",
    )
    .bind(buchung_id)
    .fetch_optional(&mut *tx)
    .await
    .map_err(db_fehler)?;
    let Some((nummer, typ, art, storno_von, storniert)) = z else {
        return Err("Die Buchung gibt es nicht (mehr).".into());
    };
    if !papier {
        return Ok(());
    }
    if typ != "ausgabe" {
        return Err(format!(
            "Die Buchung {nummer} ist eine Einnahme – dort heißt es „Papierquittung“ (Beleg-Nr.)."
        ));
    }
    if art != "zahlung" {
        return Err(format!(
            "Die Buchung {nummer} ist eine Abschreibung oder Pauschale und braucht keinen Beleg."
        ));
    }
    if storno_von.is_some() || storniert != 0 {
        return Err(format!(
            "Die Buchung {nummer} ist storniert – ein Beleg wird dort nicht mehr verlangt."
        ));
    }
    Ok(())
}

/// Vermerk setzen bzw. entfernen, unabhängig davon, ob die Buchung festgeschrieben ist; die Buchung selbst bleibt
/// unverändert. Eine Transaktion, Protokoll bei jeder Änderung. Liefert, ob sich etwas geändert hat.
pub async fn setzen(
    conn: &mut SqliteConnection,
    buchung_id: i64,
    papier: bool,
    zeitpunkt: &str,
) -> Result<bool, String> {
    in_transaktion(conn, async |tx| {
        pruefen(tx, buchung_id, papier).await?;
        angleichen_in(tx, buchung_id, papier, zeitpunkt).await
    })
    .await
}

/// Frontend: `invoke('papierbeleg_setzen', { id, papier })` – Häkchen „Papierbeleg abgeheftet“, auch an
/// festgeschriebenen Buchungen (Schublade im Nur-lesen-Modus).
#[tauri::command]
pub async fn papierbeleg_setzen(
    instanzen: tauri::State<'_, DbInstances>,
    id: i64,
    papier: bool,
) -> Result<bool, String> {
    let mut c = verbindung(&instanzen).await?;
    setzen(&mut c, id, papier, &datenbank::zeitstempel()).await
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

    fn ohne() -> &'static Path {
        Path::new("/kladdy-test-ohne-belegablage")
    }

    fn ausgabe() -> BuchungEingabe {
        BuchungEingabe {
            typ: "ausgabe".into(),
            zahlungsdatum: "2026-10-14".into(),
            belegdatum: None,
            betrag_cent: 2_350,
            privatanteil_prozent: 0,
            kategorie_id: 3,
            kunde_id: None,
            neuer_kunde: None,
            lieferant: Some("Wertstoffhof".into()),
            zahlungsart: "bar".into(),
            belegnummer: None,
            beschreibung: "Grünschnitt abgegeben".into(),
            heute: "2026-10-15".into(),
            belege: vec![],
            termin_id: None,
            papier: None,
            positionen: None,
            wiederkehrend: None,
            wiederholen: None,
        }
    }

    fn einnahme() -> BuchungEingabe {
        BuchungEingabe {
            typ: "einnahme".into(),
            kategorie_id: 1,
            lieferant: None,
            beschreibung: "Rasen mähen".into(),
            ..ausgabe()
        }
    }

    /// Gibt es den Vermerk an dieser Buchung?
    async fn vermerkt(tx: &mut SqliteConnection, buchung_id: i64) -> Result<bool, String> {
        let n: i64 = sqlx::query_scalar("SELECT count(*) FROM papierbelege WHERE buchung_id = ?")
            .bind(buchung_id)
            .fetch_one(&mut *tx)
            .await
            .map_err(db_fehler)?;
        Ok(n > 0)
    }

    async fn anzahl(c: &mut SqliteConnection, sql: &str) -> i64 {
        sqlx::query_scalar(sql).fetch_one(c).await.unwrap()
    }

    /// (aktion, alt_json, neu_json) der Protokolleinträge zu `papierbelege`
    async fn protokoll(
        c: &mut SqliteConnection,
    ) -> Vec<(i64, String, Option<String>, Option<String>)> {
        sqlx::query_as(
            "SELECT datensatz_id, aktion, alt_json, neu_json FROM protokoll WHERE tabelle = 'papierbelege' ORDER BY id",
        )
        .fetch_all(c)
        .await
        .unwrap()
    }

    #[test]
    fn anlegen_mit_vermerk_in_einer_transaktion() {
        lauf(async {
            let mut c = test_db().await;
            let mit = buchungen::anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    papier: Some(true),
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            let ohne_vermerk = buchungen::anlegen(&mut c, ohne(), &ausgabe(), JETZT)
                .await
                .unwrap();
            assert!(vermerkt(&mut c, mit.id).await.unwrap());
            assert!(!vermerkt(&mut c, ohne_vermerk.id).await.unwrap());
            let p = protokoll(&mut c).await;
            assert_eq!(p.len(), 1);
            assert_eq!((p[0].0, p[0].1.as_str()), (mit.id, "neu"));
            let neu: Value = serde_json::from_str(p[0].3.as_deref().unwrap()).unwrap();
            assert_eq!(neu["buchung_id"], mit.id);
            assert_eq!(neu["vermerkt_am"], JETZT);

            // Einnahmen haben „Papierquittung“, keinen Vermerk – und ein Fehler hinterlässt nichts
            let f = buchungen::anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    papier: Some(true),
                    ..einnahme()
                },
                JETZT,
            )
            .await
            .unwrap_err();
            assert!(f.contains("nur bei Ausgaben"), "{f}");
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 2);
            // scheitert das Anlegen mitten in der Transaktion, gibt es auch keinen Vermerk
            let f = buchungen::anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    papier: Some(true),
                    kategorie_id: 99,
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap_err();
            assert!(f.contains("Kategorie"), "{f}");
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM papierbelege").await, 1);
            assert_eq!(protokoll(&mut c).await.len(), 1);
        });
    }

    #[test]
    fn aendern_setzt_und_entfernt_den_vermerk_mit_protokoll() {
        lauf(async {
            let mut c = test_db().await;
            let b = buchungen::anlegen(&mut c, ohne(), &ausgabe(), JETZT)
                .await
                .unwrap();
            // ohne Angabe (None) bleibt der Vermerk, wie er ist
            buchungen::aendern(&mut c, ohne(), b.id, &ausgabe(), SPAETER)
                .await
                .unwrap();
            assert!(protokoll(&mut c).await.is_empty());
            buchungen::aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    papier: Some(true),
                    ..ausgabe()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert!(vermerkt(&mut c, b.id).await.unwrap());
            // nur der Vermerk hat sich geändert: die Buchung selbst nicht (kein 'geaendert' an buchungen)
            assert_eq!(
                anzahl(
                    &mut c,
                    "SELECT count(*) FROM protokoll WHERE tabelle = 'buchungen' AND aktion = 'geaendert'"
                )
                .await,
                0
            );
            buchungen::aendern(&mut c, ohne(), b.id, &ausgabe(), SPAETER)
                .await
                .unwrap();
            assert!(vermerkt(&mut c, b.id).await.unwrap(), "None ändert nichts");
            buchungen::aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    papier: Some(false),
                    ..ausgabe()
                },
                SPAETER,
            )
            .await
            .unwrap();
            assert!(!vermerkt(&mut c, b.id).await.unwrap());
            let p = protokoll(&mut c).await;
            let aktionen: Vec<&str> = p.iter().map(|x| x.1.as_str()).collect();
            assert_eq!(aktionen, vec!["neu", "geloescht"]);
            let alt: Value = serde_json::from_str(p[1].2.as_deref().unwrap()).unwrap();
            assert_eq!(alt["vermerkt_am"], SPAETER);
            assert!(p[1].3.is_none());

            // wird aus der Ausgabe eine Einnahme, geht der Vermerk mit (Einnahmen tragen keinen)
            buchungen::aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    papier: Some(true),
                    ..ausgabe()
                },
                SPAETER,
            )
            .await
            .unwrap();
            buchungen::aendern(&mut c, ohne(), b.id, &einnahme(), SPAETER)
                .await
                .unwrap();
            assert!(!vermerkt(&mut c, b.id).await.unwrap());
        });
    }

    /// Kern der Entscheidung vom 11.12.2026: An einer festgeschriebenen Ausgabe lässt sich der Vermerk setzen und
    /// wieder entfernen, die Buchung selbst bleibt gesperrt (Rust-Prüfung und Trigger aus 0004).
    #[test]
    fn vermerk_bleibt_bei_festgeschriebener_buchung_aenderbar() {
        lauf(async {
            let mut c = test_db().await;
            let b = buchungen::anlegen(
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
            let vorher: String = sqlx::query_scalar(
                "SELECT json_object('betrag', betrag_cent, 'geaendert', geaendert_am, 'nr', belegnummer) FROM buchungen WHERE id = ?",
            )
            .bind(b.id)
            .fetch_one(&mut c)
            .await
            .unwrap();

            assert!(setzen(&mut c, b.id, true, SPAETER).await.unwrap());
            assert!(vermerkt(&mut c, b.id).await.unwrap());
            // zweimal setzen ändert nichts und protokolliert nichts
            assert!(!setzen(&mut c, b.id, true, SPAETER).await.unwrap());
            assert!(setzen(&mut c, b.id, false, SPAETER).await.unwrap());
            assert!(!vermerkt(&mut c, b.id).await.unwrap());
            assert!(setzen(&mut c, b.id, true, SPAETER).await.unwrap());
            let aktionen: Vec<String> = protokoll(&mut c).await.into_iter().map(|x| x.1).collect();
            assert_eq!(aktionen, vec!["neu", "geloescht", "neu"]);

            // die Buchung selbst: weder über Rust noch direkt änderbar
            let f = buchungen::aendern(
                &mut c,
                ohne(),
                b.id,
                &BuchungEingabe {
                    zahlungsdatum: "2025-12-20".into(),
                    papier: Some(false),
                    ..ausgabe()
                },
                SPAETER,
            )
            .await
            .unwrap_err();
            assert!(f.contains("festgeschrieben"), "{f}");
            assert!(
                vermerkt(&mut c, b.id).await.unwrap(),
                "Fehler ⇒ nichts geändert"
            );
            assert!(
                sqlx::query("UPDATE buchungen SET belegnummer = 'Papier' WHERE id = ?")
                    .bind(b.id)
                    .execute(&mut c)
                    .await
                    .is_err()
            );
            let nachher: String = sqlx::query_scalar(
                "SELECT json_object('betrag', betrag_cent, 'geaendert', geaendert_am, 'nr', belegnummer) FROM buchungen WHERE id = ?",
            )
            .bind(b.id)
            .fetch_one(&mut c)
            .await
            .unwrap();
            assert_eq!(nachher, vorher);
            assert_eq!(
                anzahl(
                    &mut c,
                    "SELECT count(*) FROM protokoll WHERE tabelle = 'buchungen' AND aktion <> 'neu'"
                )
                .await,
                0
            );
        });
    }

    #[test]
    fn setzen_nur_an_offenen_ausgaben() {
        lauf(async {
            let mut c = test_db().await;
            let e = buchungen::anlegen(&mut c, ohne(), &einnahme(), JETZT)
                .await
                .unwrap();
            let f = setzen(&mut c, e.id, true, SPAETER).await.unwrap_err();
            assert!(f.contains("Papierquittung"), "{f}");
            let f = setzen(&mut c, 999, true, SPAETER).await.unwrap_err();
            assert!(f.contains("gibt es nicht"), "{f}");

            let a = buchungen::anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    papier: Some(true),
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            let s = buchungen::stornieren(&mut c, a.id, "2026-10-15", SPAETER)
                .await
                .unwrap();
            // storniert: setzen nicht mehr nötig, entfernen geht weiter; an der Gegenbuchung nie
            let f = setzen(&mut c, s.id, true, SPAETER).await.unwrap_err();
            assert!(f.contains("storniert"), "{f}");
            assert!(setzen(&mut c, a.id, false, SPAETER).await.unwrap());
            let f = setzen(&mut c, a.id, true, SPAETER).await.unwrap_err();
            assert!(f.contains("storniert"), "{f}");
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM papierbelege").await, 0);
        });
    }

    #[test]
    fn loeschen_nimmt_den_vermerk_mit_protokoll_mit() {
        lauf(async {
            let mut c = test_db().await;
            let b = buchungen::anlegen(
                &mut c,
                ohne(),
                &BuchungEingabe {
                    papier: Some(true),
                    ..ausgabe()
                },
                JETZT,
            )
            .await
            .unwrap();
            // ohne Rust: der Fremdschlüssel verhindert eine verwaiste Zeile
            assert!(
                sqlx::query("DELETE FROM buchungen WHERE id = ?")
                    .bind(b.id)
                    .execute(&mut c)
                    .await
                    .is_err()
            );
            buchungen::loeschen(&mut c, b.id, SPAETER).await.unwrap();
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM papierbelege").await, 0);
            assert_eq!(anzahl(&mut c, "SELECT count(*) FROM buchungen").await, 0);
            let p = protokoll(&mut c).await;
            let aktionen: Vec<&str> = p.iter().map(|x| x.1.as_str()).collect();
            assert_eq!(aktionen, vec!["neu", "geloescht"]);
            // Reihenfolge im Protokoll: erst der Vermerk, dann die Buchung
            let reihe: Vec<(String, String)> = sqlx::query_as(
                "SELECT tabelle, aktion FROM protokoll WHERE aktion = 'geloescht' ORDER BY id",
            )
            .fetch_all(&mut c)
            .await
            .unwrap();
            assert_eq!(
                reihe,
                vec![
                    ("papierbelege".to_string(), "geloescht".to_string()),
                    ("buchungen".to_string(), "geloescht".to_string()),
                ]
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
}

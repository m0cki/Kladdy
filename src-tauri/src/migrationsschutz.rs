//! Schutz der Kundendaten bei Migrationen (ANLEITUNG §5 „Datensicherheit bei Migrationen und Updates“). Nur Tests.
//!
//! 1. Leiter-Test (`fixtures_ueberleben_alle_migrationen`): Jede eingefrorene Datenbank in `tests/fixtures/`
//!    (`kladdy-vNNNN.db`, je Release eine, siehe tests/fixtures/README.md) wird kopiert und auf den neuesten Stand
//!    migriert. Danach: keine Tabelle weg, Zeilenzahlen gleich, jeder vorhandene Wert jeder Zeile gleich (Vergleich
//!    über den Primärschlüssel), `integrity_check` und `foreign_key_check` sauber, GoBD-Trigger da und wirksam, Schema
//!    wie bei einer frisch migrierten Datenbank. Erlaubte Änderungen stehen in `datenpruefung::AUSNAHMEN`, jede mit
//!    eigenem Test. Neue Migrationen sind so automatisch abgedeckt.
//! 2. `fixture_erzeugen` (ignoriert): baut `kladdy-vNNNN.db` aus den Migrationen bis NNNN und `kladdy-vNNNN.sql`.
//! 3. Prüfregeln für Migrationsdateien (`migrationen_ohne_gefaehrliche_befehle`): DROP TABLE, DROP COLUMN,
//!    DELETE FROM ohne WHERE, ALTER TABLE … RENAME, PRAGMA foreign_keys, writable_schema und eigene
//!    Transaktionsbefehle nur mit Markierung `-- SICHERHEIT: geprüft in <testname>` (der Test muss existieren).
//!    Die Prüfsummen ausgelieferter Dateien hält `datenbank::tests::ausgelieferte_migrationen_unveraendert` fest.

use std::collections::{BTreeMap, BTreeSet};
use std::path::{Path, PathBuf};

use sha2::{Digest, Sha384};
use sqlx::migrate::Migrator;
use sqlx::{Connection, SqliteConnection};

use crate::datenbank::testhilfe::{abbild, spalten_lesen, testordner, verbinden};
use crate::datenbank::{MIGRATIONEN, MigrationsQuelle};
use crate::datenpruefung::{AUSNAHMEN, AusnahmeArt, ausnahme_gilt, integritaet, tabellen_zeilen};

/// Trigger, die GoBD-Regeln in der Datenbank durchsetzen (ANLEITUNG §5). Fehlt einer nach einer Migration, schlägt
/// der Leiter-Test fehl. Ein neuer Trigger dieser Art gehört hier dazu.
const GOBD_TRIGGER: &[&str] = &[
    "belege_entknuepfen_festgeschrieben",
    "belege_nie_loeschen",
    "belege_unveraenderlich",
    "buchungen_festgeschrieben_aendern",
    "buchungen_festgeschrieben_loeschen",
    "buchungen_festgeschrieben_neu",
    "buchungspositionen_festgeschrieben_aendern",
    "buchungspositionen_festgeschrieben_loeschen",
    "buchungspositionen_festgeschrieben_neu",
    "festschreibungen_nie_loeschen",
    "festschreibungen_unveraenderlich",
    "protokoll_nie_loeschen",
    "protokoll_unveraenderlich",
    "rechnungen_ausgestellt_aendern",
    "rechnungen_ausgestellt_loeschen",
    "rechnungen_storniert_endgueltig",
    "rechnungspositionen_ausgestellt_aendern",
    "rechnungspositionen_ausgestellt_loeschen",
    "rechnungspositionen_ausgestellt_neu",
];

/// Befehle, die nach der Migration auf den Daten einer Fixture scheitern MÜSSEN (GoBD-Trigger wirken).
/// Die Fixtures enthalten dafür eine festgeschriebene Buchung, ausgestellte Belege, Belegdateien und Protokoll.
const MUSS_SCHEITERN: &[&str] = &[
    "DELETE FROM protokoll",
    "UPDATE protokoll SET aktion = aktion || 'x'",
    "DELETE FROM belege",
    "DELETE FROM festschreibungen",
    "DELETE FROM buchungen WHERE festgeschrieben <> 0",
    "UPDATE buchungen SET betrag_cent = betrag_cent + 1 WHERE festgeschrieben <> 0",
    // 0016: keine Positionen an festgeschriebene Buchungen anhängen
    "INSERT INTO buchungspositionen (buchung_id, pos, text, betrag_cent) SELECT id, 1, 'x', 1 FROM buchungen WHERE festgeschrieben <> 0",
    "DELETE FROM rechnungen WHERE nummer IS NOT NULL",
    "UPDATE rechnungen SET summe_cent = summe_cent + 1 WHERE nummer IS NOT NULL",
    // 0015 lockert nur kunde_id Wert ⇒ NULL an stornierten Belegen; an anderen und samt Schnappschuss bleibt es gesperrt
    "UPDATE rechnungen SET kunde_id = NULL WHERE nummer IS NOT NULL AND kunde_id IS NOT NULL AND status <> 'storniert'",
    "UPDATE rechnungen SET kunde_id = NULL, kunde_name = NULL WHERE nummer IS NOT NULL AND kunde_id IS NOT NULL AND status = 'storniert'",
];

/// Markierung für gefährliche Befehle in einer Migrationsdatei (Format: ANLEITUNG §5).
const MARKER: &str = "-- SICHERHEIT: geprüft in ";

/// Schon ausgelieferte Migrationen, die vor diesen Regeln gefährliche Befehle enthielten (dürfen nie geändert werden,
/// also auch keine Markierung bekommen): Version ⇒ Test, der sie prüft. Gilt nur bis Version 12.
const ALTLASTEN: &[(i64, &str)] = &[(6, "migration_0006_behaelt_das_protokoll")];
const ALTLASTEN_BIS: i64 = 12;

fn manifest() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn fixtures_ordner() -> PathBuf {
    manifest().join("tests").join("fixtures")
}

/// `kladdy-v0012.db` ⇒ 12
fn fixture_version(name: &str) -> Option<i64> {
    let ziffern = name.strip_prefix("kladdy-v")?.strip_suffix(".db")?;
    (ziffern.len() == 4 && ziffern.bytes().all(|b| b.is_ascii_digit()))
        .then(|| ziffern.parse().ok())
        .flatten()
}

/// Alle eingefrorenen Datenbanken, aufsteigend.
fn fixtures() -> Vec<(i64, PathBuf)> {
    let mut liste: Vec<(i64, PathBuf)> = std::fs::read_dir(fixtures_ordner())
        .expect("tests/fixtures fehlt")
        .flatten()
        .filter_map(|e| {
            let name = e.file_name().to_str()?.to_string();
            fixture_version(&name).map(|v| (v, e.path()))
        })
        .collect();
    liste.sort();
    liste
}

async fn migrieren_alle(c: &mut SqliteConnection) {
    let migrator = Migrator::new(MigrationsQuelle(MIGRATIONEN.iter().collect()))
        .await
        .unwrap();
    migrator.run_direct(c).await.unwrap();
}

async fn namen(c: &mut SqliteConnection, art: &str) -> BTreeSet<String> {
    sqlx::query_scalar("SELECT name FROM sqlite_master WHERE type = ? AND name NOT LIKE 'sqlite_%'")
        .bind(art)
        .fetch_all(&mut *c)
        .await
        .unwrap()
        .into_iter()
        .collect()
}

/// Schema ohne Daten: (Typ, Name) ⇒ SQL.
async fn schema(c: &mut SqliteConnection) -> BTreeMap<(String, String), Option<String>> {
    let zeilen: Vec<(String, String, Option<String>)> = sqlx::query_as(
        "SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name",
    )
    .fetch_all(&mut *c)
    .await
    .unwrap();
    zeilen.into_iter().map(|(t, n, s)| ((t, n), s)).collect()
}

/// Gibt es `#[test] fn name` (nicht `#[ignore]`) im Rust-Code unter `src/` oder `tests/`?
fn test_vorhanden(name: &str) -> bool {
    fn dateien(ordner: &Path, liste: &mut Vec<PathBuf>) {
        for e in std::fs::read_dir(ordner).into_iter().flatten().flatten() {
            let p = e.path();
            if p.is_dir() {
                dateien(&p, liste);
            } else if p.extension().is_some_and(|x| x == "rs") {
                liste.push(p);
            }
        }
    }
    let mut liste = Vec::new();
    dateien(&manifest().join("src"), &mut liste);
    dateien(&manifest().join("tests"), &mut liste);
    let kopf = format!("fn {name}(");
    liste.iter().any(|p| {
        let text = std::fs::read_to_string(p).unwrap_or_default();
        let zeilen: Vec<&str> = text.lines().collect();
        zeilen.iter().enumerate().any(|(i, z)| {
            if !z.trim_start().starts_with(&kopf) {
                return false;
            }
            let attribute: Vec<&str> = zeilen[..i]
                .iter()
                .rev()
                .map(|z| z.trim())
                .take_while(|z| z.starts_with("#[") || z.starts_with("//"))
                .collect();
            attribute.contains(&"#[test]") && !attribute.iter().any(|a| a.starts_with("#[ignore"))
        })
    })
}

/* ---------- 1. Leiter-Test ---------- */

/// Der Leiter-Test: jede Fixture überlebt alle Migrationen ohne Verlust.
#[test]
fn fixtures_ueberleben_alle_migrationen() {
    let liste = fixtures();
    assert!(
        !liste.is_empty(),
        "Keine Fixture in tests/fixtures. Mindestens kladdy-v0012.db muss da sein (README dort)."
    );
    // Frisch migrierte Datenbank als Vergleich für das Schema
    let frisch = tauri::async_runtime::block_on(async {
        let mut c = crate::datenbank::testhilfe::test_db().await;
        let s = schema(&mut c).await;
        c.close().await.unwrap();
        s
    });
    let neueste = MIGRATIONEN.last().unwrap().version;

    for (version, quelle) in liste {
        let name = quelle.file_name().unwrap().to_string_lossy().to_string();
        let ordner = testordner(&format!("leiter-{version}"));
        let db = ordner.join("kladdy.db");
        std::fs::copy(&quelle, &db).unwrap();
        tauri::async_runtime::block_on(async {
            let mut c = verbinden(&db).await;

            // Die Fixture passt zu den ausgelieferten Migrationen (sonst wurde eine alte Migration geändert)
            let angewendet: Vec<(i64, bool, Vec<u8>)> = sqlx::query_as(
                "SELECT version, success, checksum FROM _sqlx_migrations ORDER BY version",
            )
            .fetch_all(&mut c)
            .await
            .unwrap();
            let erwartet: Vec<i64> = MIGRATIONEN
                .iter()
                .map(|m| m.version)
                .take_while(|v| *v <= version)
                .collect();
            assert_eq!(
                angewendet.iter().map(|a| a.0).collect::<Vec<_>>(),
                erwartet,
                "{name}: hat nicht genau die Migrationen 1..={version}"
            );
            for (v, erfolgreich, summe) in &angewendet {
                let m = MIGRATIONEN.iter().find(|m| m.version == *v).unwrap();
                assert!(
                    erfolgreich,
                    "{name}: Migration {v} als abgebrochen vermerkt"
                );
                assert_eq!(
                    Sha384::digest(m.sql.as_bytes()).as_slice(),
                    summe.as_slice(),
                    "{name}: Migration {v} wurde nach der Auslieferung geändert. Nie ändern, neue Migration anhängen!"
                );
            }

            // Jede Tabelle hat Daten (sonst prüft der Test für sie nichts)
            let vorher_zeilen = tabellen_zeilen(&mut c).await.unwrap();
            for (t, n) in &vorher_zeilen {
                assert!(
                    *n > 0,
                    "{name}: Tabelle {t} ist leer. Jede Tabelle braucht Daten in der Fixture."
                );
            }
            let spalten = spalten_lesen(&mut c).await;
            let vorher = abbild(&mut c, &spalten).await;
            let vorher_trigger = namen(&mut c, "trigger").await;
            let vorher_index = namen(&mut c, "index").await;

            migrieren_alle(&mut c).await;

            // Keine Tabelle weg, Zeilenzahlen gleich (außer erlaubt)
            let nachher_zeilen = tabellen_zeilen(&mut c).await.unwrap();
            let nachher_spalten = spalten_lesen(&mut c).await;
            let nachher = abbild(&mut c, &nachher_spalten).await;
            let mut fehler: Vec<String> = Vec::new();
            for (t, &n) in vorher_zeilen
                .iter()
                .filter(|(t, _)| *t != "_sqlx_migrations")
            {
                let gilt = |art: fn(AusnahmeArt) -> bool| ausnahme_gilt(version, neueste, t, art);
                match nachher_zeilen.get(t) {
                    None if !gilt(|a| a == AusnahmeArt::TabelleWeg) => {
                        fehler.push(format!("Tabelle {t} fehlt"));
                        continue;
                    }
                    None => continue,
                    Some(&m) if m < n && !gilt(|a| a == AusnahmeArt::ZeilenWeg) => {
                        fehler.push(format!("{t}: {n} ⇒ {m} Zeilen"));
                    }
                    Some(&m) if m > n && !gilt(|a| a == AusnahmeArt::ZeilenDazu) => {
                        fehler.push(format!(
                            "{t}: {n} ⇒ {m} Zeilen (neue Zeilen ohne Eintrag in AUSNAHMEN)"
                        ));
                    }
                    _ => {}
                }
                // Jede vorhandene Zeile mit jedem vorhandenen Wert
                let erlaubte_spalten: Vec<&str> = AUSNAHMEN
                    .iter()
                    .filter(|a| a.version > version && a.objekt == t)
                    .filter_map(|a| match a.art {
                        AusnahmeArt::Werte(s) => Some(s.iter().copied()),
                        _ => None,
                    })
                    .flatten()
                    .collect();
                let zeilen_weg = gilt(|a| a == AusnahmeArt::ZeilenWeg);
                let neu = &nachher[t];
                for (schluessel, felder) in &vorher[t] {
                    let Some(neue_felder) = neu.get(schluessel) else {
                        if !zeilen_weg {
                            fehler.push(format!("{t}[{schluessel}] fehlt"));
                        }
                        continue;
                    };
                    for (spalte, wert) in felder {
                        match neue_felder.get(spalte) {
                            Some(w) if w == wert => {}
                            _ if erlaubte_spalten.contains(&spalte.as_str()) => {}
                            Some(w) => {
                                fehler.push(format!("{t}[{schluessel}].{spalte}: {wert} ⇒ {w}"))
                            }
                            None => fehler.push(format!("Spalte {t}.{spalte} fehlt")),
                        }
                    }
                }
            }

            // Datei in Ordnung, Fremdschlüssel stimmen
            fehler.extend(integritaet(&mut c).await.unwrap());
            let fk: Vec<(String, Option<i64>, String)> =
                sqlx::query_as("SELECT \"table\", rowid, parent FROM pragma_foreign_key_check")
                    .fetch_all(&mut c)
                    .await
                    .unwrap();
            fehler.extend(
                fk.iter()
                    .map(|(t, r, p)| format!("Fremdschlüssel {t}[{r:?}] ⇒ {p} verletzt")),
            );

            // Trigger und Indizes: keiner verschwunden (außer erlaubt), alle GoBD-Trigger da
            let nachher_trigger = namen(&mut c, "trigger").await;
            for t in vorher_trigger.difference(&nachher_trigger) {
                if !ausnahme_gilt(version, neueste, t, |a| a == AusnahmeArt::TriggerWeg) {
                    fehler.push(format!("Trigger {t} fehlt"));
                }
            }
            for t in GOBD_TRIGGER {
                if !nachher_trigger.contains(*t) {
                    fehler.push(format!("GoBD-Trigger {t} fehlt"));
                }
            }
            let nachher_index = namen(&mut c, "index").await;
            for i in vorher_index.difference(&nachher_index) {
                fehler.push(format!("Index {i} fehlt"));
            }

            // Schema wie frisch migriert (keine Reste, kein Unterschied je nach Weg)
            let jetzt = schema(&mut c).await;
            if jetzt != frisch {
                let anders: Vec<String> = jetzt
                    .keys()
                    .chain(frisch.keys())
                    .filter(|k| jetzt.get(*k) != frisch.get(*k))
                    .map(|(t, n)| format!("{t} {n}"))
                    .collect::<BTreeSet<_>>()
                    .into_iter()
                    .collect();
                fehler.push(format!(
                    "Schema weicht von einer frisch migrierten Datenbank ab: {anders:?}"
                ));
            }

            // GoBD-Trigger wirken auf den alten Daten (jeder Versuch in einer Transaktion, die zurückgerollt wird)
            for sql in MUSS_SCHEITERN {
                let mut tx = c.begin().await.unwrap();
                if sqlx::query(sql).execute(&mut *tx).await.is_ok() {
                    fehler.push(format!("„{sql}“ müsste scheitern (GoBD)"));
                }
                tx.rollback().await.unwrap();
            }

            c.close().await.unwrap();
            assert!(
                fehler.is_empty(),
                "{name} nach Migration auf {neueste}: Daten verloren oder verändert:\n  {}",
                fehler.join("\n  ")
            );
        });
        let _ = std::fs::remove_dir_all(&ordner);
    }
}

/// Jede Ausnahme nennt einen existierenden Test und eine existierende Migration.
#[test]
fn ausnahmen_haben_eigene_tests() {
    for a in AUSNAHMEN {
        assert!(
            MIGRATIONEN.iter().any(|m| m.version == a.version),
            "AUSNAHMEN: Migration {} gibt es nicht",
            a.version
        );
        assert!(
            test_vorhanden(a.test),
            "AUSNAHMEN: Migration {} ({}) nennt den Test „{}“, den es nicht gibt",
            a.version,
            a.objekt,
            a.test
        );
    }
}

/// Erzeugt eine Fixture: `KLADDY_FIXTURE=12 cargo test fixture_erzeugen -- --ignored`
/// (in src-tauri). Migriert eine leere Datei bis zur Version, spielt `tests/fixtures/kladdy-vNNNN.sql` in einer
/// Transaktion ein und schreibt `kladdy-vNNNN.db`. Eine vorhandene .db wird nie überschrieben.
#[test]
#[ignore]
fn fixture_erzeugen() {
    let Ok(text) = std::env::var("KLADDY_FIXTURE") else {
        eprintln!("KLADDY_FIXTURE nicht gesetzt, nichts zu tun.");
        return;
    };
    let version: i64 = text
        .trim()
        .parse()
        .expect("KLADDY_FIXTURE: Versionsnummer, z. B. 12");
    let anzahl = MIGRATIONEN
        .iter()
        .position(|m| m.version == version)
        .expect("KLADDY_FIXTURE: unbekannte Migration")
        + 1;
    let sql_datei = fixtures_ordner().join(format!("kladdy-v{version:04}.sql"));
    let ziel = fixtures_ordner().join(format!("kladdy-v{version:04}.db"));
    assert!(
        !ziel.exists(),
        "{} gibt es schon. Ausgelieferte Fixtures nie ändern.",
        ziel.display()
    );
    let daten = std::fs::read_to_string(&sql_datei)
        .unwrap_or_else(|e| panic!("{}: {e}", sql_datei.display()));
    let ordner = testordner(&format!("fixture-{version}"));
    let db = ordner.join("kladdy.db");
    tauri::async_runtime::block_on(async {
        crate::datenbank::testhilfe::migrieren(&db, anzahl).await;
        let mut c = verbinden(&db).await;
        let mut tx = c.begin().await.unwrap();
        sqlx::raw_sql(&daten).execute(&mut *tx).await.unwrap();
        tx.commit().await.unwrap();
        assert!(integritaet(&mut c).await.unwrap().is_empty());
        sqlx::query("VACUUM INTO ?")
            .bind(ziel.to_str().unwrap())
            .execute(&mut c)
            .await
            .unwrap();
        c.close().await.unwrap();
    });
    let _ = std::fs::remove_dir_all(&ordner);
    eprintln!("Geschrieben: {}", ziel.display());
}

/* ---------- 3. Prüfregeln für Migrationsdateien ---------- */

/// SQL ohne Kommentare und ohne Inhalt von Zeichenketten (`'…'` wird zu `''`), in Großbuchstaben.
fn ohne_kommentare(sql: &str) -> String {
    let mut aus = String::with_capacity(sql.len());
    let mut zeichen = sql.chars().peekable();
    while let Some(z) = zeichen.next() {
        match z {
            '-' if zeichen.peek() == Some(&'-') => {
                for z in zeichen.by_ref() {
                    if z == '\n' {
                        aus.push('\n');
                        break;
                    }
                }
            }
            '/' if zeichen.peek() == Some(&'*') => {
                zeichen.next();
                let mut vorher = ' ';
                for z in zeichen.by_ref() {
                    if vorher == '*' && z == '/' {
                        break;
                    }
                    vorher = z;
                }
                aus.push(' ');
            }
            '\'' => {
                aus.push_str("''");
                while let Some(z) = zeichen.next() {
                    if z == '\'' {
                        if zeichen.peek() == Some(&'\'') {
                            zeichen.next();
                        } else {
                            break;
                        }
                    }
                }
            }
            _ => aus.extend(z.to_uppercase()),
        }
    }
    aus
}

/// Gefährliche Befehle in einer Migration (je Fund eine Beschreibung).
fn gefaehrlich(sql: &str) -> Vec<String> {
    let mut funde = Vec::new();
    for befehl in ohne_kommentare(sql).split(';') {
        let b = befehl.split_whitespace().collect::<Vec<_>>().join(" ");
        if b.is_empty() {
            continue;
        }
        let kurz: String = b.chars().take(60).collect();
        let mut fund = |was: &str| funde.push(format!("{was}: „{kurz}…“"));
        if b.starts_with("DROP TABLE") {
            fund("DROP TABLE");
        }
        if b.contains(" DROP COLUMN ") {
            fund("DROP COLUMN");
        }
        if b.starts_with("ALTER TABLE") && b.contains(" RENAME ") {
            fund("ALTER TABLE … RENAME");
        }
        for (i, _) in b.match_indices("DELETE FROM") {
            if !b[i..].contains(" WHERE ") {
                fund("DELETE FROM ohne WHERE");
            }
        }
        if b.contains("PRAGMA FOREIGN_KEYS") {
            fund("PRAGMA foreign_keys");
        }
        if b.contains("WRITABLE_SCHEMA") {
            fund("writable_schema");
        }
        let erstes = b.split(' ').next().unwrap_or_default();
        if ["BEGIN", "COMMIT", "ROLLBACK", "SAVEPOINT", "RELEASE"].contains(&erstes)
            || b == "END TRANSACTION"
        {
            fund("eigene Transaktion");
        }
    }
    funde
}

/// Namen der Tests aus den Markierungen `-- SICHERHEIT: geprüft in <testname>`.
fn markierungen(sql: &str) -> Vec<String> {
    sql.lines()
        .filter_map(|z| z.trim().strip_prefix(MARKER))
        .map(|rest| rest.trim().trim_end_matches('.').to_string())
        .collect()
}

/// Gefährliche Befehle nur mit Markierung, die einen existierenden Test nennt.
#[test]
fn migrationen_ohne_gefaehrliche_befehle() {
    let mut fehler = Vec::new();
    for m in MIGRATIONEN {
        let funde = gefaehrlich(m.sql);
        if funde.is_empty() {
            continue;
        }
        let tests: Vec<String> = markierungen(m.sql)
            .into_iter()
            .chain(
                ALTLASTEN
                    .iter()
                    .filter(|(v, _)| *v == m.version && m.version <= ALTLASTEN_BIS)
                    .map(|(_, t)| t.to_string()),
            )
            .collect();
        if tests.is_empty() {
            fehler.push(format!(
                "Migration {} ({}) enthält {}. Nur mit Markierung „{MARKER}<testname>“ und eigenem Test (ANLEITUNG §5).",
                m.version,
                m.beschreibung,
                funde.join(", ")
            ));
        }
        for t in tests.iter().filter(|t| !test_vorhanden(t)) {
            fehler.push(format!(
                "Migration {} nennt den Test „{t}“, den es nicht gibt (als #[test], nicht #[ignore]).",
                m.version
            ));
        }
    }
    assert!(fehler.is_empty(), "{}", fehler.join("\n"));
}

/// Jede Datei in `migrations/` ist in `MIGRATIONEN` eingetragen (eine vergessene liefe nie).
#[test]
fn jede_migrationsdatei_ist_eingetragen() {
    let mut dateien: Vec<String> = std::fs::read_dir(manifest().join("migrations"))
        .unwrap()
        .flatten()
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .filter(|n| n.ends_with(".sql"))
        .collect();
    dateien.sort();
    assert_eq!(
        dateien.len(),
        MIGRATIONEN.len(),
        "Migrationsdatei nicht in MIGRATIONEN: {dateien:?}"
    );
    for (datei, m) in dateien.iter().zip(MIGRATIONEN) {
        let inhalt = std::fs::read_to_string(manifest().join("migrations").join(datei)).unwrap();
        assert!(
            datei.starts_with(&format!("{:04}_", m.version)) && inhalt == m.sql,
            "{datei} passt nicht zu Migration {} in MIGRATIONEN",
            m.version
        );
    }
}

#[test]
fn pruefregeln_erkennen_gefaehrliche_befehle() {
    let gut = "-- DROP TABLE x; DELETE FROM y;\nCREATE TABLE a (b TEXT DEFAULT 'DROP TABLE c;');\n\
               DELETE FROM a WHERE b = 'x';\nCREATE TRIGGER t BEFORE DELETE ON a BEGIN SELECT RAISE(ABORT, 'nein'); END;\n\
               DROP TRIGGER t;";
    assert_eq!(gefaehrlich(gut), Vec::<String>::new());
    for (sql, was) in [
        ("DROP TABLE kunden;", "DROP TABLE"),
        ("drop  table\n kunden", "DROP TABLE"),
        ("DELETE FROM kunden;", "DELETE FROM ohne WHERE"),
        ("ALTER TABLE a RENAME TO b;", "ALTER TABLE … RENAME"),
        (
            "ALTER TABLE a RENAME COLUMN x TO y;",
            "ALTER TABLE … RENAME",
        ),
        ("ALTER TABLE a DROP COLUMN x;", "DROP COLUMN"),
        ("PRAGMA foreign_keys = OFF;", "PRAGMA foreign_keys"),
        ("PRAGMA writable_schema = ON;", "writable_schema"),
        ("BEGIN; CREATE TABLE a (b);", "eigene Transaktion"),
        ("COMMIT;", "eigene Transaktion"),
        (
            "CREATE TRIGGER t AFTER INSERT ON a BEGIN DELETE FROM b; END;",
            "DELETE FROM ohne WHERE",
        ),
    ] {
        let funde = gefaehrlich(sql);
        assert!(funde.iter().any(|f| f.starts_with(was)), "{sql}: {funde:?}");
    }
    assert_eq!(
        markierungen("-- SICHERHEIT: geprüft in migration_0013_test\nPRAGMA writable_schema = ON;"),
        vec!["migration_0013_test".to_string()]
    );
    assert!(test_vorhanden("migration_0006_behaelt_das_protokoll"));
    assert!(
        !test_vorhanden("fixture_erzeugen"),
        "ignorierte Tests zählen nicht"
    );
    assert!(!test_vorhanden("gibt_es_nicht"));
}

/// Keine Datei der Belegablage oder der Logos wird beim Start, bei Migrationen oder Updates gelöscht oder verschoben:
/// Ordner rekursiv löschen dürfen nur die Demo-Daten (nur Debug). Im Sicherungsziel nur Zwischendateien und rotierte
/// Datenbankkopien (Issue #60).
#[test]
fn nur_bekannte_stellen_loeschen_ordner() {
    let erlaubt = ["demo.rs", "migrationsschutz.rs"];
    for e in std::fs::read_dir(manifest().join("src")).unwrap().flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        if !name.ends_with(".rs") || erlaubt.contains(&name.as_str()) {
            continue;
        }
        let text = std::fs::read_to_string(e.path()).unwrap();
        // nur Produktionscode (vor dem Testmodul)
        let code = text.split("#[cfg(test)]").next().unwrap_or_default();
        assert!(
            !code.contains("remove_dir_all"),
            "{name}: remove_dir_all im Produktionscode. Belegablage und Logos dürfen nie gelöscht werden (ANLEITUNG §5)."
        );
    }
    // Sicherungsziel (zielsicherung.rs): gelöscht werden dort nur Zwischendateien (`zwischen_entfernen`, nur Namen
    // `.….kladdy-teil`) und rotierte Datenbankkopien (Rotation aus sicherungen.rs, nur über `datenbank/`).
    let text = std::fs::read_to_string(manifest().join("src/zielsicherung.rs")).unwrap();
    let code = text.split("#[cfg(test)]").next().unwrap_or_default();
    let start = code
        .find("fn zwischen_entfernen(")
        .expect("zwischen_entfernen fehlt");
    let ende = start + code[start..].find("\n}\n").unwrap();
    let helfer = &code[start..ende];
    assert!(helfer.contains("ist_zwischen") && helfer.matches("remove_file").count() == 1);
    let rest = format!("{}{}", &code[..start], &code[ende..]);
    for verboten in ["remove_file", "remove_dir", "unlink", "trash"] {
        assert!(
            !rest.contains(verboten),
            "zielsicherung.rs: {verboten} außerhalb von zwischen_entfernen. Im Ziel dürfen nur Zwischendateien und \
             rotierte Datenbankkopien weg (ANLEITUNG §5)."
        );
    }
    let rotationen: Vec<&str> = rest.split("rotieren(").skip(1).collect();
    assert_eq!(
        rotationen.len(),
        2,
        "zielsicherung.rs: unerwartete Rotation"
    );
    assert!(
        rotationen.iter().all(|r| r.starts_with("&db_ordner,")),
        "zielsicherung.rs: Rotation nur in datenbank/ des Ziels"
    );
    let db_ordner = rest.matches("let db_ordner = ").collect::<Vec<_>>().len();
    assert_eq!(db_ordner, 1);
    assert!(rest.contains("let db_ordner = wurzel.join(DATENBANK);"));
}

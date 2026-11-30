//! Datensicherheit bei Migrationen und Updates (ANLEITUNG §5 „Datensicherheit bei Migrationen und Updates“).
//!
//! - `kopie_pruefen`: Jede Sicherung vor Migrationen wird nach dem `VACUUM INTO` nur lesend geöffnet und geprüft
//!   (`integrity_check`, Zeilen jeder Tabelle wie in der Quelle). Erst dann darf migriert werden (datenbank.rs).
//! - `stand_bewerten`: Vor dem Öffnen liest der Start, welche Migrationen die Datei kennt. Stammt sie aus einer
//!   neueren Kladdy-Version (Downgrade), ist eine Migration abgebrochen (sqlx: „dirty“) oder weicht eine Prüfsumme ab,
//!   wird die Datei NICHT geöffnet (`SperrStatus`, `datenbank_url` gibt sie nicht heraus) und das Frontend zeigt
//!   eine Sperrseite mit Meldung, wo sinnvoll mit „Sicherung wiederherstellen“.
//! - `datenbank_ladefehler`: Scheitert `Database.load` (z. B. eine Migration bricht ab), nimmt tauri-plugin-sql die
//!   Migrationen schon vorher aus seiner Liste; ein zweiter Versuch öffnete die halb migrierte Datei ohne Migrationen.
//!   Sind danach noch Migrationen offen, wird deshalb gesperrt statt erneut geladen.
//! - `migration_pruefen`: Nach dem Laden (und damit nach den Migrationen) vergleicht das Frontend einmal die Zeilen
//!   jeder Tabelle mit der Sicherung dieses Starts und prüft `integrity_check`. Fehlt etwas, blockiert es die App mit
//!   „Sicherung vom … wiederherstellen“ und „Trotzdem öffnen“. Es wird nie etwas gelöscht.
//! - `AUSNAHMEN`: beabsichtigte Datenänderungen einzelner Migrationen; gelten für den Leiter-Test
//!   (src/migrationsschutz.rs) und die Prüfung nach dem Update. Jede nennt den Test, der sie prüft.
//! - `belegdateien_pruefen`: Einstellungen › Daten, nur lesend: Gibt es jede abgelegte Belegdatei noch und passt ihre
//!   Prüfsumme? Dazu das Firmenlogo und die Logos ausgestellter Belege (`snapshot_json.dokument.logo`).

use std::collections::BTreeMap;
use std::fs::File;
use std::path::{Component, Path, PathBuf};
use std::sync::Mutex;

use serde::Serialize;
use sha2::{Digest, Sha384};
use sqlx::sqlite::SqliteConnectOptions;
use sqlx::{ConnectOptions, Connection, SqliteConnection};
use tauri::Manager;
use tauri_plugin_sql::DbInstances;

use crate::datenbank::{self, DB_DATEI, MIGRATIONEN, MigrationsDatei, db_fehler, url_zu};
use crate::sicherungen::{self, Art};

/* ---------- Beabsichtigte Änderungen einzelner Migrationen ---------- */

/// Was eine Migration bewusst an vorhandenen Daten ändert.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AusnahmeArt {
    /// Neue Zeilen in einer vorhandenen Tabelle (z. B. Standarddaten).
    ZeilenDazu,
    /// Zeilen fallen weg. Nur mit sehr gutem Grund und eigenem Test.
    ZeilenWeg,
    /// Diese Spalten vorhandener Zeilen ändern sich.
    Werte(&'static [&'static str]),
    /// Die Tabelle fällt weg (Daten vorher woanders hin übernommen).
    TabelleWeg,
    /// Der Trigger fällt weg (ersetzt durch einen mit anderem Namen). Nur der Leiter-Test wertet das aus.
    #[allow(dead_code)]
    TriggerWeg,
}

/// Eine beabsichtigte Änderung: Migration `version` ändert `objekt` (Tabelle bzw. Trigger) so wie `art`.
/// `test` = Name des Tests, der genau das prüft (der Leiter-Test verlangt, dass es ihn gibt).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Ausnahme {
    pub version: i64,
    pub objekt: &'static str,
    pub art: AusnahmeArt,
    pub test: &'static str,
}

/// Alle beabsichtigten Änderungen. Neue Migration, die vorhandene Daten ändert ⇒ hier eintragen, mit eigenem Test.
pub const AUSNAHMEN: &[Ausnahme] = &[
    // 0008: optionale Kategorien (ausgeblendet) und EÜR-Zuordnung je Kategorie
    Ausnahme {
        version: 8,
        objekt: "kategorien",
        art: AusnahmeArt::ZeilenDazu,
        test: "migration_kategorien_katalog_und_euer_zuordnung",
    },
    // 0011: aktive eigene Vorlage in `vorlagen_design`, `vorlage_id` der Entwürfe
    Ausnahme {
        version: 11,
        objekt: "einstellungen",
        art: AusnahmeArt::ZeilenDazu,
        test: "migration_vorlagen_eigene",
    },
    Ausnahme {
        version: 11,
        objekt: "einstellungen",
        art: AusnahmeArt::Werte(&["wert"]),
        test: "migration_vorlagen_eigene",
    },
    Ausnahme {
        version: 11,
        objekt: "rechnungen",
        art: AusnahmeArt::Werte(&["vorlage_id"]),
        test: "migration_vorlagen_eigene",
    },
];

/// Gilt für Datenbanken mit Stand `von`, die auf `bis` migriert werden, eine Ausnahme dieser Art für `objekt`?
pub fn ausnahme_gilt(
    von: i64,
    bis: i64,
    objekt: &str,
    passt: impl Fn(AusnahmeArt) -> bool,
) -> bool {
    AUSNAHMEN
        .iter()
        .any(|a| a.version > von && a.version <= bis && a.objekt == objekt && passt(a.art))
}

/* ---------- Zählen und Prüfen ---------- */

/// Zeilen je Tabelle (ohne SQLite-eigene Tabellen), sortiert nach Name.
pub async fn tabellen_zeilen(
    c: &mut SqliteConnection,
) -> Result<BTreeMap<String, i64>, sqlx::Error> {
    let tabellen: Vec<String> = sqlx::query_scalar(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .fetch_all(&mut *c)
    .await?;
    let mut zeilen = BTreeMap::new();
    for t in tabellen {
        let sql = format!("SELECT count(*) FROM \"{}\"", t.replace('"', "\"\""));
        let n: i64 = sqlx::query_scalar(&sql).fetch_one(&mut *c).await?;
        zeilen.insert(t, n);
    }
    Ok(zeilen)
}

/// `PRAGMA integrity_check`: leer = in Ordnung, sonst die gemeldeten Probleme.
pub async fn integritaet(c: &mut SqliteConnection) -> Result<Vec<String>, sqlx::Error> {
    let zeilen: Vec<String> = sqlx::query_scalar("PRAGMA integrity_check")
        .fetch_all(&mut *c)
        .await?;
    Ok(if zeilen == ["ok"] { Vec::new() } else { zeilen })
}

/// Höchste erfolgreich angewendete Migration (0 ohne Tabelle `_sqlx_migrations`).
async fn schema_stand(c: &mut SqliteConnection) -> Result<i64, sqlx::Error> {
    let da: i64 = sqlx::query_scalar(
        "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations'",
    )
    .fetch_one(&mut *c)
    .await?;
    if da == 0 {
        return Ok(0);
    }
    sqlx::query_scalar("SELECT coalesce(max(version), 0) FROM _sqlx_migrations WHERE success = 1")
        .fetch_one(&mut *c)
        .await
}

/// Öffnet eine Datei nur lesend (die Datenbank selbst, ohne `immutable`: sie kann ein Journal haben).
async fn nur_lesen(datei: &Path) -> Result<SqliteConnection, String> {
    SqliteConnectOptions::new()
        .filename(datei)
        .read_only(true)
        .create_if_missing(false)
        .connect()
        .await
        .map_err(|e| format!("Datenbank öffnen ({}): {e}", datei.display()))
}

/// Prüft eine frisch angelegte Kopie: lesbar, `integrity_check` in Ordnung, jede Tabelle mit derselben Zeilenzahl
/// wie die Quelle (`quelle`, aus `tabellen_zeilen` derselben Verbindung, die kopiert hat).
pub async fn kopie_pruefen(kopie: &Path, quelle: &BTreeMap<String, i64>) -> Result<(), String> {
    let mut c = nur_lesen(kopie).await?;
    let ergebnis = async {
        let probleme = integritaet(&mut c)
            .await
            .map_err(|e| format!("Kopie lesen: {e}"))?;
        if !probleme.is_empty() {
            return Err(format!("Kopie beschädigt ({})", probleme.join("; ")));
        }
        let zeilen = tabellen_zeilen(&mut c)
            .await
            .map_err(|e| format!("Kopie lesen: {e}"))?;
        let abweichend: Vec<String> = quelle
            .iter()
            .filter(|(t, n)| zeilen.get(*t) != Some(n))
            .map(|(t, n)| {
                let k = zeilen.get(t).map_or("fehlt".to_string(), i64::to_string);
                format!("{t}: {n} ⇒ {k}")
            })
            .collect();
        if abweichend.is_empty() {
            Ok(())
        } else {
            Err(format!("Kopie unvollständig ({})", abweichend.join(", ")))
        }
    }
    .await;
    let _ = c.close().await;
    ergebnis
}

/* ---------- Stand der Migrationen in einer Datei ---------- */

/// Eine Zeile aus `_sqlx_migrations`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Angewendet {
    pub version: i64,
    pub erfolgreich: bool,
    pub pruefsumme: Vec<u8>,
}

/// Was der Start mit einer vorhandenen Datei machen darf.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Stand {
    /// Passt zur App; `offen` = noch anzuwendende Migrationen (aufsteigend).
    Bereit { offen: Vec<i64> },
    /// Enthält Migrationen, die diese App nicht kennt (ältere App installiert).
    Neuer { versionen: Vec<i64> },
    /// Eine Migration ist als nicht erfolgreich vermerkt (sqlx „dirty“).
    Abgebrochen { version: i64 },
    /// Eine angewendete Migration hat eine andere Prüfsumme als die der App.
    Abweichend { version: i64 },
}

/// Bewertet die angewendeten Migrationen gegen `bekannt` (wie sqlx es beim Laden täte, aber ohne etwas zu ändern).
pub fn stand_bewerten(angewendet: &[Angewendet], bekannt: &[MigrationsDatei]) -> Stand {
    let neuer: Vec<i64> = angewendet
        .iter()
        .filter(|a| !bekannt.iter().any(|m| m.version == a.version))
        .map(|a| a.version)
        .collect();
    if !neuer.is_empty() {
        return Stand::Neuer { versionen: neuer };
    }
    if let Some(a) = angewendet.iter().find(|a| !a.erfolgreich) {
        return Stand::Abgebrochen { version: a.version };
    }
    for a in angewendet {
        if let Some(m) = bekannt.iter().find(|m| m.version == a.version)
            && Sha384::digest(m.sql.as_bytes()).as_slice() != a.pruefsumme.as_slice()
        {
            return Stand::Abweichend { version: a.version };
        }
    }
    let mut offen: Vec<i64> = bekannt
        .iter()
        .map(|m| m.version)
        .filter(|v| !angewendet.iter().any(|a| a.version == *v))
        .collect();
    offen.sort_unstable();
    Stand::Bereit { offen }
}

/// Liest `_sqlx_migrations` aus `db` (nur lesend). `None`, wenn es die Datei nicht gibt, sie leer ist oder noch
/// keine Migration gelaufen ist (frische Datenbank).
pub async fn stand_lesen(db: &Path) -> Result<Option<Vec<Angewendet>>, String> {
    match std::fs::metadata(db) {
        Ok(m) if m.len() == 0 => return Ok(None),
        Ok(_) => {}
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(format!("Datenbank lesen ({}): {e}", db.display())),
    }
    let mut c = nur_lesen(db).await?;
    let ergebnis = async {
        let da: i64 = sqlx::query_scalar(
            "SELECT count(*) FROM sqlite_master WHERE type = 'table' AND name = '_sqlx_migrations'",
        )
        .fetch_one(&mut c)
        .await?;
        if da == 0 {
            return Ok(None);
        }
        let zeilen: Vec<(i64, bool, Vec<u8>)> = sqlx::query_as(
            "SELECT version, success, checksum FROM _sqlx_migrations ORDER BY version",
        )
        .fetch_all(&mut c)
        .await?;
        Ok(Some(
            zeilen
                .into_iter()
                .map(|(version, erfolgreich, pruefsumme)| Angewendet {
                    version,
                    erfolgreich,
                    pruefsumme,
                })
                .collect(),
        ))
    }
    .await
    .map_err(|e: sqlx::Error| format!("Migrationen lesen ({}): {e}", db.display()));
    let _ = c.close().await;
    ergebnis
}

/* ---------- Sperre (Frontend: components/shell/DatenbankSperre.tsx) ---------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum SperrArt {
    /// Daten aus einer neueren Kladdy-Version (Downgrade)
    Neuer,
    /// Migration als abgebrochen vermerkt
    Abgebrochen,
    /// Prüfsumme einer angewendeten Migration weicht ab
    Abweichend,
    /// Migration beim Laden fehlgeschlagen
    Fehlgeschlagen,
    /// Nach dem Update fehlen Daten oder die Datei ist beschädigt (mit „Trotzdem öffnen“)
    Pruefung,
}

/// Verweis auf eine Sicherung, die das Frontend wiederherstellen kann (`sicherung_wiederherstellen_vormerken`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Verweis {
    /// `<art>/<datei>`
    pub name: String,
    /// UTC, `JJJJ-MM-TTThh:mm:ssZ`
    pub zeitpunkt: String,
}

/// Tabelle mit weniger Zeilen als in der Sicherung (`nachher` None = Tabelle fehlt).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Verlust {
    pub tabelle: String,
    pub vorher: i64,
    pub nachher: Option<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Sperre {
    pub art: SperrArt,
    /// fertiger Text (was, warum, was tun)
    pub text: String,
    /// Sicherung von vor dem Update, falls vorhanden und nutzbar
    pub sicherung: Option<Verweis>,
    /// nur bei `Pruefung`
    pub verluste: Vec<Verlust>,
    /// nur bei `Pruefung`: Meldungen von `integrity_check`
    pub integritaet: Vec<String>,
}

/// Sperre dieses Programmlaufs: gesetzt beim Start (`stand_bewerten`) oder nach einem fehlgeschlagenen Laden.
/// Solange gesetzt, gibt `datenbank_url` die echte Datei nicht heraus.
#[derive(Debug, Default)]
pub struct SperrStatus(pub Mutex<Option<Sperre>>);

impl SperrStatus {
    pub fn text(&self) -> Option<String> {
        self.0
            .lock()
            .ok()
            .and_then(|s| s.as_ref().map(|s| s.text.clone()))
    }
}

/// Die Sicherung vor Migrationen, die DIESER Start angelegt (und geprüft) hat.
#[derive(Debug, Default)]
pub struct VorMigration(pub Mutex<Option<PathBuf>>);

/// Text und Art der Sperre für einen Stand, der nicht geöffnet werden darf (`None` bei `Bereit`).
pub fn sperre_fuer(stand: &Stand, db: &Path, sicherung: Option<Verweis>) -> Option<Sperre> {
    let datei = db.display();
    let bekannt = MIGRATIONEN.last().map_or(0, |m| m.version);
    let (art, text, sicherung) = match stand {
        Stand::Bereit { .. } => return None,
        Stand::Neuer { versionen } => (
            SperrArt::Neuer,
            format!(
                "Diese Daten stammen aus einer neueren Kladdy-Version – bitte die aktuelle Version installieren. \
                 Die Datenbank hat schon den Stand {}, diese Kladdy-Version kennt nur bis {bekannt}. Kladdy hat \
                 die Datenbank nicht geöffnet, deine Daten sind unverändert. Datenbank: {datei}",
                versionen.iter().max().copied().unwrap_or(0)
            ),
            None,
        ),
        Stand::Abgebrochen { version } => (
            SperrArt::Abgebrochen,
            format!(
                "Ein Datenbank-Update (Schritt {version}) wurde nicht abgeschlossen. Damit nichts verloren geht, hat \
                 Kladdy die Datenbank nicht geöffnet. Du kannst die Sicherung von vor dem Update wiederherstellen \
                 oder Kladdy neu installieren. Datenbank: {datei}"
            ),
            sicherung,
        ),
        Stand::Abweichend { version } => (
            SperrArt::Abweichend,
            format!(
                "Die Datenbank passt nicht zu dieser Kladdy-Version (Schritt {version} weicht ab). Kladdy hat sie \
                 nicht geöffnet, deine Daten sind unverändert. Bitte die aktuelle Kladdy-Version installieren. \
                 Datenbank: {datei}"
            ),
            None,
        ),
    };
    Some(Sperre {
        art,
        text,
        sicherung,
        verluste: Vec::new(),
        integritaet: Vec::new(),
    })
}

/// Sperre nach einem fehlgeschlagenen `Database.load`, wenn die Datei danach noch offene Migrationen hat.
pub fn sperre_nach_ladefehler(
    stand: &Stand,
    db: &Path,
    fehler: &str,
    sicherung: Option<Verweis>,
) -> Option<Sperre> {
    if let Some(s) = sperre_fuer(stand, db, sicherung.clone()) {
        return Some(s);
    }
    match stand {
        Stand::Bereit { offen } if !offen.is_empty() => Some(Sperre {
            art: SperrArt::Fehlgeschlagen,
            text: format!(
                "Das Datenbank-Update ist fehlgeschlagen ({fehler}). Kladdy arbeitet nicht mit einer halb umgestellten \
                 Datenbank weiter. Deine Daten von vor dem Update sind gesichert. Bitte Kladdy neu starten; klappt es \
                 dann nicht, die Sicherung wiederherstellen und den Fehler melden. Datenbank: {}",
                db.display()
            ),
            sicherung,
            verluste: Vec::new(),
            integritaet: Vec::new(),
        }),
        _ => None,
    }
}

/// Neueste Sicherung vor Migrationen, die diese App wiederherstellen kann (bevorzugt die dieses Starts).
pub async fn letzte_vor_migration(
    sicherungen_ordner: &Path,
    dieser_start: Option<&Path>,
) -> Option<Verweis> {
    let stamm = sicherungen::stamm(DB_DATEI);
    if let Some(p) = dieser_start
        && let Some(datei) = p.file_name().and_then(|n| n.to_str())
        && let Some(stempel) = sicherungen::stempel_aus_name(datei, stamm, Art::VorMigration)
        && sicherungen::inhalt_pruefen(p, false).await.is_ok()
    {
        return Some(Verweis {
            name: format!("{}/{datei}", Art::VorMigration.ordner()),
            zeitpunkt: stempel.iso(),
        });
    }
    sicherungen::auflisten(sicherungen_ordner, stamm)
        .await
        .into_iter()
        .find(|s| s.art == Art::VorMigration && s.fehler.is_none())
        .map(|s| Verweis {
            name: s.name,
            zeitpunkt: s.zeitpunkt,
        })
}

/* ---------- Prüfung nach den Migrationen ---------- */

/// Vergleicht Zeilen je Tabelle vor (`vorher`, Stand `von`) und nach den Migrationen (Stand `bis`).
/// Verlust = Tabelle fehlt oder hat weniger Zeilen, ohne dass eine `AUSNAHMEN`-Zeile das erlaubt.
pub fn verluste(
    vorher: &BTreeMap<String, i64>,
    nachher: &BTreeMap<String, i64>,
    von: i64,
    bis: i64,
) -> Vec<Verlust> {
    vorher
        .iter()
        .filter(|(t, _)| t.as_str() != "_sqlx_migrations")
        .filter_map(|(t, &n)| match nachher.get(t) {
            None if !ausnahme_gilt(von, bis, t, |a| a == AusnahmeArt::TabelleWeg) => {
                Some(Verlust {
                    tabelle: t.clone(),
                    vorher: n,
                    nachher: None,
                })
            }
            Some(&m) if m < n && !ausnahme_gilt(von, bis, t, |a| a == AusnahmeArt::ZeilenWeg) => {
                Some(Verlust {
                    tabelle: t.clone(),
                    vorher: n,
                    nachher: Some(m),
                })
            }
            _ => None,
        })
        .collect()
}

/// Vergleicht die Sicherung `kopie` mit der geöffneten Datenbank `c`. `None` = alles in Ordnung.
pub async fn nach_migration(
    kopie: &Path,
    c: &mut SqliteConnection,
    verweis: Option<Verweis>,
) -> Result<Option<Sperre>, String> {
    let mut k = sicherungen::lesend_oeffnen(kopie).await?;
    let vorher = async {
        Ok::<_, sqlx::Error>((tabellen_zeilen(&mut k).await?, schema_stand(&mut k).await?))
    }
    .await;
    let _ = k.close().await;
    let (vorher, von) = vorher.map_err(|e| format!("Sicherung lesen: {e}"))?;
    let lesefehler = |e: sqlx::Error| format!("Datenbank prüfen: {e}");
    let probleme = integritaet(c).await.map_err(lesefehler)?;
    let nachher = tabellen_zeilen(c).await.map_err(lesefehler)?;
    let bis = schema_stand(c).await.map_err(lesefehler)?;
    let weg = verluste(&vorher, &nachher, von, bis);
    if weg.is_empty() && probleme.is_empty() {
        return Ok(None);
    }
    let mut teile = Vec::new();
    if !weg.is_empty() {
        let liste: Vec<String> = weg
            .iter()
            .map(|v| match v.nachher {
                Some(m) => format!("{}: {} ⇒ {m}", v.tabelle, v.vorher),
                None => format!("{}: {} ⇒ Tabelle fehlt", v.tabelle, v.vorher),
            })
            .collect();
        teile.push(format!(
            "Nach dem Datenbank-Update fehlen Daten ({}).",
            liste.join(", ")
        ));
    }
    if !probleme.is_empty() {
        teile.push(format!(
            "Die Datenbank ist nach dem Update beschädigt ({}).",
            probleme
                .iter()
                .take(3)
                .cloned()
                .collect::<Vec<_>>()
                .join("; ")
        ));
    }
    teile.push(
        "Kladdy hat vor dem Update gesichert. Am sichersten: die Sicherung wiederherstellen und den Fehler melden. \
         „Trotzdem öffnen“ arbeitet mit dem jetzigen Stand weiter; gelöscht wird nichts."
            .to_string(),
    );
    Ok(Some(Sperre {
        art: SperrArt::Pruefung,
        text: teile.join(" "),
        sicherung: verweis,
        verluste: weg,
        integritaet: probleme,
    }))
}

/* ---------- Belegdateien und Logos ---------- */

/// Eine Datei, die fehlt oder nicht mehr zur Prüfsumme passt.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct DateiFund {
    /// `belege.id`, bei Logos 0
    pub id: i64,
    pub pfad: String,
    pub originalname: Option<String>,
}

/// Ergebnis von `belegdateien_pruefen` (nur gelesen, nichts geändert).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct DateiBericht {
    /// geprüfte Belegdateien (Zeilen in `belege`)
    pub belege: usize,
    /// geprüfte Logos (aktuelles Firmenlogo und die ausgestellter Belege)
    pub logos: usize,
    pub fehlend: Vec<DateiFund>,
    pub veraendert: Vec<DateiFund>,
}

/// Relativer Pfad ohne `..`, ohne Wurzel (Werte aus der Datenbank, nie fremde Dateien lesen).
fn sicherer_pfad(pfad: &str) -> bool {
    let p = Path::new(pfad);
    !pfad.is_empty() && p.components().all(|c| matches!(c, Component::Normal(_)))
}

/// Gibt es die Datei und hat sie die Prüfsumme `soll`? `Some(true)` = passt, `Some(false)` = verändert, `None` = fehlt.
fn datei_passt(pfad: &Path, soll: &str) -> Option<bool> {
    let f = File::open(pfad).ok()?;
    match crate::belege::sha256_lesen(f) {
        Ok((ist, _)) => Some(ist.eq_ignore_ascii_case(soll)),
        Err(_) => Some(false),
    }
}

/// Prüft alle Zeilen in `belege` gegen `ablage` und die Logos gegen `assets`. Liest nur.
pub async fn dateien_pruefen(
    c: &mut SqliteConnection,
    ablage: &Path,
    assets: &Path,
) -> Result<DateiBericht, String> {
    let belege: Vec<(i64, String, Option<String>, String)> =
        sqlx::query_as("SELECT id, pfad, originalname, sha256 FROM belege ORDER BY id")
            .fetch_all(&mut *c)
            .await
            .map_err(db_fehler)?;
    let mut logos: Vec<String> = sqlx::query_scalar(
        "SELECT DISTINCT json_extract(snapshot_json, '$.dokument.logo') FROM rechnungen
          WHERE json_valid(snapshot_json) AND json_type(snapshot_json, '$.dokument.logo') = 'text'",
    )
    .fetch_all(&mut *c)
    .await
    .map_err(db_fehler)?;
    let aktuell: Option<String> = sqlx::query_scalar(
        "SELECT json_extract(wert, '$') FROM einstellungen WHERE schluessel = 'firmenlogo' AND json_valid(wert)
            AND json_type(wert) = 'text'",
    )
    .fetch_optional(&mut *c)
    .await
    .map_err(db_fehler)?;
    logos.extend(aktuell);
    logos.retain(|l| !l.is_empty());
    logos.sort();
    logos.dedup();

    let ablage = ablage.to_path_buf();
    let assets = assets.to_path_buf();
    tauri::async_runtime::spawn_blocking(move || {
        let mut bericht = DateiBericht {
            belege: belege.len(),
            logos: logos.len(),
            ..DateiBericht::default()
        };
        for (id, pfad, originalname, sha) in belege {
            let fund = DateiFund {
                id,
                pfad: pfad.clone(),
                originalname,
            };
            match sicherer_pfad(&pfad).then(|| datei_passt(&ablage.join(&pfad), &sha)) {
                Some(Some(true)) => {}
                Some(Some(false)) => bericht.veraendert.push(fund),
                _ => bericht.fehlend.push(fund),
            }
        }
        for name in logos {
            let fund = DateiFund {
                id: 0,
                pfad: name.clone(),
                originalname: Some("Firmenlogo".into()),
            };
            match crate::firmenlogo::name_pruefen(&name) {
                Ok(sha) => match datei_passt(&assets.join(&name), sha) {
                    Some(true) => {}
                    Some(false) => bericht.veraendert.push(fund),
                    None => bericht.fehlend.push(fund),
                },
                Err(_) => bericht.fehlend.push(fund),
            }
        }
        bericht
    })
    .await
    .map_err(|e| format!("Dateien prüfen: {e}"))
}

/* ---------- Tauri-Commands ---------- */

fn app_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_config_dir()
        .map_err(|e| format!("App-Verzeichnis nicht gefunden: {e}"))
}

/// Ist gerade die echte Datei aktiv (nicht die Demo-Datei der Entwicklerversion)?
fn echte_datei() -> bool {
    datenbank::db_url() == url_zu(DB_DATEI)
}

/// Frontend (AppShell): Sperre beim Start (neuere Version, abgebrochene Migration, abweichende Prüfsumme).
#[tauri::command]
pub fn datenbank_sperre(sperre: tauri::State<'_, SperrStatus>) -> Option<Sperre> {
    if !echte_datei() {
        return None;
    }
    sperre.0.lock().ok().and_then(|s| s.clone())
}

/// Frontend (lib/db.ts), wenn `Database.load` scheitert: Sind danach noch Migrationen offen (oder ist die Datei
/// nicht nutzbar), wird gesperrt und die Sperre zurückgegeben; sonst `None` (ein neuer Versuch ist harmlos).
#[tauri::command]
pub async fn datenbank_ladefehler(
    app: tauri::AppHandle,
    sperre: tauri::State<'_, SperrStatus>,
    vor: tauri::State<'_, VorMigration>,
    fehler: String,
) -> Result<Option<Sperre>, String> {
    if !echte_datei() {
        return Ok(None);
    }
    let ordner = app_ordner(&app)?;
    let db = ordner.join(DB_DATEI);
    let Some(angewendet) = stand_lesen(&db).await? else {
        return Ok(None);
    };
    let stand = stand_bewerten(&angewendet, MIGRATIONEN);
    let kopie = vor.0.lock().ok().and_then(|k| k.clone());
    let verweis = letzte_vor_migration(&ordner.join(sicherungen::ORDNER), kopie.as_deref()).await;
    let neu = sperre_nach_ladefehler(&stand, &db, &fehler, verweis);
    if let Some(s) = &neu {
        eprintln!("Datenbank gesperrt: {}", s.text);
        if let Ok(mut g) = sperre.0.lock() {
            *g = Some(s.clone());
        }
    }
    Ok(neu)
}

/// Frontend (lib/db.ts) direkt nach `Database.load`: Hat dieser Start vor Migrationen gesichert, werden die Zeilen
/// jeder Tabelle mit der Sicherung verglichen und `integrity_check` geprüft. `None` = in Ordnung oder nichts migriert.
#[tauri::command]
pub async fn migration_pruefen(
    instanzen: tauri::State<'_, DbInstances>,
    vor: tauri::State<'_, VorMigration>,
) -> Result<Option<Sperre>, String> {
    let Some(kopie) = vor.0.lock().ok().and_then(|k| k.clone()) else {
        return Ok(None);
    };
    if !echte_datei() {
        return Ok(None);
    }
    let verweis = letzte_vor_migration(
        kopie.parent().and_then(Path::parent).unwrap_or(&kopie),
        Some(&kopie),
    )
    .await;
    let mut c = crate::buchungen::verbindung(&instanzen).await?;
    nach_migration(&kopie, &mut c, verweis).await
}

/// Einstellungen › Daten: Belegdateien und Logos prüfen (nur lesend).
#[tauri::command]
pub async fn belegdateien_pruefen(
    app: tauri::AppHandle,
    instanzen: tauri::State<'_, DbInstances>,
) -> Result<DateiBericht, String> {
    let ablage = crate::belege::ablage_ordner(&app)?;
    let assets = crate::firmenlogo::assets_ordner(&app)?;
    let mut c = crate::buchungen::verbindung(&instanzen).await?;
    dateien_pruefen(&mut c, &ablage, &assets).await
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::datenbank::testhilfe::{migrieren, testordner, verbinden};

    fn angewendet(versionen: &[i64]) -> Vec<Angewendet> {
        versionen
            .iter()
            .map(|&v| Angewendet {
                version: v,
                erfolgreich: true,
                pruefsumme: MIGRATIONEN
                    .iter()
                    .find(|m| m.version == v)
                    .map(|m| Sha384::digest(m.sql.as_bytes()).to_vec())
                    .unwrap_or_default(),
            })
            .collect()
    }

    #[test]
    fn stand_wird_bewertet() {
        let alle: Vec<i64> = MIGRATIONEN.iter().map(|m| m.version).collect();
        let letzte = *alle.last().unwrap();
        assert_eq!(
            stand_bewerten(&angewendet(&alle), MIGRATIONEN),
            Stand::Bereit { offen: vec![] }
        );
        assert_eq!(
            stand_bewerten(&angewendet(&[1, 2]), MIGRATIONEN),
            Stand::Bereit {
                offen: alle[2..].to_vec()
            }
        );
        // Downgrade: die Datei kennt eine Migration, die diese App nicht hat
        let mut neuer = angewendet(&alle);
        neuer.push(Angewendet {
            version: letzte + 1,
            erfolgreich: true,
            pruefsumme: vec![1, 2, 3],
        });
        assert_eq!(
            stand_bewerten(&neuer, MIGRATIONEN),
            Stand::Neuer {
                versionen: vec![letzte + 1]
            }
        );
        // abgebrochen (dirty)
        let mut dirty = angewendet(&[1, 2, 3]);
        dirty[2].erfolgreich = false;
        assert_eq!(
            stand_bewerten(&dirty, MIGRATIONEN),
            Stand::Abgebrochen { version: 3 }
        );
        // geänderte Datei
        let mut anders = angewendet(&[1, 2]);
        anders[1].pruefsumme = vec![0; 48];
        assert_eq!(
            stand_bewerten(&anders, MIGRATIONEN),
            Stand::Abweichend { version: 2 }
        );
    }

    #[test]
    fn sperrtexte() {
        let db = Path::new("/x/kladdy.db");
        let s = sperre_fuer(
            &Stand::Neuer {
                versionen: vec![99],
            },
            db,
            None,
        )
        .unwrap();
        assert_eq!(s.art, SperrArt::Neuer);
        assert!(s.text.starts_with(
            "Diese Daten stammen aus einer neueren Kladdy-Version – bitte die aktuelle Version installieren."
        ));
        assert!(s.text.contains("Stand 99"));
        let verweis = Verweis {
            name: "vor-migration/x.db".into(),
            zeitpunkt: "2026-11-30T10:00:00Z".into(),
        };
        let s = sperre_fuer(
            &Stand::Abgebrochen { version: 13 },
            db,
            Some(verweis.clone()),
        )
        .unwrap();
        assert_eq!(s.sicherung, Some(verweis.clone()));
        assert!(sperre_fuer(&Stand::Bereit { offen: vec![13] }, db, None).is_none());
        // Ladefehler: offene Migrationen ⇒ sperren, sonst nicht (ein neuer Versuch wäre harmlos)
        let s = sperre_nach_ladefehler(
            &Stand::Bereit { offen: vec![13] },
            db,
            "kaputt",
            Some(verweis.clone()),
        )
        .unwrap();
        assert_eq!(s.art, SperrArt::Fehlgeschlagen);
        assert!(s.text.contains("(kaputt)"));
        assert_eq!(s.sicherung, Some(verweis));
        assert!(sperre_nach_ladefehler(&Stand::Bereit { offen: vec![] }, db, "x", None).is_none());
    }

    #[test]
    fn verluste_mit_ausnahmen() {
        let m = |p: &[(&str, i64)]| {
            p.iter()
                .map(|(t, n)| (t.to_string(), *n))
                .collect::<BTreeMap<_, _>>()
        };
        let vorher = m(&[
            ("buchungen", 5),
            ("kunden", 2),
            ("planposten", 1),
            ("_sqlx_migrations", 10),
        ]);
        assert!(verluste(&vorher, &vorher, 10, 12).is_empty());
        let nachher = m(&[("buchungen", 4), ("kunden", 3), ("_sqlx_migrations", 12)]);
        assert_eq!(
            verluste(&vorher, &nachher, 10, 12),
            vec![
                Verlust {
                    tabelle: "buchungen".into(),
                    vorher: 5,
                    nachher: Some(4)
                },
                Verlust {
                    tabelle: "planposten".into(),
                    vorher: 1,
                    nachher: None
                },
            ]
        );
        // Ausnahmen gelten nur für Migrationen zwischen den beiden Ständen
        assert!(ausnahme_gilt(10, 12, "rechnungen", |a| matches!(
            a,
            AusnahmeArt::Werte(_)
        )));
        assert!(!ausnahme_gilt(11, 12, "rechnungen", |a| matches!(
            a,
            AusnahmeArt::Werte(_)
        )));
    }

    /// Kopie prüfen: echte Kopie passt, eine Kopie mit fehlender Zeile oder fremdem Inhalt nicht.
    #[test]
    fn kopie_wird_geprueft() {
        let ordner = testordner("kopie-pruefen");
        let db = ordner.join("kladdy.db");
        tauri::async_runtime::block_on(async {
            migrieren(&db, MIGRATIONEN.len()).await;
            let mut c = verbinden(&db).await;
            sqlx::query(
                "INSERT INTO kunden (nummer, name, erstellt_am) VALUES ('K-0001', 'Anna', 'x')",
            )
            .execute(&mut c)
            .await
            .unwrap();
            let quelle = tabellen_zeilen(&mut c).await.unwrap();
            let kopie = ordner.join("kopie.db");
            sqlx::query("VACUUM INTO ?")
                .bind(kopie.to_str().unwrap())
                .execute(&mut c)
                .await
                .unwrap();
            assert_eq!(kopie_pruefen(&kopie, &quelle).await, Ok(()));
            // eine Zeile mehr in der Quelle als in der Kopie ⇒ unvollständig
            let mut mehr = quelle.clone();
            *mehr.get_mut("kunden").unwrap() += 1;
            let fehler = kopie_pruefen(&kopie, &mehr).await.unwrap_err();
            assert!(fehler.contains("kunden: 2 ⇒ 1"), "{fehler}");
            // kaputte Datei
            let muell = ordner.join("muell.db");
            std::fs::write(&muell, vec![7u8; 8192]).unwrap();
            assert!(kopie_pruefen(&muell, &quelle).await.is_err());
            c.close().await.unwrap();
        });
        let _ = std::fs::remove_dir_all(&ordner);
    }

    /// Prüfung nach dem Update: gleiche Zeilen ⇒ in Ordnung; fehlt nachher etwas ⇒ Sperre mit Liste.
    #[test]
    fn pruefung_nach_migration() {
        let ordner = testordner("nach-migration");
        let db = ordner.join("kladdy.db");
        tauri::async_runtime::block_on(async {
            migrieren(&db, 11).await;
            let mut c = verbinden(&db).await;
            sqlx::query("INSERT INTO planposten (datum, text, betrag_cent) VALUES ('2026-12-01', 'Miete', -50000), ('2026-12-02', 'Strom', -9000)")
                .execute(&mut c)
                .await
                .unwrap();
            let kopie = ordner.join("vor.db");
            sqlx::query("VACUUM INTO ?")
                .bind(kopie.to_str().unwrap())
                .execute(&mut c)
                .await
                .unwrap();
            c.close().await.unwrap();
            migrieren(&db, MIGRATIONEN.len()).await;
            let mut c = verbinden(&db).await;
            assert_eq!(nach_migration(&kopie, &mut c, None).await, Ok(None));
            // eine Migration, die (fälschlich) Zeilen löscht
            sqlx::query("DELETE FROM planposten WHERE text = 'Strom'")
                .execute(&mut c)
                .await
                .unwrap();
            let s = nach_migration(&kopie, &mut c, None).await.unwrap().unwrap();
            assert_eq!(s.art, SperrArt::Pruefung);
            assert_eq!(
                s.verluste,
                vec![Verlust {
                    tabelle: "planposten".into(),
                    vorher: 2,
                    nachher: Some(1)
                }]
            );
            assert!(s.text.contains("planposten: 2 ⇒ 1"), "{}", s.text);
            c.close().await.unwrap();
        });
        let _ = std::fs::remove_dir_all(&ordner);
    }

    /// Stand aus der Datei lesen: frisch (ohne Datei) ⇒ None, sonst die Zeilen aus `_sqlx_migrations`.
    #[test]
    fn stand_aus_der_datei() {
        let ordner = testordner("stand-lesen");
        let db = ordner.join("kladdy.db");
        tauri::async_runtime::block_on(async {
            assert_eq!(stand_lesen(&db).await, Ok(None));
            migrieren(&db, 3).await;
            let a = stand_lesen(&db).await.unwrap().unwrap();
            assert_eq!(a, angewendet(&[1, 2, 3]));
            // nach einem Downgrade: eine fremde Migration in der Datei
            let mut c = verbinden(&db).await;
            sqlx::query("INSERT INTO _sqlx_migrations (version, description, success, checksum, execution_time) VALUES (99, 'zukunft', 1, x'00', 0)")
                .execute(&mut c)
                .await
                .unwrap();
            c.close().await.unwrap();
            let a = stand_lesen(&db).await.unwrap().unwrap();
            assert_eq!(
                stand_bewerten(&a, MIGRATIONEN),
                Stand::Neuer {
                    versionen: vec![99]
                }
            );
        });
        let _ = std::fs::remove_dir_all(&ordner);
    }

    /// Belegdateien prüfen: vorhandene passende, veränderte, fehlende und unsichere Pfade; Logos.
    #[test]
    fn belegdateien_werden_geprueft() {
        use sha2::Sha256;
        let ordner = testordner("dateien-pruefen");
        let ablage = ordner.join("belege");
        let assets = ordner.join("assets");
        std::fs::create_dir_all(ablage.join("2026")).unwrap();
        std::fs::create_dir_all(&assets).unwrap();
        let sha = |b: &[u8]| -> String {
            Sha256::digest(b)
                .iter()
                .map(|x| format!("{x:02x}"))
                .collect()
        };
        let gut = sha(b"gut");
        std::fs::write(ablage.join(format!("2026/{gut}.pdf")), b"gut").unwrap();
        let geaendert = sha(b"vorher");
        std::fs::write(ablage.join(format!("2026/{geaendert}.pdf")), b"nachher").unwrap();
        let logo = sha(b"logo");
        std::fs::write(assets.join(format!("logo-{logo}.png")), b"logo").unwrap();
        let altes_logo = sha(b"alt");
        tauri::async_runtime::block_on(async {
            let mut c = crate::datenbank::testhilfe::test_db().await;
            for (id, pfad, sha) in [
                (1, format!("2026/{gut}.pdf"), gut.clone()),
                (2, format!("2026/{geaendert}.pdf"), geaendert.clone()),
                (3, "2026/fehlt.pdf".to_string(), "00".to_string()),
                (4, "../../etc/passwd".to_string(), "00".to_string()),
            ] {
                sqlx::query("INSERT INTO belege (id, pfad, originalname, sha256, art, aufbewahren_bis, erstellt_am) VALUES (?, ?, 'x.pdf', ?, 'beleg', '2034-12-31', 'x')")
                    .bind(id)
                    .bind(pfad)
                    .bind(sha)
                    .execute(&mut c)
                    .await
                    .unwrap();
            }
            sqlx::query("INSERT INTO einstellungen (schluessel, wert) VALUES ('firmenlogo', ?)")
                .bind(format!("\"logo-{logo}.png\""))
                .execute(&mut c)
                .await
                .unwrap();
            sqlx::query("INSERT INTO rechnungen (art, status, snapshot_json, erstellt_am, geaendert_am) VALUES ('quittung', 'entwurf', ?, 'x', 'x')")
                .bind(format!("{{\"dokument\":{{\"logo\":\"logo-{altes_logo}.png\"}}}}"))
                .execute(&mut c)
                .await
                .unwrap();
            let b = dateien_pruefen(&mut c, &ablage, &assets).await.unwrap();
            assert_eq!(b.belege, 4);
            assert_eq!(b.logos, 2);
            assert_eq!(
                b.veraendert.iter().map(|f| f.id).collect::<Vec<_>>(),
                vec![2]
            );
            assert_eq!(
                b.fehlend.iter().map(|f| f.pfad.clone()).collect::<Vec<_>>(),
                vec![
                    "2026/fehlt.pdf".to_string(),
                    "../../etc/passwd".to_string(),
                    format!("logo-{altes_logo}.png")
                ]
            );
            // nur gelesen: nichts angelegt, nichts verändert
            assert_eq!(
                std::fs::read(ablage.join(format!("2026/{geaendert}.pdf"))).unwrap(),
                b"nachher"
            );
            assert!(!ablage.join("2026/fehlt.pdf").exists());
        });
        let _ = std::fs::remove_dir_all(&ordner);
    }
}

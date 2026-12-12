//! Sicherung in ein Ziel außerhalb des Macs (Issue #60, ANLEITUNG §5 „Sicherung ins Ziel“, §6.10 Datensicherung;
//! Entscheidung vom 12.12.2026). Das Ziel wählt der Nutzer (iCloud Drive, USB-Stick, externe Platte); gespeichert ist
//! es in `einstellungen['sicherungsziel']` als `{ "ordner": "…", "seit": "…" }` (schreibt das Frontend samt Protokoll).
//!
//! Aufbau im Ziel:
//! - `kladdy-sicherung.json`: Markerdatei mit App-Kennung und Format. Ohne sie (oder mit fremder Kennung) fasst Kladdy
//!   einen Ordner nicht an. Wer einen fremden Ordner wählt, bekommt darin einen eigenen Unterordner `Kladdy-Sicherung`.
//! - Release-Builds schreiben direkt in das Ziel, Debug-Builds (`npm run tauri dev`) nur in `entwicklung/` darunter (wie
//!   `belege-dev`), damit die Entwicklung nie die echte Sicherung berührt. Im Demo-Modus wird nicht ins Ziel gesichert.
//! - `datenbank/<art>/<stamm>-<art>-JJJJMMTT-hhmmss.db` (art: automatisch, manuell, vor-update): Kopien per
//!   `VACUUM INTO`, erst in eine Zwischendatei `.<name>.<pid>-<n>.kladdy-teil` im Ziel, dann geprüft wie die Sicherung vor
//!   Migrationen (nur lesend, `integrity_check`, Zeilen je Tabelle = Quelle) und umbenannt; nie überschrieben. Rotation
//!   wie lokal (`sicherungen::rotieren` für `automatisch/` samt Schutz `deutlich_weniger`, `vor_update_rotieren`),
//!   `manuell/` nie.
//! - `belege/<JJJJ>/<sha256>.<endung>`: derselbe relative Pfad wie `belege.pfad`, jede Datei genau einmal. Nur Fehlendes
//!   wird kopiert (Zwischendatei, SHA-256 der Quelle und der Kopie im Ziel prüfen, umbenennen); eine vorhandene Datei
//!   wird nie überschrieben. Liegt dort eine Datei mit anderer Größe (bzw. beim Prüfen und Wiederherstellen: anderer
//!   Prüfsumme), wird das gemeldet. In `belege/` und `logos/` wird nie etwas gelöscht.
//! - `logos/logo-<sha256>.png`: alle Logos der Logo-Ablage und die in der Kopie genannten (Schnappschüsse, Firmenlogo).
//!
//! Abbruch mittendrin: Es gibt nur Zwischendateien, die der nächste Lauf entfernt (älter als `ZWISCHEN_ALT`); fertige
//! Dateien entstehen nur per Umbenennen. Ein Lauf zur Zeit (`Sperre`). Gelöscht wird in diesem Modul nur über
//! `zwischen_entfernen` (nur Namen `.….kladdy-teil`); Datenbankkopien löscht allein die Rotation aus sicherungen.rs.
//! Die lokale Datenbank und die Ablagen werden nur gelesen (beim Wiederherstellen kommen fehlende Dateien dazu).
//!
//! iCloud-Dateien „nur in der Cloud“ (ausgelagert, `SF_DATALESS`): Normales Lesen lässt macOS sie laden; dann wird in
//! einem eigenen Thread gelesen und höchstens `FRIST_LADEN` gewartet, sonst klare Meldung. Kein `brctl`.
//!
//! Der Stand (letzter Erfolg, letzter Fehler) liegt in `<appDataDir>/sicherungsziel-status[-dev].json`, nicht in der
//! Datenbank: Die Zielsicherung schreibt nie in die Datenbank.

use std::collections::BTreeMap;
use std::fs::{self, File, OpenOptions};
use std::io::{self, ErrorKind, Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, mpsc};
use std::time::{Duration, SystemTime};

use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use sqlx::{Connection, SqliteConnection};
use tauri::Manager;
use tauri_plugin_sql::DbInstances;

use crate::belege::{self, Fehler, kopieren_und_verknuepfen, sha256_lesen};
use crate::datenbank::{self, DB_DATEI, db_fehler};
use crate::datenpruefung;
use crate::firmenlogo;
use crate::sicherungen::{self, Art, Sicherung};

/// Markerdatei im Ziel.
pub const MARKER: &str = "kladdy-sicherung.json";
/// Format des Aufbaus im Ziel. Neuere Formate liest diese Version nicht.
pub const FORMAT: u32 = 1;
/// App-Kennung im Marker (= `identifier` in tauri.conf.json).
pub const APP_KENNUNG: &str = "de.kladdy.desktop";
/// Unterordner, den Kladdy in einem fremden oder leeren Ordner anlegt (und der Vorschlag in iCloud Drive).
pub const ORDNER_NAME: &str = "Kladdy-Sicherung";
/// Unterordner der Entwicklerversion im Ziel.
pub const ENTWICKLUNG: &str = "entwicklung";
pub const DATENBANK: &str = "datenbank";
pub const BELEGE: &str = "belege";
pub const LOGOS: &str = "logos";
/// Endung aller Zwischendateien (Name `.<ziel>.<pid>-<n>.kladdy-teil`).
const TEIL: &str = ".kladdy-teil";
/// Schlüssel in `einstellungen`.
pub const EINSTELLUNG: &str = "sicherungsziel";
/// Zwischendateien, die älter sind, gelten als Rest eines abgebrochenen Laufs.
const ZWISCHEN_ALT: Duration = Duration::from_secs(3600);
/// So lange wird höchstens gewartet, bis macOS eine ausgelagerte iCloud-Datei geladen hat.
const FRIST_LADEN: Duration = Duration::from_secs(180);
/// Stand der Zielsicherung im App-Verzeichnis (Debug-Builds getrennt, wie `DB_DATEI`).
pub const STATUS_DATEI: &str = if cfg!(debug_assertions) {
    "sicherungsziel-status-dev.json"
} else {
    "sicherungsziel-status.json"
};
/// iCloud Drive relativ zum Benutzerordner.
pub const ICLOUD: &str = "Library/Mobile Documents/com~apple~CloudDocs";
/// Arten der Datenbankkopien im Ziel.
const ZIEL_ARTEN: [Art; 3] = [Art::Automatisch, Art::Manuell, Art::VorUpdate];
/// `st_flags`: Datei liegt nur in der Cloud (macOS `SF_DATALESS`).
#[cfg(target_os = "macos")]
const SF_DATALESS: u32 = 0x4000_0000;

/* ---------- Marker ---------- */

#[derive(Debug, Serialize, Deserialize)]
struct Marker {
    app: String,
    format: u32,
    #[serde(default)]
    hinweis: String,
}

fn marker_neu() -> Marker {
    Marker {
        app: APP_KENNUNG.into(),
        format: FORMAT,
        hinweis:
            "Sicherung von Kladdy. Bitte nichts darin ändern oder löschen; wiederherstellen über \
                  Kladdy › Einstellungen › Datensicherung."
                .into(),
    }
}

/// Liest und prüft die Markerdatei in `ordner`. `Ok(false)` = keine da; fremde oder neuere ⇒ Fehler.
fn marker_lesen(ordner: &Path) -> Result<bool, String> {
    let pfad = ordner.join(MARKER);
    match fs::symlink_metadata(&pfad) {
        Ok(m) if m.is_file() => {}
        Ok(_) => return Err(format!("{} ist keine gewöhnliche Datei.", pfad.display())),
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(false),
        Err(e) => return Err(format!("{} nicht lesbar: {e}", pfad.display())),
    }
    let daten = lesen_mit_frist(&pfad, FRIST_LADEN, |f| {
        let mut v = Vec::new();
        f.take(64 * 1024).read_to_end(&mut v)?;
        Ok(v)
    })?;
    let fremd = || {
        format!(
            "{} gehört nicht zu Kladdy. Kladdy verändert dort nichts.",
            ordner.display()
        )
    };
    let marker: Marker = serde_json::from_slice(&daten).map_err(|_| fremd())?;
    if marker.app != APP_KENNUNG {
        return Err(fremd());
    }
    if marker.format > FORMAT {
        return Err(
            "Diese Sicherung stammt aus einer neueren Kladdy-Version. Bitte erst Kladdy aktualisieren."
                .into(),
        );
    }
    Ok(true)
}

/// Ist `ziel` ein Sicherungsziel von Kladdy (Markerdatei da und passend)?
pub fn marker_pruefen(ziel: &Path) -> Result<(), String> {
    if !ziel.is_dir() {
        return Err(nicht_erreichbar(ziel));
    }
    if marker_lesen(ziel)? {
        Ok(())
    } else {
        Err(format!(
            "{} ist kein Sicherungsziel von Kladdy (die Datei {MARKER} fehlt). Kladdy verändert dort nichts.",
            ziel.display()
        ))
    }
}

fn nicht_erreichbar(ziel: &Path) -> String {
    format!(
        "Das Sicherungsziel {} ist gerade nicht erreichbar (USB-Stick nicht eingesteckt, iCloud Drive aus?). \
         Deine Daten auf diesem Mac sind unverändert.",
        ziel.display()
    )
}

/// Nur `.DS_Store` und `.localized` (legt der Finder an) – sonst nichts.
fn leer(ordner: &Path) -> Result<bool, String> {
    let eintraege =
        fs::read_dir(ordner).map_err(|e| format!("{} nicht lesbar: {e}", ordner.display()))?;
    Ok(eintraege
        .flatten()
        .all(|e| matches!(e.file_name().to_str(), Some(".DS_Store" | ".localized"))))
}

/// Richtet das gewählte Ziel ein und gibt den Ordner zurück, in dem gesichert wird:
/// - hat `gewaehlt` schon einen passenden Marker, dieser Ordner;
/// - heißt er `Kladdy-Sicherung` und ist leer oder fehlt (Vorschlag iCloud Drive), dieser Ordner;
/// - sonst `gewaehlt/Kladdy-Sicherung` (angelegt, wenn nötig; ein fremder, nicht leerer wird abgelehnt).
///
/// Das Ziel darf nicht im App-Verzeichnis liegen (und umgekehrt). Der Marker wird angelegt, wenn er fehlt.
pub fn ziel_einrichten(gewaehlt: &Path, app_ordner: &Path) -> Result<PathBuf, String> {
    let heisst_kladdy = gewaehlt.file_name().and_then(|n| n.to_str()) == Some(ORDNER_NAME);
    let ziel = match fs::metadata(gewaehlt) {
        Err(e) if e.kind() == ErrorKind::NotFound => {
            if !(heisst_kladdy && gewaehlt.parent().is_some_and(Path::is_dir)) {
                return Err(nicht_erreichbar(gewaehlt));
            }
            fs::create_dir(gewaehlt).map_err(|e| schreibfehler(gewaehlt, &e))?;
            gewaehlt.to_path_buf()
        }
        Err(e) => return Err(format!("{} nicht lesbar: {e}", gewaehlt.display())),
        Ok(m) if !m.is_dir() => return Err(format!("{} ist kein Ordner.", gewaehlt.display())),
        Ok(_) => {
            if marker_lesen(gewaehlt)? || (heisst_kladdy && leer(gewaehlt)?) {
                gewaehlt.to_path_buf()
            } else {
                let unter = gewaehlt.join(ORDNER_NAME);
                match fs::symlink_metadata(&unter) {
                    Err(e) if e.kind() == ErrorKind::NotFound => {
                        fs::create_dir(&unter).map_err(|e| schreibfehler(&unter, &e))?;
                    }
                    Ok(m) if m.is_dir() => {
                        if !marker_lesen(&unter)? && !leer(&unter)? {
                            return Err(format!(
                                "{} enthält schon Dateien, die nicht von Kladdy sind. Bitte einen anderen Ordner wählen.",
                                unter.display()
                            ));
                        }
                    }
                    Ok(_) => {
                        return Err(format!("{} ist kein gewöhnlicher Ordner.", unter.display()));
                    }
                    Err(e) => return Err(format!("{} nicht lesbar: {e}", unter.display())),
                }
                unter
            }
        }
    };
    let ziel = fs::canonicalize(&ziel).map_err(|e| format!("{}: {e}", ziel.display()))?;
    if let Ok(app) = fs::canonicalize(app_ordner)
        && (ziel.starts_with(&app) || app.starts_with(&ziel))
    {
        return Err(
            "Das Sicherungsziel darf nicht im Datenordner von Kladdy liegen. Bitte iCloud Drive, einen USB-Stick \
             oder eine externe Platte wählen."
                .into(),
        );
    }
    if !marker_lesen(&ziel)? {
        let inhalt = serde_json::to_vec_pretty(&marker_neu()).map_err(|e| e.to_string())?;
        crate::atomar::schreiben(&ziel.join(MARKER), &inhalt)
            .map_err(|e| schreibfehler(&ziel.join(MARKER), &e))?;
    }
    Ok(ziel)
}

/// Fürs Wiederherstellen: der gewählte Ordner oder sein Unterordner `Kladdy-Sicherung`, je nachdem, wo der Marker liegt.
pub fn ziel_finden(gewaehlt: &Path) -> Result<PathBuf, String> {
    if !gewaehlt.is_dir() {
        return Err(nicht_erreichbar(gewaehlt));
    }
    if marker_lesen(gewaehlt)? {
        return Ok(gewaehlt.to_path_buf());
    }
    let unter = gewaehlt.join(ORDNER_NAME);
    if fs::symlink_metadata(&unter).is_ok_and(|m| m.is_dir()) && marker_lesen(&unter)? {
        return Ok(unter);
    }
    marker_pruefen(gewaehlt).map(|_| gewaehlt.to_path_buf())
}

/// Ordner im Ziel, in dem diese Version arbeitet: Release direkt im Ziel, Debug in `entwicklung/`.
pub fn datenwurzel(ziel: &Path) -> PathBuf {
    if cfg!(debug_assertions) {
        ziel.join(ENTWICKLUNG)
    } else {
        ziel.to_path_buf()
    }
}

/* ---------- Hinweise zum Ziel ---------- */

/// Was die Einstellungen über ein Ziel zeigen.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ZielInfo {
    pub ordner: String,
    /// liegt in iCloud Drive (gilt als außerhalb des Macs)
    pub icloud: bool,
    /// gleicher Datenträger wie die Daten und kein iCloud-Ordner ⇒ Warnung
    pub gleicher_datentraeger: bool,
    /// Ordner gerade da (USB-Stick eingesteckt)
    pub erreichbar: bool,
}

#[cfg(unix)]
fn gleicher_datentraeger(a: &Path, b: &Path) -> bool {
    use std::os::unix::fs::MetadataExt;
    match (fs::metadata(a), fs::metadata(b)) {
        (Ok(x), Ok(y)) => x.dev() == y.dev(),
        _ => false,
    }
}

#[cfg(not(unix))]
fn gleicher_datentraeger(_: &Path, _: &Path) -> bool {
    false
}

/// Liegt `ordner` in iCloud Drive (`~/Library/Mobile Documents/com~apple~CloudDocs/…`)?
pub fn in_icloud(ordner: &Path, home: Option<&Path>) -> bool {
    home.is_some_and(|h| {
        let wurzel = h.join(ICLOUD);
        let echt = fs::canonicalize(&wurzel).unwrap_or(wurzel.clone());
        ordner.starts_with(&wurzel) || ordner.starts_with(&echt)
    })
}

pub fn ziel_info(ziel: &Path, app_ordner: &Path, home: Option<&Path>) -> ZielInfo {
    let icloud = in_icloud(ziel, home);
    let erreichbar = ziel.is_dir();
    ZielInfo {
        ordner: ziel.display().to_string(),
        icloud,
        gleicher_datentraeger: !icloud && erreichbar && gleicher_datentraeger(ziel, app_ordner),
        erreichbar,
    }
}

/* ---------- Lesen (auch ausgelagerte iCloud-Dateien) ---------- */

#[cfg(target_os = "macos")]
fn ausgelagert(m: &fs::Metadata) -> bool {
    use std::os::macos::fs::MetadataExt;
    m.st_flags() & SF_DATALESS != 0
}

#[cfg(not(target_os = "macos"))]
fn ausgelagert(_: &fs::Metadata) -> bool {
    false
}

/// Liest `pfad` mit `lesen`. Liegt die Datei nur in iCloud, lädt macOS sie beim Lesen; dann wird in einem eigenen
/// Thread gelesen und höchstens `frist` gewartet (der Thread läuft danach allein zu Ende).
fn lesen_mit_frist<T: Send + 'static>(
    pfad: &Path,
    frist: Duration,
    lesen: impl FnOnce(File) -> io::Result<T> + Send + 'static,
) -> Result<T, String> {
    let fehler = |e: io::Error| format!("{} nicht lesbar: {e}", pfad.display());
    let m = fs::metadata(pfad).map_err(fehler)?;
    if !ausgelagert(&m) {
        return File::open(pfad).and_then(lesen).map_err(fehler);
    }
    let (tx, rx) = mpsc::channel();
    let p = pfad.to_path_buf();
    std::thread::spawn(move || {
        let _ = tx.send(File::open(&p).and_then(lesen));
    });
    match rx.recv_timeout(frist) {
        Ok(r) => r.map_err(fehler),
        Err(_) => Err(format!(
            "{} liegt nur in iCloud und wurde nicht rechtzeitig geladen. Bitte die Internetverbindung prüfen \
             und es noch einmal versuchen.",
            pfad.display()
        )),
    }
}

/// SHA-256 und Länge einer Datei im Ziel (lädt ausgelagerte iCloud-Dateien).
fn ziel_pruefsumme(pfad: &Path) -> Result<(String, u64), String> {
    lesen_mit_frist(pfad, FRIST_LADEN, sha256_lesen)
}

/// Rechnet beim Lesen die Prüfsumme mit (Quelle beim Kopieren ins Ziel).
struct MitPruefsumme<R> {
    innen: R,
    hasher: Sha256,
}

impl<R: Read> Read for MitPruefsumme<R> {
    fn read(&mut self, puffer: &mut [u8]) -> io::Result<usize> {
        let n = self.innen.read(puffer)?;
        self.hasher.update(&puffer[..n]);
        Ok(n)
    }
}

fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|b| format!("{b:02x}")).collect()
}

/* ---------- Zwischendateien ---------- */

static ZAEHLER: AtomicU64 = AtomicU64::new(0);

/// Eindeutige Zwischendatei neben `ziel`: `.<name>.<pid>-<n>.kladdy-teil`.
fn zwischen_pfad(ziel: &Path) -> PathBuf {
    let name = ziel
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    ziel.with_file_name(format!(
        ".{name}.{}-{}{TEIL}",
        std::process::id(),
        ZAEHLER.fetch_add(1, Ordering::Relaxed)
    ))
}

fn ist_zwischen(name: &str) -> bool {
    name.starts_with('.') && name.ends_with(TEIL)
}

/// Die einzige Stelle in diesem Modul, die etwas löscht: nur Zwischendateien (Name `.….kladdy-teil`).
fn zwischen_entfernen(pfad: &Path) {
    if pfad
        .file_name()
        .and_then(|n| n.to_str())
        .is_some_and(ist_zwischen)
    {
        let _ = fs::remove_file(pfad);
    }
}

/// Entfernt Zwischendateien abgebrochener Läufe (älter als `ZWISCHEN_ALT`) in `datenbank/<art>/`, `belege/<JJJJ>/`
/// und `logos/`. Gibt die Anzahl zurück.
fn zwischen_aufraeumen(wurzel: &Path, jetzt: SystemTime) -> u64 {
    let mut ordner = vec![wurzel.join(LOGOS)];
    for art in ZIEL_ARTEN {
        ordner.push(wurzel.join(DATENBANK).join(art.ordner()));
    }
    if let Ok(jahre) = fs::read_dir(wurzel.join(BELEGE)) {
        for j in jahre.flatten() {
            if j.file_type().is_ok_and(|t| t.is_dir()) {
                ordner.push(j.path());
            }
        }
    }
    let mut n = 0;
    for o in ordner {
        let Ok(eintraege) = fs::read_dir(&o) else {
            continue;
        };
        for e in eintraege.flatten() {
            let name = e.file_name();
            if !name.to_str().is_some_and(ist_zwischen) {
                continue;
            }
            let alt = e
                .metadata()
                .ok()
                .filter(fs::Metadata::is_file)
                .and_then(|m| m.modified().ok())
                .and_then(|t| jetzt.duration_since(t).ok())
                .is_some_and(|d| d >= ZWISCHEN_ALT);
            if alt {
                zwischen_entfernen(&e.path());
                n += 1;
            }
        }
    }
    n
}

/* ---------- Fehler, Ordner, Pfade ---------- */

/// Meldung zu einem Schreibfehler im Ziel; „voll“ wird eigens genannt.
fn schreibfehler(p: &Path, e: &io::Error) -> String {
    if matches!(e.kind(), ErrorKind::StorageFull | ErrorKind::QuotaExceeded)
        || matches!(e.raw_os_error(), Some(28 | 69))
    {
        format!(
            "Im Sicherungsziel ist kein Platz mehr frei ({}). Bitte Platz schaffen oder ein anderes Ziel wählen.",
            p.display()
        )
    } else {
        format!(
            "Ins Sicherungsziel schreiben ging nicht ({}): {e}",
            p.display()
        )
    }
}

/// Fehler beim Anlegen oder Prüfen eines Ordners im Ziel.
enum OrdnerFehler {
    /// kein gewöhnlicher Ordner (z. B. symbolischer Link): betroffene Dateien melden, nichts schreiben
    Ungueltig,
    /// Schreiben oder Lesen ging nicht: Lauf abbrechen
    Io(String),
}

/// Legt `basis/teile…` an bzw. prüft ihn: jeder Teil ein echter Ordner, kein symbolischer Link.
fn ordner_sicher(basis: &Path, teile: &[&str]) -> Result<PathBuf, OrdnerFehler> {
    let mut p = basis.to_path_buf();
    for teil in teile {
        p.push(teil);
        match fs::symlink_metadata(&p) {
            Ok(m) if m.is_dir() => {}
            Ok(_) => return Err(OrdnerFehler::Ungueltig),
            Err(e) if e.kind() == ErrorKind::NotFound => match fs::create_dir(&p) {
                Ok(()) => {}
                Err(e) if e.kind() == ErrorKind::AlreadyExists => {}
                Err(e) => return Err(OrdnerFehler::Io(schreibfehler(&p, &e))),
            },
            Err(e) => {
                return Err(OrdnerFehler::Io(format!(
                    "{} nicht lesbar: {e}",
                    p.display()
                )));
            }
        }
    }
    Ok(p)
}

/// Wie `ordner_sicher`, ein ungültiger Ordner ist hier aber ein Fehler (Wurzel, `datenbank/`, `belege/`, `logos/`).
fn ordner_noetig(basis: &Path, teile: &[&str]) -> Result<PathBuf, String> {
    ordner_sicher(basis, teile).map_err(|e| match e {
        OrdnerFehler::Io(t) => t,
        OrdnerFehler::Ungueltig => format!(
            "{} ist im Sicherungsziel kein gewöhnlicher Ordner (Verknüpfung?). Kladdy schreibt dort nicht.",
            basis.join(teile.join("/")).display()
        ),
    })
}

fn ist_hex64(s: &str) -> bool {
    s.len() == 64 && s.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Relativer Pfad einer Belegdatei, wie belege.rs ihn anlegt: `<JJJJ>/<sha256>.<endung>` mit der Prüfsumme der
/// Zeile. Ergebnis (Jahr, Dateiname); alles andere (`..`, absolute Pfade, fremde Namen) ⇒ `None`.
fn beleg_pfad_teile<'a>(pfad: &'a str, sha: &str) -> Option<(&'a str, &'a str)> {
    let (jahr, datei) = pfad.split_once('/')?;
    let (name, endung) = datei.split_once('.')?;
    let passt = jahr.len() == 4
        && jahr.bytes().all(|b| b.is_ascii_digit())
        && ist_hex64(name)
        && name == sha
        && !endung.is_empty()
        && endung.len() <= 10
        && endung.bytes().all(|b| b.is_ascii_alphanumeric());
    passt.then_some((jahr, datei))
}

/* ---------- Fortschritt und Sperre ---------- */

/// Was gerade läuft (für die Anzeige in Einstellungen › Datensicherung).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Fortschritt {
    /// 'datenbank' | 'belege' | 'logos'
    pub schritt: String,
    pub erledigt: u64,
    pub gesamt: u64,
}

static FORTSCHRITT: Mutex<Option<Fortschritt>> = Mutex::new(None);
static LAEUFT: AtomicBool = AtomicBool::new(false);

fn melden(schritt: &str, erledigt: u64, gesamt: u64) {
    if let Ok(mut f) = FORTSCHRITT.lock() {
        *f = Some(Fortschritt {
            schritt: schritt.into(),
            erledigt,
            gesamt,
        });
    }
}

fn fortschritt() -> Option<Fortschritt> {
    if !LAEUFT.load(Ordering::SeqCst) {
        return None;
    }
    FORTSCHRITT.lock().ok().and_then(|f| f.clone())
}

/// Ein Lauf zur Zeit (je Prozess). Gibt beim Fallenlassen frei.
struct Sperre;

impl Sperre {
    fn nehmen() -> Option<Sperre> {
        LAEUFT
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .ok()
            .map(|_| Sperre)
    }
}

impl Drop for Sperre {
    fn drop(&mut self) {
        if let Ok(mut f) = FORTSCHRITT.lock() {
            *f = None;
        }
        LAEUFT.store(false, Ordering::SeqCst);
    }
}

/* ---------- Ergebnis ---------- */

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ProblemArt {
    /// im Ziel liegt unter diesem Namen eine andere Datei (Größe/Prüfsumme) – nicht überschrieben
    ZielAbweichend,
    /// im Ziel ist das kein gewöhnlicher Eintrag (z. B. symbolischer Link) – nicht angefasst
    ZielUngueltig,
    /// fehlt im Ziel (beim Wiederherstellen)
    ZielFehlt,
    /// ausgelagerte iCloud-Datei nicht rechtzeitig geladen
    NichtGeladen,
    /// fehlt auf diesem Mac
    LokalFehlt,
    /// auf diesem Mac verändert (Prüfsumme passt nicht) – nicht gesichert bzw. nicht überschrieben
    LokalVeraendert,
    /// Pfad aus der Datenbank passt nicht zum Schema (z. B. `..`) – übergangen
    PfadUngueltig,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Problem {
    pub art: ProblemArt,
    pub pfad: String,
}

/// Ergebnis eines Laufs (auch im Status gemerkt).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Lauf {
    /// UTC, `JJJJ-MM-TTThh:mm:ssZ`
    pub zeitpunkt: String,
    pub anlass: String,
    /// Name der neuen Datenbankkopie (`<art>/<datei>`)
    pub datenbank: String,
    /// Belegdateien, die jetzt im Ziel liegen (je Datei einmal)
    pub belegdateien: u64,
    pub logos: u64,
    /// in diesem Lauf neu kopiert (Belegdateien und Logos)
    pub neu: u64,
    /// Größe von Belegdateien, Logos und Datenbankkopien im Ziel
    pub bytes: u64,
    /// entfernte Zwischendateien abgebrochener Läufe
    pub aufgeraeumt: u64,
    pub probleme: Vec<Problem>,
}

#[derive(Debug, Default)]
struct Spiegelung {
    dateien: u64,
    logos: u64,
    neu: u64,
    bytes: u64,
    probleme: Vec<Problem>,
}

/* ---------- Sichern ---------- */

/// Lokale Quellen (Belegablage, Logo-Ablage) und Stamm der Datenbank (`kladdy` bzw. `kladdy-dev`).
#[derive(Debug, Clone)]
pub struct Quellen {
    pub ablage: PathBuf,
    pub assets: PathBuf,
    pub stamm: String,
}

/// Kopie per `VACUUM INTO` in eine Zwischendatei, geprüft, dann umbenannt. Ändert sich die Datenbank während des
/// Kopierens (andere Zeilenzahlen davor und danach), wird verworfen und neu kopiert (höchstens dreimal).
async fn datenbank_kopieren(
    c: &mut SqliteConnection,
    wurzel: &Path,
    stamm: &str,
    art: Art,
    jetzt: u64,
) -> Result<PathBuf, String> {
    let ordner = ordner_noetig(wurzel, &[DATENBANK, art.ordner()])?;
    let zaehlen = |e: sqlx::Error| format!("Datenbank zählen: {e}");
    for _ in 0..3 {
        let vorher = datenpruefung::tabellen_zeilen(c).await.map_err(zaehlen)?;
        let ziel = sicherungen::freier_name_zu(&ordner, stamm, art, &datenbank::utc_stempel(jetzt));
        let teil = zwischen_pfad(&ziel);
        if let Err(e) = sicherungen::vacuum_into(&mut *c, &teil).await {
            zwischen_entfernen(&teil);
            return Err(if e.contains("full") {
                schreibfehler(&teil, &io::Error::from(ErrorKind::StorageFull))
            } else {
                e
            });
        }
        let nachher = datenpruefung::tabellen_zeilen(c).await.map_err(zaehlen)?;
        if vorher != nachher {
            zwischen_entfernen(&teil);
            continue;
        }
        if let Err(e) = datenpruefung::kopie_pruefen(&teil, &vorher).await {
            zwischen_entfernen(&teil);
            return Err(format!("Kopie im Sicherungsziel prüfen: {e}"));
        }
        if let Err(e) = File::open(&teil).and_then(|f| f.sync_all()) {
            zwischen_entfernen(&teil);
            return Err(schreibfehler(&teil, &e));
        }
        if fs::symlink_metadata(&ziel).is_ok() {
            zwischen_entfernen(&teil);
            continue;
        }
        if let Err(e) = fs::rename(&teil, &ziel) {
            zwischen_entfernen(&teil);
            return Err(schreibfehler(&ziel, &e));
        }
        return Ok(ziel);
    }
    Err("Die Datenbank hat sich während der Sicherung mehrmals geändert. Bitte gleich noch einmal versuchen.".into())
}

/// Belegdateien (Pfad ⇒ Prüfsumme, je Datei einmal) und Logos, auf die eine Datenbankkopie verweist. Nur lesend.
async fn verweise_lesen(kopie: &Path) -> Result<(BTreeMap<String, String>, Vec<String>), String> {
    let mut c = sicherungen::lesend_oeffnen(kopie).await?;
    let ergebnis = async {
        let mut belege = BTreeMap::new();
        if sicherungen::tabelle_da(&mut c, "belege")
            .await
            .map_err(db_fehler)?
        {
            let zeilen: Vec<(String, String)> =
                sqlx::query_as("SELECT pfad, sha256 FROM belege ORDER BY id")
                    .fetch_all(&mut c)
                    .await
                    .map_err(db_fehler)?;
            for (pfad, sha) in zeilen {
                belege.entry(pfad).or_insert_with(|| sha.to_ascii_lowercase());
            }
        }
        let mut logos: Vec<String> = Vec::new();
        if sicherungen::tabelle_da(&mut c, "rechnungen")
            .await
            .map_err(db_fehler)?
        {
            logos = sqlx::query_scalar(
                "SELECT DISTINCT json_extract(snapshot_json, '$.dokument.logo') FROM rechnungen
                  WHERE json_valid(snapshot_json) AND json_type(snapshot_json, '$.dokument.logo') = 'text'",
            )
            .fetch_all(&mut c)
            .await
            .map_err(db_fehler)?;
        }
        if sicherungen::tabelle_da(&mut c, "einstellungen")
            .await
            .map_err(db_fehler)?
        {
            let aktuell: Option<String> = sqlx::query_scalar(
                "SELECT json_extract(wert, '$') FROM einstellungen WHERE schluessel = 'firmenlogo'
                    AND json_valid(wert) AND json_type(wert) = 'text'",
            )
            .fetch_optional(&mut c)
            .await
            .map_err(db_fehler)?;
            logos.extend(aktuell);
        }
        logos.retain(|l| !l.is_empty());
        logos.sort();
        logos.dedup();
        Ok((belege, logos))
    }
    .await;
    let _ = c.close().await;
    ergebnis
}

/// Alle Logos der Logo-Ablage (nur Namen wie `logo-<sha256>.png`).
fn logos_der_ablage(assets: &Path) -> Vec<String> {
    let Ok(eintraege) = fs::read_dir(assets) else {
        return Vec::new();
    };
    eintraege
        .flatten()
        .filter(|e| e.file_type().is_ok_and(|t| t.is_file()))
        .filter_map(|e| e.file_name().to_str().map(str::to_string))
        .filter(|n| firmenlogo::name_pruefen(n).is_ok())
        .collect()
}

/// Ergebnis für eine Datei, die ins Ziel gespiegelt wird.
enum Gespiegelt {
    Neu(u64),
    Vorhanden(u64),
}

/// Spiegelt die lokale Datei `quelle` (Prüfsumme `sha`) nach `ordner/datei` im Ziel. Äußeres `Err` = Lauf abbrechen
/// (Schreibfehler, Ziel voll), inneres = diese Datei melden.
fn datei_spiegeln(
    quelle: &Path,
    ordner: &Path,
    datei: &str,
    sha: &str,
) -> Result<Result<Gespiegelt, ProblemArt>, String> {
    let laenge = match fs::metadata(quelle) {
        Ok(m) if m.is_file() => m.len(),
        _ => return Ok(Err(ProblemArt::LokalFehlt)),
    };
    let ziel = ordner.join(datei);
    match fs::symlink_metadata(&ziel) {
        Ok(m) if m.is_file() && m.len() == laenge => return Ok(Ok(Gespiegelt::Vorhanden(laenge))),
        Ok(m) if m.is_file() => return Ok(Err(ProblemArt::ZielAbweichend)),
        Ok(_) => return Ok(Err(ProblemArt::ZielUngueltig)),
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(format!("{} nicht lesbar: {e}", ziel.display())),
    }
    let Ok(lokal) = File::open(quelle) else {
        return Ok(Err(ProblemArt::LokalFehlt));
    };
    let teil = zwischen_pfad(&ziel);
    let ergebnis = (|| {
        let mut aus = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&teil)
            .map_err(|e| schreibfehler(&teil, &e))?;
        let mut ein = MitPruefsumme {
            innen: lokal,
            hasher: Sha256::new(),
        };
        // Lesefehler der Quelle sind ein Problem dieser Datei, Schreibfehler brechen ab
        let mut puffer = vec![0u8; 64 * 1024];
        loop {
            let n = match ein.read(&mut puffer) {
                Ok(0) => break,
                Ok(n) => n,
                Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                Err(_) => return Ok(Err(ProblemArt::LokalFehlt)),
            };
            aus.write_all(&puffer[..n])
                .map_err(|e| schreibfehler(&teil, &e))?;
        }
        aus.flush().map_err(|e| schreibfehler(&teil, &e))?;
        aus.sync_all().map_err(|e| schreibfehler(&teil, &e))?;
        drop(aus);
        if hex(&ein.hasher.finalize()) != sha {
            return Ok(Err(ProblemArt::LokalVeraendert));
        }
        let (kopie, _) = File::open(&teil)
            .and_then(sha256_lesen)
            .map_err(|e| format!("{} nicht lesbar: {e}", teil.display()))?;
        if kopie != sha {
            return Err(format!(
                "Die Kopie im Sicherungsziel weicht ab ({}). Ist der Datenträger in Ordnung?",
                ziel.display()
            ));
        }
        if fs::symlink_metadata(&ziel).is_ok() {
            // in der Zwischenzeit angelegt (gleicher Name = gleicher Inhalt): nicht überschreiben
            return Ok(Ok(Gespiegelt::Vorhanden(laenge)));
        }
        fs::rename(&teil, &ziel).map_err(|e| schreibfehler(&ziel, &e))?;
        Ok(Ok(Gespiegelt::Neu(laenge)))
    })();
    zwischen_entfernen(&teil);
    ergebnis
}

/// Spiegelt alle Belegdateien und Logos (blockierend, läuft in `spawn_blocking`).
fn dateien_spiegeln(
    wurzel: &Path,
    q: &Quellen,
    belege: &BTreeMap<String, String>,
    logos: &[String],
) -> Result<Spiegelung, String> {
    let gesamt = (belege.len() + logos.len()) as u64;
    let belege_ziel = ordner_noetig(wurzel, &[BELEGE])?;
    let logos_ziel = ordner_noetig(wurzel, &[LOGOS])?;
    let mut s = Spiegelung::default();
    let problem = |s: &mut Spiegelung, art, pfad: &str| {
        s.probleme.push(Problem {
            art,
            pfad: pfad.to_string(),
        })
    };
    let mut erledigt = 0;
    for (pfad, sha) in belege {
        melden("belege", erledigt, gesamt);
        erledigt += 1;
        let Some((jahr, datei)) = beleg_pfad_teile(pfad, sha) else {
            problem(&mut s, ProblemArt::PfadUngueltig, pfad);
            continue;
        };
        let Ok(quelle) = belege::sicherer_pfad(&q.ablage, pfad, pfad) else {
            problem(&mut s, ProblemArt::LokalFehlt, pfad);
            continue;
        };
        let ordner = match ordner_sicher(&belege_ziel, &[jahr]) {
            Ok(o) => o,
            Err(OrdnerFehler::Ungueltig) => {
                problem(&mut s, ProblemArt::ZielUngueltig, pfad);
                continue;
            }
            Err(OrdnerFehler::Io(t)) => return Err(t),
        };
        match datei_spiegeln(&quelle, &ordner, datei, sha)? {
            Ok(Gespiegelt::Neu(n)) => {
                s.dateien += 1;
                s.neu += 1;
                s.bytes += n;
            }
            Ok(Gespiegelt::Vorhanden(n)) => {
                s.dateien += 1;
                s.bytes += n;
            }
            Err(art) => problem(&mut s, art, pfad),
        }
    }
    for name in logos {
        melden("logos", erledigt, gesamt);
        erledigt += 1;
        let Ok(sha) = firmenlogo::name_pruefen(name) else {
            problem(&mut s, ProblemArt::PfadUngueltig, name);
            continue;
        };
        match datei_spiegeln(&q.assets.join(name), &logos_ziel, name, sha)? {
            Ok(Gespiegelt::Neu(n)) => {
                s.logos += 1;
                s.neu += 1;
                s.bytes += n;
            }
            Ok(Gespiegelt::Vorhanden(n)) => {
                s.logos += 1;
                s.bytes += n;
            }
            Err(art) => problem(&mut s, art, name),
        }
    }
    melden("logos", gesamt, gesamt);
    Ok(s)
}

/// Größe aller Datenbankkopien von `stamm` im Ziel.
fn kopien_groesse(wurzel: &Path, stamm: &str) -> u64 {
    let mut summe = 0;
    for art in ZIEL_ARTEN {
        let ordner = wurzel.join(DATENBANK).join(art.ordner());
        let Ok(eintraege) = fs::read_dir(&ordner) else {
            continue;
        };
        for e in eintraege.flatten() {
            let passt = e
                .file_name()
                .to_str()
                .is_some_and(|n| sicherungen::stempel_aus_name(n, stamm, art).is_some());
            if let (true, Ok(m)) = (passt, e.metadata())
                && m.is_file()
            {
                summe += m.len();
            }
        }
    }
    summe
}

fn anlass_text(art: Art) -> &'static str {
    art.ordner()
}

/// Ein Lauf: Zwischendateien abgebrochener Läufe weg, Datenbankkopie (über `c`), Rotation, Belegdateien und Logos
/// spiegeln. `ziel` ist der Ordner mit dem Marker. Liest die lokale Datenbank und die Ablagen nur.
pub async fn sichern(
    c: &mut SqliteConnection,
    q: &Quellen,
    ziel: &Path,
    art: Art,
    jetzt: u64,
) -> Result<Lauf, String> {
    marker_pruefen(ziel)?;
    let wurzel = if cfg!(debug_assertions) {
        ordner_noetig(ziel, &[ENTWICKLUNG])?
    } else {
        ziel.to_path_buf()
    };
    let aufgeraeumt = zwischen_aufraeumen(&wurzel, SystemTime::now());
    melden("datenbank", 0, 1);
    let db_ordner = wurzel.join(DATENBANK);
    let vorhandene = if art == Art::Automatisch {
        sicherungen::letzte_inhalte(&db_ordner, &q.stamm, jetzt).await
    } else {
        Vec::new()
    };
    let kopie = datenbank_kopieren(c, &wurzel, &q.stamm, art, jetzt).await?;
    // Rotation nur der Datenbankkopien, wie lokal (Fehler lassen die Sicherung gelten)
    match art {
        Art::Automatisch => match sicherungen::zeilen_zaehlen(&kopie).await {
            Ok(z) => {
                if let Some(m) =
                    sicherungen::deutlich_weniger(sicherungen::summe(&z), &vorhandene, jetzt)
                {
                    eprintln!(
                        "Sicherungsziel: deutlich weniger Daten als in der Kopie vom {}, es wird nicht aufgeräumt.",
                        m.zeitpunkt
                    );
                } else {
                    for f in sicherungen::rotieren(&db_ordner, &q.stamm, jetzt) {
                        eprintln!("Rotation im Sicherungsziel: {f}");
                    }
                }
            }
            Err(e) => eprintln!("Neue Kopie im Ziel nicht lesbar, es wird nicht aufgeräumt: {e}"),
        },
        Art::VorUpdate => {
            for f in sicherungen::vor_update_rotieren(&db_ordner, &q.stamm, &kopie).await {
                eprintln!("Rotation im Sicherungsziel (vor Updates): {f}");
            }
        }
        _ => {}
    }
    let (belege, mut logos) = verweise_lesen(&kopie).await?;
    logos.extend(logos_der_ablage(&q.assets));
    logos.sort();
    logos.dedup();
    let w = wurzel.clone();
    let quellen = q.clone();
    let s = tauri::async_runtime::spawn_blocking(move || {
        dateien_spiegeln(&w, &quellen, &belege, &logos)
    })
    .await
    .map_err(|e| format!("Belegdateien sichern: {e}"))??;
    let datei = kopie
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    Ok(Lauf {
        zeitpunkt: datenbank::utc_iso(jetzt),
        anlass: anlass_text(art).into(),
        datenbank: format!("{}/{datei}", art.ordner()),
        belegdateien: s.dateien,
        logos: s.logos,
        neu: s.neu,
        bytes: s.bytes + kopien_groesse(&wurzel, &q.stamm),
        aufgeraeumt,
        probleme: s.probleme,
    })
}

/* ---------- Ziel prüfen ---------- */

/// Ergebnis von `ziel_pruefen` (nur gelesen).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct PruefBericht {
    pub belegdateien: u64,
    pub logos: u64,
    pub probleme: Vec<Problem>,
}

/// Liest jede Belegdatei und jedes Logo im Ziel (lädt ausgelagerte iCloud-Dateien) und vergleicht mit der Prüfsumme
/// aus dem Namen. Liest nur.
pub fn ziel_pruefen(ziel: &Path) -> Result<PruefBericht, String> {
    marker_pruefen(ziel)?;
    let wurzel = datenwurzel(ziel);
    let mut b = PruefBericht::default();
    let mut dateien: Vec<(String, PathBuf, String, bool)> = Vec::new();
    let belege_ordner = wurzel.join(BELEGE);
    if let Ok(jahre) = fs::read_dir(&belege_ordner) {
        for j in jahre.flatten() {
            let Some(jahr) = j.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if !j.file_type().is_ok_and(|t| t.is_dir()) {
                continue;
            }
            let Ok(eintraege) = fs::read_dir(j.path()) else {
                continue;
            };
            for e in eintraege.flatten() {
                let Some(name) = e.file_name().to_str().map(str::to_string) else {
                    continue;
                };
                if ist_zwischen(&name) || name.starts_with('.') {
                    continue;
                }
                let sha = name
                    .split_once('.')
                    .map(|(s, _)| s.to_string())
                    .unwrap_or_default();
                dateien.push((format!("{jahr}/{name}"), e.path(), sha, false));
            }
        }
    }
    if let Ok(eintraege) = fs::read_dir(wurzel.join(LOGOS)) {
        for e in eintraege.flatten() {
            let Some(name) = e.file_name().to_str().map(str::to_string) else {
                continue;
            };
            if name.starts_with('.') {
                continue;
            }
            let sha = firmenlogo::name_pruefen(&name)
                .unwrap_or_default()
                .to_string();
            dateien.push((name, e.path(), sha, true));
        }
    }
    let gesamt = dateien.len() as u64;
    for (i, (rel, pfad, sha, logo)) in dateien.into_iter().enumerate() {
        melden(if logo { "logos" } else { "belege" }, i as u64, gesamt);
        let art = match fs::symlink_metadata(&pfad) {
            Ok(m) if !m.is_file() => Some(ProblemArt::ZielUngueltig),
            Err(_) => Some(ProblemArt::ZielFehlt),
            Ok(_) if !ist_hex64(&sha) => Some(ProblemArt::PfadUngueltig),
            Ok(_) => match ziel_pruefsumme(&pfad) {
                Ok((ist, _)) if ist == sha => None,
                Ok(_) => Some(ProblemArt::ZielAbweichend),
                Err(_) => Some(ProblemArt::NichtGeladen),
            },
        };
        match art {
            Some(art) => b.probleme.push(Problem { art, pfad: rel }),
            None if logo => b.logos += 1,
            None => b.belegdateien += 1,
        }
    }
    Ok(b)
}

/* ---------- Wiederherstellen ---------- */

/// Datenbankkopien im Ziel (wie die lokale Liste), neueste zuerst. Ausgelagerte Kopien werden vorher geladen.
pub async fn kopien_lesen(ziel: &Path, stamm: &str) -> Result<Vec<Sicherung>, String> {
    marker_pruefen(ziel)?;
    let db = datenwurzel(ziel).join(DATENBANK);
    for art in ZIEL_ARTEN {
        let Ok(eintraege) = fs::read_dir(db.join(art.ordner())) else {
            continue;
        };
        for e in eintraege.flatten() {
            let passt = e
                .file_name()
                .to_str()
                .is_some_and(|n| sicherungen::stempel_aus_name(n, stamm, art).is_some());
            if passt && e.metadata().is_ok_and(|m| m.is_file() && ausgelagert(&m)) {
                // Fehler zeigt die Liste selbst (Kopie nicht lesbar)
                let _ = ziel_pruefsumme(&e.path());
            }
        }
    }
    Ok(sicherungen::auflisten(&db, stamm).await)
}

/// Ergebnis von `aus_ziel_holen`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct HolBericht {
    /// Kennung der lokalen Kopie für das Vormerken (`aus-ziel/<datei>`)
    pub kopie: String,
    /// Zeitpunkt der Kopie (UTC)
    pub zeitpunkt: String,
    /// Belegdateien und Logos, auf die die Kopie verweist
    pub dateien: u64,
    /// aus dem Ziel geholt
    pub geholt: u64,
    /// lagen schon auf diesem Mac (mit passender Prüfsumme)
    pub vorhanden: u64,
    pub probleme: Vec<Problem>,
}

enum Geholt {
    Neu,
    Vorhanden,
}

/// Holt `ziel_datei` nach `lokal_ordner/datei`, wenn sie dort fehlt. Vorhandenes wird nie überschrieben.
fn datei_holen(
    ziel_datei: &Path,
    lokal_ordner: &Path,
    datei: &str,
    sha: &str,
) -> Result<Result<Geholt, ProblemArt>, String> {
    let lokal = lokal_ordner.join(datei);
    match fs::symlink_metadata(&lokal) {
        Ok(m) if m.is_file() => {
            let passt = File::open(&lokal)
                .and_then(sha256_lesen)
                .is_ok_and(|(ist, _)| ist == sha);
            return Ok(if passt {
                Ok(Geholt::Vorhanden)
            } else {
                Err(ProblemArt::LokalVeraendert)
            });
        }
        Ok(_) => return Ok(Err(ProblemArt::LokalVeraendert)),
        Err(e) if e.kind() == ErrorKind::NotFound => {}
        Err(e) => return Err(format!("{} nicht lesbar: {e}", lokal.display())),
    }
    match fs::symlink_metadata(ziel_datei) {
        Ok(m) if m.is_file() => {}
        Ok(_) => return Ok(Err(ProblemArt::ZielUngueltig)),
        Err(_) => return Ok(Err(ProblemArt::ZielFehlt)),
    }
    match ziel_pruefsumme(ziel_datei) {
        Ok((ist, _)) if ist == sha => {}
        Ok(_) => return Ok(Err(ProblemArt::ZielAbweichend)),
        Err(_) => return Ok(Err(ProblemArt::NichtGeladen)),
    }
    fs::create_dir_all(lokal_ordner).map_err(|e| format!("{}: {e}", lokal_ordner.display()))?;
    let quelle = File::open(ziel_datei).map_err(|e| format!("{}: {e}", ziel_datei.display()))?;
    let teil = zwischen_pfad(&lokal);
    let ergebnis = kopieren_und_verknuepfen(quelle, &teil, &lokal, sha);
    zwischen_entfernen(&teil);
    match ergebnis {
        Ok(()) => Ok(Ok(Geholt::Neu)),
        Err(Fehler::Vorhanden) => Ok(Ok(Geholt::Vorhanden)),
        Err(Fehler::Text(t)) => Err(t),
    }
}

/// Holt alle Belegdateien und Logos, auf die eine Kopie verweist und die lokal fehlen (blockierend).
fn dateien_holen(
    wurzel: &Path,
    q: &Quellen,
    belege: &BTreeMap<String, String>,
    logos: &[String],
) -> Result<(u64, u64, Vec<Problem>), String> {
    let gesamt = (belege.len() + logos.len()) as u64;
    let (mut geholt, mut vorhanden, mut probleme) = (0, 0, Vec::new());
    let mut zaehlen = |r: Result<Geholt, ProblemArt>, pfad: &str| match r {
        Ok(Geholt::Neu) => geholt += 1,
        Ok(Geholt::Vorhanden) => vorhanden += 1,
        Err(art) => probleme.push(Problem {
            art,
            pfad: pfad.to_string(),
        }),
    };
    let mut erledigt = 0;
    for (pfad, sha) in belege {
        melden("belege", erledigt, gesamt);
        erledigt += 1;
        let Some((jahr, datei)) = beleg_pfad_teile(pfad, sha) else {
            zaehlen(Err(ProblemArt::PfadUngueltig), pfad);
            continue;
        };
        // Im Ziel: weder `belege/` noch der Jahresordner dürfen symbolische Links sein.
        let ordner = wurzel.join(BELEGE).join(jahr);
        let gueltig = [wurzel.join(BELEGE), ordner.clone()]
            .iter()
            .all(|o| fs::symlink_metadata(o).map_or(true, |m| m.is_dir()));
        if !gueltig {
            zaehlen(Err(ProblemArt::ZielUngueltig), pfad);
            continue;
        }
        let r = datei_holen(&ordner.join(datei), &q.ablage.join(jahr), datei, sha)?;
        zaehlen(r, pfad);
    }
    for name in logos {
        melden("logos", erledigt, gesamt);
        erledigt += 1;
        let Ok(sha) = firmenlogo::name_pruefen(name) else {
            zaehlen(Err(ProblemArt::PfadUngueltig), name);
            continue;
        };
        if fs::symlink_metadata(wurzel.join(LOGOS)).is_ok_and(|m| !m.is_dir()) {
            zaehlen(Err(ProblemArt::ZielUngueltig), name);
            continue;
        }
        let r = datei_holen(&wurzel.join(LOGOS).join(name), &q.assets, name, sha)?;
        zaehlen(r, name);
    }
    Ok((geholt, vorhanden, probleme))
}

/// Wiederherstellen aus dem Ziel, Teil 1 (vor dem Neustart): Kopie `name` (`<art>/<datei>` in `datenbank/`) geprüft
/// nach `sicherungen/aus-ziel/` holen (Zwischendatei, `quick_check`, Migrationen bekannt = Downgrade-Schutz), dann
/// alle Belegdateien und Logos, auf die sie verweist und die lokal fehlen, aus dem Ziel holen und prüfen. Vorhandene
/// lokale Dateien werden nie überschrieben. Vormerken und Neustart macht der Aufrufer (wie lokal).
pub async fn aus_ziel_holen(
    ziel: &Path,
    name: &str,
    sicherungen_ordner: &Path,
    q: &Quellen,
) -> Result<HolBericht, String> {
    marker_pruefen(ziel)?;
    let wurzel = datenwurzel(ziel);
    let (quelle, stempel) = sicherungen::pfad_pruefen(&wurzel.join(DATENBANK), &q.stamm, name)?;
    ziel_pruefsumme(&quelle)?;
    let ordner = sicherungen_ordner.join(Art::AusZiel.ordner());
    fs::create_dir_all(&ordner)
        .map_err(|e| format!("Ordner anlegen ({}): {e}", ordner.display()))?;
    let fertig = sicherungen::freier_name_zu(&ordner, &q.stamm, Art::AusZiel, &stempel.text);
    let teil = zwischen_pfad(&fertig);
    let kopieren = || -> Result<(), String> {
        let mut ein = File::open(&quelle).map_err(|e| format!("{}: {e}", quelle.display()))?;
        let mut aus = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&teil)
            .map_err(|e| format!("{}: {e}", teil.display()))?;
        io::copy(&mut ein, &mut aus).map_err(|e| format!("{}: {e}", teil.display()))?;
        aus.sync_all()
            .map_err(|e| format!("{}: {e}", teil.display()))
    };
    if let Err(e) = kopieren() {
        zwischen_entfernen(&teil);
        return Err(format!("Kopie aus dem Sicherungsziel holen: {e}"));
    }
    if let Err(e) = sicherungen::inhalt_pruefen(&teil, true).await {
        zwischen_entfernen(&teil);
        return Err(e);
    }
    if let Err(e) = fs::rename(&teil, &fertig) {
        zwischen_entfernen(&teil);
        return Err(format!("Kopie ablegen ({}): {e}", fertig.display()));
    }
    let (belege, logos) = verweise_lesen(&fertig).await?;
    let dateien = (belege.len() + logos.len()) as u64;
    let (w, quellen) = (wurzel.clone(), q.clone());
    let (geholt, vorhanden, probleme) =
        tauri::async_runtime::spawn_blocking(move || dateien_holen(&w, &quellen, &belege, &logos))
            .await
            .map_err(|e| format!("Belegdateien holen: {e}"))??;
    let datei = fertig
        .file_name()
        .and_then(|n| n.to_str())
        .unwrap_or_default();
    Ok(HolBericht {
        kopie: format!("{}/{datei}", Art::AusZiel.ordner()),
        zeitpunkt: stempel.iso(),
        dateien,
        geholt,
        vorhanden,
        probleme,
    })
}

/* ---------- Stand (Datei im App-Verzeichnis) ---------- */

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Fehlschlag {
    pub zeitpunkt: String,
    pub anlass: String,
    pub text: String,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct Status {
    /// Ziel, für das dieser Stand gilt
    pub ziel: Option<String>,
    pub letzter_erfolg: Option<Lauf>,
    /// nur gesetzt, solange danach nichts gelungen ist
    pub letzter_fehler: Option<Fehlschlag>,
}

fn status_lesen(pfad: &Path) -> Status {
    fs::read(pfad)
        .ok()
        .and_then(|d| serde_json::from_slice(&d).ok())
        .unwrap_or_default()
}

fn status_schreiben(pfad: &Path, s: &Status) {
    let ergebnis = serde_json::to_vec_pretty(s)
        .map_err(|e| e.to_string())
        .and_then(|d| crate::atomar::schreiben(pfad, &d).map_err(|e| e.to_string()));
    if let Err(e) = ergebnis {
        eprintln!(
            "Stand der Zielsicherung speichern ({}): {e}",
            pfad.display()
        );
    }
}

/// Stand für `ziel`: gehört der gespeicherte zu einem anderen Ziel, beginnt er leer.
pub fn status_fuer(s: Status, ziel: &str) -> Status {
    if s.ziel.as_deref() == Some(ziel) {
        s
    } else {
        Status {
            ziel: Some(ziel.to_string()),
            ..Status::default()
        }
    }
}

/// Heute (UTC-Kalendertag) schon erfolgreich ins Ziel gesichert? Dann entfällt die automatische Sicherung.
pub fn heute_schon(s: &Status, jetzt: u64) -> bool {
    let heute = datenbank::utc_iso(jetzt);
    s.letzter_erfolg
        .as_ref()
        .is_some_and(|l| l.zeitpunkt.get(..10) == heute.get(..10))
}

/// Ziel aus `einstellungen['sicherungsziel']` (`{ "ordner": "…" }`); fehlt oder leer ⇒ `None`.
pub async fn ziel_lesen(c: &mut SqliteConnection) -> Result<Option<PathBuf>, String> {
    let ordner: Option<String> = sqlx::query_scalar(
        "SELECT json_extract(wert, '$.ordner') FROM einstellungen WHERE schluessel = ?
            AND json_valid(wert) AND json_type(wert, '$.ordner') = 'text'",
    )
    .bind(EINSTELLUNG)
    .fetch_optional(&mut *c)
    .await
    .map_err(db_fehler)?;
    Ok(ordner.filter(|o| !o.is_empty()).map(PathBuf::from))
}

/* ---------- Tauri-Commands ---------- */

fn quellen(app: &tauri::AppHandle) -> Result<Quellen, String> {
    Ok(Quellen {
        ablage: belege::ablage_ordner(app)?,
        assets: firmenlogo::assets_ordner(app)?,
        stamm: sicherungen::stamm(DB_DATEI).to_string(),
    })
}

fn status_pfad(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(sicherungen::app_ordner(app)?.join(STATUS_DATEI))
}

fn home(app: &tauri::AppHandle) -> Option<PathBuf> {
    app.path().home_dir().ok()
}

fn im_demo() -> bool {
    sicherungen::nicht_im_demo().is_err()
}

/// Stand fürs Frontend.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
pub struct ZielStatus {
    pub ziel: Option<ZielInfo>,
    pub laeuft: Option<Fortschritt>,
    pub letzter_erfolg: Option<Lauf>,
    pub letzter_fehler: Option<Fehlschlag>,
    /// Demo-Modus (nur Entwicklerversion): es wird nicht ins Ziel gesichert
    pub demo: bool,
}

/// Frontend: `invoke('sicherungsziel_status')`.
#[tauri::command]
pub async fn sicherungsziel_status(
    app: tauri::AppHandle,
    instanzen: tauri::State<'_, DbInstances>,
) -> Result<ZielStatus, String> {
    let laeuft = fortschritt();
    let demo = im_demo();
    let ziel = match crate::buchungen::verbindung(&instanzen).await {
        Ok(mut c) if !demo => ziel_lesen(&mut c).await?,
        _ => None,
    };
    let Some(ziel) = ziel else {
        return Ok(ZielStatus {
            laeuft,
            demo,
            ..ZielStatus::default()
        });
    };
    let app_ordner = sicherungen::app_ordner(&app)?;
    let info = ziel_info(&ziel, &app_ordner, home(&app).as_deref());
    let s = status_fuer(status_lesen(&status_pfad(&app)?), &info.ordner);
    Ok(ZielStatus {
        ziel: Some(info),
        laeuft,
        letzter_erfolg: s.letzter_erfolg,
        letzter_fehler: s.letzter_fehler,
        demo,
    })
}

/// Frontend: `invoke('sicherungsziel_icloud')` – Vorschlag `iCloud Drive/Kladdy-Sicherung`, wenn iCloud Drive da ist.
#[tauri::command]
pub fn sicherungsziel_icloud(app: tauri::AppHandle) -> Option<String> {
    let wurzel = home(&app)?.join(ICLOUD);
    wurzel
        .is_dir()
        .then(|| wurzel.join(ORDNER_NAME).display().to_string())
}

/// Frontend: `invoke('sicherungsziel_einrichten', { ordner })` – prüft den gewählten Ordner, legt bei Bedarf
/// `Kladdy-Sicherung` und den Marker an. Gespeichert wird das Ziel danach vom Frontend (`einstellungen`).
#[tauri::command]
pub async fn sicherungsziel_einrichten(
    app: tauri::AppHandle,
    ordner: String,
) -> Result<ZielInfo, String> {
    sicherungen::nicht_im_demo()?;
    let app_ordner = sicherungen::app_ordner(&app)?;
    let h = home(&app);
    tauri::async_runtime::spawn_blocking(move || {
        let ziel = ziel_einrichten(Path::new(&ordner), &app_ordner)?;
        Ok(ziel_info(&ziel, &app_ordner, h.as_deref()))
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Frontend: `invoke('zielsicherung_ausfuehren', { anlass })`, `anlass` = 'automatisch' | 'manuell' | 'vor-update'.
/// 'automatisch' und 'vor-update' sind still: ohne Ziel, im Demo-Modus, während eines anderen Laufs (und
/// 'automatisch', wenn heute schon gesichert wurde) ⇒ `None`. Fehler landen im Stand (Einstellungen zeigen sie).
#[tauri::command]
pub async fn zielsicherung_ausfuehren(
    app: tauri::AppHandle,
    instanzen: tauri::State<'_, DbInstances>,
    anlass: String,
) -> Result<Option<Lauf>, String> {
    let art = match anlass.as_str() {
        "automatisch" => Art::Automatisch,
        "manuell" => Art::Manuell,
        "vor-update" => Art::VorUpdate,
        _ => return Err(format!("Unbekannter Anlass: {anlass}")),
    };
    let still = art != Art::Manuell;
    if im_demo() {
        return if still {
            Ok(None)
        } else {
            Err("Im Demo-Modus wird nicht ins Sicherungsziel gesichert.".into())
        };
    }
    let mut c = crate::buchungen::verbindung(&instanzen).await?;
    let Some(ziel) = ziel_lesen(&mut c).await? else {
        return if still {
            Ok(None)
        } else {
            Err("Noch kein Sicherungsziel gewählt.".into())
        };
    };
    let jetzt = datenbank::jetzt_sekunden();
    let pfad = status_pfad(&app)?;
    let mut status = status_fuer(status_lesen(&pfad), &ziel.display().to_string());
    if art == Art::Automatisch && heute_schon(&status, jetzt) {
        return Ok(None);
    }
    let Some(_sperre) = Sperre::nehmen() else {
        return if still {
            Ok(None)
        } else {
            Err("Es läuft schon eine Sicherung ins Ziel.".into())
        };
    };
    let q = quellen(&app)?;
    let ergebnis = sichern(&mut c, &q, &ziel, art, jetzt).await;
    match &ergebnis {
        Ok(lauf) => {
            status.letzter_erfolg = Some(lauf.clone());
            status.letzter_fehler = None;
        }
        Err(e) => {
            eprintln!("Sicherung ins Ziel fehlgeschlagen: {e}");
            status.letzter_fehler = Some(Fehlschlag {
                zeitpunkt: datenbank::utc_iso(jetzt),
                anlass: anlass_text(art).into(),
                text: e.clone(),
            });
        }
    }
    status_schreiben(&pfad, &status);
    ergebnis.map(Some)
}

/// Frontend: `invoke('zielsicherung_pruefen')` – alle Dateien im Ziel lesen und prüfen (nur lesend).
#[tauri::command]
pub async fn zielsicherung_pruefen(
    instanzen: tauri::State<'_, DbInstances>,
) -> Result<PruefBericht, String> {
    sicherungen::nicht_im_demo()?;
    let mut c = crate::buchungen::verbindung(&instanzen).await?;
    let ziel = ziel_lesen(&mut c)
        .await?
        .ok_or("Noch kein Sicherungsziel gewählt.")?;
    drop(c);
    let Some(_sperre) = Sperre::nehmen() else {
        return Err("Es läuft schon eine Sicherung ins Ziel.".into());
    };
    tauri::async_runtime::spawn_blocking(move || ziel_pruefen(&ziel))
        .await
        .map_err(|e| e.to_string())?
}

/// Frontend: `invoke('sicherungsziel_zeigen')` – das Ziel im Finder öffnen.
#[tauri::command]
pub async fn sicherungsziel_zeigen(instanzen: tauri::State<'_, DbInstances>) -> Result<(), String> {
    let mut c = crate::buchungen::verbindung(&instanzen).await?;
    let ziel = ziel_lesen(&mut c)
        .await?
        .ok_or("Noch kein Sicherungsziel gewählt.")?;
    if !ziel.is_dir() {
        return Err(nicht_erreichbar(&ziel));
    }
    belege::mit_open(false, &ziel, "Das Sicherungsziel")
}

/// Datenbankkopien in einem Sicherungsziel (Wiederherstellen).
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct ZielKopien {
    /// Ordner mit dem Marker (für `zielsicherung_wiederherstellen`)
    pub ordner: String,
    pub kopien: Vec<Sicherung>,
}

/// Frontend: `invoke('zielsicherung_kopien', { ordner })` – Marker prüfen, Kopien auflisten (auch auf einem leeren Mac).
#[tauri::command]
pub async fn zielsicherung_kopien(ordner: String) -> Result<ZielKopien, String> {
    let ziel = tauri::async_runtime::spawn_blocking(move || ziel_finden(Path::new(&ordner)))
        .await
        .map_err(|e| e.to_string())??;
    let kopien = kopien_lesen(&ziel, sicherungen::stamm(DB_DATEI)).await?;
    Ok(ZielKopien {
        ordner: ziel.display().to_string(),
        kopien,
    })
}

/// Frontend: `invoke('zielsicherung_wiederherstellen', { ordner, name })` – Kopie und fehlende Belegdateien holen,
/// dann wie lokal vormerken (vorher wird beim Neustart der aktuelle Stand nach `vor-wiederherstellung/` gesichert).
#[tauri::command]
pub async fn zielsicherung_wiederherstellen(
    app: tauri::AppHandle,
    ordner: String,
    name: String,
) -> Result<HolBericht, String> {
    sicherungen::nicht_im_demo()?;
    let Some(_sperre) = Sperre::nehmen() else {
        return Err("Es läuft gerade eine Sicherung ins Ziel. Bitte kurz warten.".into());
    };
    let app_ordner = sicherungen::app_ordner(&app)?;
    let ziel = ziel_finden(Path::new(&ordner))?;
    let sicherungen_ordner = app_ordner.join(sicherungen::ORDNER);
    let bericht = aus_ziel_holen(&ziel, &name, &sicherungen_ordner, &quellen(&app)?).await?;
    sicherungen::vormerken(
        &app_ordner.join(DB_DATEI),
        &sicherungen_ordner,
        &bericht.kopie,
    )
    .await?;
    Ok(bericht)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::datenbank::MIGRATIONEN;
    use crate::datenbank::testhilfe::{migrieren, testordner, verbinden};

    const T0: u64 = 1_791_929_700; // 2026-10-13 22:15:00 UTC

    struct Umgebung {
        app: PathBuf,
        db: PathBuf,
        q: Quellen,
        ziel: PathBuf,
    }

    fn sha(inhalt: &[u8]) -> String {
        hex(&Sha256::digest(inhalt))
    }

    /// App-Ordner mit migrierter Datenbank, leerer Belegablage und Logo-Ablage; Ziel eingerichtet.
    fn umgebung(name: &str) -> Umgebung {
        let basis = testordner(&format!("ziel-{name}"));
        let app = basis.join("app");
        let db = app.join(DB_DATEI);
        fs::create_dir_all(app.join("belege")).unwrap();
        fs::create_dir_all(app.join("assets")).unwrap();
        fs::create_dir_all(basis.join("stick")).unwrap();
        tauri::async_runtime::block_on(migrieren(&db, MIGRATIONEN.len()));
        let ziel = ziel_einrichten(&basis.join("stick"), &app).unwrap();
        Umgebung {
            q: Quellen {
                ablage: app.join("belege"),
                assets: app.join("assets"),
                stamm: sicherungen::stamm(DB_DATEI).to_string(),
            },
            app,
            db,
            ziel,
        }
    }

    fn sql(db: &Path, befehl: &str, werte: &[&str]) {
        tauri::async_runtime::block_on(async {
            let mut c = verbinden(db).await;
            let mut q = sqlx::query(befehl);
            for w in werte {
                q = q.bind(*w);
            }
            q.execute(&mut c).await.unwrap();
            c.close().await.unwrap();
        });
    }

    /// Legt eine Belegdatei in der Ablage ab (wie belege.rs) und die Zeile dazu. Ergebnis: relativer Pfad.
    fn beleg(u: &Umgebung, inhalt: &[u8]) -> String {
        let s = sha(inhalt);
        let pfad = format!("2026/{s}.pdf");
        fs::create_dir_all(u.q.ablage.join("2026")).unwrap();
        fs::write(u.q.ablage.join(&pfad), inhalt).unwrap();
        sql(
            &u.db,
            "INSERT INTO belege (pfad, mime, sha256, groesse, art, aufbewahren_bis, erstellt_am)
               VALUES (?, 'application/pdf', ?, 1, 'beleg', '2036-12-31', 'a')",
            &[&pfad, &s],
        );
        pfad
    }

    /// Legt ein Logo in der Logo-Ablage ab und macht es zum Firmenlogo. Ergebnis: Name.
    fn logo(u: &Umgebung, inhalt: &[u8]) -> String {
        let name = format!("logo-{}.png", sha(inhalt));
        fs::write(u.q.assets.join(&name), inhalt).unwrap();
        sql(
            &u.db,
            "INSERT OR REPLACE INTO einstellungen (schluessel, wert) VALUES ('firmenlogo', json_quote(?))",
            &[&name],
        );
        name
    }

    fn lauf(u: &Umgebung, art: Art, jetzt: u64) -> Result<Lauf, String> {
        tauri::async_runtime::block_on(async {
            let mut c = verbinden(&u.db).await;
            let r = sichern(&mut c, &u.q, &u.ziel, art, jetzt).await;
            c.close().await.unwrap();
            r
        })
    }

    /// Alle Dateien unter `ordner` (relativ, sortiert).
    fn dateien(ordner: &Path) -> Vec<String> {
        fn sammeln(basis: &Path, o: &Path, v: &mut Vec<String>) {
            let Ok(e) = fs::read_dir(o) else { return };
            for e in e.flatten() {
                let p = e.path();
                if fs::symlink_metadata(&p).unwrap().is_dir() {
                    sammeln(basis, &p, v);
                } else {
                    v.push(p.strip_prefix(basis).unwrap().display().to_string());
                }
            }
        }
        let mut v = Vec::new();
        sammeln(ordner, ordner, &mut v);
        v.sort();
        v
    }

    fn wurzel(u: &Umgebung) -> PathBuf {
        datenwurzel(&u.ziel)
    }

    fn beschreibbar(p: &Path) {
        let mut r = fs::metadata(p).unwrap().permissions();
        #[allow(clippy::permissions_set_readonly_false)]
        r.set_readonly(false);
        fs::set_permissions(p, r).unwrap();
    }

    #[test]
    fn zwei_laeufe_lassen_jede_datei_genau_einmal_im_ziel() {
        let u = umgebung("zweimal");
        let a = beleg(&u, b"Tankbeleg");
        let b = beleg(&u, b"Rechnung Baumarkt");
        let l = logo(&u, b"PNG-Logo");

        let eins = lauf(&u, Art::Manuell, T0).unwrap();
        assert_eq!((eins.belegdateien, eins.logos, eins.neu), (2, 1, 3));
        assert!(eins.probleme.is_empty(), "{:?}", eins.probleme);
        let zwei = lauf(&u, Art::Manuell, T0).unwrap();
        assert_eq!((zwei.belegdateien, zwei.logos, zwei.neu), (2, 1, 0));

        let mut erwartet = vec![a, b];
        erwartet.sort();
        assert_eq!(dateien(&wurzel(&u).join(BELEGE)), erwartet);
        assert_eq!(dateien(&wurzel(&u).join(LOGOS)), vec![l]);
        // zwei Datenbankkopien (zweite mit laufender Nummer), beide lesbar und geprüft
        let kopien = dateien(&wurzel(&u).join(DATENBANK));
        assert_eq!(kopien.len(), 2, "{kopien:?}");
        assert!(kopien.contains(&zwei.datenbank) && kopien.contains(&eins.datenbank));
        assert_ne!(eins.datenbank, zwei.datenbank);
        let liste = tauri::async_runtime::block_on(kopien_lesen(&u.ziel, &u.q.stamm)).unwrap();
        assert_eq!(liste.len(), 2);
        assert!(
            liste
                .iter()
                .all(|k| k.fehler.is_none() && k.belege == Some(2))
        );
        // Release schreibt direkt ins Ziel, die Entwicklerversion nur in entwicklung/
        assert_eq!(wurzel(&u), u.ziel.join(ENTWICKLUNG));
        assert!(u.ziel.join(MARKER).is_file());
        // Inhalte im Ziel stimmen
        let bericht = ziel_pruefen(&u.ziel).unwrap();
        assert_eq!((bericht.belegdateien, bericht.logos), (2, 1));
        assert!(bericht.probleme.is_empty());
    }

    #[test]
    fn neuer_beleg_kommt_als_genau_eine_datei_dazu() {
        let u = umgebung("neu");
        beleg(&u, b"eins");
        lauf(&u, Art::Automatisch, T0).unwrap();
        let vorher = dateien(&wurzel(&u).join(BELEGE));
        let neu = beleg(&u, b"zwei");
        let l = lauf(&u, Art::Manuell, T0 + 60).unwrap();
        assert_eq!((l.neu, l.belegdateien), (1, 2));
        let nachher = dateien(&wurzel(&u).join(BELEGE));
        assert_eq!(nachher.len(), vorher.len() + 1);
        assert!(nachher.contains(&neu));
    }

    #[test]
    fn abbruch_hinterlaesst_nur_zwischendateien_die_der_naechste_lauf_entfernt() {
        let u = umgebung("abbruch");
        let pfad = beleg(&u, b"Beleg mittendrin abgebrochen");
        let w = wurzel(&u);
        // Stand nach einem Abbruch: Zwischendateien, aber weder fertige Belegdatei noch fertige Kopie
        let ordner_b = ordner_noetig(&u.ziel, &[ENTWICKLUNG, BELEGE, "2026"]).unwrap();
        let ordner_d = ordner_noetig(&u.ziel, &[ENTWICKLUNG, DATENBANK, "automatisch"]).unwrap();
        let alt_b = zwischen_pfad(&w.join(BELEGE).join(&pfad));
        let alt_d = zwischen_pfad(&ordner_d.join("kladdy-dev-automatisch-20261013-221500.db"));
        fs::write(&alt_b, b"Beleg mitt").unwrap();
        fs::write(&alt_d, b"SQLite form").unwrap();
        let frisch = ordner_b.join(".frisch.4711-0.kladdy-teil");
        fs::write(&frisch, b"laeuft gerade woanders").unwrap();
        let alt = SystemTime::now() - Duration::from_secs(2 * 3600);
        for p in [&alt_b, &alt_d] {
            File::options()
                .write(true)
                .open(p)
                .unwrap()
                .set_modified(alt)
                .unwrap();
        }
        // fremde Datei mit ähnlichem Namen bleibt (kein Punkt vorn)
        let fremd = ordner_b.join("notiz.kladdy-teil");
        fs::write(&fremd, b"x").unwrap();
        File::options()
            .write(true)
            .open(&fremd)
            .unwrap()
            .set_modified(alt)
            .unwrap();

        let l = lauf(&u, Art::Automatisch, T0).unwrap();
        assert_eq!(l.aufgeraeumt, 2);
        assert!(!alt_b.exists() && !alt_d.exists());
        assert!(
            frisch.exists(),
            "junge Zwischendateien gehören evtl. einem laufenden Lauf"
        );
        assert!(fremd.exists());
        assert_eq!(
            fs::read(w.join(BELEGE).join(&pfad)).unwrap(),
            b"Beleg mittendrin abgebrochen"
        );
        assert_eq!(l.neu, 1);
        let kopien = dateien(&w.join(DATENBANK));
        assert_eq!(
            kopien,
            vec!["automatisch/kladdy-dev-automatisch-20261013-221500.db".to_string()]
        );
    }

    #[test]
    fn falsche_pruefsumme_im_ziel_wird_gemeldet_und_nicht_ueberschrieben() {
        let u = umgebung("pruefsumme");
        let a = beleg(&u, b"Originalbeleg");
        let b = beleg(&u, b"Zweiter Beleg");
        lauf(&u, Art::Manuell, T0).unwrap();
        let w = wurzel(&u);
        // a: anderer Inhalt, andere Länge; b: anderer Inhalt, gleiche Länge (fällt beim Prüfen auf)
        for (p, neu) in [(&a, &b"kaputt"[..]), (&b, &b"Zweiter BELEG"[..])] {
            let pfad = w.join(BELEGE).join(p);
            beschreibbar(&pfad);
            fs::write(&pfad, neu).unwrap();
        }
        let l = lauf(&u, Art::Manuell, T0 + 1).unwrap();
        assert_eq!(
            l.probleme,
            vec![Problem {
                art: ProblemArt::ZielAbweichend,
                pfad: a.clone()
            }]
        );
        assert_eq!(fs::read(w.join(BELEGE).join(&a)).unwrap(), b"kaputt");
        let bericht = ziel_pruefen(&u.ziel).unwrap();
        let mut gemeldet: Vec<_> = bericht
            .probleme
            .iter()
            .map(|p| (p.art, p.pfad.clone()))
            .collect();
        gemeldet.sort_by(|x, y| x.1.cmp(&y.1));
        let mut erwartet = vec![
            (ProblemArt::ZielAbweichend, a.clone()),
            (ProblemArt::ZielAbweichend, b.clone()),
        ];
        erwartet.sort_by(|x, y| x.1.cmp(&y.1));
        assert_eq!(gemeldet, erwartet);
        assert_eq!(fs::read(w.join(BELEGE).join(&b)).unwrap(), b"Zweiter BELEG");
        // lokal unverändert
        assert_eq!(fs::read(u.q.ablage.join(&a)).unwrap(), b"Originalbeleg");
    }

    #[test]
    fn lokal_veraenderte_datei_wird_nicht_ins_ziel_kopiert() {
        let u = umgebung("lokal-veraendert");
        let a = beleg(&u, b"echt");
        fs::write(u.q.ablage.join(&a), b"anders").unwrap();
        let l = lauf(&u, Art::Manuell, T0).unwrap();
        assert_eq!(
            l.probleme,
            vec![Problem {
                art: ProblemArt::LokalVeraendert,
                pfad: a
            }]
        );
        assert!(dateien(&wurzel(&u).join(BELEGE)).is_empty());
    }

    #[test]
    fn rotation_loescht_nur_datenbankkopien_nie_belege() {
        let u = umgebung("rotation");
        let a = beleg(&u, b"bleibt");
        lauf(&u, Art::Manuell, T0 - 10 * 86_400).unwrap();
        let w = wurzel(&u);
        // zwei automatische Kopien vom selben alten Tag: die ältere darf weg
        let auto = w.join(DATENBANK).join("automatisch");
        fs::create_dir_all(&auto).unwrap();
        let weg = auto.join("kladdy-dev-automatisch-20261010-080000.db");
        let bleibt = auto.join("kladdy-dev-automatisch-20261010-090000.db");
        fs::write(&weg, b"alt").unwrap();
        fs::write(&bleibt, b"neuer").unwrap();
        // eine Belegdatei, die wie eine Kopie heißt, und eine fremde Datei in belege/
        let tarn = w
            .join(BELEGE)
            .join("2026")
            .join("kladdy-dev-automatisch-20261010-070000.db");
        fs::write(&tarn, b"x").unwrap();
        lauf(&u, Art::Automatisch, T0).unwrap();
        assert!(!weg.exists());
        assert!(bleibt.exists());
        assert!(tarn.exists());
        assert!(w.join(BELEGE).join(&a).exists());
        assert_eq!(
            dateien(&w.join(DATENBANK).join("manuell")).len(),
            1,
            "manuelle Kopien bleiben immer"
        );
    }

    #[test]
    fn wiederherstellen_in_leere_ablage_holt_alle_dateien_mit_richtiger_pruefsumme() {
        let u = umgebung("wiederherstellen");
        let a = beleg(&u, b"Beleg A");
        let b = beleg(&u, b"Beleg B");
        let l = logo(&u, b"Logo");
        let gesichert = lauf(&u, Art::Manuell, T0).unwrap();

        // leerer Mac: neue Ablagen, keine Datenbank
        let neu = testordner("ziel-wiederherstellen-leer");
        let q = Quellen {
            ablage: neu.join("belege"),
            assets: neu.join("assets"),
            stamm: u.q.stamm.clone(),
        };
        fs::create_dir_all(&q.ablage).unwrap();
        fs::create_dir_all(&q.assets).unwrap();
        let liste = tauri::async_runtime::block_on(zielsicherung_kopien(
            u.ziel.parent().unwrap().display().to_string(),
        ))
        .unwrap();
        assert_eq!(liste.ordner, u.ziel.display().to_string());
        assert_eq!(liste.kopien.len(), 1);
        assert_eq!(liste.kopien[0].name, gesichert.datenbank);
        let bericht = tauri::async_runtime::block_on(aus_ziel_holen(
            &u.ziel,
            &gesichert.datenbank,
            &neu.join("sicherungen"),
            &q,
        ))
        .unwrap();
        assert_eq!(
            (bericht.dateien, bericht.geholt, bericht.vorhanden),
            (3, 3, 0)
        );
        assert!(bericht.probleme.is_empty(), "{:?}", bericht.probleme);
        for p in [&a, &b] {
            let (s, _) = File::open(q.ablage.join(p)).and_then(sha256_lesen).unwrap();
            assert!(p.contains(&s));
        }
        let (s, _) = File::open(q.assets.join(&l))
            .and_then(sha256_lesen)
            .unwrap();
        assert!(l.contains(&s));
        assert!(bericht.kopie.starts_with("aus-ziel/kladdy-dev-aus-ziel-"));
        // vormerken wie lokal (Neustart übernimmt)
        let db = neu.join(DB_DATEI);
        tauri::async_runtime::block_on(sicherungen::vormerken(
            &db,
            &neu.join("sicherungen"),
            &bericht.kopie,
        ))
        .unwrap();
        assert_eq!(
            fs::read_to_string(sicherungen::marker_pfad(&db)).unwrap(),
            bericht.kopie
        );

        // zweites Holen: nichts doppelt, lokale Abweichung wird gemeldet und nicht überschrieben
        fs::remove_file(q.ablage.join(&b)).unwrap();
        fs::write(q.ablage.join(&b), b"lokal anders").unwrap();
        let zwei = tauri::async_runtime::block_on(aus_ziel_holen(
            &u.ziel,
            &gesichert.datenbank,
            &neu.join("sicherungen"),
            &q,
        ))
        .unwrap();
        assert_eq!((zwei.geholt, zwei.vorhanden), (0, 2));
        assert_eq!(
            zwei.probleme,
            vec![Problem {
                art: ProblemArt::LokalVeraendert,
                pfad: b.clone()
            }]
        );
        assert_eq!(fs::read(q.ablage.join(&b)).unwrap(), b"lokal anders");
        assert_eq!(dateien(&neu.join("sicherungen").join("aus-ziel")).len(), 2);
    }

    #[test]
    fn wiederherstellen_meldet_fehlende_und_abweichende_dateien_im_ziel() {
        let u = umgebung("wiederherstellen-fehlt");
        let a = beleg(&u, b"fehlt gleich");
        let b = beleg(&u, b"wird verfaelscht");
        let gesichert = lauf(&u, Art::Manuell, T0).unwrap();
        let w = wurzel(&u);
        let pa = w.join(BELEGE).join(&a);
        beschreibbar(&pa);
        // Test entfernt eine Datei im Ziel (das Modul selbst löscht dort nie)
        fs::remove_file(&pa).unwrap();
        let pb = w.join(BELEGE).join(&b);
        beschreibbar(&pb);
        fs::write(&pb, b"wird verfaelschT").unwrap();
        let neu = testordner("ziel-wiederherstellen-fehlt-leer");
        let q = Quellen {
            ablage: neu.join("belege"),
            assets: neu.join("assets"),
            stamm: u.q.stamm.clone(),
        };
        let bericht = tauri::async_runtime::block_on(aus_ziel_holen(
            &u.ziel,
            &gesichert.datenbank,
            &neu.join("sicherungen"),
            &q,
        ))
        .unwrap();
        let mut probleme = bericht.probleme.clone();
        probleme.sort_by(|x, y| x.pfad.cmp(&y.pfad));
        let mut erwartet = vec![
            Problem {
                art: ProblemArt::ZielFehlt,
                pfad: a.clone(),
            },
            Problem {
                art: ProblemArt::ZielAbweichend,
                pfad: b.clone(),
            },
        ];
        erwartet.sort_by(|x, y| x.pfad.cmp(&y.pfad));
        assert_eq!(probleme, erwartet);
        assert!(!q.ablage.join(&a).exists() && !q.ablage.join(&b).exists());
    }

    #[test]
    fn fremder_ordner_ohne_marker_wird_abgelehnt() {
        let u = umgebung("fremd");
        let basis = u.app.parent().unwrap().to_path_buf();
        let fremd = basis.join("Fotos");
        fs::create_dir_all(&fremd).unwrap();
        fs::write(fremd.join("urlaub.jpg"), b"jpg").unwrap();
        assert!(
            marker_pruefen(&fremd)
                .unwrap_err()
                .contains("kein Sicherungsziel")
        );
        assert!(ziel_finden(&fremd).is_err());
        let andere = Umgebung {
            ziel: fremd.clone(),
            ..umgebung("fremd-2")
        };
        assert!(lauf(&andere, Art::Manuell, T0).is_err());
        assert_eq!(dateien(&fremd), vec!["urlaub.jpg".to_string()]);
        // Marker einer anderen App
        fs::write(
            fremd.join(MARKER),
            br#"{"app":"com.example.anders","format":1}"#,
        )
        .unwrap();
        assert!(
            marker_pruefen(&fremd)
                .unwrap_err()
                .contains("gehört nicht zu Kladdy")
        );
        // neueres Format
        fs::write(
            fremd.join(MARKER),
            br#"{"app":"de.kladdy.desktop","format":99}"#,
        )
        .unwrap();
        assert!(
            marker_pruefen(&fremd)
                .unwrap_err()
                .contains("neueren Kladdy-Version")
        );
        fs::remove_file(fremd.join(MARKER)).unwrap();
        // Einrichten in einem fremden, nicht leeren Ordner: eigener Unterordner, Fremdes unberührt
        let ziel = ziel_einrichten(&fremd, &u.app).unwrap();
        assert_eq!(ziel, fs::canonicalize(fremd.join(ORDNER_NAME)).unwrap());
        assert!(!fremd.join(MARKER).exists());
        assert_eq!(ziel_finden(&fremd).unwrap(), fremd.join(ORDNER_NAME));
        // nochmal einrichten ⇒ derselbe Ordner
        assert_eq!(ziel_einrichten(&ziel, &u.app).unwrap(), ziel);
        // Vorschlag iCloud: Ordner Kladdy-Sicherung fehlt noch ⇒ wird angelegt
        let vorschlag = basis.join("cloud").join(ORDNER_NAME);
        fs::create_dir_all(basis.join("cloud")).unwrap();
        assert_eq!(
            ziel_einrichten(&vorschlag, &u.app).unwrap(),
            fs::canonicalize(&vorschlag).unwrap()
        );
        // nicht erreichbar, im Datenordner
        assert!(ziel_einrichten(&basis.join("fehlt").join("x"), &u.app).is_err());
        assert!(
            ziel_einrichten(&u.app.join("belege"), &u.app)
                .unwrap_err()
                .contains("Datenordner")
        );
    }

    #[cfg(unix)]
    #[test]
    fn pfade_mit_punkten_und_symbolischen_links_werden_abgelehnt() {
        use std::os::unix::fs::symlink;
        let u = umgebung("pfade");
        let basis = u.app.parent().unwrap().to_path_buf();
        // Zeile mit `..` im Pfad und mit falscher Prüfsumme im Namen
        let s = sha(b"x");
        for pfad in [
            format!("../{s}.pdf"),
            format!("2026/../../{s}.pdf"),
            format!("/tmp/{s}.pdf"),
            format!("2026/{}.pdf", sha(b"y")),
        ] {
            sql(
                &u.db,
                "INSERT INTO belege (pfad, mime, sha256, groesse, art, aufbewahren_bis, erstellt_am) VALUES (?, 'application/pdf', ?, 1, 'beleg', '2036-12-31', 'a')",
                &[&pfad, &s],
            );
        }
        // belege/2026 im Ziel ist ein symbolischer Link nach draußen
        let draussen = basis.join("draussen");
        fs::create_dir_all(&draussen).unwrap();
        let echt = beleg(&u, b"echter Beleg");
        let w = wurzel(&u);
        fs::create_dir_all(w.join(BELEGE)).unwrap();
        symlink(&draussen, w.join(BELEGE).join("2026")).unwrap();
        let l = lauf(&u, Art::Manuell, T0).unwrap();
        let arten: Vec<_> = l.probleme.iter().map(|p| p.art).collect();
        assert_eq!(
            arten
                .iter()
                .filter(|a| **a == ProblemArt::PfadUngueltig)
                .count(),
            4,
            "{:?}",
            l.probleme
        );
        assert!(l.probleme.contains(&Problem {
            art: ProblemArt::ZielUngueltig,
            pfad: echt.clone()
        }));
        assert!(
            dateien(&draussen).is_empty(),
            "nichts durch den Link geschrieben"
        );
        assert!(
            dateien(&basis)
                .iter()
                .all(|d| !d.ends_with(&format!("{s}.pdf")))
        );

        // Wiederherstellen: Namen mit `..`, absolute Pfade und Links werden abgelehnt
        let neu = testordner("ziel-pfade-leer");
        let q = Quellen {
            ablage: neu.join("belege"),
            assets: neu.join("assets"),
            stamm: u.q.stamm.clone(),
        };
        for name in [
            "../kladdy.db",
            "manuell/../../x.db",
            "/etc/passwd",
            "manuell/kladdy-dev-manuell-20261013-221500.db/..",
        ] {
            assert!(
                tauri::async_runtime::block_on(aus_ziel_holen(&u.ziel, name, &neu.join("s"), &q))
                    .is_err(),
                "{name}"
            );
        }
        let manuell = w.join(DATENBANK).join("manuell");
        let link = manuell.join("kladdy-dev-manuell-20250101-000000.db");
        symlink(u.db.clone(), &link).unwrap();
        assert!(
            tauri::async_runtime::block_on(aus_ziel_holen(
                &u.ziel,
                "manuell/kladdy-dev-manuell-20250101-000000.db",
                &neu.join("s"),
                &q
            ))
            .is_err()
        );
        // symbolischer Link als Ziel selbst wird beim Einrichten aufgelöst, der Marker liegt im echten Ordner
        let echtes_ziel = basis.join("echtes-ziel");
        fs::create_dir_all(&echtes_ziel).unwrap();
        let verweis = basis.join("verweis");
        symlink(&echtes_ziel, &verweis).unwrap();
        let z = ziel_einrichten(&verweis, &u.app).unwrap();
        assert!(z.starts_with(fs::canonicalize(&echtes_ziel).unwrap()));
    }

    #[test]
    fn belegpfad_nur_nach_schema() {
        let s = "a".repeat(64);
        let gut = format!("2026/{s}.pdf");
        assert_eq!(beleg_pfad_teile(&gut, &s), Some(("2026", &gut[5..])));
        assert!(beleg_pfad_teile(&format!("2026/{s}.pdf"), &"b".repeat(64)).is_none());
        assert!(beleg_pfad_teile(&format!("26/{s}.pdf"), &s).is_none());
        assert!(beleg_pfad_teile(&format!("2026/{s}"), &s).is_none());
        assert!(beleg_pfad_teile(&format!("2026/{s}.p/f"), &s).is_none());
        assert!(beleg_pfad_teile(&format!("2026/x/{s}.pdf"), &s).is_none());
        assert!(
            beleg_pfad_teile(&format!("2026/{}.pdf", "A".repeat(64)), &"A".repeat(64)).is_none()
        );
    }

    #[test]
    fn stand_und_hinweise() {
        let mut s = Status::default();
        assert!(!heute_schon(&s, T0));
        s.letzter_erfolg = Some(Lauf {
            zeitpunkt: datenbank::utc_iso(T0 - 3600),
            ..Lauf::default()
        });
        assert!(heute_schon(&s, T0));
        assert!(!heute_schon(&s, T0 + 86_400));
        s.ziel = Some("/a".into());
        assert_eq!(status_fuer(s.clone(), "/a"), s);
        assert_eq!(
            status_fuer(s, "/b"),
            Status {
                ziel: Some("/b".into()),
                ..Status::default()
            }
        );
        let home = Path::new("/Users/test");
        assert!(in_icloud(
            &home.join(ICLOUD).join("Kladdy-Sicherung"),
            Some(home)
        ));
        assert!(!in_icloud(
            Path::new("/Volumes/STICK/Kladdy-Sicherung"),
            Some(home)
        ));
        assert!(!in_icloud(Path::new("/Volumes/STICK"), None));
        let u = umgebung("info");
        let info = ziel_info(&u.ziel, &u.app, Some(home));
        assert!(info.erreichbar && !info.icloud && info.gleicher_datentraeger);
        let weg = ziel_info(&u.ziel.join("fehlt"), &u.app, Some(home));
        assert!(!weg.erreichbar && !weg.gleicher_datentraeger);
        assert!(
            schreibfehler(Path::new("/x"), &io::Error::from_raw_os_error(28))
                .contains("kein Platz")
        );
    }

    #[test]
    fn nur_ein_lauf_zur_zeit() {
        // eigener Test für die Sperre: zweites Nehmen scheitert, nach dem Fallenlassen geht es wieder
        let erste = Sperre::nehmen();
        if erste.is_none() {
            return; // ein anderer Test hält sie gerade (Sperre ist prozessweit)
        }
        assert!(Sperre::nehmen().is_none());
        drop(erste);
        assert!(Sperre::nehmen().is_some());
    }
}

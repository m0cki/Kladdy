//! Dateien atomar ersetzen (ROADMAP I-06): Inhalt in eine eindeutige Zwischendatei im selben Ordner schreiben,
//! `sync_all`, dann per `rename` auf den Zielnamen. Leser sehen so immer die alte oder die neue Datei, nie eine halbe.
//!
//! Der Name der Zwischendatei ist je Aufruf eindeutig (Prozess-ID, Zähler, Nanosekunden) und wird mit `create_new`
//! angelegt: Zwei gleichzeitige Schreibvorgänge auf dasselbe Ziel kommen sich nicht in die Quere, der letzte gewinnt.
//! Bei einem Fehler wird die Zwischendatei entfernt.

use std::fs::{self, OpenOptions};
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

/// Zähler für eindeutige Namen der Zwischendateien.
static ZAEHLER: AtomicU64 = AtomicU64::new(0);

/// Eindeutiger Pfad einer Zwischendatei neben `ziel`: `.<name>.<pid>-<zähler>-<nanos>.tmp`.
fn zwischen_pfad(ziel: &Path) -> PathBuf {
    let name = ziel
        .file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_default();
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.subsec_nanos())
        .unwrap_or(0);
    ziel.with_file_name(format!(
        ".{name}.{}-{}-{nanos}.tmp",
        std::process::id(),
        ZAEHLER.fetch_add(1, Ordering::Relaxed)
    ))
}

/// Schreibt `inhalt` atomar nach `ziel` (der Ordner muss existieren). Eine vorhandene Datei wird ersetzt.
pub fn schreiben(ziel: &Path, inhalt: &[u8]) -> io::Result<()> {
    let zwischen = zwischen_pfad(ziel);
    let ergebnis = (|| {
        let mut datei = OpenOptions::new()
            .write(true)
            .create_new(true)
            .open(&zwischen)?;
        datei.write_all(inhalt)?;
        datei.sync_all()?;
        drop(datei);
        fs::rename(&zwischen, ziel)
    })();
    if ergebnis.is_err() {
        let _ = fs::remove_file(&zwischen);
    }
    ergebnis
}

#[cfg(test)]
mod tests {
    use super::*;

    fn testordner(name: &str) -> PathBuf {
        let p =
            std::env::temp_dir().join(format!("kladdy-test-{}-atomar-{name}", std::process::id()));
        let _ = fs::remove_dir_all(&p);
        fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn zwischennamen_eindeutig_und_im_selben_ordner() {
        let ziel = Path::new("/a/b/Kladdy-Test.pdf");
        let a = zwischen_pfad(ziel);
        let b = zwischen_pfad(ziel);
        assert_ne!(a, b);
        assert_eq!(a.parent(), ziel.parent());
        let n = a.file_name().unwrap().to_str().unwrap();
        assert!(
            n.starts_with(".Kladdy-Test.pdf.") && n.ends_with(".tmp"),
            "{n}"
        );
    }

    #[test]
    fn ersetzt_und_raeumt_auf() {
        let o = testordner("ersetzen");
        let ziel = o.join("x.txt");
        schreiben(&ziel, b"eins").unwrap();
        schreiben(&ziel, b"zwei").unwrap();
        assert_eq!(fs::read(&ziel).unwrap(), b"zwei");
        assert_eq!(fs::read_dir(&o).unwrap().count(), 1);
        // Ordner fehlt: Fehler, keine Zwischendatei
        assert!(schreiben(&o.join("fehlt").join("y.txt"), b"x").is_err());
        // Ziel ist ein Ordner: rename scheitert, Zwischendatei wird entfernt
        fs::create_dir(o.join("ordner")).unwrap();
        fs::write(o.join("ordner").join("drin"), b"x").unwrap();
        assert!(schreiben(&o.join("ordner"), b"x").is_err());
        let mut namen: Vec<_> = fs::read_dir(&o)
            .unwrap()
            .map(|e| e.unwrap().file_name().into_string().unwrap())
            .collect();
        namen.sort();
        assert_eq!(namen, ["ordner", "x.txt"]);
        let _ = fs::remove_dir_all(&o);
    }
}

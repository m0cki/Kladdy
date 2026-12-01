//! PDF-Cache für Entwürfe und Muster (ANLEITUNG §7.8): `beleg_pdf` mit `ablage` legt das PDF hier ab, `pdf_oeffnen`
//! zeigt es in der Standard-App (Vorschau ⇒ Drucken oder „Als PDF sichern“). Nie die Belegablage.
//!
//! - Ordner: `<App-Cache>/pdf/`. Namen streng geprüft (`[A-Za-z0-9][A-Za-z0-9_-]*.pdf`, höchstens 100 Zeichen), damit
//!   nichts außerhalb des Ordners landet.
//! - Ablegen atomar über `atomar::schreiben`: eindeutige Zwischendatei, `sync_all`, dann umbenennen (gleichzeitige
//!   Aufrufe mit demselben Namen überschreiben sich nicht gegenseitig halb).
//! - Öffnen ohne Shell: `/usr/bin/open <datei>`.

use std::path::{Path, PathBuf};
use std::process::Command;

use tauri::Manager;

fn name_zeichen_ok(stamm: &str) -> bool {
    let mut z = stamm.chars();
    z.next().is_some_and(|c| c.is_ascii_alphanumeric())
        && z.all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
}

/// Name im PDF-Cache: `[A-Za-z0-9][A-Za-z0-9_-]*` + `.pdf`, höchstens 100 Zeichen. Kein `/`, kein `..`.
pub fn ablage_name_pruefen(name: &str) -> Result<(), String> {
    let fehler = || format!("Ungültiger PDF-Name „{name}“.");
    if name.is_empty() || name.len() > 100 {
        return Err(fehler());
    }
    match name.split_once('.') {
        Some((stamm, "pdf")) if name_zeichen_ok(stamm) => Ok(()),
        _ => Err(fehler()),
    }
}

pub fn pdf_ordner(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_cache_dir()
        .map_err(|e| format!("Cache-Ordner nicht gefunden: {e}"))?
        .join("pdf"))
}

/// PDF atomar in den Cache legen (eindeutige Zwischendatei, dann umbenennen).
pub fn ablegen(ordner: &Path, name: &str, pdf: &[u8]) -> Result<(), String> {
    ablage_name_pruefen(name)?;
    std::fs::create_dir_all(ordner).map_err(|e| format!("PDF-Ordner anlegen: {e}"))?;
    crate::atomar::schreiben(&ordner.join(name), pdf).map_err(|e| format!("PDF speichern: {e}"))
}

/// Frontend: `invoke('pdf_oeffnen', { name })`: ein mit `ablage` gespeichertes PDF in der Standard-App öffnen.
#[tauri::command]
pub fn pdf_oeffnen(app: tauri::AppHandle, name: String) -> Result<(), String> {
    ablage_name_pruefen(&name)?;
    let datei = pdf_ordner(&app)?.join(&name);
    if !datei.is_file() {
        return Err("Das PDF gibt es nicht mehr. Bitte neu erzeugen.".into());
    }
    let status = Command::new("/usr/bin/open")
        .arg(&datei)
        .status()
        .map_err(|e| format!("Das PDF konnte nicht geöffnet werden: {e}"))?;
    if status.success() {
        Ok(())
    } else {
        Err("Das PDF konnte nicht geöffnet werden.".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn testordner(name: &str) -> PathBuf {
        let p = std::env::temp_dir().join(format!(
            "kladdy-test-{}-pdfcache-{name}",
            std::process::id()
        ));
        let _ = std::fs::remove_dir_all(&p);
        std::fs::create_dir_all(&p).unwrap();
        p
    }

    #[test]
    fn ablage_namen() {
        assert_eq!(ablage_name_pruefen("Kladdy-Entwurf-Rechnung.pdf"), Ok(()));
        assert_eq!(ablage_name_pruefen("Kladdy-Blanko-Quittung.pdf"), Ok(()));
        for schlecht in [
            "",
            "../a.pdf",
            "a/b.pdf",
            "a.txt",
            "a b.pdf",
            ".pdf",
            "-a.pdf",
            "a.pdf.pdf",
            "a",
            "lögo.pdf",
            "a\0.pdf",
            &format!("{}.pdf", "a".repeat(97)),
        ] {
            assert!(ablage_name_pruefen(schlecht).is_err(), "{schlecht:?}");
        }
    }

    #[test]
    fn ablegen_atomar_und_geprueft() {
        let o = testordner("ablage");
        let ziel = o.join("pdf");
        ablegen(&ziel, "Kladdy-Test.pdf", b"%PDF-1").unwrap();
        assert_eq!(
            std::fs::read(ziel.join("Kladdy-Test.pdf")).unwrap(),
            b"%PDF-1"
        );
        ablegen(&ziel, "Kladdy-Test.pdf", b"%PDF-2").unwrap();
        assert_eq!(
            std::fs::read(ziel.join("Kladdy-Test.pdf")).unwrap(),
            b"%PDF-2"
        );
        assert!(ablegen(&ziel, "../boese.pdf", b"x").is_err());
        assert_eq!(std::fs::read_dir(&ziel).unwrap().count(), 1);
        let _ = std::fs::remove_dir_all(&o);
    }

    /// ROADMAP I-06: gleichzeitige `ablegen` für denselben Namen überschreiben sich nicht halb; am Ende liegt genau
    /// eine vollständige Fassung da, keine Zwischendatei bleibt übrig.
    #[test]
    fn ablegen_gleichzeitig_gleicher_name() {
        const NAME: &str = "Kladdy-Entwurf-Rechnung.pdf";
        const N: u8 = 12;
        let o = testordner("gleichzeitig");
        let ziel = o.join("pdf");
        let fassungen: Vec<Vec<u8>> = (0..N)
            .map(|i| {
                let mut v = b"%PDF-1.7\n".to_vec();
                v.extend(std::iter::repeat_n(b'a' + i, 512 * 1024));
                v.extend_from_slice(b"\n%%EOF\n");
                v
            })
            .collect();
        let vollstaendig = |da: &[u8]| fassungen.iter().any(|f| f == da);
        for _runde in 0..20 {
            let start = std::sync::Barrier::new(usize::from(N));
            std::thread::scope(|s| {
                let griffe: Vec<_> = fassungen
                    .iter()
                    .map(|pdf| {
                        let (ziel, start) = (&ziel, &start);
                        s.spawn(move || {
                            start.wait();
                            ablegen(ziel, NAME, pdf)
                        })
                    })
                    .collect();
                // währenddessen lesen: wenn die Datei da ist, dann vollständig
                for _ in 0..50 {
                    if let Ok(da) = std::fs::read(ziel.join(NAME)) {
                        assert!(
                            vollstaendig(&da),
                            "halbe Datei gelesen ({} Bytes)",
                            da.len()
                        );
                    }
                }
                for g in griffe {
                    assert_eq!(g.join().unwrap(), Ok(()));
                }
            });
            let da = std::fs::read(ziel.join(NAME)).unwrap();
            assert!(
                vollstaendig(&da),
                "keine vollständige Fassung ({} Bytes)",
                da.len()
            );
            let namen: Vec<_> = std::fs::read_dir(&ziel)
                .unwrap()
                .map(|e| e.unwrap().file_name())
                .collect();
            assert_eq!(namen, [NAME]);
        }
        let _ = std::fs::remove_dir_all(&o);
    }
}

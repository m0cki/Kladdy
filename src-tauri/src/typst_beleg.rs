//! Belege als PDF und als Vorschau (SVG je Seite) mit Typst im Prozess (ANLEITUNG §7.7, Typst-Umstieg Phase 1,
//! Entscheidung vom 30.11.2026).
//!
//! - Kein Sidecar, kein Netz, keine Pakete: Typst ist als Bibliothek eingebunden (typst-as-lib ohne Features).
//! - Schriften fest im Programm (TeX Gyre Heros, `schriften/`); Systemschriften werden nie gelesen.
//! - Die Vorlagen (`typst/*.typ`) sind fest im Programm und enthalten keine Belegdaten. Der Druckauftrag kommt als
//!   JSON-Bytes in `sys.inputs.daten`, Logo und GiroCode als Bild-Bytes. Die Vorlagen setzen jeden Wert nur als Text
//!   (`txt` in kladdy.typ): kein Escaping nötig, ein Wert kann nie Markup oder Code werden.
//! - Der Druckauftrag wird hier geprüft (Art, Design, Farbe, Größen, Bildformate) und vollständig neu serialisiert;
//!   die Vorlagen sehen also immer alle Felder mit dem richtigen Typ.
//!
//! Das Frontend nutzt in Phase 1 weiter LaTeX; diese Befehle sind registriert, aber noch nicht angebunden.

use std::sync::LazyLock;

use serde::{Deserialize, Serialize};
use serde_json::Value;
use typst::foundations::{Bytes, Dict, IntoValue, Smart};
use typst_as_lib::TypstEngine;
use typst_layout::PagedDocument;
use typst_pdf::{PdfOptions, PdfStandard, PdfStandards};
use typst_svg::SvgOptions;

/* ---------- Druckauftrag (Gegenstück: src/lib/typst/druck.ts) ---------- */

/// Version des Datenvertrags; ändert sich, wenn Felder wegfallen oder ihre Bedeutung wechseln.
pub const VERSION: u32 = 1;

pub const ARTEN: &[&str] = &["rechnung", "quittung", "angebot", "eigenbeleg"];
pub const DESIGNS: &[&str] = &["klassisch", "formular"];
const ZAHLUNGSWEGE: &[&str] = &["", "bar", "bank", "paypal"];

const MAX_POSITIONEN: usize = 500;
const MAX_TEXT: usize = 5_000;
const MAX_LOGO: usize = 5 * 1024 * 1024;
const MAX_GIROCODE: usize = 512 * 1024;
const GIROCODE_MM: std::ops::RangeInclusive<u32> = 18..=45;

/// Ein Beleg zum Drucken: fertig formatierte Texte (Beträge, Datum, Nummern in de-DE, echtes Minuszeichen), damit
/// die Vorlagen nichts rechnen oder formatieren. Geld wird nur im Frontend in Integer-Cent gerechnet.
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct BelegDruck {
    pub version: u32,
    /// rechnung | quittung | angebot | eigenbeleg
    pub art: String,
    /// klassisch (jede Art) | formular (nur Quittung)
    pub design: String,
    /// Entwurf: Wasserzeichen ENTWURF, statt Nummer ein graues „Entwurf“
    #[serde(default)]
    pub entwurf: bool,
    /// Der Beleg wurde storniert: Wasserzeichen STORNIERT
    #[serde(default)]
    pub storniert: bool,
    pub gestaltung: Gestaltung,
    pub dokument: Dokument,
    /// Firmenlogo (PNG oder JPEG), nur gedruckt mit `gestaltung.logo`
    #[serde(default, skip_serializing)]
    pub logo: Option<Vec<u8>>,
    /// GiroCode als PNG (src/lib/girocode/png.ts), nur auf offenen Rechnungen mit `gestaltung.girocode`
    #[serde(default, skip_serializing)]
    pub girocode: Option<Vec<u8>>,
}

/// Die wenigen Einstellungen der festen Designs (Phase 2: je Art ein Design, Logo an/aus, Akzentfarbe, Texte).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Gestaltung {
    /// '#rrggbb', schon für den Druck abgedunkelt (belegAkzent)
    pub akzent: String,
    #[serde(default)]
    pub logo: bool,
    #[serde(default)]
    pub girocode: bool,
    /// Kantenlänge des GiroCodes in mm (18 bis 45)
    #[serde(default = "girocode_mm_standard")]
    pub girocode_mm: u32,
    #[serde(default)]
    pub einleitung: String,
    #[serde(default)]
    pub schlusstext: String,
    /// eigene Zeile unter der Fußzeile (A4)
    #[serde(default)]
    pub fusszeile: String,
}

const fn girocode_mm_standard() -> u32 {
    28
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Dokument {
    /// „Rechnung“, „Stornorechnung“, „Quittung“ …
    pub titel: String,
    /// leer: Entwurf oder ohne Nummer ausgestellt
    pub nummer: String,
    /// Beschriftung der Nummer in den Belegdaten („Rechnungsnr.“)
    pub nummer_label: String,
    pub datum: String,
    /// Belegdatum 'YYYY-MM-DD' (Dokumentdatum im PDF, PDF/A verlangt eins)
    pub datum_iso: String,
    pub leistung: String,
    pub leistung_label: String,
    /// Rechnung: zahlbar bis, Angebot: gültig bis
    pub faellig: String,
    pub betreff: String,
    /// Stornobeleg: keine Zahlungsaufforderung
    pub storno: bool,
    pub firma: Firma,
    pub kunde: Kunde,
    pub positionen: Vec<Position>,
    pub summen: Summen,
    pub betrag_in_worten: String,
    /// § 19 UStG o. ä.; leer = kein Hinweis
    pub steuerhinweis: String,
    pub zahlung: Zahlung,
    /// bar | bank | paypal | leer (Ankreuzfelder im Formular)
    pub zahlungsweg: String,
    pub zahlungsweg_text: String,
    pub quittung: QuittungAngaben,
    pub eigenbeleg: EigenbelegAngaben,
    pub unterschrift: Unterschrift,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Firma {
    pub name: String,
    pub inhaber: String,
    pub strasse: String,
    pub plz: String,
    pub ort: String,
    pub email: String,
    pub telefon: String,
    pub web: String,
    pub steuernummer: String,
    pub ust_idnr: String,
    pub bank: String,
    /// in Vierergruppen
    pub iban: String,
    pub bic: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Kunde {
    pub name: String,
    /// Name, wie er in der Anschrift steht (mit Firma/Ansprechpartner)
    pub anzeige: String,
    pub zusatz: String,
    pub strasse: String,
    /// „PLZ Ort“
    pub ort: String,
    /// „K-0012“
    pub nummer: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Position {
    pub beschreibung: String,
    pub menge: String,
    pub einheit: String,
    pub einzelpreis: String,
    pub gesamt: String,
    /// Steuersatz („19 %“) bei Regelbesteuerung; leer = keine USt-Spalte
    pub ust: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Summen {
    /// Zeilen über dem Gesamtbetrag (Regelbesteuerung: Netto, USt 19 % …)
    pub zeilen: Vec<SummenZeile>,
    pub gesamt: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct SummenZeile {
    pub label: String,
    pub betrag: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Zahlung {
    /// Rechnung bei Ausstellung schon bezahlt: dieser Satz statt Zahlungsaufforderung
    pub quittiert: String,
    pub verwendungszweck: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct QuittungAngaben {
    pub fuer: String,
    pub buchung_nr: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct EigenbelegAngaben {
    pub untertitel: String,
    pub grund: String,
    pub gebucht_als: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Unterschrift {
    /// vorausgefüllt links über der Linie („Musterstadt, 30.11.2026“)
    pub ort_datum: String,
}

/* ---------- Prüfen ---------- */

fn ist_farbe(s: &str) -> bool {
    s.len() == 7 && s.starts_with('#') && s[1..].chars().all(|c| c.is_ascii_hexdigit())
}

/// Gültiges Datum 'YYYY-MM-DD' (Jahr 1900 bis 9999).
fn ist_datum(s: &str) -> bool {
    let b = s.as_bytes();
    if b.len() != 10 || b[4] != b'-' || b[7] != b'-' {
        return false;
    }
    let zahl = |r: std::ops::Range<usize>| {
        s.get(r)
            .filter(|t| t.bytes().all(|c| c.is_ascii_digit()))
            .and_then(|t| t.parse::<u32>().ok())
    };
    let (Some(j), Some(m), Some(t)) = (zahl(0..4), zahl(5..7), zahl(8..10)) else {
        return false;
    };
    let schalt = (j % 4 == 0 && j % 100 != 0) || j % 400 == 0;
    let tage = match m {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        2 if schalt => 29,
        2 => 28,
        _ => return false,
    };
    (1900..=9999).contains(&j) && (1..=tage).contains(&t)
}

fn ist_png(b: &[u8]) -> bool {
    b.starts_with(b"\x89PNG\r\n\x1a\n")
}

fn ist_jpeg(b: &[u8]) -> bool {
    b.starts_with(&[0xFF, 0xD8, 0xFF])
}

/// Längste Zeichenkette im Auftrag (in Zeichen), für die Größengrenze.
fn laengster_text(v: &Value) -> usize {
    match v {
        Value::String(s) => s.chars().count(),
        Value::Array(a) => a.iter().map(laengster_text).max().unwrap_or(0),
        Value::Object(o) => o.values().map(laengster_text).max().unwrap_or(0),
        _ => 0,
    }
}

/// Steuerzeichen entfernen (außer Zeilenwechsel; Tabulator wird Leerzeichen, CRLF wird LF). Ändert nur den Druck,
/// nie gespeicherte Daten.
fn bereinigen(v: &mut Value) {
    match v {
        Value::String(s) => {
            if s.chars().any(|c| c.is_control() && c != '\n') {
                *s = s
                    .replace("\r\n", "\n")
                    .chars()
                    .filter_map(|c| match c {
                        '\n' => Some('\n'),
                        '\t' | '\r' => Some(' '),
                        c if c.is_control() => None,
                        c => Some(c),
                    })
                    .collect();
            }
        }
        Value::Array(a) => a.iter_mut().for_each(bereinigen),
        Value::Object(o) => o.values_mut().for_each(bereinigen),
        _ => {}
    }
}

/// Auftrag prüfen; Fehler als Satz für die Oberfläche.
pub fn pruefen(d: &BelegDruck) -> Result<(), String> {
    if d.version != VERSION {
        return Err(format!(
            "Der Druckauftrag hat die Version {}, erwartet ist {VERSION}. Bitte Kladdy neu starten.",
            d.version
        ));
    }
    if !ARTEN.contains(&d.art.as_str()) {
        return Err(format!("Unbekannte Belegart „{}“.", d.art));
    }
    if !DESIGNS.contains(&d.design.as_str()) || (d.design == "formular" && d.art != "quittung") {
        return Err(format!(
            "Das Design „{}“ gibt es für die Belegart „{}“ nicht.",
            d.design, d.art
        ));
    }
    if !ist_datum(&d.dokument.datum_iso) {
        return Err(format!(
            "Das Belegdatum „{}“ ist kein gültiges Datum (JJJJ-MM-TT).",
            d.dokument.datum_iso
        ));
    }
    if !ist_farbe(&d.gestaltung.akzent) {
        return Err(format!(
            "Die Akzentfarbe „{}“ ist keine Farbe im Format #rrggbb.",
            d.gestaltung.akzent
        ));
    }
    if !GIROCODE_MM.contains(&d.gestaltung.girocode_mm) {
        return Err(format!(
            "Der GiroCode muss zwischen {} und {} mm groß sein.",
            GIROCODE_MM.start(),
            GIROCODE_MM.end()
        ));
    }
    if !ZAHLUNGSWEGE.contains(&d.dokument.zahlungsweg.as_str()) {
        return Err(format!(
            "Unbekannter Zahlungsweg „{}“.",
            d.dokument.zahlungsweg
        ));
    }
    if d.dokument.positionen.len() > MAX_POSITIONEN {
        return Err(format!(
            "Der Beleg hat {} Positionen, gedruckt werden höchstens {MAX_POSITIONEN}.",
            d.dokument.positionen.len()
        ));
    }
    if let Some(logo) = &d.logo {
        if logo.len() > MAX_LOGO {
            return Err("Das Logo ist zu groß (höchstens 5 MB).".into());
        }
        if !ist_png(logo) && !ist_jpeg(logo) {
            return Err("Das Logo ist kein PNG- oder JPEG-Bild.".into());
        }
    }
    if let Some(code) = &d.girocode
        && (code.len() > MAX_GIROCODE || !ist_png(code))
    {
        return Err("Der GiroCode ist kein gültiges PNG-Bild.".into());
    }
    Ok(())
}

/// Auftrag geprüft und bereinigt als JSON-Bytes für `sys.inputs.daten`.
fn daten_json(d: &BelegDruck) -> Result<Vec<u8>, String> {
    let mut v = serde_json::to_value(d).map_err(|e| format!("Druckauftrag nicht lesbar: {e}"))?;
    if laengster_text(&v) > MAX_TEXT {
        return Err(format!(
            "Ein Text im Beleg ist länger als {MAX_TEXT} Zeichen und kann nicht gedruckt werden."
        ));
    }
    bereinigen(&mut v);
    serde_json::to_vec(&v).map_err(|e| format!("Druckauftrag nicht lesbar: {e}"))
}

/* ---------- Typst ---------- */

static SCHRIFTEN: [&[u8]; 4] = [
    include_bytes!("../schriften/texgyreheros-regular.otf"),
    include_bytes!("../schriften/texgyreheros-bold.otf"),
    include_bytes!("../schriften/texgyreheros-italic.otf"),
    include_bytes!("../schriften/texgyreheros-bolditalic.otf"),
];

static VORLAGEN: [(&str, &str); 5] = [
    ("main.typ", include_str!("../typst/main.typ")),
    ("kladdy.typ", include_str!("../typst/kladdy.typ")),
    (
        "klassisch-a4.typ",
        include_str!("../typst/klassisch-a4.typ"),
    ),
    (
        "klassisch-a5.typ",
        include_str!("../typst/klassisch-a5.typ"),
    ),
    ("formular.typ", include_str!("../typst/formular.typ")),
];

/// Eine Engine für die ganze Laufzeit (Schriften und Vorlagen nur einmal laden). Der Zwischenspeicher von Typst
/// (comemo) behält Ergebnisse 10 Durchläufe lang: die Vorschau beim Tippen setzt dann nur das Geänderte neu.
static ENGINE: LazyLock<TypstEngine> = LazyLock::new(|| {
    TypstEngine::builder()
        .fonts(SCHRIFTEN)
        .with_static_source_file_resolver(VORLAGEN)
        .comemo_evict_max_age(Some(10))
        .build()
});

/// Beleg setzen (Seiten im Speicher).
pub fn setzen(d: &BelegDruck) -> Result<PagedDocument, String> {
    pruefen(d)?;
    let json = daten_json(d)?;
    let mut inputs = Dict::new();
    inputs.insert("daten".into(), Bytes::new(json).into_value());
    if let Some(logo) = &d.logo {
        inputs.insert("logo".into(), Bytes::new(logo.clone()).into_value());
    }
    if let Some(code) = &d.girocode {
        inputs.insert("girocode".into(), Bytes::new(code.clone()).into_value());
    }
    ENGINE
        .compile_with_input::<_, _, PagedDocument>("main.typ", inputs)
        .output
        .map_err(|e| {
            let bild = d.logo.is_some() || d.girocode.is_some();
            let hinweis = if bild {
                " Prüfe auch Logo und GiroCode."
            } else {
                ""
            };
            format!("Der Beleg konnte nicht gesetzt werden.{hinweis} (Typst: {e})")
        })
}

/// PDF (PDF/A-3b, mit Tags, ohne Zeitstempel: gleicher Auftrag ⇒ gleiche Bytes).
pub fn pdf_erzeugen(d: &BelegDruck) -> Result<Vec<u8>, String> {
    let doc = setzen(d)?;
    let standards = PdfStandards::new(&[PdfStandard::A_3b])
        .map_err(|e| format!("PDF-Einstellungen ungültig: {}", e.message()))?;
    let optionen = PdfOptions {
        ident: Smart::Auto,
        creator: Smart::Custom(Some("Kladdy".into())),
        timestamp: None,
        page_ranges: None,
        standards,
        tagged: true,
        pretty: false,
    };
    typst_pdf::pdf(&doc, &optionen).map_err(|fehler| {
        let text: Vec<String> = fehler.iter().map(|f| f.message.to_string()).collect();
        format!(
            "Das PDF konnte nicht geschrieben werden: {}",
            text.join("; ")
        )
    })
}

/// Vorschau: eine SVG je Seite.
pub fn svg_seiten(d: &BelegDruck) -> Result<Vec<String>, String> {
    let doc = setzen(d)?;
    let optionen = SvgOptions {
        render_bleed: false,
        pretty: false,
    };
    Ok(doc
        .pages()
        .iter()
        .map(|seite| typst_svg::svg(seite, &optionen))
        .collect())
}

/* ---------- Befehle ---------- */

/// Frontend: `invoke('beleg_pdf', { druck })` ⇒ PDF als ArrayBuffer, Fehler als Satz.
#[tauri::command]
pub async fn beleg_pdf(druck: BelegDruck) -> Result<tauri::ipc::Response, String> {
    let pdf = tauri::async_runtime::spawn_blocking(move || pdf_erzeugen(&druck))
        .await
        .map_err(|e| format!("PDF-Satz abgebrochen: {e}"))??;
    Ok(tauri::ipc::Response::new(pdf))
}

/// Frontend: `invoke('beleg_vorschau', { druck })` ⇒ SVG je Seite.
#[tauri::command]
pub async fn beleg_vorschau(druck: BelegDruck) -> Result<Vec<String>, String> {
    tauri::async_runtime::spawn_blocking(move || svg_seiten(&druck))
        .await
        .map_err(|e| format!("Vorschau abgebrochen: {e}"))?
}

#[cfg(test)]
mod tests;

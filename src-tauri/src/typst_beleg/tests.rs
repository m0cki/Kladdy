//! Tests des Typst-Satzes: jede Art × Design, Kleinunternehmer und Regelbesteuerung, mit und ohne Logo/GiroCode,
//! Entwurf und ausgestellt, 1 und 60 Positionen, feindliche Eingaben (werden wörtlich gedruckt), Fehler.

use super::*;
use std::collections::BTreeSet;
use std::time::Instant;
use typst::layout::{Frame, FrameItem};

const HINWEIS_19: &str = "Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung gemäß § 19 UStG.";

/* ---------- kleine PNG-Bilder für Logo und GiroCode (unkomprimiert, ohne zusätzliche Abhängigkeit) ---------- */

fn crc32(daten: &[u8]) -> u32 {
    let mut crc = 0xFFFF_FFFFu32;
    for &b in daten {
        crc ^= u32::from(b);
        for _ in 0..8 {
            crc = if crc & 1 == 1 {
                (crc >> 1) ^ 0xEDB8_8320
            } else {
                crc >> 1
            };
        }
    }
    !crc
}

fn adler32(daten: &[u8]) -> u32 {
    let (mut a, mut b) = (1u32, 0u32);
    for &x in daten {
        a = (a + u32::from(x)) % 65521;
        b = (b + a) % 65521;
    }
    (b << 16) | a
}

/// PNG (8 Bit, Graustufen oder RGB) aus Zeilen; zlib mit „stored“-Blöcken.
fn png(breite: u32, hoehe: u32, rgb: bool, pixel: impl Fn(u32, u32) -> [u8; 3]) -> Vec<u8> {
    let mut roh = Vec::new();
    for y in 0..hoehe {
        roh.push(0);
        for x in 0..breite {
            let p = pixel(x, y);
            if rgb {
                roh.extend_from_slice(&p);
            } else {
                roh.push(p[0]);
            }
        }
    }
    let mut z = vec![0x78, 0x01];
    let bloecke: Vec<&[u8]> = roh.chunks(65_535).collect();
    for (i, block) in bloecke.iter().enumerate() {
        z.push(u8::from(i + 1 == bloecke.len()));
        let n = block.len() as u16;
        z.extend_from_slice(&n.to_le_bytes());
        z.extend_from_slice(&(!n).to_le_bytes());
        z.extend_from_slice(block);
    }
    z.extend_from_slice(&adler32(&roh).to_be_bytes());
    let mut ihdr = Vec::new();
    ihdr.extend_from_slice(&breite.to_be_bytes());
    ihdr.extend_from_slice(&hoehe.to_be_bytes());
    ihdr.extend_from_slice(&[8, if rgb { 2 } else { 0 }, 0, 0, 0]);
    let mut out = b"\x89PNG\r\n\x1a\n".to_vec();
    for (art, daten) in [(&b"IHDR"[..], &ihdr[..]), (b"IDAT", &z), (b"IEND", &[])] {
        out.extend_from_slice(&(daten.len() as u32).to_be_bytes());
        let mut c = art.to_vec();
        c.extend_from_slice(daten);
        out.extend_from_slice(&c);
        out.extend_from_slice(&crc32(&c).to_be_bytes());
    }
    out
}

/// Muster wie ein QR-Code (33 Module, Ruhezone), schwarz-weiß.
fn girocode_png() -> Vec<u8> {
    png(41, 41, false, |x, y| {
        let innen = (4..37).contains(&x) && (4..37).contains(&y);
        let dunkel = innen && ((x * 7 + y * 13) % 5 < 2 || x == 4 || y == 4);
        if dunkel { [0; 3] } else { [255; 3] }
    })
}

/// Breites Logo 240 × 80 Pixel mit Farbverlauf.
fn logo_png() -> Vec<u8> {
    png(240, 80, true, |x, y| [(x % 256) as u8, (y * 3) as u8, 160])
}

/* ---------- Musterbeleg (Werte wie BEISPIEL_FIRMA in src/lib/vorlagen/beispiel.ts) ---------- */

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Steuer {
    Klein,
    Regel,
}

fn firma() -> Firma {
    Firma {
        name: "Mustermann Haus- & Gartenservice".into(),
        inhaber: "Max Mustermann".into(),
        strasse: "Lindenweg 12".into(),
        plz: "12345".into(),
        ort: "Musterstadt".into(),
        email: "info@mustermann-garten.de".into(),
        telefon: "0123 456789".into(),
        web: "www.mustermann-garten.de".into(),
        steuernummer: "12/345/67890".into(),
        ust_idnr: String::new(),
        bank: "Commerzbank".into(),
        iban: "DE89 3704 0044 0532 0130 00".into(),
        bic: "COBADEFFXXX".into(),
    }
}

fn kunde() -> Kunde {
    Kunde {
        name: "Erika Beispiel".into(),
        anzeige: "Erika Beispiel".into(),
        zusatz: String::new(),
        strasse: "Gartenstraße 5".into(),
        ort: "12345 Musterstadt".into(),
        nummer: "K-0012".into(),
    }
}

fn position(i: usize, steuer: Steuer) -> Position {
    Position {
        beschreibung: format!("Heckenschnitt Abschnitt {i}, inklusive Abfuhr des Schnittguts"),
        menge: "3".into(),
        einheit: "Std.".into(),
        einzelpreis: "45,00 €".into(),
        gesamt: "135,00 €".into(),
        ust: if steuer == Steuer::Regel {
            "19 %".into()
        } else {
            String::new()
        },
    }
}

fn muster(art: &str, design: &str, steuer: Steuer, positionen: usize) -> BelegDruck {
    let (titel, nummer, label) = match art {
        "rechnung" => ("Rechnung", "RE-2026-014", "Rechnungsnr."),
        "angebot" => ("Angebot", "AN-2026-003", "Angebotsnr."),
        "quittung" => ("Quittung", "Q-2026-007", "Quittungsnr."),
        _ => ("Eigenbeleg", "EB-2026-002", "Belegnr."),
    };
    let summe_cent = 13_500 * positionen as i64;
    let euro = |cent: i64| {
        let e = cent / 100;
        let mut s = e.to_string();
        let mut i = s.len() as i64 - 3;
        while i > 0 {
            s.insert(i as usize, '.');
            i -= 3;
        }
        format!("{s},{:02} €", cent % 100)
    };
    let summen = if steuer == Steuer::Regel {
        let ust = summe_cent * 19 / 100;
        Summen {
            zeilen: vec![
                SummenZeile {
                    label: "Nettobetrag".into(),
                    betrag: euro(summe_cent),
                },
                SummenZeile {
                    label: "Umsatzsteuer 19 %".into(),
                    betrag: euro(ust),
                },
            ],
            gesamt: euro(summe_cent + ust),
        }
    } else {
        Summen {
            zeilen: vec![],
            gesamt: euro(summe_cent),
        }
    };
    let mut firma = firma();
    if steuer == Steuer::Regel {
        firma.ust_idnr = "DE123456789".into();
    }
    BelegDruck {
        version: VERSION,
        art: art.into(),
        design: design.into(),
        entwurf: false,
        storniert: false,
        gestaltung: Gestaltung {
            akzent: "#1f5c4a".into(),
            logo: false,
            girocode: false,
            girocode_mm: 28,
            einleitung: "vielen Dank für Ihren Auftrag. Wir berechnen Ihnen folgende Leistungen:"
                .into(),
            schlusstext: "Bei Fragen erreichen Sie uns unter 0123 456789.".into(),
            fusszeile: String::new(),
        },
        dokument: Dokument {
            titel: titel.into(),
            nummer: nummer.into(),
            nummer_label: label.into(),
            datum: "30.11.2026".into(),
            datum_iso: "2026-11-30".into(),
            leistung: "24.11.2026".into(),
            leistung_label: "Leistungsdatum".into(),
            faellig: if art == "rechnung" || art == "angebot" {
                "14.12.2026".into()
            } else {
                String::new()
            },
            betreff: "Gartenpflege November".into(),
            storno: false,
            firma,
            kunde: kunde(),
            positionen: (1..=positionen).map(|i| position(i, steuer)).collect(),
            summen,
            betrag_in_worten: "einhundertfünfunddreißig Euro".into(),
            steuerhinweis: if steuer == Steuer::Klein {
                HINWEIS_19.into()
            } else {
                String::new()
            },
            zahlung: Zahlung {
                quittiert: String::new(),
                verwendungszweck: nummer.into(),
            },
            zahlungsweg: "bar".into(),
            zahlungsweg_text: "Bar".into(),
            quittung: QuittungAngaben {
                fuer: "Heckenschnitt Abschnitt 1, inklusive Abfuhr des Schnittguts".into(),
                buchung_nr: "B-2026-0042".into(),
            },
            eigenbeleg: EigenbelegAngaben {
                untertitel: "Ersatzbeleg für eine Betriebsausgabe ohne Originalbeleg".into(),
                grund: "Originalbeleg verloren".into(),
                gebucht_als: "Ausgabe B-2026-0043 · Arbeitsmittel".into(),
            },
            unterschrift: Unterschrift {
                ort_datum: "Musterstadt, 30.11.2026".into(),
            },
        },
        logo: None,
        girocode: None,
    }
}

fn entwurf(mut d: BelegDruck) -> BelegDruck {
    d.entwurf = true;
    d.dokument.nummer = String::new();
    d.dokument.zahlung.verwendungszweck = String::new();
    d
}

/// Alle Kombinationen Art × Design.
const KOMBINATIONEN: &[(&str, &str)] = &[
    ("rechnung", "klassisch"),
    ("angebot", "klassisch"),
    ("quittung", "klassisch"),
    ("quittung", "formular"),
    ("eigenbeleg", "klassisch"),
];

/* ---------- Auswerten ---------- */

#[derive(Default)]
struct Inhalt {
    text: String,
    schriften: BTreeSet<String>,
    bilder: usize,
    /// Glyphen ohne Zeichen in der Schrift (.notdef)
    fehlende_glyphen: usize,
}

fn sammeln(frame: &Frame, inhalt: &mut Inhalt) {
    for (_, item) in frame.items() {
        match item {
            FrameItem::Group(g) => sammeln(&g.frame, inhalt),
            FrameItem::Text(t) => {
                inhalt.text.push_str(&t.text);
                inhalt.text.push(' ');
                inhalt.schriften.insert(t.font.font().info().family.clone());
                inhalt.fehlende_glyphen += t.glyphs.iter().filter(|g| g.id == 0).count();
            }
            FrameItem::Image(..) => inhalt.bilder += 1,
            _ => {}
        }
    }
}

fn seiten_inhalt(doc: &PagedDocument) -> Vec<Inhalt> {
    doc.pages()
        .iter()
        .map(|s| {
            let mut i = Inhalt::default();
            sammeln(&s.frame, &mut i);
            i
        })
        .collect()
}

/// Ohne Leerraum und unsichtbare Umbruchstellen: Zeilenumbrüche und Tabellenzellen spielen keine Rolle.
fn kompakt(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_whitespace() && *c != '\u{200B}' && *c != '\u{00AD}')
        .collect()
}

fn gesamt_text(doc: &PagedDocument) -> String {
    seiten_inhalt(doc)
        .iter()
        .map(|i| i.text.as_str())
        .collect::<Vec<_>>()
        .join(" ")
}

#[track_caller]
fn enthaelt(text: &str, teil: &str) {
    assert!(
        kompakt(text).contains(&kompakt(teil)),
        "„{teil}“ fehlt im Text:\n{text}"
    );
}

#[track_caller]
fn fehlt(text: &str, teil: &str) {
    assert!(
        !kompakt(text).contains(&kompakt(teil)),
        "„{teil}“ sollte nicht im Text stehen:\n{text}"
    );
}

/// Setzen, PDF schreiben und Grundsätzliches prüfen: gültiges PDF, nur Heros, keine fehlenden Glyphen, keine Warnungen.
#[track_caller]
fn pruefe(d: &BelegDruck) -> (PagedDocument, Vec<u8>) {
    pruefen(d).expect("Auftrag gültig");
    let json = daten_json(d).unwrap();
    let mut inputs = Dict::new();
    inputs.insert("daten".into(), Bytes::new(json).into_value());
    if let Some(l) = &d.logo {
        inputs.insert("logo".into(), Bytes::new(l.clone()).into_value());
    }
    if let Some(g) = &d.girocode {
        inputs.insert("girocode".into(), Bytes::new(g.clone()).into_value());
    }
    let warned = ENGINE.compile_with_input::<_, _, PagedDocument>("main.typ", inputs);
    let meldungen: Vec<String> = warned
        .warnings
        .iter()
        .map(|w| w.message.to_string())
        .collect();
    assert!(meldungen.is_empty(), "Typst-Warnungen: {meldungen:?}");
    let doc = warned.output.unwrap_or_else(|e| panic!("Satzfehler: {e}"));
    let pdf = pdf_erzeugen(d).unwrap_or_else(|e| panic!("{e}"));
    assert!(pdf.starts_with(b"%PDF-"), "kein PDF");
    assert!(pdf.windows(5).any(|w| w == b"%%EOF"), "PDF ohne Ende");
    for (n, s) in seiten_inhalt(&doc).iter().enumerate() {
        assert_eq!(
            s.fehlende_glyphen,
            0,
            "Seite {}: Zeichen fehlen in der Schrift",
            n + 1
        );
        for schrift in &s.schriften {
            assert_eq!(
                schrift,
                "TeX Gyre Heros",
                "fremde Schrift auf Seite {}",
                n + 1
            );
        }
    }
    (doc, pdf)
}

/* ---------- Arten × Designs ---------- */

#[test]
fn alle_arten_und_designs() {
    for &(art, design) in KOMBINATIONEN {
        for steuer in [Steuer::Klein, Steuer::Regel] {
            for ist_entwurf in [false, true] {
                let mut d = muster(art, design, steuer, 1);
                if ist_entwurf {
                    d = entwurf(d);
                }
                let (doc, _) = pruefe(&d);
                let fall = format!("{art}/{design}/{steuer:?}/Entwurf {ist_entwurf}");
                assert_eq!(doc.pages().len(), 1, "{fall}: Seitenzahl");
                let t = gesamt_text(&doc);
                enthaelt(&t, "Mustermann");
                enthaelt(&t, &d.dokument.summen.gesamt);
                if ist_entwurf {
                    enthaelt(&t, "ENTWURF");
                    enthaelt(&t, "Entwurf");
                    fehlt(&t, "RE-2026-014");
                } else {
                    fehlt(&t, "ENTWURF");
                    enthaelt(&t, &muster(art, design, steuer, 1).dokument.nummer);
                }
                // der Eigenbeleg ist keine Rechnung und hat keinen Steuerhinweis
                match steuer {
                    Steuer::Klein if art != "eigenbeleg" => enthaelt(&t, HINWEIS_19),
                    _ => fehlt(&t, "Kleinunternehmer"),
                }
                fehlt(&t, "Seite 1 von");
                match (art, design) {
                    ("rechnung", _) => {
                        for s in [
                            "Rechnung",
                            "Rechnungsnr.",
                            "Leistungsdatum",
                            "Gesamtbetrag",
                            "Bankverbindung",
                            "DE89 3704 0044 0532 0130 00",
                            "Bitte überweisen Sie",
                            "Erika Beispiel",
                            "Gartenstraße 5",
                            "Kunden-Nr.",
                            "K-0012",
                            "Steuernummer",
                            "Mit freundlichen Grüßen",
                        ] {
                            enthaelt(&t, s);
                        }
                        if steuer == Steuer::Regel {
                            enthaelt(&t, "Umsatzsteuer 19 %");
                            enthaelt(&t, "USt-IdNr.");
                            enthaelt(&t, "USt");
                        }
                    }
                    ("angebot", _) => {
                        for s in [
                            "Angebot",
                            "Angebotssumme",
                            "Gültig bis",
                            "Dieses Angebot ist gültig bis zum 14.12.2026.",
                        ] {
                            enthaelt(&t, s);
                        }
                        fehlt(&t, "Bankverbindung");
                    }
                    ("quittung", "formular") => {
                        for s in [
                            "MUSTERMANN HAUS- & GARTENSERVICE",
                            "QUITTUNG",
                            "Datum:",
                            "Nr.:",
                            "Erhalten von:",
                            "Für:",
                            "Zahlungsart:",
                            "Bar",
                            "Überweisung",
                            "PayPal",
                            "Gesamtbetrag:",
                            "Unterschrift:",
                            "Inh. Max Mustermann",
                            "Steuernr. 12/345/67890",
                        ] {
                            enthaelt(&t, s);
                        }
                    }
                    ("quittung", _) => {
                        for s in [
                            "Quittung",
                            "Betrag",
                            "Betrag in Worten",
                            "einhundertfünfunddreißig Euro",
                            "Erhalten von",
                            "Für",
                            "Buchungs-Nr.",
                            "B-2026-0042",
                            "Ausgestellt von Mustermann",
                            "Ort, Datum",
                            "Musterstadt, 30.11.2026",
                            "Unterschrift Mustermann",
                        ] {
                            enthaelt(&t, s);
                        }
                    }
                    _ => {
                        for s in [
                            "Eigenbeleg",
                            "Ersatzbeleg für eine Betriebsausgabe",
                            "Datum der Zahlung",
                            "Zahlungsempfänger",
                            "Grund für den Eigenbeleg",
                            "Originalbeleg verloren",
                            "Gegenstand / Zweck der Ausgabe",
                            "Gebucht als",
                            "Unterschrift Max Mustermann",
                        ] {
                            enthaelt(&t, s);
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn logo_und_girocode() {
    for &(art, design) in KOMBINATIONEN {
        for (logo, code) in [(false, false), (true, false), (false, true), (true, true)] {
            let mut d = muster(art, design, Steuer::Klein, 1);
            d.gestaltung.logo = logo;
            d.gestaltung.girocode = code;
            d.logo = Some(logo_png());
            d.girocode = Some(girocode_png());
            let (doc, _) = pruefe(&d);
            let bilder: usize = seiten_inhalt(&doc).iter().map(|i| i.bilder).sum();
            // GiroCode nur auf (offenen) Rechnungen
            let erwartet = usize::from(logo) + usize::from(code && art == "rechnung");
            assert_eq!(
                bilder, erwartet,
                "{art}/{design} Logo {logo} GiroCode {code}"
            );
            let t = gesamt_text(&doc);
            if code && art == "rechnung" {
                enthaelt(&t, "Mit der Banking-App scannen und bezahlen");
            } else {
                fehlt(&t, "Banking-App");
            }
        }
    }
}

#[test]
fn schalter_ohne_bild_druckt_nichts() {
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 1);
    d.gestaltung.logo = true;
    d.gestaltung.girocode = true;
    let (doc, _) = pruefe(&d);
    assert_eq!(
        seiten_inhalt(&doc).iter().map(|i| i.bilder).sum::<usize>(),
        0
    );
}

#[test]
fn bezahlte_rechnung_und_storno() {
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 1);
    d.gestaltung.girocode = true;
    d.dokument.zahlung.quittiert = "Betrag am 30.11.2026 bar erhalten.".into();
    d.girocode = Some(girocode_png());
    let (doc, _) = pruefe(&d);
    let t = gesamt_text(&doc);
    enthaelt(&t, "Betrag am 30.11.2026 bar erhalten.");
    fehlt(&t, "Bankverbindung");
    fehlt(&t, "Bitte überweisen");

    let mut s = muster("rechnung", "klassisch", Steuer::Klein, 1);
    s.dokument.titel = "Stornorechnung".into();
    s.dokument.storno = true;
    s.dokument.summen.gesamt = "−135,00 €".into();
    let t = gesamt_text(&pruefe(&s).0);
    enthaelt(&t, "Stornorechnung");
    enthaelt(&t, "−135,00 €");
    fehlt(&t, "Bitte überweisen");

    let mut w = muster("quittung", "formular", Steuer::Klein, 1);
    w.storniert = true;
    let t = gesamt_text(&pruefe(&w).0);
    enthaelt(&t, "STORNIERT");
}

#[test]
fn ohne_nummer_ausgestellt() {
    for &(art, design) in KOMBINATIONEN {
        let mut d = muster(art, design, Steuer::Klein, 1);
        d.dokument.nummer = String::new();
        let t = gesamt_text(&pruefe(&d).0);
        fehlt(&t, "Entwurf");
        fehlt(&t, "ENTWURF");
    }
}

/* ---------- Mehrere Seiten ---------- */

#[test]
fn sechzig_positionen() {
    for &(art, design) in KOMBINATIONEN {
        let d = muster(art, design, Steuer::Regel, 60);
        let (doc, pdf) = pruefe(&d);
        let n = doc.pages().len();
        let fall = format!("{art}/{design}");
        if art == "eigenbeleg" {
            // der Eigenbeleg druckt keine Positionen
            assert_eq!(n, 1, "{fall}");
            continue;
        }
        assert!(n >= 2, "{fall}: 60 Positionen auf {n} Seite(n)");
        let t = gesamt_text(&doc);
        enthaelt(&t, &d.dokument.summen.gesamt);
        let inhalt = seiten_inhalt(&doc);
        for (i, s) in inhalt.iter().enumerate() {
            enthaelt(&s.text, &format!("Seite {} von {n}", i + 1));
        }
        enthaelt(&t, "Heckenschnitt Abschnitt 60");
        if art == "rechnung" || art == "angebot" {
            for (i, s) in inhalt.iter().enumerate() {
                // Fußzeile und Tabellenkopf auf jeder Seite
                enthaelt(&s.text, "IBAN DE89 3704 0044 0532 0130 00");
                if i + 1 < n {
                    enthaelt(&s.text, "Pos.BeschreibungMengeUSt");
                }
            }
        }
        // PDF hat so viele Seiten wie das Dokument
        let seiten_im_pdf = pdf
            .windows(10)
            .filter(|w| w == b"/Type /Page" || w == b"/Type/Page")
            .count();
        assert!(
            seiten_im_pdf == 0 || seiten_im_pdf >= n,
            "{fall}: {seiten_im_pdf} Seitenobjekte"
        );
    }
}

#[test]
fn eine_seite_ohne_seitenzahl() {
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 2);
    for p in &mut d.dokument.positionen {
        p.beschreibung = "Rasen mähen".into();
    }
    let (doc, _) = pruefe(&d);
    assert_eq!(doc.pages().len(), 1);
    fehlt(&gesamt_text(&doc), "Seite 1 von 1");
}

/* ---------- Sicherheit: Werte werden nie Markup oder Code ---------- */

const FEINDLICH: &[&str] = &[
    "#panic(\"x\")",
    "]",
    "[",
    "$x^2$",
    "\\",
    "@ref",
    "<label>",
    "*fett*",
    "_kursiv_",
    "`code`",
    "```typ #panic(\"y\")```",
    "\"); #panic(\"z\"); (\"",
    "#{ panic(\"w\") }",
    "#import \"main.typ\"",
    "#read(\"/etc/passwd\")",
    "#image(\"/etc/hosts\")",
    "// kein Kommentar",
    "/* auch keiner */",
    "= Überschrift",
    "- Liste",
    "+ Aufzählung",
    "~ ~",
    "Müller & Söhne 100%",
    "{{x}}",
    "#let a = 1",
];

#[test]
fn feindliche_werte_werden_woertlich_gedruckt() {
    for &(art, design) in KOMBINATIONEN {
        for &wert in FEINDLICH {
            let mut d = muster(art, design, Steuer::Klein, 1);
            d.dokument.firma.name = format!("Firma {wert}");
            d.dokument.kunde.anzeige = format!("Kunde {wert}");
            d.dokument.kunde.name = format!("Kunde {wert}");
            d.dokument.betreff = format!("Betreff {wert}");
            d.dokument.quittung.fuer = format!("Zweck {wert}");
            d.dokument.positionen[0].beschreibung = format!("Position {wert}");
            d.gestaltung.schlusstext = format!("Schluss {wert}");
            let (doc, _) = pruefe(&d);
            let t = gesamt_text(&doc);
            // Formular: Firmenname in Großbuchstaben
            if design == "formular" {
                enthaelt(&t, &format!("FIRMA {}", wert.to_uppercase()));
            } else {
                enthaelt(&t, &format!("Firma {wert}"));
            }
            enthaelt(&t, &format!("Schluss {wert}"));
            match art {
                "rechnung" | "angebot" => {
                    enthaelt(&t, &format!("Kunde {wert}"));
                    enthaelt(&t, &format!("Betreff {wert}"));
                    enthaelt(&t, &format!("Position {wert}"));
                }
                "quittung" => {
                    enthaelt(&t, &format!("Kunde {wert}"));
                    enthaelt(&t, &format!("Zweck {wert}"));
                }
                _ => {
                    enthaelt(&t, &format!("Kunde {wert}"));
                    enthaelt(&t, &format!("Betreff {wert}"));
                }
            }
        }
    }
}

#[test]
fn sehr_lange_woerter_brechen_um() {
    let wort = "Donaudampfschifffahrtsgesellschaftskapitänswitwenrentenversicherung".repeat(4);
    let url = format!("https://example.org/{}", "a".repeat(250));
    for &(art, design) in KOMBINATIONEN {
        let mut d = muster(art, design, Steuer::Klein, 1);
        d.dokument.kunde.anzeige = wort.clone();
        d.dokument.kunde.name = wort.clone();
        d.dokument.betreff = url.clone();
        d.dokument.positionen[0].beschreibung = wort.clone();
        d.dokument.quittung.fuer = wort.clone();
        let (doc, _) = pruefe(&d);
        let t = gesamt_text(&doc);
        enthaelt(&t, &wort);
        // nichts ragt über die Seite hinaus
        let breite = doc.pages()[0].frame.width();
        fn rechts(frame: &Frame, dx: typst::layout::Abs, max: &mut typst::layout::Abs) {
            for (p, item) in frame.items() {
                match item {
                    FrameItem::Group(g) => rechts(&g.frame, dx + p.x, max),
                    FrameItem::Text(t) => *max = (*max).max(dx + p.x + t.width()),
                    _ => {}
                }
            }
        }
        let mut max = typst::layout::Abs::zero();
        for s in doc.pages() {
            rechts(&s.frame, typst::layout::Abs::zero(), &mut max);
        }
        assert!(
            max <= breite,
            "{art}/{design}: Text bis {max:?}, Seite {breite:?}"
        );
    }
}

#[test]
fn steuerzeichen_und_zeilenwechsel() {
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 1);
    d.dokument.positionen[0].beschreibung = "Zeile 1\r\nZeile 2\u{0}\u{7}\tEnde".into();
    let t = gesamt_text(&pruefe(&d).0);
    enthaelt(&t, "Zeile 1");
    enthaelt(&t, "Zeile 2 Ende");
}

/* ---------- Fehler ---------- */

#[test]
fn fehler_sind_lesbar() {
    let ok = muster("quittung", "klassisch", Steuer::Klein, 1);
    let fall = |f: &dyn Fn(&mut BelegDruck), teil: &str| {
        let mut d = ok.clone();
        f(&mut d);
        let e = pdf_erzeugen(&d).expect_err(teil);
        assert!(e.contains(teil), "„{teil}“ nicht in „{e}“");
    };
    fall(&|d| d.art = "brief".into(), "Unbekannte Belegart");
    fall(
        &|d| {
            d.art = "rechnung".into();
            d.design = "formular".into()
        },
        "gibt es für die Belegart",
    );
    fall(&|d| d.design = "modern".into(), "gibt es für die Belegart");
    fall(&|d| d.gestaltung.akzent = "rot".into(), "Akzentfarbe");
    fall(&|d| d.gestaltung.akzent = "#12345g".into(), "Akzentfarbe");
    fall(&|d| d.gestaltung.girocode_mm = 5, "GiroCode muss");
    fall(&|d| d.dokument.zahlungsweg = "scheck".into(), "Zahlungsweg");
    fall(&|d| d.version = 2, "Version");
    fall(&|d| d.dokument.datum_iso = String::new(), "Belegdatum");
    fall(
        &|d| d.dokument.datum_iso = "2026-02-29".into(),
        "Belegdatum",
    );
    fall(
        &|d| d.dokument.datum_iso = "30.11.2026".into(),
        "Belegdatum",
    );
    fall(
        &|d| d.logo = Some(b"GIF89a....".to_vec()),
        "Logo ist kein PNG",
    );
    fall(
        &|d| d.girocode = Some(vec![0xFF, 0xD8, 0xFF, 0]),
        "GiroCode ist kein",
    );
    fall(
        &|d| d.dokument.betreff = "x".repeat(MAX_TEXT + 1),
        "länger als",
    );
    fall(
        &|d| d.dokument.positionen = vec![Position::default(); MAX_POSITIONEN + 1],
        "Positionen",
    );
    // kaputtes Bild mit gültiger Kennung: Fehler aus Typst, auf Deutsch eingeleitet
    fall(
        &|d| {
            d.gestaltung.logo = true;
            d.logo = Some(b"\x89PNG\r\n\x1a\nkaputt".to_vec())
        },
        "konnte nicht gesetzt werden",
    );
}

#[test]
fn json_vertrag() {
    // unbekannte Felder werden abgelehnt (Tippfehler im Frontend fallen sofort auf)
    let mut v = serde_json::to_value(muster("rechnung", "klassisch", Steuer::Klein, 1)).unwrap();
    v["dokument"]["firma"]["fax"] = "1".into();
    assert!(serde_json::from_value::<BelegDruck>(v).is_err());
    // Bilder kommen als Byte-Liste, gehen aber nie in daten.json
    let mut v = serde_json::to_value(muster("rechnung", "klassisch", Steuer::Klein, 1)).unwrap();
    v["logo"] = serde_json::json!([137, 80, 78, 71]);
    let d: BelegDruck = serde_json::from_value(v).unwrap();
    assert_eq!(d.logo.as_deref(), Some(&[137u8, 80, 78, 71][..]));
    let json = String::from_utf8(daten_json(&d).unwrap()).unwrap();
    assert!(!json.contains("\"logo\":["));
    // Minimalauftrag: fehlende Felder sind leer
    let d: BelegDruck = serde_json::from_value(serde_json::json!({
        "version": 1, "art": "quittung", "design": "klassisch",
        "gestaltung": { "akzent": "#000000" }, "dokument": { "titel": "Quittung", "datum_iso": "2026-11-30" }
    }))
    .unwrap();
    pruefe(&d);
}

#[test]
fn gleicher_auftrag_gleiche_bytes() {
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 2);
    for p in &mut d.dokument.positionen {
        p.beschreibung = "Rasen mähen".into();
    }
    assert_eq!(pdf_erzeugen(&d).unwrap(), pdf_erzeugen(&d).unwrap());
}

#[test]
fn vorschau_svg_je_seite() {
    let d = muster("rechnung", "klassisch", Steuer::Klein, 60);
    let seiten = svg_seiten(&d).unwrap();
    assert!(seiten.len() >= 2);
    for s in &seiten {
        assert!(s.starts_with("<svg"), "keine SVG");
        assert!(s.contains("</svg>"));
    }
    assert_eq!(
        svg_seiten(&muster("quittung", "formular", Steuer::Klein, 1))
            .unwrap()
            .len(),
        1
    );
}

/* ---------- Zeit ---------- */

#[test]
fn satzzeit() {
    // Aufwärmen (Schriften, Vorlagen), dann je Design 10 Durchläufe mit wechselnden Daten (wie Tippen in der Vorschau)
    for &(art, design) in KOMBINATIONEN {
        pdf_erzeugen(&muster(art, design, Steuer::Klein, 1)).unwrap();
    }
    let mut zeilen = Vec::new();
    for &(art, design) in KOMBINATIONEN {
        for n in [1usize, 60] {
            let mut zeiten = Vec::new();
            for i in 0..10 {
                let mut d = muster(art, design, Steuer::Klein, n);
                d.dokument.betreff = format!("Gartenpflege {i}");
                let start = Instant::now();
                pdf_erzeugen(&d).unwrap();
                zeiten.push(start.elapsed().as_secs_f64() * 1000.0);
            }
            zeiten.sort_by(f64::total_cmp);
            zeilen.push(format!(
                "{art}/{design} {n} Pos.: Median {:.1} ms, max {:.1} ms",
                zeiten[5], zeiten[9]
            ));
        }
    }
    let modus = if cfg!(debug_assertions) {
        "Debug"
    } else {
        "Release"
    };
    println!("Satzzeit PDF ({modus}):\n  {}", zeilen.join("\n  "));
}

/* ---------- Muster-PDFs zum Ansehen ---------- */

/// `KLADDY_TYPST_MUSTER=/pfad cargo test muster_pdfs -- --ignored` schreibt je Art × Design ein PDF (ausgestellt und
/// Entwurf, mit Logo und GiroCode, 1 und 60 Positionen).
#[test]
#[ignore]
fn muster_pdfs() {
    let ordner = std::env::var_os("KLADDY_TYPST_MUSTER")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("typst-muster"));
    std::fs::create_dir_all(&ordner).unwrap();
    for &(art, design) in KOMBINATIONEN {
        for (name, steuer, n, ist_entwurf, bilder) in [
            ("", Steuer::Klein, 1, false, false),
            ("-logo-girocode", Steuer::Klein, 1, false, true),
            ("-entwurf", Steuer::Klein, 1, true, false),
            ("-regel-60", Steuer::Regel, 60, false, true),
        ] {
            let mut d = muster(art, design, steuer, n);
            if ist_entwurf {
                d = entwurf(d);
            }
            if bilder {
                d.gestaltung.logo = true;
                d.gestaltung.girocode = true;
                d.logo = Some(logo_png());
                d.girocode = Some(girocode_png());
            }
            let pdf = pdf_erzeugen(&d).unwrap();
            let datei = ordner.join(format!("{art}-{design}{name}.pdf"));
            std::fs::write(&datei, pdf).unwrap();
            println!("{}", datei.display());
        }
    }
    let d: BelegDruck = serde_json::from_str(include_str!("beispiel-auftrag.json")).unwrap();
    std::fs::write(
        ordner.join("rechnung-aus-frontend.pdf"),
        pdf_erzeugen(&d).unwrap(),
    )
    .unwrap();
}

/* ---------- Vertrag mit dem Frontend ---------- */

/// Derselbe Auftrag, den src/lib/typst/druck.test.ts aus `belegDruck` erzeugt und vergleicht.
#[test]
fn beispielauftrag_aus_dem_frontend() {
    let d: BelegDruck =
        serde_json::from_str(include_str!("beispiel-auftrag.json")).expect("Vertrag passt");
    let (doc, _) = pruefe(&d);
    assert_eq!(doc.pages().len(), 1);
    let t = gesamt_text(&doc);
    for s in [
        "Rechnung RE-2026-014",
        "Rechnungs-Nr.",
        "Leistungszeitraum",
        "24.11.–30.11.2026",
        "Müller & Söhne 100%",
        "z. Hd. Frau Müller",
        "Dünger \"Bio\" #5 – 50 % Rabatt {Aktion} ~ ^ \\ $",
        "Grünschnitt-Entsorgung",
        "(Anhänger_1, inkl. Fahrt)",
        "162,98 €",
        HINWEIS_19,
        "Vielen Dank!",
        "§ 14b UStG",
    ] {
        enthaelt(&t, s);
    }
}

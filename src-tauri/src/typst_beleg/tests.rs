//! Tests des Typst-Satzes: jede Art × Design, Kleinunternehmer und Regelbesteuerung, mit und ohne Logo/GiroCode,
//! Entwurf und ausgestellt, 1 und 60 Positionen, Abschnitte (Reihenfolge, Pflicht, Formatierung), feindliche
//! Eingaben (werden wörtlich gedruckt), Fehler, abgefangene Abstürze.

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

/// Aufgelöster Text als ein Textteil (Zeilenwechsel bleiben im Text).
fn lauf(text: &str) -> Vec<Lauf> {
    vec![Lauf {
        text: text.into(),
        ..Lauf::default()
    }]
}

fn ab(typ: &str, text: &str) -> Abschnitt {
    Abschnitt {
        typ: typ.into(),
        text: if text.is_empty() { vec![] } else { lauf(text) },
        girocode: false,
    }
}

/// Eingeschaltete Abschnitte der Standardvorlage (standardVorlageNeu in abschnitte.ts), Platzhalter aufgelöst.
fn standard_abschnitte(art: &str, design: &str, gesamt: &str) -> Vec<Abschnitt> {
    let einleitung =
        "Guten Tag,\nvielen Dank für Ihren Auftrag. Wir berechnen Ihnen folgende Leistungen:";
    let schluss = ab(
        "schlusstext",
        "Bei Fragen erreichen Sie uns unter 0123 456789.",
    );
    let gruss = ab("gruss", "Mit freundlichen Grüßen\nMax Mustermann");
    match (art, design) {
        ("rechnung", _) => vec![
            ab("betreff", "Gartenpflege November"),
            ab("einleitung", einleitung),
            ab("positionen", ""),
            ab("summe", ""),
            ab(
                "zahlung",
                &format!(
                    "Bitte überweisen Sie {gesamt} bis zum 14.12.2026 unter Angabe der Rechnungsnummer."
                ),
            ),
            schluss,
            gruss,
        ],
        ("angebot", _) => vec![
            ab("betreff", "Gartenpflege November"),
            ab("einleitung", einleitung),
            ab("positionen", ""),
            ab("summe", ""),
            ab("freitext", "Dieses Angebot ist gültig bis zum 14.12.2026."),
            schluss,
            gruss,
        ],
        ("quittung", "formular") => {
            vec![ab("quittungsangaben", ""), schluss, ab("unterschrift", "")]
        }
        ("quittung", _) => vec![
            ab("quittungsangaben", ""),
            ab("betrag_in_worten", ""),
            schluss,
            ab("unterschrift", ""),
        ],
        _ => vec![
            ab("eigenbelegangaben", ""),
            ab("betrag_in_worten", ""),
            ab("unterschrift", ""),
        ],
    }
}

/// GiroCode im Abschnitt „zahlung“ ein- oder ausschalten.
fn girocode_an(d: &mut BelegDruck, an: bool) {
    for a in &mut d.abschnitte {
        if a.typ == "zahlung" {
            a.girocode = an;
        }
    }
}

/// Text eines Abschnitts setzen; fehlt er, als Freitext vorne einfügen.
fn text_setzen(d: &mut BelegDruck, typ: &str, text: &str) {
    match d.abschnitte.iter_mut().find(|a| a.typ == typ) {
        Some(a) => a.text = lauf(text),
        None => d.abschnitte.insert(0, ab("freitext", text)),
    }
}

/// Betrag in Worten wie `betragInWorten` im Frontend (src/lib/zahl-in-worten.ts), für die Musterdaten bis
/// 999.999 Euro: „einhundertfünfunddreißig Euro“, „dreihunderteinundzwanzig Euro und dreißig Cent“.
fn betrag_in_worten(cent: i64) -> String {
    const EINS: [&str; 20] = [
        "",
        "ein",
        "zwei",
        "drei",
        "vier",
        "fünf",
        "sechs",
        "sieben",
        "acht",
        "neun",
        "zehn",
        "elf",
        "zwölf",
        "dreizehn",
        "vierzehn",
        "fünfzehn",
        "sechzehn",
        "siebzehn",
        "achtzehn",
        "neunzehn",
    ];
    const ZEHNER: [&str; 10] = [
        "", "", "zwanzig", "dreißig", "vierzig", "fünfzig", "sechzig", "siebzig", "achtzig",
        "neunzig",
    ];
    let unter100 = |n: usize| {
        if n < 20 {
            EINS[n].to_string()
        } else {
            let einer = if !n.is_multiple_of(10) {
                format!("{}und", EINS[n % 10])
            } else {
                String::new()
            };
            format!("{einer}{}", ZEHNER[n / 10])
        }
    };
    let unter1000 = |n: usize| {
        let h = if n >= 100 {
            format!("{}hundert", EINS[n / 100])
        } else {
            String::new()
        };
        format!("{h}{}", unter100(n % 100))
    };
    let zahl = |n: usize, vor_nomen: bool| {
        assert!(n < 1_000_000, "Musterbetrag zu groß");
        if n == 0 {
            return "null".to_string();
        }
        let tsd = n / 1000;
        let mut s = if tsd > 0 {
            format!("{}tausend", unter1000(tsd))
        } else {
            String::new()
        };
        s.push_str(&unter1000(n % 1000));
        if n % 100 == 1 && !(vor_nomen && n == 1) && s.ends_with("ein") {
            s.push('s');
        }
        s
    };
    let euro = (cent / 100) as usize;
    let rest = (cent % 100) as usize;
    if euro == 0 && rest > 0 {
        return format!("{} Cent", zahl(rest, true));
    }
    let cent_text = if rest > 0 {
        format!(" und {} Cent", zahl(rest, true))
    } else {
        String::new()
    };
    format!("{} Euro{cent_text}", zahl(euro, true))
}

#[test]
fn musterbetraege_in_worten() {
    assert_eq!(betrag_in_worten(13_500), "einhundertfünfunddreißig Euro");
    assert_eq!(betrag_in_worten(27_000), "zweihundertsiebzig Euro");
    assert_eq!(
        betrag_in_worten(32_130),
        "dreihunderteinundzwanzig Euro und dreißig Cent"
    );
    assert_eq!(
        betrag_in_worten(963_900),
        "neuntausendsechshundertneununddreißig Euro"
    );
    assert_eq!(betrag_in_worten(10_100), "einhunderteins Euro");
    assert_eq!(betrag_in_worten(100), "ein Euro");
    assert_eq!(betrag_in_worten(1), "ein Cent");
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
    let ust = if steuer == Steuer::Regel {
        summe_cent * 19 / 100
    } else {
        0
    };
    let summen = if steuer == Steuer::Regel {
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
    let abschnitte = standard_abschnitte(art, design, &summen.gesamt);
    BelegDruck {
        version: VERSION,
        art: art.into(),
        design: design.into(),
        entwurf: false,
        storniert: false,
        blanko: false,
        gestaltung: Gestaltung {
            akzent: "#1f5c4a".into(),
            logo: false,
            girocode_mm: 28,
            fusszeile: String::new(),
        },
        abschnitte,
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
            // passend zum Gesamtbetrag (wie belegDruck im Frontend)
            betrag_in_worten: betrag_in_worten(summe_cent + ust),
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

/// Blanko-Formular wie `blankoDruck` in src/lib/typst/druck.ts: Werte des Belegs leer, Firmendaten bleiben.
fn blanko(mut d: BelegDruck) -> BelegDruck {
    d.blanko = true;
    d.entwurf = false;
    let k = &mut d.dokument;
    k.nummer.clear();
    k.datum.clear();
    k.leistung.clear();
    k.faellig.clear();
    k.betreff.clear();
    k.kunde = Kunde::default();
    k.positionen.clear();
    k.summen = Summen::default();
    k.betrag_in_worten.clear();
    k.zahlung = Zahlung::default();
    k.zahlungsweg.clear();
    k.zahlungsweg_text.clear();
    k.quittung = QuittungAngaben::default();
    k.eigenbeleg.grund.clear();
    k.eigenbeleg.gebucht_als.clear();
    k.unterschrift = Unterschrift::default();
    // Platzhalter mit Werten des Belegs sind im Frontend schon Lücken
    for a in &mut d.abschnitte {
        if a.typ == "zahlung" {
            a.text = vec![
                Lauf {
                    text: "Bitte überweisen Sie ".into(),
                    ..Lauf::default()
                },
                Lauf {
                    luecke: true,
                    ..Lauf::default()
                },
                Lauf {
                    text: " bis zum ".into(),
                    ..Lauf::default()
                },
                Lauf {
                    luecke: true,
                    ..Lauf::default()
                },
                Lauf {
                    text: " unter Angabe der Rechnungsnummer.".into(),
                    ..Lauf::default()
                },
            ];
        }
        if a.typ == "betreff" {
            a.text = vec![Lauf {
                luecke: true,
                ..Lauf::default()
            }];
        }
        if a.typ == "freitext" && d.art == "angebot" {
            a.text = vec![
                Lauf {
                    text: "Dieses Angebot ist gültig bis zum ".into(),
                    ..Lauf::default()
                },
                Lauf {
                    luecke: true,
                    ..Lauf::default()
                },
                Lauf {
                    text: ".".into(),
                    ..Lauf::default()
                },
            ];
        }
    }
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
    /// Linien und Flächen (Schreiblinien im Blanko-Formular, Tabellenlinien, Kästchen)
    formen: usize,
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
            FrameItem::Shape(..) => inhalt.formen += 1,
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
    let inputs = eingaben(d).expect("Eingaben");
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
                            d.dokument.betrag_in_worten.as_str(),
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
            girocode_an(&mut d, code);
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
    girocode_an(&mut d, true);
    let (doc, _) = pruefe(&d);
    assert_eq!(
        seiten_inhalt(&doc).iter().map(|i| i.bilder).sum::<usize>(),
        0
    );
}

#[test]
fn bezahlte_rechnung_und_storno() {
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 1);
    girocode_an(&mut d, true);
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
    // auch wenn der Abschnitt Zahlung (mit GiroCode) im Auftrag steht: keine Zahlungsaufforderung auf dem Storno
    girocode_an(&mut s, true);
    s.girocode = Some(girocode_png());
    let (doc, _) = pruefe(&s);
    assert_eq!(
        seiten_inhalt(&doc).iter().map(|i| i.bilder).sum::<usize>(),
        0
    );
    let t = gesamt_text(&doc);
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

/// A5 quer: Eine Quittung mit zwei Positionen passt auf eine Seite, auch mit der Unterschrift am Seitenende (vorher
/// schob der feste Mindestabstand von 6 mm die Unterschrift allein auf Seite 2). Mit der Unterschrift oben braucht das
/// Blatt keinen Abstand nach unten.
#[test]
fn quittung_mit_zwei_positionen_auf_einer_seite() {
    let d = muster("quittung", "klassisch", Steuer::Klein, 2);
    assert_eq!(pruefe(&d).0.pages().len(), 1, "Standardreihenfolge");
    let mut oben = d.clone();
    let letzter = oben.abschnitte.pop().unwrap();
    assert_eq!(letzter.typ, "unterschrift");
    oben.abschnitte.insert(0, letzter);
    let (doc, _) = pruefe(&oben);
    assert_eq!(doc.pages().len(), 1, "Unterschrift oben");
    let t = gesamt_text(&doc);
    assert!(
        stelle(&t, "Ort, Datum") < stelle(&t, "Erhalten von"),
        "Unterschrift steht oben"
    );
}

/// Kurzer Freitext wie in den Mustern (fett und kursiv).
fn freitext_kurz() -> Abschnitt {
    Abschnitt {
        typ: "freitext".into(),
        text: vec![
            Lauf {
                text: "Zusätzlicher Freitext: ".into(),
                fett: true,
                ..Lauf::default()
            },
            Lauf {
                text: "Termine bitte bis Freitag bestätigen.".into(),
                kursiv: true,
                ..Lauf::default()
            },
        ],
        girocode: false,
    }
}

/// Quittung mit `n` Positionen und kurzem Freitext: in der Standardreihenfolge (Freitext vor der Unterschrift am Ende)
/// oder umsortiert wie das Muster (Unterschrift nach oben, Freitext in die Mitte).
fn quittung_mit_freitext(design: &str, steuer: Steuer, n: usize, umsortiert: bool) -> BelegDruck {
    let mut d = muster("quittung", design, steuer, n);
    let letzter = d.abschnitte.pop().unwrap();
    assert_eq!(letzter.typ, "unterschrift");
    if umsortiert {
        d.abschnitte.insert(0, letzter);
        let mitte = d.abschnitte.len() / 2;
        d.abschnitte.insert(mitte, freitext_kurz());
    } else {
        d.abschnitte.push(freitext_kurz());
        d.abschnitte.push(letzter);
    }
    d
}

/// A5 quer: Eine normale Quittung (bis drei Positionen, kurzer Freitext, Unterschrift oben oder unten, mit Logo und
/// eigener Fußzeile) passt in beiden Designs auf eine Seite. Lange Quittungen laufen sauber auf weitere Seiten.
#[test]
fn quittung_a5_passt_auf_eine_seite() {
    for design in ["klassisch", "formular"] {
        for n in 1..=3 {
            for umsortiert in [false, true] {
                for steuer in [Steuer::Klein, Steuer::Regel] {
                    for extras in [false, true] {
                        let mut d = quittung_mit_freitext(design, steuer, n, umsortiert);
                        if extras {
                            d.gestaltung.logo = true;
                            d.logo = Some(logo_png());
                            d.gestaltung.fusszeile =
                                "Termine nach Vereinbarung · Mo bis Fr 8 bis 17 Uhr".into();
                        }
                        let fall = format!(
                            "{design}, {n} Positionen, umsortiert {umsortiert}, {steuer:?}, Logo/Fußzeile {extras}"
                        );
                        let (doc, _) = pruefe(&d);
                        assert_eq!(doc.pages().len(), 1, "{fall}: eine Seite");
                        let t = gesamt_text(&doc);
                        enthaelt(&t, "Termine bitte bis Freitag bestätigen.");
                        // § 33 UStDV: Name und Anschrift des Ausstellers (Formular: im Firmenkopf)
                        enthaelt(
                            &t,
                            if design == "klassisch" {
                                "Ausgestellt von"
                            } else {
                                "Lindenweg 12"
                            },
                        );
                        fehlt(&t, "Seite 1 von");
                    }
                }
            }
        }
    }
}

#[test]
fn lange_quittung_auf_mehreren_seiten() {
    for design in ["klassisch", "formular"] {
        for umsortiert in [false, true] {
            let d = quittung_mit_freitext(design, Steuer::Klein, 20, umsortiert);
            let (doc, _) = pruefe(&d);
            let n = doc.pages().len();
            assert!(n >= 2, "{design}, umsortiert {umsortiert}: {n} Seite(n)");
            let inhalt = seiten_inhalt(&doc);
            for (i, s) in inhalt.iter().enumerate() {
                enthaelt(&s.text, &format!("Seite {} von {n}", i + 1));
            }
            let t = gesamt_text(&doc);
            enthaelt(&t, "Heckenschnitt Abschnitt 20");
            enthaelt(&t, "Termine bitte bis Freitag bestätigen.");
            enthaelt(
                &t,
                if design == "klassisch" {
                    "Ausgestellt von"
                } else {
                    "Lindenweg 12"
                },
            );
        }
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

/* ---------- Blanko-Formular (Vorlagen-Seite, Phase 2b) ---------- */

#[test]
fn blanko_formulare() {
    for &(art, design) in KOMBINATIONEN {
        let mut voll = muster(art, design, Steuer::Klein, 1);
        // auch mit GiroCode-Schalter und Bild: das Formular druckt keinen GiroCode
        girocode_an(&mut voll, true);
        voll.girocode = Some(girocode_png());
        let d = blanko(voll.clone());
        let (doc, _) = pruefe(&d);
        let fall = format!("{art}/{design}");
        assert_eq!(doc.pages().len(), 1, "{fall}: eine Seite");
        let t = gesamt_text(&doc);
        // kein Beleg: kein Wasserzeichen, keine Nummer, keine Werte des Belegs
        for s in [
            "ENTWURF",
            "Entwurf",
            "STORNIERT",
            "Erika Beispiel",
            "Gartenstraße 5",
            "K-0012",
            "B-2026-0042",
            "Banking-App",
            "Gebucht als",
        ] {
            fehlt(&t, s);
        }
        fehlt(&t, &voll.dokument.nummer);
        fehlt(&t, "30.11.2026");
        fehlt(&t, &voll.dokument.summen.gesamt);
        // Firmendaten und Steuerhinweis bleiben gedruckt
        enthaelt(&t, "Mustermann");
        if art != "eigenbeleg" {
            enthaelt(&t, HINWEIS_19);
        }
        let erwartet: &[&str] = match (art, design) {
            ("rechnung", _) => &[
                "Rechnung",
                "Rechnungsnr.",
                "Datum",
                "Leistungsdatum",
                "Kunden-Nr.",
                "Steuernummer",
                "Gesamtbetrag",
                "Bankverbindung",
                "Verwendungszweck",
                "Bitte überweisen Sie",
                "bis zum",
                "DE89 3704 0044 0532 0130 00",
            ],
            ("angebot", _) => &[
                "Angebot",
                "Angebotsnr.",
                "Gültig bis",
                "Angebotssumme",
                "Dieses Angebot ist gültig bis zum",
            ],
            ("quittung", "formular") => &[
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
                "€",
                "Unterschrift:",
            ],
            ("quittung", _) => &[
                "Quittung",
                "Nr.",
                "Betrag",
                "€",
                "Datum",
                "Zahlungsart",
                "Bar",
                "Überweisung",
                "PayPal",
                "Erhalten von",
                "Für",
                "Ausgestellt von Mustermann",
                "Ort, Datum",
            ],
            _ => &[
                "Eigenbeleg",
                "Ersatzbeleg für eine Betriebsausgabe",
                "Datum der Zahlung",
                "Zahlungsempfänger",
                "Grund für den Eigenbeleg",
                "Gegenstand / Zweck der Ausgabe",
                "Unterschrift Max Mustermann",
            ],
        };
        for s in erwartet {
            enthaelt(&t, s);
        }
        // Schreiblinien: mehr Linien als der ausgefüllte Beleg
        let formen =
            |doc: &PagedDocument| seiten_inhalt(doc).iter().map(|i| i.formen).sum::<usize>();
        let (normal, _) = pruefe(&muster(art, design, Steuer::Klein, 1));
        assert!(
            formen(&doc) > formen(&normal),
            "{fall}: Schreiblinien fehlen ({} ≤ {})",
            formen(&doc),
            formen(&normal)
        );
        assert_eq!(seiten_inhalt(&doc)[0].bilder, 0, "{fall}: kein GiroCode");
    }
}

#[test]
fn eigene_fusszeile_auf_jedem_design() {
    for &(art, design) in KOMBINATIONEN {
        let mut d = muster(art, design, Steuer::Klein, 1);
        d.gestaltung.fusszeile = "Termine nach Vereinbarung".into();
        let (doc, _) = pruefe(&d);
        assert_eq!(doc.pages().len(), 1, "{art}/{design}");
        enthaelt(&gesamt_text(&doc), "Termine nach Vereinbarung");
    }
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
            if art == "rechnung" || art == "angebot" {
                text_setzen(&mut d, "betreff", &format!("Betreff {wert}"));
            }
            d.dokument.quittung.fuer = format!("Zweck {wert}");
            d.dokument.positionen[0].beschreibung = format!("Position {wert}");
            text_setzen(&mut d, "schlusstext", &format!("Schluss {wert}"));
            // formatierte Textteile: die Formatierung kommt nur aus den Schaltern, nie aus dem Text
            d.abschnitte.insert(
                0,
                Abschnitt {
                    typ: "freitext".into(),
                    text: vec![
                        Lauf {
                            text: format!("Fett {wert}"),
                            fett: true,
                            ..Lauf::default()
                        },
                        Lauf {
                            text: format!(" Alles {wert}\nZeile"),
                            fett: true,
                            kursiv: true,
                            unterstrichen: true,
                            entwurf: false,
                            luecke: false,
                        },
                    ],
                    girocode: false,
                },
            );
            let (doc, _) = pruefe(&d);
            let t = gesamt_text(&doc);
            // Formular: Firmenname in Großbuchstaben
            if design == "formular" {
                enthaelt(&t, &format!("FIRMA {}", wert.to_uppercase()));
            } else {
                enthaelt(&t, &format!("Firma {wert}"));
            }
            enthaelt(&t, &format!("Schluss {wert}"));
            enthaelt(&t, &format!("Fett {wert} Alles {wert}"));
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

/* ---------- Abschnitte der Vorlage ---------- */

/// Stelle eines Textes im gesetzten Beleg (ohne Leerraum), für Reihenfolgen.
#[track_caller]
fn stelle(text: &str, teil: &str) -> usize {
    kompakt(text)
        .find(&kompakt(teil))
        .unwrap_or_else(|| panic!("„{teil}“ fehlt im Text:\n{text}"))
}

#[test]
fn abschnitte_in_ihrer_reihenfolge() {
    // Rechnung umsortiert, mit zwei Freitexten
    let mut d = muster("rechnung", "klassisch", Steuer::Klein, 1);
    d.abschnitte = vec![
        ab("gruss", "Mit freundlichen Grüßen\nMax Mustermann"),
        ab("freitext", "Freitext eins"),
        ab("positionen", ""),
        ab("summe", ""),
        ab("freitext", "Freitext zwei"),
        ab("betreff", "Betreff unten"),
        ab(
            "datenschutz",
            "Ihre Daten speichern wir nur für die Buchhaltung.",
        ),
    ];
    let t = gesamt_text(&pruefe(&d).0);
    let folge = [
        "Mit freundlichen Grüßen",
        "Freitext eins",
        "Beschreibung",
        "Gesamtbetrag",
        HINWEIS_19,
        "Freitext zwei",
        "Betreff unten",
        "Ihre Daten speichern wir",
    ];
    let stellen: Vec<usize> = folge.iter().map(|f| stelle(&t, f)).collect();
    assert!(
        stellen.windows(2).all(|w| w[0] < w[1]),
        "Reihenfolge {stellen:?}:\n{t}"
    );
    fehlt(&t, "Bitte überweisen");
    fehlt(&t, "Bankverbindung");

    // Quittung: Schlusstext vor den Angaben, Unterschrift mitten drin
    let mut q = muster("quittung", "klassisch", Steuer::Klein, 1);
    q.abschnitte = vec![
        ab("schlusstext", "Schlusstext oben"),
        ab("unterschrift", ""),
        ab("quittungsangaben", ""),
        ab("freitext", "Freitext unten"),
    ];
    let t = gesamt_text(&pruefe(&q).0);
    let stellen: Vec<usize> = [
        "Schlusstext oben",
        "Ort, Datum",
        "Erhalten von",
        HINWEIS_19,
        "Freitext unten",
        "Ausgestellt von",
    ]
    .iter()
    .map(|f| stelle(&t, f))
    .collect();
    assert!(
        stellen.windows(2).all(|w| w[0] < w[1]),
        "Reihenfolge {stellen:?}:\n{t}"
    );
    fehlt(&t, "Betrag in Worten");
}

#[test]
fn pflichtabschnitte_werden_ergaenzt() {
    for &(art, design) in KOMBINATIONEN {
        for liste in [vec![], vec![ab("freitext", "Nur ein Freitext")]] {
            let mut d = muster(art, design, Steuer::Klein, 1);
            d.abschnitte = liste;
            let t = gesamt_text(&pruefe(&d).0);
            let pflicht: &[&str] = match art {
                "rechnung" => &[
                    "Beschreibung",
                    "Gesamtbetrag",
                    HINWEIS_19,
                    "Rechnungsnr.",
                    "Steuernummer",
                ],
                "angebot" => &["Beschreibung", "Angebotssumme"],
                "quittung" => &["Erhalten von", HINWEIS_19],
                _ => &[
                    "Zahlungsempfänger",
                    "Grund für den Eigenbeleg",
                    "Unterschrift Max Mustermann",
                ],
            };
            for p in pflicht {
                enthaelt(&t, p);
            }
            fehlt(&t, "Mit freundlichen Grüßen");
        }
    }
}

#[test]
fn jeder_abschnitt_auf_jeder_art() {
    for &(art, design) in KOMBINATIONEN {
        let mut d = muster(art, design, Steuer::Regel, 2);
        d.abschnitte = ABSCHNITT_TYPEN
            .iter()
            .filter(|t| abschnitt_erlaubt(art, t))
            .map(|&t| {
                let mut a = ab(t, &format!("Text {t}"));
                a.girocode = t == "zahlung";
                a
            })
            .collect();
        d.gestaltung.logo = true;
        d.logo = Some(logo_png());
        d.girocode = Some(girocode_png());
        let (doc, _) = pruefe(&d);
        let t = gesamt_text(&doc);
        for a in &d.abschnitte {
            if a.typ == "freitext"
                || a.typ == "schlusstext"
                || a.typ == "einleitung"
                || a.typ == "gruss"
            {
                enthaelt(&t, &format!("Text {}", a.typ));
            }
        }
        assert_eq!(
            d.dokument.betrag_in_worten,
            "dreihunderteinundzwanzig Euro und dreißig Cent"
        );
        enthaelt(&t, &d.dokument.betrag_in_worten);
        enthaelt(
            &t,
            if design == "formular" {
                "Unterschrift:"
            } else {
                "Ort, Datum"
            },
        );
        if art != "eigenbeleg" {
            enthaelt(&t, "Text datenschutz");
        }
        if art == "rechnung" {
            enthaelt(&t, "Text zahlung");
            enthaelt(&t, "Banking-App");
        }
    }
}

#[test]
fn entwurf_im_text_grau() {
    let mut d = entwurf(muster("rechnung", "klassisch", Steuer::Klein, 1));
    d.abschnitte.insert(
        0,
        Abschnitt {
            typ: "freitext".into(),
            text: vec![
                Lauf {
                    text: "Bitte geben Sie bei Zahlung die Nummer ".into(),
                    ..Lauf::default()
                },
                Lauf {
                    text: "Entwurf".into(),
                    entwurf: true,
                    ..Lauf::default()
                },
                Lauf {
                    text: " an.".into(),
                    ..Lauf::default()
                },
            ],
            girocode: false,
        },
    );
    enthaelt(
        &gesamt_text(&pruefe(&d).0),
        "Bitte geben Sie bei Zahlung die Nummer Entwurf an.",
    );
}

/* ---------- Abstürze ---------- */

#[test]
fn absturz_wird_fehler() {
    assert_eq!(geschuetzt(|| Ok(5)), Ok(5));
    assert_eq!(geschuetzt::<()>(|| Err("nein".into())), Err("nein".into()));
    let e = geschuetzt::<()>(|| panic!("Typst kaputt")).unwrap_err();
    assert!(
        e.contains("interner Fehler") && e.contains("Typst kaputt"),
        "{e}"
    );
    let e = geschuetzt::<()>(|| std::panic::panic_any(42u8)).unwrap_err();
    assert!(e.contains("interner Fehler"), "{e}");
    // der Satz funktioniert danach weiter
    pdf_erzeugen(&muster("quittung", "klassisch", Steuer::Klein, 1)).unwrap();
}

#[test]
fn release_profil_faengt_abstuerze_ab() {
    // mit panic = "abort" würde ein Absturz im Satz das Programm beenden, statt einen Fehler zu melden
    let cargo = include_str!("../../Cargo.toml");
    let profil = cargo
        .split("[profile.release]")
        .nth(1)
        .expect("Release-Profil");
    let profil = profil.split("\n[").next().unwrap();
    assert!(profil.contains("panic = \"unwind\""), "{profil}");
    assert!(!profil.contains("\"abort\""), "{profil}");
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
    fall(&|d| d.version = 1, "Version");
    fall(
        &|d| d.abschnitte.push(ab("zauber", "")),
        "Unbekannter Abschnitt",
    );
    fall(
        &|d| d.abschnitte.push(ab("zahlung", "Bitte zahlen")),
        "gibt es für die Belegart",
    );
    fall(
        &|d| d.abschnitte.push(ab("eigenbelegangaben", "")),
        "gibt es für die Belegart",
    );
    fall(
        &|d| d.abschnitte.push(ab("schlusstext", "nochmal")),
        "mehrfach",
    );
    fall(
        &|d| d.abschnitte = vec![ab("freitext", "x"); MAX_ABSCHNITTE + 1],
        "Abschnitte",
    );
    fall(
        &|d| d.abschnitte[0].text = vec![Lauf::default(); MAX_LAEUFE + 1],
        "Textteile",
    );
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
    // Minimalauftrag ohne Abschnitte: die Pflichtabschnitte setzt der Satz selbst
    let d: BelegDruck = serde_json::from_value(serde_json::json!({
        "version": 2, "art": "quittung", "design": "klassisch",
        "gestaltung": { "akzent": "#000000" }, "dokument": { "titel": "Quittung", "datum_iso": "2026-11-30" }
    }))
    .unwrap();
    let t = gesamt_text(&pruefe(&d).0);
    enthaelt(&t, "Erhalten von");
    // unbekannte Felder in Abschnitten und Textteilen werden abgelehnt
    let mut v = serde_json::to_value(muster("rechnung", "klassisch", Steuer::Klein, 1)).unwrap();
    v["abschnitte"][0]["stil"] = "x".into();
    assert!(serde_json::from_value::<BelegDruck>(v).is_err());
    let mut v = serde_json::to_value(muster("rechnung", "klassisch", Steuer::Klein, 1)).unwrap();
    v["abschnitte"][0]["text"][0]["farbe"] = "rot".into();
    assert!(serde_json::from_value::<BelegDruck>(v).is_err());
    // alte Felder der Gestaltung (Version 1) gibt es nicht mehr
    let mut v = serde_json::to_value(muster("rechnung", "klassisch", Steuer::Klein, 1)).unwrap();
    v["gestaltung"]["einleitung"] = "x".into();
    assert!(serde_json::from_value::<BelegDruck>(v).is_err());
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

/// `KLADDY_TYPST_MUSTER=/pfad cargo test muster_pdfs -- --ignored` schreibt je Art × Design ein PDF mit den
/// Standardabschnitten (ausgestellt und Entwurf, mit Logo und GiroCode, 1 und 60 Positionen) und je Art eins mit
/// umsortierten Abschnitten und zusätzlichem Freitext. Liegen in `/pfad/auftraege/*.json` Druckaufträge (geschrieben
/// von src/lib/typst/muster.test.ts, z. B. übersetzte alte Vorlagen), wird aus jedem ein PDF gleichen Namens.
#[test]
#[ignore]
fn muster_pdfs() {
    let ordner = std::env::var_os("KLADDY_TYPST_MUSTER")
        .map(std::path::PathBuf::from)
        .unwrap_or_else(|| std::env::temp_dir().join("typst-muster"));
    std::fs::create_dir_all(&ordner).unwrap();
    let schreibe = |name: &str, d: &BelegDruck| {
        let datei = ordner.join(format!("{name}.pdf"));
        std::fs::write(
            &datei,
            pdf_erzeugen(d).unwrap_or_else(|e| panic!("{name}: {e}")),
        )
        .unwrap();
        println!("{}", datei.display());
    };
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
                girocode_an(&mut d, true);
                d.logo = Some(logo_png());
                d.girocode = Some(girocode_png());
            }
            schreibe(&format!("standard-{art}-{design}{name}"), &d);
        }
        // Blanko-Formular (mit Logo und eigener Fußzeile)
        let mut b = blanko(muster(art, design, Steuer::Klein, 1));
        b.gestaltung.logo = true;
        b.logo = Some(logo_png());
        b.gestaltung.fusszeile = "Termine nach Vereinbarung · Mo bis Fr 8 bis 17 Uhr".into();
        schreibe(&format!("blanko-{art}-{design}"), &b);
        // umsortiert: letzter Abschnitt nach vorn, Freitext in der Mitte
        let mut d = muster(art, design, Steuer::Klein, 2);
        let letzter = d.abschnitte.pop().unwrap();
        d.abschnitte.insert(0, letzter);
        let mitte = d.abschnitte.len() / 2;
        d.abschnitte.insert(
            mitte,
            Abschnitt {
                typ: "freitext".into(),
                text: vec![
                    Lauf {
                        text: "Zusätzlicher Freitext: ".into(),
                        fett: true,
                        ..Lauf::default()
                    },
                    Lauf {
                        text: "Termine bitte bis Freitag bestätigen.".into(),
                        kursiv: true,
                        ..Lauf::default()
                    },
                ],
                girocode: false,
            },
        );
        schreibe(&format!("umsortiert-{art}-{design}-freitext"), &d);
    }
    // A5: normale Quittung (drei Positionen, kurzer Freitext) auf einer Seite, lange (20 Positionen) auf mehreren
    for design in ["klassisch", "formular"] {
        schreibe(
            &format!("quittung-{design}-3-freitext"),
            &quittung_mit_freitext(design, Steuer::Klein, 3, false),
        );
        schreibe(
            &format!("quittung-{design}-3-freitext-umsortiert"),
            &quittung_mit_freitext(design, Steuer::Klein, 3, true),
        );
        schreibe(
            &format!("quittung-{design}-20-positionen"),
            &quittung_mit_freitext(design, Steuer::Klein, 20, false),
        );
    }
    let d: BelegDruck = serde_json::from_str(include_str!("beispiel-auftrag.json")).unwrap();
    schreibe("rechnung-aus-frontend", &d);
    if let Ok(eintraege) = std::fs::read_dir(ordner.join("auftraege")) {
        let mut dateien: Vec<_> = eintraege.filter_map(Result::ok).map(|e| e.path()).collect();
        dateien.sort();
        for datei in dateien
            .into_iter()
            .filter(|p| p.extension().is_some_and(|e| e == "json"))
        {
            let name = datei.file_stem().unwrap().to_string_lossy().into_owned();
            let d: BelegDruck = serde_json::from_str(&std::fs::read_to_string(&datei).unwrap())
                .unwrap_or_else(|e| panic!("{name}: {e}"));
            schreibe(&name, &d);
        }
    }
}

/* ---------- Vertrag mit dem Frontend ---------- */

/// Derselbe Auftrag, den src/lib/typst/druck.test.ts aus `belegDruck` erzeugt und vergleicht.
#[test]
fn beispielauftrag_aus_dem_frontend() {
    let d: BelegDruck =
        serde_json::from_str(include_str!("beispiel-auftrag.json")).expect("Vertrag passt");
    let (doc, _) = pruefe(&d);
    // mit Freitext und langem Schlusstext rutscht der Gruß auf Seite 2
    assert_eq!(doc.pages().len(), 2);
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
        "Leistung: 24.11.–30.11.2026, Kunde Müller & Söhne 100%",
        "Bitte überweisen Sie 162,98 € bis zum 14.12.2026",
        "Mit freundlichen Grüßen Max Mustermann",
    ] {
        enthaelt(&t, s);
    }
}

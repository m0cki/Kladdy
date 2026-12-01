// Design „Klassisch“ für Rechnung und Angebot: A4 hochkant, Anschrift für den Fensterumschlag (DIN 5008 Form B:
// Anschriftfeld ab 45 mm von oben, 85 mm breit), Belegdaten rechts, Positionen mit wiederholtem Tabellenkopf,
// Summe, Steuerhinweis, Zahlung mit GiroCode, Fußzeile mit Firmen-, Kontakt- und Bankdaten auf jeder Seite.
// Aussehen wie das bisherige klassische Design (src/lib/vorlagen/standard.ts, früherer LaTeX-Satz).
// Der Rahmen (Kopf, Anschrift, Belegdaten, Titel, Fußzeile) ist fest; darunter folgen die Abschnitte der Vorlage in
// ihrer Reihenfolge (ANLEITUNG §7.8), der Steuerhinweis immer direkt nach dem Gesamtbetrag.

#import "kladdy.typ": *

// Kopf: Firmenname in Akzentfarbe, Inhaber darunter, Logo rechts (16 mm hoch, höchstens 60 mm breit).
// Fest 30 mm hoch, damit die Absenderzeile immer bei 48 mm steht (im Fenster des Umschlags).
#let kopf(d, akzent, logo) = block(width: 100%, height: 30mm, grid(
  columns: (1fr, auto),
  column-gutter: 8mm,
  {
    gr(15, lh: 1.15, text(weight: "bold", fill: akzent, txt(d.dokument.firma.name)))
    if d.dokument.firma.inhaber != "" {
      v(1mm)
      gr(8.5, text(fill: grau, txt(d.dokument.firma.inhaber)))
    }
  },
  if logo != none { align(right + top, logo-bild(logo, 16mm, 60mm)) },
))

// Absenderzeile über der Anschrift, unterstrichen wie im Fensterumschlag; zu lang ⇒ auf 85 mm verkleinert.
#let absenderzeile(d) = {
  let f = d.dokument.firma
  let zeile = gr(7, text(fill: grau, txt(verbinde((f.name, f.strasse, ort-zeile(f))))))
  context {
    let breite = measure(zeile).width
    let inhalt = if breite > 85mm { scale(x: 85mm / breite * 100%, y: 85mm / breite * 100%, origin: left + top, reflow: true, zeile) } else { zeile }
    box(stroke: (bottom: 0.2mm + haar), inset: (bottom: 0.8mm), inhalt)
  }
}

// Belegdaten rechts neben der Anschrift (Reihenfolge wie bisher: Nr., Datum, Leistung, Kunden-Nr., Steuernummer,
// beim Angebot „Gültig bis“).
#let belegdaten(d) = {
  let dok = d.dokument
  let zeilen = ()
  if hat-nummer(d) { zeilen.push((txt(dok.nummer_label), text(weight: "bold", nummer(d)))) }
  zeilen.push(("Datum", wert(d, dok.datum, linie: luecke(breite: 28mm))))
  if d.art == "rechnung" and (d.blanko or dok.leistung != "") { zeilen.push((txt(dok.leistung_label), wert(d, dok.leistung, linie: luecke(breite: 28mm)))) }
  if d.blanko or dok.kunde.nummer != "" { zeilen.push(("Kunden-Nr.", wert(d, dok.kunde.nummer, linie: luecke(breite: 28mm)))) }
  if d.art == "rechnung" and dok.firma.steuernummer != "" { zeilen.push(("Steuernummer", txt(dok.firma.steuernummer))) }
  if d.art == "rechnung" and dok.firma.ust_idnr != "" { zeilen.push(("USt-IdNr.", txt(dok.firma.ust_idnr))) }
  if d.art == "angebot" and (d.blanko or dok.faellig != "") { zeilen.push(("Gültig bis", wert(d, dok.faellig, linie: luecke(breite: 28mm)))) }
  gr(9, grid(
    columns: (auto, 1fr),
    column-gutter: 4mm,
    row-gutter: 1.1mm,
    align: (x, y) => if x == 0 { left } else { right },
    ..zeilen.map(z => (text(fill: grau, z.at(0)), z.at(1))).flatten(),
  ))
}

#let anschrift(d) = {
  // Blanko-Formular: drei Linien für den Empfänger
  if d.blanko { return gr(10, lh: 1.4, for _ in range(3) { block(width: 80mm, height: 7mm, stroke: (bottom: 0.25mm + ink)) }) }
  let k = d.dokument.kunde
  let zeilen = (k.anzeige, k.zusatz, k.strasse, k.ort).filter(z => z != "")
  if zeilen.len() == 0 { leer-text("Empfänger") } else { gr(10, lh: 1.4, zeilen.map(txt).join(linebreak())) }
}

// Positionen: Pos. | Beschreibung | Menge | (USt) | Einzelpreis | Gesamt; der Kopf wiederholt sich auf jeder Seite.
#let positionen(d) = {
  let pos = d.dokument.positionen
  let mit-ust = pos.any(p => p.ust != "")
  let kopf = ("Pos.", "Beschreibung", "Menge") + (if mit-ust { ("USt",) } else { () }) + ("Einzelpreis", "Gesamt")
  let spalten = (8mm, 1fr, 21mm) + (if mit-ust { (15mm,) } else { () }) + (25mm, 25mm)
  // Blanko-Formular: vier leere Zeilen zum Eintragen
  if d.blanko {
    pos = range(4).map(_ => (beschreibung: "", menge: "", einheit: "", einzelpreis: "", gesamt: "", ust: ""))
  }
  let n = pos.len()
  let zellen = pos.enumerate().map(((i, p)) => (
    { text(fill: grau, str(i + 1)); if d.blanko { box(height: 4.5mm) } },
    txt(p.beschreibung),
    txt(verbinde((p.menge, p.einheit), trenner: "\u{00A0}")),
  ) + (if mit-ust { (txt(p.ust),) } else { () }) + (txt(p.einzelpreis), txt(p.gesamt))).flatten()
  gr(9.5, table(
    columns: spalten,
    stroke: (x, y) => if y == 0 { (top: 0.5mm + ink, bottom: 0.25mm + ink) } else if y == n { (bottom: 0.25mm + ink) } else { (bottom: 0.15mm + haar) },
    inset: (x, y) => (left: if x == 0 { 0pt } else { 3mm }, right: 0pt, y: if y == 0 { 1.6mm } else { 1.9mm }),
    align: (x, y) => if x == 1 { left + top } else { right + top },
    table.header(repeat: true, ..kopf.map(t => gr(8, text(fill: grau, t)))),
    ..if n == 0 { (table.cell(colspan: spalten.len(), align: left, leer-text("Noch keine Positionen")),) } else { zellen },
  ))
}

// Summe direkt unter der Tabelle; bei Regelbesteuerung darüber Netto und Umsatzsteuer.
#let summe(d, akzent, bezeichnung) = block(breakable: false, width: 100%, {
  for z in d.dokument.summen.zeilen {
    block(width: 100%, inset: (y: 1.6mm), stroke: (bottom: 0.15mm + haar), gr(9.5, grid(columns: (1fr, auto), txt(z.label), txt(z.betrag))))
  }
  block(width: 100%, inset: (y: 2.2mm), stroke: (bottom: 0.5mm + ink), grid(
    columns: (1fr, auto),
    align: (left + horizon, right + horizon),
    text(weight: "bold", bezeichnung),
    gr(11, text(weight: "bold", fill: akzent, wert(d, d.dokument.summen.gesamt, linie: betrag-luecke()))),
  ))
})

// Zahlung (nur offene Rechnung): Text des Abschnitts, grauer Kasten mit Bankverbindung und GiroCode.
// Bei Ausstellung schon bezahlt: nur der Quittungssatz.
#let zahlung(d, a, girocode) = {
  let dok = d.dokument
  let f = dok.firma
  if dok.zahlung.quittiert != "" {
    txt(dok.zahlung.quittiert)
  } else {
    let girocode = if a.girocode { girocode } else { none }
    let hat-text = a.text.len() > 0
    if hat-text { laeufe(a.text) }
    let bic-zeile = if f.bic == "" { ("Bank", txt(f.bank)) } else { ("BIC", txt(verbinde((f.bic, f.bank)))) }
    let bank = {
      gr(9, text(weight: "bold", "Bankverbindung"))
      v(1.2mm)
      // Zeilen wie \arraystretch 1,12 im früheren LaTeX-Satz
      gr(8.5, lh: 1.59, grid(
        columns: (auto, 1fr),
        column-gutter: 5mm,
        text(fill: grau, "Empfänger"), txt(f.name),
        text(fill: grau, "IBAN"), txt(f.iban),
        text(fill: grau, bic-zeile.at(0)), bic-zeile.at(1),
        text(fill: grau, "Betrag"), text(weight: "bold", wert(d, dok.summen.gesamt, linie: betrag-luecke())),
        text(fill: grau, "Verwendungszweck"), if d.blanko { luecke(breite: 45mm) } else if dok.zahlung.verwendungszweck != "" { txt(dok.zahlung.verwendungszweck) } else { leer-text("Rechnungsnummer") },
      ))
    }
    let qr = if girocode != none {
      align(center, {
        box(fill: qr-hell, inset: 2mm, radius: 1.2mm, image(girocode, width: d.gestaltung.girocode_mm * 1mm, scaling: "pixelated"))
        v(1.2mm)
        gr(6.5, lh: 1.3, text(fill: grau, "Mit der Banking-App" + linebreak() + "scannen und bezahlen"))
      })
    }
    if f.iban != "" or f.bank != "" or girocode != none {
      if hat-text { v(3mm) }
      block(width: 100%, fill: kasten, radius: 2.5mm, inset: (x: 4.5mm, y: 3.5mm), breakable: false, grid(
        columns: (1fr, auto),
        column-gutter: 6mm,
        align: horizon,
        bank,
        qr,
      ))
    }
  }
}

// Ein Abschnitt der Vorlage.
#let abschnitt(d, a, akzent, girocode) = {
  let t = a.typ
  if t == "betreff" { text(weight: "bold", laeufe(a.text)) }
  else if t == "positionen" { positionen(d) }
  else if t == "summe" { summe(d, akzent, if d.art == "angebot" { "Angebotssumme" } else { "Gesamtbetrag" }) }
  else if t == "steuerhinweis" { txt(d.dokument.steuerhinweis) }
  else if t == "zahlung" { zahlung(d, a, girocode) }
  else if t == "betrag_in_worten" { gr(9, text(fill: grau, { "in Worten: "; wert(d, d.dokument.betrag_in_worten, linie: schreib()) })) }
  else if t == "unterschrift" {
    unterschrift-zwei(txt(d.dokument.unterschrift.ort_datum), "Ort, Datum", txt(verbinde(("Unterschrift", d.dokument.firma.name), trenner: " ")))
  }
  else if t == "datenschutz" { gr(7, lh: 1.4, text(fill: grau, laeufe(a.text))) }
  else { laeufe(a.text) }
}

// Abstände wie bisher: Betreff 1,5 mm unter dem Titel und 4,5 mm darunter, Summe direkt unter den Positionen,
// 5 mm nach der Summe, sonst 3,5 mm.
#let abstand(vorher, typ) = {
  if vorher == none { if typ == "betreff" { 1.5mm } else { 3.5mm } }
  else if vorher == "positionen" and typ == "summe" { 0mm }
  else if vorher == "betreff" { 4.5mm }
  else if vorher == "summe" { 5mm }
  else { 3.5mm }
}

// Fußzeile auf jeder Seite: Adresse · Kontakt & Steuernummer · Bank, darunter eigene Zeile und Seitenzahl.
#let fusszeile(d) = {
  let f = d.dokument.firma
  let zeilen(..z) = z.pos().filter(x => x != none and x != "").map(txt).join(linebreak(), default: none)
  let vor(prefix, wert) = if wert != "" { prefix + wert } else { "" }
  let spalten = (
    {
      text(fill: ink, weight: "bold", txt(f.name))
      linebreak()
      zeilen(f.inhaber, f.strasse, ort-zeile(f))
    },
    zeilen(vor("Tel. ", f.telefon), f.email, f.web, vor("Steuernr. ", f.steuernummer), vor("USt-IdNr. ", f.ust_idnr)),
    zeilen(f.bank, vor("IBAN ", f.iban), vor("BIC ", f.bic)),
  )
  gr(7, lh: 1.45, text(fill: grau, {
    block(width: 100%, stroke: (top: 0.2mm + haar), inset: (top: 2.4mm), grid(columns: (1fr, 1fr, 1fr), column-gutter: 6mm, ..spalten))
    if d.gestaltung.fusszeile != "" { v(1.2mm); txt(d.gestaltung.fusszeile) }
  }))
  seitenzahl()
}

#let klassisch-a4(d, bilder) = {
  let dok = d.dokument
  let g = d.gestaltung
  let akzent = rgb(g.akzent)
  let logo = if g.logo { bilder.logo } else { none }
  let girocode = if d.art == "rechnung" { bilder.girocode } else { none }
  show: grundlage.with(d)
  set page(
    paper: "a4",
    margin: (top: 18mm, left: 22mm, right: 20mm, bottom: 34mm),
    footer: fusszeile(d),
    footer-descent: 5mm,
    background: {
      // Falz- und Lochmarken am linken Rand der ersten Seite
      context if counter(page).get().first() == 1 {
        place(top + left, dy: 105mm, line(length: 5mm, stroke: 0.2mm + marke))
        place(top + left, dy: 148.5mm, line(length: 8mm, stroke: 0.2mm + marke))
        place(top + left, dy: 210mm, line(length: 5mm, stroke: 0.2mm + marke))
      }
      wasserzeichen(d, true)
    },
  )

  kopf(d, akzent, logo)
  absenderzeile(d)
  v(2.5mm)
  // mindestens 34 mm hoch (Fensterbereich), mit vielen Belegdaten höher
  grid(columns: (85mm, 1fr, 64mm, 0mm), anschrift(d), none, belegdaten(d), box(height: 34mm))
  v(8mm)
  // Titel „Rechnung RE-2026-014“ (Entwurf: graues „Entwurf“), danach die Abschnitte der Vorlage
  gr(17, lh: 1.2, text(weight: "bold", {
    txt(dok.titel)
    if hat-nummer(d) { " "; nummer(d) }
  }))
  fluss(abschnitte-fuer(d, nach: "summe"), abstand, a => abschnitt(d, a, akzent, girocode))
}

// Design „Formular“ für die Quittung: wie ein Quittungsblock aus dem Schreibwarenladen. A5 quer, gestrichelter
// Rahmen um das Blatt, Firmenkopf in Großbuchstaben, „QUITTUNG“, „Bezeichnung: Wert“-Zeilen, Zahlungsart zum
// Ankreuzen, Gesamtbetrag, kleiner Steuerhinweis, eine Unterschriftslinie. Aussehen wie das bisherige Design
// „Formular“ (src/lib/vorlagen/standard.ts, src/lib/latex/vorlage.ts: rahmen, firmenblock, quittung_felder).

#import "kladdy.typ": *

// Gestrichelter Rahmen 7 / 10 / 6 / 10 mm vom Papierrand (wie RAHMEN_MM.a5q), Striche 2 mm, Lücken 1,5 mm.
#let rahmen = place(top + left, dx: 10mm, dy: 7mm, rect(
  width: 210mm - 20mm,
  height: 148mm - 13mm,
  stroke: (paint: marke, thickness: 0.25mm, dash: (2mm, 1.5mm)),
))

// „Bezeichnung: Wert“ (\KForm)
#let form(bezeichnung, wert) = block(width: 100%, {
  gr(10.5, lh: 1.35, { text(weight: "bold", bezeichnung + ":"); " "; wert })
  v(2mm)
})

// Firmenkopf: Name groß in Versalien, „Inh. …“, Anschrift, Steuernummer, Telefon, E-Mail; Logo rechts (12 mm hoch).
#let firmenkopf(d, logo) = {
  let f = d.dokument.firma
  let kontakt = (
    verbinde((f.strasse, ort-zeile(f))),
    if f.steuernummer != "" { "Steuernr. " + f.steuernummer } else { "" },
    f.telefon,
    f.email,
  ).filter(z => z != "")
  let inhalt = {
    if f.name != "" { gr(17, lh: 1.15, text(weight: "bold", upper(txt(f.name)))) }
    if f.inhaber != "" { v(1mm); gr(9, lh: 1.4, txt("Inh. " + f.inhaber)) }
    if kontakt.len() > 0 { v(0.6mm); gr(8.5, lh: 1.4, kontakt.map(txt).join(linebreak())) }
  }
  if logo != none {
    grid(columns: (1fr, auto), column-gutter: 8mm, inhalt, align(right + top, logo-bild(logo, 12mm, 60mm)))
  } else { inhalt }
  v(2.5mm)
  line(length: 100%, stroke: 0.25mm + haar)
}

#let formular-felder(d) = {
  let dok = d.dokument
  // „Datum: …“ links, „Nr.: …“ rechts (je die halbe Breite)
  grid(
    columns: (1fr, 1fr),
    column-gutter: 8mm,
    form("Datum", txt(dok.datum)),
    form("Nr.", nummer(d)),
  )
  line(length: 100%, stroke: 0.25mm + haar)
  v(3mm)
  form("Erhalten von", kunde-einzeilig(dok.kunde))
  form("Für", quittung-fuer(d))
  form("Zahlungsart", zahlungswege(d))
  v(1mm)
  gr(13, lh: 1.3, text(weight: "bold", { "Gesamtbetrag: "; txt(dok.summen.gesamt) }))
  v(1mm)
  buchungs-nr(d)
}

#let formular(d, bilder) = {
  let dok = d.dokument
  let g = d.gestaltung
  let logo = if g.logo { bilder.logo } else { none }
  show: grundlage.with(d)
  set page(
    paper: "a5",
    flipped: true,
    margin: (top: 11mm, bottom: 10mm, x: 14mm),
    footer: seitenzahl(),
    footer-descent: 3mm,
    background: { rahmen; wasserzeichen(d, false) },
  )

  firmenkopf(d, logo)
  v(3.5mm)
  gr(18, lh: 1.2, text(weight: "bold", upper(txt(dok.titel))))
  v(3.5mm)
  formular-felder(d)
  if dok.steuerhinweis != "" { gr(6.5, text(fill: grau, txt(dok.steuerhinweis))) }
  if g.schlusstext != "" { v(3.5mm); gr(8, text(fill: grau, txt(g.schlusstext))) }
  // eine Unterschriftslinie über die ganze Breite, die Beschriftung darüber
  v(6mm)
  block(width: 100%, breakable: false, {
    gr(9, text(weight: "bold", "Unterschrift:"))
    v(11mm)
    line(length: 100%, stroke: 0.25mm + ink)
  })
}

// Design „Formular“ für die Quittung: wie ein Quittungsblock aus dem Schreibwarenladen. A5 quer, gestrichelter
// Rahmen um das Blatt, Firmenkopf in Großbuchstaben, „QUITTUNG“, „Bezeichnung: Wert“-Zeilen, Zahlungsart zum
// Ankreuzen, Gesamtbetrag, kleiner Steuerhinweis, eine Unterschriftslinie. Aussehen wie das bisherige Design
// „Formular“ (src/lib/vorlagen/standard.ts, src/lib/latex/vorlage.ts: rahmen, firmenblock, quittung_felder).
// Unter „QUITTUNG“ folgen die Abschnitte der Vorlage (ANLEITUNG §7.8), der kleine Steuerhinweis direkt nach den
// Quittungsangaben.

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
  v(1.6mm)
})

// Firmenkopf: Name groß in Versalien, darunter in zwei Zeilen „Inh. …“ mit Anschrift sowie Steuernummer, Telefon und
// E-Mail (wie ein Stempel; A5 quer ist knapp, eine normale Quittung soll auf eine Seite); Logo rechts (12 mm hoch).
#let firmenkopf(d, logo) = {
  let f = d.dokument.firma
  let kontakt = (
    verbinde((if f.inhaber != "" { "Inh. " + f.inhaber }, f.strasse, ort-zeile(f))),
    verbinde((if f.steuernummer != "" { "Steuernr. " + f.steuernummer }, f.telefon, f.email)),
  ).filter(z => z != "")
  let inhalt = {
    if f.name != "" { gr(15, lh: 1.15, text(weight: "bold", upper(txt(f.name)))) }
    if kontakt.len() > 0 { v(1mm); gr(8.5, lh: 1.4, kontakt.map(txt).join(linebreak())) }
  }
  if logo != none {
    grid(columns: (1fr, auto), column-gutter: 8mm, inhalt, align(right + top, logo-bild(logo, 12mm, 60mm)))
  } else { inhalt }
  v(2mm)
  line(length: 100%, stroke: 0.25mm + haar)
}

#let formular-felder(d) = {
  let dok = d.dokument
  // „Datum: …“ links, „Nr.: …“ rechts (je die halbe Breite)
  grid(
    columns: (1fr, 1fr),
    column-gutter: 8mm,
    form("Datum", wert(d, dok.datum, linie: schreib())),
    form("Nr.", if d.blanko { schreib() } else { nummer(d) }),
  )
  line(length: 100%, stroke: 0.25mm + haar)
  v(2mm)
  form("Erhalten von", if d.blanko { schreib() } else { kunde-einzeilig(dok.kunde) })
  form("Für", if d.blanko { schreib() } else { quittung-fuer(d) })
  form("Zahlungsart", zahlungswege(d))
  v(1mm)
  // Gesamtbetrag links, Buchungs-Nr. rechts in derselben Zeile
  grid(
    columns: (1fr, auto),
    column-gutter: 6mm,
    align: (left + bottom, right + bottom),
    gr(13, lh: 1.3, text(weight: "bold", { "Gesamtbetrag: "; wert(d, dok.summen.gesamt, linie: betrag-luecke(breite: 40mm)) })),
    if not d.blanko and dok.quittung.buchung_nr != "" {
      gr(8.5, text(fill: beschriftung, "Buchungs-Nr.")) + h(1.5mm) + gr(10, text(weight: "bold", txt(dok.quittung.buchung_nr)))
    },
  )
  v(1mm)
}

#let unterschrift = block(width: 100%, breakable: false, {
  gr(9, text(weight: "bold", "Unterschrift:"))
  v(9mm)
  line(length: 100%, stroke: 0.25mm + ink)
})

#let abschnitt(d, a, akzent) = {
  let t = a.typ
  if t == "quittungsangaben" { formular-felder(d) }
  else if t == "betrag_in_worten" { form("Betrag in Worten", wert(d, d.dokument.betrag_in_worten, linie: schreib())) }
  else if t == "steuerhinweis" { gr(6.5, text(fill: grau, txt(d.dokument.steuerhinweis))) }
  else if t == "positionen" { positionen-mini(d) }
  else if t == "summe" { summe-kurz(d, akzent) }
  // eine Unterschriftslinie über die ganze Breite, die Beschriftung darüber
  else if t == "unterschrift" { unterschrift }
  else if t == "betreff" { gr(10, text(weight: "bold", laeufe(a.text))) }
  else if t == "schlusstext" { gr(8, text(fill: grau, laeufe(a.text))) }
  else if t == "datenschutz" { gr(7, lh: 1.4, text(fill: grau, laeufe(a.text))) }
  else { gr(9.5, laeufe(a.text)) }
}

#let abstand(vorher, typ) = {
  if typ == "unterschrift" { 4mm }
  else if vorher == none { 3mm }
  else if vorher == "quittungsangaben" { 0mm }
  else { 3mm }
}

#let formular(d, bilder) = {
  let dok = d.dokument
  let g = d.gestaltung
  // der Quittungsblock ist schwarz-weiß: keine Akzentfarbe
  let akzent = ink
  let logo = if g.logo { bilder.logo } else { none }
  show: grundlage.with(d)
  set page(
    paper: "a5",
    flipped: true,
    margin: (top: 11mm, bottom: 10mm, x: 14mm),
    // Fußzeile innerhalb des gestrichelten Rahmens (der liegt 6 mm über der Papierkante)
    footer: fuss-a5(d),
    footer-descent: 0mm,
    background: { rahmen; wasserzeichen(d, false) },
  )

  firmenkopf(d, logo)
  v(2.5mm)
  gr(18, lh: 1.2, text(weight: "bold", upper(txt(dok.titel))))
  fluss(abschnitte-fuer(d, nach: "quittungsangaben"), abstand, a => abschnitt(d, a, akzent))
}

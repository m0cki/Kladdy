// Design „Klassisch“ für Quittung und Eigenbeleg: A5 quer, Titel in Akzentfarbe mit Linie, Angaben als Kacheln,
// zwei Unterschriftslinien am Seitenende. Aussehen wie das bisherige klassische Design (src/lib/vorlagen/standard.ts,
// src/lib/latex/vorlage.ts: quittung_felder, eigenbeleg_felder, unterschrift). Unter dem Titel folgen die
// Abschnitte der Vorlage (ANLEITUNG §7.8); Steuerhinweis direkt nach den Quittungsangaben, „Ausgestellt von“
// (§ 33 UStDV) nach dem letzten Abschnitt, eine Unterschrift am Ende steht am Seitenende.

#import "kladdy.typ": *

// Titel „Quittung“ links in Akzentfarbe (mit Logo: das Logo davor, 9 mm hoch), rechts „Nr. Q-2026-007“ (Entwurf:
// graues „Entwurf“, ohne Nummer: nichts), darunter eine Linie in Akzentfarbe. Das Logo kostet so keine Höhe.
#let titel-zeile(d, akzent, logo) = {
  grid(
    columns: (auto, auto, 1fr, auto),
    align: (left + bottom, left + bottom, left, right + bottom),
    if logo != none { logo-bild(logo, 9mm, 50mm) },
    if logo != none { h(4mm) },
    gr(18, lh: 1.2, text(weight: "bold", fill: akzent, txt(d.dokument.titel))),
    if hat-nummer(d) { gr(10.5, text(weight: "bold", { "Nr. "; nummer(d) })) },
  )
  v(1.8mm)
  line(length: 100%, stroke: 0.45mm + akzent)
}

#let quittung-felder(d, worte) = {
  let dok = d.dokument
  raster(
    feld("Betrag", gr(15, lh: 1.3, text(weight: "bold", txt(dok.summen.gesamt)))),
    feld("Datum", txt(dok.datum)),
    feld("Zahlungsart", txt(dok.zahlungsweg_text)),
  )
  if worte { feld("Betrag in Worten", txt(dok.betrag_in_worten)) }
  feld("Erhalten von", kunde-einzeilig(dok.kunde))
  feld("Für", quittung-fuer(d))
  buchungs-nr(d)
}

#let eigenbeleg-felder(d, worte) = {
  let dok = d.dokument
  let fehlt = leer-text("fehlt")
  if dok.eigenbeleg.untertitel != "" {
    v(-1mm)
    gr(8, text(fill: grau, txt(dok.eigenbeleg.untertitel)))
    v(3mm)
  }
  raster(
    feld("Betrag", gr(15, lh: 1.3, text(weight: "bold", txt(dok.summen.gesamt)))),
    feld("Datum der Zahlung", txt(dok.datum)),
    feld("Zahlungsart", txt(dok.zahlungsweg_text)),
  )
  if worte { feld("Betrag in Worten", txt(dok.betrag_in_worten)) }
  let k = dok.kunde
  let adresse = verbinde((k.zusatz, k.strasse, k.ort), trenner: ", ")
  raster(
    feld("Zahlungsempfänger", if k.name == "" { fehlt } else {
      txt(k.name)
      if adresse != "" { v(0.4mm); gr(8.5, txt(adresse)) }
    }),
    feld("Grund für den Eigenbeleg", txt(dok.eigenbeleg.grund)),
  )
  feld("Gegenstand / Zweck der Ausgabe", if dok.betreff == "" { fehlt } else { txt(dok.betreff) })
  if dok.eigenbeleg.gebucht_als != "" { gr(8, text(fill: grau, txt("Gebucht als " + dok.eigenbeleg.gebucht_als))); v(3mm) }
}

// § 33 UStDV: vollständiger Name und Anschrift des leistenden Unternehmers (Quittung) bzw. wer den Eigenbeleg
// ausstellt.
#let ausgestellt(d) = {
  let f = d.dokument.firma
  gr(8.5, if d.art == "quittung" {
    txt("Ausgestellt von " + verbinde((f.name, f.strasse, ort-zeile(f))))
    let inh = verbinde((if f.inhaber != "" { "Inh. " + f.inhaber }, if f.steuernummer != "" { "Steuernr. " + f.steuernummer }))
    if inh != "" { linebreak(); txt(inh) }
  } else {
    txt("Ausgestellt von " + verbinde((f.inhaber, f.name, f.strasse, ort-zeile(f))))
  })
}

#let unterschrift(d) = {
  let f = d.dokument.firma
  let wer = if d.art == "eigenbeleg" { f.inhaber } else { f.name }
  unterschrift-zwei(txt(d.dokument.unterschrift.ort_datum), "Ort, Datum", txt(verbinde(("Unterschrift", wer), trenner: " ")))
}

#let abschnitt(d, a, akzent) = {
  let t = a.typ
  if t == "quittungsangaben" { quittung-felder(d, a.worte) }
  else if t == "eigenbelegangaben" { eigenbeleg-felder(d, a.worte) }
  else if t == "betrag_in_worten" { feld("Betrag in Worten", txt(d.dokument.betrag_in_worten)) }
  else if t == "steuerhinweis" { gr(8.5, txt(d.dokument.steuerhinweis)) }
  else if t == "ausgestellt" { ausgestellt(d) }
  else if t == "positionen" { positionen-mini(d) }
  else if t == "summe" { summe-kurz(d, akzent) }
  else if t == "unterschrift" { unterschrift(d) }
  else if t == "betreff" { gr(10, text(weight: "bold", laeufe(a.text))) }
  else if t == "schlusstext" { gr(8, text(fill: grau, laeufe(a.text))) }
  else if t == "datenschutz" { gr(7, lh: 1.4, text(fill: grau, laeufe(a.text))) }
  else { gr(9.5, laeufe(a.text)) }
}

// Die Felder enden mit eigenem Abstand (3 mm); sonst 3,5 mm wie bisher.
#let abstand(vorher, typ) = {
  if vorher == none { 3.5mm }
  else if vorher in ("quittungsangaben", "eigenbelegangaben", "betrag_in_worten") { 0mm }
  else { 3.5mm }
}

#let klassisch-a5(d, bilder) = {
  let g = d.gestaltung
  let akzent = rgb(g.akzent)
  let logo = if g.logo { bilder.logo } else { none }
  show: grundlage.with(d)
  set page(
    paper: "a5",
    flipped: true,
    margin: (top: 11mm, bottom: 10mm, x: 14mm),
    footer: seitenzahl(),
    footer-descent: 3mm,
    background: wasserzeichen(d, false),
  )

  titel-zeile(d, akzent, logo)
  let liste = abschnitte-fuer(d, nach: "quittungsangaben", worte-einbetten: true)
  // eine Unterschrift am Ende steht am Seitenende, „Ausgestellt von“ davor
  let unten = liste.len() > 0 and liste.last().typ == "unterschrift"
  if unten { liste = liste.slice(0, -1) }
  liste.push((typ: "ausgestellt", text: (), girocode: false, worte: false))
  fluss(liste, abstand, a => abschnitt(d, a, akzent))
  if unten {
    // mindestens 6 mm Abstand zum Inhalt
    v(6mm)
    v(1fr)
    unterschrift(d)
  }
}

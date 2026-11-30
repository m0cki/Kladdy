// Design „Klassisch“ für Quittung und Eigenbeleg: A5 quer, Titel in Akzentfarbe mit Linie, Angaben als Kacheln,
// zwei Unterschriftslinien am Seitenende. Aussehen wie das bisherige klassische Design (src/lib/vorlagen/standard.ts,
// src/lib/latex/vorlage.ts: quittung_felder, eigenbeleg_felder, unterschrift).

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

#let quittung-felder(d) = {
  let dok = d.dokument
  raster(
    feld("Betrag", gr(15, lh: 1.3, text(weight: "bold", txt(dok.summen.gesamt)))),
    feld("Datum", txt(dok.datum)),
    feld("Zahlungsart", txt(dok.zahlungsweg_text)),
  )
  feld("Betrag in Worten", txt(dok.betrag_in_worten))
  feld("Erhalten von", kunde-einzeilig(dok.kunde))
  feld("Für", quittung-fuer(d))
  buchungs-nr(d)
}

#let eigenbeleg-felder(d) = {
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
  feld("Betrag in Worten", txt(dok.betrag_in_worten))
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
  if dok.eigenbeleg.gebucht_als != "" { gr(8, text(fill: grau, txt("Gebucht als " + dok.eigenbeleg.gebucht_als))) }
}

#let klassisch-a5(d, bilder) = {
  let dok = d.dokument
  let f = dok.firma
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
  v(3.5mm)
  if d.art == "eigenbeleg" { eigenbeleg-felder(d) } else { quittung-felder(d) }

  if d.art == "quittung" {
    if dok.steuerhinweis != "" { gr(8.5, txt(dok.steuerhinweis)) }
    if g.schlusstext != "" { v(3.5mm); gr(8, text(fill: grau, txt(g.schlusstext))) }
    // § 33 UStDV: vollständiger Name und Anschrift des leistenden Unternehmers
    v(3.5mm)
    gr(8.5, {
      txt("Ausgestellt von " + verbinde((f.name, f.strasse, ort-zeile(f))))
      let inh = verbinde((if f.inhaber != "" { "Inh. " + f.inhaber }, if f.steuernummer != "" { "Steuernr. " + f.steuernummer }))
      if inh != "" { linebreak(); txt(inh) }
    })
  } else {
    if g.schlusstext != "" { v(3.5mm); gr(8, text(fill: grau, txt(g.schlusstext))) }
    v(3.5mm)
    gr(8.5, txt("Ausgestellt von " + verbinde((f.inhaber, f.name, f.strasse, ort-zeile(f)))))
  }

  // Unterschrift am Seitenende, mindestens 6 mm Abstand zum Inhalt
  v(6mm)
  v(1fr)
  let wer = if d.art == "eigenbeleg" { f.inhaber } else { f.name }
  unterschrift-zwei(txt(dok.unterschrift.ort_datum), "Ort, Datum", txt(verbinde(("Unterschrift", wer), trenner: " ")))
}

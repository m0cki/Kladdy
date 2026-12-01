// Gemeinsame Bausteine der Beleg-Designs (ANLEITUNG §7.7, Typst-Umstieg Phase 1).
//
// Sicherheitsregel: Werte des Belegs kommen nur aus `daten.json` (json(...)) und sind Strings bzw. Wahrheitswerte.
// Sie werden ausschließlich als Text gesetzt (Funktion `txt`), nie als Markup gelesen, nie ausgewertet. Diese
// Dateien enthalten keine Daten eines Belegs und werden nie aus Nutzerwerten zusammengesetzt.
//
// Maße und Farben wie das Papierblatt der Vorschau (src/styles/blatt.css) und der bisherige LaTeX-Satz
// (src/lib/latex/vorlage.ts).

#let ink = rgb("#16181d")
#let grau = rgb("#6b7280")
#let beschriftung = rgb("#4b5563")
#let haar = rgb("#d5d8de")
#let leer = rgb("#9ca3af")
#let kasten = rgb("#f3f4f6")
#let marke = rgb("#a3a8b1")
#let qr-hell = rgb("#ffffff")

#let schrift = "TeX Gyre Heros"

// Zeilenhöhe wie LaTeX mit \strut bzw. CSS `line-height`: jede Zeile ist genau lh × Schriftgröße hoch (70 % über,
// 30 % unter der Grundlinie), ohne Durchschuss dazwischen. So haben Absätze, Raster und Tabellenzellen dieselben
// Abstände wie das Blatt der Vorschau und der bisherige LaTeX-Satz.
#let zeile-oben(lh) = 0.7 * lh * 1em
#let zeile-unten(lh) = -0.3 * lh * 1em

// Text in einer Größe (pt) mit Zeilenhöhe (Standard 1,42 wie das Blatt).
#let gr(pt, lh: 1.42, body) = {
  set text(size: pt * 1pt, top-edge: zeile-oben(lh), bottom-edge: zeile-unten(lh))
  body
}

// Wert aus daten.json als Text: Zeilenumbrüche werden Zeilenwechsel, sehr lange Wörter (z. B. URLs ohne
// Leerzeichen, ab 25 Zeichen) bekommen alle 24 Zeichen eine unsichtbare Umbruchstelle, damit nichts über den Rand läuft.
#let txt(s) = {
  let s = if s == none { "" } else { str(s) }
  s.split("\n").map(z => z.replace(regex("\\S{25,}"), m => m.text.clusters().chunks(24).map(c => c.join()).join("\u{200B}"))).join(linebreak())
}

#let leer-text(s) = text(fill: leer, style: "italic", s)

// Blanko-Formular zum Ausfüllen von Hand (`d.blanko`, ANLEITUNG §7.8): Schreiblinien statt der Werte des Belegs.
// Kurze Linie im Text (Platzhalter, Nummer, Datum), Linie bis zum Zeilenende und Schreibfeld (7 mm hoch, ganze Breite).
#let luecke(breite: 30mm) = box(width: breite, height: 0.9em, baseline: 0.6mm, stroke: (bottom: 0.25mm + ink))
#let schreib() = box(width: 1fr, height: 0.9em, baseline: 0.6mm, stroke: (bottom: 0.25mm + ink))
#let schreibfeld(hoehe: 7mm) = block(width: 100%, height: hoehe, stroke: (bottom: 0.25mm + ink))
// Betrag zum Eintragen: Linie, dahinter „€“.
#let betrag-luecke(breite: 35mm) = luecke(breite: breite) + "\u{00A0}€"

// Aufgelöster Text eines Abschnitts (Liste von Textteilen mit fett, kursiv, unterstrichen, entwurf). Jeder Teil wird
// nur als Text gesetzt (txt); die Formatierung kommt aus Wahrheitswerten, nie aus dem Text.
#let laeufe(teile) = teile.map(l => if l.luecke { luecke() } else {
  let t = txt(l.text)
  if l.fett { t = text(weight: "bold", t) }
  if l.kursiv { t = text(style: "italic", t) }
  if l.unterstrichen { t = underline(offset: 1.5pt, stroke: 0.5pt, t) }
  if l.entwurf { t = leer-text(t) }
  t
}).join()

// Abschnitte für den Satz vorbereiten: Zahlung nur auf offenen Rechnungen (nicht Storno), Steuerhinweis als eigener
// Eintrag direkt nach `nach` (fehlt der, am Ende vor einer letzten Unterschrift), „Betrag in Worten“ direkt nach den Angaben wird mit ihnen gesetzt
// (`worte`), wenn `worte-einbetten`.
#let abschnitte-fuer(d, nach: none, worte-einbetten: false) = {
  let roh = d.abschnitte.filter(a => a.typ != "zahlung" or (d.art == "rechnung" and not d.dokument.storno))
  let liste = ()
  let i = 0
  while i < roh.len() {
    let a = roh.at(i)
    let angaben = a.typ == "quittungsangaben" or a.typ == "eigenbelegangaben"
    if worte-einbetten and angaben and i + 1 < roh.len() and roh.at(i + 1).typ == "betrag_in_worten" {
      liste.push((..a, worte: true))
      i += 2
    } else {
      liste.push((..a, worte: false))
      i += 1
    }
  }
  // der Eigenbeleg ist keine Rechnung: kein Steuerhinweis
  if d.dokument.steuerhinweis != "" and d.art != "eigenbeleg" {
    let hinweis = (typ: "steuerhinweis", text: (), girocode: false, worte: false)
    let stelle = liste.position(a => a.typ == nach)
    if stelle != none { liste.insert(stelle + 1, hinweis) }
    else if liste.len() > 0 and liste.last().typ == "unterschrift" { liste.insert(liste.len() - 1, hinweis) }
    else { liste.push(hinweis) }
  }
  liste
}

// Abschnitte nacheinander setzen; `abstand(vorher, typ)` gibt den Abstand davor (vorher = none beim ersten).
#let fluss(liste, abstand, setze) = {
  let vorher = none
  for a in liste {
    v(abstand(vorher, a.typ))
    setze(a)
    vorher = a.typ
  }
}

// Nummer im Titel und in den Belegdaten: im Entwurf ein graues „Entwurf“, ohne Nummer ausgestellt nichts, im
// Blanko-Formular eine Linie (die Nummer schreibt man von Hand ein).
#let nummer(d) = {
  if d.blanko { luecke(breite: 28mm) } else if d.dokument.nummer != "" { txt(d.dokument.nummer) } else if d.entwurf { leer-text("Entwurf") } else { none }
}
#let hat-nummer(d) = d.blanko or d.dokument.nummer != "" or d.entwurf

// Wert des Belegs als Text, im Blanko-Formular stattdessen `linie` (Standard: kurze Linie).
#let wert(d, s, linie: auto) = if d.blanko { if linie == auto { luecke() } else { linie } } else { txt(s) }

// Nicht leere Teile mit Trennzeichen verbinden („Lindenweg 12 · 12345 Musterstadt“).
#let verbinde(teile, trenner: " · ") = teile.filter(t => t != none and t != "").join(trenner, default: "")

#let ort-zeile(f) = verbinde((f.plz, f.ort), trenner: " ")

// Logo höchstens `hoehe` hoch und `max-breite` breit, Seitenverhältnis bleibt.
#let logo-bild(bytes, hoehe, max-breite) = context {
  let bild = image(bytes, height: hoehe)
  if measure(bild).width > max-breite { image(bytes, width: max-breite) } else { bild }
}

// Wasserzeichen ENTWURF bzw. STORNIERT hinter dem Text (wie .sh-wm in blatt.css, deckende Farben auf weißem Papier).
#let wasserzeichen(d, a4) = {
  // das Blanko-Formular ist kein Beleg: nie ein Wasserzeichen
  let wort = if d.blanko { none } else if d.storniert { "STORNIERT" } else if d.entwurf { "ENTWURF" } else { none }
  if wort == none { return none }
  let farbe = if d.storniert { rgb("#fae3e3") } else { rgb("#f2f2f3") }
  let rand = if d.storniert { rgb("#fbe7e7") } else { rgb("#f3f3f4") }
  align(center + horizon, rotate(-33deg, reflow: false, box(
    stroke: (if a4 { 2.4mm } else { 1.6mm }) + rand,
    radius: 6mm,
    inset: (x: 9mm, y: 2mm),
    text(size: if a4 { 92pt } else { 58pt }, weight: "bold", fill: farbe, tracking: 0.1em, top-edge: "cap-height", bottom-edge: "baseline", wort),
  )))
}

// Seitenzahl „Seite x von y“, nur wenn der Beleg mehr als eine Seite hat.
#let seitenzahl() = context {
  let gesamt = counter(page).final().first()
  if gesamt > 1 {
    align(right, gr(7, text(fill: grau, "Seite " + str(counter(page).get().first()) + " von " + str(gesamt))))
  }
}

// Feld mit Bezeichnung darüber (Kacheln der Quittung und des Eigenbelegs, \KFeld).
#let feld(bezeichnung, wert) = block(width: 100%, {
  gr(8.5, text(fill: beschriftung, bezeichnung))
  v(0.6mm)
  gr(11, lh: 1.3, wert)
  v(3mm)
})

// Raster der Felder: drei Spalten 1,35 : 1 : 1 bzw. zwei gleiche, 8 mm Abstand.
#let raster(..felder) = {
  let f = felder.pos()
  let spalten = if f.len() == 3 { (1.35fr, 1fr, 1fr) } else { (1fr,) * f.len() }
  grid(columns: spalten, column-gutter: 8mm, ..f)
}

// Ankreuzfeld 3 mm, angekreuzt mit einem Kreuz (nicht nur Farbe).
#let kaestchen(an) = box(width: 3mm, height: 3mm, baseline: 0.35mm, stroke: 0.25mm + ink, {
  if an {
    place(line(start: (0.45mm, 0.45mm), end: (2.55mm, 2.55mm), stroke: 0.3mm + ink))
    place(line(start: (0.45mm, 2.55mm), end: (2.55mm, 0.45mm), stroke: 0.3mm + ink))
  }
})

#let kreuz(an, wort) = box(kaestchen(an) + h(1.5mm) + wort)

#let zahlungswege(d) = {
  let w = d.dokument.zahlungsweg
  // im Blanko-Formular alle leer; zwischen den Kästchen darf die Zeile umbrechen
  let abstand = if d.blanko { h(2.5mm) + " " } else { h(5mm) }
  (kreuz(w == "bar", "Bar"), kreuz(w == "bank", "Überweisung"), kreuz(w == "paypal", "PayPal")).join(abstand)
}

// „Erhalten von“: Name, dahinter die Anschrift in einer Zeile.
#let kunde-einzeilig(k) = txt(verbinde((k.anzeige, verbinde((k.zusatz, k.strasse, k.ort), trenner: ", ")), trenner: ", "))

// Leere Zeilen zum Eintragen (Blanko-Formular): `n` Linien über die ganze Breite.
#let leere-zeilen(n, hoehe: 6mm) = for _ in range(n) { block(width: 100%, height: hoehe, stroke: (bottom: 0.2mm + haar)) }

// Kurze Positionsliste der Quittung („3 Std. ×  Heckenschnitt …  135,00 €“, \KPositionMini).
#let positionen-mini(d) = if d.blanko { leere-zeilen(4) } else { gr(9, table(
  columns: (auto, 1fr, auto),
  stroke: none,
  inset: (x, y) => (left: if x == 0 { 0pt } else if x == 1 { 2.5mm } else { 3mm }, right: 0pt, y: 0.4mm),
  align: (x, y) => if x == 2 { right + top } else { left + top },
  ..d.dokument.positionen.map(p => (
    text(fill: grau, txt(verbinde((p.menge, p.einheit), trenner: "\u{00A0}")) + "\u{00A0}×"),
    txt(p.beschreibung),
    txt(p.gesamt),
  )).flatten(),
)) }

// „Für“: mehrere Positionen ⇒ Betreff und kurze Liste, sonst der fertige Text.
#let quittung-fuer(d) = {
  if d.dokument.positionen.len() > 1 {
    if d.dokument.betreff != "" { txt(d.dokument.betreff); linebreak() }
    v(1mm)
    positionen-mini(d)
  } else { txt(d.dokument.quittung.fuer) }
}

#let buchungs-nr(d) = {
  if not d.blanko and d.dokument.quittung.buchung_nr != "" {
    v(1mm)
    gr(8.5, text(fill: beschriftung, "Buchungs-Nr.")) + h(1.5mm) + gr(10, text(weight: "bold", txt(d.dokument.quittung.buchung_nr)))
    v(1mm)
  }
}

// Gesamtbetrag auf A5 (Quittung, Eigenbeleg): Zeilen darüber (Regelbesteuerung), dann fett mit Linie.
#let summe-kurz(d, akzent) = block(breakable: false, width: 100%, gr(9.5, {
  for z in d.dokument.summen.zeilen {
    grid(columns: (1fr, auto), txt(z.label), txt(z.betrag))
    v(0.8mm)
  }
  block(width: 100%, inset: (y: 1.2mm), stroke: (top: 0.25mm + ink), grid(
    columns: (1fr, auto),
    text(weight: "bold", "Gesamtbetrag"),
    text(weight: "bold", fill: akzent, wert(d, d.dokument.summen.gesamt, linie: betrag-luecke())),
  ))
}))

// Unterschrift mit zwei Linien: links „Ort, Datum“ (vorausgefüllt), rechts die Unterschrift.
#let unterschrift-zwei(oben-links, unten-links, unten-rechts) = {
  let spalte(oben, unten) = block(width: 100%, {
    // auch ohne Text eine volle Zeile hoch (\strut)
    gr(9.5, pad(left: 1mm, { oben; "\u{200B}" }))
    v(1mm)
    line(length: 100%, stroke: 0.25mm + ink)
    v(1mm)
    gr(7.5, text(fill: grau, unten))
  })
  v(2mm)
  block(breakable: false, grid(columns: (1fr, 1fr), column-gutter: 14mm, spalte(oben-links, unten-links), spalte(none, unten-rechts)))
}

// Grundeinstellungen jedes Belegs.
// Dokumentdatum im PDF = Belegdatum (geprüft in typst_beleg.rs), kein Zeitstempel: gleicher Beleg ⇒ gleiche Bytes.
#let grundlage(d, body) = {
  let (jahr, monat, tag) = d.dokument.datum_iso.split("-").map(int)
  set document(
    title: verbinde((d.dokument.titel, d.dokument.nummer), trenner: " "),
    author: if d.dokument.firma.name != "" { (d.dokument.firma.name,) } else { () },
    date: datetime(year: jahr, month: monat, day: tag),
  )
  set text(font: schrift, size: 10pt, fill: ink, lang: "de", region: "DE", number-width: "tabular", hyphenate: false,
    top-edge: zeile-oben(1.42), bottom-edge: zeile-unten(1.42))
  set par(leading: 0pt, spacing: 0pt, justify: false)
  set block(spacing: 0pt)
  set table.cell(breakable: false)
  body
}

// Fußzeile der A5-Designs: links die eigene Zeile der Vorlage (klein, grau), rechts „Seite x von y“ ab zwei Seiten.
// Steht im unteren Rand, kostet also keine Höhe im Blatt (die A5-Belege sind oft schon voll).
#let fuss-a5(d) = grid(
  columns: (1fr, auto),
  column-gutter: 6mm,
  align: (left + bottom, right + bottom),
  if d.gestaltung.fusszeile != "" { gr(6.5, lh: 1.25, text(fill: grau, txt(d.gestaltung.fusszeile))) },
  seitenzahl(),
)

// Einstieg: liest den Druckauftrag aus sys.inputs (daten = JSON als Bytes, logo und girocode = Bilddaten) und wählt
// das Design. Diese Datei und die Designs sind fest im Programm (include_str!) und enthalten keine Belegdaten; jeder
// Wert aus daten wird nur als Text gesetzt (kladdy.typ, Funktion txt). ANLEITUNG §7.7.

#import "klassisch-a4.typ": klassisch-a4
#import "klassisch-a5.typ": klassisch-a5
#import "formular.typ": formular

#let daten = json(sys.inputs.daten)
#let bilder = (
  logo: sys.inputs.at("logo", default: none),
  girocode: sys.inputs.at("girocode", default: none),
)

#if daten.design == "formular" and daten.art == "quittung" {
  formular(daten, bilder)
} else if daten.art == "rechnung" or daten.art == "angebot" {
  klassisch-a4(daten, bilder)
} else {
  klassisch-a5(daten, bilder)
}

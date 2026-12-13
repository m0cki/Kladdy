# Kladdy – Bauanleitung für eine macOS-App zum Kleingewerbe

> **Wofür ist diese Datei?** Sie ist die vollständige Vorlage, um die App in einer **Claude-Code-Session auf dem Mac**
> bauen zu lassen. Claude soll sie zuerst ganz lesen und dann Phase für Phase umsetzen (§10).
> Name: **Kladdy** (bis 12.10.2026 Arbeitstitel „Gewerbebuch“). Der Name spielt auf die *Kladde* an, das Heft, in das
> Kaufleute früher jeden Vorgang zuerst eingetragen haben. Stand: 12.10.2026.
>
> **Klickbarer Prototyp:** Im Ordner `prototyp/` neben dieser Datei liegt ein HTML-Prototyp (wie bei PowerAnalytic).
> `prototyp/index.html` im Browser öffnen. Er ist die **visuelle und funktionale Referenz**. Die echte App soll so aussehen
> und sich so verhalten. Alle Ansichten, Farben, Abstände, Diagramme und Abläufe dort gelten als Vorgabe. Bei Widersprüchen
> gilt diese Anleitung für Fachliches und Technik, der Prototyp für Aussehen und Bedienung.
>
> | Prototyp-Datei | Was Claude daraus übernehmen soll |
> |---|---|
> | `css/styles.css` | Design-Tokens und alle Basis-Bausteine (1:1 nach `src/styles/`) |
> | `js/data.js` | Beispiel für Datenmodell, Zahlungswege, Kategorien mit Stichworten, Kunden, Demo-Daten (für den Demo-Modus) |
> | `js/core.js` | Shell mit 5 Menüpunkten, **ein** Erfassen-Weg, Suche/Befehlspalette, Zeitraum-Logik, Umschalter der Auswertung, **Vorschau-Modell `prognose()`** |
> | `js/charts.js` | Diagramm-Regeln und -Aussehen (Balken, Fläche, Prognose, Donut, Sparkline) |
> | `js/qr.js` | GiroCode/EPC-Payload + QR-Encoder (gegen zwei unabhängige Decoder getestet) |
> | `js/formula.js` | Formel-Sprache: Grammatik, Funktionen, Fehlermeldungen (mit 4.600 Testfällen geprüft) |
> | `js/beleg.js` | Regeln der Belegerkennung (Betrag, Datum, Geschäft, Nummer, Kategorie) |
> | `js/pages/*.js` | jede Ansicht: `buchungen.js` (Ein- & Ausgänge + Erfassen-Schublade), `termine.js` (Termine + Termin-Schublade), `belege.js` (Belege + Maske, enthält die Bausteine `App.sheet.BLOCKS`), `vorlagen.js`, `kunden.js`, Auswertung: `ueberblick.js`, `liquiditaet.js`, `kennzahlen.js`, `steuer.js` |
> | `../beispiel-belege/*.pdf` | Test-PDFs zum Ausprobieren von Drag & Drop |
> | `../download-seite/` | fertige Download-Webseite (GitHub Pages) mit Installationsanleitung, Impressum- und Datenschutz-Muster (§3.2) |
>
> Die Steuerinfos in §2 sind recherchiert, aber **keine Steuerberatung**. Werte ändern sich, deshalb sind sie in der App pro Jahr editierbar.

---

## Inhalt

0. So benutzt du diese Datei
1. Was die App können soll
2. Fachlicher Hintergrund: Was ein Kleingewerbe festhalten muss
3. Technik-Entscheidungen
4. Projektstruktur
5. Datenmodell
6. Seiten & Funktionen
7. Vorlagen-Baukasten & PDF-Export (Satz mit Typst seit §7.7; frühere LaTeX-Beispiele als Verlauf)
8. Formel-Editor für eigene Kennzahlen
9. Design-System (aus PowerAnalytic übernommen)
10. Umsetzung in Phasen (fertige Prompts + Abnahme)
11. Inhalt für `CLAUDE.md`
12. Weitere Ideen (Backlog)
13. Quellen

---

## 0. So benutzt du diese Datei

1. **Den ganzen Ordner mit dieser Anleitung auf den Mac bringen** (AirDrop, iCloud Drive, USB-Stick). Er enthält diese
   Anleitung (`ANLEITUNG.md`), den Prototyp (`prototyp/`), Test-PDFs (`beispiel-belege/`) und die Download-Webseite
   (`download-seite/`). Im neuen Projekt den Prototyp unter `referenz/prototyp/`, die Test-PDFs unter
   `referenz/beispiel-belege/` und die Webseite unter `referenz/download-seite/` ablegen.
   Die wichtigsten Design-Werte stehen zusätzlich vollständig in §9.
2. **Voraussetzungen auf dem Mac installieren** (Terminal):
   ```bash
   xcode-select --install                                   # Apple-Entwicklerwerkzeuge
   /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
   brew install node                                        # Node (LTS ≥ 22); der PDF-Satz (Typst) ist eingebaut
   curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh   # Rust (für Tauri)
   curl -fsSL https://claude.ai/install.sh | bash           # Claude Code, falls noch nicht installiert
   ```
3. **Projektordner anlegen**, diese Datei als `ANLEITUNG.md` hineinlegen, im Ordner `claude` starten.
4. **Erster Prompt** (danach die Prompts aus §10 der Reihe nach):
   > Lies `ANLEITUNG.md` vollständig und sieh dir den Prototyp in `referenz/prototyp/` an (Code + im Browser).
   > Lege `CLAUDE.md` mit dem Inhalt aus §11 an. Setze dann **Phase 0** um und sag mir am Ende, was ich in der
   > laufenden App prüfen soll.

Tipp: Nach jeder Phase die App selbst ausprobieren und erst dann die nächste Phase starten. Mit Git arbeiten
(`git init` in Phase 0), damit jede Phase ein sauberer Commit ist.

---

## 1. Was die App können soll

**In einem Satz:** Eine schöne, schnelle, rein lokale Mac-App, in der ich alle geschäftlichen Ein- und Ausgänge meines
Kleingewerbes festhalte, Belege per Drag & Drop ablege (Betrag, Datum, Geschäft werden erkannt), Rechnungen und Quittungen
mit laufender Nummer in einer **Eingabemaske** erstelle und direkt als PDF drucke (Vorlagen per **Baukasten**, der Satz mit Typst
läuft unsichtbar im Hintergrund), sehe, wann ich bei welchem **Kunden** war, eine **Vorschau der nächsten 90 Tage** habe, mir **eigene
Kennzahlen per Formel** baue und am Jahresende alles für die **EÜR** fertig habe, auch als **Export**.
Also „Excel-Erfassung, nur in schön und mit Hirn“.

**Grundsatz: jede Funktion genau einmal, Statistik nur in der Auswertung.** Erfasst wird ausschließlich über den Button
**„+ Erfassen“** im Kopf von Ein- & Ausgänge (⌘N geht von überall). Listen zeigen Listen, keine Summen-Kacheln. Es gibt **keine Konten/Kontostände**: Als
Kleinunternehmer ist das Geschäftskonto meist das Privatkonto. Erfasst werden nur die geschäftlichen Ein- und Ausgänge,
jeweils mit **Zahlungsweg** (Bar · Überweisung/Karte · PayPal).

Das Menü hat genau fünf Punkte (alle im Prototyp zu sehen):

| Menüpunkt | Inhalt |
|---|---|
| **Ein- & Ausgänge** (Startseite) | ruhige Liste aller geschäftlichen Zahlungen (Datum · Beleg-Nr. · Beschreibung + Kunde/Geschäft · Kategorie · Zahlungsweg · Betrag), Filter, Suche. **Beleg-PDF aufs Fenster ziehen ⇒ Erfassen-Schublade öffnet sich vorausgefüllt** |
| **Termine** | Kundentermine (Agenda), auf Wunsch mit **vorbereiteter Quittung**; nach dem Termin abhaken, dann „Quittung ausstellen“ über die Erfassen-Schublade; bei Absage wird die Vorbereitung verworfen |
| **Belege** | Liste aller Belege nach laufender Nummer (Filter Alle · Offen · Bezahlt, Zeitraum Monat · Quartal · Jahr · Gesamt, Status per Klick aufs Badge), **Eingabemaske mit Live-Vorschau**, Pflichtangaben-Check, **GiroCode (QR)** auf der Rechnung, **Drucken / PDF**; Button **Vorlagen** führt zum **Baukasten** (seit §7.9 Abschnitte-Editor: Design, Abschnitte an/aus, sortieren, Texte; Vorschau mit Typst) |
| **Kunden** | jeder Kunde einer Quittung/Rechnung, mit **Verlauf**: wann man dort war, was gemacht wurde, Betrag, Beleg; Notiz („Hund im Garten“), Kontaktdaten. Keine Lieferanten |
| **Auswertung** | **großer Umschalter** mit vier Reitern: **Überblick** (Status, Kennzahlen des Zeitraums, Diagramme, angeheftete Kennzahlen) · **Liquidität** (was in 30/60/90 Tagen rein- und rausgeht) · **Kennzahlen** (eigene Formeln, z. B. `TEILEN(GEWINN(); EINNAHMEN(); 0)`) · **Steuer & Export** (EÜR, Wareneingangsbuch, Kleinunternehmer-Check, CSV/PDF-Export) |
| ⚙ **Einstellungen** (nur oben rechts) | Beleg bei Einnahmen (Quittung oder Rechnung), Firmendaten, Steuerstatus, Nummernkreise, Steuer-Kennwerte pro Jahr, Darstellung (Hell/Dunkel/System, Themes wie PowerAnalytic), Daten & Backup |

**Verteilung:** als `.dmg` zum Herunterladen für eigene Macs bzw. Bekannte, mit **Updates aus der App heraus**; alle Daten
bleiben lokal in einer SQLite-Datei auf dem Mac (§3.2).

Nicht-Ziele (bewusst weggelassen): keine doppelte Buchführung/Bilanz, kein Kassensystem (TSE), keine Cloud,
keine Mehrbenutzer. Alles bleibt lokal auf dem Mac.

---

## 2. Fachlicher Hintergrund: Was ein Kleingewerbe festhalten muss

### 2.1 Zwei Begriffe, die oft verwechselt werden

- **Kleingewerbe** = Gewerbe ohne Handelsregistereintrag (Gewerberecht). Gewinnermittlung per
  **Einnahmen-Überschuss-Rechnung (EÜR)**, abgegeben als **Anlage EÜR** mit der Einkommensteuererklärung (+ Anlage G).
  Eine Bilanz ist erst ab 800.000 € Umsatz oder 80.000 € Gewinn Pflicht (§ 141 AO).
- **Kleinunternehmer** (§ 19 UStG) = Sonderregel der **Umsatzsteuer**. Seit 2025: Vorjahresumsatz ≤ **25.000 €**
  und laufendes Jahr ≤ **100.000 €**. Wird die 100.000-€-Grenze im laufenden Jahr überschritten, gilt die Regelbesteuerung
  **sofort ab dem Umsatz, der die Grenze überschreitet**, nicht erst im Folgejahr. Kleinunternehmer-Umsätze sind seit 2025
  steuerfrei. Seit dem Steuerjahr 2024 entfällt für Kleinunternehmer grundsätzlich die Umsatzsteuer-Jahreserklärung.

**Die App unterstützt beide Modi** (Einstellung „Umsatzsteuer: Kleinunternehmer | Regelbesteuerung“).
Standard ist Kleinunternehmer. Im Kleinunternehmer-Modus gibt es keine USt-Felder, alle Beträge sind Endbeträge
(Ausgaben brutto, da kein Vorsteuerabzug).

### 2.2 Was festgehalten werden muss und wie die App das abdeckt

| Was | Warum | Umsetzung in der App |
|---|---|---|
| **Jede Betriebseinnahme und -ausgabe einzeln**: Datum, Betrag, Gegenpartei, Zweck, Beleg | Grundlage der EÜR. Es zählt das **Zahlungsdatum** (Zufluss-/Abflussprinzip, § 11 EStG) | Buchungsjournal; Pflichtfelder; Rechnungen werden erst bei Zahlung zur Einnahme |
| **Belege** (Rechnungen, Quittungen, Kontoauszüge) | Aufbewahrungspflicht | Datei je Buchung, unveränderbar abgelegt (SHA-256) |
| **Wareneingang** (§ 143 AO): Datum, Lieferant mit Anschrift, Warenbezeichnung, Preis, Belegverweis | Pflicht für gewerbliche Unternehmer, die Waren einkaufen | Kategorie „Produkte & Material“ + Geschäft (Anschrift steht auf dem Beleg) ⇒ Bericht „Wareneingangsbuch“ |
| **Bargeschäfte einzeln** (§ 146 AO) | Einzelaufzeichnungspflicht | Zahlungsweg „Bar“, jede Bareinnahme einzeln (mit Quittung). Elektronische Kasse bräuchte eine TSE, das ist **nicht** Teil der App |
| **Anlagevermögen** (über 800 € netto): Anschaffungsdatum, Kosten, Nutzungsdauer, AfA | Abschreibung statt Sofortabzug | Modul „Anlagen“ mit AfA-Plan, erzeugt jährliche AfA-Buchungen |
| **Ausgestellte Rechnungen** mit eindeutiger, fortlaufender Nummer | Rechnungspflichtangaben | Rechnungsmodul; Nummer erst beim Ausstellen (Finalisieren), Entwürfe haben keine Nummer ⇒ keine Lücken |
| **Bewirtungen und Geschenke getrennt** von sonstigen Ausgaben (§ 4 Abs. 7 EStG) | Sonst nicht abziehbar | eigene Kategorien; Bewirtung: Anlass, Teilnehmer, Ort; Geschenke: Empfänger (Summe je Empfänger und Jahr) |
| **Privatanteile** (z. B. Handy zu 50 % privat) | Nur der betriebliche Teil zählt | Feld „Privatanteil %“ je Buchung/Kategorie |
| **Fahrten mit Privat-Pkw** | Nachweis für Kilometerpauschale | einfache Fahrtenliste (Datum, Ziel, Zweck, km) ⇒ km × Satz (Phase 7) |
| **Kleinunternehmer-Grenzen** | 25.000 € / 100.000 € | Status unter Auswertung → Überblick, Details unter Auswertung → Steuer & Export, Warnung ab 80 % |
| **Empfangene E-Rechnungen im Originalformat** (XML) | Empfangspflicht (zwischen Unternehmen) seit 1.1.2025 | Import von XRechnung/ZUGFeRD, XML wird mit archiviert (Phase 7) |

### 2.3 Pflichtangaben auf Rechnungen

**Als Kleinunternehmer** (§ 34a UStDV, gilt seit 2025), mindestens:
1. vollständiger Name und Anschrift von dir und vom Kunden
2. Steuernummer **oder** USt-IdNr. **oder** Kleinunternehmer-Identifikationsnummer
3. Ausstellungsdatum
4. Menge und Art der Lieferung bzw. Umfang und Art der Leistung
5. Entgelt als Gesamtsumme **mit Hinweis auf die Steuerbefreiung nach § 19 UStG**
6. bei Gutschriften das Wort „Gutschrift“

Zusätzlich empfohlen: **fortlaufende, einmalige Rechnungsnummer** und **Leistungsdatum/-zeitraum**. Die Belegnummer
trägt man in der App standardmäßig selbst ein (Vorschlag aus dem Nummernkreis, automatisch per Einstellung); doppelte
Nummern meldet sie nur als Hinweis, die Verantwortung für Eindeutigkeit liegt beim Nutzer (§5 Regeln, §6.6).
Kleinunternehmer-Rechnungen dürfen laut § 34a UStDV **immer als normales PDF/Papier** verschickt werden.
Eine E-Rechnung ist für sie also nicht nötig.

**Regelbesteuert** (§ 14 Abs. 4 UStG): zusätzlich fortlaufende Nummer, Leistungszeitpunkt, Nettobetrag je Steuersatz,
Steuersatz und Steuerbetrag (die App blendet diese Felder im Regelmodus ein).

**Kleinbetragsrechnung** bis 250 € brutto (§ 33 UStDV): vereinfachte Angaben, Kundenname nicht nötig.
Eine **Quittung** aus der App erfüllt das, wenn sie Absender, Datum, Leistung, Betrag und den § 19-Hinweis enthält.

Hinweistext Kleinunternehmer (Vorschlag): *„Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung gemäß § 19 UStG.“*

**Quittung oder Rechnung – wo ist der Unterschied?**

| | Quittung | Rechnung |
|---|---|---|
| Bedeutung | **Bestätigung, dass bezahlt wurde** (Empfangsbestätigung) | **Zahlungsaufforderung** für eine erbrachte Leistung |
| Typischer Fall | Kunde zahlt sofort vor Ort (bar, PayPal) | Kunde zahlt später, meist per Überweisung (Zahlungsziel, GiroCode) |
| Status in der App | immer „bezahlt“ (sonst wäre es keine Quittung) | „offen“ bis zum Zahlungseingang, dann „bezahlt“ |
| Nummernkreis | QU-JJJJ-NNN | RE-JJJJ-NNN |

Für die EÜR macht es keinen Unterschied: Es zählt der Tag, an dem das Geld kommt. **Die Quittung der App enthält
zugleich alle Rechnungsangaben nach § 34a UStDV** (Name/Anschrift beider Seiten, Steuernummer, Datum, Leistung, Betrag,
§ 19-Hinweis, dazu die Nummer; Leistungstag ist das Quittungsdatum) – sie ist also „Rechnung und Zahlungsbestätigung in
einem“. Darum ist im Alltag die Quittung der Standard (Einstellung „Beleg bei Einnahmen“), die Rechnung die Ausnahme.
Eine **Rechnung** braucht man, wenn
- der Kunde **später** zahlt (Überweisung mit Zahlungsziel),
- eine **Firma** oder Hausverwaltung beauftragt (die braucht eine Rechnung für ihre Buchhaltung; an Unternehmer muss
  ohnehin innerhalb von sechs Monaten eine Rechnung gehen, § 14 Abs. 2 Satz 2 Nr. 1 UStG),
- ein Privatkunde die **Arbeitskosten von der Steuer absetzen** will (§ 35a EStG, haushaltsnahe Dienst- bzw.
  Handwerkerleistungen, z. B. Rasenmähen, Heckenschnitt): Dafür braucht er eine **Rechnung** und muss **unbar auf das
  Konto des Leistenden zahlen** (Überweisung, Karte) – Barzahlung wird nicht anerkannt (§ 35a Abs. 5 Satz 3 EStG).
  Begünstigt sind nur Arbeits-, Maschinen- und Fahrtkosten, nicht Material; diese deshalb auf der Rechnung **getrennt
  ausweisen** (Baustein „Arbeitskosten nach § 35a“, Backlog §12).

**Rechnungspflicht bei Arbeiten am Grundstück:** Für Werklieferungen und sonstige Leistungen im Zusammenhang mit einem
Grundstück (Gartenarbeiten, Grünpflege, Reparaturen am Haus) muss ein Unternehmer **auch Privatkunden innerhalb von sechs
Monaten eine Rechnung** ausstellen (§ 14 Abs. 2 Satz 2 Nr. 3 UStG in der Fassung seit 2025). Nach der Verwaltungsauffassung
(Abschn. 14.1 Abs. 3 UStAE) gilt das auch für Kleinunternehmer. Da der Gesetzestext von „steuerpflichtigen“ Leistungen
spricht und Kleinunternehmer-Umsätze seit 2025 steuerfrei sind, ist das nicht abschließend geklärt – die App geht auf
Nummer sicher: Die Quittung mit allen Rechnungsangaben erfüllt die Pflicht in jedem Fall. Privatkunden müssen solche
Rechnungen zwei Jahre aufbewahren (§ 14b Abs. 1 Satz 5 UStG); ein Hinweis darauf gehört auf den Beleg
(Standard-Schlusstext: *„Hinweis für Privatkunden: Bitte bewahren Sie diesen Beleg zwei Jahre auf (§ 14b UStG).“*).
Möbelmontage in einer Wohnung ist dagegen in der Regel keine Grundstücksleistung. Im Zweifel Steuerberater fragen.

### 2.4 E-Rechnung kurz

- **Empfangen** müssen seit 1.1.2025 alle Unternehmen können, also auch Kleinunternehmer (gilt nur für Rechnungen
  zwischen Unternehmen). Praktisch reicht eine E-Mail-Adresse, aber die XML-Datei muss im Original archiviert werden.
- **Ausstellen:** Kleinunternehmer sind ausgenommen (s. o.), für Privatkunden gibt es ohnehin keine E-Rechnungspflicht. Regelbesteuerte
  im B2B-Geschäft: Pflicht ab 2027 (Vorjahresumsatz über 800.000 €) bzw. ab 2028 für alle.

### 2.5 Aufbewahrung & GoBD (Regeln für die Software)

- **Fristen:** Buchungsbelege (Rechnungen, Quittungen, Kontoauszüge) **8 Jahre** (seit 2025), Bücher/Aufzeichnungen
  und Jahresabschlüsse **10 Jahre**, sonstige Geschäftsbriefe **6 Jahre**. Fristbeginn: Ende des Kalenderjahres.
- **GoBD-Grundsätze, die die App technisch umsetzen soll:**
  - Vollständig, zeitnah, geordnet, **unveränderbar**: Änderungen nur nachvollziehbar (Änderungsprotokoll mit alt/neu).
  - **Festschreiben** abgeschlossener Monate/Jahre: danach nur noch Storno + Neubuchung, kein Bearbeiten/Löschen.
  - **Löschen einer Buchung** (Fehleingabe) nur vor der Festschreibung und solange kein ausgestellter eigener Beleg
    (Quittung/Rechnung mit Nummer) daran hängt; eine stornierte Buchung nur zusammen mit ihrer Storno-Buchung.
    Angehängte Dateien bleiben in der Belegablage (nur die Verknüpfung wird gelöst), die Nummer wird nie neu vergeben,
    das Protokoll hält die ganze Zeile fest (`geloescht` mit `alt_json`).
  - Fortlaufende Buchungsnummern, nie wiederverwenden.
  - Belege unverändert speichern (Hash), Rechnungs-PDFs nach dem Finalisieren einfrieren.
  - Daten exportierbar (CSV) für Finanzamt/Steuerberater.

### 2.6 Steuer-Kennwerte (in der App als editierbare Tabelle **pro Jahr**)

| Kennwert | Wert (Stand 2026) |
|---|---|
| Kleinunternehmer: Grenze Vorjahr / laufendes Jahr | 25.000 € / 100.000 € |
| Kleinbetragsrechnung | bis 250 € brutto |
| Geringwertige Wirtschaftsgüter (Sofortabzug) | bis 800 € netto. Für die Grenze zählt auch bei Kleinunternehmern der Nettobetrag, abgesetzt wird der bezahlte Betrag |
| Gewerbesteuer-Freibetrag (Einzelunternehmen) | 24.500 € Gewinn (darunter keine Gewerbesteuer; Erklärung erst darüber Pflicht) |
| Bewirtung | 70 % abziehbar |
| Geschenke an Geschäftspartner | bis 50 € pro Empfänger und Jahr |
| Homeoffice-Tagespauschale | 6 € pro Tag, max. 1.260 € pro Jahr |
| Dienstreise mit Privat-Pkw | 0,30 € pro km |
| Verpflegungspauschale Inland | 14 € (über 8 Std.) / 28 € (24 Std.) |
| IHK-Beitrag | beitragsfrei bis 5.200 € Gewerbeertrag (ohne Handelsregistereintrag) |
| Buchführungspflicht (statt EÜR) | ab 800.000 € Umsatz oder 80.000 € Gewinn |

### 2.7 Fristen (für die Erinnerungsfunktion)

| Was | Wann |
|---|---|
| Einkommensteuererklärung inkl. Anlage EÜR + Anlage G | 31.07. des Folgejahres; mit Steuerberater Ende Februar des übernächsten Jahres (§ 149 AO) |
| ESt-Vorauszahlungen (falls festgesetzt) | 10.03., 10.06., 10.09., 10.12. |
| Gewerbesteuer-Vorauszahlungen (falls festgesetzt) | 15.02., 15.05., 15.08., 15.11. |
| Belege löschen erlaubt | automatisch berechnet je Beleg (Jahresende + 8 J.) |

### 2.8 Kategorien: bewusst wenige

Die App ist für einen **Dienstleister** gedacht: Es gibt im Kern eine Einnahmeart und wenige Kostenarten. **Standardset:**

| Typ | Kategorie | Beispiele | EÜR-Bereich |
|---|---|---|---|
| Einnahme | **Dienstleistungen** | alle Aufträge, egal ob Quittung oder Rechnung | Betriebseinnahmen als Kleinunternehmer |
| Ausgabe | **Produkte & Material** | Pflanzen, Erde, Ersatzteile, Kleinmaterial (⇒ Wareneingangsbuch) | Waren, Roh- und Hilfsstoffe |
| Ausgabe | **Sprit & Fahrzeug** | Tanken, Werkstatt, Kfz-Versicherung (betriebliches Fahrzeug) | Kraftfahrzeugkosten |
| Ausgabe | **Sonstige Kosten** | Telefon, Versicherung, Werkzeug, Gebühren, Werbung | Übrige Betriebsausgaben |

Es gibt **keine neutralen Buchungen** (Privatentnahme, Privateinlage, Umbuchung zwischen Konten): Die App führt keine Konten,
private Zahlungen werden einfach nicht erfasst.

Jede Kategorie hat: Typ, Name, Icon, Farbe, EÜR-Bereich, abziehbarer Anteil in %, „zählt zum Kleinunternehmer-Umsatz“,
„Wareneingangsbuch“ und **Stichworte** (z. B. Sprit: *tankstelle, aral, shell, diesel, liter, werkstatt*). Mit den Stichworten
schlägt die App beim Tippen und bei der Belegerkennung die Kategorie vor.

Kategorien lassen sich in den Einstellungen **hinzufügen, umbenennen, archivieren** (z. B. „Werkzeug (GWG)“ oder „Bewirtung (70 %)“,
wenn man sie braucht). Die genaue **Zeilennummer der Anlage EÜR ändert sich manchmal** von Jahr zu Jahr. Deshalb gibt es eine
editierbare Zuordnungstabelle pro Jahr. Seltene Spezialfälle (AfA, Bewirtung, Geschenke, Homeoffice) bleiben als optionale
Kategorien im Katalog, sind aber standardmäßig ausgeblendet.

**Keine Konten, nur Zahlungswege.** Ein Kleingewerbe braucht kein eigenes Geschäftskonto; oft laufen Geschäft und Privates
über dasselbe Konto. Die App führt deshalb **keine Kontostände**, sondern hält je Ein-/Ausgang nur fest, **wie** bezahlt wurde:
**Bar · Überweisung (auch Karte) · PayPal**. Das genügt für die EÜR (es zählen nur die betrieblichen Zahlungen) und hilft, eine
Zahlung im Kontoauszug oder bei PayPal wiederzufinden. Bareinnahmen werden einzeln mit Quittung erfasst (§ 146 AO).
Wer später doch ein getrenntes Konto möchte, kann das als Backlog-Punkt nachrüsten (§12).

### 2.9 Braucht man DATEV oder eine ELSTER-Anbindung?

**Nein.** Für ein Kleingewerbe ist keine bestimmte oder zertifizierte Software vorgeschrieben. Pflicht ist nur:
ordnungsgemäß aufzeichnen (GoBD) und die **Anlage EÜR elektronisch** mit der Einkommensteuererklärung abgeben. Das geht
kostenlos über **„Mein ELSTER“**, indem man die Werte abtippt.

Was die App deshalb anbietet:
- **ELSTER-Ausfüllhilfe** (fester Teil der App, Phase 5): EÜR-Werte in der Reihenfolge und mit den Bezeichnungen des
  Formulars, je Wert ein Kopier-Knopf, dazu ein Hinweis, die Zeilennummern im aktuellen Formular zu prüfen.
- **DATEV-Export** (optional, Phase 7): erst wichtig, wenn ein Steuerberater dazukommt (die meisten arbeiten mit DATEV).
  CSV im DATEV-Format „Buchungsstapel“ plus Belege als ZIP. Kontenzuordnung (z. B. SKR03/SKR04) pro Kategorie einstellbar.
- **Keine direkte ELSTER-Übermittlung.** Über die ELSTER-Schnittstelle „ERiC“ wäre das technisch möglich, setzt aber eine
  Registrierung als Softwarehersteller voraus und lohnt sich für ein Kleingewerbe nicht.

### 2.10 Datenschutz (DSGVO) bei Kundendaten

Die DSGVO gilt auch dann, wenn alle Daten nur auf dem eigenen Mac liegen. Für ein Kleingewerbe ist das überschaubar, die App
soll es aber leicht machen (keine Rechtsberatung):
- **Rechtsgrundlagen:** Name, Anschrift und Kontakt werden für den Auftrag gebraucht (Art. 6 Abs. 1 lit. b DSGVO) und wegen
  der Aufbewahrungspflichten aufbewahrt (lit. c). Eine Einwilligung ist dafür nicht nötig.
- **Informieren (Art. 13):** Kunden kurz sagen, wofür die Daten gespeichert werden. Die App bietet dafür den optionalen
  Beleg-Baustein **„Datenschutzhinweis“** (§7.0); alternativ ein Satz auf der eigenen Website oder mündlich.
- **Sparsam notieren:** Kunden-Notizen nur sachlich („Hund im Garten – Tor schließen“), keine Angaben zu Gesundheit,
  Religion o. Ä. Die App zeigt den Hinweis direkt unter dem Notizfeld.
- **Löschen vs. Aufbewahren:** Kunden ohne Buchungen und ausgestellte Belege sind jederzeit löschbar. Sonst gehen die Daten
  erst nach Ablauf der Fristen (§2.5: Belege 8, Aufzeichnungen 10 Jahre, Beginn am Ende des Kalenderjahres; es gilt die
  längere): Die App zeigt in der Kunden-Schublade „Aufzubewahren bis 31.12.2036, danach anonymisierbar“ und bietet danach
  **„Anonymisieren“** (§6.8). **Neutralisierte Paare halten nicht** (Entscheidung vom 10.12.2026): ein stornierter Beleg
  samt Stornobeleg und eine Buchung samt Gegenbuchung (z. B. die Zahlung einer stornierten Quittung). Hängt nur noch so
  etwas am Kunden, ist er löschbar; die Belege und Buchungen bleiben (GoBD) mit ihrem Schnappschuss (Name, Anschrift,
  Kundennummer) und verlieren nur die Verknüpfung (`kunde_id` NULL, je Zeile protokolliert). Liegt ein solches Paar im
  festgeschriebenen Zeitraum, hält es den Kunden weiter (dort ändert sich nichts mehr) und zählt zur Frist.
- **Sicherheit (Art. 32):** FileVault an (Festplattenverschlüsselung), Bildschirmsperre, Sicherung außerhalb des Macs
  (§6.10 Datensicherung). Sicherungen in iCloud Drive am besten mit „Erweiterter Datenschutz für iCloud“ (Ende-zu-Ende)
  oder verschlüsselt (Phase 7); Einstellungen › Datensicherung weist darauf hin (Entscheidung vom 12.12.2026). Das
  Sicherungsziel enthält Kundendaten und Belege und gehört deshalb in die Übersicht nach Art. 30.
- **Verzeichnis der Verarbeitungstätigkeiten (Art. 30):** Wer regelmäßig Kundendaten verarbeitet, sollte eine kurze
  Übersicht führen (eine Seite: Kundenverwaltung/Rechnungen – Zweck, Datenarten, Fristen, Schutzmaßnahmen). Muster gibt es
  bei den Datenschutz-Aufsichtsbehörden; die App kann es später vorausgefüllt erzeugen (Backlog).
- **Die App selbst** sendet keine Geschäftsdaten und hat kein Tracking. Ins Internet geht sie nur für die Update-Prüfung
  (`latest.json` bei GitHub). PDFs setzt Typst im Programm, ohne Netz (bis zum 30.11.2026 lud Tectonic beim ersten PDF
  TeX-Pakete, ersetzt durch Typst, Entscheidung vom 30.11.2026).

---

## 3. Technik-Entscheidungen

| Thema | Entscheidung | Begründung |
|---|---|---|
| App-Hülle | **Tauri 2** (Rust) | Echte Mac-App (.app), klein (~10 MB), nutzt den Systembrowser WKWebView |
| UI | **React + TypeScript + Vite** | Dieselbe Zielarchitektur wie PowerAnalytic ⇒ Design 1:1 übertragbar |
| Styling | **Plain CSS mit CSS-Variablen** (Tokens aus §9), kein Tailwind nötig | So ist PowerAnalytic gebaut |
| Icons | **lucide-react** (`strokeWidth={1.8}`, `size={18}`) | Gleicher Stil wie die Inline-Icons in PowerAnalytic |
| Schrift | **Inter** + **JetBrains Mono** lokal gebündelt (`@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`) | Gleicher Look, offline |
| Diagramme | **Eigene kleine SVG-Komponenten** (Balken, Linie/Fläche, Donut, Sparkline) nach den Regeln aus §9.6 | Wie PowerAnalytic, volle Kontrolle über den Look |
| Daten | **SQLite** über `@tauri-apps/plugin-sql`, Migrationen in Rust. Kritische Mehrschritt-Vorgänge (Rechnung finalisieren, Storno, Festschreiben, Backup) als **Rust-Command mit Transaktion** | Lokal, robust, eine Datei |
| Zustand | Zustand (UI) + TanStack Query (Daten-Cache, Invalidierung) | wie PowerAnalytic-Plan |
| Routing | React Router (HashRouter) | einfach |
| PDF-Satz | **Typst** als Rust-Bibliothek im Prozess (§7.7; Schrift TeX Gyre Heros eingebettet). Bis 30.11.2026 Tectonic (LaTeX), ersetzt durch Typst (Entscheidung vom 30.11.2026) | Kein Sidecar, kein Netz, keine Paket-Downloads, gleiches PDF auf jedem Mac |
| Vorlagen | **Abschnitte-Editor** mit festen Designs (§7.8, §7.9); früher Block-Baukasten mit erzeugtem LaTeX, ersetzt durch Typst (Entscheidung vom 30.11.2026) | Kein Satz-Wissen nötig |
| QR-Code | eigener Encoder wie `prototyp/js/qr.js` (oder `qrcode-generator`), EPC-Inhalt selbst bauen | GiroCode, offline |
| Formel-Editor | **CodeMirror 6** (einzeilig) + eigene Autovervollständigung | Hervorhebung, Fehlerstellen markieren |
| PDF-Vorschau | **pdf.js** (`pdfjs-dist`), Seiten auf Canvas | Zoom, Seitenwechsel, Scrollposition halten |
| Formeln | **Eigener kleiner Parser** (Lexer → Pratt-Parser → AST → Auswertung), **kein `eval`** | Sicher, deutsche Funktionsnamen, gute Fehlermeldungen |
| Tests | Vitest (TS), `cargo test` (Rust) | Formel-Engine, Geldrechnung, Nummernkreise, Typst-Satz mit feindlichen Werten |
| Verteilung | **`.app` in einer `.dmg`** (Tauri-Bundler), Apple Silicon (`aarch64`), optional Universal | Das macOS-Gegenstück zu einem AppImage: herunterladen, in „Programme“ ziehen, starten (§3.2) |
| Updates | **`tauri-plugin-updater`** + `tauri-plugin-process`, signierte Update-Pakete, `latest.json` auf GitHub Releases oder eigenem Webspace | Updates aus der App heraus, Daten bleiben unangetastet (§3.2) |

**Geld immer als ganze Cent (Integer)** speichern und rechnen. Anzeige mit `Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' })`.
Datumswerte als `YYYY-MM-DD`-Text.

**Ablageorte:** Datenbank und Belege unter `~/Library/Application Support/<identifier>/` (Tauri `appDataDir()`,
z. B. `~/Library/Application Support/de.kladdy.desktop/`; den Identifier nicht auf `.app` enden lassen – die Tauri-CLI
warnt davor, weil das mit der Endung des App-Bundles kollidiert, und später lässt er sich wegen des Datenpfads kaum noch ändern). Dort liegen sie getrennt von der App – ein Update ersetzt nur die `.app`.
Die **Datenbank nicht in iCloud Drive** legen (Sync kann SQLite beschädigen). Backups dürfen in einen iCloud-Ordner.

### 3.1 Mac-Besonderheiten (wichtig für Claude)

- **Fenster:** Titelleiste als Overlay, damit Seitenleiste und Kopfzeile bis ganz oben reichen:
  ```json
  "windows": [{
    "title": "Kladdy", "width": 1360, "height": 860, "minWidth": 1024, "minHeight": 680,
    "titleBarStyle": "Overlay", "hiddenTitle": true,
    "trafficLightPosition": { "x": 18, "y": 27 }
  }]
  ```
  Falls `trafficLightPosition` in der installierten Tauri-Version anders heißt: aktuelle Tauri-Doku prüfen.
  Die Ampel-Knöpfe liegen links oben **in der Marke der Seitenleiste**, deshalb `.sb-head { padding-left: 84px }`.
  Eingeklappt (76 px) die Marke ausblenden, die Ampel nimmt den Platz ein.
- **Fenster verschieben:** `data-tauri-drag-region` auf `.sb-head` und `.topbar`. Die Berechtigung
  `core:window:allow-start-dragging` in `src-tauri/capabilities/default.json` freigeben.
- **Menüleiste:** Ablage (Erfassen ⌘N, Quittung/Rechnung schreiben – öffnen dieselbe Erfassen-Schublade, Beleg importieren ⌘O –
  Dateiauswahl, danach dieselbe Schublade wie beim Datei-Drop, Export …, Nach Updates suchen …), **Bearbeiten-Menü
  unbedingt behalten**, sonst funktionieren ⌘C/⌘V/⌘Z in Eingabefeldern nicht. Darstellung (Hell/Dunkel ⇧⌘L, Seitenleiste ⌘\).
- **PDF-Satz:** Typst läuft als Bibliothek in der App (§7.7), es gibt kein externes Programm zu suchen. (Früher:
  Tectonic als Sidecar, Homebrew oder Pfad in den Einstellungen; ersetzt durch Typst, Entscheidung vom 30.11.2026.)
- **Browser-Features:** Mindestens macOS 14. `color-mix()` geht. `oklch(from …)` (relative Farben) erst ab Safari 18,
  daher den `color-mix`-Fallback für `--accent-2` behalten. `backdrop-filter` zusätzlich mit `-webkit-`-Präfix.
- **Bauen:** `npm run tauri build` erzeugt `src-tauri/target/release/bundle/macos/Kladdy.app` und eine `.dmg`.
  Auf dem eigenen Mac gebaute Apps starten direkt. Zum **Weitergeben** siehe §3.2.

### 3.2 Verteilen & Updates (privat, ohne App Store)

**Format.** Ein *AppImage* gibt es nur unter Linux. Das macOS-Gegenstück ist eine **`.app`**, verpackt in eine **`.dmg`**:
Datei herunterladen, öffnen, App in „Programme“ ziehen, fertig – keine Installation, keine Admin-Rechte. Tauri erzeugt beides
(`npm run tauri build -- --bundles app,dmg`). Ziel: Apple Silicon (`aarch64-apple-darwin`); für alte Intel-Macs optional ein
Universal-Build (`--target universal-apple-darwin`, vorher `rustup target add aarch64-apple-darwin x86_64-apple-darwin`).
Mindestversion: **macOS 14 Sonoma** (`bundle.macOS.minimumSystemVersion: "14.0"`, wie in §3.1) – die Oberfläche nutzt
aktuelle CSS-Funktionen (`color-mix`, Container-Queries, `:has`), die das WebKit älterer Systeme nicht sicher kann. Die
Download-Seite nennt dieselbe Version (`download-seite/index.html` und `seite.js`).

**Signieren – zwei Wege:**

| | Ohne Apple-Entwicklerkonto (kostenlos) | Mit Apple Developer Program (99 $/Jahr) |
|---|---|---|
| Einstellung | `bundle.macOS.signingIdentity: "-"` (Ad-hoc-Signatur; auf Apple Silicon Pflicht, sonst startet die App gar nicht) | Zertifikat „Developer ID Application“ + **Notarisierung** (`APPLE_ID`, `APPLE_PASSWORD` = app-spezifisches Passwort, `APPLE_TEAM_ID` oder App-Store-Connect-API-Key) |
| Erster Start auf einem anderen Mac | macOS blockiert die App einmal. Dann **Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“** und mit Passwort bestätigen. (Rechtsklick → Öffnen reicht seit macOS 15 nicht mehr.) | startet ohne Warnung |
| Geeignet für | dich selbst und ein paar Bekannte, denen man den Schritt einmal zeigt | größeren Kreis |

Empfehlung für „privat“: **ohne Konto starten**, in der Download-Anleitung den einmaligen Freigabe-Schritt mit Screenshot
erklären. Nie Gatekeeper komplett abschalten (`spctl --master-disable`) und `xattr -dr com.apple.quarantine` nur als Notlösung
für die eigene App.

**Updates aus der App heraus** (`tauri-plugin-updater` + `tauri-plugin-process`):
1. Einmalig ein Schlüsselpaar für Updates erzeugen: `npm run tauri signer generate -- -w ~/.tauri/kladdy.key`.
   Der **öffentliche** Schlüssel kommt in `tauri.conf.json`, der **private** bleibt geheim (Passwort-Manager + Backup) –
   geht er verloren, können bestehende Installationen keine Updates mehr annehmen. Diese Update-Signatur ist unabhängig
   von Apple und auch ohne Entwicklerkonto Pflicht.
2. `tauri.conf.json`:
   ```json
   "bundle": { "createUpdaterArtifacts": true, "macOS": { "signingIdentity": "-" } },
   "plugins": { "updater": {
     "pubkey": "<Inhalt des öffentlichen Schlüssels>",
     "endpoints": ["https://github.com/<name>/kladdy/releases/latest/download/latest.json"]
   } }
   ```
   Beim Bauen `TAURI_SIGNING_PRIVATE_KEY` (+ `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`) als Umgebungsvariable setzen
   (nicht über `.env`). Der Build erzeugt zusätzlich `Kladdy.app.tar.gz` und `Kladdy.app.tar.gz.sig`.
3. **`latest.json`** neben die Dateien legen:
   ```json
   { "version": "1.2.0", "notes": "Neu: CSV-Export", "pub_date": "2026-11-02T10:00:00Z",
     "platforms": { "darwin-aarch64": { "url": "https://…/Kladdy.app.tar.gz", "signature": "<Inhalt der .sig-Datei>" } } }
   ```
   Bei einem Universal-Build zusätzlich einen Eintrag `darwin-x86_64` (gleiche Datei, gleiche Signatur) anlegen, sonst
   bekommen Intel-Macs keine Updates.
4. Hosten: am einfachsten **GitHub Releases** (das Repository muss dafür öffentlich sein – der Code enthält keine Daten, die
   bleiben auf dem Mac). Alternative: beliebiger HTTPS-Webspace mit denselben drei Dateien. Mit der GitHub-Action
   `tauri-apps/tauri-action` entstehen `.dmg`, Update-Paket und `latest.json` bei jedem Tag `v1.2.0` automatisch.
5. In der App: beim Start (höchstens einmal täglich) und über „Nach Updates suchen …“ `check()` aufrufen; gibt es eine
   neue Version, ein Toast „Version 1.2.0 ist da · Jetzt aktualisieren“ (kein „Was ist neu?“ in der App – Entscheidung vom
   30.11.2026: Fehlerbehebungen und Kleinigkeiten interessieren meist nicht; Wichtiges kommt als eigener Hinweis) → `downloadAndInstall()` mit
   Fortschritt → `relaunch()`. **Vorher automatisch ein Backup** der Datenbank anlegen. Berechtigungen in
   `capabilities/default.json`: `"updater:default"`, `"process:allow-restart"`.
   **Hinweis „Neu in Kladdy“ (umgesetzt 30.11.2026, `src/lib/neuigkeiten.ts`, Dialog `NeuigkeitenDialog`):** Nur Versionen
   mit etwas Wichtigem bekommen in `src/lib/neuigkeiten.json` einen Eintrag `{ version, titel, punkte }` (nur Text;
   `version` = die Version, die das Neue ausliefert; `punkte` darf leer sein). Eintragen beim Release in den Feldern
   `hinweis_titel` und `hinweis_punkt_1` bis `_3` der Action „Release“ (ein Punkt erscheint als Absatz, mehrere als
   Aufzählung, `scripts/neuigkeiten.mjs` übernimmt dabei die Einträge aus dem
   vorherigen Tag, weil Release-Commits nicht auf `main` landen) oder von Hand per PR in der JSON-Datei (RELEASE.md).
   Alte Einträge bleiben stehen; ungültige verwirft die App beim Laden still. Beim Start (nur Mac-App, erst wenn die Datenbank offen ist, nie über der Sperrseite):
   laufende Version neuer als die zuletzt gesehene ⇒ alle Einträge mit gesehen < version ≤ aktuell in **einem** Dialog,
   neueste zuerst, Knopf „Verstanden“. Danach wird die laufende Version gemerkt, auch wenn es nichts zu zeigen gab.
   Neuinstallation (noch keine Version gemerkt) ⇒ nichts zeigen, nur merken; bestehende Installation ohne gemerkte
   Version (erste Version mit diesem Hinweis; erkannt an `lastCheck` der Update-Einstellungen beim Programmstart) ⇒ nur
   der Eintrag der laufenden Version; gleiche oder ältere Version ⇒ nichts, die
   gemerkte Version wird nie kleiner. Abschalten über „Solche Hinweise nicht mehr anzeigen“ im Dialog oder den Schalter in
   Einstellungen › Updates (§6.10); gemerkt wird trotzdem weiter. Speicher: localStorage `kladdy.neuigkeiten.v1`.
   **Sicherung vor dem Update (umgesetzt 21.11.2026):** `installUpdate()` ruft vor dem Laden
   `sicherung_anlegen('vor-update')` (Kopie der offenen Datenbank nach `sicherungen/vor-update/`; erst danach bleiben
   dort die 5 neuesten, Entscheidung vom 30.11.2026, §5 Sicherungen). Schlägt sie fehl, wird
   **nichts installiert**: Warn-Toast mit Grund und „Erneut versuchen“, die alte Version läuft weiter (§5 Sicherungen).
   **Daten überleben jedes Update (umgesetzt 30.11.2026):** Leiter-Test mit eingefrorenen Datenbanken je Release vor jedem
   Release-Build, geprüfte Sicherung vor Migrationen, Vergleich danach, Sperre bei Downgrade oder abgebrochenem Update;
   Einzelheiten in §5 „Datensicherheit bei Migrationen und Updates“.
   **Laden und Neustart getrennt (umgesetzt 15.10.2026, `src/lib/updates.ts`):** wie bei Mac-Apps üblich.
   „Jetzt aktualisieren“ lädt und installiert nur (`update.download()` + `update.install()`, Fortschritt im Toast, man
   kann weiterarbeiten). Danach Toast „Update bereit · Jetzt neu starten · Später“. „Später“ (oder Toast wegklicken)
   ⇒ die neue Version ist beim nächsten Start einfach da, ohne weitere Frage. Neustart (`relaunch()`) nie
   automatisch, nur auf Klick; hat die offene Schublade ungespeicherte Eingaben (`useUi.ungespeichert`, setzt die
   Schublade selbst), wird vorher nachgefragt. **In Debug-Builds (`npm run tauri dev`) wird nie installiert**
   (Rust-Command `ist_entwicklerversion`): Dort ist die App keine `.app`, der Updater hielte `src-tauri/target/debug`
   für das Bundle und ersetzte den Ordner durch die Release-App. Im Dev nur „Version X ist da (in der
   Entwicklerversion wird nicht installiert)“. Die Dev-App meldet immer ein Update, weil `main` die Version 0.1.0
   behält (§10 Stand).
6. Versionsnummer nach SemVer in `tauri.conf.json` und `package.json` gleich halten; Release-Notizen in `notes` erscheinen nur auf der Download-Seite, nicht in der App.
   Nach dem ersten Update einmal prüfen, dass die App ohne erneute Freigabe startet.

**Download-Seite** (fertig im Ordner `download-seite/`, gleiche Optik wie die App): `index.html` mit Download-Knopf, Funktionen,
„Deine Daten bleiben auf deinem Mac“, Installationsschritten inkl. „Dennoch öffnen“ (gezeichnete Illustration), „Was ist neu“
und Fragen; `impressum.html` und `datenschutz.html` als **Muster mit Platzhaltern** (gelber Hinweisbalken, solange etwas
fehlt); `seite.js` liest Version, Größe, `.dmg`-Link und Release-Notizen über die GitHub-API (ohne Repository-Eintrag läuft
sie im Beispielmodus). Keine externen Schriften, kein Tracking, keine Cookies. Veröffentlichen mit **GitHub Pages**
(Ordner als `docs/` ins Repository, Settings → Pages); vorher in `seite.js` `KONFIG.github` eintragen und die Platzhalter
in Impressum (§ 5 DDG) und Datenschutz ausfüllen. Details: `download-seite/LIESMICH.md`.
**Vorerst ohne Download-Seite** (Impressum-Angaben fehlen noch): Installation per Terminal-Befehl aus dem `README.md`
(`scripts/installieren.sh`: neuestes Release über die Weiterleitung von `/releases/latest`, `.dmg` per `curl` laden,
`codesign --verify`, `ditto` nach `/Applications`). Per `curl` geladene Dateien haben keine Quarantäne-Markierung,
darum entfällt „Dennoch öffnen“, ohne dass `xattr` nötig ist. Das Skript erwartet den Dateinamen
`Kladdy_<Version>_aarch64.dmg`; wer Ziel oder Namensschema der Release-Action ändert, passt es mit an.

**Lizenz des Repositorys:** **MIT** (Datei `LICENSE` mit „Copyright (c) 2026 <Name>“) – einfach, mit allen Abhängigkeiten
verträglich (Tauri MIT/Apache-2.0, Typst Apache-2.0, typst-as-lib MIT, TeX Gyre Heros GUST Font License, pdf.js Apache-2.0) und mit Gewährleistungsausschluss. Wer verhindern
will, dass jemand eine veränderte Fassung geschlossen weiterverkauft, nimmt **GPL-3.0**. Die App zeigt unter
„Über Kladdy“ → „Lizenzen“ die Lizenztexte der mitgelieferten Bibliotheken (z. B. erzeugt mit `cargo about` und
`license-checker`), denn MIT/Apache verlangen, dass sie mitgeliefert werden. **Umgesetzt (Grundliste, 30.11.2026):**
Einstellungen › Updates › Karte „Lizenzen“ (`src/lib/lizenzen.ts`, Test `lizenzen.test.ts` gleicht mit `Cargo.lock` ab):
TeX Gyre Heros (GUST Font License, Texte aus `src-tauri/schriften/`), Typst 0.15.1 (alle `typst-*`-Crates, Apache-2.0,
The Typst Project Developers) und typst-as-lib 0.18.0 (MIT); Volltexte aufklappbar (`src/lizenzen/`). Offen: die
vollständige, erzeugte Liste aller Bibliotheken (`cargo about`, npm, `NOTICE` von typst-assets).

**Datenbank – ist eine bestimmte nötig?** Nein, es braucht **keinen Datenbank-Server** und nichts, was der Nutzer installieren
muss. Empfohlen ist **SQLite**: eine einzelne Datei in `appDataDir()`, über `tauri-plugin-sql` direkt in die App eingebaut,
mit Transaktionen (Beleg + Einnahme atomar), Triggern (GoBD-Festschreibung) und einfachem Backup (`VACUUM INTO`). Wichtig für
Updates: Schema-Änderungen nur als **nummerierte Migrationen** (0001, 0002, …), die beim Start automatisch und nur vorwärts
laufen – vorher Backup. Nicht empfohlen: Daten nur im `localStorage`/IndexedDB des WebViews (kann verloren gehen, schlecht zu
sichern) oder lose JSON-Dateien (keine Transaktionen). Später ist ein Sync (z. B. zweiter Mac) nachrüstbar, ohne die
lokale Speicherung aufzugeben.

**Tectonic mitliefern** (Verlauf; ersetzt durch Typst im Prozess, Entscheidung vom 30.11.2026, §7.10: Sidecar,
`scripts/tectonic-holen.sh`, `npm run tectonic` und `externalBin` sind entfernt, das Bundle ist rund 52 MB kleiner).
Auf fremden Macs gibt es kein Homebrew-Tectonic. Für die verteilte App Tectonic als **Sidecar**
bündeln (`"bundle": { "externalBin": ["binaries/tectonic"] }`, Datei `src-tauri/binaries/tectonic-aarch64-apple-darwin`);
Tauri signiert sie mit. **Nicht** einfach die Homebrew-Datei kopieren: Sie lädt Bibliotheken aus `/opt/homebrew`
(harfbuzz, icu4c, freetype …), die es auf anderen Macs nicht gibt. Ein eigenständiges Binary nehmen (z. B. aus den
GitHub-Releases von Tectonic) und mit `otool -L` prüfen, dass nur System-Bibliotheken verlinkt sind. Tectonic lädt beim
ersten PDF einmalig seine TeX-Pakete aus dem Internet und cacht sie (Hinweis in der App: „Erstes PDF dauert etwas länger“).
**Umgesetzt:** `scripts/tectonic-holen.sh` (`npm run tectonic`) lädt das offizielle Release **Tectonic 0.17.0**
(`tectonic-0.17.0-aarch64-apple-darwin.tar.gz`, SHA-256 `a3f1cac7…d45667`, fest im Skript samt Prüfsumme des
entpackten Programms; `otool -L`: nur System-Frameworks, `libc++`, `libiconv`, `libSystem`; `minos` 11.0) nach
`src-tauri/binaries/tectonic-<target-triple>` (nicht im Repository). Es läuft automatisch über `beforeDevCommand` und
`beforeBuildCommand` (Tauri setzt `TAURI_ENV_TARGET_TRIPLE`), in der CI vor `cargo clippy` und im Release vor dem Bauen;
ohne die Datei bricht schon `tauri-build` ab („resource path … doesn't exist“), wer `cargo` direkt aufruft, vorher
einmal `npm run tectonic`. Neue Version: `VERSION` und die vier Prüfsummen im Skript ändern, vorher selbst nachrechnen.
Der Paket-Cache liegt im Standardort von Tectonic (`~/Library/Caches/TectonicProject.Tectonic`).

---

## 4. Projektstruktur

```
kladdy/
├─ ANLEITUNG.md                 ← diese Datei
├─ CLAUDE.md                    ← aus §11
├─ referenz/                    ← prototyp/ + beispiel-belege/ (§0), optional PowerAnalytic styles.css + Screenshots
├─ src-tauri/
│  ├─ src/
│  │  ├─ main.rs / lib.rs       ← Plugins, Menü, Commands registrieren
│  │  ├─ typst_beleg.rs         ← beleg_pdf, beleg_vorschau (Typst im Prozess, §7.7)
│  │  ├─ pdf_cache.rs           ← PDF-Cache für Entwürfe/Muster, pdf_oeffnen
│  │  ├─ belege.rs              ← Beleg kopieren, SHA-256, Pfad zurückgeben
│  │  ├─ buchhaltung.rs         ← finalize_invoice, storno, festschreiben (Transaktionen)
│  │  └─ backup.rs              ← VACUUM INTO + Belege zippen
│  ├─ migrations/               ← 0001_init.sql, …
│  └─ capabilities/default.json
├─ src/
│  ├─ styles/ tokens.css · base.css · components.css · charts.css
│  ├─ components/
│  │  ├─ shell/ AppShell · Sidebar · Topbar · SearchCommand · SettingsDrawer
│  │  ├─ ui/ Card · KpiTile · Seg · Badge · Chip · Button · IconButton · Field · MoneyInput ·
│  │  │      Switch · Drawer · Toast · Skeleton · Dropzone · Progress · Tooltip · EmptyState
│  │  ├─ charts/ BarChart · AreaChart · Donut · Sparkline · ChartTip · Legend
│  │  └─ ErfassenDrawer.tsx     ← der EINE Erfassen-Weg (Knopf bei Ein- & Ausgänge, ⌘N, Datei-Drop)
│  ├─ pages/ EinAusgaenge (Start) · Termine · Belege · BelegEditor · Vorlagen ·
│  │         Kunden · auswertung/ Ueberblick · Liquiditaet · Kennzahlen · Steuer
│  ├─ lib/
│  │  ├─ db.ts · queries/*.ts
│  │  ├─ money.ts · format.ts · dates.ts · numbering.ts
│  │  ├─ typst/ druck.ts · befehle.ts · zahl-in-worten.ts
│  │  ├─ formula/ lexer.ts · parser.ts · evaluate.ts · functions.ts · complete.ts
│  │  └─ euer.ts · kleinunternehmer.ts · prognose.ts (Liquidität) · export.ts · afa.ts · fristen.ts
│  └─ seed/ demo-daten.ts
└─ package.json
```

---

## 5. Datenmodell (SQLite, Startmigration)

```sql
-- Geld immer in Cent (INTEGER). Datum als 'YYYY-MM-DD'.
CREATE TABLE einstellungen (schluessel TEXT PRIMARY KEY, wert TEXT NOT NULL);  -- JSON-Werte
-- Firmendaten, ust_modus ('klein'|'regel'), beleg_art ('quittung'|'rechnung' = „Beleg bei Einnahmen“), Darstellung,
-- backup_ordner, firmenlogo (Dateiname in <appDataDir>/assets/, z. B. logo-3f9a…png; leer = App-Symbol) …

CREATE TABLE steuer_parameter (jahr INTEGER, schluessel TEXT, wert TEXT, PRIMARY KEY (jahr, schluessel));

CREATE TABLE kategorien (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, typ TEXT NOT NULL CHECK (typ IN ('einnahme','ausgabe')),
  euer_bereich TEXT, abziehbar_prozent INTEGER NOT NULL DEFAULT 100, zaehlt_ku_umsatz INTEGER NOT NULL DEFAULT 0,
  wareneingang INTEGER NOT NULL DEFAULT 0, privatanteil_standard INTEGER NOT NULL DEFAULT 0,
  farbe TEXT, icon TEXT, stichworte TEXT,       -- Stichworte kommagetrennt (Vorschlag beim Tippen/Erkennen)
  sortierung INTEGER, archiviert INTEGER NOT NULL DEFAULT 0
);

-- Keine Konten-Tabelle: Geschäfts- und Privatkonto sind oft dasselbe. Erfasst wird nur der Zahlungsweg je Buchung.

CREATE TABLE kunden (                          -- nur Kunden; Geschäfte bei Ausgaben sind Freitext (buchungen.lieferant)
  id INTEGER PRIMARY KEY, nummer TEXT NOT NULL UNIQUE,  -- feste Kundennummer K-0001 …, nie neu vergeben
  name TEXT NOT NULL, zusatz TEXT, strasse TEXT, plz TEXT, ort TEXT, land TEXT DEFAULT 'DE',
  email TEXT, telefon TEXT, notiz TEXT,        -- Notiz z. B. „Hund im Garten – Tor schließen“
  erstellt_am TEXT NOT NULL
);
-- Verlauf eines Kunden = seine Belege (rechnungen.kunde_id) + Einnahmen ohne Beleg (buchungen.kunde_id), nach Datum.

CREATE TABLE buchungen (
  id INTEGER PRIMARY KEY,
  nummer TEXT NOT NULL UNIQUE,                 -- fortlaufend, z. B. 2026-0001
  typ TEXT NOT NULL CHECK (typ IN ('einnahme','ausgabe')),
  zahlungsdatum TEXT NOT NULL,                 -- maßgeblich für EÜR (Zufluss/Abfluss)
  belegdatum TEXT,                             -- Datum auf dem Beleg
  betrag_cent INTEGER NOT NULL,                -- Endbetrag (brutto), immer positiv
  ust_satz INTEGER, ust_cent INTEGER,          -- nur Regelmodus
  privatanteil_prozent INTEGER NOT NULL DEFAULT 0,
  kategorie_id INTEGER NOT NULL REFERENCES kategorien(id),
  kunde_id INTEGER REFERENCES kunden(id),      -- bei Einnahmen
  lieferant TEXT,                              -- bei Ausgaben: Geschäft als Freitext, z. B. „Aral Tankstelle“
  art TEXT NOT NULL DEFAULT 'zahlung' CHECK (art IN ('zahlung','afa','pauschale')),  -- afa/pauschale = ohne Geldfluss
  zahlungsart TEXT CHECK (zahlungsart IN ('bar','bank','paypal')),  -- bank = Überweisung/Karte; NULL nur bei art <> 'zahlung'
  belegnummer TEXT,                            -- QU-/RE-Nummer bzw. Nummer auf dem Fremdbeleg; NULL bei Beleg ohne Nummer
  beschreibung TEXT NOT NULL,
  extra_json TEXT,                             -- z. B. Bewirtung {anlass, teilnehmer, ort}, Geschenk {empfaenger}
  rechnung_id INTEGER REFERENCES rechnungen(id),
  termin_id INTEGER REFERENCES termine(id),    -- Einnahme zu einem Termin ohne eigenen Beleg
  anlage_id INTEGER REFERENCES anlagen(id),
  storno_von_id INTEGER REFERENCES buchungen(id),
  wiederkehrend_id INTEGER REFERENCES wiederkehrend(id),
  festgeschrieben INTEGER NOT NULL DEFAULT 0,
  erstellt_am TEXT NOT NULL, geaendert_am TEXT NOT NULL
);

CREATE TABLE belege (
  id INTEGER PRIMARY KEY, buchung_id INTEGER REFERENCES buchungen(id), rechnung_id INTEGER REFERENCES rechnungen(id),
  pfad TEXT NOT NULL, originalname TEXT, mime TEXT, sha256 TEXT NOT NULL, groesse INTEGER,
  art TEXT NOT NULL DEFAULT 'beleg',           -- 'beleg' | 'erechnung_xml' | 'rechnung_pdf'
  aufbewahren_bis TEXT NOT NULL, erstellt_am TEXT NOT NULL
);

-- Migration 0016: Vermerk „Papierbeleg abgeheftet“ an einer Ausgabe (Regeln s. u.)
CREATE TABLE papierbelege (
  buchung_id INTEGER PRIMARY KEY REFERENCES buchungen(id),
  vermerkt_am TEXT NOT NULL
);

-- Migration 0016: Posten = hinterlegte Beschreibungen für wiederkehrende Ein- und Ausgaben (Eingabehilfe, Regeln s. u.)
CREATE TABLE posten (
  id INTEGER PRIMARY KEY,
  typ TEXT NOT NULL CHECK (typ IN ('einnahme','ausgabe')),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  kategorie_id INTEGER REFERENCES kategorien(id),             -- optional, Kategorie derselben Art
  lieferant TEXT CHECK (lieferant IS NULL OR typ = 'ausgabe'),  -- Geschäft, nur bei Ausgaben
  betrag_cent INTEGER CHECK (betrag_cent IS NULL OR (typeof(betrag_cent) = 'integer' AND betrag_cent >= 0)),
  sortierung INTEGER NOT NULL DEFAULT 0,                       -- Reihenfolge je Art
  erstellt_am TEXT NOT NULL, geaendert_am TEXT NOT NULL
);
CREATE UNIQUE INDEX posten_text ON posten (typ, text COLLATE NOCASE);

-- Migration 0016: Positionen einer Buchung ohne eigenen Beleg (Text + Zeilenbetrag brutto, Regeln s. u.)
CREATE TABLE buchungspositionen (
  id INTEGER PRIMARY KEY,
  buchung_id INTEGER NOT NULL REFERENCES buchungen(id),
  pos INTEGER NOT NULL CHECK (typeof(pos) = 'integer' AND pos >= 1),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  betrag_cent INTEGER NOT NULL CHECK (typeof(betrag_cent) = 'integer' AND betrag_cent > 0)
);
CREATE UNIQUE INDEX buchungspositionen_buchung ON buchungspositionen (buchung_id, pos);
-- dazu Trigger buchungspositionen_festgeschrieben_neu/_aendern/_loeschen (gesperrt wie die Buchung)

CREATE TABLE nummernkreise (
  id TEXT PRIMARY KEY,                         -- 'buchung' | 'rechnung' | 'quittung' | 'angebot' | 'eigenbeleg' | 'kunde'
  muster TEXT NOT NULL,                        -- z. B. 'RE-{JJJJ}-{NNN}', Kunde 'K-{NNNN}'
  jahr INTEGER NOT NULL, naechste INTEGER NOT NULL  -- jahr = 0 bei jahresunabhängigen Kreisen (Kunde)
);

CREATE TABLE rechnungen (
  id INTEGER PRIMARY KEY,
  art TEXT NOT NULL CHECK (art IN ('rechnung','quittung','angebot','eigenbeleg','gutschrift','storno')),
  nummer TEXT,                                 -- NULL = Entwurf; '' = ausgestellt ohne Nummer; seit 0013 NICHT eindeutig (s. Regeln)
  status TEXT NOT NULL CHECK (status IN ('entwurf','offen','bezahlt','storniert','angenommen','abgelehnt')),
  kunde_id INTEGER REFERENCES kunden(id),      -- Quittung/Rechnung/Angebot: Kunde (neu angelegt beim Finalisieren);
                                               -- Eigenbeleg: kein Kunde, Empfänger = Geschäft (Freitext in kunde_name)
  kunde_name TEXT, kunde_adresse TEXT, kunde_nummer TEXT,  -- Schnappschuss beim Finalisieren (GoBD: Beleg bleibt unverändert)
  datum TEXT, leistung_von TEXT, leistung_bis TEXT, faellig_am TEXT,
  betreff TEXT, einleitung TEXT, schlusstext TEXT,
  summe_cent INTEGER NOT NULL DEFAULT 0,
  vorlage_id INTEGER REFERENCES vorlagen(id),
  pdf_beleg_id INTEGER REFERENCES belege(id),
  scan_beleg_id INTEGER REFERENCES belege(id), -- optional: unterschriebenes Exemplar (Schritt 2)
  termin_id INTEGER REFERENCES termine(id),    -- vorbereitet für / ausgestellt zu diesem Termin
  snapshot_json TEXT,                          -- eingefrorene Daten beim Finalisieren
  bezahlt_am TEXT, storno_von_id INTEGER REFERENCES rechnungen(id),
  erstellt_am TEXT NOT NULL, geaendert_am TEXT NOT NULL
);

CREATE TABLE termine (                         -- Kundentermine (§6.5)
  id INTEGER PRIMARY KEY, kunde_id INTEGER REFERENCES kunden(id),
  datum TEXT NOT NULL, von TEXT, bis TEXT,     -- 'YYYY-MM-DD', 'HH:MM'
  adresse TEXT, leistung TEXT NOT NULL, betrag_geschaetzt_cent INTEGER, notiz TEXT,
  status TEXT NOT NULL DEFAULT 'geplant' CHECK (status IN ('geplant','erledigt','abgesagt')),
  ohne_beleg INTEGER NOT NULL DEFAULT 0,       -- erledigt und bewusst „Ohne Beleg abschließen“ (z. B. Nachbesserung)
  kalender_id TEXT,                            -- optional: EventKit-ID im Apple Kalender
  erstellt_am TEXT NOT NULL, geaendert_am TEXT NOT NULL
);
-- vorbereiteter Beleg: rechnungen.termin_id gesetzt, status 'entwurf', nummer NULL (Nummer erst beim Ausstellen);
-- Absage verwirft den Entwurf (Protokoll-Aktion 'geloescht_entwurf'), ein Storno ist nicht nötig

CREATE TABLE rechnungspositionen (
  id INTEGER PRIMARY KEY, rechnung_id INTEGER NOT NULL REFERENCES rechnungen(id) ON DELETE CASCADE,
  pos INTEGER NOT NULL, beschreibung TEXT NOT NULL, menge REAL NOT NULL DEFAULT 1, einheit TEXT,
  einzelpreis_cent INTEGER NOT NULL, ust_satz INTEGER, kategorie_id INTEGER REFERENCES kategorien(id)
);

CREATE TABLE vorlagen (                       -- Block-Baukasten (§7)
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, art TEXT NOT NULL,  -- wie rechnungen.art
  bloecke_json TEXT NOT NULL,                  -- [{ "typ": "kopf", "logo": true }, { "typ": "positionen", … }, …]
  ist_standard INTEGER NOT NULL DEFAULT 0, geaendert_am TEXT NOT NULL
  -- seit 0010: basis TEXT NOT NULL DEFAULT 'klassisch'  = Design, von dem die eigene Kopie stammt (§7.0)
);
CREATE TABLE planposten (                      -- geplante Zahlungen für die Vorschau (Auswertung → Liquidität)
  id INTEGER PRIMARY KEY, datum TEXT NOT NULL, text TEXT NOT NULL, betrag_cent INTEGER NOT NULL  -- negativ = Ausgabe
);
CREATE TABLE vorlagen_assets (id INTEGER PRIMARY KEY, vorlage_id INTEGER REFERENCES vorlagen(id),
  dateiname TEXT NOT NULL, pfad TEXT NOT NULL);  -- z. B. logo.png, unterschrift.png

CREATE TABLE anlagen (
  id INTEGER PRIMARY KEY, bezeichnung TEXT NOT NULL, anschaffung_datum TEXT NOT NULL,
  kosten_cent INTEGER NOT NULL, nutzungsdauer_jahre INTEGER NOT NULL, methode TEXT NOT NULL DEFAULT 'linear',
  abgang_datum TEXT, abgang_erloes_cent INTEGER, buchung_id INTEGER REFERENCES buchungen(id)
);

CREATE TABLE fahrten (id INTEGER PRIMARY KEY, datum TEXT NOT NULL, start TEXT, ziel TEXT NOT NULL,
  zweck TEXT NOT NULL, km REAL NOT NULL, kunde_id INTEGER REFERENCES kunden(id));

CREATE TABLE wiederkehrend (id INTEGER PRIMARY KEY, vorlage_json TEXT NOT NULL, rhythmus TEXT NOT NULL,
  naechstes_datum TEXT NOT NULL, aktiv INTEGER NOT NULL DEFAULT 1);

CREATE TABLE variablen (name TEXT PRIMARY KEY, wert TEXT NOT NULL, beschreibung TEXT);  -- für Formeln

CREATE TABLE kennzahlen (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, formel TEXT NOT NULL,
  format TEXT NOT NULL DEFAULT 'eur' CHECK (format IN ('eur','prozent','zahl','tage')),
  nachkommastellen INTEGER NOT NULL DEFAULT 2, beschreibung TEXT,
  ampel_json TEXT,                             -- z. B. {"gruen":0.3,"gelb":0.1} bzw. mit "richtung":"niedrig" (kleiner = besser)
  vergleich TEXT DEFAULT 'vorperiode',         -- 'keiner' | 'vorperiode' | 'vorjahr'
  zeitraum_fix TEXT,                           -- NULL = globaler Zeitraum, sonst z. B. 'JAHR'
  angeheftet INTEGER NOT NULL DEFAULT 0, sortierung INTEGER  -- angeheftet = im Überblick der Auswertung
);

CREATE TABLE festschreibungen (bis_datum TEXT PRIMARY KEY, am TEXT NOT NULL);

CREATE TABLE protokoll (                         -- GoBD-Änderungsprotokoll
  id INTEGER PRIMARY KEY, zeitpunkt TEXT NOT NULL, tabelle TEXT NOT NULL, datensatz_id INTEGER NOT NULL,
  aktion TEXT NOT NULL CHECK (aktion IN ('neu','geaendert','storniert','geloescht_entwurf')),
  alt_json TEXT, neu_json TEXT
);
```

Regeln:
- Buchungen mit `zahlungsdatum <= festschreibungen.bis_datum` sind schreibgeschützt (UI **und** Trigger in SQLite).
- Automatische Nummern (Buchung, Kunde, Belege und Stornobelege bei eingeschalteter Automatik) werden atomar vergeben:
  `UPDATE nummernkreise SET naechste = naechste + 1 WHERE id = ? RETURNING naechste - 1`. Schon vergebene Nummern
  (in der Tabelle oder im Protokoll einer gelöschten Zeile) werden dabei übersprungen, automatisch gibt es keine Nummer
  zweimal (`nummern.rs` `vergeben_mit`). Buchungs- und Kundennummern bleiben immer automatisch und eindeutig (`UNIQUE`).
- **Belegnummern sind frei** (Entscheidung vom 29.11.2026, Migration 0013): Quittung, Rechnung, Angebot und Eigenbeleg
  bekommen ihre Nummer standardmäßig vom Nutzer (§6.6), automatisch nur mit der Einstellung `belegnummern_auto` (fehlt =
  aus). `rechnungen.nummer` ist deshalb **nicht eindeutig**: Eine Nummer vom Quittungsblock, aus dem alten Programm oder
  zweier Blöcke kann schon vorkommen; die App weist darauf hin, sperrt aber nicht – die Verantwortung für eindeutige
  Rechnungsnummern (§ 14 Abs. 4 Nr. 4 UStG) liegt beim Nutzer. Hart abgelehnt werden nur mehr als 60 Zeichen und
  Zeilenumbrüche/Steuerzeichen. **Leere Nummer ist erlaubt** (Entscheidung vom 30.11.2026): ohne Automatik und mit leerem
  Feld wird der Beleg **ohne Nummer ausgestellt** und festgeschrieben wie jeder andere; gespeichert als `nummer = ''`.
  Entwurf heißt immer `nummer IS NULL` (die GoBD-Trigger aus 0007 greifen über `IS NOT NULL` auch bei ''), Prüfung
  ausgestellt/Entwurf nur über NULL (`ist_ausgestellt` in `rechnungen.rs`, `istAusgestellt` in `lib/numbering.ts`), nie
  über die Wahrheit des Texts. `buchungen.belegnummer` bleibt dann NULL; der Zähler bleibt unberührt; der Hinweis „gibt
  es schon“ und die übersprungenen Nummern ignorieren ''. Anzeige überall „ohne Nr.“ (`nummerText`, `belegName`; Rust
  `nummer_anzeige`), in der Liste nach Nr. sortiert am Ende des Registers; Blatt und PDF ohne „Nr.“-Zeile und ohne
  ENTWURF-Wasserzeichen; GiroCode-Verwendungszweck Kunde + Belegdatum (EPC-Grenzen); PDF-Name „Quittung 2026-10-14.pdf“.
  Rust setzt die Regel in der Ausstell-Transaktion durch (`eigene_uebernehmen`: Zähler ggf. weiter), Protokoll mit
  `nummer_manuell`, bei schon vorhandener Nummer `nummer_doppelt`, ohne Nummer `nummer_leer: true`. Belege werden **überall per ID** verknüpft und gesucht (Storno
  `storno_von_id`, Buchung `rechnung_id`, Termin, PDF, Scan), nie per Nummer; der gewöhnliche Index `rechnungen_nummer`
  dient nur Suche und Hinweis. **Stornobelege folgen derselben Regel** (Entscheidung vom 30.11.2026, `nummer_festlegen`
  in `rechnungen.rs`, gemeinsam mit dem Ausstellen; Kreis des Originals, Jahr von heute): eingetragene Nummer aus dem
  Storno-Dialog (`beleg_stornieren` mit `eigeneNummer`), sonst mit Automatik die nächste freie, sonst ohne Nummer ('');
  Protokoll des Stornobelegs ebenso mit `nummer_manuell`/`nummer_doppelt`/`nummer_leer`. Jeder Wert ist im Typst-Satz (nur JSON-Daten, §7.7),
  Dateinamen (Ablage per sha256), `mailto:` (encodeURIComponent) und GiroCode (einzeilig, Längengrenze) sicher.
- **Migration 0013** hebt nur das `UNIQUE` auf: Der Neubau der Tabelle wäre hier unsicher (in der Migrations-Transaktion
  bleibt `foreign_keys` an, `RENAME` zöge die Fremdschlüssel von Positionen, Buchungen, Belegen und Storni mit, `DROP`
  löschte kaskadierend), daher per `writable_schema` nur „UNIQUE“ aus der Spaltendefinition und der automatische Index
  wird ein gewöhnlicher, danach `DROP INDEX` + `CREATE INDEX rechnungen_nummer`; Vor- und Nachbedingungen bricht die
  Migration bei Abweichung ab. Tests in `datenbank.rs` (`migration_0013_hebt_nur_unique_auf`, `sicherung_vor_0013`,
  `umbenennen_zieht_fremdschluessel_mit`): alle Zeilen gleich, Schema bis auf den Index gleich, integrity/foreign_key_check
  sauber, GoBD-Trigger greifen weiter; vorher die übliche Sicherung `kladdy-vor-migration-0013-…`.
- **Migration 0015** `kunden_loeschen_storno` (§2.10): legt den Trigger `rechnungen_ausgestellt_aendern` mit gleichem Namen
  neu an, Wort für Wort wie in 0007 bis auf **eine** Lockerung: `kunde_id` darf von einem Wert auf NULL gehen, wenn der
  Beleg storniert oder selbst ein Stornobeleg ist. NULL ⇒ Wert, Wert ⇒ anderer Wert und Wert ⇒ NULL an nicht stornierten
  Belegen bleiben verboten, Schnappschuss-Spalten unverändert geschützt. Nur `kunden.rs` (`loeschen`) nutzt das, in der
  Lösch-Transaktion und mit Protokoll. Tests in `datenbank.rs` (`trigger_erlaubt_kunde_nur_bei_storno_loesen`,
  `migration_0015_lockert_nur_kunde_id`: auf gefüllter 0014-Datenbank alle Daten und Spalten gleich, nur dieser Trigger
  anders) und zwei neue Einträge in `MUSS_SCHEITERN` der Fixture-Leiter. Ausgeliefert mit v1.5.0 (zusammen mit 0014);
  die Fixture `kladdy-v0015` (Stand 15) deckt beide ab: Vorlagen mit `abschnitte_json` neben unveränderten Bausteinen,
  Schnappschuss Version 2, gelöschter Kunde mit entknüpftem storniertem Beleg, Stornobeleg, Buchung und Gegenbuchung.
- **Papierbeleg abgeheftet** (Entscheidung vom 11.12.2026, Migration 0016 `papier_posten_positionen`, Tabelle
  `papierbelege`): Häkchen an einer **Ausgabe**, deren Beleg auf Papier im Ordner liegt. Eine Ausgabe gilt dann nicht als
  „ohne Beleg“ – ebenso wenig mit eingetragener Belegnummer. **Eine** Regel für Liste, Filter, Zähler, Auswertung und
  Schublade: `fehltBeleg` in `lib/buchungen.ts` (Vitest). Bewusst eine **eigene Tabelle statt einer Spalte**: Der Vermerk
  ist kein Buchungsinhalt, sondern ein Ablagevermerk und bleibt **auch bei festgeschriebenen Buchungen** änderbar – die
  GoBD-Trigger auf `buchungen` greifen weiter, die Buchung selbst bleibt unverändert. Kein `ON DELETE CASCADE`.
  Schreiben nur in Rust (`papierbelege.rs`), jedes Setzen/Entfernen mit Protokoll (`tabelle` 'papierbelege',
  `datensatz_id` = Buchungs-ID, 'neu' bzw. 'geloescht' mit der Zeile): neue Ausgabe in der Transaktion von
  `buchung_anlegen`, Änderung in der von `buchung_aendern` (Feld `papier`, fehlt = unverändert; Typ ⇒ Einnahme entfernt
  den Vermerk), an gesperrten Buchungen über den eigenen Command `papierbeleg_setzen`; `buchung_loeschen` entfernt den
  Vermerk mit. Nur an echten Ausgaben, nicht an stornierten Einträgen und Gegenbuchungen (Entfernen geht immer).
  **Einnahmen** behalten die „Papierquittung“ (`belegnummer` 'Papier', `PAPIER_BELEG` in `lib/ertrag.ts`), kein zweites
  Häkchen; bestehende Daten werden nicht umgeschrieben. Digital erhaltene Rechnungen (PDF per E-Mail, E-Rechnung) gehören
  als Datei an die Buchung – ein Ausdruck genügt dafür nicht (GoBD); die Schublade weist dezent darauf hin.
  Test `migration_0016_legt_nur_neue_tabellen_an` (gefüllte 0015-Datenbank: alle Daten, Spalten und Schema-Objekte
  gleich, nur neue Tabellen; Vermerk an festgeschriebener Buchung möglich, die Buchung bleibt gesperrt). 0016 ist noch
  nicht ausgeliefert; die Leiter migriert `kladdy-v0015` (v1.5.0) darüber. Sicherungen (`VACUUM INTO`) und Datenprüfung (alle Tabellen) erfassen die
  Tabelle ohne Änderung.
- **Posten** (Entscheidung vom 11.12.2026, ebenfalls Migration 0016, Tabelle `posten`; in der Oberfläche seit 13.12.2026
  **„Häufige Einträge“**, §6.10 – Tabelle, Code und Protokoll heißen weiter `posten`): hinterlegte Beschreibungen für
  wiederkehrende Ein- und Ausgaben, damit gleiche Kosten und Leistungen immer gleich heißen (z. B. „Tanken Diesel“,
  „Handyvertrag“, „Heckenschnitt“). Je Posten Art, Text, optional Kategorie (derselben Art), bei Ausgaben Geschäft und ein
  Standardbetrag. **Reine Eingabehilfe:** Buchungen und Positionen verweisen nicht darauf (sie tragen ihren Text selbst),
  daher dürfen Posten jederzeit geändert, gelöscht und umsortiert werden. Text je Art eindeutig ohne Groß/klein (im Code
  getrimmt und mit zusammengefasstem Leerraum geprüft, `postenPruefen` in `lib/posten.ts`; der Index `posten_text` ist das
  Netz). Schreiben wie bei den Kategorien aus dem Frontend (`lib/queries/posten.ts`): je Änderung ein SQL-Befehl, danach
  das Protokoll (`tabelle` 'posten', 'neu' mit der Zeile, 'geaendert' nur mit den geänderten Feldern, 'geloescht' mit der
  ganzen Zeile; Umsortieren ein einziges `UPDATE … CASE`). Test `migration_0016_legt_nur_neue_tabellen_an` prüft CHECKs und
  Eindeutigkeit; Sicherungen und Datenprüfung erfassen die Tabelle ohne Änderung, Demo-Daten bringen Posten beider Arten mit.
- **Buchungspositionen** (Entscheidung vom 11.12.2026, ebenfalls Migration 0016, Tabelle `buchungspositionen`): Eine
  **Ausgabe** oder eine **Einnahme ohne eigenen Beleg** lässt sich in Positionen aufteilen (Baumarkt-Bon mit drei Posten,
  Pflegevertrag aus zwei Leistungen). Je Position nur **Text und Zeilenbetrag** (brutto, wie auf dem Bon) – keine Menge,
  keine Einheit; die Kategorie gilt für die ganze Buchung. Optional: gespeichert wird nur ab **zwei** Positionen (eine
  einzige ist einfach Betrag und Beschreibung). **Invariante in Rust:** Summe der Positionen == `buchungen.betrag_cent`,
  nie still angepasst (`buchungspositionen.rs`, Gegenstück `lib/buchungspositionen.ts`, Vitest). Abgelehnt: eine einzelne
  Position, leerer Text, Betrag ≤ 0, abweichende Summe, Buchungen mit eigenem Beleg (`rechnung_id`: dort stehen die
  Positionen auf dem Beleg), AfA/Pauschalen und Storno-Gegenbuchungen. Geschrieben nur in den Transaktionen von
  `buchung_anlegen`/`buchung_aendern` (Feld `positionen`: fehlt = unverändert, leere Liste = entfernen, sonst ersetzen; ein
  geänderter Betrag ohne neue Positionen scheitert an der Summenregel) und `buchung_loeschen` (löscht sie mit). Protokoll
  im Eintrag der Buchung (`tabelle` 'buchungen', Schlüssel `"positionen"` in alt/neu: 'neu', 'geaendert' nur bei
  Änderung, 'geloescht' mit der ganzen Zeile samt Positionen). **Storno:** die Positionen bleiben am Original, die
  Gegenbuchung hat keine. Bekommt die Zahlung nachträglich einen eigenen Beleg (`beleg_zu_buchung`, Verknüpfen einer
  vorhandenen Zahlung), weichen ihre Positionen denen des Belegs – mit Protokoll in derselben Transaktion. **GoBD-Trigger**
  `buchungspositionen_festgeschrieben_neu/_aendern/_loeschen`: Anlegen, Ändern und Löschen scheitern, wenn die Buchung
  im festgeschriebenen Zeitraum liegt oder `festgeschrieben` gesetzt ist (Fixture-Leiter: `GOBD_TRIGGER` und ein Eintrag
  in `MUSS_SCHEITERN`). Kein `ON DELETE CASCADE`. Auswertung, EÜR und Export rechnen unverändert mit der Buchung.
  Sicherungen und Datenprüfung erfassen die Tabelle ohne Änderung; die Demo-Daten teilen einige Baumarkt-Ausgaben und den
  Pflegevertrag auf. Test `migration_0016_legt_nur_neue_tabellen_an` prüft CHECKs, Eindeutigkeit, Fremdschlüssel und
  Trigger.
- Quittung ausstellen ⇒ Beleg **und** Einnahme-Buchung in einer Transaktion (Quittung ist immer bezahlt).
- Rechnung „bezahlt“ ⇒ Einnahme-Buchung mit `zahlungsdatum = bezahlt_am`, `rechnung_id` gesetzt; zurück auf „offen“ ⇒
  Storno-Buchung (`storno_von_id`), die ursprüngliche Buchung bleibt erhalten.
- Jede Änderung an `buchungen`, `rechnungen`, `belege` ⇒ Eintrag in `protokoll`.
- **Buchungen ohne Geldfluss** (`art` = 'afa' bzw. 'pauschale', z. B. jährliche Abschreibung, Kilometer- oder
  Homeoffice-Pauschale) haben keinen Zahlungsweg, zählen in der EÜR, aber **nicht** in der Liquiditätsvorschau und nicht
  in „ohne Beleg“. Sie erscheinen in Ein- & Ausgänge mit eigenem Symbol und sind nur über das Anlagen- bzw.
  Pauschalen-Modul änderbar.
- **Storno einer Buchung:** Gegenbuchung mit `storno_von_id` (höchstens eine je Buchung, eindeutiger Index), gleicher
  Typ, gleiche Kategorie, `betrag_cent` ebenfalls positiv. **Zeilen mit `storno_von_id` zählen in allen Summen negativ.**
  Zahlungsdatum wie das Original, liegt es im festgeschriebenen Zeitraum, dann der Tag des Stornos. Die Liste zeigt das
  Original durchgestrichen mit „storniert“, die Gegenbuchung selbst nicht.
- **Buchungsnummer:** Jahr der Erfassung (nicht das Zahlungsdatum), der Kreis läuft nie rückwärts; Nachträge im Januar
  für Dezember erhalten also eine Nummer des neuen Jahres.
- **Kauf eines Anlageguts** (über der GWG-Grenze): echte Zahlung (`art` 'zahlung', mit Beleg und Zahlungsweg), aber in der
  EÜR nicht sofort abziehbar – sie verweist per `anlage_id` auf die Anlage, abgezogen wird über die AfA-Buchungen.

**Sicherungen (umgesetzt 21.11.2026, `src-tauri/src/sicherungen.rs`, `src/lib/sicherungen.ts`):** Kopien per
`VACUUM INTO` in `<appDataDir>/sicherungen/<anlass>/<stamm>-<anlass>-JJJJMMTT-hhmmss.db` (UTC, nie überschrieben;
`kladdy` bzw. `kladdy-dev` trennt Release und Entwicklerversion). Anlässe: `automatisch` (bei jedem Start, ehe die Datenbank
geöffnet wird; nur wenn die Datei existiert und nicht leer ist), `manuell` („Jetzt sichern“), `vor-update`,
`vor-migration` (vor offenen Migrationen, wie bisher) und `vor-wiederherstellung`. Nur `automatisch/` rotiert, nach
UTC-Kalender aus dem Dateinamen (Entscheidung vom 30.11.2026, vorher: die 10 neuesten, je Tag eine für 30 Tage, je Monat
eine für 12 Monate): von heute alle, höchstens die 10 neuesten (`HEUTE_HOECHSTENS`); je Kalendertag die neueste für 10
Tage (`TAGE_BEHALTEN`), je Kalendermonat die neueste für 12 Monate (`MONATE_BEHALTEN`) und je Kalenderjahr die neueste
für 10 Jahre (`JAHRE_BEHALTEN`), der laufende Zeitraum zählt jeweils mit; ältere Tage behalten nicht mehr einfach die
neuesten insgesamt. Außerdem rotiert `vor-update/` (Entscheidung vom 30.11.2026): erst **nach** einer gelungenen neuen
Kopie bleiben die 5 neuesten (`VOR_UPDATE_BEHALTEN`, `vor_update_rotieren`), nur Dateien des eigenen Stamms mit passendem
Namen, die neue nie; eine ältere Kopie mit mehr als doppelt so vielen Zeilen wie die neue (Schutz wie unten) oder eine
unlesbare bleibt trotzdem, und ist die neue nicht lesbar, wird dort nicht aufgeräumt. Ein Fehler beim Aufräumen lässt
die Sicherung gelten (nur im Log). `manuell/`, `vor-migration/` und `vor-wiederherstellung/` werden nie gelöscht. Hat
die Datenbank (Buchungen + Belege + Kunden +
Belegdateien) weniger als die Hälfte der Zeilen der zeilenreichsten automatischen Kopie der letzten 30 Tage
(`VERGLEICH_TAGE`, bewusst unabhängig vom kürzeren Tagesfenster der Rotation; oder fehlt sie), wird in diesem Start
**nicht** aufgeräumt und ein bleibender Warn-Toast nennt die Sicherung („Deine Daten sind deutlich weniger als in der Sicherung vom …“,
Aktion „Sicherungen ansehen“; Issue #52). Fehler beim automatischen Sichern blockieren den Start nicht, sie erscheinen
als Warn-Toast. Einstellungen › Daten › Sicherungen listet
alle Kopien (Zeitpunkt, Anlass, Größe, Buchungen/Belege/Kunden, schreibgeschützt aus der Kopie gelesen; fremde oder neuere
Kopien „nicht nutzbar“). **Wiederherstellen:** Pfad geprüft (nur `sicherungen/<anlass>/<datei>`, kein `..`, keine
Symlinks), Kopie geprüft (`quick_check`, bekannte Migrationen mit passender Prüfsumme), Merkdatei `<db>.wiederherstellen`,
Neustart. Beim nächsten Start vor allem anderen: aktuellen Stand nach `vor-wiederherstellung/` sichern (klappt das nicht
⇒ Abbruch, nichts überschrieben), `-wal`/`-shm` entfernen, Kopie über eine temporäre Datei atomar einsetzen; danach laufen
die Migrationen wie gewohnt (mit eigener Sicherung). Abgelegte Belegdateien und das Logo sind nicht in der Kopie; sie
sichert die Sicherung ins Ziel (unten).

**Sicherung ins Ziel außerhalb des Macs (umgesetzt 12.12.2026, Entscheidung vom 12.12.2026, Issue #60,
`src-tauri/src/zielsicherung.rs`, `src/lib/zielsicherung.ts`):** Ziel = ein Ordner, den der Nutzer wählt (iCloud Drive,
USB-Stick, externe Platte), gespeichert in `einstellungen['sicherungsziel']` als `{ "ordner", "seit" }` (mit Protokoll,
`null` = kein Ziel; keine Migration). Der Stand (letzter Erfolg mit Zahlen, letzter Fehler) liegt in
`<appDataDir>/sicherungsziel-status[-dev].json`, nie in der Datenbank. Aufbau im Ziel:
- `kladdy-sicherung.json` (Marker: `app` = `de.kladdy.desktop`, `format` 1). Ohne Marker oder mit fremder App-Kennung
  fasst Kladdy einen Ordner nicht an; ein neueres Format wird abgelehnt. Wählt der Nutzer einen fremden, nicht leeren
  Ordner, legt Kladdy darin `Kladdy-Sicherung/` an; einen leeren oder fehlenden Ordner namens `Kladdy-Sicherung` (Vorschlag
  „iCloud Drive verwenden“: `~/Library/Mobile Documents/com~apple~CloudDocs/Kladdy-Sicherung`) nimmt es direkt. Ein Ziel
  im Datenordner von Kladdy (oder umgekehrt) wird abgelehnt.
- Release-Builds schreiben direkt ins Ziel, die Entwicklerversion nur in `entwicklung/` darunter; im Demo-Modus wird
  nicht ins Ziel gesichert.
- `datenbank/<anlass>/<stamm>-<anlass>-JJJJMMTT-hhmmss.db` (`automatisch`, `manuell`, `vor-update`): `VACUUM INTO` in eine
  Zwischendatei `.<name>.<pid>-<n>.kladdy-teil` im Ziel, geprüft wie die Sicherung vor Migrationen (nur lesend,
  `integrity_check`, Zeilen je Tabelle = Quelle; ändert sich die Datenbank währenddessen, neuer Versuch), dann
  umbenannt, nie überschrieben. Rotation mit denselben Funktionen wie lokal (`automatisch/` samt Schutz „deutlich weniger
  Daten“, `vor-update/` die 5 neuesten); `manuell/` nie.
- `belege/<JJJJ>/<sha256>.<endung>` (derselbe relative Pfad wie `belege.pfad`) und `logos/logo-<sha256>.png` (alle Logos
  der Logo-Ablage und die in der Kopie genannten): jede Datei genau einmal. Nur Fehlendes wird kopiert (Zwischendatei,
  SHA-256 der Quelle beim Lesen und der Kopie im Ziel, dann umbenennen). Eine vorhandene Datei wird nie überschrieben;
  hat sie eine andere Größe, wird das gemeldet. Den vollen Inhaltsvergleich macht „Ziel prüfen“ (jede Datei lesen) und
  das Wiederherstellen – ein Lauf liest vorhandene Dateien im Ziel bewusst nicht, sonst lädt iCloud jedes Mal alle
  ausgelagerten Dateien. In `belege/` und `logos/` wird nie etwas gelöscht. Pfade aus der Datenbank müssen genau dem
  Schema entsprechen (kein `..`, Prüfsumme im Namen = Zeile); symbolische Links im Ziel werden nicht benutzt.
- Wann: einmal am Tag nach dem Start (nach der lokalen Sicherung, im Hintergrund, alle 30 Minuten erneut versucht,
  solange es heute noch nicht geklappt hat), vor jedem Update zusätzlich zur lokalen Kopie (Fehler halten das Update
  nicht auf) und über „Jetzt sichern“. Ein Lauf zur Zeit (Sperre). Ein Abbruch hinterlässt nur Zwischendateien; der
  nächste Lauf entfernt solche, die älter als eine Stunde sind, und macht weiter. Gelöscht wird im Ziel sonst nur über
  die Rotation (Test `nur_bekannte_stellen_loeschen_ordner`).
- Ziel fehlt, voll oder iCloud aus: nichts geht kaputt, die lokale Datenbank und die Ablagen werden nur gelesen. Der
  Fehler wird gemerkt und unter Einstellungen › Datensicherung gezeigt („kein Platz mehr“ eigens benannt).
- iCloud-Dateien „nur in der Cloud“ (`SF_DATALESS`): Lesen lässt macOS sie laden; Kladdy wartet höchstens 3 Minuten je
  Datei und meldet dann „liegt nur in iCloud und wurde nicht rechtzeitig geladen“. Kein `brctl`.
- **Wiederherstellen aus dem Ziel** (auch auf einem leeren Mac): Ordner wählen, Marker prüfen, Kopien auflisten wie lokal.
  Die gewählte Kopie wird über eine Zwischendatei nach `sicherungen/aus-ziel/` geholt und geprüft (`quick_check`,
  bekannte Migrationen = Downgrade-Schutz), dann jede Belegdatei und jedes Logo, auf das sie verweist und das lokal
  fehlt, aus dem Ziel geholt und per SHA-256 geprüft (nie überschrieben; fehlende, im Ziel abweichende oder lokal
  abweichende Dateien werden aufgelistet). Danach wie lokal: vormerken, Neustart, vorher Sicherung nach
  `vor-wiederherstellung/`; der Hinweis nach dem Start bietet „Belegdateien prüfen“ an.
**Schutz der Migrationen (cargo test):** SHA-256 jeder ausgelieferten Migration ist festgehalten (ausgelieferte
Migrationen nie ändern, für jede neue einen Hash ergänzen); ein Upgrade-Test füllt für jeden Zwischenstand alle
vorhandenen Tabellen, migriert auf den neuesten Stand und prüft, dass keine Zeile fehlt und Stichwerte gleich bleiben.

### Datensicherheit bei Migrationen und Updates (umgesetzt 30.11.2026)

Ziel: Kundendaten (alle Tabellen, Belegdateien, Logo) überleben jede Migration und jedes App-Update. Durchgesetzt von Tests
(`src-tauri/src/migrationsschutz.rs`, `datenbank.rs`) und beim Start (`src-tauri/src/datenpruefung.rs`, `src/lib/datenpruefung.ts`).

1. **Leiter-Test mit eingefrorenen Datenbanken** (`fixtures_ueberleben_alle_migrationen`): In `src-tauri/tests/fixtures/`
   liegt je Release mit neuer Migration eine Datenbank `kladdy-vNNNN.db` (Schema-Stand NNNN) mit realistischen Daten in
   **jeder** Tabelle (Sonderfälle: festgeschriebene Buchung, Storno-Paar, ausgestellte, stornierte und Entwurfs-Belege,
   Termin-Entwurf, entknüpfte Belegdatei, anonymisierter Kunde, Sonderzeichen). Erzeugt aus den Migrationen bis NNNN und
   `kladdy-vNNNN.sql` per `KLADDY_FIXTURE=NNNN cargo test fixture_erzeugen -- --ignored`; danach nie mehr geändert
   (README im Ordner). Der Test kopiert jede Fixture, migriert sie auf den neuesten Stand und verlangt: keine Tabelle
   weg, Zeilenzahlen gleich, jeder vorhandene Wert jeder Zeile gleich (Vergleich über den Primärschlüssel, Werte per
   `quote()`), `integrity_check` „ok“, `foreign_key_check` leer, kein Trigger und kein Index verschwunden, alle
   GoBD-Trigger da und wirksam (Löschen/Ändern von Protokoll, Belegen, Festschreibungen, festgeschriebenen Buchungen und
   ausgestellten Belegen scheitert), Schema gleich dem einer frisch migrierten Datenbank. Neue Migrationen sind damit
   automatisch abgedeckt. Fixtures heute: `kladdy-v0012`, `kladdy-v0013` (v1.3.x), `kladdy-v0015` (v1.5.0; v1.4.x
   brachte keine Migration). **Gewollte Änderungen** an vorhandenen Daten stehen in `datenpruefung::AUSNAHMEN` (Version,
   Tabelle, Art: neue Zeilen, Zeilen weg, geänderte Spalten, Tabelle oder Trigger weg) und nennen jeweils den Test, der
   genau das prüft (`ausnahmen_haben_eigene_tests` verlangt, dass es ihn gibt). Heute: 0008 neue Kategorien, 0011
   `vorlagen_design` und `vorlage_id` der Entwürfe.
2. **Ausgelieferte Migrationen sind eingefroren:** SHA-256 jeder Datei in `PRUEFSUMMEN`
   (`ausgelieferte_migrationen_unveraendert`, Meldung „Migration N wurde nach der Auslieferung geändert. Nie ändern, neue
   Migration anhängen!“); neue Dateien hinten anhängen und ihren Hash ergänzen. Jede Datei in `migrations/` muss in
   `MIGRATIONEN` stehen (`jede_migrationsdatei_ist_eingetragen`). Zusätzlich prüft der Leiter-Test die sqlx-Prüfsummen
   (SHA-384) in jeder Fixture.
3. **Prüfregeln für Migrationsdateien** (`migrationen_ohne_gefaehrliche_befehle`, ohne Kommentare und Zeichenketten
   gelesen): `DROP TABLE`, `DROP COLUMN`, `DELETE FROM` ohne `WHERE`, `ALTER TABLE … RENAME`, `PRAGMA foreign_keys`,
   `writable_schema` und eigene Transaktionsbefehle (`BEGIN;`, `COMMIT`, `ROLLBACK`, `SAVEPOINT`; sqlx führt jede Migration
   schon in einer Transaktion aus) sind nur erlaubt, wenn die Datei eine Markierung trägt:
   ```sql
   -- SICHERHEIT: geprüft in migration_0013_schreibt_schema_um
   ```
   (eigene Zeile, genau dieses Präfix, danach der Name eines `#[test]` unter `src-tauri/src` oder `src-tauri/tests`, nicht
   `#[ignore]`; mehrere Markierungen erlaubt). Der Test muss die Wirkung auf vorhandene Daten prüfen (vorher/nachher).
   Einzige Altlast ohne Markierung: 0006 (Protokoll-Tabelle neu aufgebaut, geprüft in `migration_0006_behaelt_das_protokoll`).
4. **Sicherung vor Migrationen wird geprüft:** Nach dem `VACUUM INTO` wird die Kopie nur lesend geöffnet:
   `integrity_check` und Zeilenzahl jeder Tabelle gleich der Quelle. Klappt das nicht, gilt die Sicherung als
   fehlgeschlagen (Datei bleibt zu, wie bisher), die Kopie wird nicht gelöscht, sondern in `*.db.ungueltig` umbenannt.
   Sicherungen in `vor-migration/` werden **nie** von der Rotation gelöscht (nur `automatisch/` und `vor-update/`
   rotieren; Tests `rotation_loescht_nur_automatische_mit_passendem_namen`, `vor_update_behaelt_die_5_neuesten`).
5. **Vergleich nach der Migration:** Hat dieser Start vor Migrationen gesichert, ruft `src/lib/db.ts` direkt nach
   `Database.load` einmal `migration_pruefen`: Zeilen jeder Tabelle mit der Sicherung vergleichen (Ausnahmen wie oben),
   `integrity_check`. Fehlt etwas oder ist die Datei beschädigt, blockiert die Sperrseite
   (`components/shell/DatenbankSperre.tsx`) die App: Liste „Tabelle: vorher ⇒ nachher“, „Sicherung vom …
   wiederherstellen“ (vormerken + Neustart wie in Einstellungen › Daten) und „Trotzdem öffnen“. Gelöscht wird nie etwas.
6. **Downgrade, abgebrochene oder abweichende Migration:** Vor dem Öffnen liest der Start `_sqlx_migrations` nur lesend.
   Enthält die Datei Migrationen, die diese Version nicht kennt, ist eine als nicht erfolgreich vermerkt oder weicht eine
   Prüfsumme ab, wird **nichts** gesichert, rotiert, migriert oder geöffnet (`datenbank_url` liefert die Meldung) und die
   Sperrseite erklärt es: „Diese Daten stammen aus einer neueren Kladdy-Version – bitte die aktuelle Version
   installieren.“ bzw. Update nicht abgeschlossen mit „Sicherung vom … wiederherstellen“. Scheitert `Database.load`
   selbst (z. B. eine Migration bricht ab), fragt `db.ts` `datenbank_ladefehler`: Sind danach noch Migrationen offen,
   wird gesperrt (tauri-plugin-sql nimmt die Migrationen vor dem Lauf aus seiner Liste, ein zweiter Versuch öffnete die
   halb umgestellte Datei sonst ohne Migrationen); ist alles migriert, darf es erneut versucht werden.
7. **Dateien:** Kein Migrations- oder Update-Weg verschiebt oder löscht die Belegablage oder Logos (Migrationen sind
   reines SQL; `remove_dir_all` gibt es im Produktionscode nur für die Demo-Daten (der LaTeX-Arbeitsordner ist mit Tectonic entfallen), Test
   `nur_bekannte_stellen_loeschen_ordner`). Einstellungen › Daten › „Belegdateien prüfen“ (`belegdateien_pruefen`, nur
   lesend): jede Zeile in `belege` (Datei da? SHA-256 gleich?), das aktuelle Firmenlogo und die Logos in den
   Schnappschüssen ausgestellter Belege; Funde werden aufgelistet, nichts repariert. Die lokalen Kopien enthalten nur
   die Datenbank; Belegablage und Logos sichert die Sicherung ins Ziel (oben, Entscheidung vom 12.12.2026). Sie liest
   die lokalen Dateien nur und löscht im Ziel nur Zwischendateien und rotierte Datenbankkopien.
8. **Release-Sperre:** `.github/workflows/release.yml` führt vor Tag und Build `cargo test` auf genau dem Commit aus
   (auch wenn die CI den Rust-Teil übersprungen hat). Rot ⇒ kein Release.

---

## 6. Seiten & Funktionen

**Grundsätze (gelten für jede Seite):**
- **Jede Funktion genau einmal.** Ein- und Ausgänge werden nur über **„+ Erfassen“** im Kopf von Ein- & Ausgänge (⌘N von
  überall) bzw. per Datei-Drop erfasst. Keine zweiten Erfassen-Knöpfe – auch nicht in der Kopfzeile, wo er z. B. bei Terminen
  fehl am Platz wäre –, keine Schnellerfassungs-Zeilen in Listen. Andere Stellen dürfen die Erfassen-Schublade
  nur *vorbelegt öffnen* (z. B. „Neuen Auftrag erfassen“ beim Kunden), aber keinen eigenen Erfassen-Weg haben.
- **Statistik nur in der Auswertung.** Listen (Ein- & Ausgänge, Belege, Kunden) zeigen keine KPI-Kacheln oder
  Summenzeilen, höchstens die Anzahl der Einträge.
- **Keine Konten.** Statt Kontoständen gibt es je Zahlung den Zahlungsweg (Bar · Überweisung/Karte · PayPal), siehe §2.8.
- **Laufende Nummern** für alles, was man selbst ausstellt (Quittung QU-JJJJ-NNN, Rechnung RE-JJJJ-NNN, Angebot AN-…, Eigenbeleg EB-…).
- Einstellungen **nur** als ⚙ oben rechts; die Marke oben links führt zur Startseite (Ein- & Ausgänge).

### 6.1 Seitenleiste (272 px, einklappbar auf 76 px)
Nur Navigation, genau **fünf Einträge** (Icon + Name, aktiver Eintrag `accent-soft` + 2-px-Akzentkante links):
**Ein- & Ausgänge** (Hinweis „2 Zahlungen fällig“ in Warnfarbe = fällige wiederkehrende Zahlungen, §6.3; Entscheidung vom
13.12.2026 – kein Zähler für „ohne Beleg“, das ist beim Arbeiten mit Papierquittungen normal) · **Termine** (Zähler = heute, rot = nachzutragen bzw. Beleg fehlt) · **Belege** (roter Zähler = überfällig) · **Kunden** · **Auswertung**.
Unterseiten markieren ihren Menüpunkt mit (Beleg-Maske und Vorlagen → Belege; Liquidität, Kennzahlen,
Steuer & Export → Auswertung). Keine Konten, keine Monatsbilanz, keine Liste offener Posten in der Seitenleiste.
**Eingeklappt** nur die Icons, **mittig** (Beschriftung nimmt dann keinen Platz mehr ein: `flex: 0 0 0`), Zähler als kleines
Bläschen oben rechts am Icon, Name als Tooltip.

### 6.2 Kopfzeile (68 px, Glas) und der eine Erfassen-Weg
Links Seitenleisten-Knopf · Mitte **Suche/Befehlspalette** (⌘K; Feld „Suchen oder springen …“ mit **fester Breite** von 560 px, nur bei schmalem Fenster schmaler; Rand, Lupe und ⌘K-Taste in Akzentfarbe mit feinem Lichthof, damit sie sich von der Suche der Seite abhebt – Entscheidung vom 30.11.2026): durchsucht Ein- & Ausgänge, Belege, Termine, Kunden,
Kennzahlen und Seiten (auch die Reiter der Auswertung). Mit `>` am Anfang nur Befehle: „Ausgabe erfassen“, „Einnahme
erfassen“, „Quittung schreiben“, „Rechnung schreiben“ (beide öffnen die Erfassen-Schublade mit vorgewähltem Beleg),
„Termin eintragen“, „Angebot schreiben“, „Eigenbeleg erstellen“, „Vorlagen bearbeiten“, „Kunde anlegen“, Hell/Dunkel (⇧⌘L),
Einstellungen.
Rechts nur Hell/Dunkel · ⚙. **Kein Erfassen-Knopf in der Kopfzeile** – der sitzt auf der Seite Ein- & Ausgänge (§6.3);
⌘N öffnet die Erfassen-Schublade trotzdem von jeder Seite aus.

### 6.3 Ein- & Ausgänge (Startseite)
Eine ruhige Liste aller geschäftlichen Zahlungen – kein Kontoauszug, keine Salden, keine Summen-Kacheln.
- **Kopf:** links Titel „Ein- & Ausgänge“ mit Untertitel „Alle geschäftlichen Zahlungen · es zählt das Zahlungsdatum“ ·
  rechts die Suche und der Primärknopf **„+ Erfassen“** (⌘N); der Zeitraum (Monat · Quartal · Jahr ‹ ›) steht in der
  Filterleiste bei den Reitern. Umbruch wie jeder Seitenkopf (§9.3, Entscheidung vom 12.12.2026): der Untertitel bricht
  um, Suche und „+ Erfassen“ bleiben rechts; die frühere Container-Query (< 960 px) für den mittigen Zeitraum entfällt.
- **„Fällig“** (Entscheidung vom 13.12.2026): über Filterleiste und Tabelle, **nur wenn etwas fällig ist**, warm hinterlegt
  wie „Nachtragen“ auf Termine (§6.5), keine Kennzahlen-Kacheln, unabhängig von Zeitraum und Filter. Kopf „Fällig ·
  2 wiederkehrende Zahlungen · gebucht wird erst mit „Buchen““. Eine Zeile je **wiederkehrender Zahlung** (§6.10), die aktiv
  ist und deren nächste Fälligkeit (`wiederkehrend.naechstes_datum`) heute oder früher liegt: „fällig seit“ bzw. „heute
  fällig“ mit Datum · Beschreibung, darunter die Kategorie · Betrag mit echtem Vorzeichen („−29,99 €“, Farbe nur
  zusätzlich) · **Überspringen** · **Buchen**. Sind mehrere Termine offen (z. B. drei Monate nicht gebucht), steht nur der
  älteste da, dazu „+2 weitere fällig“; nach Buchen bzw. Überspringen kommt der nächste.
  - **Buchen** öffnet die eine Erfassen-Schublade (§6.4) vorbelegt: Art, Betrag, Beschreibung, Zahlungsdatum = Fälligkeit,
    Kategorie, Geschäft bzw. Kunde (per ID), Zahlungsweg – alles änderbar (z. B. ein anderer Betrag in diesem Monat).
    Speichern bucht mit `buchungen.wiederkehrend_id` und rückt die Fälligkeit **in derselben Rust-Transaktion** einen
    Rhythmus-Schritt weiter (`buchung_anlegen` mit `wiederkehrend: { id, faellig }`, `liquiditaet::gebucht_in`).
    Idempotent: Ist der Termin inzwischen gebucht oder übersprungen (Fälligkeit ≠ `faellig`), lehnt Rust ab („… ist für den
    20.11.2026 schon gebucht oder übersprungen …“), es entsteht keine Buchung und keine Nummer. Toast „… · „Handyvertrag“ als
    nächstes am 20.12.2026 fällig“ mit „Rückgängig“ (storniert die Buchung und setzt die Fälligkeit zurück, s. u.).
  - **Überspringen** rückt ohne Buchung einen Schritt weiter (`wiederkehrend_ueberspringen`, gleiche Prüfung). Toast mit
    **„Rückgängig“** (`wiederkehrend_zuruecksetzen`): setzt nur zurück, wenn die Fälligkeit seitdem unverändert ist.
  - Monatsende wird gekappt, der Tag bleibt: 31.1. ⇒ 28.2. ⇒ 31.3. (Tag aus der Vorlage).
  - Gebucht wird **nie automatisch** (Ist-Prinzip, §2.1). Jede Änderung der Fälligkeit steht im Protokoll (`alt`/`neu` mit
    `anlass` gebucht · uebersprungen · rueckgaengig, beim Buchen mit `buchung_id`).
  - **Storno** einer so entstandenen Buchung ändert die wiederkehrende Zahlung nicht (die Fälligkeit bleibt
    weitergerückt; wer den Termin neu buchen will, erfasst ihn normal oder setzt das Datum in den Einstellungen zurück).
    Die Gegenbuchung trägt dieselbe `wiederkehrend_id` (für die Liquidität, §6.9.2).
  - **„Schon gebucht?“** (Entscheidung vom 13.12.2026): für Zahlungen, die schon von Hand erfasst wurden. Klappt unter der
    Zeile die passenden Buchungen auf: gleiche Art, echte Zahlung, **noch zu keiner** wiederkehrenden Zahlung, nicht
    storniert, keine Gegenbuchung, **nicht festgeschrieben**, Zahlungsdatum **±10 Tage** um die Fälligkeit; nächster Betrag
    zuerst, dann nächstes Datum (`zuordenbarSortiert`). „Zuordnen“ setzt `buchungen.wiederkehrend_id` und rückt die
    Fälligkeit in **einer** Rust-Transaktion weiter (`wiederkehrend_zuordnen`, `liquiditaet::wk_zuordnen`, gleiche
    Idempotenz-Prüfung wie „Buchen“, Protokoll `anlass` „zugeordnet“ mit `buchung_id`). Die Buchung selbst bleibt, wie sie
    ist (nur die Verknüpfung, im Protokoll). Toast mit „Rückgängig“ (Verknüpfung lösen, Fälligkeit zurück).
  - Weitere Wege, eine schon erfasste Buchung zu verknüpfen bzw. zu lösen: „Wiederholen“ in der Erfassen-Schublade (§6.4)
    und das „⋯“-Menü der Zeile (s. u.). **Grenze Festschreibung:** Die Trigger aus Migration 0004 sperren jedes UPDATE
    einer Buchung im festgeschriebenen Zeitraum – deren Verknüpfung lässt sich weder setzen noch lösen (keine Migration,
    keine eigene Verknüpfungstabelle). Für sie gibt es nur „Als wiederkehrende Zahlung anlegen“ (neue Zahlung, vorbelegt,
    ohne Verknüpfung).
  - In der Liste trägt eine verknüpfte Buchung neben der Beschreibung ein kleines **Wiederholen-Symbol** (lucide `Repeat`,
    Tooltip „Wiederkehrende Zahlung „Handyvertrag““) – keine eigene Spalte.
- **Klebrige Filterleiste in einer Zeile:** Tabs Alle/Einnahmen/Ausgaben (mit Zählern, dieselben Wörter wie die Summenzeile) · Suche · „Filter“-Knopf (Popover:
  Kategorie, Zahlungsweg Bar/Überweisung/PayPal, nur ohne Beleg, **„Stornierte anzeigen“**). Aktive Filter als entfernbare Chips darunter. Hinweis-Link
  „3 ohne Beleg“ (filtert genau diese).
- **„Stornierte anzeigen“** (Entscheidung vom 12.12.2026): Schalter im Filter-Popover, **Standard aus**, je Gerät gemerkt
  (`localStorage` `kladdy.buchungen.stornierteAnzeigen`, '0'/'1'). Aus ⇒ stornierte Buchungen samt Storno-Gegenbuchung
  ausgeblendet (`istStornoPaar` in `lib/stornierte.ts`, auch bei der Suche); an ⇒ wie bisher durchgestrichen in der Liste
  und Chip „mit Stornierten“ bei den aktiven Filtern. Tab-Zähler, Anzahl, „N ohne Beleg“ und Summenzeile passen zur
  sichtbaren Liste (die Summen zählen stornierte Paare ohnehin nicht). Sind Einträge ausgeblendet, steht unter der Tabelle
  dezent „· 2 stornierte ausgeblendet“ als Link, der den Schalter einschaltet; stehen im Zeitraum nur Stornierte, sagt der
  leere Zustand „Nur stornierte Einträge in Oktober 2026 – Filter › Stornierte anzeigen“ (mit Knopf).
- **Filter-Knopf und Chips** sind eine gemeinsame Komponente (`components/ui/Filter.tsx`, Klassen `.flt-*`) für
  Ein- & Ausgänge, Belege (§6.6) und Kunden (§6.8); die Logik steht je Seite in `lib/`.
- **Tabelle** (`table-layout: fixed`, Zeilenhöhe ~46 px, neueste zuerst): Datum · **Beleg-Nr.** (mono; QU/RE als Link auf den
  Beleg, 📎 wenn Datei vorhanden – Klick öffnet die **Dokument-Vorschau** (§6.6), bei mehreren Dateien darin blättern
  mit ‹ › bzw. ←/→ und „1 von 3“, kein Menü (Entscheidung vom 12.12.2026) –, dezent „Papier“ bei „Papierbeleg abgeheftet“ (Entscheidung vom 11.12.2026, §5),
  „fehlt“-Badge; Belegnummer oder „Papier“ zählen nicht als „ohne Beleg“) · Beschreibung, darunter Kunde bzw. Geschäft (muted) · Kategorie ·
  Zahlungsweg (Icon + Name) · Betrag (Eingang `--pos` „+“, Ausgang „−“) · am Zeilenende **„⋯“**.
  Der Prototyp löscht beim Hover sofort (mit Rückgängig); in der App wird stattdessen **storniert** (Gegenbuchung, GoBD).
  Zahlungen zu einem ausgestellten Beleg zeigen neben dem Betrag ein kleines Schloss: nur per Storno des Belegs änderbar (GoBD).
- **Zeilenaktionen über „⋯“** (Entscheidung vom 13.12.2026, ersetzt die Symbolleiste beim Überfahren): Knopf „⋯“ (lucide
  `Ellipsis`) am Zeilenende neben dem Betrag, sichtbar beim Überfahren bzw. mit Fokus in der Zeile (ohne Hover-Gerät immer);
  sein Platz ist in der Betragsspalte reserviert, auch schmal schwebt nichts über andere Spalten. Klick öffnet ein Menü mit
  Text (gemeinsame Komponente `components/ui/MehrMenue.tsx`, dieselbe wie das „⋯“ auf Termine, §6.5). Tastatur:
  Enter/Leertaste öffnet, ↑/↓ (Pos1/Ende) wandern, Esc schließt und gibt den Fokus an den Knopf zurück. Einträge
  (`lib/buchung-menue.ts` → `buchungMenue`, mit Vitest), je unter denselben Bedingungen wie bisher:
  **Bearbeiten** (gesperrt: **Ansehen**) · **Beleg anhängen …** (nicht an Gegenbuchungen) · **Beleg erstellen** (nur
  `belegNachholbar`) · **Als wiederkehrend anlegen …** (frei; änderbar ⇒ Schublade direkt bei „Wiederholen“, gesperrt ⇒
  Formular in den Einstellungen vorbelegt) bzw. **Verknüpfung lösen** (verknüpft, nicht festgeschrieben) · Trenner ·
  **Stornieren …** (rot, `kannStornieren`) · **Löschen …** (rot, nur `vielleichtLoeschbar`; Bestätigungsdialog, Regeln wie
  §2.5/§6.4) · bei gesperrten Einträgen eine nicht wählbare Infozeile mit dem Grund (`SPERR_TEXT` bzw. „Gehört zu RE-…“).
  Stornierte Zeilen: nur „Löschen …“ (Buchung + Storno gemeinsam), sonst kein „⋯“. Klick auf die Zeile öffnet weiter die
  Schublade.
- **Aufgeteilte Buchungen** (Entscheidung vom 11.12.2026, §5 `buchungspositionen`): Die Zeile zeigt den Gesamtbetrag; neben
  der Beschreibung ein dezenter Umschalter mit Pfeil „3 Positionen“ (Knopf, `aria-expanded`, per Tastatur bedienbar).
  Aufgeklappt stehen darunter eingerückte Unterzeilen mit Text und Betrag (gleiche Vorzeichen-Anzeige wie die Zeile, echtes
  Minus „−“, gedämpft, ohne Aktionen beim Überfahren). Geladen werden die Positionen aller sichtbaren Buchungen mit **einer**
  Abfrage (`ladeBuchungen`), nicht je Zeile; die Suche findet auch Positionstexte. Nicht bei Zahlungen mit eigenem Beleg
  (deren Positionen stehen auf dem Beleg).
- Unter der Tabelle nur die Anzahl („142 Einträge“, ggf. „· 2 stornierte ausgeblendet“) und die schlanke Summenzeile. Diagramme stehen in der Auswertung.
- Leerer Zustand: „Noch nichts im Zeitraum – oben rechts **+ Erfassen** oder ein Beleg-PDF aufs Fenster ziehen.“

### 6.4 Erfassen-Schublade (von rechts, 520 px)
Öffnet sich über „+ Erfassen“, ⌘N, Datei-Drop, Befehlspalette oder vorbelegt aus anderen Seiten
(`erfassen({ typ, beleg, kunde, betrag, text, datum, entwurf, termin, kategorie, wiederkehrend })`; mit `entwurf` wird ein
vorbereiteter Beleg ohne Nummer ausgestellt statt ein neuer angelegt – im Prototyp heißt der Kunden-Parameter noch `kontakt`).
**Aus einer wiederkehrenden Zahlung** (Ein- & Ausgänge › Fällig › „Buchen“, §6.3, Entscheidung vom 13.12.2026): vorbelegt aus
der Vorlage, oben der Hinweis „Wiederkehrende Zahlung „Handyvertrag“ · fällig am 20.11.2026“; Einnahmen gehen dabei
„Ohne eigenen Beleg“ (eine Quittung lässt sich danach an der Zeile mit „Beleg erstellen“ ausstellen). Speichern bucht und
rückt die Fälligkeit in einer Transaktion weiter; „Rückgängig“ im Toast storniert die Buchung und setzt die Fälligkeit
zurück (nur wenn sie seitdem unverändert ist).
**„Wiederholen“** (Entscheidung vom 13.12.2026, Abschnitt in der rechten Spalte unter „Bezahlt per“,
`components/erfassen/WiederholenBereich.tsx`): vorhandene Buchungen zu wiederkehrenden Zahlungen machen und zurück.
- **Frei** (neue Buchung bzw. Bearbeiten einer nicht festgeschriebenen, nicht stornierten Zahlung ohne Verknüpfung; nicht
  beim eigenen Beleg zur Einnahme und nicht über „Buchen“): Auswahl **nie · monatlich · vierteljährlich · halbjährlich ·
  jährlich**, darunter die Gruppe **„Zu vorhandener zuordnen“** (aktive Zahlungen derselben Art: „Handyvertrag ·
  monatlich · nächste 20.12.2026“). Ein Hinweis sagt, was Speichern tut.
  - Rhythmus gewählt: Speichern legt aus der Buchung eine wiederkehrende Zahlung an – Art, Beschreibung (≤ 80 Zeichen),
    Betrag, Kategorie, Geschäft (Ausgaben) bzw. Kunde per ID (Einnahmen), Zahlungsweg; Tag = Tag des Zahlungsdatums,
    **nächste Fälligkeit = Zahlungsdatum + ein Schritt** (Monatsende gekappt: 31.1. ⇒ 28.2.; halbjährlich 31.8. ⇒ 28.2.).
    Liegt die Buchung lange zurück, ist die neue Zahlung gleich fällig (Ein- & Ausgänge › „Fällig“ mit „+N weitere“).
  - Zugeordnet: die Buchung gehört dann zu der Zahlung. Liegt ihr Zahlungsdatum **im Fenster** um die nächste Fälligkeit –
    **höchstens ein halber Schritt** davor oder danach (monatlich 15, vierteljährlich 45, halbjährlich 91, jährlich 182
    Tage; `im_fenster` in Rust, `imFenster` in `lib/wiederkehrend.ts`) –, gilt diese als gebucht und rückt einen Schritt
    weiter; sonst wird nur verknüpft (z. B. eine ältere Zahlung nachträglich), die Fälligkeit bleibt.
  - Rust erledigt beides **in derselben Transaktion** wie das Speichern (`buchung_anlegen`/`buchung_aendern` mit
    `wiederholen: { art: 'neu', rhythmus } | { art: 'zuordnen', id }`, `liquiditaet::wiederholen_in`), alles im Protokoll
    (Zahlung neu, Buchung `wiederkehrend_id` alt/neu, Fälligkeit mit `anlass` „zugeordnet“). Toast „… · „Handy“ als
    wiederkehrende Zahlung angelegt, nächste Fälligkeit 28.02.2027“; „Rückgängig“ (nur beim Anlegen) löst zuerst die
    Verknüpfung (neu angelegte Zahlung wird wieder gelöscht, eine zugeordnete rückt zurück) und storniert dann.
  - Solange eine Buchung verknüpft ist, lässt sich ihre Art (Einnahme/Ausgabe) nicht ändern.
- **Verknüpft:** „Gehört zu: **Handyvertrag** (monatlich) · nächste Fälligkeit 01.01.2027“ mit Link in die Einstellungen
  und **„Verknüpfung lösen“** (sofort, eigener Command `buchung_wiederkehrend_loesen`, Protokoll): die Buchung gehört zu
  keiner Zahlung mehr, **die Zahlung und ihre Fälligkeit bleiben** (kein Zurückrücken). Nicht bei festgeschriebenen und
  stornierten Buchungen und nicht bei Gegenbuchungen (die Verknüpfung bleibt dort, wie sie ist).
- **Festgeschrieben bzw. sonst gesperrt und frei:** keine Änderung der Verknüpfung (Trigger der Festschreibung, §5).
  Stattdessen **„Als wiederkehrende Zahlung anlegen“**: öffnet Einstellungen › Ein- & Ausgänge mit dem Formular,
  vorbelegt aus der Buchung (nächste Fälligkeit = Buchungsdatum + ein Schritt, wandert beim Wechsel des Rhythmus mit,
  solange man sie nicht von Hand ändert) – der Nutzer prüft die Fälligkeit. Die Buchung bleibt ohne Verknüpfung.
1. Typ-Umschalter **Ausgabe | Einnahme**
2. **Betrag groß zuerst** (1.6rem, Cent-genau, akzeptiert „12,5“ und „12.50“)
3. **Kategorie als Icon-Kacheln** (3 Kosten-Kategorien bzw. Dienstleistung; beim Tippen über die Stichworte vorgeschlagen, z. B. „Tanken“ ⇒ Sprit)
4. Zahlungsdatum (Standard heute), Beleg-Nr., Beschreibung, **Wer**: bei Einnahmen **Kunde** (Vorschläge „Name · K-0012“, bei gleichem
   Namen Nachfrage, §6.8; ein neuer Name legt einen Kunden an), bei Ausgaben **Geschäft** (Freitext mit Vorschlägen aus bisherigen Ausgaben, z. B. „Aral Tankstelle“).
   „Mehr Optionen“: Privatanteil in %.
   **Beschreibung mit Vorschlägen** (Entscheidung vom 11.12.2026, Vorschlagsfeld wie die Liste der Suche, ↑/↓, ↩, Esc schließt
   nur die Liste): zuerst die passenden **Posten** der Art (in der Oberfläche „häufige Einträge“, §5, §6.10; markiert mit
   Lesezeichen und Marke „Häufig“, mit Kategorie, Geschäft, Betrag), danach frühere
   Beschreibungen derselben Art (ohne Dopplungen, häufigste und jüngste zuerst, begrenzt); leeres Feld zeigt beim Fokus alle
   Posten in ihrer Reihenfolge. Ein **Posten** setzt die Beschreibung genau auf seinen Text und füllt – nur wenn er sie hat –
   Kategorie (solange nicht selbst gewählt, beim Bearbeiten nie), Geschäft (leeres Feld oder das eines vorher gewählten
   Postens) und Betrag (nur ein leeres Feld, ein eingetragener Betrag wird nie überschrieben). Eine frühere Beschreibung
   übernimmt nur den Text (wie Tippen: Stichworte schlagen ggf. die Kategorie vor). Am Ende „„…“ als häufigen Eintrag merken“, solange
   es den Text noch nicht als Posten gibt: legt ihn mit der aktuellen Kategorie und (bei Ausgaben) dem Geschäft ohne Betrag
   an (Toast, im Protokoll). Bei „Beleg erstellen“ schlagen die **Positionstexte** die Einnahme-Posten vor (danach die
   bisherigen Positionstexte); ein Posten setzt den Text und, wenn er einen Betrag hat und der Einzelpreis leer ist, den
   Einzelpreis – ebenso in der Beleg-Maske (Rechnung, Angebot, Quittung mit Positionen). Logik in `lib/posten.ts` (Vitest).
5. **Bezahlt per:** drei Kacheln **Bar · Überweisung (auch Karte) · PayPal**.
6. **Beleg** – abhängig vom Typ:
   - **Ausgabe:** Dropzone mit Erkennung (s. u.) oder „Kein Beleg? ⇒ Eigenbeleg erstellen“. Darunter das Häkchen
     **„Papierbeleg abgeheftet“** (Entscheidung vom 11.12.2026, §5 Regeln) mit dem dezenten Hinweis, dass digital
     erhaltene Rechnungen (PDF per E-Mail, E-Rechnung) als Datei anzuhängen sind – ein Ausdruck reicht nicht (GoBD).
     Gesetzt oder mit eingetragener Beleg-Nr. entfällt die Warnung „Ohne Beleg fehlt der Nachweis …“ (dieselbe Regel
     `fehltBeleg` wie die Liste). Bei festgeschriebenen Ausgaben bleibt das Häkchen bedienbar und speichert sofort
     (`papierbeleg_setzen`, Toast „Papierbeleg vermerkt (im Protokoll)“); bei stornierten Einträgen fehlt es.
   - **Einnahme:** Abschnitt „Beleg zum Ertrag“ (Beschriftung wie im Prototyp) mit drei Wegen: **Beleg erstellen** (Standard) ·
     **Offene Rechnung zuordnen** · **Ohne eigenen Beleg**. Bei „Beleg erstellen“ wählt man nur die **Art: Quittung | Rechnung**
     (Vorauswahl aus Einstellungen → Belege, Standard Quittung; bei Rechnung zusätzlich „bereits bezahlt | noch offen“),
     dazu eine **Vorlage** (Standard oder eigene aus dem Baukasten §7) und das Feld **„Belegnummer“** wie in der Maske
     (§6.6): standardmäßig selbst eintragen, daneben „Vorschlag: QU-2026-105 übernehmen“; leer sperrt nicht, Hinweis (warn)
     „Ohne Belegnummer – der Beleg wird ohne Nummer ausgestellt.“ (§5 Regeln). Mit eingeschalteter Automatik „Automatisch · …“ oder „Eigene Nummer“ und „erhält Nr.
     QU-2026-105“ (schon vergebene Nummern übersprungen); ohne Automatik verspricht keine Anzeige eine Nummer. Ein dezenter Hinweis bei Quittung + Bar: „Will der Kunde die Arbeitskosten absetzen
     (§ 35a)? Dann Rechnung – absetzbar nur bei Überweisung.“
     **Positionen statt Betrag und Beschreibung** (Entscheidung vom 01.12.2026, vorher standen Betrag und Positionen doppelt
     da): Bei „Beleg erstellen“ steht oben links **an Stelle des Betragsfelds** eine Positionen-Liste wie in der Maske
     (Beschreibung, Menge, Einheit, Einzelpreis, Zeilenbetrag; Zeilen hinzufügen/entfernen/umsortieren, z. B. jedes Kfz einer
     Autoreinigung einzeln), darunter groß der **Gesamtbetrag** (nur Anzeige, mit „umsatzsteuerfrei nach § 19 UStG“ bzw. den
     Steuerzeilen). Gebucht wird der Gesamtbetrag (Summe in ganzen Cent); ein zweites Betragsfeld gibt es nicht, das Feld
     „Beschreibung“ entfällt. Bei „Offene Rechnung zuordnen“, „Nur buchen“ und Ausgaben bleiben Betragsfeld und Beschreibung.
     Bei „Nur buchen“ bzw. „Ohne eigenen Beleg“ und bei Ausgaben lässt sich der Betrag optional **aufteilen** (Entscheidung
     vom 11.12.2026, §5 `buchungspositionen`): unter dem Betrag der dezente Link „In Positionen aufteilen“ ⇒ an Stelle des
     Betragsfelds eine Positionen-Liste nur mit **Text und Betrag** je Zeile (hinzufügen/entfernen/umsortieren,
     `PositionenEditor` mit `ohneMenge`), darunter groß der Gesamtbetrag (nur Anzeige; gebucht wird er). Wechsel ohne
     Verlust (`lib/buchungspositionen.ts`): der Betrag wird die erste Position (Text = Beschreibung, solange eine dasteht),
     dazu eine leere zweite Zeile; „Zu einem Betrag zusammenfassen“ schreibt die Summe zurück ins Betragsfeld. Die
     **Beschreibung bleibt**; ist sie leer, entsteht sie beim Speichern aus den Positionen („Schrauben und 2 weitere“, wie
     der Buchungstext eines Belegs). Positionstexte schlagen die Posten der passenden Art vor (ein Posten mit Betrag füllt
     einen leeren Zeilenbetrag). Fehler stehen am Betrag, der Fokus springt in die erste leere Zeile. Beim Bearbeiten
     erscheinen gespeicherte Positionen wieder, bei gesperrten Buchungen nur lesend. Wechsel zu „Beleg erstellen“ übernimmt
     sie als Belegpositionen (Menge 1); die Belegerkennung liefert keine Positionen.
     **Wechsel ohne Verlust** (`lib/ertrag.ts` `zuPositionen`/`betragAusPositionen`): Betrag ⇒ Positionen: der Betrag wird
     Preis der einzigen Position (Menge 1; die Beschreibung ihr Text, solange sie keinen hat), mehrere Positionen kommen
     unverändert zurück; Positionen ⇒ Betragsfeld: dort steht ihre Summe, die Positionen bleiben im Zustand und sind beim
     Zurückwechseln wieder da. Die Einnahme heißt wie die Positionen („Autoreinigung VW Golf und 2 weitere“, wie Rust
     `buchungstext`).
     **Aufteilung der Spalten** (Entscheidung vom 01.12.2026): **links alles, was man einträgt** – Typ, Betrag bzw.
     Positionen mit Gesamtbetrag, Kategorie, Angaben (Datum, Leistungsdatum, Zahlungsziel, Kunde und direkt darunter die
     **Anschrift des Kunden** bzw. „Anschrift aus der Kundenkartei“); **rechts nur Wahl und Einstellungen** – Bezahlt per,
     „Beleg zur Einnahme“, Quittung | Rechnung, Vorlage, Status, Belegnummer mit Vorschlag und Hinweisen, Bank-Hinweise,
     „Die Einnahme heißt …“, „Wird beim Speichern … ausgestellt“, „Unterschriebenes Exemplar anhängen“, Vorschau-Schalter.
     Unter 1000 px stehen die Spalten untereinander, links zuerst. Fokus beim Öffnen bzw. bei einem Fehler zum Betrag: bei
     Positionen die erste leere Beschreibung bzw. der erste leere Preis.
     **Daten:** Bei Rechnung heißt das Datum „Rechnungsdatum“, darunter **Leistungsdatum** (Standard = Rechnungsdatum,
     umschaltbar auf einen Zeitraum „von – bis“) und **Zahlungsziel** in Tagen (Standard aus Einstellungen → Belege) mit
     „fällig am …“; bei „bereits bezahlt“ der Hinweis Zahlungsdatum = Rechnungsdatum. Bei Quittung bleibt „Zahlungsdatum“
     mit dem dezenten Schalter „Leistung an einem anderen Tag?“. Zu einem Termin ist dessen Tag das Leistungsdatum.
     **Bankverbindung:** Bei „Rechnung · noch offen“ Warnung, wenn in den Firmendaten die IBAN fehlt oder die Vorlage keinen
     aktiven Baustein „Zahlung & GiroCode“ hat bzw. dort die Bankverbindung aus ist; bei „bereits bezahlt“ der Hinweis, dass
     statt der Bankverbindung „Betrag … dankend erhalten“ gedruckt wird (der BIC ist freiwillig, die IBAN genügt).
     **Live-Vorschau:** Umschalter (Auge) im Kasten zeigt den Beleg skaliert als dritte Spalte (schmaler Bildschirm: darunter),
     samt „Für den Beleg fehlt noch: …“; der Zustand wird je Mac gemerkt. Speichern legt Beleg **und** Einnahme in einer Transaktion an
     und verknüpft beide (Toast „Einnahme gespeichert · QU-2026-105 erstellt“ mit „Beleg öffnen“). Eine „noch offene“
     Rechnung erscheint unter Belege → Offen; die Einnahme entsteht erst beim Zahlungseingang.
     **Pflichtangaben fehlen:** Toast „Für die Quittung fehlt noch: …“ mit „In der Maske ergänzen“ – die Maske übernimmt das
     ganze Formular der Schublade (Positionen, Leistungsdatum/-zeitraum, Zahlungsziel, Vorlage, Anschrift; als
     Navigations-Zustand, nicht in der Adresse) und gilt dort als ungespeichert.
   - **Beleg nachträglich („Buchung bearbeiten“):** Bei einer Einnahme ohne eigenen Beleg (nicht storniert, nicht
     festgeschrieben, keine Pauschale/AfA) zeigt „Beleg zur Einnahme“ zwei Wege: **Beleg erstellen** · **Ohne eigenen Beleg**
     (Start, so wie gebucht). Dasselbe öffnet das Beleg-Symbol an der Zeile in Ein- & Ausgänge (gleich mit „Beleg erstellen“).
     Erlaubt sind **Quittung** oder **Rechnung „bereits bezahlt“** (keine offene Rechnung, kein Zuordnen – das Geld ist schon
     gebucht). Gleiche Bedienung wie beim Erfassen (Positionen, Vorlage, Anschrift, Leistungsdatum, Vorschau), vorbelegt mit
     einer Position aus Betrag und Text der Buchung; Kunde, Zahlungstag und Zahlungsweg kommen aus der Buchung. Der Betrag
     oben bleibt der Betrag der Einnahme (hier bleibt das Betragsfeld stehen, die Positionen stehen direkt darunter): Ergeben die Positionen eine andere Summe, steht die Meldung „Die Positionen ergeben …,
     die Einnahme beträgt … – bitte die Positionen anpassen oder den Betrag oben ändern.“ – nie eine stille Anpassung. Wer
     oben etwas ändert (Betrag, Kunde, Datum …), ändert die Buchung über den normalen Änderungsweg mit Protokoll.
     Speichern = **ein** Rust-Command `beleg_zu_buchung` in **einer** Transaktion: ggf. die Änderung der Buchung, dann
     Ausstellen wie üblich (Nummer atomar, Kunden-Schnappschuss, `snapshot_json`, PDF) und Verknüpfen mit **dieser** Einnahme
     (`rechnung_id`, Beleg-Nr.) – es entsteht **keine zweite Einnahme**; ein Termin der Buchung wird „mit Beleg“ erledigt.
     Protokoll: Beleg neu · Buchung geändert · Beleg geändert. Rust lehnt ab: Ausgabe, schon mit Beleg, storniert,
     festgeschrieben, anderer Tag als der Zahlungstag, Summe ≠ Betrag. Toast „Quittung QU-… erstellt · mit Einnahme …
     verknüpft“ mit „Beleg öffnen“ (kein „Rückgängig“: ein Storno nähme die Einnahme mit). Fehlen Pflichtangaben, geht es
     über „In der Maske ergänzen“ weiter (Maske mit `buchung=…`, „Ausstellen & verknüpfen“).
   - **Schritt 2 (optional):** „Unterschriebenes Exemplar anhängen“ – Scan/Foto ergänzt den Beleg (`scan_beleg_id`), ersetzt ihn nicht.
7. Speichern (⌘↩), „Speichern & neu“ (⇧⌘↩). Toast mit Rückgängig.
8. **Löschen („Buchung bearbeiten“):** Im Fuß neben „Stornieren“ der Knopf **„Löschen“** (Gefahr-Stil). Rust
   (`buchung_loeschbar`) sagt vorab, ob es geht; sonst ist der Knopf gesperrt und der Tooltip nennt den Grund
   (festgeschrieben, ausgestellter Beleg, Anlagegut, AfA/Pauschale). Klick ⇒ eigener modaler Dialog **„Eintrag löschen?“**
   (kein Toast): Nr., Datum, Betrag (Ausgabe mit −), Beschreibung; Hinweise: angehängte Dateien bleiben in der Belegablage,
   die Nummer wird nicht neu vergeben, ggf. „Die Buchung und ihre Storno-Buchung werden gelöscht“, ungespeicherte
   Änderungen gehen verloren. „Abbrechen“ hat den Fokus (Esc), „Endgültig löschen“ ruft **einen** Rust-Command
   `buchung_loeschen` in **einer** Transaktion (BEGIN IMMEDIATE): erneut prüfen, `belege.buchung_id` ⇒ NULL (Migration
   0012 erlaubt genau das, nicht bei festgeschriebener Buchung), `entwurf_json.buchung_id` von Entwürfen entfernen, Storno
   vor Original löschen; Protokoll `geaendert` je gelöstem Verweis und `geloescht` mit der ganzen Zeile. Danach Schublade
   zu, Liste neu, Toast „Buchung 2026-0007 gelöscht“ (ohne Rückgängig).

**Drag & Drop auf das Fenster (auf jeder Seite):** Overlay „Beleg hier ablegen“ ⇒ die Erfassen-Schublade öffnet sich mit dem
Beleg und **vorausgefüllten Feldern**; jedes erkannte Feld ist als Vorschlag markiert („aus PDF“ / „aus Dateiname“), oben eine
Zusammenfassung („Erkannt: 47,83 € · 12.09.2026 · Bauhaus · Material“).
- **Erkennung in der Mac-App:** Text aus PDFs mit pdf.js (`getTextContent`), bei Scans und Fotos Texterkennung mit dem
  **macOS-Vision-Framework** (kleines Swift-Hilfsprogramm als Sidecar, Phase 7). Danach dieselben Regeln wie im Prototyp
  (`prototyp/js/beleg.js`): Betrag neben „Gesamt/Summe/zu zahlen“, Datum neben „Rechnungsdatum“ – bei **Lastschrift** zählt das
  Abbuchungsdatum („wird am … abgebucht“) als Zahlungsdatum (§ 11 EStG, Hinweis „Rechnungsdatum … · abgebucht am …“), Rechnungsnummer, Geschäft
  (Kopfzeilen des Belegs, Abgleich mit bisherigen Geschäften), Kategorie (Historie des Geschäfts, sonst Stichwortliste). Eigene
  Rechnungen (mit eigener Steuernummer) werden als Einnahme erkannt.
- Original-Datei immer unverändert ablegen (Hash), Erkennung nur als Vorschlag.
- **Abgelegte Dateien** (Entscheidung vom 12.12.2026): Klick auf die Dateikarte öffnet die Dokument-Vorschau (§6.6), mit
  mehreren Dateien zum Blättern, ohne „Zur Buchung“ (man ist schon dort). Die kleinen Knöpfe „In Vorschau öffnen“
  (Standardprogramm) und „Im Finder zeigen“ bleiben an der Karte.

### 6.5 Termine
Kundentermine planen und dazu auf Wunsch schon die **Quittung (oder Rechnung) vorbereiten**.
- **Kopf:** Titel, rechts der Primärknopf **„+ Termin eintragen“** (wie „+ Erfassen“ eingefärbt; öffnet die eine Termin-Schublade; dieselbe öffnen auch Kundenseite und
  Befehlspalette, ggf. vorbelegt). Filter **Heute & kommend ·
  Erledigt · Alle**; optional ein schmaler Wochenstreifen (diese/nächste Woche, Punkte je Termin).
- **Ansicht Liste | Kalender** (Entscheidung vom 13.12.2026): Segment-Umschalter (`Seg`, Icons `List`/`CalendarDays`, so
  hoch wie der Knopf) im Kopf **direkt links neben „+ Termin eintragen“**. Die zuletzt gewählte Ansicht kommt beim
  nächsten Öffnen zuerst, je Gerät gemerkt (`localStorage` `kladdy.termine.ansicht`, 'liste'/'kalender'; fehlt, ungültig
  oder Speicher gesperrt ⇒ Liste); jeder Wechsel wird gespeichert. Logik `lib/termine-kalender.ts`, Ansicht
  `components/termine/TermineKalender.tsx`.
  - **Kalender = Monat** in derselben Karte; statt der Reiter (ein Listen-Begriff) steht oben **‹ Dezember 2026 ›** und
    **„Heute“** (aktueller Monat). Raster ab Montag (Mo … So) mit ISO-KW je Zeile, volle Wochen (4–6); Tage des Nachbarmonats
    gedimmt, heute als gefüllter Kreis um die Zahl (`aria-current="date"`). Gezeigt werden **alle** Termine der sichtbaren
    Wochen, unabhängig von den Reitern der Liste.
  - Je Tag die Termine nach Uhrzeit als kompakte Einträge: von-Zeit + Kunde (sonst Leistung). Zustand wie in der Liste
    (`zeilenStatus`), nie nur über Farbe: erledigt ✓, nachtragen bzw. „Beleg fehlt“ ⚠, abgesagt durchgestrichen und
    gedimmt; farbige Kante wie die Zeitkante der Liste. Mehr als drei ⇒ zwei Einträge und **„+N weitere“**, das den Tag
    aufklappt („weniger“ klappt zu).
  - Klick auf einen Eintrag öffnet die Termin-Schublade (wie die Zeile der Liste); Klick auf freie Fläche des Tages bzw.
    das „+“ (bei Hover/Fokus) öffnet **dieselbe** Termin-Schublade mit dem Datum vorbelegt. Leerer Monat: Raster bleibt,
    darunter „Keine Termine im Dezember“.
  - Der Monat überlebt den Seitenwechsel (wie der Filter), nicht den Neustart (dann der aktuelle Monat). ?t=<id> öffnet
    auch im Kalender die Schublade und blättert zum Monat des Termins; ein gespeicherter Termin außerhalb der sichtbaren
    Wochen blättert ebenfalls dorthin. Schmal (Karte ≤ 640 px) werden die Einträge zu Punkten wie im Wochenstreifen
    (mit Legende), kein waagerechtes Scrollen.
- **Agenda nach Tagen** (Heute, Morgen, …). Oben, falls vorhanden, **„Nachtragen“**: geplante Termine in der Vergangenheit
  („War der Termin?“). Je Termin: Uhrzeit, Kunde (Link), Leistung, Adresse (Karten-Link), geschätzter Betrag, Notiz, Beleg-Chip
  („Quittung vorbereitet“ bzw. nach dem Termin „QU-2026-096 ✓“).
- **Termin-Schublade:** Kunde (Vorschläge; neuer Name legt einen Kunden an), Datum, von–bis, Adresse, Leistung, geschätzter
  Betrag, Notiz, **„Beleg vorbereiten: Quittung | Rechnung | Keinen“** (Vorauswahl: Einstellung „Beleg bei Einnahmen“).
- **Vorbereiteter Beleg = Entwurf ohne Nummer** (`rechnungen.termin_id`). Er steht unter Belege → **Offen**
  als „Vorbereitet · Termin 14.10.“ Die **Nummer wird erst beim Ausstellen** vergeben (GoBD: keine Lücken).
- **Abhaken und Beleg sind zwei Schritte** (erledigt ≠ bezahlt; abends mehrere Termine schnell abhaken):
  1. **„✓ Erledigt“** (nur für heute und Vergangenes) markiert nur den Termin – keine Navigation, Toast mit „Quittung
     ausstellen“ und Rückgängig.
  2. **„Quittung ausstellen“** (bzw. „Rechnung schreiben“) öffnet die **eine Erfassen-Schublade**, vorbefüllt aus dem
     vorbereiteten Beleg (Kunde, Betrag, Leistung, Vorlage). Speichern stellt **diesen Entwurf** mit Nummer aus; bei einer
     Quittung wird zugleich die Einnahme gebucht, eine Rechnung ist standardmäßig „noch offen“ (Einnahme erst bei Zahlung).
     Derselbe Knopf steht in der Maske eines vorbereiteten Belegs – es gibt keinen zweiten Ausstell-Weg.
  - Erledigte Termine **ohne Beleg** stehen unter „Nachtragen“ mit Chip „Beleg fehlt“ und zählen im Menü-Zähler, bis ein
    Beleg ausgestellt oder „Ohne Beleg abschließen“ gewählt ist (z. B. Nachbesserung). „Doch nicht erledigt“ setzt zurück.
  - Andere Wege in der Erfassen-Schublade bleiben konsistent: **„Offene Rechnung zuordnen“** macht die bezahlte Rechnung zum
    Beleg des Termins; **„Ohne eigenen Beleg“** schließt den Termin „ohne Beleg“ ab und verknüpft die Einnahme
    (`buchungen.termin_id`). In beiden Fällen wird eine unnummerierte Vorbereitung verworfen; ein Besuch zählt beim Kunden
    immer nur einmal.
- **„Absagen“:** Termin „abgesagt“ (Grund optional, wird an die Notiz angehängt); der vorbereitete Entwurf wird verworfen –
  **kein Storno nötig**, weil er noch keine Nummer hatte. Rückgängig per Toast; „Wieder einplanen“ bei abgesagten Terminen.
- Seitenleisten-Zähler: Termine heute bzw. rot die nachzutragenden und erledigten ohne Beleg. Kundenseite zeigt den nächsten Termin.
- **In der Mac-App zusätzlich:** Termin in den **Apple Kalender** übernehmen (EventKit; im Prototyp als `.ics`-Download) und
  eine Mitteilung am Morgen des Termins (Phase 7).

### 6.6 Belege
- **Kopf:** Titel, rechts der Zeitraum, **„Vorlagen“** (⇒ Baukasten §7) und ein kleines **„Neu“-Menü**, das die nächsten Nummern zeigt:
  Quittung · QU-2026-105 und Rechnung · RE-2026-015 (beide öffnen die **Erfassen-Schublade** mit vorgewähltem Beleg – es gibt
  keinen zweiten Weg), Angebot · AN-… und Eigenbeleg · EB-… (öffnen direkt die Maske). Keine KPI-Kacheln.
- **Liste nach Nummern**, nicht nach Kunden, mit **nur drei Filtern: Alle · Offen · Bezahlt** (mit Anzahl) und der Suche in
  einer ruhigen Zeile. Die Belegart (Quittung, Rechnung, Angebot, Eigenbeleg) steht in der Spalte „Art“ – keine eigenen Reiter
  dafür. „Offen“ = offene Rechnungen plus für geplante Termine vorbereitete Belege; „Bezahlt“ = bezahlte Rechnungen,
  Quittungen und gebuchte Eigenbelege; Entwürfe, Angebote und Stornos nur unter „Alle“. Spalten: Nr. · Art · Kunde · Betreff ·
  Datum · Fällig/Zahlung · Betrag · Status; Kunde als Text; unten nur die Anzahl.
- **Filter** (Entscheidung vom 12.12.2026, ersetzt den freistehenden Schalter „Stornierte ausblenden“): derselbe
  „Filter“-Knopf mit Popover und entfernbaren Chips wie in Ein- & Ausgänge (§6.3), rechts in der Reiterleiste. Inhalt:
  **Art** (Rechnung, Quittung, Angebot, Eigenbeleg, Belegdatei (Scan); Stornobeleg nur bei „Stornierte anzeigen“, je mit
  Zähler) · **Zahlungsweg** Bar/Überweisung/PayPal (bezahlte Rechnungen, Quittungen, Eigenbelege und Scans über ihre
  Buchung) · **„Nur überfällige Rechnungen“** · **„Stornierte anzeigen“**. Logik `filtere`/`passtBelegFilter` in
  `lib/rechnungen.ts`; die Reiter-Zähler und der Hinweis „Außerdem offen aus früheren Zeiträumen“ zählen mit den Filtern
  (wie die Liste). Reiter, Zeitraum und Filter überleben den Seitenwechsel. Einen Kunde-Filter gibt es nicht (die Suche
  findet Kunden).
- **„Stornierte anzeigen“:** Schalter im Filter, **Standard aus**, je Gerät gemerkt (`localStorage`
  `kladdy.belege.stornierteAnzeigen`, '0'/'1'; ohne neuen Wert gilt der alte Schalter `kladdy.belege.stornierteAus`:
  nur wer dort bewusst ausgeschaltet hatte ('0'), sieht die Stornierten weiter). Aus ⇒ stornierte Belege, Stornobelege
  und Scans mit stornierter Buchung ausgeblendet (Status 'storniert' bzw. Art `storno`, `istStorniertZeile` in
  `lib/rechnungen.ts`); die Zähler an den Reitern zählen sie dann nicht mit. Im Fuß steht dezent „· 2 stornierte
  ausgeblendet“ als Link, der den Schalter einschaltet; stehen im Zeitraum nur Stornierte, sagt das der leere Zustand
  (mit Knopf „Stornierte anzeigen“). Die Suche ignoriert den Schalter und findet auch Stornierte (wie Reiter und Zeitraum).
- **Belegdateien in der Liste (Art „Scan“):** Belege ist der Ort zum Erstellen **und** zum Wiederfinden der abgelegten
  Dateien. Jede Zeile aus `belege`, die **nicht** zu einem Kladdy-Beleg gehört, erscheint als eigene Zeile: ausgeschlossen
  sind Dateien mit `rechnung_id` (das abgelegte PDF eines ausgestellten Belegs – Art `rechnung_pdf`, hängt zusätzlich an
  dessen Zahlung – und das unterschriebene Exemplar), jede Zeile der Art `rechnung_pdf` und jede, auf die ein Beleg als
  `pdf_beleg_id`/`scan_beleg_id` zeigt. Übrig bleiben die an Buchungen angehängten Fremdbelege (PDF, Foto, E-Rechnung),
  auch nach dem Löschen der Buchung (`buchung_id` NULL, §6.4 Schritt 8). Spalten: **Nr.** = Belegnummer der Buchung,
  sonst ihre Buchungsnummer, sonst „—“ · **Art** „Scan“ mit Dateisymbol (Tooltip: Originalname und Dateityp) · **Kunde**
  (per ID) bzw. Geschäft als Text · **Betreff** = Beschreibung der Buchung, sonst der Dateiname (beides vorhanden ⇒
  Dateiname klein darunter) · **Datum** = Belegdatum der Buchung, sonst Zahlungsdatum, sonst Tag der Ablage (danach
  filtert der Zeitraum) · **Fällig/Zahlung** = Zahlungsdatum · **Betrag** der Buchung (Ausgabe mit „−“ als Text, Einnahme
  ohne Vorzeichen, storniert durchgestrichen; ohne Buchung „—“) · **Status** ohne Menü: „Gebucht“ (`--pos`), „Storniert“
  (durchgestrichen) bzw. „Ohne Buchung“ (neutral). Reiter: immer unter **„Alle“**, mit gebuchter (nicht stornierter)
  Buchung auch unter **„Bezahlt“**, **nie** unter „Offen“; die Zähler zählen sie mit, Suche (Nummer, Buchungsnummer,
  Kunde/Geschäft, Beschreibung, Dateiname, Betrag) und Sortierung gehen über alle Zeilen. Klick bzw. ↩ auf die Zeile öffnet die
  **Dokument-Vorschau** (Entscheidung vom 12.12.2026; vorher die Buchung), die Buchung erreicht man dort über „Zur Buchung“;
  das Symbol ↗ rechts öffnet immer die Datei im Standardprogramm. Kladdys eigene Belege öffnen weiter die Maske. Dateien
  ändern sich nie (GoBD): kein Status-Menü, kein erneutes Verknüpfen
  (der Trigger aus 0012 verbietet NULL ⇒ Wert). Logik `src/lib/scans.ts`, Lesen `ladeScans` in `lib/queries/belege.ts`.
- **Dokument-Vorschau** (Entscheidung vom 12.12.2026, `components/belege/DokumentVorschau.tsx`, Logik
  `lib/dokumentvorschau.ts` und `lib/erechnung.ts`): **eine** Komponente, global über einen Store geöffnet (Scan-Zeile hier,
  📎 in Ein- & Ausgänge §6.3, Dateikarte in der Erfassen-Schublade §6.4). Großes Fenster über fast die ganze App, Abdunklung
  wie andere Dialoge, Esc schließt, Fokus bleibt im Dialog und geht danach zurück zum Auslöser. Kopf: Dateiname, Größe,
  Typ, „abgelegt am …“, dazu die verknüpfte Buchung (Nr., Datum, Betrag mit „−“ bei Ausgaben, Beschreibung) oder „ohne
  Buchung“/„storniert“. Knöpfe: **„Zur Buchung 2026-0004“** (schließt und öffnet die Erfassen-Schublade; fehlt ohne Buchung
  und aus der Schublade heraus), **„In Vorschau öffnen“** (Standardprogramm), **„Im Finder zeigen“**. Nur lesend.
  - **Lesen:** Rust-Command `beleg_inhalt_lesen(id)` liest die Datei nur über `belege.id` und nur innerhalb der Belegablage
    (kein Pfad vom Frontend, keine Freigabe des asset-Protokolls), bis 50 MB, und vergleicht mit `belege.sha256`. Antwort:
    Bytes plus Statusbyte (passt / verändert / fehlt). Verändert ⇒ deutliche Warnung über dem Inhalt; fehlt ⇒ „Die Datei
    fehlt in der Belegablage.“ mit Pfad und Hinweis auf Einstellungen › Daten › „Belegdateien prüfen“; Kladdy repariert nichts.
  - **PDF:** pdf.js (schon für die Erkennung gebündelt) zeichnet die Seiten in Canvas, im Worker, Seiten erst beim
    Hinscrollen, weit entfernte werden freigegeben; JBIG2-/JPEG-2000-Decoder und Standardschriften kommen aus dem Bundle
    (kein Netz). Kein iframe/Blob-PDF: das hängt in WKWebView von macOS-Version und PDF-Plugin ab. Zoom −/+/Einpassen,
    ⌘+ ⌘− ⌘0.
  - **Bilder** (JPG, PNG, WebP, TIFF, HEIC …): eingepasst, Klick zoomt; was WebKit nicht anzeigen kann (z. B. HEIC), bekommt
    einen Hinweis mit „In Vorschau öffnen“. Blob-URLs werden beim Schließen freigegeben.
  - **E-Rechnung (XML):** XRechnung/ZUGFeRD/Factur-X (UBL und CII) per DOMParser als Übersicht: Art, Nummer, Datum,
    Fälligkeit, Absender, Empfänger, Positionen, Netto/Steuer/Gesamt. Kein E-Rechnungs-XML ⇒ wie andere Dateien.
  - **Sonst:** „Für diese Datei gibt es keine Vorschau“ mit „In Vorschau öffnen“.
- **Zeitraum** rechts im Seitenkopf (neben „Vorlagen“ und „Neu“): **Monat · Quartal · Jahr · Gesamt** mit ‹ › (wie Ein- & Ausgänge, dazu „Gesamt“) (Standard beim Start:
  aktueller Monat), gefiltert nach Belegdatum. Ausnahmen: „Offen“ zeigt immer **alle** offenen Rechnungen (Überfällige
  zuerst, rot); die Suche durchsucht alle Zeiträume.
- Status-Badges: Entwurf (neutral) · Offen (Akzent) · Überfällig (`--neg`) · Bezahlt (`--pos`) · Storniert (durchgestrichen) ·
  Angenommen/Abgelehnt (Angebote).
- **Status selbst festlegen:** Klick aufs Badge (Liste und Maske) öffnet ein kleines Menü mit den erlaubten Wechseln:
  Rechnung **Offen ⇄ Bezahlt** (Bezahlt fragt Datum + Zahlungsweg und bucht die Einnahme; zurück auf Offen nimmt die
  Einnahme wieder heraus – in der App per Storno-Buchung, mit Protokoll), Quittung ist immer bezahlt (nur Stornieren;
  „als Rechnung neu ausstellen“ für Verwechslungen), Angebot Offen · Angenommen · Abgelehnt, Eigenbeleg nur Stornieren.
  Ein versehentlicher Haken ist so jederzeit umkehrbar. Nummer, Datum und Beträge bleiben unverändert; Storniert ist endgültig (GoBD).
- **Eine Maske für alles** (`#/beleg/…`): Art-Umschalter (Quittung · Rechnung · Angebot · Eigenbeleg), Vorlagen-Auswahl, links
  das Formular (Kunde mit Vorschlägen aus den Kunden, Datum, Leistungszeitraum, Zahlungsziel ⇒ Fälligkeit, Betreff, Einleitung,
  **Positionen** mit Ziehen zum Umsortieren, Schlusstext), rechts die **Live-Papiervorschau** (skaliert auf die Spaltenbreite).
  „Drucken / PDF“ druckt **nur** das Blatt in Originalgröße (A4 hochkant bzw. A5 quer); in der Mac-App erzeugt Typst das
  PDF, danach der macOS-Druckdialog mit „Als PDF sichern“. ⌘P in der Maske druckt den Beleg.
- **Pflichtangaben-Check** vor dem Finalisieren (§2.3): Fehlendes wird rot markiert.
- **Finalisieren** (= Ausstellen; Knopf in der Maske, bei Quittung „Finalisieren & buchen“): vergibt die Nummer, erzeugt das
  PDF, speichert es als Beleg, friert die Daten ein (`snapshot_json`, Kundendaten als Schnappschuss) und legt einen neuen
  Kunden an, falls der Name noch unbekannt ist. Danach keine Änderung mehr, nur noch **Stornorechnung**.
- **Belegnummer** (Maske und Beleg-Kasten der Erfassen-Schublade, gemeinsames Feld `NummerFeld.tsx`; Entscheidung vom
  29.11.2026, §5 Regeln): **standardmäßig trägt man die Nummer selbst ein**, z. B. die vom Quittungsblock oder aus dem
  alten Programm; daneben der Chip „Vorschlag: RE-2026-015 übernehmen“ aus dem Nummernkreis. **Leer sperrt nicht**
  (Entscheidung vom 30.11.2026): Hinweis (warn) „Ohne Belegnummer – der Beleg wird ohne Nummer ausgestellt.“, der
  Pflichtangaben-Check meldet „ohne Nummer“ als offen, nicht als Fehler; ausgestellt wird mit `nummer = ''` (§5 Regeln),
  angezeigt als „ohne Nr.“, Blatt und PDF ohne Nummernzeile.
  Mit der Einstellung **„Belegnummern automatisch vergeben“** (§6.10) wie bisher Umschalter „Automatisch · RE-2026-015“ |
  „Eigene Nummer“. Live-Rückmeldung (`eigeneNummerPruefen` in `lib/numbering.ts`): **hart (rot)** nur mehr als 60 Zeichen
  und Zeilenumbrüche/Steuerzeichen; **nur Hinweis (warn), Ausstellen möglich:** „Diese Nummer gibt es schon: Rechnung
  RE-2026-005 vom 03.11.2026“ (dazu „Rechnungsnummern sollten rechtlich eindeutig sein – jede Nummer nur einmal
  vergeben.“) und „Enthält Zeichen außer Buchstaben, Ziffern und - _ / . – das geht, ist aber unüblich“. Passt die Nummer
  ins Muster und liegt über dem Zähler: „Nächster Vorschlag danach: …“ (mit Automatik „Automatische Nummern laufen danach
  ab … weiter“); darunter: der Zähler bleibt. Blatt und Check zeigen die Nummer schon vorher (`nummer_vorschau`, nie
  gespeichert). Die Eingabe steht im Entwurf (`entwurf_json.eigene_nummer`), vergeben wird erst beim Ausstellen –
  verbindlich in Rust (§5 Regeln), Protokoll mit `nummer_manuell` und ggf. `nummer_doppelt`. Ein aus einem Angebot
  umgewandelter Rechnungsentwurf bekommt seine Nummer beim Ausstellen in der Maske.
  **Stornobeleg** (Entscheidung vom 30.11.2026): dieselbe Einstellung. Mit Automatik vergibt Rust die nächste Nummer aus
  dem Kreis des Originals (wie bisher). Ohne Automatik zeigt der Storno-Dialog (`BelegDialog.tsx`, „Stornieren …“ und
  „Als Rechnung neu ausstellen“, auch „Rückgängig“ nach dem Erfassen) dasselbe `NummerFeld` „Nummer des Stornobelegs“:
  Chip „Vorschlag: QU-2026-016 übernehmen“ (nächste freie im Kreis des Originals, Jahr von heute), dieselben Hinweise
  (gibt es schon, unübliche Zeichen); leer ⇒ Hinweis „Ohne Belegnummer – der Stornobeleg wird ohne Nummer ausgestellt.“,
  der Stornobeleg bekommt `nummer = ''` („ohne Nr.“) und ist trotzdem ausgestellt und festgeschrieben. Nichts davon sperrt
  (hart nur Steuerzeichen/Länge wie oben). Passt die Nummer ins Muster und liegt über dem Zähler, läuft der Zähler dahinter
  weiter. Eine eingetragene Nummer hat in Rust wie beim Ausstellen Vorrang, auch mit Automatik (der Dialog zeigt das Feld
  dann nicht).
  Alle Anzeigen der nächsten Nummer (Neu-Menü, Maske, Erfassen, Vorlagen, Einstellungen) überspringen schon vergebene
  Nummern; ohne Automatik heißen sie „Vorschlag“ und versprechen keine Nummer.
- Aktionen: PDF öffnen, im Finder zeigen, **per Mail senden** (`mailto:`), als bezahlt markieren (Datum + Zahlungsweg ⇒
  Einnahme; Toast mit „Einnahme ansehen“, in der Maske ist „gebucht als 2026-0042“ ein Link auf die Buchung), duplizieren, Angebot ⇒ Rechnung umwandeln, unterschriebenes Exemplar anhängen.
- **Quittung** ⇒ A5 quer, „Betrag in Worten“ automatisch; bis 250 € Kleinbetragsrechnung (Hinweis in der Maske).
- **Eigenbeleg (Ersatzbeleg)** für Ausgaben ohne Originalbeleg: Datum, Betrag, Zahlungsempfänger (Geschäft), Zweck, Grund,
  Kategorie, Unterschriftszeile ⇒ PDF **und** direkt als Ausgabe erfasst.
- **GiroCode (EPC-QR) auf der Rechnung**, ein-/ausschaltbar: Inhalt nach EPC069-12 Version 002, UTF-8, `SCT`, BIC,
  Name, IBAN, `EUR<Betrag>`, Verwendungszweck = Rechnungsnummer, max. 331 Byte, Fehlerkorrektur **M**. Darunter
  „Mit der Banking-App scannen und bezahlen“ und die IBAN. Fehler (z. B. IBAN-Prüfsumme) stehen im Formular, nie auf dem Blatt.
  Für das PDF erzeugt die App den Code als PNG (`girocode` im Typst-Auftrag, §7.7), mit demselben Encoder wie in der Vorschau
  (Prototyp: `prototyp/js/qr.js`, gegen zwei unabhängige Decoder getestet).

### 6.7 Vorlagen (Baukasten) → siehe §7, Editor seit Phase 2b §7.9
Erreichbar über den Button „Vorlagen“ auf Belege (kein eigener Menüpunkt), mit Rücklink. Seit dem 30.11.2026
(Entscheidung, §7.9) gibt es dort nur noch den Abschnitte-Editor mit Typst-Vorschau: links Design (Galerie, Logo,
Akzentfarbe, Fußzeile) und Abschnitte (an/aus, sortieren, Texte), rechts die Vorschau mit Blanko · Beispiel · Letzter
Beleg. Im Seitenkopf ein Knopf je Art
(„Quittung ausstellen“ · „Rechnung ausstellen“ · „Angebot schreiben“ · „Eigenbeleg ausstellen“), der den Beleg mit der
gezeigten Vorlage beginnt – auf demselben Weg wie Belege › Neu (Quittung und Rechnung in der Erfassen-Schublade, sonst
die Maske); ohne Datenbank gesperrt („Nur in der Mac-App“).

### 6.8 Kunden
Wofür: sehen, **wie oft und wann** man bei einem Kunden war und **was gemacht wurde**. Keine Lieferanten (Geschäfte bei Ausgaben
sind Freitext), keine Unterteilung, keine Statistik-Kacheln.
- **Liste** (Standard: zuletzt da zuerst): Monogramm (Initialen auf einer aus dem Namen gehashten Farbe) + Name · Adresse kurz ·
  Anzahl Besuche · zuletzt da (Datum + „vor 12 Tagen“) · letzte Leistung · Umsatz gesamt (dezent) · Notiz-Symbol.
  Suche über Name, Straße, Ort, Telefon, Notiz, Leistung; Umschalter Alle · Stammkunden (2+ Besuche) · mit Notiz.
- **Filter** (Entscheidung vom 12.12.2026): derselbe „Filter“-Knopf mit Popover und entfernbaren Chips wie in
  Ein- & Ausgänge (§6.3) rechts in der Leiste, die Reiter bleiben. Inhalt, alles aus den schon geladenen Daten (keine
  neue Abfrage): **„Mit nächstem Termin“** (heute oder später geplant) · **„Mit offener Rechnung“** (offen oder
  überfällig) · **„Länger nicht da (zum Nachfassen)“**: Egal · über 3 Monate · über 6 Monate · über 1 Jahr (letzter
  Besuch davor; wer noch nie da war, zählt nicht) · **Ort** (Mehrfachauswahl aus den vorhandenen Orten, Groß/klein und
  Leerzeichen egal, häufigste zuerst). Zähler im Popover berücksichtigen Reiter, Suche und die übrigen Filter; die
  Reiter-Zähler zählen mit den Filtern (die Suche wie bisher nicht). Filter überleben den Seitenwechsel wie die Suche.
  Logik `passtZusatz`, `zusatzZaehler`, `orteListe` in `lib/kunden.ts`. Einen Schalter „Anonymisierte anzeigen“ gibt es
  nicht, solange das Anonymisieren (§2.10) noch nicht gebaut ist.
- **Besuch** = jede Quittung/Rechnung des Kunden bis heute (Stornos und für Termine vorbereitete Entwürfe ausgenommen) plus
  Einnahmen ohne eigenen Beleg; Angebote und Termine erscheinen im Verlauf, zählen aber nicht als Besuch. Der nächste Termin
  steht zusätzlich in der Liste (unter „zuletzt da“) und oben in der Schublade.
- **Detail-Schublade:** Name mit fester **Kundennummer** (K-0001 …), Kontaktdaten (Adresse als Karten-Link, Telefon/E-Mail als
  Links), Kennzeile „3 Besuche · zuletzt vor 12 Tagen · Kunde seit März 2025“, Hinweise (nächster Termin, nachzutragende
  Termine, offene Rechnungen), **Notiz** (z. B. „Hund im Garten – Tor schließen“, speichert automatisch), Stammdaten bearbeiten
  (bereits ausgestellte Belege behalten ihre Angaben), **Verlauf** neueste zuerst (Datum · Leistung mit Positionen · Betrag ·
  Beleg-Nr. als Link · Zahlungsweg · Status). Fuß: **„Termin eintragen“** (öffnet die Termin-Schublade) und **„Neuen Auftrag
  erfassen“** (öffnet die Erfassen-Schublade mit diesem Kunden). **Löschen** nicht im Fuß, sondern unten im aufgeklappten
  Bereich „Stammdaten bearbeiten“, abgesetzt unter dem Formular: Hält nichts den Kunden (§2.10), steht dort der
  Gefahr-Knopf **„🗑 Kunde löschen“** mit Rückfrage; hängen nur neutralisierte Paare daran, ergänzt die Rückfrage, dass die
  stornierten Belege erhalten bleiben (GoBD), Name und Anschrift behalten und danach keinem Kunden mehr zugeordnet sind.
  Sonst ein Schloss mit Satz: „Löschen nicht möglich: Es hängen noch 1 Rechnung und 2 Termine daran.“, bei Entwürfen
  „Den Entwurf vorher verwerfen.“, bei Buchungen oder ausgestellten Belegen „Aufzubewahren bis 31.12.2036, danach
  anonymisierbar.“. Die Regel steht in **einer** SQL-Datei `src-tauri/sql/kunde_bezuege.sql` (Spalten `bez_*` halten,
  `frei_*` sind neutralisierte Paare, `frist_datum`), die Rust (`kunden.rs` → `bezuege`, entscheidet in der
  Lösch-Transaktion) und die Kundenliste (`lib/queries/kunden.ts`, per `?raw`) gleich lesen.
- **Datenschutz (§2.10):** Unter der Notiz der Hinweis „Nur notieren, was du für den Auftrag brauchst – keine Angaben zu
  Gesundheit, Religion o. Ä.“. Hängen Buchungen oder ausgestellte Belege am Kunden, nennt der Satz beim Schloss (s. o.)
  die Frist: **„Aufzubewahren bis 31.12.2036, danach anonymisierbar“** (Jahr der letzten haltenden Buchung bzw. des letzten
  haltenden Belegs + 10, ab dem 1.1. des Folgejahres; neutralisierte Paare zählen nicht). Ist die Frist vorbei, erscheint **„Anonymisieren“** (mit Rückfrage, nicht
  rückgängig zu machen): Name wird „Ehemaliger Kunde K-0012“, Anschrift, Kontakt und Notiz werden geleert – auch in den
  Schnappschüssen seiner Belege, Buchungen und Termine; Nummer, Beträge und Daten bleiben für die Auswertung.
- Kunden entstehen automatisch beim Finalisieren eines Belegs bzw. beim Erfassen einer Einnahme oder eines Termins mit neuem
  Namen; von Hand über den Primärknopf **„+ Kunde anlegen“** rechts im Seitenkopf (neben der Suche, wie „+ Erfassen“ eingefärbt).

- **Kunden immer über ihre Nummer wählen:** Verknüpft wird überall über die ID bzw. Kundennummer, nie über den Namen –
  gleiche Namen sind deshalb kein Problem. Alle Kundenfelder (Erfassen-Schublade, Termin-Schublade, Belegmaske) schlagen
  „Name · K-0012“ mit Adresse vor. Tippt man nur einen Namen, den es mehrfach gibt, erscheint „Mehrere Kunden heißen
  „Anna Schmidt“ – wer ist gemeint?“ mit je einem Knopf pro Treffer (Nummer, Adresse, zuletzt da) und „Neuer Kunde mit
  diesem Namen“; gespeichert wird erst nach der Wahl. Gibt es den Namen nur einmal, wird dieser Kunde vorgeschlagen und
  der Hinweis bietet „Andere Person? Als neuen Kunden anlegen“ – so landet eine neue Person nie still beim Namensvetter.
  Auf Belegen steht der Name ohne Nummer (Schnappschuss).

### 6.9 Auswertung (ein Menüpunkt, großer Umschalter)
Alle Statistik der App an einem Ort. Oben Titel „Auswertung“ + Zeitraum, darunter ein **großer Umschalter** mit vier Reitern
(Icon, Name, Untertitel; aktiver Reiter mit Akzentkante unten): **Überblick · Liquidität · Kennzahlen · Steuer & Export**.
Jeder Reiter hat eine eigene Adresse (Deep-Link, Zurück-Taste funktioniert). Kein Inhalt kommt in zwei Reitern vor.

#### 6.9.1 Überblick
- **Status-Pillen:** Kleinunternehmer (Umsatz von 25.000 € + Hochrechnung) · offene Rechnungen (überfällige pulsierend rot) ·
  ohne Beleg · Nächste 90 Tage (erwarteter Überschuss). Jede Pille springt dorthin, wo man es erledigt.
- **KPI-Reihe** (4 Kacheln, zählen hoch, ▲/▼ ggü. Vorperiode): Eingänge · Ausgaben · Überschuss · Aufträge (Quittungen/Rechnungen).
- **Diagramme:** Eingänge & Ausgaben je Monat (Klick wählt den Monat) · Überschuss kumuliert vs. Vorjahr · Donut „Wofür das
  Geld rausgeht“ (Kategorien) · Donut „Wie Kunden bezahlen“ (Zahlungswege).
- **Meine Kennzahlen:** angeheftete eigene Kennzahlen als Kacheln mit Sparkline der letzten 12 Monate (z. B. Steuerrücklage,
  Gewinnmarge, Hochrechnung Jahresumsatz).

#### 6.9.2 Liquidität (was in 30/60/90 Tagen rein- und rausgeht)
Ohne Kontostand gerechnet: Die Kurve ist der **kumulierte Überschuss ab heute** (Start 0).
- **Erwartete Zahlungen** Tag für Tag:
  - offene Rechnungen am Fälligkeitstag **plus Ø Zahlungsverzug** (aus der Historie, per Regler änderbar); überfällige
    frühestens in 3 Tagen (ein-/ausschaltbar),
  - **wiederkehrende Zahlungen** (Handy, Versicherungen …; nur aktive) ab ihrer nächsten Fälligkeit. Hier **nur zum Lesen**
    (Entscheidung vom 13.12.2026): Liste in der Karte „Annahmen“ mit Rhythmus und nächster Fälligkeit (bzw. „fällig seit …“,
    „pausiert“) und dem Link **„In den Einstellungen bearbeiten“** (Einstellungen › Ein- & Ausgänge › Wiederkehrende
    Zahlungen, §6.10). Schalter in den Annahmen: „Wiederkehrende Zahlungen“. Fällige, noch nicht gebuchte Termine (≤ heute)
    zählen nicht in der Kurve (sie beginnt heute) – sie stehen in Ein- & Ausgänge › „Fällig“,
  - **Planposten** (z. B. „Aufsitzmäher −1.490 € am 14.11.“, „Winterdienst-Vertrag +600 €“),
  - Ø variable Eingänge/Ausgaben der letzten 90 Tage (wöchentlich gebündelt, als „Ø“ markiert). Ohne Buchungen mit
    `wiederkehrend_id` (über „Buchen“, „Wiederholen“ oder „Zuordnen“ verknüpft; die Storno-Gegenbuchung zählt −1); von Hand erfasste Termine aktiver
    wiederkehrender Zahlungen vor ihrer nächsten Fälligkeit werden abgezogen, soweit keine verknüpfte Buchung sie abdeckt
    (sonst doppelt gezählt). Noch fällige Termine stecken in keiner Summe und werden nicht abgezogen.
    Verknüpfen bzw. Lösen einer vorhandenen Buchung ändert den Ø daher nicht: verknüpft zählt sie nicht und deckt einen
    Termin ab, gelöst zählt sie und der Termin wird abgezogen (Test in `liquiditaet.test.ts`).
- **Anzeige:** Kennzahlen erwartete Eingänge · erwartete Ausgaben · erwarteter Überschuss · **engster Moment** (wenn bis zu
  einem Datum mehr raus- als reingeht: „bis 14.11. gehen 820 € mehr raus als rein – ggf. vorstrecken“), Diagramm (Treppenlinie,
  Punkte für erwartete Zahlungen), Tabelle der erwarteten Zahlungen nach Kalenderwoche.
- Alle Annahmen sind als Schalter/Regler sichtbar und wirken sofort. Modell: `prototyp/js/core.js → prognose()`.

#### 6.9.3 Kennzahlen → siehe §8

#### 6.9.4 Steuer & Export
Unterreiter (wie im Prototyp): **EÜR · Wareneingangsbuch · Kleinunternehmer · Export**, dazu Jahreswahl.
- **EÜR** für ein Jahr: Tabelle nach EÜR-Bereichen (Einnahmen, Ausgaben, nicht abziehbare Anteile, Gewinn), Spalten = Monate,
  letzte Spalte hervorgehoben. Hinweis: „Werte in ELSTER in Anlage EÜR übertragen, Zeilen bitte im aktuellen Formular prüfen.“
  In der App zusätzlich die ELSTER-Ausfüllhilfe mit Kopier-Knöpfen (§2.9; im Prototyp nur der Hinweis).
- **Wareneingangsbuch** (§ 143 AO): Datum, Geschäft, Ware, Betrag, Beleg.
- **Kleinunternehmer:** Vorjahr ≤ 25.000 €, laufendes Jahr ≤ 100.000 € mit Hochrechnung; ab 80 % gelb, ab 100 % rot
  mit klarem Hinweis, was das bedeutet. Dazu Gewerbesteuer- und IHK-Check (Gewinn vs. Freibetrag 24.500 € bzw. 5.200 €), die
  nächste Frist (Steuererklärung mit EÜR, §2.7; im Prototyp noch nicht enthalten) und der **Jahresabschluss-Assistent**:
  Checkliste (alle Buchungen mit Beleg? Privatanteile? Offene Rechnungen geprüft? Wareneingangsbuch vollständig?
  Anschaffungen über 800 € als Anlage?) ⇒ Jahr festschreiben.
- **Export** fürs Finanzamt / den Steuerberater (alle Downloads gebündelt hier): `ein-ausgaenge_JJJJ.csv` (Semikolon, UTF-8
  mit BOM, Dezimalkomma; Datum, Beleg-Nr., Beschreibung, Kunde/Geschäft, Kategorie, EÜR-Bereich, Zahlungsweg, Betrag),
  EÜR als PDF und `euer_JJJJ.csv`, Wareneingangsbuch als PDF, ZIP mit allen Belegen + `beschreibung.txt`; später optional
  DATEV-Format (§2.9).
- **Anlagen & AfA** (Phase 5): Anlagenverzeichnis mit AfA-Plan (§2.2).

### 6.10 Einstellungen (Schublade rechts, wie PowerAnalytic)
**Seitenleiste** (Entscheidung vom 30.11.2026): flach, mit zwei Überschriften statt Unterpunkten, kein Extra-Klick.
**Buchhaltung:** Firma · Ein- & Ausgänge · Belege · Steuern · Nummernkreise. **App:** Darstellung · Datensicherung · Daten · Updates.
⚙ öffnet den ersten Bereich (Firma). Reihenfolge und Gruppe stehen in `BEREICHE` (`einstellungen-index.ts`).
**Breite** (Entscheidung vom 13.12.2026): Der Inhalt der Einstellungen nutzt die volle Breite bis zum rechten Rand (wie die
übrigen Seiten, Rand über `.content`; vorher höchstens 820 px, die Kategorien-Tabelle scrollte seitlich). Tabellen in den
Einstellungen kommen ab ca. 1000 px Fensterbreite ohne seitliches Scrollen aus: Texte brechen um, nur Beträge und Aktionen
bleiben einzeilig.

Abschnitte: **Belege** (Beleg bei Einnahmen: Quittung | Rechnung, Standard Quittung; gilt auch als Vorauswahl für vorbereitete
Belege bei Terminen) · **Firma** (Name, Inhaber, Adresse, Kontakt, Steuernummer/USt-IdNr./KU-ID, Bankverbindung für Rechnungen/GiroCode,
PayPal-Adresse, **Firmenlogo**, siehe unten) · **Ein- & Ausgänge** (Kategorien, **Häufige Einträge**, **Wiederkehrende
Zahlungen**, siehe unten) ·
**Steuern** (Modus KU/Regel, Kennwerte pro Jahr, EÜR-Zuordnung pro Jahr) · **Nummernkreise**
(Schalter für die automatische Vergabe, Muster mit Vorschau; Suche findet auch „Belegnummern“. Entscheidung vom 30.11.2026: kurzer Name wie in Lexware Office und sevDesk, „Belegnummern & Nummernkreise“ wurde in der Seitenleiste abgeschnitten) · **Darstellung** (Hell/Dunkel, Theme-Presets, Akzentfarbe, Farbton, Radius, Schriftgröße, Dichte, Bewegung, Glas,
Aurora, Plus/Minus-Farben, Monospace-Zahlen) · **Datensicherung** (siehe unten) · **Daten** (Sicherungen, Belegdateien prüfen. kein Tectonic mehr: der Satz mit Typst ist eingebaut, PDFs prüft man über „PDF“ in den Vorlagen, Entscheidung vom 30.11.2026; Demo-Daten
laden/entfernen nur in der Entwicklerversion `npm run tauri dev`, nie in der installierten App) · **Updates** (Version, „Nach Updates suchen …“, Haftungs- und Datenhinweis, Lizenzen: §3.2).

**Ein- & Ausgänge** (Entscheidung vom 13.12.2026, Bereich `erfassen`, Symbol wie der Menüpunkt, direkt nach Firma): alles,
was beim Erfassen angeboten wird. Der Nutzer dachte bei Kategorien an Zahlungsarten, nicht an Steuern, und suchte sie dort
nicht; der Bereich heißt deshalb wie der Menüpunkt und darf später weitere Karten bekommen. Karten: **Kategorien** (vorher
unter Steuern), **Häufige Einträge** und **Wiederkehrende Zahlungen**. Unter **Steuern** bleibt die **EÜR-Zuordnung** pro Jahr (Kategorie → Zeile der
Anlage EÜR) mit dem Hinweis „Kategorien anlegen, umbenennen oder ausblenden: Einstellungen › Ein- & Ausgänge“ (Link).
Alte Sprünge auf eine verschobene Einstellung (`/einstellungen/steuern?feld=kategorien`) leiten in den neuen Bereich um.

**Häufige Einträge** (Entscheidung vom 11.12.2026 als „Posten“; am 13.12.2026 umbenannt, weil der Nutzer „Posten“ nicht
verstand und an automatische Zahlungen dachte – im Code, in der Tabelle `posten`, im Protokoll und in Migration 0016 bleibt
der Name `posten`): gespeicherte Beschreibungen für Ausgaben und Einnahmen, die immer wieder vorkommen („Diesel“,
„Heckenschnitt“). Liste getrennt nach Ausgaben und Einnahmen mit Spalten Beschreibung (Kategorie darunter), Geschäft (nur
Ausgaben) und Betrag; „+ Häufige Ausgabe“ / „+ Häufige Einnahme“ anlegen, bearbeiten (die Art steht nach dem Anlegen fest),
löschen (Toast mit „Rückgängig“), mit ↑/↓ umsortieren – die Reihenfolge ist die der Vorschläge bei leerem Feld. Alles im
Protokoll (§5). Über ⌘K auffindbar (Häufige Einträge, Posten, Vorlage, Beschreibung, Textbaustein). Hinweis
in der Karte: „Häufige Einträge sind gespeicherte Beschreibungen für Ausgaben und Einnahmen, die immer wieder vorkommen,
z. B. „Diesel“ oder „Heckenschnitt“. Beim Erfassen stehen sie im Feld „Beschreibung“ ganz oben und füllen Kategorie,
Geschäft und Betrag vor, solange diese Felder noch frei sind. Sie buchen nichts automatisch. Ändern oder Löschen betrifft
nur künftige Einträge.“

**Wiederkehrende Zahlungen** (Entscheidung vom 13.12.2026; vorher „wiederkehrende Kosten“ in der Liquidität, dort jetzt nur
lesend – Tabelle `wiederkehrend`, Spalten und Commands `wiederkehrend_*` behalten ihren Namen, keine Migration): Zahlungen,
die regelmäßig anfallen – Handyvertrag, Versicherung, Miete, auch Einnahmen wie ein Pflegevertrag. Dritte Karte nach
„Häufige Einträge“, Liste getrennt nach **Ausgaben** und **Einnahmen**: Beschreibung (darunter Kategorie · Geschäft bzw.
Kunde „Name · K-0012“ · Zahlungsweg) · Rhythmus · nächste Fälligkeit (mit „fällig“ bzw. „pausiert“) · Betrag mit
Vorzeichen · Schalter aktiv/pausiert · ✎ · 🗑. Unter der Beschreibung steht auch die Zahl der **verknüpften Buchungen**
(„3 Buchungen“, ohne Storno-Gegenbuchungen). Verweist eine Buchung (auch nur eine Gegenbuchung) auf die Zahlung, steht statt
Schalter und 🗑 ein deutlicher Knopf **„Pausieren“** bzw. „Fortsetzen“ – **Beenden = pausieren oder löschen**, die Buchungen
ändert beides nie. „+ Wiederkehrende Ausgabe“ / „+ Wiederkehrende Einnahme“. Formular:
Art (steht nach dem Anlegen fest) · Beschreibung (= Text der Buchung, ≤ 80 Zeichen) · Betrag · Kategorie (optional, zur Art
passend) · **Geschäft** (Ausgaben, optional) bzw. **Kunde per ID** (Einnahmen, optional, Auswahl „Name · K-0012“) ·
Zahlungsweg (Bar/Überweisung/PayPal oder „wie beim Erfassen“) · Rhythmus **monatlich · vierteljährlich · halbjährlich ·
jährlich** · **nächste Fälligkeit** (Tag im Monat daraus; der 31. bleibt, solange man das Datum nicht ändert). Neue sind
standardmäßig morgen fällig. In `vorlage_json` kommen `lieferant`, `kunde_id`, `zahlungsart` dazu (ältere Zeilen ohne diese
Schlüssel bleiben gültig, unbekannte Schlüssel bleiben beim Ändern erhalten). Rhythmen sind überall dieselben vier:
monatlich, vierteljährlich, **halbjährlich** (alle 6 Monate, Pflicht; Rust `rhythmus_monate` 1/3/6/12, bestehende Zeilen
mit 1/3/12 Monaten unverändert) und jährlich. „Als wiederkehrende Zahlung anlegen“ aus der Erfassen-Schublade bzw. dem
„⋯“-Menü (gesperrte Buchung, §6.4) öffnet dieses Formular vorbelegt (Router-State `wkVorschlag`). **Löschen** nur, solange keine Buchung auf
die Zahlung verweist (Toast mit „Rückgängig“); sonst lehnt Rust ab und rät zum **Pausieren** (pausierte werden nicht fällig
und zählen nicht in der Liquidität). Alles in Rust mit Transaktion und Protokoll (`liquiditaet.rs`). Über ⌘K auffindbar
(Wiederkehrende Zahlungen, Dauerauftrag, Abo, monatlich, vierteljährlich, halbjährlich, jährlich, wiederkehrend, Fixkosten,
Vertrag, wiederholen, zuordnen). Fällige stehen in
Ein- & Ausgänge › „Fällig“ (§6.3), der Menüpunkt zeigt „N Zahlungen fällig“ (§6.1). Hinweis in der Karte: gebucht wird nie
automatisch; „Buchen“ öffnet das Erfassen ausgefüllt, „Überspringen“ lässt einen Termin aus.

**Seitenkopf der Einstellungen:** Titel ist der Name des Bereichs mit seinem Symbol, Untertitel nur „Änderungen werden
automatisch gespeichert“ (Entscheidung vom 30.11.2026).

**Nummernkreise:** oben der Schalter **„Belegnummern automatisch vergeben“** (`einstellungen['belegnummern_auto']`,
Standard aus; Suchbegriff `belegnummern-auto`). Aus: Belegnummern trägt man beim Ausstellen selbst ein, Muster und Zähler
der Belegkreise dienen nur **für Vorschläge** (Beschriftung „· für Vorschläge“, Chip „Vorschlag“). An: fortlaufend wie
bisher, einzelne Belege können trotzdem eine eigene Nummer bekommen (§6.6). Darunter der Hinweis „Rechnungsnummern sollten
rechtlich eindeutig sein – jede Nummer nur einmal vergeben.“ mit dem Satz, dass die Verantwortung dafür (§ 14 UStG) beim
Nutzer liegt. Buchungs- und Kundennummern bleiben immer automatisch. Muster mit Vorschau und die nächste Nummer je Kreis;
die nächste Nummer lässt sich setzen, auch **senken** („Übernehmen“, Hinweis „Schon vergebene Nummern werden übersprungen
– keine Nummer wird doppelt vergeben.“); das Jahr läuft nie zurück, jede Änderung steht im Protokoll. Der Chip zeigt die
Nummer, die als nächste vergeben bzw. vorgeschlagen wird (vergebene übersprungen).

**Datensicherung** (umgesetzt 12.12.2026, Entscheidung vom 12.12.2026, Issue #60; Technik in §5 „Sicherung ins Ziel“): Die
Sicherungen auf diesem Mac stehen unter „Daten“, hier geht es um das Ziel **außerhalb** des Macs. Statt des Umschalters aus dem
Prototyp („Diesem Mac · USB-Stick · iCloud Drive“) gibt es ein Ziel oder keins.
- Karte **„Sicherungsziel“**: Ordnerpfad, „Ordner wählen …“ (nativer Ordnerdialog), **„iCloud Drive verwenden“** (nur, wenn es
  iCloud Drive auf diesem Mac gibt; schlägt `iCloud Drive/Kladdy-Sicherung` vor), „Im Finder zeigen“, „Entfernen“ (Rückfrage;
  was im Ziel liegt, bleibt). Nach dem Wählen beginnt gleich die erste Sicherung.
- **Warnung, solange das Ziel auf demselben Datenträger wie die Datenbank liegt** und kein iCloud-Ordner ist („Fällt der Mac
  aus, sind beide weg“; Rust vergleicht `metadata().dev()` von Ziel und App-Ordner; iCloud Drive gilt als extern). Ist das
  Ziel gerade nicht da (USB-Stick), ein ruhiger Hinweis; gesichert wird, sobald es wieder erreichbar ist.
- **„Sicherung ins Ziel“**: „Letzte Sicherung ins Ziel: heute 09:12 · 312 Belegdateien · 48,0 MB“ bzw. der letzte Fehler,
  Probleme mit einzelnen Dateien als Liste; „Jetzt sichern“ und „Ziel prüfen“ (jede Datei im Ziel lesen und mit ihrer
  Prüfsumme vergleichen). Während eines Laufs (auch des automatischen) Fortschrittsbalken mit „Belegdateien und Logos: 120
  von 312“.
- Automatisch **einmal am Tag** nach dem Start und **vor jedem Update**. **Hinweis beim Start**, wenn seit **7 Tagen** keine
  Sicherung ins Ziel gelungen ist (gezählt ab dem letzten Erfolg, sonst ab der Wahl des Ziels; ruhiger Toast mit Weg zu
  Einstellungen › Datensicherung). Kein Punkt am ⚙, keine Banner (Entscheidung vom 12.12.2026, statt 30 Tagen und Punkt).
- Karte **„Wiederherstellen“**: „Aus Sicherungsziel wiederherstellen …“ ⇒ Ordner wählen (den Ordner `Kladdy-Sicherung` oder
  den darüber) ⇒ Liste der Kopien wie unter „Daten“ (Zeitpunkt, Anlass, Größe, Buchungen/Belege/Kunden; fremde oder neuere
  „nicht nutzbar“) ⇒ Rückfrage ⇒ Kopie und fehlende Belegdateien holen und prüfen, Bericht mit Problemliste ⇒ „Jetzt neu
  starten“. Beim Start wie lokal: erst der jetzige Stand nach `vor-wiederherstellung/`, dann die Kopie; der Hinweis danach
  bietet „Belegdateien prüfen“ an. Ordner ohne `kladdy-sicherung.json` werden mit klarer Meldung abgelehnt.

**Updates** (auch im macOS-Menü „Kladdy → Über Kladdy“): eine Karte „Updates“ mit Versionsanzeige oben (nur „Kladdy 1.2.4“, darunter ein Hinweis-Chip:
„Version X kann installiert werden“ · „Auf dem neuesten Stand“ (nur nach Prüfung in dieser Sitzung) · „Seit dem Start nicht
geprüft“ · „Version X startet mit dem nächsten Neustart“), Schalter
„Automatisch nach Updates suchen“, Schalter **„Hinweise zu neuen Versionen anzeigen“** (Unterzeile „Nach einem Update, nur
bei wichtigen Neuerungen“, Standard an; derselbe Schalter wie „Solche Hinweise nicht mehr anzeigen“ im Hinweis „Neu in
Kladdy“, Regeln in §3.2, Entscheidung vom 30.11.2026: statt „Was ist neu?“ nur gezielte Hinweise bei wichtigen Versionen;
Titel und Inhalt gibt man beim Release in den Feldern `hinweis_titel`/`hinweis_punkt_1…3` der Action ein, RELEASE.md)
und „Nach Updates suchen …“; darunter die Karte „Hinweise“ mit zwei Kästen:
**„Keine Steuerberatung.** Kladdy hilft dir, alles festzuhalten und auszuwerten. Berechnungen, Hinweise und Exporte sind
ohne Gewähr – im Zweifel Steuerberatung oder Finanzamt fragen.“ · **„Deine Daten bleiben auf diesem Mac.** Kein Konto, keine
Cloud, kein Tracking …“. Beim **allerersten Start** (nur in der App, nicht im Prototyp) ein kurzer Willkommens-Dialog mit
diesen beiden Punkten, dem Firmen-Assistenten (Name, Anschrift, Steuernummer, Logo) und der Frage nach dem Sicherungsziel;
der Haftungshinweis wird einmal bestätigt und mit Datum in `einstellungen` gespeichert.

**Firmenlogo** (Abschnitt Firma, im Prototyp umgesetzt): Kachel mit Vorschau, Klick oder Bild daraufziehen ⇒ Upload
(PNG, JPG, SVG, WebP; andere Dateien werden abgelehnt). Das Bild wird auf höchstens 720 × 240 px verkleinert (16 mm Logohöhe im
Druck brauchen ~190 px) und als PNG unter `<appDataDir>/assets/logo-<sha256>.png` abgelegt. Es ersetzt **oben links in der
Seitenleiste das App-Symbol** (auf weißer Kachel, damit es in Hell und Dunkel lesbar ist, und so, wie es auf dem weißen
Beleg steht) und erscheint im Baustein **„Kopf mit Logo“** (Standard bei Rechnung und Angebot; für die Quittung in den
Vorlagen hinzufügbar). **„Zurücksetzen“** ⇒ wieder das App-Symbol; beides mit „Rückgängig“ im Toast. Ein Drop auf die Kachel
öffnet **nicht** die Erfassen-Schublade (Kachel ist eine `.dropzone`).
GoBD: Ausgestellte Belege behalten ihr Logo. In der App steckt es im archivierten PDF; zusätzlich merkt sich der Schnappschuss
(`snapshot_json.dokument.logo`) den Dateinamen, alte Logo-Dateien werden nie gelöscht, solange ein Beleg darauf verweist. (Prototyp:
`r.logoId` + `FIRMA.logoArchiv`, vor jedem Logowechsel werden alle ausgestellten Belege eingefroren.)

### 6.11 Feinschliff aus dem Hill-Climb (Nov. 2026)
Festgehaltene Entscheidungen aus den Bewertungsrunden (Ledger außerhalb des Repos); ergänzen bzw. präzisieren §6–§9:
- **Belege und Buchung getrennt:** Quittungen müssen nicht an eine Buchung hängen. „Neu“-Menü in drei Gruppen: *Neuer Beleg*
  (Quittung · Rechnung „Mit Zahlungsziel – Einnahme, sobald bezahlt“ · Angebot · Eigenbeleg, je mit nächster Nummer) ·
  *Zum Ausdrucken* (Blanko-Quittung **ohne Nummer**, mit Feld „Buchungs-Nr. (aus Kladdy)“) · *Ohne Beleg aus Kladdy* („Nur buchen“).
- **Erfassen › Nur buchen:** Haken „Papierquittung im Ordner“ (statt zwei Optionen) mit der kommenden Buchungsnummer für den
  Zettel, optional „Eigene Nr. der Quittung“ (z. B. vom gekauften Block); Anhang einzeilig „Scan oder Datei anhängen (optional)“.
  In Ein- & Ausgänge steht die Buchung dann als „Papierquittung“.
- **Belegliste:** Spalte „Beleg-Nr. · Buchung“ (Ein- & Ausgänge spiegelbildlich „Buchung · Beleg“); bei Zahlung am Belegtag nur
  der Zahlungsweg („PayPal“), sonst mit Datum; Überfälliges als eigene Gruppe oben.
- **Beleg-Maske (ausgestellt):** schmale linke Spalte (Status mit Hauptaktion, GoBD-Hinweis, „Alle Angaben als Liste“, Anhang)
  und großes Blatt; ausgestellte Quittung ohne eigenes „Bezahlt“-Badge (immer bezahlt); „Stornieren …“ rot beschriftet.
- **Rechnung:** Baustein „Anschrift & Belegdaten“ hat den Schalter **Steuernummer** (Standard der mitgelieferten Rechnung: an);
  der Pflichtangaben-Check zählt ihn. Quittung bis zur Kleinbetragsgrenze ohne Pflicht-Steuernummer (§ 33 UStDV), Blanko streng.
- **Vorlagen:** Blatt groß (Bausteinspalte höchstens 340 px), kein ENTWURF-Wasserzeichen im Vorlagen-Editor (Muster, kein
  Entwurf – Beleg-Maske und Storno behalten es); Feldbeschriftungen auf dem Blatt 8,5 pt in eigener Farbe `label`.
- **Termine:** Filter „Heute & kommend“ (heute erledigte bleiben sichtbar), eine Aktionsspalte auch im Kasten „Nachtragen“.
- **Kunden:** Gruppen „Mit Termin – nachtragen und nächster zuerst“ / „Ohne Termin – zuletzt da zuerst“.
- **Farbe:** Standardschema Petrol; im Dunkeln gedeckter Petrol-Hauptknopf (weiße Schrift ≥ 4,5:1), Akzent als Schrift dort
  ≥ 6,5:1, Konturen und Tönungen aus der Akzent-Schrift abgeleitet.

---

## 7. Vorlagen-Baukasten & PDF-Export

### 7.0 Grundidee: Bausteine statt LaTeX schreiben
> **Abgelöst (Entscheidung vom 30.11.2026):** Gedruckt wird mit Typst (§7.7), bearbeitet wird im Abschnitte-Editor
> (§7.8 Modell, §7.9 Seite). Der Bausteinkasten unten bleibt als Beschreibung von `bloecke_json` (wird beim Lesen
> übersetzt) und von Schnappschuss Version 1. Weiter gültig aus §7.0: eigene Vorlagen, aktive Vorlage je Art,
> Umbenennen, Entfernen, Pflichtangaben-Check, Firmendaten- und Nummernformat-Schublade.

Belege (Rechnung, Quittung, Angebot, Eigenbeleg) werden aus **Bausteinen** zusammengesetzt. Niemand muss LaTeX schreiben.
Eine Vorlage ist eine geordnete Liste von Bausteinen mit Einstellungen, gespeichert als JSON (`vorlagen.bloecke_json`):

```json
[{ "typ": "kopf", "logo": true }, { "typ": "absenderzeile" }, { "typ": "anschrift_meta" },
 { "typ": "titel" }, { "typ": "text", "text": "vielen Dank für Ihren Auftrag …" }, { "typ": "positionen" },
 { "typ": "summe" }, { "typ": "steuerhinweis" }, { "typ": "zahlung", "qr": true }, { "typ": "gruss" }, { "typ": "fusszeile" }]
```

**Bausteine** (Katalog im Prototyp: `prototyp/js/pages/belege.js → App.sheet.BLOCKS`): Kopf mit Logo · Absenderzeile ·
Anschrift & Belegdaten · Titel · Betreff · Freitext · Positionen · Gesamtbetrag · Betrag in Worten · Steuerhinweis (§ 19) ·
Zahlung & GiroCode · Quittungsangaben · Eigenbeleg-Angaben · Grußformel · Unterschrift · Trennlinie · Abstand · Fußzeile (unten verankert) ·
Datenschutzhinweis (optional, nicht in den Standardvorlagen; Text mit `{email}`, klein und grau, §2.10) ·
Firmenkopf (Text) · Rahmen.
Jeder Baustein hat einfache Einstellungen (Schalter, Text mit Platzhaltern wie `{kunde}`, `{nr}`, `{summe}`, `{faellig}`, Auswahl).

**Designs (Vorlagen-Galerie):** Je Art liefert die App ein oder mehrere fertige Designs mit (im Code,
`src/lib/vorlagen/standard.ts`: Schlüssel, Name, Beschreibung, Bausteine). Jede Art hat „Klassisch“ (`klassisch`, die
bisherige Standardvorlage); die Quittung zusätzlich „Formular“ (`formular`, wie ein Quittungsblock: gestrichelter Rahmen,
Firmenkopf mit großem fettem Namen in Versalien, „QUITTUNG“ in Versalien, „Datum: … | Nr.: …“, Trennlinie, „Erhalten von:“,
„Für:“, „Zahlungsart:“ mit Kästchen – der gedruckte Zahlungsweg angekreuzt –, „Gesamtbetrag: …“, darunter sehr klein der
§ 19-Hinweis, „Unterschrift:“ mit einer Linie über die ganze Breite). Ein weiteres Design ist eine reine Code-Änderung.
- **Aktive Vorlage** je Art (Einstellung `vorlagen_design` = `{ "quittung": "formular", "rechnung": "eigen:12", … }`, fehlt
  oder ungültig ⇒ `klassisch`): Schlüssel eines Designs oder `eigen:<id>` einer eigenen Vorlage; das nehmen neue Belege.
- **Eigene Vorlagen** (mehrere je Art, mit Namen): Tabelle `vorlagen` (`name`, `art`, `basis` = Design, von dem sie
  stammt, Migration 0010; `archiviert`, Migration 0011). Mitgelieferte Designs bleiben unveränderlich: Die erste Änderung
  an einem Design legt sofort eine eigene Vorlage an („Meine Quittung“, „Meine Quittung 2“ …; war das Design aktiv, wird
  die Kopie aktiv, damit sich für neue Belege nichts ändert). „Neue Vorlage“ legt eine mit selbst gewähltem Namen an,
  ausgehend von den Bausteinen der gerade gezeigten. Umbenennen prüft leer, höchstens 60 Zeichen und doppelt (ohne
  Groß-/Kleinschreibung, auch gegen Designnamen). „Entfernen“ archiviert (nie löschen; Entwürfe und Belege, die sie
  nutzen, zeigen sie weiter als „… (entfernt)“), war sie aktiv, wird ihr Design aktiv; Toast mit „Rückgängig“.
  Anlegen, Ändern, Umbenennen, Entfernen und Wiederherstellen stehen im Protokoll (`vorlagen`, `vorlagen_design`).
  `ist_standard` hat keine Bedeutung mehr (neue Zeilen 0). Reine Logik: `src/lib/vorlagen/eigene.ts`.
- **Seite „Vorlagen“:** Eine Leiste über dem Baukasten zeigt die Designs und die eigenen Vorlagen der Art (Haken = aktiv,
  Zusatz „eigene“) mit „Neue Vorlage“, Umbenennen (Stift) und Entfernen (Papierkorb, nur eigene); darunter
  „Neue Quittungen verwenden „…“ · Diese verwenden“. Im Seitenkopf neben dem Art-Umschalter „Quittung ausstellen“ usw.
  (§6.7): speichert ausstehende Änderungen, dann Erfassen-Schublade bzw. Maske mit dieser Vorlage
  (`erfassen({ beleg, vorlage })` bzw. `/belege/neu?art=…&vorlage=eigen:12`). Zeigen und Bearbeiten ändern nie die aktive Vorlage (außer bei der
  automatischen Kopie des aktiven Designs, s. o.). „Zurücksetzen“ gibt es nur bei eigenen Vorlagen (Bausteine ihres
  Designs, mit Rückgängig). Zuletzt gezeigte Vorlage je Art in localStorage (`kladdy.vorlagen.v1`), Adresse
  `?art=quittung&design=formular` bzw. `&design=eigen:12`. Knopf **„Firmendaten“** in der Leiste über dem Blatt (ebenso
  Klick auf den Firmennamen im Kopf mit Logo und der Hinweis in den Bausteinen mit Firmendaten) öffnet eine Schublade mit
  demselben Formular wie Einstellungen › Firma (`FirmaFormular.tsx`: gleiche Prüfung, Speichern beim Verlassen, Protokoll,
  Logo); die Vorschau zeigt den neuen Stand sofort. Unter den Bausteinen „Nächste Rechnungsnummer: … · Nummernformat
  ändern …“ (auch im Baustein „Anschrift & Belegdaten“) öffnet den Nummernkreis der Art aus Einstellungen › Nummernkreise
  in einer Schublade (`NummernkreisEinzeln`). Kein weiterer Menüpunkt.
- **Beleg-Maske und Erfassen-Schublade:** Auswahl „Vorlage“ = Designs und eigene Vorlagen der Art, vorbelegt die aktive.
  Ein Entwurf merkt sich `vorlage_id` (eigene Vorlage, sonst NULL) und das Design (`entwurf_json.vorlage_design`, nur
  wenn ≠ `klassisch`); gesucht wird zuerst über die ID, sonst über das Design. Alte Entwürfe ohne Schlüssel ⇒ `klassisch`.
  Ausgestellte Belege bleiben, wie sie sind.
- **Alte Kopien (vor 0011):** „Kopie ersetzt das Design“ wird beim Update in die neue Form übersetzt: Kopien sind eigene
  Vorlagen; war ein Design aktiv, für das es eine Kopie gab, wird die Kopie aktiv (`eigen:<id>`), und Entwürfe mit diesem
  Design zeigen auf die Kopie. Die Belege sehen danach genauso aus wie vorher.

**Neue Bausteine und Einstellungen** (Vorschau und PDF gleich, Standardwerte ändern bestehende Vorlagen nicht):
- **Firmenkopf (Text)** (alle Arten): Name (Standard `{firma}`, Großbuchstaben an/aus), Untertitel (`Inh. {inhaber}`),
  Zeilen (Standard Anschrift, Steuernummer, Telefon, E-Mail), Trennlinie, optional Logo rechts. Eine Zeile, deren
  Platzhalter alle leer sind, fällt ganz weg (`src/lib/vorlagen/firmenblock.ts`; im PDF per `\ifdefempty`).
- **Rahmen** (alle Arten): gestrichelt oder durchgezogen, 4 mm außerhalb des Satzspiegels um das ganze Blatt (PDF:
  `eso-pic`, gestrichelt aus kurzen Linien; Vorschau: SVG). Liegt hinter dem Blatt, kein Abstand im Fluss.
- **Titel:** „Großbuchstaben“. **Quittungsangaben:** Stil „Kacheln“ (bisher) oder „Formular“ (Label: Wert, Ankreuzfelder);
  jede Angabe einzeln abschaltbar (Betrag, Datum, Zahlungsart, Betrag in Worten, Erhalten von, Für; fehlt der Schlüssel ⇒
  an). Kacheln: das Raster passt sich an (3 Kacheln 1,35 : 1 : 1, sonst gleich breit, keine ⇒ kein Raster); Formular: die
  Nr. steht, solange eine Angabe an ist. Alle aus ⇒ der Baustein druckt nichts (auch keinen Abstand), die Kurzinfo sagt
  „Alle Angaben abgeschaltet – druckt nichts“. Vorschau und PDF gleich.
  **Unterschrift:** Stil „Zwei Linien“ (bisher) oder „Eine Linie“ (Beschriftung darüber, Linie über die ganze Breite).
  **Freitext/Steuerhinweis:** Größe „Sehr klein, grau“ (6,5 pt).
- **Kopf mit Logo:** Lage des Logos links, Mitte (über dem zentrierten Namen, bis 100 mm breit) oder rechts (Standard) und
  Höhe „Standard“ (16 mm A4, 10 mm A5 quer) oder 8–40 mm (`logoPosition`, `logoHoeheMm` in `bausteine.ts`).
- **Anschrift & Belegdaten:** je Angabe (Nr., Datum, Leistungsdatum, Kunden-Nr., Steuernummer, Fällig am/Gültig bis)
  anzeigen, eigene Beschriftung (leer = Standard der Art; formatierbar, im PDF über `textTex`/`escape.ts`) und Reihenfolge
  (↑/↓, gespeichert als `reihenfolge` = Schlüsselliste, unbekannte fallen weg, fehlende hinten an). Datumsformat
  „21.11.2026“ (Standard) oder „21. November 2026“ (`\DatumLang`, `\LeistungsdatumLang`, `\FaelligLang`). Logik:
  `src/lib/vorlagen/meta.ts`. Der Pflichtangaben-Check sieht nur, ob die Angabe an ist (Beschriftung und Reihenfolge
  zählen nicht).
- **Zahlung:** Die Zeile „BIC“ fällt weg, wenn keine BIC hinterlegt ist (dann ggf. „Bank“ allein), in Vorschau und PDF.
- Pflichtangaben-Check: Der Firmenkopf zählt für Anschrift, Inhaber und Steuernummer, Quittungsangaben im Stil „Formular“
  für die Nummer. Abgeschaltete Quittungsangaben zählen nicht (Hinweis „Quittungsangaben: „Datum“ ist abgeschaltet“).

**Formatierung (fett, kursiv, unterstrichen):** Alle Text- und Textfeld-Einstellungen der Bausteine dürfen Teile fett,
kursiv oder unterstrichen setzen (`src/lib/vorlagen/formatierung.ts`).
- **Speicherung:** im Text selbst als Markup mit genau drei Tags `<b>`, `<i>`, `<u>` (klein, ohne Attribute), z. B.
  `<b>Umsatzsteuerfrei</b> gemäß <u>§ 19 UStG</u>`. Alles andere (`<strong>`, `<b class=…>`, `<br>`, einzelnes `<`) und
  Tags ohne Gegenstück bleiben gewöhnlicher Text; Lesen schlägt nie fehl. Keine Migration: alte Texte ohne Tags gelten
  unverändert. Gespeichert wird immer die feste Form (`normalisieren`): leere Tags fallen weg, Nachbarn gleicher Art
  verschmelzen, neue Tags öffnen in der Reihenfolge b › i › u, Zeilenumbrüche stehen außerhalb der Tags (jede Zeile ist
  für sich vollständig). Ein wörtliches `<b>…</b>` als Text lässt sich nicht schreiben (kein Escape).
- **Platzhalter:** Das Markup wird **vor** dem Einsetzen der Werte gelesen. Werte (Kundenname, Betreff …) sind immer
  Text, ein Kunde „<b>Müller</b>“ erscheint wörtlich. Ein Platzhalter übernimmt die Formatierung um ihn herum.
- **Vorschau:** React-Elemente `<strong>`, `<em>`, `<u>` (nie HTML aus Strings). **PDF:** `\textbf`, `\textit` und
  `\uline` (Paket `ulem` mit `normalem`, damit `\emph` kursiv bleibt), Reihenfolge `\textbf{\textit{\uline{…}}}`, Text
  wie immer über `escape.ts`, `\par` außerhalb der Befehle.
- **Klartext:** Pflichtangaben-Check, Zusammenfassung in der Bausteinliste und Leer-Prüfungen sehen den Text ohne Tags
  (`klartext`); der Firmenkopf zählt Zeilen ohne Tags.
- **Bearbeiten im Blatt** (nur Seite „Vorlagen“, Ansicht Vorschau): Klick auf einen Text im Blatt macht ihn direkt
  bearbeitbar (Akzent-Umriss, heller Akzent-Hintergrund), darüber schwebt eine kleine Leiste „F · K · U“ (Tooltips
  „Fett · ⌘B“, „Kursiv · ⌘I“, „Unterstrichen · ⌘U“, aktiver Stil markiert). Platzhalter erscheinen als kleine, nicht
  bearbeitbare Chips in Monospace und werden als Ganzes gelöscht; getipptes `{kunde}` wird zum Chip. Esc oder ein Klick
  daneben beendet; Enter = neue Zeile (mehrzeilige Felder) bzw. fertig (einzeilige). Einfügen nur als reiner Text.
  Eigener Rückgängig-Verlauf im Feld (⌘Z/⌘⇧Z); die Kurzbefehle des Editors greifen nur dort, ⌘K und ⌘N bleiben.
  Gespeichert wird automatisch wie jede Einstellung (Protokoll).
- **Einstellungen links:** dieselbe Eingabe mit fester Leiste über dem Feld; die Platzhalter-Chips darunter fügen an der
  Schreibmarke ein.

**Seite „Vorlagen“** (siehe Prototyp `#/vorlagen`):
- Art-Umschalter Quittung · Rechnung · Angebot · Eigenbeleg; ohne `?art=` startet die Seite mit der Quittung (danach
  die zuletzt gewählte Art).
- **Links:** Bausteinliste mit Griff zum Ziehen, Augen-Symbol (ausblenden), × (entfernen) und „+ Baustein hinzufügen“
  (Palette mit allen passenden Bausteinen). Darunter die Einstellungen des gewählten Bausteins mit Platzhalter-Chips zum
  Einfügen und Formatierung (siehe oben).
  Bausteine, ohne die eine Pflichtangabe fehlen würde, tragen den Hinweis **„Pflichtangabe“** (Tooltip bzw. in der
  Einstellungskarte: welche Angabe sie drucken). Das ist nur ein Hinweis – jeder Baustein lässt sich ausblenden und
  entfernen; was dann fehlt, zeigt der Pflichtangaben-Check.
  Darunter der **Pflichtangaben-Check** (§ 34a UStDV): Entfernt man z. B. den § 19-Hinweis, wird das sofort rot markiert.
- **Rechts:** Live-Vorschau auf Papier. Klick auf einen Bereich im Blatt wählt den Baustein aus, Klick auf einen Text
  bearbeitet ihn direkt (siehe Formatierung). Vorschau als Blanko-Formular (Standard), mit Beispieldaten oder mit einem
  echten Beleg (siehe unten). Knopf „PDF“.
- **Blanko-Formular zum Ausfüllen von Hand** (alle vier Arten): Umschalter „Blanko · Beispiel · Letzter Beleg“
  über der Vorschau (immer da, „Letzter Beleg“ nur, wenn es einen gibt). Die Seite startet immer mit **Blanko**;
  „Beispiel“ (Musterdaten zum Anschauen) wird nicht gemerkt, „Letzter Beleg“ je Art schon (`kladdy.vorlagen.v1`).
  Gedacht zum Ausdrucken und Ausfüllen mit dem Stift.
  - **Gedruckt wie immer:** alles aus den Firmendaten (Firmenkopf, Kopf mit Logo, Absenderzeile, Fußzeile, Steuernummer,
    Inhaber, Anschrift), Titel, Steuerhinweis (§ 19), Freitexte und die Standardtexte der Art (`{schlusstext}` =
    § 14b-Hinweis). `{art}` bleibt „Quittung“, „Rechnung“ usw.
  - **Schreiblinien statt Werten:** Quittungsangaben „Kacheln“ = Bezeichnung, darunter eine Linie über die Breite der
    Kachel bzw. Zeile (7 mm hoch, Betrag mit „€“ dahinter); „Formular“ = „Datum: ___ | Nr.: ___“, „Erhalten von: ___“
    usw., Linie bis zum Zeilenende. Zahlungsart: alle Kästchen leer (Kacheln: kleiner, darf umbrechen). Die Schalter der
    Quittungsangaben gelten weiter. Eigenbeleg-Angaben ebenso (Grund als Linie, ohne „Gebucht als“). Anschrift &
    Belegdaten: drei Linien für den Empfänger, rechts kurze Linien; Positionen: vier leere Zeilen; Gesamtbetrag und
    Betrag in Worten: Linie; Zahlung (Rechnung): Bankverbindung gedruckt, Betrag und Verwendungszweck als kurze Linie,
    kein GiroCode. Platzhalter mit Werten des Belegs (`{kunde}`, `{nr}`, `{datum}`, `{leistungsdatum}`,
    `{faellig}`, `{summe}`, `{betrag_worte}`, `{betreff}`, `{zahlungsziel}`) werden eine kurze Linie (30 mm), z. B.
    „Nr. ___“ im Titel; eine Firmenkopf-Zeile mit so einem Platzhalter bleibt stehen.
  - **Unterschrift:** „Ort, Datum“ bleibt leer (auch mit „vorausfüllen“), die Linien bleiben.
  - **Kein Beleg:** kein Wasserzeichen, kein „Entwurf“, keine Nummer, nichts gespeichert oder abgelegt (GoBD: Nummern
    erst beim Ausstellen). PDF heißt `Kladdy-Blanko-<Art>.pdf`. Unter der Vorschau ein Hinweis je Art: Quittung von
    Hand trotzdem buchen (Buchungsnummer ins Feld „Buchungs-Nr.“; eine eigene Nummer des Zettels als Beleg-Nr. oder beim
    späteren Ausstellen als „Eigene Nummer“, §6.6); Eigenbeleg mit eigener Nummer und Ausgabe buchen oder gleich
    „Eigenbeleg ausstellen“; Rechnung und Angebot mit Nummer über den Knopf „Rechnung ausstellen“ bzw. „Angebot
    schreiben“ oben (§6.7), mit dieser Vorlage.
  - **Pflichtangaben-Check:** prüft weiter, ob die Vorlage jede Angabe druckt, und die Firmendaten; Werte des Belegs
    gelten als offen („wird von Hand eingetragen“, Nummer „von Hand fortlaufend eintragen“, Kunde „Anschrift Pflicht
    über 250 €“). Fußzeile „Geprüft für die Blanko-Vorlage (Werte werden von Hand eingetragen)“.
  - **Technik:** `BelegDokument.blanko` (nie gespeichert), gebaut von `blankobeleg` (`src/lib/vorlagen/beispiel.ts`);
    Vorschau über `luecken(doc)` (`dokument.ts`) und `ersetzteZeilen(…, luecken)`, PDF über
    `mainTex(art, bausteine, akzent, { blanko: true })` mit `\KLuecke` (kurze Linie) und `\KSchreib[…]` (Linie bis zum
    Zeilenende) in main.tex; daten.tex wie immer (Firmendaten).
- Die erste Änderung an einem Design legt automatisch eine **eigene Kopie** an. „Zurücksetzen“ stellt das Design
  wieder her (mit Rückgängig). Gespeichert wird automatisch.
- **Experten-Ansicht „LaTeX“** (nur lesen): zeigt den automatisch erzeugten LaTeX-Code.

**Erzeugung des PDFs:** Jeder Baustein hat zwei Darstellungen, die gleich aussehen müssen:
1. **HTML** für die Live-Vorschau (schnell, ohne Kompilieren),
2. **LaTeX-Schnipsel** für das echte PDF.
Die App setzt aus den Schnipseln `main.tex` zusammen. Die Präambel richtet sich nach der Art: A4 hochkant bzw. A5 quer.
Danach geht es wie unten weiter mit `daten.tex` + Tectonic. Beispiel für das Ergebnis: §7.5/§7.6. Vorschau und PDF
regelmäßig vergleichen (Test: dieselbe Rechnung als HTML-Screenshot und als PDF-Rendering nebeneinander).

### 7.1 Prinzip: erzeugte Vorlage + erzeugte Datendatei
> **Ersetzt durch Typst (Entscheidung vom 30.11.2026):** §7.1 bis §7.6 beschreiben den früheren LaTeX-Satz mit
> Tectonic. Er ist seit Phase 3 des Umstiegs entfernt (§7.10); gesetzt wird mit Typst (§7.7). Die Abschnitte bleiben
> als Verlauf und als Beschreibung der alten Vorlagen und Schnappschüsse der Version 1 (deren Inhalt `ausBausteinen`
> für Typst übersetzt).

Die App schreibt bei jedem Erzeugen in einen temporären Ordner:
- `main.tex` = **aus den Bausteinen erzeugt** (§7.0)
- `daten.tex` = **von der App erzeugt**, definiert alle Werte als LaTeX-Makros (`\Nummer`, `\KundeName`, `\Positionen` …)
- Assets (`logo.png`, `unterschrift.png`, `girocode.png`)

`main.tex` bindet `\input{daten.tex}` ein. **Vorteil:** Werte und Layout bleiben getrennt, und jede Vorlage lässt sich
mit Beispieldaten erzeugen.

**Alle Werte werden LaTeX-escaped** (`lib/latex/escape.ts`):
`\ → \textbackslash{}`, `& % $ # _ { }` → mit `\` davor, `~ → \textasciitilde{}`, `^ → \textasciicircum{}`,
Zeilenumbrüche in Adressen ⇒ `\\`. Beträge werden in der App fertig formatiert (`1.234,50\,€`).
Unbedingt mit Tests absichern (Kundenname „Müller & Söhne 100%“ muss kompilieren).

### 7.2 Kompilieren (Rust-Command `compile_latex`)
- Temp-Ordner anlegen, Dateien schreiben, `tectonic -X compile main.tex --untrusted` ausführen (Timeout 60 s, kein Shell-Escape).
- Rückgabe: PDF-Bytes **oder** Fehlerliste aus dem Log. Muster `main.tex:12:` bzw. `! Undefined control sequence` ⇒ Zeile + Meldung.
- Erster Lauf lädt Pakete aus dem Netz (dauert etwas). Danach offline aus dem Cache. In der UI beim ersten Mal erklären.
- Kompilieren nicht parallel: laufenden Auftrag abbrechen, wenn ein neuer kommt.

### 7.3 Optional später: freier LaTeX-Modus
Für Fortgeschrittene könnte man eine Vorlage in „freies LaTeX“ umwandeln: CodeMirror 6 mit LaTeX-Hervorhebung,
Autovervollständigung der Makros aus `daten.tex`, Fehler an der richtigen Zeile und pdf.js-Vorschau. Das ist **nicht**
Teil des ersten Ausbaus. Im Baukasten schreibt der Nutzer kein LaTeX, darum ist jeder Kompilierfehler ein Fehler der App:
den Baustein und die Meldung anzeigen und protokollieren.

### 7.4 Makros, die `daten.tex` immer definiert (leer, wenn nicht vorhanden)

`\Belegart` `\Nummer` `\Datum` `\Leistungsdatum` `\Faellig` ·
`\Firma` `\FirmaInhaber` `\FirmaStrasse` `\FirmaOrt` `\FirmaEmail` `\FirmaTelefon` `\FirmaWeb` `\Steuernummer` `\Bank` `\IBAN` `\BIC` `\LogoDatei` ·
`\KundeName` `\KundeZusatz` `\KundeStrasse` `\KundeOrt` `\Kundennummer` ·
`\Betreff` `\Einleitung` `\Positionen` `\Gesamt` `\BetragInWorten` `\Zahlungsart` `\Steuerhinweis` `\Zahlungshinweis`
`\Schlusstext` `\Gruss` · `\ZahlungswegKurz` (gedruckter Zahlungsweg als Schlüssel `bar`/`bank`/`paypal` für die
Ankreuzfelder der Quittungsangaben im Stil „Formular“, quittiert vor gewählt)

`\Positionen` enthält eine Folge von `\Position{Nr}{Beschreibung}{Menge}{Einheit}{Einzelpreis}{Gesamt}`.
**Wie** eine Position aussieht, legt die Vorlage selbst fest.

Beispiel einer erzeugten `daten.tex`:
```latex
% automatisch erzeugt – nicht bearbeiten
\newcommand{\Belegart}{Rechnung}
\newcommand{\Nummer}{RE-2026-014}
\newcommand{\Datum}{09.10.2026}
\newcommand{\Leistungsdatum}{01.10.–07.10.2026}
\newcommand{\Faellig}{23.10.2026}
\newcommand{\Firma}{Mustermann Haus- \& Gartenservice}
\newcommand{\FirmaInhaber}{Max Mustermann}
\newcommand{\FirmaStrasse}{Lindenweg 12}
\newcommand{\FirmaOrt}{12345 Musterstadt}
\newcommand{\FirmaEmail}{hallo@mustermann-service.de}
\newcommand{\FirmaTelefon}{0123 456789}
\newcommand{\FirmaWeb}{mustermann-service.de}
\newcommand{\Steuernummer}{12/345/67890}
\newcommand{\Bank}{Musterbank}
\newcommand{\IBAN}{DE89 3704 0044 0532 0130 00}
\newcommand{\BIC}{COBADEFFXXX}
\newcommand{\LogoDatei}{logo.png}
\newcommand{\KundeName}{Hausverwaltung Kaiser}
\newcommand{\KundeZusatz}{z.\,Hd. Frau Kaiser}
\newcommand{\KundeStrasse}{Seeufer 5}
\newcommand{\KundeOrt}{12390 Seehausen}
\newcommand{\Kundennummer}{K-0007}
\newcommand{\Betreff}{Gartenpflege Oktober}
\newcommand{\Einleitung}{vielen Dank für Ihren Auftrag. Ich berechne Ihnen folgende Leistungen:}
\newcommand{\Positionen}{%
  \Position{1}{Heckenschnitt \& Rasenpflege}{3}{Std.}{45,00\,€}{135,00\,€}%
  \Position{2}{Grünschnitt-Entsorgung}{1}{pausch.}{18,00\,€}{18,00\,€}%
}
\newcommand{\Gesamt}{153,00\,€}
\newcommand{\BetragInWorten}{einhundertdreiundfünfzig Euro}
\newcommand{\Zahlungsart}{Überweisung}
\newcommand{\Steuerhinweis}{Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung gemäß § 19 UStG.}
\newcommand{\Zahlungshinweis}{Bitte überweisen Sie den Betrag bis zum 23.10.2026 unter Angabe der Rechnungsnummer.}
\newcommand{\Schlusstext}{}
\newcommand{\Gruss}{Mit freundlichen Grüßen\\Max Mustermann}
```

### 7.5 Mitgelieferte Vorlage: Rechnung (Kleinunternehmer)

Farben passend zum App-Akzent. Die App ersetzt beim Anlegen `6366F1` durch die aktuelle Akzentfarbe.
(Die Vorlage wurde noch nicht kompiliert. In Phase 3 einmal mit Tectonic testen und Fehler beheben.)

```latex
% Kladdy – Rechnung (Kleinunternehmer)
\documentclass[11pt]{article}
\usepackage[a4paper, top=18mm, bottom=32mm, left=22mm, right=20mm, footskip=14mm]{geometry}
\usepackage{fontspec}
\IfFontExistsTF{Helvetica Neue}{\setmainfont{Helvetica Neue}}{}
\usepackage[ngerman]{babel}
\usepackage{xcolor, graphicx, tabularx, booktabs, array, etoolbox, fancyhdr}
\definecolor{akzent}{HTML}{6366F1}
\definecolor{grau}{HTML}{6B7280}
\setlength{\parindent}{0pt}

\input{daten.tex}

% So sieht eine Position aus (Pos | Beschreibung | Menge | Einzelpreis | Gesamt)
\newcommand{\Position}[6]{#1 & #2 & #3~#4 & #5 & #6 \\}

\pagestyle{fancy}
\fancyhf{}
\renewcommand{\headrulewidth}{0pt}
\fancyfoot[C]{\footnotesize\color{grau}%
  \begin{tabularx}{\textwidth}{@{}XXX@{}}
    \Firma \newline \FirmaStrasse \newline \FirmaOrt &
    \FirmaEmail \newline \FirmaTelefon \newline Steuernr.: \Steuernummer &
    \Bank \newline IBAN: \IBAN \newline BIC: \BIC
  \end{tabularx}}

\begin{document}

% Kopf
\begin{minipage}[t]{0.6\textwidth}\vspace{0pt}
  {\Large\bfseries\color{akzent}\Firma}\par
  {\small\color{grau}\FirmaInhaber}
\end{minipage}\hfill
\begin{minipage}[t]{0.35\textwidth}\vspace{0pt}\raggedleft
  \ifdefempty{\LogoDatei}{}{\includegraphics[height=16mm]{\LogoDatei}}
\end{minipage}

\vspace{16mm}

% Absenderzeile + Anschrift | Belegdaten
\begin{minipage}[t]{0.55\textwidth}\vspace{0pt}
  {\scriptsize\color{grau}\Firma{} · \FirmaStrasse{} · \FirmaOrt}\par\smallskip
  \KundeName\par
  \ifdefempty{\KundeZusatz}{}{\KundeZusatz\par}
  \KundeStrasse\par
  \KundeOrt
\end{minipage}\hfill
\begin{minipage}[t]{0.38\textwidth}\vspace{0pt}\small
  \begin{tabular}{@{}l r@{}}
    \textcolor{grau}{\Belegart{}-Nr.} & \textbf{\Nummer} \\
    \textcolor{grau}{Datum}           & \Datum \\
    \textcolor{grau}{Leistungsdatum}  & \Leistungsdatum \\
    \textcolor{grau}{Kunden-Nr.}      & \Kundennummer \\
  \end{tabular}
\end{minipage}

\vspace{14mm}
{\LARGE\bfseries \Belegart{} \Nummer}\par\medskip
\ifdefempty{\Betreff}{}{\textbf{\Betreff}\par\medskip}
Guten Tag,\par\smallskip
\Einleitung\par

\vspace{6mm}
{\renewcommand{\arraystretch}{1.35}
\begin{tabularx}{\textwidth}{@{}r X r r r@{}}
  \toprule
  \textcolor{grau}{\small Pos.} & \textcolor{grau}{\small Beschreibung} & \textcolor{grau}{\small Menge} &
  \textcolor{grau}{\small Einzelpreis} & \textcolor{grau}{\small Gesamt} \\
  \midrule
  \Positionen
  \midrule
  \multicolumn{4}{@{}l}{\textbf{Gesamtbetrag}} & \textbf{\textcolor{akzent}{\Gesamt}} \\
  \bottomrule
\end{tabularx}}

\vspace{6mm}
\Steuerhinweis\par\medskip
\Zahlungshinweis\par\medskip
\ifdefempty{\Schlusstext}{}{\Schlusstext\par\medskip}
\bigskip
\Gruss

\end{document}
```

### 7.6 Mitgelieferte Vorlage: Quittung (A5 quer)

```latex
% Kladdy – Quittung
\documentclass[11pt]{article}
\usepackage[a5paper, landscape, margin=14mm]{geometry}
\usepackage{fontspec}
\IfFontExistsTF{Helvetica Neue}{\setmainfont{Helvetica Neue}}{}
\usepackage[ngerman]{babel}
\usepackage{xcolor, tabularx, etoolbox}
\definecolor{akzent}{HTML}{6366F1}
\definecolor{grau}{HTML}{6B7280}
\setlength{\parindent}{0pt}
\pagestyle{empty}

\input{daten.tex}
\newcommand{\Feld}[2]{{\footnotesize\color{grau}#1}\par\smallskip{\large #2}\par\medskip}

\begin{document}
{\Large\bfseries\color{akzent}Quittung}\hfill{\bfseries Nr.~\Nummer}\par\smallskip
{\color{akzent}\rule{\textwidth}{1.2pt}}\par\medskip

\begin{tabularx}{\textwidth}{@{}XXX@{}}
  \Feld{Betrag}{\textbf{\Gesamt}} & \Feld{Datum}{\Datum} & \Feld{Zahlungsart}{\Zahlungsart} \\
\end{tabularx}
\Feld{Betrag in Worten}{\BetragInWorten}
\Feld{Erhalten von}{\KundeName, \KundeStrasse, \KundeOrt}
\Feld{Für}{\Betreff}
{\small \Steuerhinweis}\par
\ifdefempty{\Schlusstext}{}{{\footnotesize\color{grau}\Schlusstext}\par}
{\footnotesize\color{grau}\Firma{} · \FirmaStrasse{} · \FirmaOrt{} · Steuernr.~\Steuernummer}

\vfill
\begin{tabularx}{\textwidth}{@{}XX@{}}
  \rule{0.9\linewidth}{0.4pt} & \rule{0.9\linewidth}{0.4pt} \\
  {\footnotesize\color{grau}Ort, Datum} & {\footnotesize\color{grau}Unterschrift \Firma} \\
\end{tabularx}
\end{document}
```

`\BetragInWorten` erzeugt die App (heute `src/lib/zahl-in-worten.ts`, im Typst-Auftrag `betrag_in_worten`; mit Tests: 0, 1, 16, 21, 100, 101, 1.000, 1.001, 153,50 €
⇒ „einhundertdreiundfünfzig Euro und fünfzig Cent“).

### 7.7 Typst-Umstieg, Phase 1 (Entscheidung vom 30.11.2026)

**Entscheidung:** Belege werden künftig mit **Typst** gesetzt, eingebunden als Rust-Bibliothek und im Prozess der App
ausgeführt. Kein Sidecar, kein Netz, keine Paket-Downloads. Phase 2 ersetzt den Baukasten (§7.0) durch **feste Designs**
mit wenigen Einstellungen (Design je Art, Logo an/aus, Akzentfarbe, Einleitung, Schlusstext, Fußzeile, GiroCode an/aus).
**Stand Phase 2b (§7.9):** Ausstellen, „PDF nachholen“, Entwürfe, Blanko-Formulare und alle Vorschauen laufen über
Typst. LaTeX/Tectonic (§7.1 bis §7.6) ist seit Phase 3 entfernt (§7.10).

**Engine** (`src-tauri/src/typst_beleg.rs`): `typst-as-lib` 0.18.0 ohne Features mit `typst`, `typst-layout`,
`typst-pdf`, `typst-svg` 0.15.1, alle **exakt** festgelegt (ein Typst-Update kann den Satz verändern; GoBD: ein Nachdruck
soll aussehen wie das Original). Eine Engine für die ganze Laufzeit (`LazyLock`), Satz in `spawn_blocking`.
Befehle: `beleg_pdf` (PDF/A-3b mit Tags, ohne Zeitstempel: gleicher Auftrag ⇒ gleiche Bytes; Dokumentdatum = Belegdatum)
und `beleg_vorschau` (eine SVG je Seite). Fehler kommen als deutscher Satz zurück. Satzzeit nach dem Aufwärmen:
deutlich unter 200 ms je Beleg (Messung: Test `satzzeit`).

**Schriften:** TeX Gyre Heros 2.004 (GUST e-foundry), vier Schnitte, per `include_bytes!` fest im Programm
(`src-tauri/schriften/`, Prüfsummen in `LIESMICH.txt`). Systemschriften werden nie gelesen, also sieht jedes PDF auf
jedem Mac gleich aus. Lizenz: GUST Font License (= LPPL 1.3c), Texte liegen daneben. **Für die Liste „Über Kladdy“ →
„Lizenzen“** (§3.2): „TeX Gyre Heros, © 2006, 2009 B. Jackowski und J. M. Nowacki (im Auftrag der TeX-Nutzergruppen),
GUST Font License, unverändert“.

**Datenvertrag** (`BelegDruck`, TS-Gegenstück `src/lib/typst/druck.ts`, Abbildung `belegDruck(doc, vorlage, optionen)`):
`version` (2, seit Phase 2a), `art`, `design` (`klassisch` je Art, `formular` nur Quittung), `entwurf`, `storniert`,
`gestaltung` {`akzent` '#rrggbb' (schon abgedunkelt wie §7.5), `logo`, `girocode_mm` (18 bis 45), `fusszeile`},
`abschnitte` (geordnet, Texte schon aufgelöst, §7.8) und `dokument` mit **fertig formatierten Texten** (de-DE, echtes Minus, IBAN in
Vierergruppen): Titel, Nummer und Beschriftung, Datum (`datum` und `datum_iso`), Leistung, Fälligkeit, Betreff, `storno`,
Firma, Kunde (Schnappschuss, `anzeige` „Barverkauf“), Positionen (Menge, Einheit, Einzelpreis, Gesamt, `ust`), Summen
(`zeilen` für Netto/USt, `gesamt`), Betrag in Worten, Steuerhinweis, Zahlung (`quittiert`, `verwendungszweck`),
Zahlungsweg, Quittung (`fuer`, `buchung_nr`), Eigenbeleg (`untertitel`, `grund`, `gebucht_als`), Unterschrift
(`ort_datum`). Dazu als Bytes: `logo` (PNG/JPEG) und `girocode` (PNG aus `girocodePng`). Geld wird nur im Frontend in
Cent gerechnet; die Vorlagen rechnen und formatieren nichts. Rust lehnt unbekannte Felder ab, prüft Art, Design,
Farbe, Datum, Zahlungsweg, Größen (höchstens 500 Positionen, 5.000 Zeichen je Text, Logo 5 MB) und Bildformate und
entfernt Steuerzeichen. Ein gemeinsamer Beispielauftrag (`src-tauri/src/typst_beleg/beispiel-auftrag.json`) wird von
Vitest (gleich `belegDruck`) und cargo test (setzt ihn) geprüft.

**Kein Escaping, sondern Trennung:** Die Vorlagen (`src-tauri/typst/*.typ`, per `include_str!` fest im Programm) enthalten
keine Belegdaten und werden nie aus Nutzerwerten zusammengesetzt. Der Auftrag kommt als JSON-Bytes in `sys.inputs.daten`
und wird mit `json(...)` gelesen; jeder Wert wird nur als Text gesetzt (`txt` in `kladdy.typ`), nie als Markup oder Code.
Werte wie `#panic("x")`, `]`, `$`, `\`, `@ref`, `<label>`, `*`, `_`, Backticks oder „Müller & Söhne 100%“ erscheinen
wörtlich (Tests `feindliche_werte_werden_woertlich_gedruckt`). Sehr lange Wörter bekommen alle 24 Zeichen eine
unsichtbare Umbruchstelle. **Regel: nie einen Nutzerwert in eine `.typ`-Quelle schreiben, nie `eval`.**

**Designs:** `klassisch-a4.typ` (Rechnung, Angebot: Fensteranschrift DIN 5008, Belegdaten, Titel, Einleitung,
Positionen mit wiederholtem Tabellenkopf, Summe, Steuerhinweis, Zahlung mit GiroCode, Schlusstext, Fußzeile auf jeder
Seite, „Seite x von y“ ab zwei Seiten), `klassisch-a5.typ` (Quittung und Eigenbeleg, A5 quer wie bisher, Logo vor dem
Titel), `formular.typ` (Quittung als Quittungsblock mit gestricheltem Rahmen). Akzentfarbe, Wasserzeichen ENTWURF bzw.
STORNIERT und Logo wie bisher.

Tests: `cargo test typst_beleg` (jede Art × Design, Kleinunternehmer/Regelbesteuerung, mit/ohne Logo und GiroCode,
Entwurf/ausgestellt, 1 und 60 Positionen, Seitenzahlen, Texte, nur Heros, keine fehlenden Zeichen, feindliche Werte,
Fehler), `src/lib/typst/druck.test.ts`. Muster-PDFs: `KLADDY_TYPST_MUSTER=<ordner> cargo test muster_pdfs -- --ignored`.

### 7.8 Typst-Umstieg, Phase 2a: Abschnitte statt Bausteine (Entscheidung vom 30.11.2026)

**Entscheidungen:** (1) Feste Designs: Rechnung und Angebot `klassisch`, Quittung `klassisch` und `formular`,
Eigenbeleg `klassisch`. (2) Statt des Bausteinkastens ein einfacher Baukasten aus **geordneten Abschnitten**, die man
ein- und ausschaltet und umsortiert; Pflichtabschnitte sind je Art gesperrt. Je Vorlage dazu: Design, Akzentfarbe
(optional, sonst die der App), Logo an/aus, eigene Zeile in der Fußzeile. (3) Bestehende Vorlagen bleiben:
`bloecke_json` wird nie gelöscht oder überschrieben, sondern beim Lesen übersetzt; das neue Modell steht in der neuen
Spalte `vorlagen.abschnitte_json` (Migration 0014). (4) Ausgestellte Belege ändern sich nie: Neue Belege frieren
Schnappschuss Version 2 ein, „PDF nachholen“ für ältere Belege (Version 1) übersetzt deren Bausteine beim Lesen.

**Modell** (`src/lib/vorlagen/abschnitte.ts`, Tests `abschnitte.test.ts`):
`BelegVorlage` = { `version` 1, `design`, `gestaltung` { `akzent` '#rrggbb' | null, `logo`, `fusszeile` },
`abschnitte`: `Abschnitt[]` }, `Abschnitt` = { `typ`, `an`, `text`? (Markup mit Platzhaltern und `<b>`, `<i>`, `<u>`),
`girocode`? (nur Zahlung) }. Typen: `betreff`, `einleitung`, `quittungsangaben` (nur Quittung), `eigenbelegangaben`
(nur Eigenbeleg), `positionen`, `summe`, `betrag_in_worten`, `zahlung` (nur Rechnung, nie auf dem Storno),
`freitext` (als einziger mehrfach, höchstens 20), `schlusstext`, `gruss`, `unterschrift`, `datenschutz` (nicht auf dem
Eigenbeleg). `normalisieren` bringt jede Liste in die gültige Form (Unbekanntes weg, jeder Typ außer Freitext genau
einmal, Pflicht an, Fehlendes nach fester Reihenfolge ergänzt); `vorlagePruefen` prüft vor dem Speichern (höchstens
40 Abschnitte, 5.000 Zeichen je Text, Fußzeile 300 Zeichen, Farbe #rrggbb).

**Gesperrte Pflichtabschnitte** (`PFLICHT_ABSCHNITTE`, in Rust `pflicht_abschnitte`, fehlende hängt Rust an):

| Art | Pflicht |
|---|---|
| Rechnung | Positionen, Gesamtbetrag |
| Angebot | Positionen, Gesamtbetrag |
| Quittung | Quittungsangaben |
| Eigenbeleg | Eigenbeleg-Angaben, Unterschrift |

Nummer, Datum, Steuernummer, § 19-Hinweis bzw. Steuerangaben, Aussteller und Empfänger druckt der Rahmen des Designs
immer; sie sind keine Abschnitte.

**Übersetzung alter Vorlagen** (`ausBausteinen(art, bausteine)`, reine Funktion, beim Lesen; Reihenfolge bleibt,
ausgeblendete Bausteine werden `an: false`):

| Alter Baustein | Neues Modell |
|---|---|
| `kopf`, `firmenblock` (mit Logo) | Design-Rahmen; Logo ⇒ Gestaltung „Logo an“ |
| `rahmen` + Firmenkopf in Versalien (Quittung) | Design `formular` |
| `absenderzeile`, `anschrift_meta`, `titel`, `steuerhinweis`, `fusszeile` | Design-Rahmen (entfällt als Abschnitt) |
| `trennlinie`, `abstand` | entfällt (Abstände und Linien setzt das Design) |
| `betreff` | Betreff (Text bleibt) |
| `text` mit `{einleitung}` (erster) | Einleitung |
| `text` mit `{schlusstext}` (erster) | Schlusstext |
| übriger `text` | Freitext (Text bleibt, auch leer) |
| `positionen`, `summe` | Positionen, Gesamtbetrag |
| `betrag_worte` | Betrag in Worten |
| `zahlung` | Zahlung & GiroCode (Text; GiroCode = `qr`) |
| `quittung_felder`, `eigenbeleg_felder` | Quittungs- bzw. Eigenbeleg-Angaben; „Betrag in Worten“ darin ⇒ eigener Abschnitt direkt dahinter |
| `gruss`, `datenschutz`, `unterschrift` | gleichnamiger Abschnitt (Text bleibt) |
| Unbekanntes | entfällt (in `bloecke_json` bleibt es) |

Einstellungen, die nur das Aussehen eines Bausteins betrafen (Größen, Linien, Spalten, Beschriftungen, Stil),
entfallen. `druckBausteine(art, vorlage)` beschreibt umgekehrt, was ein Design mit seinen Abschnitten druckt, als
Bausteine: Damit laufen Pflichtangaben-Check (`pflicht.ts`), GiroCode- und Bankhinweise unverändert gegen das, was
wirklich gedruckt wird.

**Datenbank:** Migration **0014** `vorlagen_abschnitte`: `ALTER TABLE vorlagen ADD COLUMN abschnitte_json TEXT`
(nullable, sonst nichts). NULL = noch kein neues Modell ⇒ Übersetzung von `bloecke_json`. Geschrieben nur über
`speichereVorlageAbschnitte` (normalisiert, geprüft, protokolliert, `bloecke_json` unberührt). Tests:
`migration_0014_nur_neue_spalte` (alle Werte gleich, genau eine neue Spalte, alle NULL, `bloecke_json` unverändert,
GoBD-Sperren greifen weiter, Integrität sauber) und die Fixture-Leiter `fixtures_ueberleben_alle_migrationen` mit
der neuen Fixture `kladdy-v0013` (eigene Vorlagen „Quittungsblock“ und „Rechnung mit Gruß“ als aktive, Belege mit
Schnappschuss Version 1, doppelte und leere Nummer, Entwurf).

**Schnappschuss** (`rechnungen.snapshot_json`, geschrieben von `rechnungen.rs` beim Ausstellen):

- Version 2 (neu): `{ "version": 2, "design", "gestaltung", "abschnitte", "dokument" }`. Das Frontend schickt in
  `AusstellenEingabe.vorlage` die Vorlage wie gedruckt; Rust prüft, dass `design` ein Text, `gestaltung` ein Objekt und
  `abschnitte` eine Liste mit `typ` je Eintrag ist, und friert sie ein. Texte bleiben mit Platzhaltern, aufgelöst wird
  aus dem eingefrorenen `dokument` (wie bisher bei den Bausteinen). Die App-Akzentfarbe beim Ausstellen steht wie
  bisher in `dokument.akzent`.
- Version 1 (ältere Belege): `{ "version": 1, "dokument", "bausteine" }`, bleibt unverändert; `schnappschussLesen`
  übersetzt die Bausteine mit `ausBausteinen`.
- `AusstellenEingabe` nimmt genau eins von `vorlage` und `bausteine` (sonst Fehler). Der Storno kopiert den Schnappschuss
  des Originals samt Version und ändert nur `dokument`.

**Satz:** `druckAbschnitte` löst die Texte im Frontend auf (Platzhalter, „ bis zum {faellig}“ entfällt ohne
Fälligkeit, leere Texte fallen weg) und schickt sie als Läufe { `text`, `fett`, `kursiv`, `unterstrichen`, `entwurf` }.
Rust prüft streng (unbekannte oder für die Art nicht vorgesehene Abschnitte, doppelte, mehr als 60 Abschnitte oder 400
Läufe ⇒ deutscher Fehler), die Vorlagen setzen die Abschnitte in Reihenfolge (`abschnitte-fuer`, `laeufe` in
`kladdy.typ`). Ein Absturz im Satz wird abgefangen (`panic = "unwind"` im Release-Profil, `catch_unwind` in
`geschuetzt`): Die App läuft weiter, der Nutzer bekommt eine Meldung.

**Aufrufer:** Ausstellen (Beleg-Maske, Erfassen-Schublade, Beleg zu einer Buchung) schickt `vorlage`; „PDF nachholen“
und Storno-PDF setzen mit `belegPdfTypst` aus dem Schnappschuss; Entwürfe gehen über `beleg_pdf` mit `ablage` in den
Cache (nie in die Belegablage) und werden mit `pdf_oeffnen` geöffnet. Die Vorlagen-Seite setzt ihr PDF und seit
Phase 2b auch Blanko-Formulare mit Typst (§7.9).

**Live-Vorschau** (`src/components/belege/TypstVorschau.tsx`): SVG je Seite aus `beleg_vorschau`, ~150 ms nach der
letzten Änderung, als Bild (Blob-URL); veraltete Antworten fallen weg, bei einem Fehler bleibt die letzte gelungene
Vorschau stehen, darunter die Meldung. Ersetzt das HTML-Blatt in Beleg-Maske (auch für ausgestellte Belege und
„Groß ansehen“) und Erfassen-Schublade; seit Phase 2b auch auf der Vorlagen-Seite (§7.9).

Tests: `abschnitte.test.ts`, `druck.test.ts`, `muster.test.ts` (alte Vorlagen als Auftrag),
`belegpdf.test.ts`, `belegpdf-typst.test.ts`, `queries/vorlagen.test.ts`, `cargo test typst_beleg`,
`cargo test rechnungen` (`schnappschuss_vorlage_genau_eins`). Muster: `KLADDY_TYPST_MUSTER=<ordner> npx vitest run
src/lib/typst/muster.test.ts`, dann `KLADDY_TYPST_MUSTER=<ordner> cargo test muster_pdfs -- --ignored`.

### 7.9 Typst-Umstieg, Phase 2b: Abschnitte-Editor, Blanko mit Typst (Entscheidung vom 30.11.2026)

**Entscheidungen:** (1) Der Abschnitte-Editor ist der **einzige** Editor auf der Vorlagen-Seite. Alter Baustein-Editor,
HTML-Blatt mit Bearbeiten im Blatt, LaTeX-Ansicht und Tectonic-Hinweis sind von der Seite entfernt
(`BlattGross.tsx` gelöscht); die Vorschau ist `TypstVorschau`. (2) Die Designs bleiben fest; einstellbar sind nur
Abschnitte und Gestaltung. (3) Gespeichert wird nur noch `abschnitte_json` (`speichereVorlageAbschnitte`), nie
`bloecke_json`. Gelesen wird `abschnitte_json`, wenn vorhanden, sonst die Übersetzung von `bloecke_json` (§7.8).
Übersetzte Vorlagen behalten die Logo-Einstellung der Übersetzung. (4) Blanko-Formulare setzt Typst.
(5) Einmaliger Hinweis nach dem Umstieg.

**Seite** (`src/pages/Vorlagen.tsx`, Logik `src/lib/vorlagen/editor.ts`, Tests `editor.test.ts`):

- Kopf: Art-Umschalter, „Quittung ausstellen“ usw. (wie §6.7). Leiste: Auswahl der Vorlage (Designs und eigene),
  „Neue Vorlage …“ (Name, Stand der gezeigten), Umbenennen, Entfernen (archiviert, mit Rückgängig), „Diese verwenden“.
  Adresse `?art=` und `?design=` (Design-Schlüssel oder `eigen:<id>`), zuletzt gezeigte je Art im localStorage.
- Karte **Design**: Galerie der Designs der Art als kleine Typst-Bilder (erste Seite mit Beispieldaten, App-Farbe, je
  Eingabe einmal gesetzt und im Speicher gemerkt). Bei einem mitgelieferten Design zeigt ein Klick das andere Design,
  bei einer eigenen Vorlage wechselt er deren Design (Abschnitte, Texte und Gestaltung bleiben, `designWechseln`).
  Darunter **Logo drucken** (mit Hinweis, wenn kein Logo hinterlegt ist), **Eigene Akzentfarbe** (aus = App-Farbe,
  an = Farbwähler, gespeichert als #rrggbb) und **Eigene Zeile in der Fußzeile** (höchstens 300 Zeichen).
- Karte **Abschnitte**: geordnete Liste. Je Zeile Griff (Ziehen mit Zeiger-Ereignissen; mit Fokus auf dem Griff
  verschieben ↑/↓), Name mit Kurzinfo (Platzhalter als ‹Marke›), Knöpfe nach oben/unten, Schalter an/aus.
  Pflichtabschnitte (§7.8) haben statt des Schalters ein Schloss mit Begründung als Tooltip (Rechnung: § 14 Abs. 4
  UStG; Angebot: ohne Positionen und Summe kein Angebot; Quittung: Quittungsangaben; Eigenbeleg: Angaben und
  Unterschrift); verschieben geht. Klick auf die Zeile klappt sie auf: Text mit dem Format-Editor (fett, kursiv,
  unterstrichen; Betreff einzeilig) und „Daten einfügen“ (Platzhalter), bei der Zahlung der Schalter „GiroCode
  drucken“, beim Freitext „Freitext entfernen“ (mit Rückgängig an dieselbe Stelle). „Freitext hinzufügen“ setzt einen
  leeren Freitext unter den aufgeklappten bzw. hinter den letzten eingeschalteten Abschnitt (höchstens 20).
  „Zurücksetzen“ (nur eigene Vorlagen) holt die Standardabschnitte ihres Designs; Gestaltung bleibt, mit Rückgängig.
- Darunter nächste Nummer mit Link zum Nummernformat (Schublade) und der Pflichtangaben-Check (`druckBausteine`).
- Rechts: „Vorschau mit Blanko · Beispiel · Letzter Beleg“ (je Art gemerkt), Firmendaten (Schublade), „Groß ansehen“,
  „Blanko drucken“ (`Kladdy-Blanko-<Art>.pdf`) bzw. „Drucken / PDF“ (`Kladdy-Vorlage-<Art>.pdf`), beides mit Typst
  über `entwurfOeffnenAls`, nie in die Belegablage.

**Speichern:** Mitgelieferte Designs bleiben unverändert. Die erste Änderung an einem Design legt sofort eine eigene
Vorlage an (`vorlageAnlegen(art, vorlage, { aktivieren })`: Name „Meine Quittung“ usw., bei Bedarf mit Nummer; war das
Design aktiv, wird die neue Vorlage aktiv); der Editor bleibt dabei offen. Danach speichert die Seite entprellt
(600 ms, beim Verlassen sofort) mit `speichereVorlageAbschnitte`: normalisiert, geprüft, `basis` = Design, protokolliert
(nur `abschnitte_json` und `basis`). `vorlageAnlegen` schreibt `abschnitte_json` und, weil die Spalte NOT NULL ist,
in `bloecke_json` einmalig die Bausteine, die das Design druckt (`druckBausteine`); danach wird `bloecke_json` nie
wieder geschrieben. `VorlagenWahl.design` einer eigenen Vorlage ist das Design ihres Modells. Im Browser ohne
Datenbank wird nichts gespeichert.

**Hinweis nach dem Umstieg:** Gibt es mindestens eine nicht entfernte eigene Vorlage ohne `abschnitte_json`
(also nur übersetzt) und ist die Einstellung `vorlagen_umstieg_gesehen` nicht `true`, zeigt die App einmal beim Start
einen Toast „Deine Vorlagen wurden in den neuen Baukasten übernommen. Bitte einmal kurz ansehen.“ mit „Ansehen“ (öffnet
die erste betroffene Vorlage) und „Verstanden“; die Vorlagen-Seite zeigt denselben Hinweis mit den Namen als Links.
„Verstanden“ (Toast oder Seite) schreibt `vorlagen_umstieg_gesehen = true`; danach erscheint er nie wieder. Wer jede
Vorlage einmal ändert, sieht ihn auch nicht mehr (`ladeUmstiegHinweis`, `umstiegHinweisNoetig`).

**Blanko mit Typst:** `blankobeleg(art, firma, ust)` liefert das Dokument, `belegDruck` setzt daraus mit `blanko: true`
einen Auftrag ohne Werte: kein Wasserzeichen, keine Nummer, Platzhalter in Texten werden zu Schreiblinien (Lauf
`luecke: true`), Positionen als leere Zeilen, Zahlungsweg und Quittungsangaben als Ankreuzfelder und Linien, kein
GiroCode. Firmendaten, Logo, Steuerhinweis und Gestaltung druckt es wie sonst. Alle Arten und Designs.

**Satz-Details aus Phase 2b:** Auf A5 (Quittung, Eigenbeleg) steht die eigene Fußzeile im Seitenfuß. Die Unterschrift
hält mindestens 3 mm Abstand. Der Muster-Auftrag rechnet den Betrag in Worten aus der Summe.
**A5 auf eine Seite** (Entscheidung vom 01.12.2026): Eine normale Quittung (bis drei Positionen, kurzer Freitext,
Unterschrift oben oder unten, mit Logo und eigener Fußzeile) passt in beiden Designs auf eine Seite; Platz ist für
vier Positionen. Dafür ist der Satz kompakter: `klassisch` setzt die Buchungs-Nr. als vierte Kachel neben Betrag,
Datum und Zahlungsart, „Ausgestellt von“ (mit Inhaber und Steuernummer) als ein Absatz in 8 pt, Kacheln und
Abschnitte mit etwas weniger Abstand, oberer Rand 10 mm. `formular` setzt den Firmenkopf in zwei Zeilen unter dem
Namen (Inhaber und Anschrift; Steuernummer, Telefon, E-Mail), die Buchungs-Nr. rechts neben den Gesamtbetrag und
etwas weniger Abstand um die Unterschrift. Längere Quittungen laufen auf weitere Seiten mit „Seite x von y“.
Tests `quittung_a5_passt_auf_eine_seite`, `lange_quittung_auf_mehreren_seiten`.

Tests: `editor.test.ts` (umsortieren, Sperre, Texte, GiroCode, Freitexte, Design, Gestaltung, Zurücksetzen, Hinweis),
`queries/vorlagen.test.ts` (Anlegen mit Modell, Vorrang `abschnitte_json` vor `bloecke_json`, `bloecke_json` bleibt
beim Speichern unberührt, Designwechsel setzt `basis`, Hinweis), `eigene.test.ts`, `druck.test.ts` (Blanko),
`cargo test typst_beleg` (Blanko je Art und Design, Fußzeile A5, Seitenumbruch).

**Phase 3:** erledigt, siehe §7.10.

### 7.10 Typst-Umstieg, Phase 3: LaTeX und Tectonic entfernt (Entscheidung vom 30.11.2026)

**Entscheidung:** Typst ist der einzige Satz. LaTeX, Tectonic und das alte Editor-Modell sind aus App, Build und CI
entfernt. Keine Migration, keine Schemaänderung: Spalten und gespeicherte Daten bleiben, wie sie sind.

**Entfernt:**
- Build: Tectonic-Sidecar (`bundle.externalBin`, `src-tauri/binaries/`, `scripts/tectonic-holen.sh`,
  `npm run tectonic`, `beforeDevCommand`/`beforeBuildCommand` ohne Tectonic-Schritt, `.gitignore`-Einträge),
  Tectonic-Schritte in CI und Release. Das Bundle wird dadurch rund 52 MB kleiner.
- Rust: `tectonic.rs`, `latex.rs` (`compile_latex` und die `tectonic_*`-Commands). Was davon gebraucht wird, steht in
  `pdf_cache.rs`: PDF-Cache `<App-Cache>/pdf/` mit geprüften Namen, atomarem Ablegen und `pdf_oeffnen`.
  `demo.rs` setzt keinen `tectonic_pfad` mehr.
- Frontend: `src/lib/latex/` (Escaping, `daten.tex`, `main.tex`, Hervorhebung, Kompilieren), das HTML-Blatt
  `Blatt.tsx`, `baukasten.ts`, `firmenblock.ts`, Logo- und Feldhilfen nur für LaTeX/Blatt, die schwebende
  Formatleiste des Blatts (`FormatEditor` hat nur noch die feste Leiste), das GiroCode-SVG fürs Blatt,
  `VorlagenWahl.bausteine` und der `bausteine`-Weg von `AusstellenEingabe` (Rust lehnt ihn ab, `vorlage` ist Pflicht).
  `zahl-in-worten.ts` liegt jetzt unter `src/lib/`.

**Bleibt (mit Grund):**
- Bausteinmodell zum Lesen: `bausteine.ts` (Katalog, `bausteineAusJson`, `aufloesen`, `nurErlaubte`), `standard.ts`,
  `meta.ts` (Beschriftungen), `ausBausteinen` und `druckBausteine` in `abschnitte.ts`. Alte eigene Vorlagen stehen in
  `bloecke_json`, ausgestellte Belege vor Phase 2a in Schnappschüssen der Version 1; beides wird beim Lesen für Typst
  übersetzt und muss genauso nachdruckbar bleiben (GoBD). Der Pflichtangaben-Check arbeitet weiter auf
  `druckBausteine`. `EigeneVorlage.bausteine` bleibt für die Übersetzung.
- Datenbank: Spalten `bloecke_json` (NOT NULL, `vorlageAnlegen` schreibt sie einmalig) und alte Einstellung
  `tectonic_pfad` in bestehenden Datenbanken (wird nie mehr gelesen; ausgelieferte Migrationen und Fixtures bleiben).
- `qr.ts` (`qrSvg`/`qrPfad`) als getestete Bibliothek.

**Lizenzen:** Tectonic ist nicht mehr in der Liste; neu sind TeX Gyre Heros, Typst und typst-as-lib (§3.2).

Tests: `rechnungen::tests::schnappschuss_vorlage_nur_version_2` (alter Aufruf mit `bausteine` wird abgelehnt),
`storno_behaelt_schnappschuss_version_1`, `belegpdf-typst.test.ts` („Version 1“ setzt über Typst),
`pdf_cache::tests`, `lizenzen.test.ts`, Fixture-Leiter `fixtures_ueberleben_alle_migrationen`.

---


## 8. Formel-Editor für eigene Kennzahlen

**Ziel:** Kennzahlen wie in Excel selbst definieren, aber lesbar, mit deutschen Funktionsnamen und Autovervollständigung.
Jede Kennzahl wird **im gewählten Zeitraum** ausgewertet. Dadurch gibt es Vergleich und Sparkline (letzte 12 Monate) automatisch.

### 8.1 Syntax

- Zahlen: `1500`, `0,3`, `0.3`, `30 %` (= 0,3), `1.500,50` ist **nicht** erlaubt (eindeutig bleiben: kein Tausenderpunkt)
- Operatoren: `+ - * / ^`, Klammern, Vergleiche `= <> < > <= >=`
- Argumente werden mit **Semikolon** getrennt (wie im deutschen Excel)
- Benannte Filter: `kategorie: "Material"` (ID oder Name, ein Teil des Namens genügt), `kunde: "Hausverwaltung Kaiser"`,
  `zahlungsart: "bar"`, `status: "offen"`, `art: "quittung"`, `zeitraum: JAHR`
- Andere Kennzahlen: `[Gewinnmarge]` (Zyklen werden erkannt und als Fehler gemeldet)
- Eigene Variablen (Tab „Variablen“): `STUNDENSATZ = 38`, `STEUERQUOTE = 25 %`

Grammatik (für den Pratt-Parser):
```
ausdruck  := vergleich
vergleich := summe ( ("=" | "<>" | "<" | ">" | "<=" | ">=") summe )?
summe     := produkt ( ("+" | "-") produkt )*
produkt   := potenz ( ("*" | "/") potenz )*
potenz    := unaer ( "^" unaer )?
unaer     := "-" unaer | primaer ("%")?
primaer   := ZAHL | TEXT | NAME | NAME "(" argumente? ")" | "[" KENNZAHL "]" | "(" ausdruck ")"
argumente := argument ( ";" argument )*
argument  := ausdruck | NAME ":" ausdruck
```

### 8.2 Funktionen

| Gruppe | Funktionen |
|---|---|
| Daten | `EINNAHMEN(filter…)` · `AUSGABEN(filter…)` (abziehbarer Teil, ohne Privatanteil) · `AUSGABEN_BRUTTO(…)` · `GEWINN(…)` · `KU_UMSATZ(…)` · `OFFEN()` (offene Forderungen) · `ANZAHL(BUCHUNGEN \| RECHNUNGEN; filter…)` · `SUMME(BUCHUNGEN \| RECHNUNGEN; filter…)` · `DURCHSCHNITT(RECHNUNGEN; "zahlungsdauer"; filter…)` · später `KM()` (Fahrten) · `AFA()` (Anlagen) – nicht im Prototyp |
| Zeit | `VORPERIODE(ausdruck)` · `VORJAHR(ausdruck)` · `IM(zeitraum; ausdruck)` · `LETZTE_TAGE(n)` · `TAGE()` · `MONATE()` (im Zeitraum) · `MONATE_VERGANGEN()` · `HEUTE()` · Konstanten `MONAT`, `QUARTAL`, `JAHR`, `YTD`, `VORMONAT`, `VORJAHR_GESAMT` |
| Logik | `WENN(bedingung; dann; sonst)` · `UND` · `ODER` · `NICHT` |
| Mathe | `MIN` · `MAX` · `ABS` · `RUNDEN(x; stellen)` · `WURZEL` · `TEILEN(a; b; ersatz)` (Division durch 0 ⇒ Ersatzwert) |
| Parameter | `PARAM("ku_grenze_laufend")` liest Steuer-Kennwerte des Jahres |

Division durch 0 ergibt **„—“** statt eines Fehlers (bzw. den Ersatzwert bei `TEILEN`).

### 8.3 Vorinstallierte Beispiel-Kennzahlen

Wie im Prototyp (`prototyp/js/data.js → KENNZAHLEN`); ★ = im Überblick angeheftet.

| Name | Formel | Format |
|---|---|---|
| Überschuss | `EINNAHMEN() - AUSGABEN()` | € |
| Gewinnmarge ★ | `TEILEN(GEWINN(); EINNAHMEN(); 0)` | % (Ampel: ≥ 30 % grün, ≥ 10 % gelb) |
| Steuerrücklage ★ | `MAX(0; GEWINN(zeitraum: YTD)) * STEUERQUOTE` | € |
| Hochrechnung Jahresumsatz ★ | `TEILEN(KU_UMSATZ(zeitraum: YTD); MONATE_VERGANGEN(); 0) * 12` | € |
| KU-Spielraum bis 25.000 € | `PARAM("ku_grenze_vorjahr") - KU_UMSATZ(zeitraum: JAHR)` | € (Ampel: ≥ 5.000 grün, ≥ 2.000 gelb) – so viel Umsatz geht dieses Jahr noch, damit die Regelung auch nächstes Jahr gilt |
| Ø Auftragswert | `TEILEN(SUMME(RECHNUNGEN; status: "bezahlt"); ANZAHL(RECHNUNGEN; status: "bezahlt"); 0)` | € |
| Anzahl Aufträge | `ANZAHL(RECHNUNGEN)` | Zahl |
| Kosten pro Monat | `TEILEN(AUSGABEN(); MONATE(); 0)` | € |
| Spritkosten pro Monat | `TEILEN(AUSGABEN(kategorie: "Sprit"); MONATE(); 0)` | € |
| Produktkostenquote | `TEILEN(AUSGABEN(kategorie: "Produkte"); EINNAHMEN(); 0)` | % (Ampel umgekehrt: ≤ 15 % grün, ≤ 25 % gelb) |
| Anteil Barumsatz | `TEILEN(EINNAHMEN(zahlungsart: "bar"); EINNAHMEN(); 0)` | % |
| Umsatzwachstum | `TEILEN(EINNAHMEN(); VORJAHR(EINNAHMEN()); 0) - 1` | % |

Weitere fertige Ideen zum Hinzufügen (im Prototyp unter „Ideen“), u. a. Ø Zahlungsdauer
(`DURCHSCHNITT(RECHNUNGEN; "zahlungsdauer"; status: "bezahlt")`, Tage), Effektiver Stundenlohn
(`TEILEN(GEWINN(zeitraum: JAHR); STUNDEN; 0)` mit Variable `STUNDEN`), Gewinn pro Monat, Ausgabenquote, Anteil PayPal.
Vorbelegte Variablen: `STEUERQUOTE = 25 %`, `STUNDENSATZ = 38`, `STUNDEN = 720`.

### 8.4 Oberfläche „Kennzahlen“

- **Links:** Liste aller Kennzahlen als kleine KPI-Kacheln (Wert, Vergleich, Sparkline). Per Drag & Drop sortierbar.
  Stern = „im Überblick anheften“ (Auswertung → Überblick, „Meine Kennzahlen“).
- **Rechts: Editor** für die ausgewählte Kennzahl:
  - Name, Beschreibung (erscheint als (?)-Tooltip an der Kachel, wie die `.q`-Buttons in PowerAnalytic)
  - **Formelfeld** (CodeMirror, einzeilig/mehrzeilig) mit Hervorhebung (Funktionen in Akzentfarbe, Texte, Zahlen),
    **Autovervollständigung** (Funktionen mit Signatur, Kategorien, Kunden, Variablen, Kennzahlen) und Parameterhilfe beim Tippen
  - **Live-Ergebnis** direkt darunter: großer Wert + „im Zeitraum Okt 2026“ + Vergleich + Sparkline
  - **Fehler** verständlich und mit Position: *„Unbekannte Funktion EINAHMEN – meintest du EINNAHMEN?“* (Levenshtein-Vorschlag)
  - Format (€, %, Zahl, Tage), Nachkommastellen, Ampel-Schwellen, Vergleich (keiner/Vorperiode/Vorjahr), fester Zeitraum (optional)
  - **„Erklären“-Ansicht:** zeigt den Rechenweg mit Zwischenwerten (Baumansicht des AST). Sehr hilfreich zum Prüfen
- **Tab „Variablen“:** einfache Tabelle Name/Wert/Beschreibung. **Tab „Funktionen“:** Nachschlagewerk aller Funktionen mit
  Beispiel. Dazu fertige **Ideen** zum Hinzufügen per Klick (§8.3).
- Bearbeitet wird immer ein Entwurf; erst „Speichern“ (⌘S) übernimmt die Änderung.

### 8.5 Technik
- Lexer → Pratt-Parser → AST (zwischengespeichert pro Formel) → Auswerter mit Kontext `{ von, bis, daten, variablen, kennzahlen }`.
- Daten für das gewählte Jahr **plus Vorjahr** einmal in den Speicher laden und dort filtern. Die Datenmengen sind klein, das ist schnell genug für Live-Vorschau und Sparklines.
- **Kein `eval`/`new Function`.**
- Umfangreiche Vitest-Tests: Operator-Rangfolge, Dezimalkomma, Prozent, Filter, Zeitverschiebung, Zyklen, Fehlermeldungen mit Position.

---

## 9. Design-System (aus PowerAnalytic übernommen)

**Stil in einem Satz:** „Ruhiges Glas-Terminal“: dunkle (oder helle), leicht eingefärbte Flächen, feine Linien, viel Luft,
eine einzige Akzentfarbe mit Verlauf, sanfte Glas-Unschärfe und weiche, federnde Animationen.
Die Daten stehen im Vordergrund, Deko bleibt im Hintergrund. Standard: **Dunkel, Theme Indigo**.

### 9.1 Tokens (1:1 übernehmen → `src/styles/tokens.css`)

```css
:root {
  --accent: #6366f1;
  --on-accent: #fff;                                   /* per JS: Luminanz(accent) > 0.45 ? '#111114' : '#fff' */
  --accent-2: color-mix(in oklab, var(--accent), #ec4899 40%);   /* Fallback */
  --accent-2: oklch(from var(--accent) l c calc(h + 50));
  --accent-soft: color-mix(in oklab, var(--accent) 14%, transparent);
  --accent-line: color-mix(in oklab, var(--accent) 45%, transparent);
  --tint-h: 240;
  --tint-s: 14%;
  --radius: 14px;
  --radius-sm: calc(var(--radius) * 0.6);
  --font-scale: 1;
  --gap: 18px;
  --pad: 20px;
  --sb-w: 272px;
  --topbar-h: 68px;
  --tb-pad: clamp(16px, 3vw, 40px);
  --font: "Inter Variable", "Inter", system-ui, -apple-system, sans-serif;
  --mono: "JetBrains Mono Variable", "JetBrains Mono", ui-monospace, "SF Mono", monospace;
  --num-font: var(--font);
  --ease: cubic-bezier(.2, .8, .2, 1);
  --spring: cubic-bezier(.34, 1.5, .64, 1);
}
:root[data-numfont="mono"] { --num-font: var(--mono); }
:root[data-density="compact"] { --gap: 12px; --pad: 14px; }
:root[data-density="cozy"]    { --gap: 24px; --pad: 26px; }

:root[data-mode="dark"] {
  --bg: hsl(var(--tint-h) var(--tint-s) 5.5%);
  --surface: hsl(var(--tint-h) var(--tint-s) 8.5%);
  --surface-2: hsl(var(--tint-h) var(--tint-s) 11.5%);
  --surface-3: hsl(var(--tint-h) var(--tint-s) 15%);
  --border: hsl(var(--tint-h) var(--tint-s) 15.5%);
  --border-strong: hsl(var(--tint-h) var(--tint-s) 22%);
  --text: hsl(var(--tint-h) 20% 96%);
  --text-2: hsl(var(--tint-h) 10% 74%);
  --muted: hsl(var(--tint-h) 7% 55%);
  --grid: hsl(var(--tint-h) var(--tint-s) 14%);
  --axis: hsl(var(--tint-h) var(--tint-s) 24%);
  --hover: hsl(0 0% 100% / .045);
  --shadow: 0 1px 0 hsl(0 0% 100% / .035) inset, 0 12px 32px -14px rgb(0 0 0 / .65);
  --shadow-lg: 0 24px 60px -18px rgb(0 0 0 / .7), 0 0 0 1px hsl(0 0% 100% / .04);
  --glass: hsl(var(--tint-h) var(--tint-s) 7% / .7);
  --series-1: #3987e5; --series-2: #d95926; --series-3: #199e70;
  --pos: #22c55e; --neg: #f87171; --warn: #fbbf24;     /* --warn neu für Kladdy */
  --aurora-opacity: .22;
}
:root[data-mode="light"] {
  --bg: hsl(var(--tint-h) calc(var(--tint-s) + 8%) 96.5%);
  --surface: hsl(var(--tint-h) 40% 99.6%);
  --surface-2: hsl(var(--tint-h) calc(var(--tint-s) + 6%) 96%);
  --surface-3: hsl(var(--tint-h) calc(var(--tint-s) + 4%) 92.5%);
  --border: hsl(var(--tint-h) calc(var(--tint-s) + 4%) 90%);
  --border-strong: hsl(var(--tint-h) var(--tint-s) 83%);
  --text: hsl(var(--tint-h) 25% 10%);
  --text-2: hsl(var(--tint-h) 10% 32%);
  --muted: hsl(var(--tint-h) 7% 47%);
  --grid: hsl(var(--tint-h) calc(var(--tint-s) + 4%) 92%);
  --axis: hsl(var(--tint-h) var(--tint-s) 78%);
  --hover: hsl(var(--tint-h) 30% 30% / .05);
  --shadow: 0 1px 2px rgb(15 20 40 / .04), 0 10px 28px -16px rgb(15 20 40 / .18);
  --shadow-lg: 0 24px 60px -20px rgb(15 20 40 / .3), 0 0 0 1px rgb(15 20 40 / .05);
  --glass: hsl(var(--tint-h) 40% 99% / .72);
  --series-1: #2a78d6; --series-2: #eb6834; --series-3: #1baf7a;
  --pos: #15803d; --neg: #dc2626; --warn: #b45309;
  --aurora-opacity: .16;
}
/* Plus/Minus-Varianten (Rot-Grün-Sehschwäche) */
:root[data-posneg="blueorange"][data-mode="dark"]  { --pos: #60a5fa; --neg: #fb923c; }
:root[data-posneg="blueorange"][data-mode="light"] { --pos: #1d4ed8; --neg: #c2410c; }
:root[data-posneg="tealpink"][data-mode="dark"]    { --pos: #2dd4bf; --neg: #f472b6; }
:root[data-posneg="tealpink"][data-mode="light"]   { --pos: #0f766e; --neg: #be185d; }
```

Schalter am `<html>`: `data-mode` (dark/light), `data-density`, `data-motion` (full/reduced/off), `data-glass` (on/off),
`data-aurora` (on/off), `data-numfont` (sans/mono), `data-posneg` (greenred/blueorange/tealpink).

**Theme-Presets** (Akzent / Hintergrund-Farbton / Sättigung):
Indigo `#6366f1` 240/14 (Standard) · Ozean `#0ea5e9` 210/20 · Smaragd `#10b981` 165/14 · Sonnenuntergang `#f97316` 20/12 ·
Rosé `#ec4899` 330/12 · Gold `#eab308` 45/10 · Graphit `#94a3b8` 220/6 · Terminal `#22c55e` 140/22 + Monospace-Zahlen.
Ändert man Akzent oder Farbton, entsteht automatisch „Eigenes Theme“. Auswahl als 4er-Raster mit Mini-Vorschau (drei Balken in Akzentfarbe auf Theme-Hintergrund).

### 9.2 Typografie
- `html { font-size: calc(15px * var(--font-scale)); line-height: 1.45; -webkit-font-smoothing: antialiased }`, Überschriften `letter-spacing: -.015em`.
- Seitentitel h1: `clamp(1.7rem, 3vw, 2.3rem)`, Gewicht 750, `-.035em` · Hero h1: `clamp(1.8rem, 3.4vw, 2.6rem)`
- KPI-Wert 1.35rem/700/`-.025em` · Kartentitel 1rem/650 · Fließtext .85–.92rem · Labels .72–.76rem/600 in `--muted`
- Abschnittstitel: .72rem, GROSS, `letter-spacing: .08em`, 600, `--muted`
- **Zahlen:** `font-variant-numeric: tabular-nums` in Tabellen/Achsen; echtes Minuszeichen `−`; Beträge rechtsbündig.

### 9.3 Layout
- **App-Grid:** `grid-template-columns: var(--sb-w) minmax(0, 1fr)`, eingeklappt `76px minmax(0, 1fr)`, Übergang `.38s var(--ease)`.
  Immer `minmax(0, 1fr)`, sonst sprengen breite Tabellen das Grid. `box-sizing: border-box` überall.
- **Seitenleiste:** sticky, `100vh`, `padding: 14px 12px`, rechte Linie `--border`, Glas (`background: var(--glass); backdrop-filter: blur(18px) saturate(140%)`).
  Kopf `.sb-head` ist **genau 68 px** hoch mit Unterlinie, so bildet er mit der Topbar eine durchgehende Kopfzeile.
- **Topbar:** sticky, 68 px, Glas, 3 Spalten `minmax(130px,1fr) minmax(0,680px) minmax(130px,1fr)`, damit die Suche exakt mittig steht.
- **Inhalt:** `padding: 26px clamp(16px,3vw,40px) 120px; max-width: 1480px; margin: 0 auto`.
- **Raster:** KPI-Reihe `repeat(4, minmax(0,1fr))` (≤ 1280 px: 2) · `grid-main` `2fr / minmax(300px,1fr)` · `grid-2` 1fr/1fr · Kachelraster `repeat(auto-fill, minmax(250px, 1fr))`.
- **Seitenkopf** (`.page-head`, Entscheidung vom 12.12.2026): Der Knopfblock (`.page-actions`, bzw. Suche + „+ Erfassen“
  in Ein- & Ausgänge) bleibt rechts neben dem Titel; der Titelblock schrumpft (`flex: 1 1 300px; min-width: 0`), ein
  langer Untertitel bricht in eine neue Zeile um. Erst wenn dem Titel neben den Knöpfen weniger als 300 px blieben,
  rutschen die Knöpfe rechtsbündig in eine eigene Zeile darunter – die Schwelle richtet sich so nach der Knopfbreite
  jeder Seite (statt einer festen Container-Query). Gilt zentral in `base.css` für alle Seitenköpfe.
- **Hauptaktion einer Seite** rechts im Seitenkopf als `.btn-primary.head-add` (38 px hoch, so hoch wie Zeitraum-Umschalter und
  Suche): „+ Erfassen“ (Ein- & Ausgänge), „+ Termin eintragen“ (Termine), „+ Kunde anlegen“ (Kunden). Weitere Knöpfe im Kopf
  bleiben `ghost`/`subtle`, damit pro Seite nur einer leuchtet.
- **Jede Aktion genau einmal** (Erfassen nur im Kopf von Ein- & Ausgänge), Statistik nur in der Auswertung, Logo = Startseite (Ein- & Ausgänge), ⚙ nur oben rechts.
- **Großer Umschalter** der Auswertung (`.ausw-switch`): Raster mit 4 gleich breiten Reitern (≤ 900 px: 2×2), je Icon 22 px,
  Name (.98rem, 650) und Untertitel (.74rem, muted); Hintergrund `--surface-2`, aktiver Reiter `--surface` mit Schatten wie
  `.seg-ind` und 2-px-Akzentkante unten.

### 9.4 Komponenten (Kern-CSS übernehmen)

```css
*, *::before, *::after { box-sizing: border-box; }
body { margin: 0; font-family: var(--font); background: var(--bg); color: var(--text);
  transition: background-color .4s var(--ease), color .4s var(--ease); }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 6px; }
::selection { background: var(--accent-soft); }

/* Karte */
.card { position: relative; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius);
  padding: var(--pad); box-shadow: var(--shadow); transition: border-color .25s, box-shadow .3s, background-color .4s; }
:root[data-glass="on"] .card { background: color-mix(in srgb, var(--surface) 82%, transparent);
  backdrop-filter: blur(16px) saturate(130%); -webkit-backdrop-filter: blur(16px) saturate(130%); }
.card:hover { border-color: var(--border-strong); }
.card-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; margin-bottom: 14px; }
.card-title { font-size: 1rem; font-weight: 650; display: flex; align-items: center; gap: 6px; }

/* KPI-Kachel */
.kpi { padding: 14px 16px; border-radius: var(--radius); background: var(--surface); border: 1px solid var(--border);
  box-shadow: var(--shadow); display: flex; flex-direction: column; gap: 6px; min-width: 0;
  transition: transform .3s var(--spring), border-color .2s; }
.kpi:hover { transform: translateY(-3px); border-color: var(--accent-line); }
.kpi-label { display: flex; align-items: center; gap: 6px; font-size: .76rem; color: var(--muted); font-weight: 600; }
.kpi-label .q { margin-left: auto; }
.kpi-val { font-size: 1.35rem; font-weight: 700; letter-spacing: -.025em; font-family: var(--num-font); white-space: nowrap; }
.kpi-sub { display: flex; gap: 6px; align-items: center; font-size: .74rem; }   /* ▲ +7,6 % ggü. Vorperiode */

/* Veränderung: nie nur Farbe, immer ▲/▼ + Vorzeichen */
.delta { display: inline-flex; align-items: center; gap: 3px; font-variant-numeric: tabular-nums; font-weight: 600; white-space: nowrap; }
.delta i { font-style: normal; font-size: .62em; }
.delta.pos { color: var(--pos); } .delta.neg { color: var(--neg); } .delta.flat { color: var(--muted); }

/* Seitenleisten-Eintrag */
.sb-title { display: flex; align-items: center; justify-content: space-between; padding: 0 10px 6px; color: var(--muted);
  font-size: .72rem; text-transform: uppercase; letter-spacing: .08em; font-weight: 600; }
.sb-title .count { background: var(--surface-3); color: var(--text-2); border-radius: 99px; padding: 1px 7px; font-size: .7rem; }
.sb-item { position: relative; border-radius: var(--radius-sm); transition: background .2s, transform .2s, opacity .2s; }
.sb-item > a { display: flex; align-items: center; gap: 10px; padding: 7px 8px; min-width: 0; }
.sb-item:hover { background: var(--hover); }
.sb-item.active { background: var(--accent-soft); box-shadow: inset 2px 0 0 var(--accent); }

/* Knöpfe */
.btn { display: inline-flex; align-items: center; gap: 8px; padding: 9px 14px; border-radius: 11px; font-weight: 600;
  font-size: .85rem; transition: background .2s, transform .2s var(--spring); }
.btn.ghost { border: 1px solid var(--border-strong); } .btn.ghost:hover { background: var(--hover); }
.btn:active { transform: scale(.96); }
.btn-primary { display: inline-flex; align-items: center; gap: 8px; height: 42px; padding: 0 16px; border-radius: 12px;
  font-weight: 650; font-size: .88rem; background: var(--accent); color: var(--on-accent);
  box-shadow: 0 8px 22px -10px var(--accent); transition: transform .25s var(--spring), filter .2s; }
.btn-primary:hover { filter: brightness(1.08); transform: translateY(-1px); }
.icon-btn { width: 38px; height: 38px; border-radius: 11px; display: inline-grid; place-items: center; color: var(--text-2);
  transition: background .2s, color .2s, transform .2s var(--spring); }
.icon-btn:hover { background: var(--hover); color: var(--text); } .icon-btn:active { transform: scale(.92); }

/* Badges, Chips, Pillen */
.badge { display: inline-flex; align-items: center; gap: 4px; padding: 3px 9px; font-size: .7rem; font-weight: 600;
  border-radius: 99px; background: var(--surface-3); color: var(--text-2); white-space: nowrap; }
.badge.accent { background: var(--accent-soft); color: var(--text); box-shadow: inset 0 0 0 1px var(--accent-line); }
.chip { font-size: .75rem; padding: 3px 10px; border-radius: 99px; border: 1px solid var(--border); color: var(--text-2); background: var(--surface-2); }
.chip.strong { font-family: var(--mono); color: var(--text); font-weight: 600; border-color: var(--accent-line); background: var(--accent-soft); }
.pill { font-size: .62rem; font-weight: 700; letter-spacing: .05em; padding: 1px 6px; border-radius: 6px; background: var(--surface-3); color: var(--text-2); }

/* Segment-Umschalter mit gleitender Markierung (Position per JS messen) */
.seg { position: relative; display: inline-flex; padding: 3px; gap: 2px; border-radius: 12px; background: var(--surface-2); border: 1px solid var(--border); }
.seg button { position: relative; z-index: 1; padding: 6px 12px; border-radius: 9px; font-size: .8rem; font-weight: 600; color: var(--muted); transition: color .2s; }
.seg button.active, .seg button:hover { color: var(--text); }
.seg-ind { position: absolute; left: 0; top: 0; border-radius: 9px; background: var(--surface);
  box-shadow: 0 1px 3px rgb(0 0 0 / .18), 0 0 0 1px var(--border-strong); }
.seg.ready .seg-ind { transition: transform .35s var(--ease), width .35s var(--ease); }
.seg.tabs { background: transparent; border: 0; padding: 0; gap: 4px; }
.seg.tabs button { padding: 8px 14px; font-size: .86rem; }
.seg.tabs .seg-ind { background: var(--accent-soft); box-shadow: inset 0 0 0 1px var(--accent-line); }

/* Suchfeld (Vorbild für alle Eingabefelder) */
.search input { width: 100%; height: 44px; padding: 0 92px 0 44px; border-radius: 13px; border: 1px solid var(--border);
  background: var(--surface-2); color: var(--text); font: inherit; font-size: .95rem; outline: none;
  transition: border-color .2s, box-shadow .25s, background .2s; }
.search input:focus { border-color: var(--accent-line); background: var(--surface); box-shadow: 0 0 0 4px var(--accent-soft); }
kbd { font: 600 .7rem var(--font); color: var(--muted); border: 1px solid var(--border-strong); border-bottom-width: 2px;
  border-radius: 7px; padding: 3px 7px; background: var(--surface); }
.sd { /* Dropdown */ background: var(--surface); border: 1px solid var(--border); border-radius: 16px; box-shadow: var(--shadow-lg); padding: 6px; }
.sd-item { display: flex; align-items: center; gap: 12px; padding: 9px 10px; border-radius: 11px; }
.sd-item.active { background: var(--accent-soft); }
.sd mark { background: color-mix(in oklab, var(--accent) 30%, transparent); color: inherit; border-radius: 3px; }

/* Tabelle */
.table-wrap { overflow-x: auto; margin: 0 calc(var(--pad) * -1); padding: 0 var(--pad); }
.fin-table { width: 100%; border-collapse: separate; border-spacing: 0; font-size: .85rem; }
.fin-table th, .fin-table td { padding: 9px 12px; text-align: right; white-space: nowrap; border-bottom: 1px solid var(--border); }
.fin-table th { font-size: .74rem; font-weight: 650; color: var(--muted); position: sticky; top: 0; background: var(--surface); }
.fin-table td.num { font-family: var(--num-font); font-variant-numeric: tabular-nums; }
.fin-table td.neg-v { color: var(--neg); }
.fin-table th.latest, .fin-table td.latest { background: color-mix(in oklab, var(--accent) 6%, transparent); }
.fin-table .sticky { position: sticky; left: calc(var(--pad) * -1); z-index: 2; text-align: left; background: var(--surface); min-width: 220px; }
.fin-table tr.row { cursor: pointer; transition: background .15s; }
.fin-table tr.row:hover td { background: var(--hover); }
.fin-table tr.row.selected td { background: var(--accent-soft); }
.fin-table tr.row.selected td.sticky { box-shadow: inset 3px 0 0 var(--accent); }

/* Klebrige Glas-Leiste (Filterleiste) */
.sticky-bar { position: sticky; top: calc(var(--topbar-h) + 8px); z-index: 12; display: flex; align-items: center;
  justify-content: space-between; gap: 12px; flex-wrap: wrap; padding: 10px 12px 10px 18px;
  border-radius: calc(var(--radius) + 2px); border: 1px solid var(--border); background: var(--glass);
  backdrop-filter: blur(18px) saturate(140%); -webkit-backdrop-filter: blur(18px) saturate(140%); box-shadow: var(--shadow); }

/* Schublade (Einstellungen 440 px; Breite je Schublade per Option, Erfassen 520 px) */
.drawer-backdrop { position: absolute; inset: 0; background: rgb(0 0 0 / .35); backdrop-filter: blur(2px); }
.drawer { position: absolute; right: 0; top: 0; bottom: 0; width: min(440px, 100vw); display: flex; flex-direction: column;
  background: var(--surface); border-left: 1px solid var(--border); box-shadow: var(--shadow-lg);
  transform: translateX(104%); transition: transform .45s var(--ease); }
.open > .drawer { transform: none; }
.drawer-head { display: flex; justify-content: space-between; align-items: center; padding: 18px 22px; border-bottom: 1px solid var(--border); }
.drawer-body section { padding: 18px 0; border-bottom: 1px solid var(--border); display: flex; flex-direction: column; gap: 14px; }
.drawer-body h3 { font-size: .72rem; text-transform: uppercase; letter-spacing: .09em; color: var(--muted); }

/* Schalter */
.switch { position: relative; width: 44px; height: 26px; }
.switch span { position: absolute; inset: 0; border-radius: 99px; background: var(--surface-3); border: 1px solid var(--border-strong); transition: background .25s; }
.switch span::after { content: ""; position: absolute; left: 3px; top: 3px; width: 18px; height: 18px; border-radius: 50%;
  background: #fff; box-shadow: 0 1px 4px rgb(0 0 0 / .3); transition: transform .35s var(--spring); }
.switch input:checked + span { background: var(--accent); border-color: var(--accent); }
.switch input:checked + span::after { transform: translateX(18px); }

/* (?)-Info + Tooltip */
.q { width: 17px; height: 17px; border-radius: 50%; display: inline-grid; place-items: center; font-size: .66rem; font-weight: 700;
  color: var(--muted); border: 1px solid var(--border-strong); cursor: help; transition: all .2s var(--spring); }
.q:hover { color: var(--on-accent); background: var(--accent); border-color: var(--accent); transform: scale(1.12); }
.gtip { position: fixed; z-index: 100; max-width: 300px; padding: 12px 14px; border-radius: 12px; background: var(--surface);
  border: 1px solid var(--border-strong); box-shadow: var(--shadow-lg); font-size: .82rem; }

/* Toast (invertiert, unten mittig) */
.toast { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: 12px; font-size: .85rem; font-weight: 550;
  background: var(--text); color: var(--bg); box-shadow: var(--shadow-lg); animation: toastIn .45s var(--spring); }
@keyframes toastIn { from { opacity: 0; transform: translateY(16px) scale(.95); } }

/* Skeleton */
.sk { border-radius: var(--radius); background: linear-gradient(90deg, var(--surface-2) 25%, var(--surface-3) 50%, var(--surface-2) 75%);
  background-size: 300% 100%; animation: shimmer 1.2s linear infinite; }
@keyframes shimmer { from { background-position: 100% 0; } to { background-position: -200% 0; } }

/* Status-Pillen (Auswertung → Überblick) */
.status-pill { display: flex; align-items: center; gap: 10px; padding: 9px 14px; border-radius: 12px; font-size: .82rem;
  background: color-mix(in srgb, var(--surface) 70%, transparent); border: 1px solid var(--border); }
.status-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--muted); }
.status-pill.alarm .status-dot { background: var(--neg); animation: live 2s ease-out infinite; }
@keyframes live { 0% { box-shadow: 0 0 0 0 color-mix(in oklab, var(--neg) 60%, transparent); } 100% { box-shadow: 0 0 0 8px transparent; } }

/* Aurora-Hintergrund (3 treibende, unscharfe Farbflächen) */
.aurora { position: fixed; inset: 0; pointer-events: none; z-index: 0; overflow: hidden; opacity: var(--aurora-opacity); }
.aurora span { position: absolute; width: 60vmax; height: 60vmax; border-radius: 50%; filter: blur(90px); }
.aurora span:nth-child(1) { background: var(--accent);   top: -30vmax; left: -10vmax; animation: drift1 38s ease-in-out infinite alternate; }
.aurora span:nth-child(2) { background: var(--accent-2); bottom: -35vmax; right: -15vmax; animation: drift2 46s ease-in-out infinite alternate; }
.aurora span:nth-child(3) { background: var(--series-1); top: 30%; left: 45%; width: 35vmax; height: 35vmax; opacity: .5; animation: drift3 52s ease-in-out infinite alternate; }
@keyframes drift1 { to { transform: translate(18vw, 12vh) scale(1.15); } }
@keyframes drift2 { to { transform: translate(-16vw, -10vh) scale(.9); } }
@keyframes drift3 { to { transform: translate(-22vw, 14vh) scale(1.2); } }

/* Gestaffeltes Hereingleiten der Abschnitte */
.reveal { animation: rise .6s var(--ease) both; animation-delay: calc(var(--i, 0) * 55ms); }
@keyframes rise { from { opacity: 0; transform: translateY(14px); } }
:root[data-motion="off"] *, :root[data-motion="off"] *::before, :root[data-motion="off"] *::after { animation: none !important; transition: none !important; }
```

**Neu für Kladdy, im selben Stil abgeleitet:**

```css
/* Formularfelder: Optik wie das Suchfeld, nur kompakter */
.field { display: flex; flex-direction: column; gap: 6px; }
.field label { font-size: .76rem; font-weight: 600; color: var(--muted); }
.input, .select, .textarea { height: 40px; padding: 0 12px; border-radius: 11px; border: 1px solid var(--border);
  background: var(--surface-2); color: var(--text); font: inherit; font-size: .9rem; outline: none;
  transition: border-color .2s, box-shadow .25s, background .2s; }
.input:focus, .select:focus, .textarea:focus { border-color: var(--accent-line); background: var(--surface); box-shadow: 0 0 0 4px var(--accent-soft); }
.input.invalid { border-color: var(--neg); box-shadow: 0 0 0 4px color-mix(in oklab, var(--neg) 15%, transparent); }
.money-input { height: 56px; font-size: 1.6rem; font-weight: 700; letter-spacing: -.02em; text-align: right; font-variant-numeric: tabular-nums; }
/* Feld mit Einheit dahinter („€“, „%“, „Tage“): .input-wrap + .suffix. Zahlenfelder darin ohne Spinner (er läge unter
   der Einheit, ↑/↓ zählen weiter); längere Einheiten wie „Tage“ mit .einheit-lang (Entscheidung vom 01.12.2026) */
.input-wrap .input[type="number"] { appearance: textfield; }
.input-wrap.einheit-lang .input { padding-right: 52px; }

/* Fortschritt (Kleinunternehmer-Grenze) */
.progress { height: 8px; border-radius: 99px; background: var(--surface-3); overflow: hidden; }
.progress > i { display: block; height: 100%; border-radius: inherit; background: linear-gradient(90deg, var(--accent), var(--accent-2));
  transition: width .9s var(--ease); }
.progress.warn > i { background: var(--warn); } .progress.over > i { background: var(--neg); }

/* Status-Badges für Rechnungen */
.badge.offen     { background: var(--accent-soft); color: var(--text); box-shadow: inset 0 0 0 1px var(--accent-line); }
.badge.bezahlt   { background: color-mix(in oklab, var(--pos) 16%, transparent); color: var(--pos); }
.badge.ueberfaellig { background: color-mix(in oklab, var(--neg) 16%, transparent); color: var(--neg); }
.badge.storniert { text-decoration: line-through; color: var(--muted); }

/* Beleg-Dropzone */
.dropzone { display: grid; place-items: center; gap: 6px; min-height: 120px; padding: 18px; border-radius: var(--radius);
  border: 1.5px dashed var(--border-strong); background: var(--surface-2); color: var(--muted); font-size: .85rem; text-align: center;
  transition: border-color .2s, background .2s, transform .25s var(--spring); }
.dropzone.over { border-color: var(--accent); background: var(--accent-soft); color: var(--text); transform: scale(1.01); }

/* Leerer Zustand */
.empty { display: grid; place-items: center; gap: 10px; padding: 48px 16px; color: var(--muted); text-align: center; }
.empty .ic { width: 32px; height: 32px; color: var(--accent); }
```

### 9.5 Bewegung

| Element | Animation |
|---|---|
| Seitenwechsel | kurz Skeleton → Abschnitte gleiten gestaffelt herein (`.reveal`, 55 ms Versatz) |
| KPI-Werte | zählen von 0 hoch (900 ms, ease-out cubic) |
| Diagramme | Linien zeichnen sich (1,3 s), Balken wachsen federnd aus der Nulllinie (35 ms je Balken), Flächen blenden ein |
| Hell/Dunkel | kreisförmige Enthüllung vom Klickpunkt (View Transitions API, 600 ms) |
| Segment-Umschalter | Markierung gleitet zum aktiven Eintrag |
| Schublade | gleitet von rechts (.45 s), Hintergrund wird abgedunkelt + leicht unscharf |
| Seitenleiste | Breite gleitet, Pfeil im Panel-Symbol dreht sich |
| Überfällig-Punkt | pulsiert |
| Hover | Kacheln heben sich um 3–4 px, Rand in `--accent-line` |
| Hintergrund | Aurora, abschaltbar |

Easing: `--ease cubic-bezier(.2,.8,.2,1)`, federnd `--spring cubic-bezier(.34,1.5,.64,1)`. `prefers-reduced-motion` respektieren.

### 9.6 Diagramm-Regeln
1. **Eine Y-Achse** pro Diagramm. Einnahmen/Ausgaben teilen sich die Einheit, Quoten bekommen ein eigenes Diagramm.
2. Farbe nach Rolle: eine Serie = Akzent; mehrere = `--series-1..3` in fester Reihenfolge (Einnahmen = series-1, Ausgaben = series-2).
3. Ab 2 Serien **immer Legende** (10-px-Quadrate, Radius 3).
4. Linien 2 px, runde Enden; Fläche = Akzentverlauf von 32 % auf 0 % Deckkraft. Balken: 4 px Rundung nur am Datenende, 2 px Abstand, max. 26 px breit.
5. Gitterlinien haarfein in `--grid`, Nulllinie in `--axis`, Achsenbeschriftung 11 px `--muted`, `tabular-nums`.
6. Hover: Fadenkreuz + Tooltip (Linie/Fläche) bzw. Spalten-Hervorhebung + Tooltip (Balken). Tooltip: Fläche, Radius 11, 9-px-Farbquadrate, Werte rechts.
7. Letzter Wert als gefüllte Akzent-Pille am Linienende. Bezugswerte (z. B. Ziel, Vorjahr) **gestrichelt** `3 4` in `--muted`, nie als eigene Serie.
8. Jedes Diagramm hat eine Tabellen-Entsprechung. Werte sind nie nur per Hover erreichbar.
9. Plus/Minus nie nur über Farbe, immer auch ▲/▼ und Vorzeichen.

### 9.7 Icons
`lucide-react`, 18 px, `strokeWidth={1.8}`. Vorschläge: Ein- & Ausgänge `ArrowLeftRight`, Termine `CalendarDays`, Belege `FileText`,
Vorlagen `Blocks`, Kunden `Users`, Auswertung `ChartColumn` (Reiter: Überblick `LayoutDashboard`, Liquidität `Waves`, Kennzahlen
`Sigma`, Steuer & Export `BookOpen`), Beleg `Paperclip`, Bar `Banknote`, Überweisung `Landmark`, PayPal `Wallet`, Quittung `ReceiptEuro` (keine Dollar-Symbole)
(oder eigenes „P“), Festgeschrieben `Lock`, Einstellungen `Settings`, Seitenleiste `PanelLeft`.
Logo der App: abgerundetes Quadrat (Radius 10) mit Verlauf `linear-gradient(140deg, var(--accent), var(--accent-2))` und einem weißen
Beleg-/Buch-Symbol. Der Schatten `drop-shadow(0 6px 14px color-mix(in oklab, var(--accent) 45%, transparent))` ist derselbe wie in PowerAnalytic.
Hat der Nutzer ein **Firmenlogo** hochgeladen (§6.10), steht dort stattdessen sein Logo: 34 × 34 px, weiße Kachel, Radius 9 px,
3 px Innenabstand, `object-fit: contain`, feine Kontur `0 0 0 1px var(--border)`. Das App-Symbol im Dock bleibt immer das Kladdy-Symbol.
**App-Symbol im Dock** (`src-tauri/icons/`): weißer Koala-Kopf (helle Innenohren `#bfdde1`, Augen und Nase `#123a42`) auf dem
Petrol-Verlauf `#0b6a77` → `#435e8b` (Standard-Schema, fest – folgt nicht der gewählten Akzentfarbe). Quelle ist
`src-tauri/icons/icon.svg` (Kachel 824 px im 1024er macOS-Raster mit Schatten); neu erzeugen mit
`npm run tauri icon src-tauri/icons/icon.svg`.

---

## 10. Umsetzung in Phasen

Jede Phase: Prompt in Claude Code einfügen → Claude setzt um, testet und nennt die Abnahme-Punkte → du startest die App (`npm run tauri dev`) und prüfst → Commit.

### Stand (04.11.2026)
> Einträge zu LaTeX, Tectonic, `Blatt.tsx` und `baukasten.ts` beschreiben den Stand vor dem Umstieg auf Typst; ersetzt
> durch Typst (Entscheidung vom 30.11.2026, §7.7 bis §7.10).

- **Veröffentlicht:** v1.0.0 (13.10.2026) mit Phase 0, Einstellungs-Seite, Updater, CI und Release-Action
  (Ablauf: `RELEASE.md`; nur von Hand, Release-Commits liegen nur auf den Tags, `main` behält 0.1.0).
- **Phase 1 in Teilen (je ein PR):**
  1. Datenbank-Fundament: SQLite, Migrationen 0001–0003, Sicherung vor Migrationen, `money.ts`, `numbering.ts`,
     Protokoll – **erledigt** (PR #7)
  2. Einstellungen „Firma“, „Steuern“, „Nummernkreise“ – **erledigt** (PR #7, in der App geprüft)
  3. Ein- & Ausgänge (§6.3) + die eine Erfassen-Schublade (§6.4) – **erledigt** (PR #10):
     Rust-Commands `buchung_anlegen`/`buchung_aendern`/`buchung_stornieren` (je eine Transaktion: Nummer, ggf. neuer
     Kunde, Buchung, Protokoll), Migration 0004 (Indizes, Schreibschutz-Trigger). Beleg erstellen/zuordnen folgt in
     Phase 3
  4. Belege ablegen (Rust-Command, SHA-256) + Drag & Drop aufs Fenster – **erledigt** (PR #11):
     `src-tauri/src/belege.rs` (`beleg_pruefen`, `beleg_anhaengen`, `beleg_oeffnen`, `beleg_zeigen`; Ablage
     `<appDataDir>/belege/<JJJJ>/<sha256>.<ext>`, im Dev `belege-dev/`, schreibgeschützt, nie überschrieben),
     Belege in derselben Transaktion wie `buchung_anlegen`/`buchung_aendern`, Frist bis 31.12. (Zahlungsjahr + 8),
     Migration 0005 (Indizes, Trigger: nie löschen, nur Frist verlängern). Dubletten werden angezeigt, nicht blockiert.
     Anhängen geht auch an festgeschriebene Buchungen, nicht an Gegenbuchungen. Erkennung (Betrag/Datum) folgt in Phase 3
  5. Kunden-Seite mit Verlauf (§6.8) – **erledigt** (PR #12): Liste (zuletzt da zuerst, Suche, Alle ·
     Stammkunden · mit Notiz, sortierbar nach Name/Besuche/Zuletzt) und Kunden-Schublade (Kontakt-Links über
     `link_oeffnen`, Kennzeile, Hinweise, Notiz speichert selbst, Stammdaten, Verlauf, „Neuen Auftrag erfassen“ öffnet die
     Erfassen-Schublade vorbelegt). Logik in `src/lib/kunden.ts` (Besuch = Quittung/Rechnung bis heute ohne Storno und
     Entwürfe + Einnahme mit Kunde ohne Beleg; Angebote und Termine nur im Verlauf). `src-tauri/src/kunden.rs`
     (`kunde_anlegen`, `kunde_aendern`, `kunde_notiz`, `kunde_loeschen`; je eine Transaktion mit Protokoll, Nummer über
     denselben Weg wie die Erfassen-Schublade). Löschen nur ohne Buchungen, Belege, Termine und Fahrten, sonst Schloss
     „Löschen ab JJJJ“ (letzte Buchung bzw. letzter Beleg + 10 Jahre); Anonymisieren folgt in Phase 5. Migration 0006
     (Indizes, Protokoll-Aktion `geloescht`). „Termin eintragen“ folgt mit Phase 3; Kunden in der Suche ⌘K: erledigt mit
     Phase 2 Teil 4
  6. Demo-Daten + Einstellungs-Bereich „Daten“ (Demo-Daten, Tectonic-Pfad) – **erledigt** (PR #13, nachgereicht in PR #14):
     Demo-Daten **nur in der Entwicklerversion** (Debug-Build: Rust-Modul `src-tauri/src/demo.rs` mit `demo_status`,
     `demo_laden`, `demo_entfernen` nur dort übersetzt und registriert; Oberfläche nur bei `import.meta.env.DEV`, der
     Generator wird dynamisch importiert und fehlt im Release-Bundle). Eigene Datenbankdatei `kladdy-dev-demo.db` neben
     `kladdy-dev.db`, Belege im Demo-Modus in `belege-dev-demo/`, Umschalter = Markierungsdatei `demo-aktiv-dev`; die
     echte Datei wird nie beschrieben, die Sicherung vor Migrationen gilt weiter nur ihr. Generator
     `src/lib/seed/demo-daten.ts` (deterministisch, relativ zu heute: Vorjahr + laufendes Jahr, ca. 450 Buchungen und
     220 Kunden, Quittungen/Rechnungen mit Schnappschuss, Termine, zwei Stornos, KU knapp unter der Grenze); Rust prüft
     alles, vergibt die Nummern über die echten Nummernkreise und füllt die frisch migrierte Datei in einer Transaktion
     (ohne Protokoll je Zeile, nichts festgeschrieben). Tectonic: `src-tauri/src/tectonic.rs` (`tectonic_finden` in der
     Reihenfolge aus §3.1, für `compile_latex` wiederverwendbar; `tectonic_suchen`, `tectonic_pfad_pruefen`,
     `tectonic_pruefen` mit `--version` und Zeitlimit), eigener Pfad in `einstellungen['tectonic_pfad']`
- **Nächste Migration:** `0017` (`0016` = `papier_posten_positionen`: neue Tabellen `papierbelege`, `posten` und
  `buchungspositionen` samt Index und GoBD-Triggern, §5, noch nicht ausgeliefert; `0015` = `kunden_loeschen_storno`: Trigger erlaubt `rechnungen.kunde_id` Wert ⇒ NULL nur an stornierten Belegen und Stornobelegen, §5, §2.10; `0014` = `vorlagen_abschnitte`; `0013` = `belegnummern_frei`: `rechnungen.nummer` nicht mehr eindeutig, gewöhnlicher Index `rechnungen_nummer`, §5; `0012` = `belege_entknuepfen`: Trigger erlaubt `belege.buchung_id` Wert ⇒ NULL beim Löschen einer Buchung, nicht bei festgeschriebener; `0011` = `vorlagen_eigene`; ausgelieferte Migrationen nie ändern).
- **Phase 1 abgeschlossen.** Weiter mit **Phase 2** in Teilen (je ein PR): 1. Diagramm-Komponenten (§9.6, §9.5) ·
  2. Auswertung mit großem Umschalter + Überblick (§6.9.1) · 3. Liquidität (§6.9.2) · 4. Suche/Befehlspalette ⌘K (§6.2)
- **Phase 2 in Teilen:**
  1. + 2. Diagramm-Komponenten und Auswertung › Überblick – **erledigt (PR #15)**:
     `src/components/charts/` (`BarChart`, `AreaChart` mit gestricheltem Bezugswert und Endwert-Pille, `Donut` mit
     Werteliste, `Sparkline`, `ChartTip`, `Legend`, `ChartTabelle` = aufklappbare „Werte als Tabelle“ unter jedem
     Diagramm, `useBreite` mit ResizeObserver), Mathematik in `src/lib/charts.ts` (Achsenteilung, Pfade, Donut-Bögen,
     Achsenbeschriftung „12 Tsd.“, Hochzählen), Farben nur als CSS-Variable `--c` (`charts.css`, weniger Bewegung =
     nur Einblenden). Überblick (`src/pages/auswertung/Ueberblick.tsx`): Zeitraum im Kopf und in der Adresse
     (`?modus=…&anker=…`, gilt auch für Ein- & Ausgänge), Status-Pillen Kleinunternehmer (nur bei `ust_modus` 'klein',
     Grenzen aus den Steuer-Kennwerten des Jahres) · offene Rechnungen · ohne Beleg (im Zeitraum, springt in Ein- &
     Ausgänge mit genau diesem Filter), KPI-Reihe mit Hochzählen und ▲/▼ ggü. gleich langer Vorperiode (Kacheln
     springen in die passend gefilterte Liste), Balken je Monat (Klick wählt den Monat), Überschuss kumuliert vs.
     Vorjahr, Donuts Kategorien/Zahlungswege. Rechnen in `src/lib/auswertung.ts` (Storno-Gegenbuchungen negativ an
     ihrem Zahlungsdatum, Ausgaben = abziehbarer Teil, Aufträge = Besuche wie `lib/kunden.ts`), Daten in
     `src/lib/queries/auswertung.ts` (alle Buchungen in einer Abfrage). Ein- & Ausgänge übernimmt Filter und Zeitraum
     aus der Adresse (`listenVorgabe` in `lib/buchungen.ts`). „Meine Kennzahlen“ folgen mit Phase 4; die Pillen
     Kleinunternehmer und offene Rechnungen zeigen bis Phase 5 bzw. 3 auf die Platzhalter von Steuer & Export bzw.
     Belege
  3. Auswertung › Liquidität (§6.9.2) – **erledigt (PR #16)**: Modell `src/lib/liquiditaet.ts`
     (Port von `prognose()` aus dem Prototyp, Start heute bei 0 €: offene Rechnungen zur Fälligkeit + Ø Zahlungsverzug
     aus bezahlten Rechnungen, überfällige frühestens heute + 3; wiederkehrende Kosten ab `naechstes_datum` alle
     1/3/12 Monate, Tag am Monatsende gekappt; Planposten; Ø übrige Ein-/Ausgänge je Woche aus den letzten 90 Tagen
     ohne Rechnungszahlungen, AfA/Pauschalen und ohne die Termine aktiver wiederkehrender Kosten, damit nichts doppelt
     zählt; engster Moment, ISO-Kalenderwochen). Seite `src/pages/auswertung/Liquiditaet.tsx` (+ `LiqPosten.tsx`):
     30/60/90 Tage in der Adresse (`?tage=`), vier Kennzahlen, Treppen-Diagramm `PrognoseChart` (unter 0 in --neg,
     Einnahme = Punkt, Ausgabe = Ring, Heute-Linie, engster Moment, Tooltip, Tabelle), Engpass-Hinweis mit „Um 30 Tage
     verschieben“ und Rechnung öffnen, erwartete Zahlungen je Kalenderwoche (Ø-Zeilen markiert und ausblendbar),
     Annahmen (Schalter + Regler wirken sofort, gespeichert als `einstellungen['liquiditaet_annahmen']`, Regler
     entprellt). Planposten und wiederkehrende Kosten anlegen/ändern/löschen über `src-tauri/src/liquiditaet.rs`
     (`planposten_*`, `wiederkehrend_*`, je eine Transaktion mit Protokoll; Löschen mit Rückgängig; wiederkehrende
     Posten erzeugen keine Buchungen, Löschen nur ohne verknüpfte Buchungen – das kommt mit Phase 7; seit 13.12.2026
     „Wiederkehrende Zahlungen“, gepflegt in Einstellungen › Ein- & Ausgänge, in der Liquidität nur lesend, siehe unten). `vorlage_json`
     Version 1 ist in `lib/liquiditaet.ts` beschrieben. Überblick: Pille „Nächste 90 Tage“ (erwarteter Überschuss mit
     ▲/▼, führt zur Liquidität). Demo-Daten mit drei Planposten und den drei festen Kosten. Keine Migration nötig
  4. Suche/Befehlspalette ⌘K (§6.2) – **erledigt (Branch `phase-2-suche`)**: Daten-Quellen Ein- & Ausgänge (ohne
     Gegenbuchungen, Stornos durchgestrichen + „storniert“), Belege (alle Arten, Entwürfe ohne Nummer als „Entwurf“,
     offene nach Fälligkeit „überfällig“), Termine (ohne abgesagte), Kunden (Monogramm, „K-0012 · Adresse“), Kennzahlen
     (nur Name + Formel, den Wert rechnet erst Phase 4). Je Quelle eine schlanke Abfrage in `src/lib/queries/suche.ts`,
     geladen beim Öffnen, solange offen wiederverwendet, beim nächsten Öffnen frisch; eine fehlgeschlagene Quelle bleibt
     leer. Zeilen ⇒ Einträge in `src/lib/suche-daten.ts` (Untertitel „Beleg-Nr · Datum · Kategorie“, rechts Betrag mit
     + bzw. −, Betrags-Stichwörter „1.234,56“/„1234,56“/„1234.56“, Kunde per ID mit Namen, je Gruppe 6/6/4/5/4, neueste
     zuerst bei gleicher Bewertung). `lib/suche.ts`: Betrag mit Dezimalkomma bleibt ein Suchwort, normalisierte Texte je
     Eintrag gemerkt (WeakMap), `begrenze`, `markiere` (auch Untertitel markiert). Ohne Eingabe „Befehle“ (erste vier) +
     „Springen zu“ (fünf Menüpunkte), `>` = alle Befehle nach §6.2. Sprungziele: Buchung ⇒ `bearbeiten(id)` wie ein Klick
     auf die Zeile (Schublade öffnet auf der aktuellen Seite; stornierte nur zum Ansehen), Kunde ⇒ `kundeOeffnen(id)`,
     Beleg ⇒ Beleg-Maske `/belege/<id>` (wie der Beleg-Nr.-Link in Ein- & Ausgänge; die zugehörige Zahlung ist ein eigener
     Treffer), Termin ⇒ `/termine?t=<id>`, Kennzahl ⇒ `/auswertung/kennzahlen?k=<id>`. **Phase 3:** Termine-Seite wertet
     `?t=` und `?neu=1` aus, Beleg-Maske `/belege/neu?art=angebot|eigenbeleg`; „Quittung/Rechnung schreiben“ öffnen bis
     dahin die Erfassen-Schublade als Einnahme (`Vorbelegung` kennt noch keinen `beleg`) – mit der Belegwahl dort
     `beleg: 'quittung' | 'rechnung'` vorbelegen. **Phase 4:** Kennzahlen-Seite wertet `?k=` aus, Wert rechts zeigen.
     Keine Migration nötig
- **Phase 2 abgeschlossen.** Weiter mit **Phase 3** (Belege, Baukasten-Vorlagen, PDF, GiroCode, Termine).
- **Phase 3 in Teilen (je ein PR):**
  1. Vorlagen-Fundament + PDF (§7.0–7.6) – **erledigt (Branch `phase-3-vorlagen-fundament`)**: Belegdokument
     `BelegDokument` in `src/lib/vorlagen/dokument.ts` (Art, Nummer oder null = Entwurf, Daten, Kunden-Schnappschuss
     mit ID, Positionen mit Menge × Einzelpreis in Cent, kaufmännisch gerundet, Zahlungsweg, `quittiert`, Eigenbeleg-Grund,
     Firmen-Schnappschuss, USt-Modus) mit Anzeige-Helfern und den 24 Platzhaltern. Bausteine-Katalog
     `src/lib/vorlagen/bausteine.ts` (19 Typen, Felder und Standardwerte wie im Prototyp, `bausteineAusJson` für das
     spätere `bloecke_json`). **Standardvorlagen liegen im Code** (`src/lib/vorlagen/standard.ts`): ein Update kann sie
     verbessern, ohne Migration; die Tabelle `vorlagen` hält ab Teil 5 nur eigene Kopien, ausgestellte Belege frieren
     ihre Bausteine im Schnappschuss ein. Format je Art: Rechnung/Angebot A4, Quittung/Eigenbeleg A5 quer.
     Pflichtangaben-Check `src/lib/vorlagen/pflicht.ts` (§2.3; prüft Daten und gedruckte Bausteine, z. B. ohne
     Baustein „Steuerhinweis (§ 19)“ rot; Quittung bis Kennwert `kleinbetragsrechnung_cent` ohne Kundenpflicht;
     Regelbesteuerung meldet „Steuersatz und Steuerbetrag“ als fehlend, bis Belege mit USt gebaut sind). Betrag in
     Worten `src/lib/latex/zahl-in-worten.ts`. HTML-Vorschau `src/components/belege/Blatt.tsx` (`Blatt`,
     `BlattVorschau` skaliert auf die Breite) + `src/styles/blatt.css` (Papierfarben als Variablen auf `.sheet`, Akzent
     aus dem App-Akzent, Wasserzeichen ENTWURF/STORNIERT, Falz- und Lochmarken auf A4, Fußzeile/Unterschrift unten).
     LaTeX: `src/lib/latex/escape.ts` (alle Nutzerwerte, auch Texte aus Bausteinen; `"` wegen babel, Ligaturen
     getrennt), `daten.ts` (daten.tex: alle Makros aus §7.4, immer definiert, dazu Hilfsmakros wie `\KundeAnzeige`,
     `\AnzahlPositionen`, `\Quittiert`; `\Positionen` als `\Position{}{}{}{}{}{}`-Folge, Beträge `1.234,50\,€`),
     `vorlage.ts` (main.tex aus den Bausteinen: Präambel A4 bzw. `a5paper, landscape`, nur geometry/fontspec/babel/
     xcolor/graphicx/etoolbox/eso-pic/ulem, Helvetica Neue oder TeX Gyre Heros, keine Belegdaten in main.tex, Platzhalter ⇒
     Makros, leere Bausteine per `\ifdefempty` weggelassen, Abstände wie blatt.css, Zeilenbereiche je Baustein für
     Fehlermeldungen). Rust `src-tauri/src/latex.rs`: `compile_latex` (frischer Temp-Ordner 0700, Bildnamen nur
     `[A-Za-z0-9_-]` + png/jpg/jpeg/pdf, `tectonic -X compile main.tex --untrusted --keep-logs` ohne Shell und mit
     `TECTONIC_UNTRUSTED_MODE=1`, 60 s Zeitlimit, ein neuer Auftrag beendet den laufenden, PDF roh als ArrayBuffer,
     Fehler mit Datei/Zeile/Meldung aus Ausgabe und main.log) und `pdf_oeffnen` (PDF aus `<App-Cache>/pdf/`);
     Frontend `src/lib/latex/kompilieren.ts`. Einstellungen › Daten › „Testbeleg erzeugen“ (am 30.11.2026 entfernt, siehe §6.10): Rechnung oder Quittung an
     „Müller & Söhne 100%“ (Entwurf, keine Nummer, Sonderzeichen in den Positionen) setzen und öffnen, Hinweis auf den
     ersten Paket-Download, lesbare Fehler mit Baustein und Zeile, HTML-Vorschau zum Vergleich. **Offen:** Logo im Kopf
     (erledigt mit dem Firmenlogo, siehe unten), GiroCode (erledigt
     mit Teil 6), Bausteine bearbeiten (erledigt mit Teil 5), Beleg-Maske (erledigt mit Teil 2); ein echter Tectonic-Lauf war beim Bauen nicht möglich
     (Tectonic nicht installiert) – beim ersten Testbeleg prüfen, ob PDF und HTML-Vorschau übereinstimmen.
     Keine Migration nötig
  2. Belege (§6.6) – **erledigt (Branch `phase-3-rechnungen`, auf Teil 5)**: Rust
     `src-tauri/src/rechnungen.rs` mit zehn Commands (`beleg_entwurf_speichern`/`_loeschen`, `beleg_ausstellen`,
     `beleg_bezahlt`, `beleg_offen`, `beleg_angebot_status`, `beleg_umwandeln`, `beleg_stornieren`, `beleg_pdf_ablegen`,
     `beleg_scan_anhaengen`), je eine Transaktion samt Protokoll. Ausstellen = Nummer aus dem Kreis der Art (Jahr des
     Belegdatums), Kunde per ID oder neu, Schnappschuss `snapshot_json` = `{ version: 1, dokument, bausteine }` (Werte aus
     der Datenbank überschreiben die des Frontends), bei Quittung/Eigenbeleg/bezahlter Rechnung die Buchung mit
     `rechnung_id` (eine schon erfasste Zahlung wird verknüpft), Termin ⇒ erledigt. Danach setzt Tectonic das PDF aus dem
     Schnappschuss, `beleg_pdf_ablegen` legt es genau einmal ab (scheitert das, bleibt der Beleg gültig, „PDF erzeugen“
     holt es nach). „Bezahlt“ bucht genau eine Einnahme, „doch offen“ bucht sie gegen; Angebot offen/abgelehnt,
     „In Rechnung umwandeln“ = angenommen; Storno = Stornobeleg (Art `storno`, Nummer wie beim Ausstellen, §6.6, negative Positionen) +
     Gegenbuchung. **Migration 0007** (`zahlungsart`, `entwurf_json`, Indizes, ein Beleg höchstens einmal storniert,
     Trigger: ausgestellte Belege und ihre Positionen nie löschen/ändern außer Status, `bezahlt_am`, `zahlungsart` und
     einmalig PDF/Scan/Schnappschuss; `storniert` ist endgültig). Frontend: Liste `src/pages/Belege.tsx` (Alle · Offen ·
     Bezahlt, Monat · Jahr · Gesamt, Suche, Sortierung, Status-Menü am Badge `components/belege/BelegStatus.tsx`,
     „Neu“-Menü mit nächsten Nummern), Maske `src/pages/BelegEditor.tsx` (`#/belege/neu?art=…`, `#/belege/<id>`; Karten
     je Art, Positionen mit Ziehen `components/belege/PositionenEditor.tsx`, Live-Vorschau, Pflichtangaben-Check,
     GiroCode, ⌘S Entwurf, ⌘P Drucken, PDF, Mail, unterschriebenes Exemplar), Rückfragen `components/belege/BelegDialog.tsx`,
     Logik `src/lib/rechnungen.ts` (+ Tests), `lib/belegaktionen.ts`, `lib/belegpdf.ts` (alte Demo-Belege ohne
     Schnappschuss werden aus den Spalten nachgebaut), Lesen `lib/queries/rechnungen.ts`, roter Zähler „überfällig“ in der
     Seitenleiste, Einstellungen › Belege (Beleg bei Einnahmen, Zahlungsziel, Gültigkeit Angebote). Mail-Links dürfen jetzt
     Betreff und Text tragen (`kunden.rs`). **Nächste Migration: 0008.**
     **Auf dem Mac prüfen:** Rechnung für „Müller & Söhne 100%“ ausstellen ⇒ Nummer, PDF abgelegt und wie die Vorschau,
     GiroCode mit echter Nummer scannen; „Bezahlt“ ⇒ genau eine Einnahme in Ein- & Ausgänge, „doch offen“ ⇒ Gegenbuchung;
     Quittung „Finalisieren & buchen“; Eigenbeleg „Buchen“ (Ausgabe); Angebot ⇒ Rechnung; Storno ⇒ Stornobeleg mit
     Gegenbuchung; ausgestellter Beleg nicht mehr änderbar; überfällige Rechnung ⇒ roter Zähler; Einträge im Protokoll.
  3. Erfassen-Schublade „Beleg zum Ertrag“ (§6.4) – **erledigt (Branch `phase-3-beleg-zum-ertrag`, auf Teil 2)**: neue
     Einnahme mit drei Wegen (`src/components/erfassen/BelegZumErtrag.tsx`, Logik `src/lib/ertrag.ts` + Tests, Daten
     `lib/queries/ertrag.ts`). **Beleg erstellen** (Standard): Art Quittung | Rechnung (Vorauswahl Einstellungen › Belege),
     „erhält Nr. …“, Vorlage, bei Rechnung „bereits bezahlt | noch offen“ (offen ⇒ Rechnungsdatum statt Zahlungsdatum,
     kein „Bezahlt per“), Anschrift (nur wenn nicht in der Kundenkartei), Leistung, Hinweis zu § 35a bei Bar, Schritt 2
     „Unterschriebenes Exemplar anhängen“ (eine Datei, danach `beleg_scan_anhaengen`). Speichern baut daraus dasselbe
     Formular wie die Maske (`neuesFormular` ⇒ Pflichtangaben-Check) und ruft `beleg_ausstellen` mit `id` null: Beleg,
     Nummer, Kunde und Einnahme in EINER Transaktion, danach das PDF; fehlen Pflichtangaben, nennt ein Toast sie mit „In
     der Maske ergänzen“ (`/belege/neu?…` mit den Eingaben). **Offene Rechnung zuordnen**: Liste der offenen Rechnungen
     (überfällige zuerst), Betrag/Text/Kunde aus der Rechnung, Speichern = `beleg_bezahlt` (Dateien hängen an der
     Einnahme). **Ohne eigenen Beleg**: wie bisher `buchung_anlegen`. Toasts mit „Beleg öffnen“ und „Rückgängig“ (Storno
     bzw. „doch offen“ über die Rückfrage). Vorbelegung `beleg: 'quittung' | 'rechnung'`: „Neu“-Menü der Belegliste
     (Quittung/Rechnung ⇒ Schublade, Angebot/Eigenbeleg ⇒ Maske), Befehlspalette, Menü Ablage „Quittung/Rechnung
     schreiben …“. Ausgabe ohne Beleg: „Kein Beleg? Eigenbeleg erstellen“ öffnet die Maske mit den Eingaben. Keine
     Migration. **Folgt mit Teil 4:** Vorbelegung `entwurf`/`termin` (vorbereiteten Beleg ausstellen, Termin abhaken).
     **Auf dem Mac prüfen:** Einnahme 60 € bar mit Quittung ⇒ Toast mit QU-Nummer, Einnahme in Ein- & Ausgänge mit dem
     Beleg verknüpft, PDF abgelegt; Rechnung „noch offen“ ⇒ unter Offen, keine Einnahme; dann neue Einnahme „Offene
     Rechnung zuordnen“ ⇒ bezahlt, genau eine Einnahme; Firmendaten ohne Steuernummer ⇒ Toast nennt sie; neuer Kunde
     ⇒ unter Kunden angelegt; „Rückgängig“ ⇒ Stornobeleg; „Speichern & neu“ zeigt die nächste Nummer.
  4. Termine (§6.5) – **erledigt (Branch `phase-3-termine`, auf Teil 7)**: Rust `src-tauri/src/termine.rs` mit sieben
     Commands (`termin_speichern`, `termin_erledigt`, `termin_nicht_erledigt`, `termin_ohne_beleg`, `termin_absagen`,
     `termin_zuruecksetzen`, `termin_loeschen`), je eine Transaktion samt Protokoll. Eintragen/Ändern: Kunde per ID oder
     neu (angelegt mit der Adresse des Termins; fehlt einem Kunden die Anschrift, wird sie ergänzt), „Beleg vorbereiten:
     Quittung | Rechnung | Keinen“ legt den Entwurf ohne Nummer an bzw. gleicht ihn an (`rechnungen::vorbereitung_schreiben_in`,
     Termin und Kunde immer vom Termin; in der Maske ergänzte Positionen und ein eigener Betreff bleiben) bzw. verwirft ihn
     (Protokoll 'geloescht_entwurf'); ausgestellte Belege bleiben unberührt. „✓ Erledigt“ nur heute und Vergangenes,
     „Doch nicht erledigt“ (nicht mehr mit Beleg oder Einnahme), „Ohne Beleg abschließen“ (Entwurf verworfen),
     „Absagen“ (Grund optional an die Notiz, Entwurf verworfen – kein Storno), „Wieder einplanen“ (`termin_speichern` mit
     `wieder_einplanen`), Löschen nur abgesagter Termine ohne Bezüge (Protokoll 'geloescht'). „Rückgängig“ setzt Status,
     „ohne Beleg“ und Notiz zurück und legt verworfene Entwürfe neu an (`termin_zuruecksetzen`, geht nicht mehr, sobald es
     einen Beleg oder eine Einnahme gibt). Erfassen-Schublade mit Vorbelegung `termin`/`entwurf` (Hinweiszeile wie
     `terminHint`, fehlende Werte aus Termin und Entwurf): „Beleg erstellen“ stellt den Entwurf mit Nummer aus
     (`beleg_ausstellen` mit dessen ID; Leistungsdatum = Termin, Texte und Positionen bleiben, solange der Betrag passt;
     eine Rechnung ist dabei standardmäßig „noch offen“) und hakt den Termin ab; „Offene Rechnung zuordnen“
     (`beleg_bezahlt` mit `termin`) macht die bezahlte Rechnung über ihre Einnahme (`buchungen.termin_id`) zum Beleg des
     Termins; „Ohne eigenen Beleg“ (`buchung_anlegen` mit `termin_id`) schließt ihn „ohne Beleg“ ab – beide in derselben
     Transaktion, der Entwurf wird verworfen. Ein Termin hat höchstens einen gültigen Beleg bzw. eine Einnahme (Rust
     prüft das auch beim Ausstellen). Frontend: Seite `src/pages/Termine.tsx` (Heute & kommend · Erledigt · Alle mit Zählern,
     Wochenstreifen mit Sprung zum Tag, „Nachtragen“ mit „War der Termin?“ bzw. „Beleg fehlt“, Agenda nach Tagen, Beleg-Chip,
     „⋯“-Menü, `?t=<id>` und `?neu=1[&kunde=…&datum=…]`), Termin-Schublade `src/components/termine/TerminSchublade.tsx`
     (Kundenhinweis mit Notiz und Nachfrage bei gleichem Namen, Überschneidungen, Ø-Betrag je Leistung, Ansicht „Termin
     absagen“), Logik `src/lib/termine.ts` (+ Tests), Aktionen mit Toast und Rückgängig `lib/termin-aktionen.ts`, Daten
     `lib/queries/termine.ts`, `src/styles/termine.css`. Beleg-Maske eines vorbereiteten Belegs: „Quittung ausstellen“ bzw.
     „Rechnung schreiben“ öffnet die Erfassen-Schublade mit diesem Entwurf (ungespeicherte Änderungen werden vorher
     gespeichert), ebenso „Quittung ausstellen …“ im Status-Menü der Liste – kein zweiter Ausstell-Weg. Seitenleiste:
     Zähler heute bzw. rot nachzutragen und erledigt ohne Beleg. Kunden-Schublade: „Termin eintragen“ im Fuß, Termin-Hinweise
     und Termine im Verlauf führen zum Termin; eine zugeordnete Rechnung deckt im Verlauf ihren Termin ab. Befehlspalette
     „Termin eintragen“ ohne Phasen-Hinweis. Apple Kalender und Mitteilung am Morgen folgen mit Phase 7. Keine Migration.
     **Auf dem Mac prüfen:** Termin für einen neuen Namen mit Adresse und „Quittung“ eintragen ⇒ Kunde mit Adresse angelegt,
     unter Belege → Offen „Vorbereitet · Termin …“, keine Nummer verbraucht; Termin verschieben bzw.
     Leistung/Betrag ändern ⇒ Entwurf folgt, „Rechnung“ ⇒ Entwurf wird Rechnung, „Keinen“ ⇒ verworfen. Termin von heute
     „✓ Erledigt“ ⇒ Toast mit „Quittung ausstellen“ und Rückgängig (künftige Termine ohne Erledigt-Knopf); „Quittung
     ausstellen“ ⇒ Erfassen-Schublade vorbefüllt mit Hinweiszeile, Speichern ⇒ QU-Nummer am vorbereiteten Entwurf,
     Einnahme gebucht, Chip „QU-… ✓“. „Rechnung schreiben“ ⇒ „noch offen“. Erfassen zum Termin mit „Offene Rechnung
     zuordnen“ ⇒ Chip mit RE-Nummer, Entwurf weg; mit „Ohne eigenen Beleg“ ⇒ Chip „bezahlt ohne Beleg“. Vergangener
     geplanter Termin ⇒ „Nachtragen“ und roter Zähler; erledigt ohne Beleg ⇒ „Beleg fehlt“, „Ohne Beleg abschließen“ mit
     Rückgängig. Absagen mit Grund ⇒ Notiz ergänzt, Entwurf verworfen, Rückgängig holt beides zurück; „Wieder einplanen“;
     abgesagten Termin löschen. Beleg-Maske eines vorbereiteten Belegs zeigt „Quittung ausstellen“ statt „Finalisieren“.
     Kunden-Schublade „Termin eintragen“; ⌘K „Termin eintragen“ und Suchtreffer öffnen die Schublade. Einträge im Protokoll.
  5. Vorlagen-Seite als Baukasten (§7.0, Prototyp `#/vorlagen`) – **erledigt (Branch `phase-3-vorlagen-baukasten`)**:
     `src/pages/Vorlagen.tsx` (+ `src/styles/vorlagen.css`), Art auch aus der Adresse
     (`#/belege/vorlagen?art=rechnung|quittung|angebot|eigenbeleg`, ohne Angabe die zuletzt gewählte). Links die
     Bausteinliste (Griff zum Ziehen über Zeiger-Ereignisse – kein HTML5-DnD, die Mac-App fängt Drops am Fenster ab –,
     ↑/↓ auf dem Griff und in der Einstellungskarte, Auge = `aus`, × mit Rückgängig), „+ Baustein hinzufügen“ (Palette
     nach `BAUSTEINE[typ].arten`, eingefügt unter dem ausgewählten), Einstellungen aus `BAUSTEINE[typ].felder` mit
     Platzhalter-Chips (`{name}` an der Schreibmarke) und der Pflichtangaben-Check mit Beispieldaten. Rechts die
     Live-Vorschau (Klick ins Blatt wählt den Baustein), „PDF“ wie der Testbeleg (Entwurf ohne Nummer, Fehler mit Baustein
     und Zeile) und „LaTeX“ (main.tex nur lesen, `src/lib/latex/hervorheben.ts`). Beispieldaten für alle vier Arten:
     `beispielbeleg()` in `lib/vorlagen/beispiel.ts` (eigene Firmendaten, sobald Name oder Inhaber eingetragen sind).
     Logik in `src/lib/vorlagen/baukasten.ts` (einfügen, entfernen, ausblenden, verschieben, ziehen, Platzhalter,
     `nurErlaubte`). **Tabelle `vorlagen`:** nur eigene Kopien, je Art eine Zeile („Meine Rechnung“, „Meine Quittung“,
     „Mein Angebot“, „Mein Eigenbeleg“), angelegt bei der ersten Änderung am Standard, danach automatisch gespeichert
     (600 ms entprellt, beim Verlassen sofort). `ist_standard` = 1 heißt „diese Kopie ist die Vorlage der Art“;
     „Zurücksetzen“ setzt 0 statt zu löschen (Rückgängig, `rechnungen.vorlage_id` bleibt gültig), die nächste Änderung nimmt
     dieselbe Zeile wieder. Geschrieben aus dem Frontend über `nacheinander`, protokolliert (tabelle 'vorlagen', nur
     geänderte Felder). Schnittstelle für die Beleg-Maske in `src/lib/queries/vorlagen.ts`: `ladeAktiveBausteine(art)` und
     `ladeVorlagenFuerArt(art)` (Standard mit `id` null + aktive eigene Kopie, Feld `aktiv`); beim Finalisieren die
     Bausteine in den Schnappschuss einfrieren. Im Browser ohne Datenbank: Standardvorlagen, nichts wird gespeichert.
     **Auf dem Mac prüfen:** Ziehen in der Liste, erste Änderung ⇒ „Meine …“ und „gespeichert“, nach Neustart noch da,
     Zurücksetzen mit Rückgängig, Steuerhinweis entfernen ⇒ Check rot, „PDF“ von der Vorlagen-Seite, Einträge im
     Protokoll. **Vorschau mit einem echten Beleg – erledigt (Branch `vorlagen-echter-beleg`, #32):** Umschalter
     „Beispiel · Letzter Beleg“ über dem Blatt (nur, wenn es einen Beleg der Art gibt; Auswahl je Art in localStorage
     `kladdy.vorlagen.v1`, Standard Beispiel). Logik in `src/lib/vorlagen/vorschau.ts`: `letzterBeleg` = neuester
     ausgestellter Beleg der Art (Belegdatum, dann ID; Stornobelege zählen nicht), sonst der neueste Entwurf; geladen wie in
     der Beleg-Maske (`ladeBeleg` ⇒ `ausgestellterBeleg` bzw. `formularAusEntwurf` ⇒ `formularZuDokument`), gezeigt mit den
     aktuellen Bausteinen, dem aktuellen Logo und der aktuellen Akzentfarbe. GoBD: nur gelesen, ohne Nummer (Wasserzeichen
     ENTWURF, `{nr}` = „Entwurf“), „PDF“ landet wie bisher nur im Cache, nichts wird abgelegt; Schnappschuss und abgelegtes
     PDF des Belegs bleiben unverändert. Pflichtangaben-Check prüft mit denselben Daten. Keine Migration nötig
  6. GiroCode (EPC-QR, §6.6) – **erledigt (Branch `phase-3-girocode`, auf Teil 1)**: `src/lib/girocode/` –
     `qr.ts` (TS-Port des Encoders aus `prototyp/js/qr.js`: Byte-Modus UTF-8, Version 1–40, Reed-Solomon, acht Masken
     mit Strafpunkten ⇒ Modulmatrix + SVG mit `crispEdges`), `epc.ts` (EPC069-12 Version 002: BIC optional, Name max. 70,
     `EUR153.00` aus Cent ohne Float, 0,01–999.999.999,99 €, Zweck max. 140, max. 331 Byte, Umbrüche in Werten werden
     Leerzeichen; IBAN/BIC über `ibanFehler`/`feldFehler` aus `lib/firma.ts`), `png.ts` (eigener PNG-Schreiber: 1 Bit,
     Palette weiß/#111111, 10 px je Modul, zlib ohne Kompression), `girocode.ts` (`girocodeFuer(doc)` ⇒ `{ ok, payload,
     matrix, svg }` oder `{ ok: false, fehler }` für das Formular der Beleg-Maske – Fehler nie auf dem Blatt; Inhalt aus
     dem Firmen-Schnappschuss, Name sonst Inhaber, Gesamtbetrag, Zweck = Rechnungsnummer bzw. „Entwurf“, Stufe M;
     `girocodeMoeglich` = Rechnung und nicht `quittiert`; `qrGroesseMm` 18–45 mm). Vorschau: Baustein „Zahlung“ zeigt
     den Code rechts im Bankkasten (ohne Kasten rechtsbündig) mit „Mit der Banking-App scannen und bezahlen“, Farbe
     `--qr` in `blatt.css`. PDF: Makro `\GiroCode` (`girocode.png` oder leer), main.tex bindet den Code nur bei gesetztem
     Makro ein (Layout wie die Vorschau), die PNG liefern `belegAssets(doc, bausteine)` bzw. `belegTex(…).assets` –
     wer einen Beleg setzt, gibt `assets` immer mit. Testbeleg trägt den Code bzw. nennt den Grund, warum er fehlt.
     Tests: Payload, Prüfungen, QR-Aufbau und Rück-Dekodierung mit eigenem Decoder (Format-/Versionsinfo,
     Reed-Solomon-Syndrome, Byte-Modus; Version 1–13, alle Masken), PNG (Signatur, IHDR, CRCs, Pixel = Matrix).
     **Auf dem Mac prüfen:** Testrechnung aus dem PDF mit einer Banking-App scannen (Empfänger, IBAN, Betrag 162,98 €,
     Zweck „Entwurf“; nach Teil 2 mit echter Rechnungsnummer), Code im PDF scharf und so groß wie in der Vorschau.
     Keine Migration nötig
  7. Beleg-Drop mit Erkennung (§6.4) – **erledigt (Branch `phase-3-belegerkennung`, auf Teil 3)**: `src/lib/erkennung/`:
     `regeln.ts` (Port von `prototyp/js/beleg.js`: Betrag, Datum, Lastschrift ⇒ Abbuchungstag als Zahlungsdatum +
     Rechnungsdatum als `belegdatum`, Rechnungs-/Bonnummer, Geschäft, Kategorie aus Historie/Stichworten, Beschreibung,
     eigene Belege ⇒ Einnahme, Dateiname füllt Lücken; je Feld Herkunft `pdf`/`dateiname`), `pdftext.ts` (`pdfjs-dist`
     6.4 Legacy-Build, Worker per Vite-`?url`, erste 3 Seiten, Zeitlimit), `zeilen.ts` (Textstücke ⇒ Zeilen),
     `pdfreparatur.ts` (Rettung für PDFs mit Objekten nur im Objekt-Stream, z. B. `Rechnung_Telekom.pdf`),
     `erkennen.ts` (Ablauf; Bytes über den neuen Rust-Command `beleg_pdf_lesen`; Fotos/XML nur Dateiname, Vision folgt in
     Phase 7), `anwenden.ts` (füllt nur leere bzw. unveränderte Felder). `lib/belegablage.ts` startet die Erkennung nach
     `beleg_pruefen` im Hintergrund, Ergebnis in `useErfassen.erkennung`; die Schublade zeigt oben „Erkannt: …“ und an
     den Feldern „aus PDF“/„aus Dateiname“ (`components/erfassen/BelegErkennung.tsx`). Tests lesen die vier
     Beispielbelege auch mit echtem pdf.js. Keine Migration. **Auf dem Mac prüfen:** die vier Beispielbelege aufs Fenster
     ziehen (einmal per ⌘O): Bauhaus ⇒ 47,83 € · 14.09.2026 · Bauhaus · Produkte & Material, Nr. 4711 · Gartencenter ⇒
     56,43 € · 05.10.2026 · Gartencenter Blütenreich GmbH · Aral ⇒ 78,95 € · 07.10.2026 · Aral (mit Demo-Daten „Aral
     Tankstelle“) · Sprit & Fahrzeug · Telekom (Lastschrift) ⇒ 39,95 €, Zahlungsdatum 20.10.2026 mit Hinweis
     „Rechnungsdatum 05.10.2026 · abgebucht am 20.10.2026“, nach dem Speichern `belegdatum` 2026-10-05. Außerdem: Marken
     verschwinden beim Ändern, ein getippter Betrag bleibt beim Drop auf die offene Schublade stehen, ein Foto bringt
     nur Werte aus dem Dateinamen, und im Release-Build lädt der pdf.js-Worker.
- **Firmenlogo** (offen aus Phase 1, §6.10, §9.7) – **erledigt (Branch `firmenlogo`, auf Phase 3 Teil 4)**: Rust
  `src-tauri/src/firmenlogo.rs`: `firmenlogo_quelle_lesen` (nur PNG/JPG/SVG/WebP bis 10 MB, nur lesen),
  `firmenlogo_ablegen` (PNG prüfen – Signatur, erster Block IHDR mit höchstens 720 × 240 px, IEND, bis 2 MB – und als
  `<appDataDir>/assets/logo-<sha256>.png` ablegen; im Dev `assets-dev/`, im Demo-Modus `assets-dev-demo/`, das mit den
  Demo-Daten entfernt wird; schreibgeschützt, nie überschrieben, nie gelöscht), `firmenlogo_lesen` (nur über den
  Dateinamen, der Inhalt muss zur Prüfsumme passen). Frontend: `src/lib/firmenlogo.ts` (Bildtypen, Zielgröße,
  Dateiname), `src/lib/logoablage.ts` (Dialog, Drop, Canvas verkleinert auf höchstens 720 × 240 px mit Transparenz,
  „Rückgängig“, Blob-URL je Datei), `src/lib/queries/firmenlogo.ts` (Einstellung `firmenlogo` mit Protokoll, Bytes je
  Name gemerkt). Einstellungen › Firma: Kachel mit Vorschau (Klick = Dialog, Bild daraufziehen), „Logo hochladen …“ bzw.
  „Anderes Logo …“, „Zurücksetzen“, beides mit „Rückgängig“. Die Kachel ist eine eigene Dropzone (`setzeDropZone` in
  `lib/belegablage.ts`): nur Drops über ihr gehen ans Logo (Position aus dem Tauri-Ereignis, auf dem Mac schon in
  Punkten), alle anderen öffnen wie bisher die Erfassen-Schublade; über der Kachel leuchtet sie und das Overlay bleibt
  weg. Seitenleiste: Logo auf weißer Kachel (`components/ui/Firmenlogo.tsx`). Belege: `BelegDokument.logo` (Dateiname)
  kommt in Maske und Erfassen-Schublade aus der Einstellung und wird beim Ausstellen mit eingefroren
  (`snapshot_json.dokument.logo`, Rust reicht es unverändert durch, Stornobelege übernehmen es). Das Blatt zeigt es im
  Baustein „Kopf“, im PDF ist `\LogoDatei` = `logo.png` und die Bytes gehen als Asset mit (`belegLogo` +
  `belegTex(…, logo)` beim Ausstellen/Nachholen, Entwurf drucken, Vorlagen-Seite und Testbeleg). Ausgestellte Belege
  nehmen immer das Logo aus ihrem Schnappschuss; fehlt die Datei, scheitert ihr PDF mit Meldung, statt ohne Logo
  abgelegt zu werden. Belege ohne Schnappschuss bzw. ohne Logo-Feld bleiben ohne Logo. Im Browser: App-Symbol, kein
  Fehler. Keine Migration.
  **Auf dem Mac prüfen:** PNG, JPG, SVG und WebP über „Logo hochladen …“ und per Drop auf die Kachel ⇒ Logo oben links
  auf weißer Kachel (Hell und Dunkel), Toast „Logo übernommen“ mit „Rückgängig“; eine PDF auf die Kachel ⇒ Meldung, keine
  Schublade; Datei neben die Kachel ⇒ Erfassen-Schublade wie bisher; während des Ziehens über der Kachel leuchtet sie und
  das Overlay verschwindet (trifft die Position nicht, liegt es an der Umrechnung in `dropPunkt`); großes Foto ⇒ Datei in
  `assets-dev/` mit höchstens 720 × 240 px; Vorschau in Beleg-Maske und Vorlagen und das Testbeleg-PDF zeigen das Logo
  (scharf, wie in der Vorschau); Rechnung ausstellen, danach Logo wechseln bzw. zurücksetzen ⇒ die ausgestellte Rechnung
  zeigt in der Maske weiter das alte Logo, neue Belege das neue; „Zurücksetzen“ ⇒ App-Symbol, „Rückgängig“ holt das Logo
  zurück; Einträge `firmenlogo` im Protokoll; im Demo-Modus eigenes Logo, „Demo-Daten entfernen“ räumt es weg.
- **Vorlagen-Galerie** (§7.0) – **erledigt (Branch `vorlagen-galerie`)**: mehrere mitgelieferte Designs je Art
  (`STANDARD_VORLAGEN[art]` = Liste aus Schlüssel, Name, Beschreibung, Bausteinen; `standardVorlage(art, design)`,
  Unbekanntes ⇒ „Klassisch“), neues Quittungs-Design „Formular“. Migration `0010_vorlagen_basis` (`vorlagen.basis`, alte
  Kopien ⇒ `klassisch`; Sicherung davor wie immer automatisch). Aktives Design je Art in der Einstellung `vorlagen_design`
  (protokolliert, `einstellungAendern` liest und schreibt im selben Auftrag). `src/lib/queries/vorlagen.ts`:
  `ladeEigeneVorlage(art, basis)`, `ladeEigeneVorlagen`, `ladeAktivesDesign`/`speichereAktivesDesign`,
  `ladeAktiveBausteine`, `ladeVorlagenFuerArt` (je Design eine Wahl mit `design`), `speichereVorlage(art, bausteine,
  basis)`, `vorlageZuruecksetzen(art, basis)`. Neue Bausteine „Firmenkopf (Text)“ und „Rahmen“, neue Einstellungen
  (Titel in Versalien, Quittungsangaben „Formular“, Unterschrift „Eine Linie“, Größe „Sehr klein“), Makro
  `\ZahlungswegKurz` in daten.tex. Nebenbei behoben: Fett wurde im PDF als Fett-Kursiv gesetzt (Schriftschnitte jetzt
  ausdrücklich in der Präambel), zwei Unterschriftsspalten rutschten im PDF untereinander (jetzt `\hfill`), ein Logo im
  Firmenkopf geht als Asset mit. Duplizieren nimmt das aktive Design der Art.
  **Auf dem Mac prüfen:** Vorlagen › Quittung: Leiste „Klassisch · Formular“, „Formular“ zeigt den Quittungsblock;
  „Diese verwenden“ ⇒ Toast, Haken wandert, neue Quittung (Erfassen-Schublade und Maske) ist vorbelegt mit „Formular“;
  Formular ändern ⇒ „Meine Quittung (Formular)“, „angepasst“, aktives Design bleibt; „Zurücksetzen“ nur beim gezeigten
  Design, mit Rückgängig; nach Neustart ist das zuletzt gezeigte Design wieder da; Bleistift in der Beleg-Maske öffnet
  das Design des Belegs; „PDF“ auf der Vorlagen-Seite und eine ausgestellte Formular-Quittung sehen aus wie die Vorschau
  (gestrichelter Rahmen, gewählter Zahlungsweg angekreuzt), ohne Telefon fällt die Zeile weg; Pflichtangaben-Check grün,
  ohne § 19-Baustein rot; alte Entwürfe und ausgestellte Belege unverändert; die Migration legt vorher eine Sicherung an
  (`sicherungen/vor-migration`); Einträge `vorlagen_design` und `vorlagen` im Protokoll.
- **Formatierung in Vorlagen** (§7.0) – **erledigt (Branch `vorlagen-formatierung`)**: fett, kursiv und unterstrichen in
  allen Text- und Textfeld-Einstellungen, gespeichert als Markup `<b>`/`<i>`/`<u>` im Text (keine Migration). Neu:
  `src/lib/vorlagen/formatierung.ts` (Lesen, feste Form, Klartext, Rechnen mit Stellen, Platzhalter ersetzen ohne HTML),
  `editordom.ts` (DOM des Editors ⇄ Läufe), `src/components/belege/FormatEditor.tsx` (contenteditable mit eigener
  Leiste, Chips und Rückgängig). `Blatt.tsx` macht Texte auf der Vorlagen-Seite klickbar, `vorlage.ts` setzt
  `\textbf`/`\textit`/`\uline` (Paket `ulem`), Pflichtangaben-Check, `texte()` und Zusammenfassung arbeiten auf Klartext.
  **Auf dem Mac prüfen:** Vorlagen › Rechnung, Vorschau: Klick auf den Freitext ⇒ Umriss, Leiste „F · K · U“ darüber,
  Schreibmarke an der Klickstelle; tippen; Wort markieren ⇒ F/K/U und ⌘B/⌘I/⌘U schalten, Knopf zeigt den Zustand;
  Chip `{einleitung}` mit Backspace als Ganzes weg, `{kunde}` tippen ⇒ Chip; Enter im Freitext = neue Zeile, im Titel =
  fertig; Esc und Klick daneben beenden; „gespeichert“ erscheint, Rückgängig in der Leiste und ⌘Z im Feld; Eintrag
  `vorlagen` im Protokoll; Einstellungen links: dieselbe Formatierung, Platzhalter-Chips fügen an der Schreibmarke ein;
  Ziehen in der Bausteinliste geht weiter; „PDF“ zeigt fett/kursiv/unterstrichen wie die Vorschau (auch Quittung
  „Formular“); ein Kunde „<b>Test</b>“ erscheint wörtlich; ⌘K und ⌘N funktionieren weiter, auch während ein Text bearbeitet
  wird; Einfügen von formatiertem Text aus einer anderen App kommt als reiner Text an.
- **Tectonic mitgeliefert** (§3.1, §3.2) – **erledigt (Branch `tectonic-mitgeliefert`), später ersetzt durch Typst (Entscheidung vom 30.11.2026, §7.10)**: Sidecar über
  `bundle.externalBin` (`binaries/tectonic`), geholt von `scripts/tectonic-holen.sh` (Tectonic 0.17.0, feste SHA-256,
  idempotent). `tectonic.rs`: `mitgeliefert()` = `tectonic` neben `current_exe()` (`sidecar_neben`, getestet), eine
  gemeinsame Meldung `NICHT_GEFUNDEN` für Einstellungen und `compile_latex` ohne Terminal-Anleitung (neu installieren
  oder Pfad wählen). Aufruf weiter mit `--untrusted`. Keine Migration.
  **Auf dem Mac prüfen:** `npm run tauri dev` lädt beim ersten Mal Tectonic (Zeile „Lade Tectonic 0.17.0 …“), danach
  nicht mehr; Einstellungen › Daten zeigt „mit Kladdy geliefert“ und den Pfad `…/target/debug/tectonic`, „Prüfen“ ⇒
  „Tectonic 0.17.0“; „PDF“ auf der Vorlagen-Seite und der Testbeleg setzen ein PDF; mit `npm run tauri build` gebaute
  `Kladdy.app` enthält `Contents/MacOS/tectonic` und setzt PDFs auch auf einem Mac ohne Homebrew-Tectonic (zweites
  Benutzerkonto, App aus der `.dmg` nach „Dennoch öffnen“).
- **Eigene Vorlagen und Quittungsangaben einzeln** (§7.0) – **erledigt (Branch `tectonic-mitgeliefert`)**: mehrere
  benannte eigene Vorlagen je Art neben den Designs (`src/lib/vorlagen/eigene.ts`, `src/lib/queries/vorlagen.ts` neu:
  `ladeEigeneVorlagen`, `ladeVorlagenFuerArt`, `ladeAktiveWahl`, `vorlageAnlegen`, `speichereVorlage(id, …)`,
  `vorlageUmbenennen`, `vorlageEntfernen`, `vorlageWiederherstellen`, `speichereAktiveVorlage`). Migration
  `0011_vorlagen_eigene` (`vorlagen.archiviert`; alte aktive Kopien ⇒ `vorlagen_design` = `eigen:<id>`, Entwürfe ⇒
  `vorlage_id`). Quittungsangaben: sechs Schalter, Blatt und LaTeX gleich, Pflichtangaben-Check und Kurzinfo folgen.
  Hinweis auf Einstellungen › Firma auf der Vorlagen-Seite. `einstellungAendernDirekt` für Einstellungen innerhalb eines
  Schreibauftrags. Nebenbei behoben: zwei Kacheln im PDF-Raster rutschten durch Rundung untereinander (letzte Spalte
  nimmt jetzt den Rest der Zeile).
  **Auf dem Mac prüfen:** Update mit vorhandener „Meine Quittung“ ⇒ Sicherung `vor-migration`, „Meine Quittung“ steht
  als eigene Vorlage in der Leiste und ist aktiv, falls „Klassisch“ aktiv war; neue Quittung sieht aus wie vorher;
  „Neue Vorlage“ ⇒ Name „Quittung Garten“, Enter ⇒ gezeigt, nicht aktiv; doppelter oder leerer Name ⇒ Meldung;
  umbenennen (Stift); „Diese verwenden“ ⇒ Haken wandert, Erfassen-Schublade und Beleg-Maske vorbelegt; Entwurf mit
  „Quittung Garten“ speichern, neu öffnen ⇒ Auswahl bleibt; entfernen ⇒ Toast „Rückgängig“ holt sie (und den Haken)
  zurück; ohne Rückgängig zeigt der Entwurf „Quittung Garten (entfernt)“; „Klassisch“ ändern ⇒ „Meine Quittung 2“ entsteht,
  „Klassisch“ bleibt unverändert; Quittungsangaben: „Datum“ aus ⇒ Vorschau und „PDF“ ohne Datum, Pflichtangaben rot mit
  Hinweis; alle aus ⇒ Baustein-Kurzinfo „Alle Angaben abgeschaltet – druckt nichts“, nichts auf dem Blatt; Kacheln mit
  zwei Angaben ⇒ zwei gleich breite Kacheln; Hinweis „Einstellungen › Firma“ öffnet die Firmendaten; alles im Protokoll.
- **Blanko-Quittung zum Ausfüllen von Hand** (§7.0) – **erledigt (Branch `tectonic-mitgeliefert`)**: Vorschau-Quelle
  „Blanko“ für Quittung und Eigenbeleg (Blatt und PDF: Firmendaten gedruckt, Werte als Schreiblinien, Kästchen leer,
  kein Wasserzeichen, keine Nummer), Pflichtangaben-Check im Blanko-Modus, Hinweis zum Buchen. Tests:
  `src/lib/vorlagen/blanko.test.ts`, `latex.test.ts` („Blanko-Formular“).
  **Auf dem Mac prüfen:** Vorlagen › Quittung ⇒ Umschalter „Blanko“ (auch ohne Belege); Klassisch und Formular zeigen
  Linien statt Werten, alle Kästchen leer, „Ort, Datum“ leer, kein ENTWURF; Steuernummer, Anschrift, § 19-Hinweis da;
  „PDF“ ⇒ `Kladdy-Blanko-Quittung.pdf` sieht aus wie die Vorschau, Linien lang genug zum Schreiben; Quittungsangabe
  „Datum“ aus ⇒ fehlt auch im Blanko, Pflichtangaben rot; Pflichtangaben sonst ohne Rot, Uhr-Symbol bei den
  Werten; Eigenbeleg ebenso; Rechnung und Angebot ohne „Blanko“; Auswahl bleibt nach Neustart je Art.
- **Blanko für alle Arten, Quittung zuerst, Menüpunkt „Belege“** (§6.1, §7.0) – **erledigt (Branch
  `vorlagen-blanko-standard`)**: Blanko auch für Rechnung und Angebot (leere Positionszeilen, Bankverbindung mit Linie
  für Betrag und Verwendungszweck, kein GiroCode); die Vorschau startet immer mit „Blanko“, Reihenfolge „Blanko ·
  Beispiel · Letzter Beleg“. Art-Reihenfolge überall Quittung · Rechnung · Angebot · Eigenbeleg, Vorlagen startet mit
  der Quittung. Menüpunkt „Rechnungen & Quittungen“ heißt jetzt „Belege“ (Suche findet ihn weiter über „Rechnung“,
  „Quittung“). Pflicht-Bausteine sind nur noch ein Hinweis („Pflichtangabe“, mit der Angabe), keiner ist gesperrt.
  **Auf dem Mac prüfen:** Menü zeigt „Belege“; Vorlagen öffnet die Quittung in „Blanko“; Rechnung › Blanko mit vier
  leeren Positionszeilen, „PDF“ ⇒ `Kladdy-Blanko-Rechnung.pdf` ohne GiroCode; „Beispiel“ wählen, Seite verlassen ⇒
  wieder Blanko; Baustein mit „Pflichtangabe“ lässt sich ausblenden/entfernen, Pflichtangaben-Check wird rot.
- **Offen aus Phase 1 (Teil 1+2):** Regelbesteuerung wirkt noch nicht auf Buchungen/Belege.
- **Aus Phase 1 nachgeholt:** Kategorien bearbeiten, optionale Kategorien und EÜR-Zuordnung pro Jahr – **erledigt (Branch
  `kategorien-euer`, auf dem Ende der Phase-3-Kette)**: Migration `0008_kategorien` (Katalog Abschreibungen (AfA), Bewirtung 70 %, Geschenke, Homeoffice,
  ausgeblendet = `archiviert = 1` wie vom Nutzer Ausgeblendetes, kein eigenes Katalog-Kennzeichen; Tabelle
  `euer_zuordnung (jahr, kategorie_id, euer_bereich, euer_zeile)` mit Startwerten 2026: Bereich NULL = wie die Kategorie,
  Zeilen leer, bis sie im Formular des Jahres geprüft sind; Trigger: je Art bleibt eine Kategorie sichtbar, die Art einer
  benutzten Kategorie steht fest; Index `buchungen_kategorie_id`). Einstellungen › Steuern, seit 13.12.2026 die Kategorien
  unter Einstellungen › Ein- & Ausgänge (`src/pages/einstellungen/Kategorien.tsx`): Kategorien je Art mit Symbol, Stichworten, EÜR-Bereich, abziehbar %,
  KU-Umsatz und Wareneingangsbuch; hinzufügen, bearbeiten (die Art steht nach dem Anlegen fest), aus- und einblenden mit
  Rückgängig, nie löschen. EÜR-Zuordnung je Jahr (Zeile der Anlage EÜR, bei Bedarf eigener Bereich; Speichern beim
  Verlassen wie die Kennwerte; „Jahr anlegen“ kopiert das Vorjahr; ein Jahr ohne Zuordnung nimmt die des nächstälteren).
  Geschrieben wird wie bei den übrigen Einstellungen (je Änderung ein SQL-Befehl plus Protokoll in der Schreib-Warteschlange,
  Regeln über mehrere Zeilen im Befehl selbst, Trigger als letzte Sicherung) in `src/lib/queries/kategorien.ts`, Logik in
  `src/lib/kategorien.ts`. Erfassen-Schublade: beim Bearbeiten bleibt eine inzwischen ausgeblendete Kategorie wählbar;
  der Filter in Ein- & Ausgänge bietet auch ausgeblendete Kategorien mit Buchungen an. **Phase 5:** Die EÜR liest
  `ladeEuerZuordnung(jahr)` (alle Kategorien, auch ausgeblendete); beim Festschreiben eines Jahres dessen Zuordnung
  einfrieren (Bereich NULL ⇒ Bereich der Kategorie eintragen), sonst wirkt eine spätere Änderung am EÜR-Bereich einer
  Kategorie auch auf alte Jahre. AfA und Homeoffice sind für das Anlagen- bzw. Pauschalen-Modul gedacht (`art` 'afa' bzw.
  'pauschale'); eingeblendet lassen sie sich bis dahin auch für normale Zahlungen wählen.
- **Wiederkehrende Zahlungen** (§6.1, §6.3, §6.4, §6.9.2, §6.10, Entscheidung vom 13.12.2026; Phase-7-Punkt
  „Wiederkehrende Buchungen“) – **erledigt (Branch `termine-kalender`)**: Die „wiederkehrenden Kosten“ der Liquidität
  heißen „Wiederkehrende Zahlungen“ und werden nur noch in **Einstellungen › Ein- & Ausgänge** gepflegt (Karte nach
  „Häufige Einträge“, `src/pages/einstellungen/Wiederkehrend.tsx`, Logik `src/lib/wiederkehrend.ts`); die Liquidität
  zeigt sie nur noch mit Link „In den Einstellungen bearbeiten“. Neu je Zahlung: Geschäft (Ausgaben), Kunde per ID
  (Einnahmen), Zahlungsweg, Rhythmus halbjährlich (alles in `vorlage_json`, keine Migration). **Fällig** in
  Ein- & Ausgänge über der Liste (`faelligeZahlungen` in `lib/liquiditaet.ts`), Hinweis „N Zahlungen fällig“ am Menüpunkt.
  „Buchen“ = Erfassen-Schublade vorbelegt (`Vorbelegung.wiederkehrend`), `buchung_anlegen` mit `wiederkehrend: { id,
  faellig }` bucht mit `wiederkehrend_id` und rückt in derselben Transaktion weiter (`liquiditaet::buchbar_pruefen` vor
  der Buchung, `gebucht_in` danach; veraltete Fälligkeit ⇒ Ablehnung, keine Nummer verbraucht). „Überspringen“ /
  „Rückgängig“: `wiederkehrend_ueberspringen`, `wiederkehrend_zuruecksetzen` (nur wenn unverändert). Monatsende gekappt
  (`naechster_termin` in Rust, `naechsteFaelligkeit` in TS). Storno ändert die Zahlung nicht; die Gegenbuchung trägt jetzt
  dieselbe `wiederkehrend_id` (Ø der Liquidität zählt sie −1); der Ø zieht nur Termine vor der nächsten Fälligkeit ab.
  Tests: `liquiditaet.rs` (Buchen + Weiterrücken, Idempotenz, 31. ⇒ 28.2. ⇒ 31.3., halbjährlich 31.8. ⇒ 28.2. ⇒ 31.8.,
  Überspringen/Rückgängig, Storno, Löschsperre), `wiederkehrend.test.ts`, `liquiditaet.test.ts`.
  **Vorhandene Buchungen** (Erweiterung, gleiche Entscheidung): „Wiederholen“ in der Erfassen-Schublade (neu bzw.
  Bearbeiten nicht festgeschriebener Zahlungen: nie · monatlich · vierteljährlich · halbjährlich · jährlich oder „Zu
  vorhandener zuordnen“, Fenster ± halber Schritt), „Gehört zu …“ mit „Verknüpfung lösen“, „Schon gebucht? Zuordnen“ in
  „Fällig“ (±10 Tage), Wiederholen-Symbol in der Liste, Zahl der Buchungen und „Pausieren“ in der Karte. Rust:
  `liquiditaet::wiederholen_in` (in `buchungen::anlegen_in`/`aendern_in`, dieselbe Transaktion), `wk_zuordnen`,
  `verknuepfung_loesen`, `im_fenster`; Commands `wiederkehrend_zuordnen`, `buchung_wiederkehrend_loesen`. Festgeschriebene
  Buchungen: Verknüpfung unveränderlich (Trigger aus 0004), nur „Als wiederkehrende Zahlung anlegen“ (Formular
  vorbelegt). Keine Migration. Liquidität: Zuordnen/Lösen ändert den Ø nicht (Test). Dazu Ein- & Ausgänge:
  Zeilenaktionen über **„⋯“** (`lib/buchung-menue.ts`, gemeinsames Menü `components/ui/MehrMenue.tsx` auch für Termine).
  Übergang: Zahlungen aus
  der Zeit davor mit einem Anker in der Vergangenheit erscheinen einmal als fällig mit „+N weitere“ – überspringen oder
  das Datum in den Einstellungen setzen.
  **Auf dem Mac prüfen:** Einstellungen › Ein- & Ausgänge › „+ Wiederkehrende Ausgabe“ „Handyvertrag“ 29,99 €, Geschäft,
  monatlich, nächste Fälligkeit heute ⇒ Ein- & Ausgänge zeigt „Fällig“ und der Menüpunkt „1 Zahlung fällig“; „Buchen“ ⇒
  Schublade ausgefüllt mit Hinweis, Speichern ⇒ Buchung in der Liste, „Fällig“ verschwindet, Toast nennt die nächste
  Fälligkeit; „Rückgängig“ ⇒ Buchung storniert, wieder fällig; „Überspringen“ ⇒ weg, „Rückgängig“ ⇒ wieder da; Datum auf
  den 31. eines Vormonats ⇒ „+N weitere fällig“; Löschen nach einer Buchung ⇒ Meldung „pausieren“; Schalter pausiert ⇒
  nicht mehr fällig; Einnahme mit Kunde „Name · K-0012“; Liquidität zeigt die Liste nur lesend, Link springt zur Karte;
  ⌘K „Dauerauftrag“ / „Abo“ / „halbjährlich“ findet die Karte; Protokoll zeigt die Änderungen der Fälligkeit.
  Vorhandene Buchungen: eine Ausgabe vom 31.01. bearbeiten, „Wiederholen: monatlich“ ⇒ Toast „… nächste Fälligkeit
  28.02.“, Karte zeigt „1 Buchung“ und „Pausieren“ statt 🗑, Zeile trägt das Wiederholen-Symbol; Schublade erneut ⇒
  „Gehört zu …“, „Verknüpfung lösen“ ⇒ Symbol weg, Zahlung bleibt; Handy von Hand erfassen, dann in „Fällig“ „Schon
  gebucht?“ ⇒ die Buchung steht oben, „Zuordnen“ ⇒ weitergerückt, „Rückgängig“ ⇒ wieder fällig; „Zu vorhandener
  zuordnen“ mit Datum weit weg von der Fälligkeit ⇒ Hinweis „Nur verknüpft“; festgeschriebene Buchung ⇒ nur „Als
  wiederkehrende Zahlung anlegen“ ⇒ Einstellungen mit vorbelegtem Formular, Rhythmus halbjährlich ⇒ Datum wandert mit.
  „⋯“ in der Liste: Hover/Tab zeigt den Knopf, Enter öffnet, ↑/↓, Esc zurück zum Knopf; gesperrte Zeile ⇒ Infozeile mit
  Grund; stornierte Zeile ⇒ nur „Löschen …“; schmales Fenster ⇒ nichts überdeckt den Betrag.
- **Updater überarbeitet** (eigener kleiner PR): Laden und Neustart getrennt, „Später“ ⇒ beim nächsten Start aktiv,
  im Dev nie installieren (Details §3.2 Punkt 5). v1.0.1 veröffentlicht (15.10.2026), Update von 1.0.0 aus getestet
  (noch mit dem alten Ablauf der 1.0.0); den neuen Ablauf zeigt erst das nächste Update ab 1.0.1.
- **Installation per Terminal** statt Download-Seite (eigener kleiner PR): `README.md` mit Befehl,
  `scripts/installieren.sh` (§3.2). Die Download-Seite (GitHub Pages) ist nach Phase 7 verschoben (optional,
  vielleicht später).
- **Sicherung vor Migration: Fehler sichtbar** (eigener kleiner PR, aus „Offen aus Phase 1“): Statt still abzubrechen
  startet die App, öffnet die Datenbank aber nicht (`datenbank_url` verweigert sie ⇒ keine Migration ohne Sicherung) und
  zeigt die Meldung aus `sicherung_status` (Schritt, Pfad, Systemfehler, was tun, Ort der Datenbank) als bleibenden
  Toast mit „Neu starten“ und als Ladefehler auf den Seiten.

### Phase 0 – Grundgerüst & Design
> Setze Phase 0 aus `ANLEITUNG.md` um: `git init`; Tauri-2-Projekt mit React + TypeScript + Vite (`npm create tauri-app@latest`);
> Fenster-Konfiguration für macOS (§3.1); Schriften lokal; Tokens und Komponenten-CSS aus §9; App-Shell (Seitenleiste, Topbar,
> leere Seiten für alle Bereiche, HashRouter); Hell/Dunkel mit Kreis-Übergang; Einstellungs-Schublade nur mit dem Abschnitt „Darstellung“
> (Themes, Akzent, Farbton, Radius, Schriftgröße, Dichte, Bewegung, Glas, Aurora, Plus/Minus, Monospace-Zahlen; in localStorage speichern).
> Native Menüleiste inkl. Bearbeiten-Menü. Starte die App und nenne mir die Prüfpunkte.

**Abnahme:** App startet · Ampel-Knöpfe überdecken nichts, Fenster lässt sich an der Kopfzeile ziehen · Kopfzeile wirkt durchgehend ·
Seitenleiste klappt ein/aus · Theme-Wechsel funktioniert in Hell und Dunkel · ⌘C/⌘V gehen in Textfeldern.

### Phase 1 – Datenbank & Buchungen
> Setze Phase 1 um: SQLite mit `tauri-plugin-sql` und der Migration aus §5; Standardkategorien aus §2.8; Steuer-Kennwerte 2026 aus §2.6;
> Einstellungen-Abschnitte „Firma“, „Steuern“, „Nummernkreise“; Seitenleiste mit den fünf Menüpunkten (§6.1); Seite „Ein- & Ausgänge“
> nach §6.3 (Tabelle, Filterleiste) und die **eine** Erfassen-Schublade nach §6.4 (Knopf im Kopf von Ein- & Ausgänge + ⌘N, Zahlungsweg-Kacheln,
> Beleg-Dropzone mit Rust-Command zum Ablegen + SHA-256, Drag & Drop aufs Fenster, Toasts, Protokoll-Tabelle);
> Kunden-Seite mit Verlauf (§6.8). Geld in Cent. Demo-Daten (ca. 450 Buchungen, 220 Kunden über 22 Monate) per Einstellung ladbar.
> Vitest-Tests für money.ts, numbering.ts.

**Abnahme:** Buchung in < 10 s erfassbar · es gibt genau einen Erfassen-Weg · Beleg wird abgelegt und lässt sich öffnen ·
Filter stimmen · Nummern lückenlos · Änderungen erscheinen im Protokoll · Kunde zeigt alle Besuche.

### Phase 2 – Auswertung: Überblick, Liquidität & Diagramme
> Setze Phase 2 um: SVG-Diagrammkomponenten nach §9.6 (BarChart, AreaChart, Donut, Sparkline, ChartTip, Legend) mit den
> Animationen aus §9.5; Seite „Auswertung“ mit großem Umschalter (§6.9, §9.3) und den Reitern **Überblick** nach §6.9.1
> (Status-Pillen, Zeitraum-Umschalter, KPI-Reihe mit Hochzählen, Diagramme) und **Liquidität** nach §6.9.2
> (Modell `prognose()` wie im Prototyp: kumulierter Überschuss ab heute, Prognosediagramm, Annahmen-Regler, Planposten,
> Tabelle der erwarteten Zahlungen je Kalenderwoche, einfache Pflege der wiederkehrenden Kosten als Liste in den Annahmen –
> Name, Betrag, Rhythmus, Tag); Reiter Kennzahlen und Steuer & Export vorerst als Platzhalter.
> (Seit 13.12.2026 werden die wiederkehrenden Zahlungen in Einstellungen › Ein- & Ausgänge gepflegt, die Liquidität zeigt
> sie nur noch, §6.9.2, §6.10.)
> Globale Suche/Befehlspalette (⌘K, §6.2).
> Orientiere dich an `referenz/prototyp` (#/auswertung und #/liquiditaet).

**Abnahme:** Zahlen im Überblick = Summen der gefilterten „Ein- & Ausgänge“ für denselben Zeitraum · Diagramme mit Hover-Tooltip ·
KU-Status springt bei Demo-Daten korrekt um · Liquidität: Regler wirken sofort, erwartete Zahlungen stimmen mit offenen Rechnungen
und Planposten überein · keine Statistik außerhalb der Auswertung.

### Phase 3 – Belege, Baukasten-Vorlagen, PDF, GiroCode
(Verlauf: LaTeX/Tectonic im Prompt ist ersetzt durch Typst, Entscheidung vom 30.11.2026, §7.7 bis §7.10.)
> Setze Phase 3 um: Rust-Command `compile_latex` (§7.2, Tectonic-Suche aus §3.1); `daten.tex`-Erzeugung + LaTeX-Escaping +
> Zahl-in-Worten mit Tests; Bausteine nach §7.0 mit je HTML-Darstellung (Vorschau) und LaTeX-Schnipsel (PDF), Standardvorlagen
> für Rechnung/Quittung/Angebot/Eigenbeleg (Aussehen wie §7.5/§7.6 und Prototyp) – erzeugte Vorlagen **kompilieren und reparieren**;
> Seite „Termine“ nach §6.5 (Agenda, Termin-Schublade, vorbereiteter Beleg als Entwurf ohne Nummer, Abhaken und danach „Quittung ausstellen“ über die Erfassen-Schublade mit `entwurf`,
> Absagen ohne Storno, Seitenleisten-Zähler); Seite „Belege“ nach §6.6 (Liste nach Nummern, Filter Alle · Offen ·
> Bezahlt, Zeitraum Monat · Jahr · Gesamt, Status-Menü am Badge, „Neu“-Menü, Button „Vorlagen“);
> Vorlagen-Seite als Baukasten (§7.0, Prototyp #/vorlagen); Beleg-Maske nach §6.6 (eine Maske für alle Arten, Live-Vorschau,
> Pflichtangaben-Check, Finalisieren als Transaktion in Rust, Stornorechnung, „bezahlt“ ⇒ Einnahme, Quittung, Eigenbeleg mit
> „Buchen“, Drucken/PDF, ⌘P); „Beleg zum Ertrag“ in der Erfassen-Schublade (§6.4: Quittung/Rechnung erstellen mit Vorlage und
> angezeigter Nummer, offene Rechnung zuordnen, unterschriebenes Exemplar als Schritt 2); GiroCode (EPC-QR) nach §6.6 mit Tests
> (Payload + Decodierbarkeit); Badge „überfällig“ in der Seitenleiste; Beleg-Drop auf das Fenster mit Erkennung (pdf.js-Text,
> Regeln wie `prototyp/js/beleg.js`).

**Abnahme:** Rechnung mit Sonderzeichen im Kundennamen (`Müller & Söhne 100%`) kompiliert · PDF sieht aus wie die Vorschau ·
GiroCode lässt sich mit einer Banking-App scannen (Betrag + Verwendungszweck stimmen) · Baustein entfernen ⇒ Pflichtangaben-Check
meldet es · nach dem Finalisieren nicht mehr änderbar · „bezahlt“ erzeugt genau eine Einnahme · PDF aufs Fenster ziehen ⇒ Formular
vorausgefüllt.

### Phase 4 – Kennzahlen mit Formeln
> Setze Phase 4 um: Formel-Engine nach §8.1–8.2 und §8.5 (Lexer, Pratt-Parser, Auswerter, Funktionen, Fehler mit Position und
> „meintest du …?“), umfangreiche Vitest-Tests; Seite „Kennzahlen“ nach §8.4 (CodeMirror mit Autovervollständigung, Live-Ergebnis,
> Erklären-Ansicht, Variablen) als Reiter der Auswertung; Beispiel-Kennzahlen aus §8.3 vorinstallieren; angeheftete Kennzahlen
> im Überblick mit Sparkline.

**Abnahme:** Alle Beispiel-Kennzahlen liefern plausible Werte mit Demo-Daten · Tippfehler zeigen hilfreiche Meldung ·
Zeitraumwechsel aktualisiert alle Kennzahlen.

### Phase 5 – Steuer & Export, Backup, GoBD
> Setze Phase 5 um: Reiter „Steuer & Export“ nach §6.9.4 (EÜR-Tabelle mit Monatsspalten, PDF über eine Typst-Vorlage „EÜR-Bericht“,
> CSV; ELSTER-Ausfüllhilfe mit Kopier-Knöpfen nach §2.9; Wareneingangsbuch; Kleinunternehmer-, Gewerbesteuer- und IHK-Check mit
> nächster Frist aus §2.7; ZIP-Export; Anlagen & AfA mit automatischen AfA-Buchungen; Jahresabschluss-Assistent);
> Festschreiben mit SQLite-Triggern; Storno-Buchungen; Backup nach §6.10 (umgesetzt 12.12.2026: Sicherung ins Ziel mit
> Belegdateien je einmal statt ZIP, täglich automatisch, Ziel wählen, Warnung bei gleichem Datenträger, Hinweis nach 7 Tagen,
> Wiederherstellen aus dem Ziel);
> Aufbewahrungsfristen je Beleg; Kunden „Löschen ab JJJJ“ und Anonymisieren nach §6.8/§2.10.

**Abnahme:** EÜR-Summe = Überschuss im Überblick · CSV öffnet sich in Numbers/Excel mit Umlauten und Dezimalkomma ·
festgeschriebene Buchung lässt sich nicht ändern (auch nicht per SQL) ·
Backup lässt sich in eine frische Installation zurückspielen · Backup-Ordner auf dem internen Laufwerk ⇒ Warnung und Punkt
am ⚙, auf einem USB-Stick ⇒ keine Warnung · Kunde mit Buchung von 2014 lässt sich anonymisieren, einer von 2026 nicht.

### Phase 6 – Download & Updates
> Setze Phase 6 nach §3.2 um: Bundle-Identifier festlegen, Ad-hoc-Signatur (`signingIdentity: "-"`), `.dmg` bauen;
> (Tectonic als Sidecar: entfallen, Typst ist eingebaut, §7.10); `tauri-plugin-updater` + `tauri-plugin-process` mit Update-Schlüssel, `createUpdaterArtifacts`,
> Endpoint auf `latest.json`; Update-Prüfung beim Start (max. 1×/Tag) und im Menü „Nach Updates suchen …“, Toast mit
> „Was ist neu“, Backup vor dem Update, Fortschritt, Neustart; GitHub-Action `tauri-action`, die bei einem Versions-Tag
> `.dmg`, Update-Paket und `latest.json` als Release veröffentlicht; `minimumSystemVersion` 14.0; Installationsbefehl im `README.md` (`scripts/installieren.sh`, §3.2, erledigt);
> „Über Kladdy“ mit Lizenzen und
> Willkommens-Dialog beim ersten Start (§6.10); `LICENSE` (MIT). Prüfe die Schritte gegen die aktuelle Tauri-Doku.

**Abnahme:** `.dmg` auf einem zweiten Mac (oder neuem Benutzerkonto) installierbar und nach einmaliger Freigabe startbar ·
PDF-Erzeugung funktioniert dort ohne Homebrew · Version 1.0.1 veröffentlicht ⇒ 1.0.0 meldet das Update, installiert es und
startet neu · alle Daten sind nach dem Update noch da · ein manipuliertes Update-Paket wird abgelehnt · der
Installationsbefehl aus dem `README.md` installiert die neue Version.

### Phase 7 – Komfort (optional, einzeln beauftragen)
- **DATEV-Export** (§2.9) für den Steuerberater: Buchungsstapel-CSV + Belege als ZIP, Kontenzuordnung je Kategorie
- **Bank-CSV-Import** mit Zuordnungsregeln („Verwendungszweck enthält ‚Telekom‘ ⇒ Sonstige Kosten“) und Dubletten-Erkennung;
  nur die geschäftlichen Zahlungen werden übernommen (das Konto ist meist zugleich das Privatkonto)
- ~~**Wiederkehrende Buchungen** (Handy, Versicherungen) monatlich automatisch als Ausgabe vorschlagen~~ – **erledigt**
  (13.12.2026) als „Wiederkehrende Zahlungen“: gepflegt in Einstellungen › Ein- & Ausgänge, fällige in Ein- & Ausgänge ›
  „Fällig“ mit „Buchen“ (Erfassen-Schublade vorbelegt) und „Überspringen“; gebucht wird nie automatisch (§6.3, §6.10)
- **E-Rechnung empfangen:** XRechnung (XML) und ZUGFeRD (PDF mit eingebettetem XML) importieren ⇒ Ausgabe vorausgefüllt,
  XML im Original archiviert, lesbare Ansicht
- **Texterkennung für Scans/Fotos** über das macOS-Vision-Framework (kleines Swift-Hilfsprogramm als Sidecar), ergänzt die PDF-Text-Erkennung aus Phase 3
- **Apple Kalender & Erinnerungen:** Termine per EventKit in einen eigenen Kalender „Kladdy“ schreiben (und Änderungen
  zurücklesen), Mitteilung am Morgen eines Termins
- **Mahnwesen:** Zahlungserinnerung/Mahnung als Vorlage, Erinnerung bei Überfälligkeit
- **Fahrtenliste** + Homeoffice-Tage-Kalender ⇒ automatische Pauschalen-Buchungen
- **Ziele:** Monatsumsatz-Ziel als Fortschrittsring im Überblick der Auswertung
- **App-Sperre** mit Touch ID / Passwort, verschlüsselte Backups
- **Notarisierung** mit Apple-Entwicklerkonto, damit die App ohne „Dennoch öffnen“ startet (§3.2)
- **Download-Seite** (GitHub Pages, vielleicht später): `referenz/download-seite/` nach `docs/` übernehmen,
  `KONFIG.github` auf `m0cki/Kladdy`, Impressum und Datenschutz ausfüllen, Settings → Pages (§3.2). Bis dahin
  reicht der Installationsbefehl im `README.md`

---

## 11. Inhalt für `CLAUDE.md`

```markdown
# Kladdy – Projektregeln

- Spezifikation: ANLEITUNG.md (immer die passende Sektion lesen, bevor du etwas baust).
- Visuelle/funktionale Referenz: referenz/prototyp (HTML-Prototyp). Neue Ansichten so aussehen und verhalten lassen wie dort.
- Sprache der UI: Deutsch. Datums-/Zahlenformat de-DE. Echtes Minuszeichen (−) in Anzeigen.
- Geld IMMER als Integer-Cent speichern und rechnen. Nie Floats für Beträge.
- Datum als 'YYYY-MM-DD'. EÜR-Zuordnung über zahlungsdatum (Zufluss/Abfluss).
- Design: ausschließlich Tokens/Komponenten aus ANLEITUNG §9 (CSS-Variablen). Keine Inline-Farben, kein Tailwind.
  Jede Aktion genau einmal: Erfassen NUR über „+ Erfassen“ im Kopf von Ein- & Ausgänge
  (⌘N von überall) bzw. Datei-Drop – kein Erfassen-Knopf in der Kopfzeile; andere Stellen öffnen höchstens
  dieselbe Schublade vorbelegt. Statistik (KPI-Kacheln, Summen, Diagramme) NUR in der Auswertung, nie in Listen.
  Menü: genau fünf Punkte (Ein- & Ausgänge · Termine · Belege · Kunden · Auswertung). Keine Konten/Kontostände,
  nur Zahlungsweg (bar/bank/paypal). Logo = Startseite; Einstellungen nur über ⚙.
- Diagramme: eigene SVG-Komponenten nach §9.6. Plus/Minus nie nur über Farbe.
- Formeln: eigener Parser, niemals eval/new Function.
- Typst: Nutzerwerte nur als JSON-Eingabedaten, nie in Typst-Quelltext einsetzen. Schriften eingebettet, keine Systemschriften.
- Kunden immer per ID verknüpfen, nie per Name. Kundenfelder: Vorschläge „Name · K-0012“, bei gleichem Namen nachfragen.
- GoBD: Festgeschriebene/finalisierte Daten nie ändern oder löschen → Storno. Jede Änderung ins Protokoll.
  Belegnummern trägt standardmäßig der Nutzer ein; doppelte Nummern und unübliche Zeichen sind nur Hinweise
  (Entscheidung vom 29.11.2026, Verantwortung nach § 14 UStG beim Nutzer); automatische Belegnummern optional per
  Einstellung. Buchungs- und Kundennummern bleiben automatisch und eindeutig. Nummern erst beim Ausstellen vergeben
  (Entwürfe, auch für Termine vorbereitete, haben keine Nummer), automatische atomar und nie wiederverwenden; leere
  Nummer erlaubt, dann ohne Nummer ausgestellt (nummer ''); Entwurf = nummer NULL. Belege immer per ID verknüpfen, nie
  per Nummer.
  Kundendaten beim Ausstellen als Schnappschuss in den Beleg. Belege nie überschreiben.
- Quittung = Zahlungsbestätigung, immer bezahlt (Standard bei Einnahmen); Rechnung = Zahlungsaufforderung, offen oder bezahlt.
- Mehrschritt-Vorgänge (finalisieren, stornieren, festschreiben, backup) als Rust-Command mit Transaktion.
- Datenbank nur in appDataDir, nie in iCloud Drive. Schema nur per nummerierter Migration ändern (Updates!), vorher Backup.
- Jede Migration: Fixture-Leiter-Test muss grün sein; ausgelieferte Migrationen nie ändern; gefährliche Statements nur mit
  Marker und eigenem Test (§5 „Datensicherheit bei Migrationen und Updates“).
- Updates: Update-Schlüssel nie ins Repository; Version in tauri.conf.json und package.json gleich halten.
- Datenschutz: kein Tracking, keine Telemetrie, keine externen Schriften. Netz nur für Update-Prüfung.
  Kunden mit Buchungen/Belegen erst nach Fristablauf anonymisieren (§2.10), nie vorher löschen.
- Tests: Vitest für lib/*, cargo test für Rust. Vor jedem Commit: npm run typecheck && npm test.
- Nach jeder Phase: App mit `npm run tauri dev` starten und Prüfpunkte nennen.
```

---

## 12. Weitere Ideen (Backlog)

**Komfort im Alltag**
- **Erfassen aus der Menüleiste** (Tray-Icon): öffnet dieselbe Erfassen-Schublade als Mini-Fenster (kein zweiter Erfassen-Weg)
- **Baustein „Arbeitskosten nach § 35a EStG“:** Positionen als Arbeit/Material markieren, auf der Rechnung „Enthaltene
  Arbeits- und Fahrtkosten: … €“ ausweisen – Mehrwert für Privatkunden bei Garten- und Hausarbeiten (§2.3)
- **Schnellrechner** (aus PowerAnalytic): schwebender Knopf unten rechts ⇒ Rechner-Panel mit Brutto ↔ Netto und
  Stundensatz; Klick auf einen Betrag übernimmt ihn. Nicht im Prototyp – nur bauen, wenn ausdrücklich gewünscht
- **Getrennte Konten (optional):** wer doch ein eigenes Geschäftskonto/Kasse führt, kann später Konten mit Anfangsbestand und Saldo zuschalten
- **Beleg-Postfach:** Ordner überwachen (z. B. `~/Downloads/Belege`), neue PDFs landen als „unzugeordnet“ in einer Inbox
- **„Fehlt noch“ erweitern:** zusätzlich zu „ohne Beleg“ (Ein- & Ausgänge) und „Offen“ (Rechnungen) z. B. Bewirtungen ohne
  Teilnehmer – als weiterer Filter bzw. Status-Pille, nicht als eigene Liste (jede Funktion genau einmal)
- **Tastatur zuerst:** alles per ⌘K erreichbar, Tabellen mit ↑/↓/↩ bedienbar

**Auswertung & Planung**
- **Was-wäre-wenn:** „Wenn ich ab Januar 10 € mehr pro Stunde nehme …“ (Formel mit veränderbaren Variablen)
- **Kunden-Ranking:** Umsatzanteil pro Kunde (Abhängigkeit von einem Großkunden erkennen)
- **Saisonalität:** Heatmap Umsatz nach Monat × Jahr
- **Steuer-Schätzer:** Einkommensteuer grob schätzen (mit Hinweis „unverbindlich“), um die Rücklage besser zu setzen

**Rechnungen**
- Angebote mit Gültigkeit, Annahme per Klick ⇒ Rechnung
- Mehrere Vorlagen-Designs als Galerie (minimal, klassisch, farbig)
- Mehr Bausteine: Bild/Foto, Tabelle frei, Bedingungen („nur zeigen, wenn Betrag > 250 €“)
- Später: ZUGFeRD-Ausgabe, falls die Regelbesteuerung kommt

**Sicherheit & Daten**
- Versionierte Backups (letzte 30 Tage), Integritätsprüfung (Hashes der Belege)
- Verfahrensdokumentation als vorausgefülltes PDF (GoBD empfiehlt eine; die App kann den Großteil selbst beschreiben)
- Verzeichnis der Verarbeitungstätigkeiten (Art. 30 DSGVO) als vorausgefülltes PDF (§2.10)
- „Alte Jahre aufräumen“: nach Ablauf der Fristen Belege, Buchungen und Kunden eines Jahres gesammelt löschen bzw. anonymisieren
- Time Machine erkennen (`tmutil latestbackup`): läuft sie regelmäßig auf ein externes Laufwerk, entfällt die Backup-Warnung

---

## 13. Quellen (Recherche 09.10.2026, nachgeprüft 12.10.2026)

- § 34a UStDV (Rechnungen von Kleinunternehmern): https://www.gesetze-im-internet.de/ustdv_1980/__34a.html
- § 14 UStG (Rechnungspflicht, Grundstücksleistungen jetzt Abs. 2 Satz 2 Nr. 3): https://www.gesetze-im-internet.de/ustg_1980/__14.html
- BMF-Schreiben vom 18.03.2025 zur Kleinunternehmerregelung: https://www.bundesfinanzministerium.de/Content/DE/Downloads/BMF_Schreiben/Steuerarten/Umsatzsteuer/Umsatzsteuer-Anwendungserlass/2025-03-18-sonderregelung-kleinunternehmer.pdf
- Tauri 2 Konfiguration (`trafficLightPosition`, `createUpdaterArtifacts`, `externalBin`): https://v2.tauri.app/reference/config/
- Tauri 2 Updater (Schlüssel, `latest.json`, Berechtigungen): https://v2.tauri.app/plugin/updater/
- Tauri-CLI 2.6.0 (Warnung bei Identifier mit Endung `.app`): https://v2.tauri.app/release/tauri-cli/v2.6.0/
- Homebrew-Formel Tectonic (Abhängigkeiten; Verlauf, ersetzt durch Typst 30.11.2026): https://formulae.brew.sh/formula/tectonic
- Kleinunternehmerregelung 2026, Grenzen 25.000/100.000 €: https://kostenlose-erechnung.de/ratgeber/kleinunternehmerregelung-2026/
- Kleinunternehmer 2026 Pflichten: https://pandotax.de/gruender/kleinunternehmerregelung-2026-umsatzgrenze-pflichten/
- Kleinunternehmer Steuer, Kleingewerbe vs. Kleinunternehmer: https://selbststaendigkeit.de/buchhaltung-fuer-gruender/kleinunternehmer-steuer/
- Wegfall USt-Erklärung ab 2024, Gewerbesteuer-Freibetrag: https://www.fastlancer.org/fastlancer-blog/kleinunternehmer-umsatzsteuererklaerung-pflicht/
- E-Rechnung für Kleinunternehmer: https://kostenlose-erechnung.de/ratgeber/e-rechnung-kleinunternehmer/
- E-Rechnungspflicht 2027 (800.000 €): https://kostenlose-erechnung.de/ratgeber/e-rechnungspflicht-2027-versandpflicht/
- Aufbewahrungsfristen nach BEG IV (8 Jahre): https://www.haufe.de/steuern/gesetzgebung-politik/viertes-buerokratieentlastungsgesetz_168_613390.html
- Rechnungspflichtangaben (IHK): https://www.frankfurt-main.ihk.de/recht/uebersicht-alle-rechtsthemen/steuerrecht/umsatzsteuer-national/rechnungen-pflichtangaben-in-der-rechnung-5195692
- Design-Vorlage: PowerAnalytic (`prototyp/styles.css`, `docs/DESIGN.md`, `docs/BAUSTEINE.md`), Stand 08.10.2026

Einige Kennwerte in §2.6/§2.7 (GWG-Nettoregel, Bewirtung, Geschenke, Pauschalen, IHK, § 141 AO, Fristen) stammen aus allgemeinem
Steuerwissen und wurden nur auf Plausibilität (Stand Oktober 2026), **nicht** einzeln gegen eine amtliche Quelle geprüft. Vor der ersten Steuererklärung mit der App bitte einmal von
einem Steuerberater oder im aktuellen ELSTER-Formular gegenprüfen.

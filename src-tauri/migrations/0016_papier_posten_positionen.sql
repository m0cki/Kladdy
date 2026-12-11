-- 0016: Papierbelege, Posten und Buchungspositionen (ANLEITUNG §5, §6.3, §6.4, §6.10, Entscheidung vom 11.12.2026).
-- NIE ÄNDERN, sobald sie ausgeliefert ist (Prüfsumme, siehe 0001).
-- Ablagevermerk „Papierbeleg abgeheftet“ für Ausgaben: Der Beleg liegt auf Papier im Ordner statt als Datei in Kladdy.
-- Wie eine angehängte Datei ist der Vermerk kein Buchungsinhalt und deshalb eine eigene Tabelle, keine Spalte in
-- `buchungen`: Die Festschreib-Trigger aus 0004 sperren jedes UPDATE festgeschriebener Buchungen, der Vermerk muss aber
-- jederzeit änderbar bleiben (wer heute „Papier“ anhakt, scannt morgen vielleicht doch ein). Gesetzt und entfernt nur
-- über Rust (src-tauri/src/papierbelege.rs) mit Protokoll ('neu' bzw. 'geloescht', datensatz_id = buchung_id).
-- Kein ON DELETE CASCADE: buchung_loeschen entfernt den Vermerk selbst (mit Protokoll), der Fremdschlüssel verhindert,
-- dass er still verwaist. Keine vorhandene Zeile wird geändert.
CREATE TABLE papierbelege (
  buchung_id INTEGER PRIMARY KEY REFERENCES buchungen(id),
  vermerkt_am TEXT NOT NULL
);

-- Posten (ANLEITUNG §5, §6.4, §6.10, Entscheidung vom 11.12.2026): hinterlegte Beschreibungen je Art, damit gleiche
-- Kosten und Einnahmen gleich heißen. Reine Eingabehilfe: Buchungen speichern weiter nur ihren Text
-- (`buchungen.beschreibung`), nichts verweist auf `posten.id`. Deshalb jederzeit änderbar und löschbar; geschrieben
-- aus Einstellungen › Steuern › Posten (src/lib/queries/posten.ts), jede Änderung ins Protokoll (tabelle 'posten').
-- Optional vorbelegt beim Auswählen: Kategorie (gleiche Art, im Code geprüft), Geschäft (nur Ausgaben) und ein
-- Standardbetrag in Cent. Der Text ist je Art eindeutig (im Code: getrimmt, Groß/klein egal; der Index fängt
-- zusätzlich ASCII-Groß/klein ab). Keine vorhandene Zeile wird geändert.
CREATE TABLE posten (
  id INTEGER PRIMARY KEY,
  typ TEXT NOT NULL CHECK (typ IN ('einnahme','ausgabe')),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  kategorie_id INTEGER REFERENCES kategorien(id),
  lieferant TEXT CHECK (lieferant IS NULL OR typ = 'ausgabe'),
  betrag_cent INTEGER CHECK (betrag_cent IS NULL OR (typeof(betrag_cent) = 'integer' AND betrag_cent >= 0)),
  sortierung INTEGER NOT NULL DEFAULT 0,
  erstellt_am TEXT NOT NULL,
  geaendert_am TEXT NOT NULL
);
CREATE UNIQUE INDEX posten_text ON posten (typ, text COLLATE NOCASE);

-- Buchungspositionen (ANLEITUNG §5, §6.3, §6.4, Entscheidung vom 11.12.2026): eine Ausgabe oder eine Einnahme ohne
-- eigenen Beleg darf in Positionen aufgeteilt sein (z. B. ein Baumarkt-Einkauf: Text und Zeilenbetrag brutto wie auf dem
-- Bon, keine Menge/Einheit, keine Kategorie je Zeile – die Kategorie gilt für die ganze Buchung). Optional: ohne Zeilen
-- ist die Buchung wie bisher; gespeichert wird erst ab zwei Positionen. Summe der Positionen = buchungen.betrag_cent,
-- geprüft in Rust (src-tauri/src/buchungspositionen.rs), nie still angepasst. Auswertung, EÜR und Export rechnen
-- weiter nur mit buchungen.betrag_cent. Nicht bei Buchungen mit eigenem Beleg (rechnung_id: dort gelten die
-- Belegpositionen), nicht bei AfA/Pauschalen, nicht an Storno-Gegenbuchungen (die Positionen bleiben am Original).
-- Geschrieben nur in den Transaktionen von buchung_anlegen/_aendern/_loeschen; Protokoll unter tabelle 'buchungen'
-- (Schlüssel "positionen" in alt/neu). Kein ON DELETE CASCADE: buchung_loeschen entfernt die Zeilen selbst.
-- Keine vorhandene Zeile wird geändert.
CREATE TABLE buchungspositionen (
  id INTEGER PRIMARY KEY,
  buchung_id INTEGER NOT NULL REFERENCES buchungen(id),
  pos INTEGER NOT NULL CHECK (typeof(pos) = 'integer' AND pos >= 1),
  text TEXT NOT NULL CHECK (length(trim(text)) > 0),
  betrag_cent INTEGER NOT NULL CHECK (typeof(betrag_cent) = 'integer' AND betrag_cent > 0)
);
-- eindeutig je Buchung und Position; dient zugleich dem Laden der Positionen sichtbarer Buchungen (Liste)
CREATE UNIQUE INDEX buchungspositionen_buchung ON buchungspositionen (buchung_id, pos);

-- Schreibschutz wie die Buchung selbst (0004 und Spalte buchungen.festgeschrieben): Liegt die zugehörige Buchung im
-- festgeschriebenen Zeitraum oder ist sie festgeschrieben, scheitern Anlegen, Ändern und Löschen ihrer Positionen.
-- Gibt es die Buchung nicht, sind beide Teilabfragen NULL (der Trigger greift nicht, der Fremdschlüssel lehnt ab).
CREATE TRIGGER buchungspositionen_festgeschrieben_neu BEFORE INSERT ON buchungspositionen
WHEN (SELECT festgeschrieben FROM buchungen WHERE id = NEW.buchung_id) <> 0
  OR (SELECT zahlungsdatum FROM buchungen WHERE id = NEW.buchung_id) <= (SELECT max(bis_datum) FROM festschreibungen)
BEGIN
  SELECT RAISE(ABORT, 'Die Buchung ist festgeschrieben: Ihre Positionen können nicht mehr geändert werden. Korrektur nur per Storno.');
END;

CREATE TRIGGER buchungspositionen_festgeschrieben_aendern BEFORE UPDATE ON buchungspositionen
WHEN (SELECT festgeschrieben FROM buchungen WHERE id = OLD.buchung_id) <> 0
  OR (SELECT zahlungsdatum FROM buchungen WHERE id = OLD.buchung_id) <= (SELECT max(bis_datum) FROM festschreibungen)
  OR (SELECT festgeschrieben FROM buchungen WHERE id = NEW.buchung_id) <> 0
  OR (SELECT zahlungsdatum FROM buchungen WHERE id = NEW.buchung_id) <= (SELECT max(bis_datum) FROM festschreibungen)
BEGIN
  SELECT RAISE(ABORT, 'Die Buchung ist festgeschrieben: Ihre Positionen können nicht mehr geändert werden. Korrektur nur per Storno.');
END;

CREATE TRIGGER buchungspositionen_festgeschrieben_loeschen BEFORE DELETE ON buchungspositionen
WHEN (SELECT festgeschrieben FROM buchungen WHERE id = OLD.buchung_id) <> 0
  OR (SELECT zahlungsdatum FROM buchungen WHERE id = OLD.buchung_id) <= (SELECT max(bis_datum) FROM festschreibungen)
BEGIN
  SELECT RAISE(ABORT, 'Die Buchung ist festgeschrieben: Ihre Positionen können nicht gelöscht werden.');
END;

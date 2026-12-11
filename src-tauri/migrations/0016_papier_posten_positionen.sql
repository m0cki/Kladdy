-- 0016: Papierbelege und Posten (ANLEITUNG §5, §6.3, §6.4, §6.10, Entscheidung vom 11.12.2026).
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

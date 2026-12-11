-- 0016: Papierbelege (ANLEITUNG §5, §6.3, §6.4, Entscheidung vom 11.12.2026). NIE ÄNDERN, sobald sie ausgeliefert ist
-- (Prüfsumme, siehe 0001).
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

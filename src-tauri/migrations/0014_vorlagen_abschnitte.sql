-- 0014: Vorlagen-Baukasten mit Abschnitten (ANLEITUNG §7.8, Entscheidung vom 30.11.2026). NIE ÄNDERN, sobald sie
-- ausgeliefert ist (Prüfsumme, siehe 0001).
-- Eigene Vorlagen speichern ab jetzt Design, Gestaltung und geordnete Abschnitte als JSON in der neuen Spalte
-- `abschnitte_json`. Die bisherigen Bausteine in `bloecke_json` bleiben unverändert stehen (nie gelöscht, nie
-- überschrieben): Solange `abschnitte_json` NULL ist, übersetzt die App sie beim Lesen (src/lib/vorlagen/abschnitte.ts
-- `ausBausteinen`). Keine Zeile wird geändert, ausgestellte Belege sind nicht betroffen (Schnappschuss in snapshot_json).
ALTER TABLE vorlagen ADD COLUMN abschnitte_json TEXT;

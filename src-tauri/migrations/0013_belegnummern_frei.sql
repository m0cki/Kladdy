-- 0013: Belegnummern frei (ANLEITUNG §5, §6.6, Entscheidung vom 29.11.2026): rechnungen.nummer ist nicht mehr eindeutig.
-- NIE ÄNDERN, sobald sie ausgeliefert ist (Prüfsumme, siehe 0001).
-- SICHERHEIT: geprüft in migration_0013_hebt_nur_unique_auf
-- Belegnummern (Quittung, Rechnung, Angebot, Eigenbeleg) trägt man standardmäßig selbst ein; eine schon vorhandene
-- Nummer ist nur ein Hinweis, keine Sperre (die Verantwortung für eindeutige Rechnungsnummern nach § 14 UStG liegt beim
-- Nutzer). Belege werden überall per ID verknüpft, nie per Nummer. Buchungs- und Kundennummern bleiben eindeutig.
--
-- Wie: Seit 0001 steht in der Tabelle die Spalteneinschränkung `nummer TEXT UNIQUE` mit dem automatischen Index
-- sqlite_autoindex_rechnungen_1. Der übliche Neubau der Tabelle (neu anlegen, kopieren, alte löschen, umbenennen) ist
-- hier NICHT sicher: Jede Migration läuft in einer Transaktion mit foreign_keys=ON (PRAGMA foreign_keys ist darin
-- wirkungslos); ALTER TABLE … RENAME schreibt dann – auch mit legacy_alter_table=ON – die Fremdschlüssel der
-- Kindtabellen auf den neuen Namen um, und DROP TABLE löscht vorher implizit alle Zeilen: rechnungspositionen hängt mit
-- ON DELETE CASCADE daran, buchungen, belege und die Stornobelege verweisen darauf. (Belegt im Test
-- datenbank.rs `umbenennen_zieht_fremdschluessel_mit`.)
-- Deshalb bleibt die Tabelle, wie sie ist – keine Zeile, keine Seite, kein Trigger, kein Fremdschlüssel wird berührt:
--  1. Vorbedingung prüfen: genau der Stand aus 0001 (sonst bricht die Migration ab, nichts ändert sich).
--  2. Im Schema (writable_schema) nur „UNIQUE“ aus der Spalte nehmen und den automatischen Index zu einem gewöhnlichen
--     Index umbenennen. Unique- und gewöhnlicher Index haben auf der Platte dasselbe Format (nummer, rowid).
--  3. Schema neu laden (RESET), den alten Index regulär mit DROP INDEX löschen (gibt seine Seiten frei und erhöht
--     schema_version, damit andere Verbindungen neu laden) und einen gewöhnlichen Index auf nummer anlegen.
--  4. Nachbedingung prüfen.
-- Prüfungen über eine Hilfstabelle mit CHECK: schlägt eine fehl, bricht die Migration samt Transaktion ab.
-- Getestet in src-tauri/src/datenbank.rs (migration_0013_*): alle Zeilen aller Tabellen gleich, integrity_check und
-- foreign_key_check sauber, Trigger und Indizes bis auf den Nummernindex unverändert, GoBD-Trigger greifen weiter.

CREATE TEMP TABLE pruefung_0013 (schritt TEXT NOT NULL, ok INTEGER NOT NULL CHECK (ok = 1));

INSERT INTO temp.pruefung_0013 (schritt, ok) VALUES
  ('rechnungen wie aus 0001: genau einmal „nummer TEXT UNIQUE,“',
   (SELECT count(*) FROM sqlite_schema
     WHERE type = 'table' AND name = 'rechnungen'
       AND length(sql) - length(replace(sql, 'nummer TEXT UNIQUE,', '')) = length('nummer TEXT UNIQUE,')) = 1),
  ('genau ein automatischer Index aus UNIQUE, und zwar auf nummer',
   (SELECT count(*) FROM sqlite_schema
     WHERE type = 'index' AND name = 'sqlite_autoindex_rechnungen_1' AND tbl_name = 'rechnungen' AND sql IS NULL) = 1
   AND (SELECT count(*) FROM pragma_index_list('rechnungen') WHERE origin = 'u') = 1
   AND (SELECT group_concat(name) FROM pragma_index_info('sqlite_autoindex_rechnungen_1')) = 'nummer'),
  ('Namen frei',
   (SELECT count(*) FROM sqlite_schema WHERE name IN ('rechnungen_nummer', 'rechnungen_nummer_0001')) = 0);

PRAGMA writable_schema = ON;

UPDATE sqlite_schema SET sql = replace(sql, 'nummer TEXT UNIQUE,', 'nummer TEXT,')
 WHERE type = 'table' AND name = 'rechnungen';

UPDATE sqlite_schema
   SET name = 'rechnungen_nummer_0001', sql = 'CREATE INDEX rechnungen_nummer_0001 ON rechnungen (nummer)'
 WHERE type = 'index' AND name = 'sqlite_autoindex_rechnungen_1' AND tbl_name = 'rechnungen' AND sql IS NULL;

PRAGMA writable_schema = RESET;

DROP INDEX rechnungen_nummer_0001;

CREATE INDEX rechnungen_nummer ON rechnungen (nummer);

INSERT INTO temp.pruefung_0013 (schritt, ok) VALUES
  ('kein UNIQUE mehr in rechnungen',
   (SELECT instr(sql, 'UNIQUE') FROM sqlite_schema WHERE type = 'table' AND name = 'rechnungen') = 0),
  ('keine automatischen Indizes mehr',
   (SELECT count(*) FROM pragma_index_list('rechnungen') WHERE origin <> 'c') = 0
   AND (SELECT count(*) FROM sqlite_schema WHERE name LIKE 'sqlite_autoindex_rechnungen%') = 0),
  ('gewöhnlicher Index auf nummer',
   (SELECT "unique" FROM pragma_index_list('rechnungen') WHERE name = 'rechnungen_nummer') = 0
   AND (SELECT group_concat(name) FROM pragma_index_info('rechnungen_nummer')) = 'nummer'),
  ('Storno bleibt höchstens einmal je Beleg',
   (SELECT "unique" FROM pragma_index_list('rechnungen') WHERE name = 'rechnungen_storno_von_id') = 1);

DROP TABLE temp.pruefung_0013;

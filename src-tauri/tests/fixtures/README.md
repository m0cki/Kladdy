# Eingefrorene Datenbanken (Leiter-Test)

Jede Datei `kladdy-vNNNN.db` ist eine Kladdy-Datenbank mit Schema-Stand `NNNN` (höchste Migration) und
realistischen Daten in **jeder** Tabelle. Der Test `fixtures_ueberleben_alle_migrationen`
(`src/migrationsschutz.rs`) kopiert jede davon, migriert sie auf den neuesten Stand und prüft, dass nichts
verloren geht oder sich verändert (Details: ANLEITUNG §5 „Datensicherheit bei Migrationen und Updates“).

Regeln:

- Eine `.db` hier wird **nie** geändert oder neu erzeugt. Sie steht für Daten, die Nutzer mit diesem Stand haben.
- Je Release mit neuer Migration kommt eine neue Fixture dazu (Stand der ausgelieferten Version).

## Neue Fixture anlegen (z. B. für Stand 13)

1. `kladdy-v0012.sql` nach `kladdy-v0013.sql` kopieren und an das neue Schema anpassen: neue Tabellen und Spalten
   mit Daten füllen, Sonderfälle der neuen Migration abdecken. Jede Tabelle braucht mindestens eine Zeile, sonst
   schlägt der Leiter-Test fehl.
2. In `src-tauri`: `KLADDY_FIXTURE=13 cargo test fixture_erzeugen -- --ignored`
   (migriert eine leere Datei bis 13, spielt die `.sql` in einer Transaktion ein, schreibt `kladdy-v0013.db`).
3. `cargo test` laufen lassen und beide Dateien committen.

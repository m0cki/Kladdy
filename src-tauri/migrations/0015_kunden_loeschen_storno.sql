-- 0015: Kunden löschen trotz stornierter Belege (ANLEITUNG §2.10, §6.8, Entscheidung vom 10.12.2026).
-- NIE ÄNDERN, sobald sie ausgeliefert ist (Prüfsumme, siehe 0001).
-- Hängen an einem Kunden nur noch neutralisierte Vorgänge (stornierter Beleg samt Stornobeleg, Buchung samt
-- Gegenbuchung), lässt er sich löschen (src-tauri/src/kunden.rs → loeschen). Die Belege bleiben (GoBD), behalten ihren
-- Schnappschuss (kunde_name, kunde_adresse, kunde_nummer, snapshot_json) und verlieren nur die Verknüpfung: vor dem
-- Löschen setzt der Command `kunde_id` auf NULL (Fremdschlüssel) und protokolliert das.
-- Bisher verbot rechnungen_ausgestellt_aendern (0007) jede Änderung von kunde_id an ausgestellten Belegen. Der Trigger
-- wird mit gleichem Namen neu angelegt, Wort für Wort wie in 0007 bis auf GENAU eine Lockerung: kunde_id darf von einem
-- Wert auf NULL gehen, wenn der Beleg schon storniert ist bzw. selbst ein Stornobeleg ist (beide tragen status
-- 'storniert'). NULL ⇒ Wert und Wert ⇒ anderer Wert bleiben verboten, an nicht stornierten Belegen auch Wert ⇒ NULL.
-- Buchungen brauchen keine Änderung: Außerhalb des festgeschriebenen Zeitraums ist kunde_id frei (Rust prüft), darin
-- verbietet buchungen_festgeschrieben_aendern (0004) jede Änderung; dann wird das Löschen verweigert.
-- Geprüft in datenbank.rs (`trigger_erlaubt_kunde_nur_bei_storno_loesen`, `migration_0015_lockert_nur_kunde_id`).
DROP TRIGGER rechnungen_ausgestellt_aendern;

CREATE TRIGGER rechnungen_ausgestellt_aendern BEFORE UPDATE ON rechnungen
WHEN OLD.nummer IS NOT NULL AND NOT (
  NEW.id IS OLD.id
  AND NEW.art IS OLD.art
  AND NEW.nummer IS OLD.nummer
  AND (NEW.kunde_id IS OLD.kunde_id
       OR (OLD.kunde_id IS NOT NULL AND NEW.kunde_id IS NULL AND (OLD.status = 'storniert' OR OLD.art = 'storno')))
  AND NEW.kunde_name IS OLD.kunde_name
  AND NEW.kunde_adresse IS OLD.kunde_adresse
  AND NEW.kunde_nummer IS OLD.kunde_nummer
  AND NEW.datum IS OLD.datum
  AND NEW.leistung_von IS OLD.leistung_von
  AND NEW.leistung_bis IS OLD.leistung_bis
  AND NEW.faellig_am IS OLD.faellig_am
  AND NEW.betreff IS OLD.betreff
  AND NEW.einleitung IS OLD.einleitung
  AND NEW.schlusstext IS OLD.schlusstext
  AND NEW.summe_cent IS OLD.summe_cent
  AND NEW.vorlage_id IS OLD.vorlage_id
  AND (NEW.pdf_beleg_id IS OLD.pdf_beleg_id OR OLD.pdf_beleg_id IS NULL)
  AND (NEW.scan_beleg_id IS OLD.scan_beleg_id OR OLD.scan_beleg_id IS NULL)
  AND NEW.termin_id IS OLD.termin_id
  AND (NEW.snapshot_json IS OLD.snapshot_json OR OLD.snapshot_json IS NULL)
  AND NEW.storno_von_id IS OLD.storno_von_id
  AND NEW.erstellt_am IS OLD.erstellt_am
  AND NEW.entwurf_json IS OLD.entwurf_json
)
BEGIN
  SELECT RAISE(ABORT, 'Der Beleg ist ausgestellt und kann nicht mehr geändert werden (GoBD). Korrektur nur per Storno.');
END;

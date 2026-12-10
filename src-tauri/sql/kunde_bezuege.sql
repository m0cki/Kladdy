-- Was an einem Kunden hängt (ANLEITUNG §2.10, §6.8): Spaltenausdrücke für `SELECT … FROM kunden k`, ohne Parameter.
-- EINE Quelle für beide Seiten: src-tauri/src/kunden.rs (`bezuege`, entscheidet beim Löschen in der Transaktion) und
-- src/lib/queries/kunden.ts (Kundenliste und Schublade: gebunden, Aufbewahrungsfrist, was hängt). Nur hier ändern.
--
-- Neutralisiert (hält den Kunden nicht, wird beim Löschen nur entknüpft, frei_*): ausgestellte Belege mit Status
-- 'storniert' – das stornierte Original und sein Stornobeleg (art 'storno', trägt ebenfalls 'storniert') – sowie
-- Buchungs-Storno-Paare (Original mit Gegenbuchung und die Gegenbuchung selbst, storno_von_id), solange sie nicht im
-- festgeschriebenen Zeitraum liegen. Alles andere hält ihn (bez_*): ausgestellte Belege (auch Angebote), Entwürfe,
-- Buchungen, Termine, Fahrten und stornierte Buchungen im festgeschriebenen Zeitraum (Trigger aus 0004).
-- Jede Zeile in rechnungen und buchungen mit diesem Kunden fällt in genau eine Spalte.
-- frist_datum: jüngstes Datum einer haltenden Buchung bzw. eines haltenden ausgestellten Belegs (sonst NULL).
  (SELECT count(*) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NOT NULL
      AND r.status IS NOT 'storniert' AND r.art = 'rechnung') AS bez_rechnungen,
  (SELECT count(*) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NOT NULL
      AND r.status IS NOT 'storniert' AND r.art = 'quittung') AS bez_quittungen,
  (SELECT count(*) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NOT NULL
      AND r.status IS NOT 'storniert' AND r.art = 'angebot') AS bez_angebote,
  (SELECT count(*) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NOT NULL
      AND r.status IS NOT 'storniert' AND r.art NOT IN ('rechnung', 'quittung', 'angebot', 'storno')) AS bez_eigenbelege,
  (SELECT count(*) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NULL) AS bez_entwuerfe,
  (SELECT count(*) FROM buchungen b WHERE b.kunde_id = k.id AND b.storno_von_id IS NULL
      AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id)) AS bez_buchungen,
  (SELECT count(*) FROM buchungen b WHERE b.kunde_id = k.id
      AND (b.storno_von_id IS NOT NULL OR EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id))
      AND (b.festgeschrieben <> 0
           OR b.zahlungsdatum <= COALESCE((SELECT max(bis_datum) FROM festschreibungen), ''))) AS bez_storno_fest,
  (SELECT count(*) FROM termine t WHERE t.kunde_id = k.id) AS bez_termine,
  (SELECT count(*) FROM fahrten f WHERE f.kunde_id = k.id) AS bez_fahrten,
  (SELECT count(*) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NOT NULL
      AND (r.status = 'storniert' OR r.art = 'storno')) AS frei_belege,
  (SELECT count(*) FROM buchungen b WHERE b.kunde_id = k.id
      AND (b.storno_von_id IS NOT NULL OR EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id))
      AND NOT (b.festgeschrieben <> 0
               OR b.zahlungsdatum <= COALESCE((SELECT max(bis_datum) FROM festschreibungen), ''))) AS frei_buchungen,
  NULLIF(MAX(
    COALESCE((SELECT MAX(b.zahlungsdatum) FROM buchungen b WHERE b.kunde_id = k.id
               AND ((b.storno_von_id IS NULL AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id))
                    OR b.festgeschrieben <> 0
                    OR b.zahlungsdatum <= COALESCE((SELECT max(bis_datum) FROM festschreibungen), ''))), ''),
    COALESCE((SELECT MAX(r.datum) FROM rechnungen r WHERE r.kunde_id = k.id AND r.nummer IS NOT NULL
               AND r.status IS NOT 'storniert' AND r.art IS NOT 'storno'), '')), '') AS frist_datum

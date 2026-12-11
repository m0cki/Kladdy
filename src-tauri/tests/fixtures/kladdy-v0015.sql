-- Daten für die Fixture kladdy-v0015.db (Schemastand 15 = ausgeliefert mit v1.5.0). Erzeugt mit
--   KLADDY_FIXTURE=15 cargo test fixture_erzeugen -- --ignored
-- (src-tauri/src/migrationsschutz.rs). Läuft nach den Migrationen 0001–0015 in EINER Transaktion, mit
-- eingeschalteten Fremdschlüsseln und allen GoBD-Triggern, also in der Reihenfolge, in der die App schreibt:
-- Entwurf + Positionen, Belegdateien, dann Nummer setzen; Buchungen vor der Festschreibung.
-- Jede Tabelle bekommt Zeilen (der Leiter-Test prüft das). NIE ÄNDERN, sobald die .db eingecheckt ist; für ein
-- neues Release eine neue Datei kladdy-vNNNN.sql anlegen (README.md).
-- Inhalt bis „Stand 13“ wie kladdy-v0013.sql. Dazu (Abschnitt „Stand 15“ am Ende): Vorlagen mit Abschnitten
-- (0014: abschnitte_json neben unveränderten Bausteinen, Vorlage nur mit Abschnitten, archivierte mit unbekanntem
-- Design), ausgestellte Belege mit Schnappschuss Version 2 und ein gelöschter Kunde, dessen stornierter Beleg samt
-- Stornobeleg und Buchung samt Gegenbuchung entknüpft sind (0015: kunde_id NULL, Schnappschuss bleibt, Protokoll).

-- Einstellungen (JSON-Werte) inkl. Firmenlogo und Rechner-Einstellung
INSERT INTO einstellungen (schluessel, wert) VALUES
  ('firma', '{"name":"Gartenservice Müller","inhaber":"Jörg Müller","strasse":"Hauptstraße 1","plz":"12345","ort":"Musterstadt","iban":"DE02120300000000202051","steuernummer":"12/345/67890"}'),
  ('beleg_art', '"quittung"'),
  ('ust_modus', '"klein"'),
  ('vorlagen_design', '{"quittung":"klassisch","rechnung":"eigen:1"}'),
  ('firmenlogo', '"logo-3598ce6f965b2481fe26316c06b30950c46ac7f8e7229f104aa78f579997668d.png"'),
  ('tectonic_pfad', '"/opt/homebrew/bin/tectonic"'),
  ('darstellung', '{"theme":"dunkel","akzent":"#3b82f6","dichte":"kompakt"}');

-- Steuer-Kennwerte: geändert und neues Jahr
UPDATE steuer_parameter SET wert = '2600000' WHERE jahr = 2026 AND schluessel = 'ku_grenze_vorjahr_cent';
INSERT INTO steuer_parameter (jahr, schluessel, wert) VALUES
  (2027, 'ku_grenze_vorjahr_cent', '2500000'),
  (2027, 'ku_grenze_laufend_cent', '10000000');

-- Kategorien: eigene, geänderte Stichworte, eingeblendete optionale, archivierte eigene
INSERT INTO kategorien (id, name, typ, euer_bereich, abziehbar_prozent, zaehlt_ku_umsatz, wareneingang, privatanteil_standard, farbe, icon, stichworte, sortierung, archiviert) VALUES
  (50, 'Werbung', 'ausgabe', 'Übrige Betriebsausgaben', 100, 0, 0, 0, '#f59e0b', 'megaphone', 'flyer,anzeige', 9, 0),
  (51, 'Pflanzenverkauf', 'einnahme', 'Betriebseinnahmen', 100, 1, 0, 0, NULL, NULL, 'pflanzen', 10, 0),
  (52, 'Alte Kategorie', 'ausgabe', NULL, 100, 0, 0, 0, NULL, NULL, NULL, 11, 1);
UPDATE kategorien SET stichworte = 'rasen,hecke,garten' WHERE id = 1;
UPDATE kategorien SET archiviert = 0 WHERE id IN (5, 6, 8);

-- EÜR-Zuordnung je Jahr
INSERT INTO euer_zuordnung (jahr, kategorie_id, euer_bereich, euer_zeile) VALUES
  (2027, 1, NULL, 12),
  (2026, 50, 'Übrige Betriebsausgaben', 60);
UPDATE euer_zuordnung SET euer_zeile = 20 WHERE jahr = 2026 AND kategorie_id = 3;

-- Kunden: vollständig, Sonderzeichen, Firma, anonymisiert (nach Fristablauf, §2.10)
INSERT INTO kunden (id, nummer, name, zusatz, strasse, plz, ort, land, email, telefon, notiz, erstellt_am) VALUES
  (1, 'K-0001', 'Anna Schmidt', NULL, 'Lindenweg 3', '12345', 'Musterstadt', 'DE', 'anna@example.org', '+49 170 1234567', 'Hund im Garten – Tor schließen', '2025-11-05T09:00:00Z'),
  (2, 'K-0002', 'Müller & Söhne 100%', 'z. Hd. Frau Öztürk', 'Industriestr. 7a', '54321', 'Neustadt', 'DE', NULL, NULL, NULL, '2026-02-01T09:00:00Z'),
  (3, 'K-0003', 'Familie O''Brien', NULL, 'Rue de la Paix 1', '1000', 'Bruxelles', 'BE', 'obrien@example.org', NULL, 'Zweitwohnsitz {Sommer} $5 \ Garten', '2026-03-01T09:00:00Z'),
  (4, 'K-0004', 'Anonymisiert', NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2014-04-01T09:00:00Z');

-- Nummernkreise
UPDATE nummernkreise SET jahr = 2026, naechste = 14 WHERE id = 'buchung';
UPDATE nummernkreise SET jahr = 2026, naechste = 6 WHERE id = 'rechnung';
UPDATE nummernkreise SET jahr = 2026, naechste = 2 WHERE id = 'quittung';
UPDATE nummernkreise SET jahr = 2026, naechste = 3 WHERE id = 'angebot';
UPDATE nummernkreise SET jahr = 2026, naechste = 2 WHERE id = 'eigenbeleg';
UPDATE nummernkreise SET naechste = 5 WHERE id = 'kunde';

-- Termine: geplant (mit vorbereitetem Entwurf), erledigt (mit Quittung), erledigt ohne Beleg, abgesagt, erledigt mit Einnahme ohne Beleg
INSERT INTO termine (id, kunde_id, datum, von, bis, adresse, leistung, betrag_geschaetzt_cent, notiz, status, ohne_beleg, kalender_id, erstellt_am, geaendert_am) VALUES
  (1, 1, '2026-12-05', '09:00', '11:00', 'Lindenweg 3', 'Laub entfernen', 9000, 'Schlüssel unter der Matte', 'geplant', 0, 'EK-1234-ABCD', '2026-11-20T08:00:00Z', '2026-11-20T08:00:00Z'),
  (2, 1, '2026-03-02', '09:00', '11:30', 'Lindenweg 3', 'Hecke schneiden', 8000, NULL, 'erledigt', 0, NULL, '2026-02-20T08:00:00Z', '2026-03-02T12:00:00Z'),
  (3, 2, '2026-04-10', NULL, NULL, NULL, 'Nachbesserung Rasenkante', NULL, 'kostenlos', 'erledigt', 1, NULL, '2026-04-01T08:00:00Z', '2026-04-10T12:00:00Z'),
  (4, 3, '2026-05-01', '14:00', '15:00', NULL, 'Beratung', 5000, NULL, 'abgesagt', 0, NULL, '2026-04-20T08:00:00Z', '2026-04-28T08:00:00Z'),
  (5, 3, '2026-06-15', '08:00', '12:00', 'Rue de la Paix 1', 'Rasen mähen', 12000, NULL, 'erledigt', 0, NULL, '2026-06-01T08:00:00Z', '2026-06-15T13:00:00Z');

-- Vorlagen: aktive eigene Rechnung, archivierte eigene Quittung, eigene Formular-Quittung
INSERT INTO vorlagen (id, name, art, bloecke_json, ist_standard, geaendert_am, basis, archiviert) VALUES
  (1, 'Meine Rechnung', 'rechnung', '[{"typ":"kopf","logo":true},{"typ":"positionen"},{"typ":"fuss","text":"Danke & Gruß"}]', 1, '2026-02-01T10:00:00Z', 'klassisch', 0),
  (2, 'Meine Quittung (alt)', 'quittung', '[{"typ":"titel"}]', 0, '2026-02-02T10:00:00Z', 'klassisch', 1),
  (3, 'Meine Quittung (Formular)', 'quittung', '[]', 0, '2026-02-03T10:00:00Z', 'formular', 0);
INSERT INTO vorlagen_assets (id, vorlage_id, dateiname, pfad) VALUES
  (1, 1, 'logo.png', 'assets/logo-3598ce6f965b2481fe26316c06b30950c46ac7f8e7229f104aa78f579997668d.png'),
  (2, 1, 'unterschrift.png', 'assets/unterschrift-1.png');

-- Anlagen, wiederkehrende Zahlungen, Planposten, Fahrten, Variablen, Kennzahlen
INSERT INTO anlagen (id, bezeichnung, anschaffung_datum, kosten_cent, nutzungsdauer_jahre, methode, abgang_datum, abgang_erloes_cent, buchung_id) VALUES
  (1, 'Aufsitzmäher', '2026-01-10', 240000, 8, 'linear', NULL, NULL, NULL),
  (2, 'Alter Anhänger', '2019-05-01', 120000, 5, 'linear', '2026-02-01', 15000, NULL);
INSERT INTO wiederkehrend (id, vorlage_json, rhythmus, naechstes_datum, aktiv) VALUES
  (1, '{"typ":"ausgabe","betrag_cent":2999,"kategorie_id":4,"beschreibung":"Handyvertrag","zahlungsart":"bank"}', 'monatlich', '2026-12-01', 1),
  (2, '{"typ":"ausgabe","betrag_cent":45000,"kategorie_id":3,"beschreibung":"Kfz-Versicherung"}', 'jaehrlich', '2027-01-15', 0);
INSERT INTO planposten (id, datum, text, betrag_cent) VALUES
  (1, '2026-12-15', 'Kfz-Steuer', -18000),
  (2, '2027-01-10', 'Großauftrag Müller & Söhne', 250000);
INSERT INTO fahrten (id, datum, start, ziel, zweck, km, kunde_id) VALUES
  (1, '2026-03-02', 'Büro', 'Lindenweg 3', 'Hecke schneiden', 12.5, 1),
  (2, '2026-04-02', NULL, 'Baumarkt', 'Material', 7, NULL);
INSERT INTO variablen (name, wert, beschreibung) VALUES
  ('stundensatz', '45', 'Stundensatz in €'),
  ('ziel_umsatz', '30000', NULL);
INSERT INTO kennzahlen (id, name, formel, format, nachkommastellen, beschreibung, ampel_json, vergleich, zeitraum_fix, angeheftet, sortierung) VALUES
  (1, 'Marge', 'gewinn / einnahmen', 'prozent', 1, 'Gewinn je Euro Umsatz', '{"gruen":0.3,"gelb":0.1}', 'vorjahr', NULL, 1, 1),
  (2, 'Stunden', 'einnahmen / stundensatz', 'zahl', 0, NULL, NULL, 'keiner', 'JAHR', 0, 2);

-- Belege (Quittungen, Rechnungen, Angebote …): erst Entwürfe mit Positionen
INSERT INTO rechnungen (id, art, nummer, status, kunde_id, kunde_name, kunde_adresse, kunde_nummer, datum, leistung_von, leistung_bis, faellig_am, betreff, einleitung, schlusstext, summe_cent, vorlage_id, pdf_beleg_id, scan_beleg_id, termin_id, snapshot_json, bezahlt_am, storno_von_id, erstellt_am, geaendert_am, zahlungsart, entwurf_json) VALUES
  (1, 'quittung', NULL, 'entwurf', 1, NULL, NULL, NULL, '2026-03-02', '2026-03-02', '2026-03-02', NULL, 'Hecke schneiden', NULL, NULL, 12345, NULL, NULL, NULL, 2, NULL, NULL, NULL, '2026-03-02T12:00:00Z', '2026-03-02T12:00:00Z', 'bar', '{"herkunft":"termin"}'),
  (2, 'rechnung', NULL, 'entwurf', 2, NULL, NULL, NULL, '2026-11-02', '2026-10-01', '2026-10-31', '2026-11-16', 'Grünpflege Oktober', 'Sehr geehrte Damen und Herren,', 'Vielen Dank!', 30000, 1, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-02T09:00:00Z', '2026-11-02T09:00:00Z', NULL, NULL),
  (3, 'rechnung', NULL, 'entwurf', 3, NULL, NULL, NULL, '2026-06-15', '2026-06-15', '2026-06-15', '2026-06-29', 'Rasen mähen', NULL, NULL, 12000, 1, NULL, NULL, 5, NULL, NULL, NULL, '2026-06-15T13:00:00Z', '2026-06-15T13:00:00Z', NULL, NULL),
  (4, 'rechnung', NULL, 'entwurf', 2, NULL, NULL, NULL, '2026-05-01', NULL, NULL, '2026-05-15', 'Baumschnitt', NULL, NULL, 50000, 1, NULL, NULL, NULL, NULL, NULL, NULL, '2026-05-01T09:00:00Z', '2026-05-01T09:00:00Z', NULL, NULL),
  (6, 'angebot', NULL, 'entwurf', 2, NULL, NULL, NULL, '2026-01-15', NULL, NULL, NULL, 'Winterdienst 2026/27', NULL, NULL, 90000, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-01-15T09:00:00Z', '2026-01-15T09:00:00Z', NULL, NULL),
  (7, 'angebot', NULL, 'entwurf', 3, NULL, NULL, NULL, '2026-02-15', NULL, NULL, NULL, 'Teichbau', NULL, NULL, 400000, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-02-15T09:00:00Z', '2026-02-15T09:00:00Z', NULL, NULL),
  (8, 'eigenbeleg', NULL, 'entwurf', NULL, 'Wochenmarkt Musterstadt', NULL, NULL, '2026-04-04', NULL, NULL, NULL, 'Standgebühr ohne Beleg', NULL, NULL, 1500, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-04-04T09:00:00Z', '2026-04-04T09:00:00Z', 'bar', NULL),
  (9, 'gutschrift', NULL, 'entwurf', 2, NULL, NULL, NULL, '2026-05-20', NULL, NULL, NULL, 'Gutschrift Kulanz', NULL, NULL, 2500, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-05-20T09:00:00Z', '2026-05-20T09:00:00Z', NULL, NULL),
  (10, 'rechnung', NULL, 'entwurf', 1, NULL, NULL, NULL, NULL, NULL, NULL, NULL, 'Entwurf: Baumpflege', NULL, NULL, 7500, 1, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-25T09:00:00Z', '2026-11-28T09:00:00Z', NULL, '{"vorlage_design":"eigen:1","notiz":"noch klären"}'),
  (11, 'quittung', NULL, 'entwurf', 1, NULL, NULL, NULL, '2026-12-05', NULL, NULL, NULL, 'Laub entfernen', NULL, NULL, 9000, NULL, NULL, NULL, 1, NULL, NULL, NULL, '2026-11-20T08:00:00Z', '2026-11-20T08:00:00Z', 'bar', '{"herkunft":"termin"}'),
  (12, 'angebot', NULL, 'entwurf', 1, NULL, NULL, NULL, '2026-07-01', NULL, NULL, NULL, 'Zaun streichen', NULL, NULL, 60000, NULL, NULL, NULL, NULL, NULL, NULL, NULL, '2026-07-01T09:00:00Z', '2026-07-01T09:00:00Z', NULL, NULL);
INSERT INTO rechnungspositionen (id, rechnung_id, pos, beschreibung, menge, einheit, einzelpreis_cent, ust_satz, kategorie_id) VALUES
  (1, 1, 1, 'Hecke schneiden', 1.5, 'Std.', 4500, NULL, 1),
  (2, 1, 2, 'Grünschnitt entsorgen', 1, NULL, 5595, NULL, 1),
  (3, 2, 1, 'Grünpflege Oktober', 1, 'Pausch.', 30000, NULL, 1),
  (4, 3, 1, 'Rasen mähen', 4, 'Std.', 3000, NULL, 1),
  (5, 4, 1, 'Baumschnitt', 1, NULL, 50000, NULL, 1),
  (6, 6, 1, 'Winterdienst je Monat', 4, 'Mon.', 22500, NULL, 1),
  (7, 7, 1, 'Teich ausheben', 1, NULL, 400000, NULL, 1),
  (8, 8, 1, 'Standgebühr', 1, NULL, 1500, NULL, 4),
  (9, 9, 1, 'Kulanz', 1, NULL, 2500, NULL, 1),
  (10, 10, 1, 'Baumpflege', 2.5, 'Std.', 3000, 19, 1),
  (11, 11, 1, 'Laub entfernen', 2, 'Std.', 4500, NULL, 1),
  (12, 12, 1, 'Zaun streichen', 1, NULL, 60000, NULL, 1);

-- Buchungen (vor der Festschreibung): Einnahmen zu Belegen, Storno + Gegenbuchung, Ausgaben, AfA, Pauschale,
-- Einnahme ohne Beleg zu einem Termin, Anlagenkauf, Regelmodus-Felder, wiederkehrend, später festgeschrieben
INSERT INTO buchungen (id, nummer, typ, zahlungsdatum, belegdatum, betrag_cent, ust_satz, ust_cent, privatanteil_prozent, kategorie_id, kunde_id, lieferant, art, zahlungsart, belegnummer, beschreibung, extra_json, rechnung_id, termin_id, anlage_id, storno_von_id, wiederkehrend_id, festgeschrieben, erstellt_am, geaendert_am) VALUES
  (1, '2025-0007', 'ausgabe', '2025-12-10', '2025-12-09', 8999, NULL, NULL, 0, 2, NULL, 'Baumarkt Hammer', 'zahlung', 'bank', 'R-778812', 'Saatgut', NULL, NULL, NULL, NULL, NULL, NULL, 1, '2025-12-10T10:00:00Z', '2025-12-10T10:00:00Z'),
  (2, '2026-0001', 'einnahme', '2026-03-02', '2026-03-02', 12345, NULL, NULL, 0, 1, 1, NULL, 'zahlung', 'bar', 'QU-2026-001', 'Hecke schneiden', NULL, 1, 2, NULL, NULL, NULL, 0, '2026-03-02T12:00:00Z', '2026-03-02T12:00:00Z'),
  (3, '2026-0002', 'ausgabe', '2026-03-05', '2026-03-05', 6789, NULL, NULL, 0, 3, NULL, 'Aral Tankstelle', 'zahlung', 'paypal', '4711', 'Diesel', NULL, NULL, NULL, NULL, NULL, NULL, 0, '2026-03-05T18:00:00Z', '2026-03-05T18:00:00Z'),
  (4, '2026-0003', 'ausgabe', '2026-03-08', '2026-03-08', 8450, NULL, NULL, 30, 6, NULL, 'Gasthaus Krone', 'zahlung', 'bar', NULL, 'Geschäftsessen', '{"anlass":"Auftrag Teichbau","teilnehmer":"Familie O''Brien","ort":"Musterstadt"}', NULL, NULL, NULL, NULL, NULL, 0, '2026-03-08T21:00:00Z', '2026-03-09T08:00:00Z'),
  (5, '2026-0004', 'einnahme', '2026-05-10', '2026-05-01', 50000, NULL, NULL, 0, 1, 2, NULL, 'zahlung', 'bank', 'RE-2026-003', 'Baumschnitt', NULL, 4, NULL, NULL, NULL, NULL, 0, '2026-05-10T09:00:00Z', '2026-05-10T09:00:00Z'),
  (6, '2026-0005', 'einnahme', '2026-05-10', '2026-05-01', 50000, NULL, NULL, 0, 1, 2, NULL, 'zahlung', 'bank', 'RE-2026-003', 'Storno: Baumschnitt', NULL, 4, NULL, NULL, 5, NULL, 0, '2026-05-12T09:00:00Z', '2026-05-12T09:00:00Z'),
  (7, '2026-0006', 'einnahme', '2026-06-20', '2026-06-15', 12000, NULL, NULL, 0, 1, 3, NULL, 'zahlung', 'bank', 'RE-2026-002', 'Rasen mähen', NULL, 3, 5, NULL, NULL, NULL, 0, '2026-06-20T09:00:00Z', '2026-06-20T09:00:00Z'),
  (8, '2026-0007', 'ausgabe', '2026-01-10', '2026-01-10', 240000, NULL, NULL, 0, 2, NULL, 'Landtechnik Meier', 'zahlung', 'bank', 'LM-2026-12', 'Aufsitzmäher', NULL, NULL, NULL, 1, NULL, NULL, 0, '2026-01-10T15:00:00Z', '2026-01-10T15:00:00Z'),
  (9, '2026-0008', 'ausgabe', '2026-12-31', NULL, 30000, NULL, NULL, 0, 5, NULL, NULL, 'afa', NULL, NULL, 'AfA Aufsitzmäher 2026', NULL, NULL, NULL, 1, NULL, NULL, 0, '2026-11-01T09:00:00Z', '2026-11-01T09:00:00Z'),
  (10, '2026-0009', 'ausgabe', '2026-12-31', NULL, 126000, NULL, NULL, 0, 8, NULL, NULL, 'pauschale', NULL, NULL, 'Homeoffice-Pauschale 2026', NULL, NULL, NULL, NULL, NULL, NULL, 0, '2026-11-01T09:00:00Z', '2026-11-01T09:00:00Z'),
  (11, '2026-0010', 'ausgabe', '2026-11-01', '2026-11-01', 2999, 19, 479, 20, 4, NULL, 'Mobilfunk AG', 'zahlung', 'bank', 'MF-11', 'Handyvertrag', NULL, NULL, NULL, NULL, NULL, 1, 0, '2026-11-01T06:00:00Z', '2026-11-01T06:00:00Z'),
  (12, '2026-0011', 'einnahme', '2026-04-04', '2026-04-04', 1500, NULL, NULL, 0, 51, NULL, NULL, 'zahlung', 'bar', 'EB-2026-001', 'Pflanzenverkauf Markt', NULL, 8, NULL, NULL, NULL, NULL, 0, '2026-04-04T16:00:00Z', '2026-04-04T16:00:00Z'),
  (13, '2026-0012', 'einnahme', '2026-07-03', '2026-07-03', 4000, NULL, NULL, 0, 1, 1, NULL, 'zahlung', 'paypal', NULL, 'Nachschnitt (ohne Beleg)', NULL, NULL, NULL, NULL, NULL, NULL, 0, '2026-07-03T09:00:00Z', '2026-07-03T09:00:00Z'),
  (14, '2026-0013', 'einnahme', '2026-11-20', '2026-11-02', 30000, NULL, NULL, 0, 1, 2, NULL, 'zahlung', 'bank', 'RE-2026-001', 'Grünpflege Oktober (Teil)', NULL, NULL, NULL, NULL, NULL, NULL, 0, '2026-11-20T09:00:00Z', '2026-11-20T09:00:00Z');

-- Belegdateien: Fremdbeleg, E-Rechnung, Rechnungs-PDFs, unterschriebener Scan, entknüpfter Beleg (Buchung gelöscht)
INSERT INTO belege (id, buchung_id, rechnung_id, pfad, originalname, mime, sha256, groesse, art, aufbewahren_bis, erstellt_am) VALUES
  (1, 3, NULL, '2026/281a37477f772e7821789956a6de408682d8d2c932ad5a65c485da55c4f83f69.pdf', 'Tankbeleg März.pdf', 'application/pdf', '281a37477f772e7821789956a6de408682d8d2c932ad5a65c485da55c4f83f69', 20480, 'beleg', '2034-12-31', '2026-03-05T18:00:00Z'),
  (2, 4, NULL, '2026/436991e85e5bef19772e3a2c3e7e179a387f9287a004e66bc959aa87dc8a90c1.jpg', 'IMG_0042.jpg', 'image/jpeg', '436991e85e5bef19772e3a2c3e7e179a387f9287a004e66bc959aa87dc8a90c1', 1048576, 'beleg', '2034-12-31', '2026-03-08T21:00:00Z'),
  (3, NULL, 1, '2026/060afa9dc8cbdf8d6d822ac8444ade1be95b3e295fce872e2b2cf878b76339bf.pdf', 'QU-2026-001.pdf', 'application/pdf', '060afa9dc8cbdf8d6d822ac8444ade1be95b3e295fce872e2b2cf878b76339bf', 40960, 'rechnung_pdf', '2034-12-31', '2026-03-02T12:00:00Z'),
  (4, NULL, 2, '2026/d60e874378b4fd178a8467d97dc25738d4fd8255dbe04b2a6dbf40720681b825.pdf', 'RE-2026-001.pdf', 'application/pdf', 'd60e874378b4fd178a8467d97dc25738d4fd8255dbe04b2a6dbf40720681b825', 51200, 'rechnung_pdf', '2034-12-31', '2026-11-02T09:00:00Z'),
  (5, NULL, 3, '2026/703eb7cf74aa58aff2dd3f1c7507ef3678e9a027d098c3c215a9380f702ae3ec.pdf', 'RE-2026-002.pdf', 'application/pdf', '703eb7cf74aa58aff2dd3f1c7507ef3678e9a027d098c3c215a9380f702ae3ec', 51200, 'rechnung_pdf', '2034-12-31', '2026-06-15T13:00:00Z'),
  (6, NULL, 4, '2026/e79999a3b138eefcb2ea9604c6cb9dac8b39b10f19c5ce27fea87c04cde11f7d.pdf', 'RE-2026-003.pdf', 'application/pdf', 'e79999a3b138eefcb2ea9604c6cb9dac8b39b10f19c5ce27fea87c04cde11f7d', 51200, 'rechnung_pdf', '2034-12-31', '2026-05-01T09:00:00Z'),
  (7, NULL, 3, '2026/c3b42dff35c952c0cb309c69c9160272f72f303eb2af100817c77078d8b7ad0e.jpg', 'Scan unterschrieben.jpg', 'image/jpeg', 'c3b42dff35c952c0cb309c69c9160272f72f303eb2af100817c77078d8b7ad0e', 204800, 'beleg', '2034-12-31', '2026-06-16T09:00:00Z'),
  (8, 11, NULL, '2026/94301135de87aea7de8ca71187210c3bb49f1b0fc208f5d9dec9ad1972b2e6a9.xml', 'rechnung.xml', 'application/xml', '94301135de87aea7de8ca71187210c3bb49f1b0fc208f5d9dec9ad1972b2e6a9', 8192, 'erechnung_xml', '2034-12-31', '2026-11-01T06:00:00Z'),
  (9, NULL, NULL, '2026/a57cf9eaf908c5ce5ca03f54e0afc1180adf2f417c60221eb588de917c06f3ea.pdf', 'versehentlich.pdf', 'application/pdf', 'a57cf9eaf908c5ce5ca03f54e0afc1180adf2f417c60221eb588de917c06f3ea', 1024, 'beleg', '2034-12-31', '2026-08-01T09:00:00Z'),
  (10, 1, NULL, '2025/281a37477f772e7821789956a6de408682d8d2c932ad5a65c485da55c4f83f69.pdf', 'Saatgut.pdf', 'application/pdf', '281a37477f772e7821789956a6de408682d8d2c932ad5a65c485da55c4f83f69', 20480, 'beleg', '2033-12-31', '2025-12-10T10:00:00Z');

-- Ausstellen: Nummer, Schnappschuss, PDF und Status in einem Schritt (Entwurf ⇒ ausgestellt)
UPDATE rechnungen SET nummer = 'QU-2026-001', status = 'bezahlt', kunde_name = 'Anna Schmidt', kunde_adresse = 'Lindenweg 3, 12345 Musterstadt', kunde_nummer = 'K-0001', bezahlt_am = '2026-03-02', pdf_beleg_id = 3, snapshot_json = '{"nummer":"QU-2026-001","dokument":{"logo":"logo-3598ce6f965b2481fe26316c06b30950c46ac7f8e7229f104aa78f579997668d.png"}}' WHERE id = 1;
UPDATE rechnungen SET nummer = 'RE-2026-001', status = 'offen', kunde_name = 'Müller & Söhne 100%', kunde_adresse = 'Industriestr. 7a, 54321 Neustadt', kunde_nummer = 'K-0002', pdf_beleg_id = 4, snapshot_json = '{"nummer":"RE-2026-001"}' WHERE id = 2;
UPDATE rechnungen SET nummer = 'RE-2026-002', status = 'bezahlt', kunde_name = 'Familie O''Brien', kunde_adresse = 'Rue de la Paix 1, 1000 Bruxelles, Belgien', kunde_nummer = 'K-0003', pdf_beleg_id = 5, scan_beleg_id = 7, snapshot_json = '{"nummer":"RE-2026-002"}', bezahlt_am = '2026-06-20', zahlungsart = 'bank' WHERE id = 3;
UPDATE rechnungen SET nummer = 'RE-2026-003', status = 'bezahlt', kunde_name = 'Müller & Söhne 100%', kunde_adresse = 'Industriestr. 7a, 54321 Neustadt', kunde_nummer = 'K-0002', pdf_beleg_id = 6, snapshot_json = '{"nummer":"RE-2026-003"}', bezahlt_am = '2026-05-10', zahlungsart = 'bank' WHERE id = 4;
UPDATE rechnungen SET nummer = 'AN-2026-001', status = 'angenommen', kunde_name = 'Müller & Söhne 100%', kunde_nummer = 'K-0002', snapshot_json = '{"nummer":"AN-2026-001"}' WHERE id = 6;
UPDATE rechnungen SET nummer = 'AN-2026-002', status = 'abgelehnt', kunde_name = 'Familie O''Brien', kunde_nummer = 'K-0003' WHERE id = 7;
UPDATE rechnungen SET nummer = 'EB-2026-001', status = 'bezahlt', bezahlt_am = '2026-04-04' WHERE id = 8;
UPDATE rechnungen SET nummer = 'RE-2026-004', status = 'offen', kunde_name = 'Müller & Söhne 100%', kunde_nummer = 'K-0002' WHERE id = 9;
-- Storno von RE-2026-003: Stornobeleg mit eigener Nummer, Original endgültig storniert
INSERT INTO rechnungen (id, art, nummer, status, kunde_id, kunde_name, kunde_adresse, kunde_nummer, datum, betreff, summe_cent, storno_von_id, erstellt_am, geaendert_am, zahlungsart) VALUES
  (5, 'storno', NULL, 'storniert', 2, 'Müller & Söhne 100%', 'Industriestr. 7a, 54321 Neustadt', 'K-0002', '2026-05-12', 'Storno zu RE-2026-003', 50000, 4, '2026-05-12T09:00:00Z', '2026-05-12T09:00:00Z', 'bank');
INSERT INTO rechnungspositionen (id, rechnung_id, pos, beschreibung, menge, einheit, einzelpreis_cent, ust_satz, kategorie_id) VALUES
  (13, 5, 1, 'Baumschnitt', -1, NULL, 50000, NULL, 1);
UPDATE rechnungen SET nummer = 'RE-2026-005' WHERE id = 5;
UPDATE rechnungen SET status = 'storniert', geaendert_am = '2026-05-12T09:00:00Z' WHERE id = 4;

-- Protokoll: alle Aktionen, Einstellungen mit Schlüssel, ein anonymisierter Eintrag
INSERT INTO protokoll (id, zeitpunkt, tabelle, datensatz_id, aktion, alt_json, neu_json, schluessel) VALUES
  (1, '2025-11-05T09:00:00Z', 'kunden', 1, 'neu', NULL, '{"name":"Anna Schmidt"}', NULL),
  (2, '2026-01-02T08:00:00Z', 'einstellungen', 0, 'geaendert', '{}', '{"name":"Gartenservice Müller"}', 'firma'),
  (3, '2026-03-02T12:00:00Z', 'buchungen', 2, 'neu', NULL, '{"betrag_cent":12345}', NULL),
  (4, '2026-03-09T08:00:00Z', 'buchungen', 4, 'geaendert', '{"privatanteil_prozent":0}', '{"privatanteil_prozent":30}', NULL),
  (5, '2026-05-12T09:00:00Z', 'rechnungen', 4, 'storniert', '{"status":"bezahlt"}', '{"status":"storniert"}', NULL),
  (6, '2026-04-28T08:00:00Z', 'rechnungen', 13, 'geloescht_entwurf', '{"betreff":"Beratung"}', NULL, NULL),
  (7, '2026-08-01T09:30:00Z', 'buchungen', 15, 'geloescht', '{"nummer":"2026-0014","betrag_cent":999}', NULL, NULL),
  (8, '2014-04-01T09:00:00Z', 'kunden', 4, 'neu', NULL, '{"name":"Anonymisiert"}', NULL),
  (9, '2026-11-01T09:00:00Z', 'nummernkreise', 0, 'geaendert', '{"muster":"RE-{JJJJ}-{NNN}"}', '{"muster":"RE-{JJJJ}-{NNN}"}', 'rechnung');

-- Festschreibung bis Ende 2025 (Buchung 1 liegt darin und ist festgeschrieben)
INSERT INTO festschreibungen (bis_datum, am) VALUES ('2025-12-31', '2026-01-10T08:00:00Z');

-- Stand 13 (v1.3.x): Belegnummern frei (0013), eigene Vorlagen aus dem Baustein-Baukasten, Schnappschuss Version 1
INSERT INTO vorlagen (id, name, art, bloecke_json, ist_standard, geaendert_am, basis, archiviert) VALUES
  (4, 'Quittungsblock', 'quittung', '[{"typ":"rahmen","linie":"gestrichelt"},{"typ":"firmenblock","logo":false,"versal":true,"text":"{strasse} · {plz} {ort}\nSteuernr. {steuernummer}\n{telefon}\n{email}"},{"typ":"titel","versal":true},{"typ":"quittung_felder","stil":"formular","worte":false},{"typ":"steuerhinweis"},{"typ":"text","text":"Danke für Ihren Einkauf!"},{"typ":"unterschrift"}]', 0, '2026-11-29T10:00:00Z', 'formular', 0),
  (5, 'Rechnung mit Gruß', 'rechnung', '[{"typ":"kopf","logo":true},{"typ":"absenderzeile"},{"typ":"anschrift_meta"},{"typ":"titel"},{"typ":"betreff","text":"Betreff: {betreff}"},{"typ":"text","text":"Hallo {kunde},\n{einleitung}"},{"typ":"positionen"},{"typ":"summe"},{"typ":"steuerhinweis"},{"typ":"zahlung","text":"Zahlbar bis {faellig}.","qr":false},{"typ":"text","text":"<b>Wichtig:</b> Termine bitte 24 h vorher absagen."},{"typ":"gruss","text":"Viele Grüße\n{inhaber}"},{"typ":"datenschutz","aus":true},{"typ":"fusszeile"}]', 0, '2026-11-29T11:00:00Z', 'klassisch', 0);
UPDATE einstellungen SET wert = '{"quittung":"eigen:4","rechnung":"eigen:5"}' WHERE schluessel = 'vorlagen_design';

INSERT INTO rechnungen (id, art, nummer, status, kunde_id, kunde_name, kunde_adresse, kunde_nummer, datum, leistung_von, leistung_bis, faellig_am, betreff, einleitung, schlusstext, summe_cent, vorlage_id, pdf_beleg_id, scan_beleg_id, termin_id, snapshot_json, bezahlt_am, storno_von_id, erstellt_am, geaendert_am, zahlungsart, entwurf_json) VALUES
  (14, 'rechnung', NULL, 'entwurf', 1, NULL, NULL, NULL, '2026-11-29', '2026-11-29', '2026-11-29', '2026-12-13', 'Laub entfernen', 'vielen Dank für Ihren Auftrag.', NULL, 9000, 5, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-29T11:00:00Z', '2026-11-29T11:00:00Z', NULL, NULL),
  (15, 'quittung', NULL, 'entwurf', NULL, NULL, NULL, NULL, '2026-11-29', NULL, NULL, NULL, 'Pflanzen', NULL, NULL, 2400, 4, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-29T12:00:00Z', '2026-11-29T12:00:00Z', 'bar', NULL),
  (16, 'quittung', NULL, 'entwurf', 2, NULL, NULL, NULL, '2026-11-30', NULL, NULL, NULL, 'Rasen mähen', NULL, NULL, 6000, 4, NULL, NULL, NULL, NULL, NULL, NULL, '2026-11-30T09:00:00Z', '2026-11-30T09:00:00Z', 'bar', '{"vorlage_design":"eigen:4"}');
INSERT INTO rechnungspositionen (id, rechnung_id, pos, beschreibung, menge, einheit, einzelpreis_cent, ust_satz, kategorie_id) VALUES
  (14, 14, 1, 'Laub entfernen', 2, 'Std.', 4500, NULL, 1),
  (15, 15, 1, 'Stauden', 4, 'Stk.', 600, NULL, 1),
  (16, 16, 1, 'Rasen mähen', 2, 'Std.', 3000, NULL, 1);
INSERT INTO belege (id, buchung_id, rechnung_id, pfad, originalname, mime, sha256, groesse, art, aufbewahren_bis, erstellt_am) VALUES
  (11, NULL, 14, '2026/0b2c1f7e3f6d3a4c5b6a79881726354433221100ffeeddccbbaa998877665544.pdf', 'RE-2026-002.pdf', 'application/pdf', '0b2c1f7e3f6d3a4c5b6a79881726354433221100ffeeddccbbaa998877665544', 51200, 'rechnung_pdf', '2036-12-31', '2026-11-29T11:00:00Z'),
  (12, NULL, 15, '2026/1c3d2e8f4a7e4b5d6c7b8a99928374655443322110ffeeddccbbaa9988776655.pdf', 'Quittung.pdf', 'application/pdf', '1c3d2e8f4a7e4b5d6c7b8a99928374655443322110ffeeddccbbaa9988776655', 30720, 'rechnung_pdf', '2036-12-31', '2026-11-29T12:00:00Z');
-- doppelte Nummer (RE-2026-002 gibt es schon, seit 0013 nur ein Hinweis) mit Schnappschuss Version 1
UPDATE rechnungen SET nummer = 'RE-2026-002', status = 'offen', kunde_name = 'Anna Schmidt', kunde_adresse = 'Lindenweg 3, 12345 Musterstadt', kunde_nummer = 'K-0001', pdf_beleg_id = 11, snapshot_json = '{"version":1,"dokument":{"art":"rechnung","nummer":"RE-2026-002","storniert":false,"datum":"2026-11-29","leistung_von":"2026-11-29","leistung_bis":"2026-11-29","faellig_am":"2026-12-13","kunde":{"id":1,"nummer":"K-0001","name":"Anna Schmidt","zusatz":"","strasse":"Lindenweg 3","plz":"12345","ort":"Musterstadt","email":"anna@example.org"},"betreff":"Laub entfernen","einleitung":"vielen Dank für Ihren Auftrag.","schlusstext":"","positionen":[{"beschreibung":"Laub entfernen","menge":2,"einheit":"Std.","einzelpreis_cent":4500}],"zahlungsweg":null,"quittiert":null,"eigenbeleg":null,"ausgestellt_am":"2026-11-29","firma":{"name":"Gartenservice Müller","inhaber":"Jörg Müller","strasse":"Hauptstraße 1","plz":"12345","ort":"Musterstadt","iban":"DE02120300000000202051","steuernummer":"12/345/67890"},"logo":"logo-3598ce6f965b2481fe26316c06b30950c46ac7f8e7229f104aa78f579997668d.png","ust_modus":"klein","akzent":"#3b82f6"},"bausteine":[{"typ":"kopf","logo":true},{"typ":"absenderzeile"},{"typ":"anschrift_meta"},{"typ":"titel"},{"typ":"betreff","text":"Betreff: {betreff}"},{"typ":"text","text":"Hallo {kunde},\n{einleitung}"},{"typ":"positionen"},{"typ":"summe"},{"typ":"steuerhinweis"},{"typ":"zahlung","text":"Zahlbar bis {faellig}.","qr":false},{"typ":"text","text":"<b>Wichtig:</b> Termine bitte 24 h vorher absagen."},{"typ":"gruss","text":"Viele Grüße\n{inhaber}"},{"typ":"fusszeile"}]}' WHERE id = 14;
-- ohne Nummer ausgestellt (nummer ''), Quittungsblock, Barverkauf ohne Kunden
UPDATE rechnungen SET nummer = '', status = 'bezahlt', bezahlt_am = '2026-11-29', pdf_beleg_id = 12, snapshot_json = '{"version":1,"dokument":{"art":"quittung","nummer":"","storniert":false,"datum":"2026-11-29","leistung_von":null,"leistung_bis":null,"faellig_am":null,"kunde":null,"betreff":"Pflanzen","einleitung":"","schlusstext":"","positionen":[{"beschreibung":"Stauden","menge":4,"einheit":"Stk.","einzelpreis_cent":600}],"zahlungsweg":"bar","quittiert":null,"eigenbeleg":null,"buchung_nr":null,"ausgestellt_am":"2026-11-29","firma":{"name":"Gartenservice Müller","inhaber":"Jörg Müller","strasse":"Hauptstraße 1","plz":"12345","ort":"Musterstadt","steuernummer":"12/345/67890"},"logo":null,"ust_modus":"klein"},"bausteine":[{"typ":"rahmen","linie":"gestrichelt"},{"typ":"firmenblock","logo":false,"versal":true},{"typ":"titel","versal":true},{"typ":"quittung_felder","stil":"formular","worte":false},{"typ":"steuerhinweis"},{"typ":"text","text":"Danke für Ihren Einkauf!"},{"typ":"unterschrift"}]}' WHERE id = 15;
INSERT INTO protokoll (id, zeitpunkt, tabelle, datensatz_id, aktion, alt_json, neu_json, schluessel) VALUES
  (10, '2026-11-29T11:00:00Z', 'rechnungen', 14, 'geaendert', '{"nummer":null}', '{"nummer":"RE-2026-002","hinweis":"Nummer schon vergeben"}', NULL),
  (11, '2026-11-29T12:00:00Z', 'rechnungen', 15, 'geaendert', '{"nummer":null}', '{"nummer":""}', NULL);

-- Stand 15 (v1.5.0): Vorlagen mit Abschnitten (0014), Kunde löschen trotz storniertem Beleg (0015)
-- Eigene Rechnung im Abschnitte-Editor gespeichert: abschnitte_json neu, bloecke_json bleibt unverändert stehen
UPDATE vorlagen SET abschnitte_json = '{"version":1,"design":"klassisch","gestaltung":{"akzent":"#0ea5e9","logo":true,"fusszeile":"Mitglied im Verband Garten & Landschaft"},"abschnitte":[{"typ":"betreff","an":true,"text":"Betreff: {betreff}"},{"typ":"einleitung","an":true,"text":"Hallo {kunde},\n{einleitung}"},{"typ":"positionen","an":true},{"typ":"summe","an":true},{"typ":"betrag_in_worten","an":false},{"typ":"zahlung","an":true,"text":"Zahlbar bis {faellig}.","girocode":true},{"typ":"freitext","an":true,"text":"<b>Wichtig:</b> Termine bitte 24 h vorher absagen."},{"typ":"schlusstext","an":true,"text":"{schlusstext}"},{"typ":"gruss","an":true,"text":"Viele Grüße\n{inhaber}"},{"typ":"unterschrift","an":false},{"typ":"datenschutz","an":false,"text":"Ihre Daten nutze ich nur für diesen Auftrag."}]}', basis = 'klassisch', geaendert_am = '2026-12-05T10:00:00Z' WHERE id = 5;
-- Neue eigene Quittung nur aus dem Abschnitte-Editor (bloecke_json = was sie druckt) und eine archivierte mit
-- unbekanntem Design und unbekanntem Abschnitt (Lesen fällt auf den Standard zurück)
INSERT INTO vorlagen (id, name, art, bloecke_json, ist_standard, geaendert_am, basis, archiviert, abschnitte_json) VALUES
  (6, 'Quittung kurz & knapp', 'quittung', '[{"typ":"kopf","logo":false},{"typ":"titel"},{"typ":"quittung_felder","stil":"klassisch","worte":true},{"typ":"steuerhinweis"},{"typ":"unterschrift"}]', 0, '2026-12-06T09:00:00Z', 'klassisch', 0, '{"version":1,"design":"klassisch","gestaltung":{"akzent":null,"logo":false,"fusszeile":""},"abschnitte":[{"typ":"quittungsangaben","an":true},{"typ":"betrag_in_worten","an":true},{"typ":"freitext","an":true,"text":"Betrag dankend erhalten – {datum}"},{"typ":"unterschrift","an":true},{"typ":"datenschutz","an":false,"text":""}]}'),
  (7, 'Versuch (archiviert)', 'rechnung', '[]', 0, '2026-12-06T10:00:00Z', 'klassisch', 1, '{"version":9,"design":"gibtsnicht","gestaltung":{"akzent":"rot"},"abschnitte":[{"typ":"wasneues","an":true},{"typ":"freitext","text":"€ ½ \\ {x} $"}]}');
UPDATE einstellungen SET wert = '{"quittung":"eigen:6","rechnung":"eigen:5"}' WHERE schluessel = 'vorlagen_design';

-- Kunde K-0005 mit Rechnung (bezahlt, Buchung), dann storniert (Stornobeleg, Gegenbuchung), dann gelöscht:
-- kunde_id ⇒ NULL an Beleg, Stornobeleg, Buchung und Gegenbuchung (je Zeile protokolliert), Schnappschuss bleibt
INSERT INTO kunden (id, nummer, name, zusatz, strasse, plz, ort, land, email, telefon, notiz, erstellt_am) VALUES
  (5, 'K-0005', 'Peter Probe', NULL, 'Ahornallee 9', '12345', 'Musterstadt', 'DE', 'peter@example.org', NULL, NULL, '2026-12-01T09:00:00Z');
UPDATE nummernkreise SET naechste = 6 WHERE id = 'kunde';
INSERT INTO rechnungen (id, art, nummer, status, kunde_id, kunde_name, kunde_adresse, kunde_nummer, datum, leistung_von, leistung_bis, faellig_am, betreff, einleitung, schlusstext, summe_cent, vorlage_id, pdf_beleg_id, scan_beleg_id, termin_id, snapshot_json, bezahlt_am, storno_von_id, erstellt_am, geaendert_am, zahlungsart, entwurf_json) VALUES
  (17, 'rechnung', NULL, 'entwurf', 5, NULL, NULL, NULL, '2026-12-02', '2026-12-01', '2026-12-01', '2026-12-16', 'Baum fällen', 'vielen Dank für Ihren Auftrag.', 'Bitte Brennholz abholen.', 35000, 5, NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-02T09:00:00Z', '2026-12-02T09:00:00Z', NULL, '{"vorlage_design":"eigen:5"}'),
  (19, 'quittung', NULL, 'entwurf', NULL, NULL, NULL, NULL, '2026-12-06', NULL, NULL, NULL, 'Kaminholz', NULL, NULL, 4500, 6, NULL, NULL, NULL, NULL, NULL, NULL, '2026-12-06T11:00:00Z', '2026-12-06T11:00:00Z', 'bar', NULL);
INSERT INTO rechnungspositionen (id, rechnung_id, pos, beschreibung, menge, einheit, einzelpreis_cent, ust_satz, kategorie_id) VALUES
  (17, 17, 1, 'Baum fällen', 1, 'Pausch.', 30000, NULL, 1),
  (18, 17, 2, 'Abfahrt Grünschnitt', 1, NULL, 5000, NULL, 1),
  (19, 19, 1, 'Kaminholz (Raummeter)', 1.5, 'rm', 3000, NULL, 51);
INSERT INTO belege (id, buchung_id, rechnung_id, pfad, originalname, mime, sha256, groesse, art, aufbewahren_bis, erstellt_am) VALUES
  (13, NULL, 17, '2026/2d4e3f9a5b8f5c6e7d8c9baa039485766554433221100ffeeddccbbaa9988776.pdf', 'RE-2026-006.pdf', 'application/pdf', '2d4e3f9a5b8f5c6e7d8c9baa039485766554433221100ffeeddccbbaa9988776', 52224, 'rechnung_pdf', '2036-12-31', '2026-12-02T09:00:00Z'),
  (14, NULL, 19, '2026/3e5f4a0b6c9a6d7f8e9dacbb14a596877665544332211000ffeeddccbbaa99887.pdf', 'QU-2026-002.pdf', 'application/pdf', '3e5f4a0b6c9a6d7f8e9dacbb14a596877665544332211000ffeeddccbbaa99887', 28672, 'rechnung_pdf', '2036-12-31', '2026-12-06T11:00:00Z');
-- Ausstellen mit Schnappschuss Version 2 (Vorlage mit Abschnitten statt Bausteinen)
UPDATE rechnungen SET nummer = 'RE-2026-006', status = 'offen', kunde_name = 'Peter Probe', kunde_adresse = 'Ahornallee 9, 12345 Musterstadt', kunde_nummer = 'K-0005', pdf_beleg_id = 13, snapshot_json = '{"version":2,"design":"klassisch","gestaltung":{"akzent":"#0ea5e9","logo":true,"fusszeile":"Mitglied im Verband Garten & Landschaft"},"abschnitte":[{"typ":"betreff","an":true,"text":"Betreff: {betreff}"},{"typ":"einleitung","an":true,"text":"Hallo {kunde},\n{einleitung}"},{"typ":"positionen","an":true},{"typ":"summe","an":true},{"typ":"zahlung","an":true,"text":"Zahlbar bis {faellig}.","girocode":true},{"typ":"schlusstext","an":true,"text":"{schlusstext}"},{"typ":"gruss","an":true,"text":"Viele Grüße\n{inhaber}"}],"dokument":{"art":"rechnung","nummer":"RE-2026-006","storniert":false,"datum":"2026-12-02","leistung_von":"2026-12-01","leistung_bis":"2026-12-01","faellig_am":"2026-12-16","buchung_nr":null,"kunde":{"id":5,"nummer":"K-0005","name":"Peter Probe","zusatz":"","strasse":"Ahornallee 9","plz":"12345","ort":"Musterstadt","email":"peter@example.org"},"betreff":"Baum fällen","einleitung":"vielen Dank für Ihren Auftrag.","schlusstext":"Bitte Brennholz abholen.","positionen":[{"beschreibung":"Baum fällen","menge":1,"einheit":"Pausch.","einzelpreis_cent":30000},{"beschreibung":"Abfahrt Grünschnitt","menge":1,"einheit":"","einzelpreis_cent":5000}],"zahlungsweg":null,"quittiert":null,"eigenbeleg":null,"ausgestellt_am":"2026-12-02","firma":{"name":"Gartenservice Müller","inhaber":"Jörg Müller","strasse":"Hauptstraße 1","plz":"12345","ort":"Musterstadt","iban":"DE02120300000000202051","steuernummer":"12/345/67890"},"logo":"logo-3598ce6f965b2481fe26316c06b30950c46ac7f8e7229f104aa78f579997668d.png","ust_modus":"klein","akzent":"#3b82f6"}}' WHERE id = 17;
UPDATE rechnungen SET nummer = 'QU-2026-002', status = 'bezahlt', bezahlt_am = '2026-12-06', pdf_beleg_id = 14, snapshot_json = '{"version":2,"design":"klassisch","gestaltung":{"akzent":null,"logo":false,"fusszeile":""},"abschnitte":[{"typ":"quittungsangaben","an":true},{"typ":"betrag_in_worten","an":true},{"typ":"freitext","an":true,"text":"Betrag dankend erhalten – {datum}"},{"typ":"unterschrift","an":true}],"dokument":{"art":"quittung","nummer":"QU-2026-002","storniert":false,"datum":"2026-12-06","leistung_von":null,"leistung_bis":null,"faellig_am":null,"buchung_nr":"2026-0016","kunde":null,"betreff":"Kaminholz","einleitung":"","schlusstext":"","positionen":[{"beschreibung":"Kaminholz (Raummeter)","menge":1.5,"einheit":"rm","einzelpreis_cent":3000}],"zahlungsweg":"bar","quittiert":null,"eigenbeleg":null,"ausgestellt_am":"2026-12-06","firma":{"name":"Gartenservice Müller","inhaber":"Jörg Müller","strasse":"Hauptstraße 1","plz":"12345","ort":"Musterstadt","steuernummer":"12/345/67890"},"logo":null,"ust_modus":"klein"}}' WHERE id = 19;
INSERT INTO buchungen (id, nummer, typ, zahlungsdatum, belegdatum, betrag_cent, ust_satz, ust_cent, privatanteil_prozent, kategorie_id, kunde_id, lieferant, art, zahlungsart, belegnummer, beschreibung, extra_json, rechnung_id, termin_id, anlage_id, storno_von_id, wiederkehrend_id, festgeschrieben, erstellt_am, geaendert_am) VALUES
  (16, '2026-0015', 'einnahme', '2026-12-04', '2026-12-02', 35000, NULL, NULL, 0, 1, 5, NULL, 'zahlung', 'bank', 'RE-2026-006', 'Baum fällen', NULL, 17, NULL, NULL, NULL, NULL, 0, '2026-12-04T09:00:00Z', '2026-12-04T09:00:00Z'),
  (17, '2026-0016', 'einnahme', '2026-12-06', '2026-12-06', 4500, NULL, NULL, 0, 51, NULL, NULL, 'zahlung', 'bar', 'QU-2026-002', 'Kaminholz', NULL, 19, NULL, NULL, NULL, NULL, 0, '2026-12-06T11:00:00Z', '2026-12-06T11:00:00Z');
UPDATE rechnungen SET status = 'bezahlt', bezahlt_am = '2026-12-04', zahlungsart = 'bank', geaendert_am = '2026-12-04T09:00:00Z' WHERE id = 17;
-- Storno: Stornobeleg mit Positionen, dann Nummer; Original endgültig storniert; Gegenbuchung
INSERT INTO rechnungen (id, art, nummer, status, kunde_id, kunde_name, kunde_adresse, kunde_nummer, datum, betreff, summe_cent, storno_von_id, erstellt_am, geaendert_am, zahlungsart) VALUES
  (18, 'storno', NULL, 'storniert', 5, 'Peter Probe', 'Ahornallee 9, 12345 Musterstadt', 'K-0005', '2026-12-07', 'Storno zu RE-2026-006', 35000, 17, '2026-12-07T09:00:00Z', '2026-12-07T09:00:00Z', 'bank');
INSERT INTO rechnungspositionen (id, rechnung_id, pos, beschreibung, menge, einheit, einzelpreis_cent, ust_satz, kategorie_id) VALUES
  (20, 18, 1, 'Baum fällen', -1, 'Pausch.', 30000, NULL, 1),
  (21, 18, 2, 'Abfahrt Grünschnitt', -1, NULL, 5000, NULL, 1);
UPDATE rechnungen SET nummer = 'RE-2026-007' WHERE id = 18;
UPDATE rechnungen SET status = 'storniert', geaendert_am = '2026-12-07T09:00:00Z' WHERE id = 17;
INSERT INTO buchungen (id, nummer, typ, zahlungsdatum, belegdatum, betrag_cent, ust_satz, ust_cent, privatanteil_prozent, kategorie_id, kunde_id, lieferant, art, zahlungsart, belegnummer, beschreibung, extra_json, rechnung_id, termin_id, anlage_id, storno_von_id, wiederkehrend_id, festgeschrieben, erstellt_am, geaendert_am) VALUES
  (18, '2026-0017', 'einnahme', '2026-12-07', '2026-12-02', 35000, NULL, NULL, 0, 1, 5, NULL, 'zahlung', 'bank', 'RE-2026-006', 'Storno: Baum fällen', NULL, 17, NULL, NULL, 16, NULL, 0, '2026-12-07T09:00:00Z', '2026-12-07T09:00:00Z');
UPDATE nummernkreise SET naechste = 18 WHERE id = 'buchung';
UPDATE nummernkreise SET naechste = 8 WHERE id = 'rechnung';
UPDATE nummernkreise SET naechste = 3 WHERE id = 'quittung';
-- Kunde löschen (kunden.rs → loeschen): erst entknüpfen, dann die Zeile weg; alles protokolliert
UPDATE rechnungen SET kunde_id = NULL, geaendert_am = '2026-12-08T10:00:00Z' WHERE id IN (17, 18);
UPDATE buchungen SET kunde_id = NULL, geaendert_am = '2026-12-08T10:00:00Z' WHERE id IN (16, 18);
DELETE FROM kunden WHERE id = 5;
INSERT INTO protokoll (id, zeitpunkt, tabelle, datensatz_id, aktion, alt_json, neu_json, schluessel) VALUES
  (12, '2026-12-01T09:00:00Z', 'kunden', 5, 'neu', NULL, '{"nummer":"K-0005","name":"Peter Probe"}', NULL),
  (13, '2026-12-05T10:00:00Z', 'vorlagen', 5, 'geaendert', '{"abschnitte_json":null}', '{"abschnitte_json":"(Modell)"}', NULL),
  (14, '2026-12-07T09:00:00Z', 'rechnungen', 17, 'storniert', '{"status":"bezahlt"}', '{"status":"storniert"}', NULL),
  (15, '2026-12-08T10:00:00Z', 'rechnungen', 17, 'geaendert', '{"kunde_id":5}', '{"kunde_id":null}', NULL),
  (16, '2026-12-08T10:00:00Z', 'rechnungen', 18, 'geaendert', '{"kunde_id":5}', '{"kunde_id":null}', NULL),
  (17, '2026-12-08T10:00:00Z', 'buchungen', 16, 'geaendert', '{"kunde_id":5}', '{"kunde_id":null}', NULL),
  (18, '2026-12-08T10:00:00Z', 'buchungen', 18, 'geaendert', '{"kunde_id":5}', '{"kunde_id":null}', NULL),
  (19, '2026-12-08T10:00:00Z', 'kunden', 5, 'geloescht', '{"id":5,"nummer":"K-0005","name":"Peter Probe","strasse":"Ahornallee 9","plz":"12345","ort":"Musterstadt","land":"DE","email":"peter@example.org"}', NULL, NULL);

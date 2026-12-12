import { describe, expect, it } from 'vitest';
import { filtere, faelligSchluessel, heuhaufen, passtReiter, type BelegZeile, type ListenZeile } from './rechnungen';
import { SCAN_BADGE, scanArtTitel, scanBetrag, scanStatusTitel, scanZeile, type ScanRoh } from './scans';
import { normalize } from './suche';

const HEUTE = '2026-10-22';

const roh = (r: Partial<ScanRoh> = {}): ScanRoh => ({
  id: 11,
  buchung_id: 5,
  pfad: '2026/ab12.pdf',
  originalname: 'tankbeleg.pdf',
  mime: 'application/pdf',
  erstellt_am: '2026-10-06T08:00:00Z',
  buchung_nummer: '2026-0042',
  typ: 'ausgabe',
  betrag_cent: 6_789,
  belegdatum: '2026-10-04',
  zahlungsdatum: '2026-10-05',
  belegnummer: 'R-4711',
  beschreibung: 'Diesel',
  gegenueber: 'Aral Tankstelle',
  storniert: 0,
  ...r,
});

const ohneBuchung: Partial<ScanRoh> = {
  buchung_id: null,
  buchung_nummer: null,
  typ: null,
  betrag_cent: null,
  belegdatum: null,
  zahlungsdatum: null,
  belegnummer: null,
  beschreibung: null,
  gegenueber: null,
  storniert: 0,
};

const beleg = (z: Partial<BelegZeile>): BelegZeile => ({
  id: 1,
  art: 'rechnung',
  nummer: 'RE-2026-001',
  status: 'offen',
  kunde_id: 1,
  kunde_name: 'Hausverwaltung Kaiser',
  datum: '2026-10-01',
  faellig_am: '2026-10-30',
  bezahlt_am: null,
  zahlungsart: null,
  betreff: 'Heckenschnitt',
  summe_cent: 15_300,
  termin_id: null,
  termin_datum: null,
  termin_von: null,
  termin_status: null,
  storno_von_id: null,
  storniert_am: null,
  pdf_beleg_id: null,
  scan_beleg_id: null,
  ...z,
});

describe('Scan-Zeile', () => {
  it('mit Buchung: Belegnummer, Geschäft, Beschreibung + Dateiname, Belegdatum, Ausgabe negativ', () => {
    const z = scanZeile(roh());
    expect(z).toMatchObject({
      art: 'scan',
      id: 11,
      buchung_id: 5,
      nummer: 'R-4711',
      nummer_ist_buchung: false,
      kunde_name: 'Aral Tankstelle',
      betreff: 'Diesel',
      betreff_datei: 'tankbeleg.pdf',
      datei_art: 'pdf',
      datum: '2026-10-04',
      zahlungsdatum: '2026-10-05',
      summe_cent: -6_789,
      status: 'gebucht',
    });
    expect(scanBetrag(z)).toBe('−67,89 €');
    expect(SCAN_BADGE[z.status].text).toBe('Gebucht');
    expect(scanArtTitel(z)).toBe('Scan · tankbeleg.pdf · PDF');
    // Zahlungsweg der Buchung (Filter der Belegliste); ohne Angabe bzw. ohne Buchung keiner
    expect(z.zahlungsart).toBeNull();
    expect(scanZeile(roh({ zahlungsart: 'bar' })).zahlungsart).toBe('bar');
    expect(scanZeile(roh({ ...ohneBuchung, zahlungsart: 'bar' })).zahlungsart).toBeNull();
  });

  it('ohne Belegnummer die Buchungsnummer; „Papier“ zählt nicht als Nummer; Einnahme positiv', () => {
    const z = scanZeile(roh({ belegnummer: null, typ: 'einnahme', betrag_cent: 12_000, gegenueber: 'Anna Schmidt' }));
    expect(z.nummer).toBe('2026-0042');
    expect(z.nummer_ist_buchung).toBe(true);
    expect(z.summe_cent).toBe(12_000);
    expect(scanBetrag(z)).toBe('120,00 €');
    expect(scanZeile(roh({ belegnummer: 'Papier' })).nummer).toBe('2026-0042');
    expect(scanZeile(roh({ belegnummer: '  ' })).nummer).toBe('2026-0042');
  });

  it('Datum: Belegdatum, sonst Zahlungsdatum; ohne Beschreibung steht der Dateiname im Betreff', () => {
    expect(scanZeile(roh({ belegdatum: null })).datum).toBe('2026-10-05');
    const z = scanZeile(roh({ beschreibung: '', originalname: null, pfad: '2026/ff00.jpg', mime: 'image/jpeg' }));
    expect(z.betreff).toBe('ff00.jpg');
    expect(z.betreff_datei).toBeNull();
    expect(z.datei_art).toBe('bild');
  });

  it('ohne Buchung: kein Nummer/Kunde/Betrag, Datum der Ablage, Status „Ohne Buchung“', () => {
    const z = scanZeile(roh(ohneBuchung));
    expect(z).toMatchObject({ buchung_id: null, nummer: null, kunde_name: null, betreff: 'tankbeleg.pdf', zahlungsdatum: null, summe_cent: 0, status: 'ohne-buchung' });
    expect(z.datum).toBe('2026-10-06');
    expect(scanBetrag(z)).toBe('—');
    expect(SCAN_BADGE[z.status]).toEqual({ klasse: 'entwurf', text: 'Ohne Buchung' });
    expect(scanStatusTitel(z)).toContain('gelöscht');
    // unlesbarer Zeitstempel: Datumsteil, sonst gar keins
    expect(scanZeile(roh({ ...ohneBuchung, erstellt_am: '2026-09-30 x' })).datum).toBe('2026-09-30');
    expect(scanZeile(roh({ ...ohneBuchung, erstellt_am: 'kaputt' })).datum).toBeNull();
  });

  it('stornierte Buchung: Status „Storniert“, Betrag bleibt sichtbar', () => {
    const z = scanZeile(roh({ storniert: 1 }));
    expect(z.status).toBe('storniert');
    expect(scanBetrag(z)).toBe('−67,89 €');
    expect(SCAN_BADGE[z.status].klasse).toBe('storniert');
  });
});

describe('Scans in der Belegliste', () => {
  const gebucht = scanZeile(roh());
  const ohne = scanZeile(roh({ ...ohneBuchung, id: 12, erstellt_am: '2026-10-20T09:00:00Z', originalname: 'foto quittung.jpg', mime: 'image/jpeg' }));
  const storniert = scanZeile(roh({ id: 13, storniert: 1, belegnummer: null, buchung_nummer: '2026-0050', beschreibung: 'Werkzeug', betrag_cent: 2_000 }));
  const alt = scanZeile(roh({ id: 14, belegdatum: '2026-08-01', zahlungsdatum: '2026-08-02', belegnummer: null, buchung_nummer: '2026-0010' }));
  const alle: ListenZeile[] = [
    beleg({ id: 1 }),
    beleg({ id: 2, art: 'quittung', nummer: 'QU-2026-007', status: 'bezahlt', datum: '2026-10-05', kunde_name: 'Anna Schmidt', summe_cent: 6_500 }),
    beleg({ id: 3, art: 'quittung', nummer: null, status: 'entwurf', datum: '2026-10-21', summe_cent: 0 }),
    gebucht,
    ohne,
    storniert,
    alt,
  ];
  const oktober = { von: '2026-10-01', bis: '2026-10-31' };
  const datum = { feld: 'datum', richtung: -1 } as const;

  it('Reiter: Alle immer, Bezahlt nur gebucht, nie Offen', () => {
    for (const z of [gebucht, ohne, storniert]) {
      expect(passtReiter(z, 'alle')).toBe(true);
      expect(passtReiter(z, 'offen')).toBe(false);
      expect(passtReiter(z, 'angebote')).toBe(false);
      expect(passtReiter(z, 'entwuerfe')).toBe(false);
    }
    expect(passtReiter(gebucht, 'bezahlt')).toBe(true);
    expect(passtReiter(ohne, 'bezahlt')).toBe(false);
    expect(passtReiter(storniert, 'bezahlt')).toBe(false);
  });

  it('Zähler und Zeitraum zählen Scans mit; Sortierung über alle Zeilen, Entwürfe dahinter', () => {
    const r = filtere(alle, { reiter: 'alle', q: '', zeitraum: oktober, sortierung: datum, heute: HEUTE });
    expect(r.reiter).toEqual({ alle: 5, offen: 1, bezahlt: 2, angebote: 0, entwuerfe: 1 });
    expect(r.zeilen.map((z) => `${z.art}${z.id}`)).toEqual(['scan12', 'quittung2', 'scan13', 'scan11', 'rechnung1']);
    const bezahlt = filtere(alle, { reiter: 'bezahlt', q: '', zeitraum: null, sortierung: datum, heute: HEUTE });
    expect(bezahlt.zeilen.map((z) => `${z.art}${z.id}`)).toEqual(['quittung2', 'scan11', 'scan14']);
    const offen = filtere(alle, { reiter: 'offen', q: '', zeitraum: null, sortierung: datum, heute: HEUTE });
    expect(offen.zeilen.map((z) => z.art)).toEqual(['rechnung']);
    const betrag = filtere(alle, { reiter: 'alle', q: '', zeitraum: oktober, sortierung: { feld: 'betrag', richtung: -1 }, heute: HEUTE });
    expect(betrag.zeilen.map((z) => z.summe_cent)).toEqual([15_300, 6_500, 0, -2_000, -6_789]);
    const kunde = filtere(alle, { reiter: 'alle', q: '', zeitraum: oktober, sortierung: { feld: 'kunde', richtung: 1 }, heute: HEUTE });
    expect(kunde.zeilen[0].kunde_name).toBe('Anna Schmidt');
  });

  it('Suche über Nummer, Buchungsnummer, Geschäft, Beschreibung, Dateiname und Betrag (alle Zeiträume)', () => {
    const treffer = (q: string) => filtere(alle, { reiter: 'offen', q, zeitraum: oktober, sortierung: datum, heute: HEUTE }).zeilen.map((z) => `${z.art}${z.id}`);
    expect(treffer('r-4711')).toEqual(['scan11']);
    expect(treffer('2026-0010')).toEqual(['scan14']);
    expect(treffer('aral diesel')).toEqual(['scan11', 'scan14']);
    expect(treffer('foto quittung')).toEqual(['scan12']);
    expect(treffer('werkzeug')).toEqual(['scan13']);
    expect(treffer('67,89')).toEqual(['scan11', 'scan14']);
    expect(heuhaufen(ohne)).toContain(normalize('Scan'));
  });

  it('„Fällig / Zahlung“ sortiert nach dem Zahlungsdatum', () => {
    expect(faelligSchluessel(gebucht)).toBe('2026-10-05');
    expect(faelligSchluessel(ohne)).toBe('2026-10-20');
  });
});

import { describe, expect, it } from 'vitest';
import { dokumentAusZeile, schnappschussLesen } from './belegpdf';
import type { BelegVoll } from './queries/rechnungen';
import { BEISPIEL_FIRMA, testbeleg } from './vorlagen/beispiel';
import { belegTitel, istEntwurf } from './vorlagen/dokument';
import { standardVorlage } from './vorlagen/standard';

const NAME = `logo-${'c3'.repeat(32)}.png`;
const snapshot = (dokument: Record<string, unknown>) =>
  JSON.stringify({ version: 1, dokument, bausteine: standardVorlage('rechnung') });
const ausgestellt = () => ({ ...testbeleg('rechnung', BEISPIEL_FIRMA, 'klein', '2026-10-22'), nummer: 'RE-2026-014' });

describe('Schnappschuss: ohne Nummer ausgestellt', () => {
  it('leere Nummer bleibt leer (kein Entwurf, kein Wasserzeichen)', () => {
    const s = schnappschussLesen(snapshot({ ...ausgestellt(), nummer: '' }));
    expect(s?.dokument.nummer).toBe('');
    expect(s && istEntwurf(s.dokument)).toBe(false);
    expect(schnappschussLesen(snapshot({ ...ausgestellt(), nummer: null }))?.dokument.nummer).toBeNull();
  });
});

describe('Schnappschuss: Firmenlogo von damals', () => {
  it('Dateiname aus dokument.logo, nicht das aktuelle Logo', () => {
    const s = schnappschussLesen(snapshot({ ...ausgestellt(), logo: NAME, akzent: '#0ea5e9' }));
    expect(s?.dokument.logo).toBe(NAME);
    expect(s?.dokument.nummer).toBe('RE-2026-014');
    expect(s?.akzent).toBe('#0ea5e9');
  });

  it('ohne Logo (ältere Schnappschüsse, zurückgesetzt) oder fremder Wert: keins', () => {
    expect(schnappschussLesen(snapshot(ausgestellt()))?.dokument.logo).toBeNull();
    expect(schnappschussLesen(snapshot({ ...ausgestellt(), logo: '' }))?.dokument.logo).toBeNull();
    expect(schnappschussLesen(snapshot({ ...ausgestellt(), logo: '../../kladdy.db' }))?.dokument.logo).toBeNull();
    expect(schnappschussLesen(snapshot({ ...ausgestellt(), logo: 7 }))?.dokument.logo).toBeNull();
  });
});

describe('Stornobeleg ohne Schnappschuss nachgebaut', () => {
  // nur die Felder, die hier zählen (wie ladeBeleg sie liefert)
  const storno = (teil: Partial<BelegVoll>): BelegVoll =>
    ({
      id: 2,
      art: 'storno',
      nummer: '',
      status: 'storniert',
      datum: '2026-10-16',
      summe_cent: -6_500,
      storno_von_id: 1,
      storno_von_art: 'quittung',
      storno_von_nummer: '',
      storno_von_datum: '2026-10-14',
      ...teil,
    }) as BelegVoll;

  it('ohne eigene Nummer und zu einem Original ohne Nummer: kein Entwurf, trotzdem Storno-Titel', () => {
    const s = dokumentAusZeile(storno({}), [], BEISPIEL_FIRMA, 'klein');
    expect(s.dokument.nummer).toBe('');
    expect(istEntwurf(s.dokument)).toBe(false);
    expect(s.dokument.storno_von).toEqual({ nummer: '', datum: '2026-10-14' });
    expect(belegTitel(s.dokument)).toBe('Storno-Quittung');
  });

  it('mit Nummern wie gehabt', () => {
    const s = dokumentAusZeile(storno({ nummer: 'QU-2026-002', storno_von_nummer: 'QU-2026-001' }), [], BEISPIEL_FIRMA, 'klein');
    expect(s.dokument.nummer).toBe('QU-2026-002');
    expect(s.dokument.storno_von?.nummer).toBe('QU-2026-001');
  });
});

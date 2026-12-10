import { describe, expect, it } from 'vitest';
import { ausgestellterBeleg, dokumentAusZeile, schnappschussLesen } from './belegpdf';
import type { BelegVoll } from './queries/rechnungen';
import { BEISPIEL_FIRMA, testbeleg } from './vorlagen/beispiel';
import { belegTitel, istEntwurf } from './vorlagen/dokument';
import { standardVorlage } from './vorlagen/standard';
import { ausBausteinen, druckBausteine, standardVorlageNeu } from './vorlagen/abschnitte';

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
  it('Kunde gelöscht (§2.10): Name und Nummer aus dem Schnappschuss bleiben, nur die Verknüpfung fällt weg', () => {
    const mit = { kunde_name: 'Anna Schmidt', kunde_nummer: 'K-0001', kunde_adresse: 'Gartenweg 3\n12345 Musterstadt' };
    const verknuepft = ausgestellterBeleg(storno({ ...mit, kunde_id: 7 }), [], BEISPIEL_FIRMA, 'klein').dokument.kunde;
    expect(verknuepft).toMatchObject({ id: 7, name: 'Anna Schmidt', nummer: 'K-0001' });
    const snap = dokumentAusZeile(storno({ ...mit, kunde_id: 7 }), [], BEISPIEL_FIRMA, 'klein');
    const geloest = ausgestellterBeleg(
      // Zeile mit anderem Namen: der Schnappschuss gilt
      storno({ ...mit, kunde_name: 'Zeile', kunde_id: null, snapshot_json: JSON.stringify(snap) }),
      [],
      BEISPIEL_FIRMA,
      'klein',
    );
    expect(geloest.dokument.kunde).toEqual({ ...verknuepft, id: null });
  });
});

describe('Schnappschuss Version 1 und 2 (§7.8)', () => {
  const quittung = () => ({ ...testbeleg('quittung', BEISPIEL_FIRMA, 'klein', '2026-10-22'), nummer: 'QU-2026-007' });

  it('Version 1: Bausteine bleiben, die Vorlage wird übersetzt (auch das Formular-Design)', () => {
    const bausteine = standardVorlage('quittung', 'formular');
    const s = schnappschussLesen(JSON.stringify({ version: 1, dokument: quittung(), bausteine }));
    expect(s?.bausteine).toEqual(bausteine);
    expect(s?.vorlage).toEqual(ausBausteinen('quittung', bausteine));
    expect(s?.vorlage.design).toBe('formular');
    // ohne Bausteine: Standard der Art
    const leer = schnappschussLesen(JSON.stringify({ version: 1, dokument: ausgestellt(), bausteine: [] }));
    expect(leer?.bausteine).toEqual(standardVorlage('rechnung'));
    expect(leer?.vorlage).toEqual(ausBausteinen('rechnung', standardVorlage('rechnung')));
  });

  it('Version 2: Vorlage wie eingefroren, Bausteine = was das Design druckt', () => {
    const vorlage = standardVorlageNeu('rechnung');
    vorlage.gestaltung = { akzent: '#123456', logo: false, fusszeile: 'Danke' };
    vorlage.abschnitte = [...vorlage.abschnitte].reverse();
    // so schreibt rechnungen.rs den Schnappschuss: Vorlage plus Dokument
    const s = schnappschussLesen(JSON.stringify({ ...vorlage, version: 2, dokument: { ...ausgestellt(), akzent: '#0ea5e9' } }));
    expect(s?.vorlage).toEqual(vorlage);
    expect(s?.bausteine).toEqual(druckBausteine('rechnung', vorlage));
    expect(s?.akzent).toBe('#0ea5e9');
    expect(s?.dokument.nummer).toBe('RE-2026-014');
  });

  it('Version 2 unvollständig: Pflichtabschnitte ergänzt, unbekanntes Design ⇒ klassisch, kaputt ⇒ Standard', () => {
    const s = schnappschussLesen(JSON.stringify({ version: 2, design: 'gibtsnicht', gestaltung: {}, abschnitte: [{ typ: 'freitext', an: true, text: 'Hallo' }], dokument: ausgestellt() }));
    expect(s?.vorlage.design).toBe('klassisch');
    expect(s?.vorlage.abschnitte.filter((a) => a.an).map((a) => a.typ)).toEqual(expect.arrayContaining(['positionen', 'summe', 'freitext']));
    const kaputt = schnappschussLesen(JSON.stringify({ version: 2, dokument: ausgestellt(), abschnitte: 'x' }));
    expect(kaputt?.vorlage).toEqual(standardVorlageNeu('rechnung'));
  });

  it('ohne Schnappschuss nachgebaut: Standardvorlage der Art', () => {
    const b = { id: 1, art: 'quittung', nummer: 'QU-1', status: 'bezahlt', datum: '2026-10-01', summe_cent: 100 } as BelegVoll;
    const s = dokumentAusZeile(b, [], BEISPIEL_FIRMA, 'klein');
    expect(s.vorlage).toEqual(standardVorlageNeu('quittung'));
    expect(s.bausteine).toEqual(druckBausteine('quittung', standardVorlageNeu('quittung')));
  });
});

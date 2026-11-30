import { describe, expect, it } from 'vitest';
import {
  EINSTELLUNG_BELEGNUMMERN_AUTO,
  HINWEIS_OHNE_NUMMER,
  HINWEIS_STORNO_OHNE_NUMMER,
  HINWEIS_UNUEBLICH,
  KREIS_NAMEN,
  MAX_NUMMER,
  STANDARD_MUSTER,
  ZAEHLER_MAX,
  belegnummernAutomatisch,
  eigeneNummerFehler,
  eigeneNummerHinweise,
  eigeneNummerPruefen,
  formatNummer,
  hoechsteLaufende,
  istAusgestellt,
  istJahresabhaengig,
  kreisVorschau,
  laufendeAusNummer,
  laufendeLesen,
  musterFehler,
  musterKollidieren,
  musterRegex,
  musterWechselFehler,
  naechsteFreieNummer,
  naechsteNummer,
  nummerText,
  ohneNummer,
  OHNE_NR,
  standNachEigener,
  stornoEigeneNummer,
  stornoNummerPruefen,
  stornoNummerVorschlag,
  vorschau,
  zaehlerSetzen,
  type NummernkreisId,
} from './numbering';
import standarddaten from '../../src-tauri/migrations/0002_standarddaten.sql?raw';

describe('formatNummer', () => {
  it('Standardmuster wie in der Anleitung', () => {
    expect(formatNummer(STANDARD_MUSTER.quittung, 2026, 105)).toBe('QU-2026-105');
    expect(formatNummer(STANDARD_MUSTER.rechnung, 2026, 14)).toBe('RE-2026-014');
    expect(formatNummer(STANDARD_MUSTER.angebot, 2026, 1)).toBe('AN-2026-001');
    expect(formatNummer(STANDARD_MUSTER.eigenbeleg, 2026, 7)).toBe('EB-2026-007');
    expect(formatNummer(STANDARD_MUSTER.buchung, 2026, 1)).toBe('2026-0001');
    expect(formatNummer(STANDARD_MUSTER.kunde, 0, 12)).toBe('K-0012');
  });

  it('schneidet große Nummern nicht ab', () => {
    expect(formatNummer('RE-{JJJJ}-{NNN}', 2026, 1000)).toBe('RE-2026-1000');
    expect(formatNummer('K-{NNNN}', 0, 123456)).toBe('K-123456');
  });

  it('zweistelliges Jahr, beliebige Stellen, Platzhalter an jeder Stelle', () => {
    expect(formatNummer('R{JJ}/{NNNNN}', 2026, 42)).toBe('R26/00042');
    expect(formatNummer('{N}', 0, 3)).toBe('3');
    expect(formatNummer('{NNN}-{JJJJ}', 2030, 9)).toBe('009-2030');
    expect(formatNummer('R{JJ}-{NN}', 2005, 1)).toBe('R05-01');
  });

  it('wirft bei ungültigen Eingaben', () => {
    expect(() => formatNummer('RE-{JJJJ}', 2026, 1)).toThrow(/laufende Nummer/);
    expect(() => formatNummer('RE-{NNN}', 2026, 0)).toThrow(RangeError);
    expect(() => formatNummer('RE-{NNN}', 2026, 1.5)).toThrow(RangeError);
    expect(() => formatNummer('RE-{JJJJ}-{NNN}', 0, 1)).toThrow(/Jahr 0/);
    expect(() => formatNummer('RE-{JJJJ}-{NNN}', 26, 1)).toThrow(RangeError);
  });
});

describe('Startdaten', () => {
  it('Migration 0002 legt dieselben Muster an wie STANDARD_MUSTER', () => {
    const zeilen = [...standarddaten.matchAll(/\('(\w+)',\s*'([^']+)',\s*0,\s*1\)/g)].map(([, id, muster]) => [id, muster]);
    expect(Object.fromEntries(zeilen)).toEqual(STANDARD_MUSTER);
  });
});

describe('musterFehler', () => {
  it('alle Standardmuster sind gültig', () => {
    for (const id of Object.keys(STANDARD_MUSTER) as NummernkreisId[]) {
      expect(musterFehler(STANDARD_MUSTER[id])).toBeNull();
      expect(KREIS_NAMEN[id]).toBeTruthy();
    }
  });

  it.each([
    ['', /leer/],
    ['   ', /leer/],
    ['RE-{JJJJ}', /laufende Nummer/],
    ['RE-{NNN}-{NN}', /nur eine/],
    ['RE-{MM}-{NNN}', /Unbekannter Platzhalter \{MM\}/],
    ['RE-{nnn}', /Unbekannter/],
    ['RE-{NNNNNNNNN}', /Unbekannter/],
    ['RE {NNN}', /keine Leerzeichen/],
    ['RE-{NNN}}', /Geschweifte/],
    ['RE-{{NNN}', /Geschweifte/],
    ['RE\\{NNN}', /Erlaubt sind/],
    ['RE-$-{NNN}', /Erlaubt sind/],
    ['R'.repeat(41) + '{N}', /höchstens 40/],
  ])('„%s“ ⇒ Fehler', (muster, meldung) => {
    expect(musterFehler(muster)).toMatch(meldung);
  });

  it('erlaubt Umlaute, Punkt, Schrägstrich, Unterstrich', () => {
    expect(musterFehler('Gü_{JJ}/{NNN}.x')).toBeNull();
  });
});

describe('istJahresabhaengig / vorschau', () => {
  it('erkennt das Jahr im Muster', () => {
    expect(istJahresabhaengig('RE-{JJJJ}-{NNN}')).toBe(true);
    expect(istJahresabhaengig('R{JJ}{NNN}')).toBe(true);
    expect(istJahresabhaengig('K-{NNNN}')).toBe(false);
  });

  it('Vorschau zeigt die erste Nummer oder null', () => {
    expect(vorschau('QU-{JJJJ}-{NNN}', 2026)).toBe('QU-2026-001');
    expect(vorschau('K-{NNNN}', 2026)).toBe('K-0001');
    expect(vorschau('QU-{JJJJ}', 2026)).toBeNull();
  });
});

describe('naechsteNummer', () => {
  const quittung = { muster: STANDARD_MUSTER.quittung, jahr: 2026, naechste: 105 };

  it('zählt im selben Jahr weiter', () => {
    expect(naechsteNummer(quittung, 2026)).toEqual({
      nummer: 'QU-2026-105',
      laufend: 105,
      stand: { jahr: 2026, naechste: 106 },
    });
  });

  it('beginnt im neuen Jahr bei 1', () => {
    expect(naechsteNummer(quittung, 2027)).toEqual({
      nummer: 'QU-2027-001',
      laufend: 1,
      stand: { jahr: 2027, naechste: 2 },
    });
  });

  it('frischer Kreis (jahr = 0 aus der Startmigration) beginnt bei 1 im laufenden Jahr', () => {
    expect(naechsteNummer({ muster: STANDARD_MUSTER.buchung, jahr: 0, naechste: 1 }, 2026)).toEqual({
      nummer: '2026-0001',
      laufend: 1,
      stand: { jahr: 2026, naechste: 2 },
    });
  });

  it('kein Weiterzählen in einem schon abgeschlossenen Jahr', () => {
    expect(() => naechsteNummer(quittung, 2025)).toThrow(/2025/);
  });

  it('Kundennummern laufen jahresunabhängig weiter', () => {
    const kunde = { muster: STANDARD_MUSTER.kunde, jahr: 0, naechste: 12 };
    expect(naechsteNummer(kunde, 2026)).toEqual({ nummer: 'K-0012', laufend: 12, stand: { jahr: 0, naechste: 13 } });
    expect(naechsteNummer(kunde, 2031).nummer).toBe('K-0012');
  });

  it('lückenlos: mehrfach hintereinander vergeben', () => {
    let kreis = { muster: STANDARD_MUSTER.rechnung, jahr: 0, naechste: 1 };
    const nummern: string[] = [];
    for (const jahr of [2026, 2026, 2026, 2027, 2027]) {
      const v = naechsteNummer(kreis, jahr);
      nummern.push(v.nummer);
      kreis = { ...kreis, ...v.stand };
    }
    expect(nummern).toEqual(['RE-2026-001', 'RE-2026-002', 'RE-2026-003', 'RE-2027-001', 'RE-2027-002']);
  });

  it('wirft bei kaputtem Stand', () => {
    expect(() => naechsteNummer({ ...quittung, naechste: 0 }, 2026)).toThrow(RangeError);
    expect(() => naechsteNummer({ ...quittung, naechste: 2.5 }, 2026)).toThrow(RangeError);
  });
});

describe('musterRegex / hoechsteLaufende', () => {
  it('erkennt Nummern des Musters im Jahr', () => {
    const re = musterRegex('RE-{JJJJ}-{NNN}', 2026);
    expect(re.exec('RE-2026-014')?.[1]).toBe('014');
    expect(re.test('RE-2026-1000')).toBe(true);
    expect(re.test('RE-2025-014')).toBe(false);
    expect(re.test('RE-2026-14')).toBe(false);
    expect(re.test('XRE-2026-014')).toBe(false);
  });

  it('maskiert Sonderzeichen im Muster', () => {
    expect(musterRegex('R.{JJ}/{NN}', 2026).test('R.26/07')).toBe(true);
    expect(musterRegex('R.{JJ}/{NN}', 2026).test('RX26/07')).toBe(false);
  });

  it('höchste vergebene Nummer', () => {
    const nummern = ['QU-2026-001', 'QU-2026-105', 'QU-2025-300', 'RE-2026-200', 'QU-2026-009'];
    expect(hoechsteLaufende('QU-{JJJJ}-{NNN}', 2026, nummern)).toBe(105);
    expect(hoechsteLaufende('QU-{JJJJ}-{NNN}', 2027, nummern)).toBe(0);
    expect(hoechsteLaufende('K-{NNNN}', 2026, ['K-0001', 'K-0220'])).toBe(220);
  });
});

describe('musterKollidieren', () => {
  it('gleiche Form = Gefahr doppelter Nummern', () => {
    expect(musterKollidieren('RE-{JJJJ}-{NNN}', 'RE-{JJJJ}-{NNNN}')).toBe(true);
    expect(musterKollidieren('RE-{JJ}-{NNN}', 'RE-{JJJJ}-{NNN}')).toBe(true);
    expect(musterKollidieren('RE-{JJJJ}-{NNN}', 'QU-{JJJJ}-{NNN}')).toBe(false);
  });
});

describe('musterWechselFehler', () => {
  const kreis = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 15 };

  it('neues Muster ohne Überschneidung ist in Ordnung', () => {
    expect(musterWechselFehler(kreis, 'R{JJ}-{NNNN}', 2026, ['RE-2026-001', 'RE-2026-014'])).toBeNull();
  });

  it('ungültiges Muster', () => {
    expect(musterWechselFehler(kreis, 'RE-{JJJJ}', 2026, [])).toMatch(/laufende Nummer/);
  });

  it('zurück zu einem alten Muster, mit dem schon höhere Nummern vergeben sind', () => {
    const nummern = ['R26-0001', 'R26-0030', 'RE-2026-014'];
    expect(musterWechselFehler(kreis, 'R{JJ}-{NNNN}', 2026, nummern)).toBe(
      'Mit diesem Muster wäre R26-0015 schon vergeben (bis R26-0030). Nummern werden nie wiederverwendet.',
    );
  });

  it('gleiches Schema wie ein anderer Kreis derselben Tabelle', () => {
    expect(musterWechselFehler(kreis, 'QU-{JJJJ}-{NNNN}', 2026, [], [{ name: 'Quittung', muster: 'QU-{JJJJ}-{NNN}' }])).toMatch(
      /Quittung/,
    );
  });

  it('Kreis steht schon in einem späteren Jahr', () => {
    expect(musterWechselFehler({ ...kreis, jahr: 2027 }, 'R{JJ}-{NNNN}', 2026, [])).toMatch(/2027/);
  });
});

describe('zaehlerSetzen', () => {
  const kreis = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 15 };

  it('nach oben und nach unten', () => {
    expect(zaehlerSetzen(kreis, 40, 2026)).toEqual({ stand: { jahr: 2026, naechste: 40 }, senkt: false });
    expect(zaehlerSetzen(kreis, 3, 2026)).toEqual({ stand: { jahr: 2026, naechste: 3 }, senkt: true });
    expect(zaehlerSetzen(kreis, 15, 2026)).toEqual({ fehler: 'RE-2026-015 ist schon die nächste Nummer.' });
  });

  it('neues Jahr: Kreis begänne bei 1, Setzen setzt das Jahr mit', () => {
    expect(zaehlerSetzen(kreis, 5, 2027)).toEqual({ stand: { jahr: 2027, naechste: 5 }, senkt: false });
    expect(zaehlerSetzen({ muster: 'QU-{JJJJ}-{NNN}', jahr: 0, naechste: 1 }, 105, 2026)).toEqual({
      stand: { jahr: 2026, naechste: 105 },
      senkt: false,
    });
  });

  it('Kreis ohne Jahr behält jahr = 0', () => {
    expect(zaehlerSetzen({ muster: 'K-{NNNN}', jahr: 0, naechste: 221 }, 300, 2026)).toEqual({ stand: { jahr: 0, naechste: 300 }, senkt: false });
    expect(zaehlerSetzen({ muster: 'K-{NNNN}', jahr: 0, naechste: 221 }, 1, 2026)).toEqual({ stand: { jahr: 0, naechste: 1 }, senkt: true });
  });

  it('ungültige Eingaben', () => {
    expect(zaehlerSetzen(kreis, 20.5, 2026)).toHaveProperty('fehler');
    expect(zaehlerSetzen(kreis, 0, 2026)).toEqual({ fehler: 'Bitte eine ganze Zahl von 1 bis 99.999.999 eintragen.' });
    expect(zaehlerSetzen(kreis, ZAEHLER_MAX + 1, 2026)).toEqual({ fehler: 'Bitte eine ganze Zahl von 1 bis 99.999.999 eintragen.' });
    expect(zaehlerSetzen({ ...kreis, jahr: 2027 }, 20, 2026)).toHaveProperty('fehler');
  });
});

describe('naechsteFreieNummer', () => {
  const kreis = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 3 };
  it('überspringt schon vergebene Nummern, füllt aber keine Lücke rückwärts', () => {
    const vergebene = new Set(['RE-2026-001', 'RE-2026-003', 'RE-2026-004', 'RE-2026-007']);
    expect(naechsteFreieNummer(kreis, 2026, vergebene)).toEqual({ nummer: 'RE-2026-005', laufend: 5, stand: { jahr: 2026, naechste: 6 } });
    expect(naechsteFreieNummer(kreis, 2026).nummer).toBe('RE-2026-003');
    expect(naechsteFreieNummer(kreis, 2026, new Set(['RE-2026-002'])).nummer).toBe('RE-2026-003');
  });
  it('neues Jahr beginnt bei 1, auch dort wird übersprungen', () => {
    expect(naechsteFreieNummer(kreis, 2027, new Set(['RE-2027-001'])).nummer).toBe('RE-2027-002');
    expect(naechsteFreieNummer({ muster: 'K-{NNNN}', jahr: 0, naechste: 12 }, 2027, new Set(['K-0012'])).nummer).toBe('K-0013');
  });
  it('Kreisvorschau zeigt mit vergebenen Nummern die wirklich vergebene', () => {
    expect(kreisVorschau({ jahr: 2026, naechste: 3 }, 'RE-{JJJJ}-{NNN}', 2026, new Set(['RE-2026-003']))).toEqual({
      nummer: 'RE-2026-004',
      laufend: 4,
    });
  });
});

describe('eigene Nummer', () => {
  it('blockiert nur leer, Zeilenumbrüche/Steuerzeichen und mehr als 60 Zeichen (wie Rust)', () => {
    for (const ok of ['RE-2026-012', 'Gü_26/7.a', '2026/A-1', ' RE-1 ', 'RE 2026', 'RE-{NNN}', 'RE#1 & 100%', 'Ü'.repeat(MAX_NUMMER)]) {
      expect(eigeneNummerFehler(ok)).toBeNull();
    }
    expect(MAX_NUMMER).toBe(60);
    expect(eigeneNummerFehler('  ')).toBe('Bitte eine Belegnummer eintragen.');
    expect(eigeneNummerFehler('RE\n1')).toBe('Die Nummer darf keine Zeilenumbrüche oder Steuerzeichen enthalten.');
    expect(eigeneNummerFehler('RE\t1')).toMatch(/Steuerzeichen/);
    expect(eigeneNummerFehler('RE\u00071')).toMatch(/Steuerzeichen/);
    expect(eigeneNummerFehler('R'.repeat(61))).toBe('Die Nummer darf höchstens 60 Zeichen lang sein.');
  });

  it('Hinweise: schon vorhanden (mit Art und Datum) und unübliche Zeichen – blockieren nie', () => {
    const vorhandene = new Map([
      ['RE-2026-005', { art: 'rechnung', datum: '2026-11-03' }],
      ['A 1', { art: 'angebot', datum: null }],
    ]);
    expect(eigeneNummerHinweise(' RE-2026-005 ', vorhandene)).toEqual(['Diese Nummer gibt es schon: Rechnung RE-2026-005 vom 03.11.2026']);
    expect(eigeneNummerHinweise('A 1', vorhandene)).toEqual([
      'Diese Nummer gibt es schon: Angebot A 1',
      'Enthält Zeichen außer Buchstaben, Ziffern und - _ / . – das geht, ist aber unüblich',
    ]);
    expect(eigeneNummerHinweise('RE#1')).toEqual([HINWEIS_UNUEBLICH]);
    expect(eigeneNummerHinweise('Gü_26/7.a', vorhandene)).toEqual([]);
    expect(eigeneNummerHinweise('  ', vorhandene)).toEqual([]);
  });

  it('automatische Vergabe nur mit der Einstellung (Standard aus, wie Rust)', () => {
    expect(EINSTELLUNG_BELEGNUMMERN_AUTO).toBe('belegnummern_auto');
    expect(belegnummernAutomatisch(true)).toBe(true);
    for (const aus of [undefined, null, false, 'true', 1, {}]) expect(belegnummernAutomatisch(aus)).toBe(false);
  });

  it('Vorschlag überspringt vorhandene Belegnummern (Map der Belege)', () => {
    const kreis = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 5 };
    const vorhandene = new Map([
      ['RE-2026-005', { art: 'rechnung', datum: '2026-11-03' }],
      ['RE-2026-006', { art: 'quittung', datum: '2026-11-04' }],
    ]);
    expect(naechsteFreieNummer(kreis, 2026, vorhandene).nummer).toBe('RE-2026-007');
    expect(kreisVorschau(kreis, kreis.muster, 2026, vorhandene)).toEqual({ nummer: 'RE-2026-007', laufend: 7 });
  });

  it('liest die laufende Nummer, wenn sie zum Muster passt (wie Rust)', () => {
    const m = 'RE-{JJJJ}-{NNN}';
    expect(laufendeAusNummer(m, 2026, 'RE-2026-012')).toBe(12);
    expect(laufendeAusNummer(m, 2026, 'RE-2026-1000')).toBe(1000);
    expect(laufendeAusNummer(m, 2026, 'RE-2026-12')).toBeNull();
    expect(laufendeAusNummer(m, 2027, 'RE-2026-012')).toBeNull();
    expect(laufendeAusNummer(m, 2026, 'RE-2026-000')).toBeNull();
    expect(laufendeAusNummer(m, 2026, 'RE-2026-123456789')).toBeNull();
    expect(laufendeAusNummer('K-{NNNN}', 0, 'K-0012')).toBe(12);
    expect(laufendeAusNummer('R{JJ}/{NN}', 2026, 'R26/05')).toBe(5);
    expect(laufendeAusNummer('RE-{JJJJ}', 2026, 'RE-2026')).toBeNull();
  });

  it('stellt den Zähler hinter die eigene Nummer, wenn sie passt und nicht darunter liegt (wie Rust)', () => {
    const k = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 7 };
    expect(standNachEigener(k, 2026, 'RE-2026-012')).toEqual({ jahr: 2026, naechste: 13 });
    expect(standNachEigener(k, 2026, 'RE-2026-007')).toEqual({ jahr: 2026, naechste: 8 });
    expect(standNachEigener(k, 2026, 'RE-2026-003')).toBeNull();
    expect(standNachEigener(k, 2026, '2026/12')).toBeNull();
    expect(standNachEigener(k, 2027, 'RE-2027-005')).toEqual({ jahr: 2027, naechste: 6 });
    expect(standNachEigener(k, 2025, 'RE-2025-099')).toBeNull();
    expect(standNachEigener({ muster: 'K-{NNNN}', jahr: 0, naechste: 12 }, 2030, 'K-0020')).toEqual({ jahr: 0, naechste: 21 });
  });

  it('Rückmeldung im Nummernfeld', () => {
    const k = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 7 };
    const vergebene = new Map([
      ['RE-2026-006', { art: 'rechnung', datum: '2026-10-01' }],
      ['RE-2026-013', { art: 'rechnung', datum: '2026-10-20' }],
    ]);
    // unübliche Zeichen und schon vorhanden: nur Hinweise
    expect(eigeneNummerPruefen('RE 1', k, 2026, vergebene)).toEqual({ art: 'fremd', text: 'Eigenes Format – die automatischen Nummern laufen unverändert weiter.', hinweise: [HINWEIS_UNUEBLICH] });
    expect(eigeneNummerPruefen(' RE-2026-006 ', k, 2026, vergebene)).toEqual({
      art: 'luecke',
      text: 'Liegt unter der nächsten automatischen Nummer und füllt eine Lücke; der Zähler bleibt.',
      hinweise: ['Diese Nummer gibt es schon: Rechnung RE-2026-006 vom 01.10.2026'],
    });
    expect(eigeneNummerPruefen('RE\n1', k, 2026, vergebene)).toEqual({ art: 'fehler', text: 'Die Nummer darf keine Zeilenumbrüche oder Steuerzeichen enthalten.', hinweise: [] });
    // danach ginge es mit 013 weiter, die gibt es schon ⇒ 014
    expect(eigeneNummerPruefen('RE-2026-012', k, 2026, vergebene)).toEqual({
      art: 'sprung',
      text: 'Automatische Nummern laufen danach ab RE-2026-014 weiter.',
      hinweise: [],
    });
    expect(eigeneNummerPruefen('RE-2026-004', k, 2026, vergebene).art).toBe('luecke');
    expect(eigeneNummerPruefen('Block-7/0815', k, 2026, vergebene).art).toBe('fremd');
    expect(eigeneNummerPruefen('RE-2027-002', k, 2027, vergebene).text).toBe('Automatische Nummern laufen danach ab RE-2027-003 weiter.');
    expect(eigeneNummerPruefen('RE-2026-004', null, 2026).art).toBe('fremd');
  });

  it('Rückmeldung ohne automatische Vergabe: Vorschlag statt Automatik', () => {
    const k = { muster: 'RE-{JJJJ}-{NNN}', jahr: 2026, naechste: 7 };
    // leer sperrt nicht: ohne Nummer ausgestellt, nur ein Hinweis (mit Automatik bleibt „Eigene Nummer“ leer ein Fehler)
    expect(eigeneNummerPruefen('', k, 2026, undefined, false)).toEqual({ art: 'leer', text: HINWEIS_OHNE_NUMMER, hinweise: [] });
    expect(eigeneNummerPruefen('   ', k, 2026, undefined, false).art).toBe('leer');
    expect(eigeneNummerPruefen('', k, 2026, undefined, true)).toEqual({ art: 'fehler', text: 'Bitte eine Belegnummer eintragen.', hinweise: [] });
    expect(eigeneNummerPruefen('RE-2026-007', k, 2026, undefined, false).text).toBe('Nächster Vorschlag danach: RE-2026-008.');
    expect(eigeneNummerPruefen('RE-2026-003', k, 2026, undefined, false).text).toBe('Liegt unter dem nächsten Vorschlag; der Zähler bleibt.');
    expect(eigeneNummerPruefen('Block 7', k, 2026, undefined, false)).toEqual({ art: 'fremd', text: '', hinweise: [HINWEIS_UNUEBLICH] });
    expect(eigeneNummerPruefen('X-1', null, 2026, undefined, false).text).toBe('');
  });
});

describe('kreisVorschau', () => {
  const kreis = { jahr: 2026, naechste: 15 };
  it('zeigt die nächste Nummer mit dem gerade getippten Muster', () => {
    expect(kreisVorschau(kreis, 'QU-{JJJJ}-{NNN}', 2026)).toEqual({ nummer: 'QU-2026-015', laufend: 15 });
    expect(kreisVorschau(kreis, 'Q{JJ}/{NNNN}', 2026)).toEqual({ nummer: 'Q26/0015', laufend: 15 });
  });
  it('beginnt im neuen Jahr bei 1, ohne Jahr im Muster wird weitergezählt', () => {
    expect(kreisVorschau(kreis, 'QU-{JJJJ}-{NNN}', 2027)).toEqual({ nummer: 'QU-2027-001', laufend: 1 });
    expect(kreisVorschau({ jahr: 0, naechste: 12 }, 'K-{NNNN}', 2027)).toEqual({ nummer: 'K-0012', laufend: 12 });
  });
  it('meldet ungültige Muster und ein Jahr vor dem Stand des Kreises', () => {
    expect(kreisVorschau(kreis, 'QU-{JJJJ}', 2026)).toEqual({ fehler: expect.stringContaining('laufende Nummer') });
    expect(kreisVorschau(kreis, 'QU-{JJJJ}-{NNN}', 2025)).toEqual({ fehler: expect.stringContaining('2026') });
  });
});

describe('laufendeLesen', () => {
  it('liest ganze Zahlen, auch mit Tausenderpunkt oder Leerzeichen', () => {
    expect(laufendeLesen('15')).toBe(15);
    expect(laufendeLesen(' 1.000 ')).toBe(1000);
    expect(laufendeLesen('1 000')).toBe(1000);
  });
  it('lehnt Leeres, Vorzeichen und Kommazahlen ab', () => {
    expect(laufendeLesen('')).toBeNull();
    expect(laufendeLesen('-3')).toBeNull();
    expect(laufendeLesen('12,5')).toBeNull();
    expect(laufendeLesen('abc')).toBeNull();
  });
});

describe('ohne Nummer ausgestellt: Helfer', () => {
  it('Entwurf = nummer null, ausgestellt auch mit leerer Nummer', () => {
    expect(istAusgestellt({ nummer: null })).toBe(false);
    expect(istAusgestellt({})).toBe(false);
    expect(istAusgestellt({ nummer: '' })).toBe(true);
    expect(istAusgestellt({ nummer: 'RE-2026-001' })).toBe(true);
    expect(ohneNummer('')).toBe(true);
    expect(ohneNummer(null)).toBe(false);
    expect(ohneNummer('QU-1')).toBe(false);
  });

  it('nummerText', () => {
    expect(nummerText('RE-2026-001')).toBe('RE-2026-001');
    expect(nummerText('')).toBe(OHNE_NR);
    expect(nummerText('', 'Entwurf')).toBe('ohne Nr.');
    expect(nummerText(null)).toBe('');
    expect(nummerText(null, 'Entwurf')).toBe('Entwurf');
    expect(nummerText(undefined, 'Rechnung')).toBe('Rechnung');
  });
});

describe('Nummer des Stornobelegs (Storno-Dialog)', () => {
  const kreis = { muster: 'QU-{JJJJ}-{NNN}', jahr: 2026, naechste: 5 };
  const vorhandene = new Map([
    ['QU-2026-005', { art: 'quittung', datum: '2026-11-03' }],
    ['QU-2026-001', { art: 'quittung', datum: '2026-01-02' }],
  ]);

  it('Vorschlag: nächste freie aus dem Kreis des Originals, nie rückwärts', () => {
    expect(stornoNummerVorschlag(kreis, 2026, vorhandene)).toBe('QU-2026-006');
    expect(stornoNummerVorschlag(kreis, 2025)).toBe('QU-2026-005');
    expect(stornoNummerVorschlag({ ...kreis, jahr: 2025 }, 2026)).toBe('QU-2026-001');
    expect(stornoNummerVorschlag(null, 2026)).toBeNull();
    expect(stornoNummerVorschlag({ ...kreis, muster: 'kaputt' }, 2026)).toBeNull();
  });

  it('leer ist nur ein Hinweis (ohne Nummer), doppelt und unübliche Zeichen auch', () => {
    const leer = stornoNummerPruefen('  ', kreis, 2026, vorhandene);
    expect(leer).toEqual({ art: 'leer', text: HINWEIS_STORNO_OHNE_NUMMER, hinweise: [] });
    expect(HINWEIS_STORNO_OHNE_NUMMER).not.toBe(HINWEIS_OHNE_NUMMER);
    const doppelt = stornoNummerPruefen('QU-2026-005', kreis, 2026, vorhandene);
    expect(doppelt.art).toBe('sprung');
    expect(doppelt.hinweise).toEqual(['Diese Nummer gibt es schon: Quittung QU-2026-005 vom 03.11.2026']);
    expect(stornoNummerPruefen('QU-2026-009', kreis, 2026, vorhandene)).toMatchObject({ art: 'sprung', text: 'Nächster Vorschlag danach: QU-2026-010.' });
    expect(stornoNummerPruefen('QU-2026-002', kreis, 2026, vorhandene).art).toBe('luecke');
    expect(stornoNummerPruefen('ST #1', kreis, 2026).hinweise).toEqual([HINWEIS_UNUEBLICH]);
    expect(stornoNummerPruefen('QU\t1', kreis, 2026).art).toBe('fehler');
  });

  it('an Rust: mit Automatik nichts, sonst die Eingabe wie getippt', () => {
    expect(stornoEigeneNummer(true, 'QU-2026-006')).toBeNull();
    expect(stornoEigeneNummer(false, ' QU-2026-006 ')).toBe(' QU-2026-006 ');
    expect(stornoEigeneNummer(false, '')).toBe('');
  });
});

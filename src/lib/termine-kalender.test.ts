import { describe, expect, it } from 'vitest';
import type { Termin } from './termine';
import {
  TERMINE_ANSICHT_KEY,
  ansichtLaden,
  ansichtMerken,
  eintragName,
  kalenderEintrag,
  leerHinweis,
  mehrText,
  monatAnker,
  monatName,
  monatSchritt,
  monatTitel,
  monatsRaster,
  tagAuszug,
  termineImMonat,
  termineNachTag,
} from './termine-kalender';

const speicher = (start: Record<string, string> = {}) => {
  const daten = new Map(Object.entries(start));
  return { daten, getItem: (k: string) => daten.get(k) ?? null, setItem: (k: string, v: string) => void daten.set(k, v) };
};

const H = '2026-12-13';

const termin = (x: Partial<Termin> = {}): Termin => ({
  id: 1,
  kunde_id: 1,
  kunde_name: 'Anna Schmidt',
  kunde_nummer: 'K-0001',
  kunde_notiz: null,
  datum: H,
  von: '08:00',
  bis: '10:00',
  adresse: null,
  leistung: 'Rasen mähen',
  betrag_geschaetzt_cent: 6_500,
  notiz: null,
  status: 'geplant',
  ohne_beleg: 0,
  entwurf: null,
  beleg: null,
  einnahme: null,
  ...x,
});

describe('Ansicht Liste | Kalender', () => {
  it('Standard Liste, je Gerät gemerkt', () => {
    const s = speicher();
    expect(ansichtLaden(s)).toBe('liste');
    ansichtMerken(s, 'kalender');
    expect(s.daten.get(TERMINE_ANSICHT_KEY)).toBe('kalender');
    expect(TERMINE_ANSICHT_KEY).toBe('kladdy.termine.ansicht');
    expect(ansichtLaden(s)).toBe('kalender');
    ansichtMerken(s, 'liste');
    expect(ansichtLaden(s)).toBe('liste');
  });

  it('ungültiger Wert, kein oder gesperrter Speicher ⇒ Liste', () => {
    expect(ansichtLaden(speicher({ [TERMINE_ANSICHT_KEY]: 'monat' }))).toBe('liste');
    expect(ansichtLaden(undefined)).toBe('liste');
    const gesperrt = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('QuotaExceeded');
      },
    };
    expect(ansichtLaden(gesperrt)).toBe('liste');
    expect(() => ansichtMerken(gesperrt, 'kalender')).not.toThrow();
    expect(() => ansichtMerken(undefined, 'kalender')).not.toThrow();
  });
});

describe('Monat', () => {
  it('Anker, Titel, Name und Blättern über den Jahreswechsel', () => {
    expect(monatAnker(H)).toBe('2026-12-01');
    expect(monatTitel('2026-12-01')).toBe('Dezember 2026');
    expect(monatName('2026-03-01')).toBe('März');
    expect(monatSchritt('2026-12-01', 1)).toBe('2027-01-01');
    expect(monatSchritt('2027-01-01', -1)).toBe('2026-12-01');
    expect(monatSchritt('2026-03-01', -1)).toBe('2026-02-01');
    expect(leerHinweis('2026-12-01')).toBe('Keine Termine im Dezember');
  });

  it('Raster ab Montag mit KW, Nachbartage gedimmt, heute markiert', () => {
    // Dezember 2026: 1. = Dienstag, 31. = Donnerstag ⇒ 30.11. bis 03.01., fünf Wochen
    const r = monatsRaster('2026-12-01', [], H);
    expect(r).toHaveLength(5);
    expect(r[0].tage[0].datum).toBe('2026-11-30');
    expect(r[0].tage[0].imMonat).toBe(false);
    expect(r[0].tage[1]).toMatchObject({ datum: '2026-12-01', tag: 1, imMonat: true });
    expect(r[4].tage[6]).toMatchObject({ datum: '2027-01-03', imMonat: false, wochenende: true });
    expect(r.map((w) => w.kw)).toEqual([49, 50, 51, 52, 53]);
    const heute = r.flatMap((w) => w.tage).filter((d) => d.heute);
    expect(heute.map((d) => d.datum)).toEqual([H]);
    expect(r[1].tage[5]).toMatchObject({ datum: '2026-12-12', vorbei: true, wochenende: true });
    expect(r.every((w) => w.tage.length === 7)).toBe(true);
  });

  it('Februar 2027 beginnt am Montag und endet am Sonntag ⇒ genau vier Wochen; März 2026 braucht sechs', () => {
    const feb = monatsRaster('2027-02-01', [], H);
    expect(feb).toHaveLength(4);
    expect(feb[0].tage[0].datum).toBe('2027-02-01');
    expect(feb[3].tage[6].datum).toBe('2027-02-28');
    expect(monatsRaster('2026-03-01', [], H)).toHaveLength(6); // 1. = Sonntag, 31. = Dienstag
  });

  it('Termine je Tag nach Uhrzeit, alle Status, auch Nachbartage', () => {
    const liste = [
      termin({ id: 1, datum: '2026-12-14', von: '14:00' }),
      termin({ id: 2, datum: '2026-12-14', von: '08:30' }),
      termin({ id: 3, datum: '2026-12-14', von: null }),
      termin({ id: 4, datum: '2026-12-02', status: 'abgesagt' }),
      termin({ id: 5, datum: '2027-01-02' }),
      termin({ id: 6, datum: '2027-02-10' }),
    ];
    expect(termineNachTag(liste).get('2026-12-14')?.map((t) => t.id)).toEqual([3, 2, 1]);
    const r = monatsRaster('2026-12-01', liste, H);
    const tage = new Map(r.flatMap((w) => w.tage).map((d) => [d.datum, d]));
    expect(tage.get('2026-12-14')?.termine.map((t) => t.id)).toEqual([3, 2, 1]);
    expect(tage.get('2026-12-02')?.termine.map((t) => t.id)).toEqual([4]);
    expect(tage.get('2027-01-02')?.termine.map((t) => t.id)).toEqual([5]);
    expect(termineImMonat(r)).toBe(4); // ohne Nachbartag 02.01.
    expect(termineImMonat(monatsRaster('2026-11-01', [], H))).toBe(0);
  });

  it('Auszug je Tag: höchstens drei Zeilen, sonst zwei plus „+N weitere“; aufgeklappt alle', () => {
    expect(tagAuszug([1, 2, 3])).toEqual({ zeigen: [1, 2, 3], mehr: 0 });
    expect(tagAuszug([1, 2, 3, 4, 5])).toEqual({ zeigen: [1, 2], mehr: 3 });
    expect(tagAuszug([1, 2, 3, 4, 5], true)).toEqual({ zeigen: [1, 2, 3, 4, 5], mehr: 0 });
    expect(tagAuszug([], false)).toEqual({ zeigen: [], mehr: 0 });
    expect(mehrText(3)).toBe('+3 weitere');
  });
});

describe('Eintrag', () => {
  it('Name: Kunde, sonst Leistung', () => {
    expect(eintragName(termin())).toBe('Anna Schmidt');
    expect(eintragName(termin({ kunde_name: null }))).toBe('Rasen mähen');
    expect(eintragName(termin({ kunde_name: ' ', leistung: '' }))).toBe('Termin');
  });

  it('Zustand wie in der Liste (zeilenStatus) und Text für Screenreader', () => {
    expect(kalenderEintrag(termin(), H)).toEqual({ status: 'geplant', name: 'Anna Schmidt', label: '08:00–10:00 Anna Schmidt – Rasen mähen (geplant)' });
    expect(kalenderEintrag(termin({ datum: '2026-12-10' }), H).status).toBe('nach');
    expect(kalenderEintrag(termin({ status: 'erledigt' }), H).label).toMatch(/\(Beleg fehlt\)$/);
    expect(kalenderEintrag(termin({ status: 'erledigt', ohne_beleg: 1 }), H).status).toBe('erledigt');
    expect(kalenderEintrag(termin({ status: 'abgesagt', von: null, kunde_name: null }), H)).toEqual({
      status: 'abgesagt',
      name: 'Rasen mähen',
      label: 'Rasen mähen (abgesagt)',
    });
  });
});

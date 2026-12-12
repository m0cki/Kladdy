import { describe, expect, it } from 'vitest';
import {
  ergebnisText,
  fortschrittAnteil,
  fortschrittText,
  holText,
  laufText,
  problemeNachArt,
  pruefText,
  tageOhneSicherung,
  wannText,
  warnText,
  warnungFaellig,
  zielAusWert,
  type Lauf,
  type ZielStatus,
} from './zielsicherung';

const lauf = (zeitpunkt: string, mehr: Partial<Lauf> = {}): Lauf => ({
  zeitpunkt,
  anlass: 'automatisch',
  datenbank: 'automatisch/kladdy-automatisch-20261212-081200.db',
  belegdateien: 312,
  logos: 1,
  neu: 0,
  bytes: 48_000_000,
  aufgeraeumt: 0,
  probleme: [],
  ...mehr,
});

const status = (mehr: Partial<ZielStatus> = {}): ZielStatus => ({
  ziel: { ordner: '/Volumes/STICK/Kladdy-Sicherung', icloud: false, gleicher_datentraeger: false, erreichbar: true },
  laeuft: null,
  letzter_erfolg: null,
  letzter_fehler: null,
  demo: false,
  ...mehr,
});

/** Ortszeit als ISO (UTC), damit die Tests in jeder Zeitzone gleich laufen. */
const iso = (j: number, m: number, t: number, h: number, min: number) => new Date(j, m - 1, t, h, min).toISOString();

describe('Sicherungsziel: Einstellung', () => {
  it('liest nur gültige Ziele', () => {
    expect(zielAusWert({ ordner: '/Volumes/STICK', seit: '2026-12-12' })).toEqual({ ordner: '/Volumes/STICK', seit: '2026-12-12' });
    expect(zielAusWert({ ordner: '/x' })).toEqual({ ordner: '/x', seit: '' });
    expect(zielAusWert(null)).toBeNull();
    expect(zielAusWert(undefined)).toBeNull();
    expect(zielAusWert({ ordner: '' })).toBeNull();
    expect(zielAusWert('/x')).toBeNull();
    expect(zielAusWert([])).toBeNull();
  });
});

describe('Sicherungsziel: Anzeige', () => {
  const jetzt = new Date(2026, 11, 12, 15, 0);

  it('heute, gestern, sonst Datum', () => {
    expect(wannText(iso(2026, 12, 12, 9, 12), jetzt)).toBe('heute 09:12');
    expect(wannText(iso(2026, 12, 11, 18, 40), jetzt)).toBe('gestern 18:40');
    expect(wannText(iso(2026, 12, 1, 7, 5), jetzt)).toBe('01.12.2026, 07:05');
    expect(wannText('kaputt', jetzt)).toBe('kaputt');
  });

  it('letzter Lauf in einer Zeile', () => {
    expect(laufText(lauf(iso(2026, 12, 12, 9, 12)), jetzt)).toBe('heute 09:12 · 312 Belegdateien · 48,0 MB');
    expect(laufText(lauf(iso(2026, 12, 12, 9, 12), { belegdateien: 1, bytes: 900 }), jetzt)).toBe('heute 09:12 · 1 Belegdatei · 900 Byte');
  });

  it('Fortschritt', () => {
    expect(fortschrittText({ schritt: 'datenbank', erledigt: 0, gesamt: 1 })).toBe('Datenbank wird kopiert und geprüft …');
    expect(fortschrittText({ schritt: 'belege', erledigt: 1200, gesamt: 3120 })).toBe('Belegdateien und Logos: 1.200 von 3.120');
    expect(fortschrittAnteil({ schritt: 'datenbank', erledigt: 0, gesamt: 1 })).toBeNull();
    expect(fortschrittAnteil({ schritt: 'belege', erledigt: 1, gesamt: 4 })).toBe(0.25);
    expect(fortschrittAnteil({ schritt: 'logos', erledigt: 0, gesamt: 0 })).toBeNull();
  });

  it('Ergebnisse als Satz', () => {
    expect(ergebnisText(lauf('x', { neu: 3, belegdateien: 3 }))).toBe('Ins Ziel gesichert: Datenbank, 3 Belegdateien, 3 Dateien neu kopiert.');
    expect(ergebnisText(lauf('x', { neu: 0, belegdateien: 1, probleme: [{ art: 'lokal-fehlt', pfad: 'a' }] }))).toBe(
      'Ins Ziel gesichert: Datenbank, 1 Belegdatei, keine neuen Dateien, 1 Datei mit Problemen.',
    );
    expect(pruefText({ belegdateien: 2, logos: 1, probleme: [] })).toBe('2 Belegdateien und 1 Logo im Ziel in Ordnung.');
    expect(
      holText({ kopie: 'aus-ziel/x.db', zeitpunkt: '2026-12-12T08:12:00Z', dateien: 3, geholt: 2, vorhanden: 1, probleme: [] }),
    ).toMatch(/^Sicherung vom .* vorgemerkt\. Belegdateien und Logos: 2 Dateien aus dem Ziel geholt, 1 schon auf diesem Mac\.$/);
  });

  it('Probleme nach Art gruppiert, feste Reihenfolge', () => {
    const g = problemeNachArt([
      { art: 'lokal-fehlt', pfad: 'b' },
      { art: 'ziel-abweichend', pfad: 'a' },
      { art: 'lokal-fehlt', pfad: 'c' },
    ]);
    expect(g).toEqual([
      { art: 'ziel-abweichend', pfade: ['a'] },
      { art: 'lokal-fehlt', pfade: ['b', 'c'] },
    ]);
  });
});

describe('Sicherungsziel: Hinweis nach 7 Tagen', () => {
  const jetzt = new Date(2026, 11, 12, 9, 0);
  const e = { ordner: '/Volumes/STICK/Kladdy-Sicherung', seit: '2026-11-01' };

  it('zählt ab dem letzten Erfolg, sonst ab der Wahl des Ziels', () => {
    expect(tageOhneSicherung(iso(2026, 12, 5, 9, 0), '', jetzt)).toBe(7);
    expect(tageOhneSicherung(iso(2026, 12, 6, 9, 0), '', jetzt)).toBe(6);
    expect(tageOhneSicherung(null, '2026-12-10', jetzt)).toBe(2);
    expect(tageOhneSicherung(null, '', jetzt)).toBeNull();
  });

  it('nur mit Ziel, nicht im Demo-Modus, ab 7 Tagen', () => {
    expect(warnungFaellig(status({ letzter_erfolg: lauf(iso(2026, 12, 5, 9, 0)) }), e, jetzt)).toBe(true);
    expect(warnungFaellig(status({ letzter_erfolg: lauf(iso(2026, 12, 11, 9, 0)) }), e, jetzt)).toBe(false);
    expect(warnungFaellig(status(), e, jetzt)).toBe(true);
    expect(warnungFaellig(status(), { ...e, seit: '2026-12-10' }, jetzt)).toBe(false);
    expect(warnungFaellig(status({ ziel: null }), e, jetzt)).toBe(false);
    expect(warnungFaellig(status({ demo: true }), e, jetzt)).toBe(false);
    expect(warnungFaellig(status(), null, jetzt)).toBe(false);
  });

  it('nennt Tage und den letzten Fehler', () => {
    const s = status({ letzter_fehler: { zeitpunkt: 'x', anlass: 'automatisch', text: 'USB-Stick fehlt.' } });
    expect(warnText(s, { ...e, seit: '2026-12-01' }, jetzt)).toBe('Seit 11 Tagen keine Sicherung ins Sicherungsziel. USB-Stick fehlt.');
  });
});

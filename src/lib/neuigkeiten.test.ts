import { describe, expect, it } from 'vitest';
import {
  anzuzeigen,
  defaultNeuigkeitenPrefs,
  istBestehendeInstallation,
  istVersion,
  loadNeuigkeitenPrefs,
  naechsteGesehen,
  NEUIGKEITEN,
  NEUIGKEITEN_KEY,
  pruefeNeuigkeiten,
  saveNeuigkeitenPrefs,
  vergleicheVersion,
  type Neuigkeit,
} from './neuigkeiten';
import daten from './neuigkeiten.json';
import { UPDATES_KEY } from './updates';

const mem = (init: Record<string, string> = {}) => {
  const data = { ...init };
  return { getItem: (k: string) => data[k] ?? null, setItem: (k: string, v: string) => void (data[k] = v), data };
};

const e = (version: string): Neuigkeit => ({ version, titel: `Titel ${version}`, punkte: [`Punkt ${version}`] });
const LISTE = [e('1.4.0'), e('1.6.0'), e('1.5.0'), e('1.10.0'), e('1.9.0')];
const versionen = (l: Neuigkeit[]) => l.map((x) => x.version);

describe('vergleicheVersion', () => {
  it('vergleicht Zahl für Zahl, nicht als Text', () => {
    expect(vergleicheVersion('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(vergleicheVersion('1.9.0', '1.10.0')).toBeLessThan(0);
    expect(vergleicheVersion('2.0.0', '1.99.99')).toBeGreaterThan(0);
    expect(vergleicheVersion('1.2.10', '1.2.9')).toBeGreaterThan(0);
    expect(vergleicheVersion('1.3.0', '1.3.0')).toBe(0);
  });
  it('Vorabversion ist älter als die fertige', () => {
    expect(vergleicheVersion('1.4.0-beta.1', '1.4.0')).toBeLessThan(0);
    expect(vergleicheVersion('1.4.0', '1.4.0-beta.1')).toBeGreaterThan(0);
    expect(vergleicheVersion('1.4.0-beta.2', '1.4.0-beta.10')).toBeLessThan(0);
    expect(vergleicheVersion('1.4.0-beta.1', '1.3.9')).toBeGreaterThan(0);
  });
  it('ungültige Angaben ⇒ null', () => {
    for (const v of ['', '1.2', '1.2.3.4', 'abc', '01.2.3', '1.2.x', ' ', '1..2']) {
      expect(vergleicheVersion(v, '1.0.0')).toBeNull();
      expect(vergleicheVersion('1.0.0', v)).toBeNull();
      expect(istVersion(v)).toBe(false);
    }
    expect(istVersion(null)).toBe(false);
    expect(istVersion(123)).toBe(false);
    expect(istVersion('1.2.3')).toBe(true);
  });
});

describe('anzuzeigen', () => {
  it('Neuinstallation: nichts', () => {
    expect(anzuzeigen(LISTE, { gesehen: null, aktuell: '1.10.0', an: true, bestehend: false })).toEqual([]);
  });
  it('ein Update: nur der Eintrag dieser Version', () => {
    expect(versionen(anzuzeigen(LISTE, { gesehen: '1.4.0', aktuell: '1.5.0', an: true, bestehend: false }))).toEqual(['1.5.0']);
  });
  it('übersprungene Versionen: alle dazwischen, neueste zuerst, nichts nach der laufenden', () => {
    expect(versionen(anzuzeigen(LISTE, { gesehen: '1.4.0', aktuell: '1.9.2', an: true, bestehend: false }))).toEqual(['1.9.0', '1.6.0', '1.5.0']);
    expect(versionen(anzuzeigen(LISTE, { gesehen: '1.3.0', aktuell: '1.10.0', an: true, bestehend: false }))).toEqual([
      '1.10.0',
      '1.9.0',
      '1.6.0',
      '1.5.0',
      '1.4.0',
    ]);
  });
  it('Update ohne wichtigen Eintrag: nichts', () => {
    expect(anzuzeigen(LISTE, { gesehen: '1.5.0', aktuell: '1.5.3', an: true, bestehend: false })).toEqual([]);
  });
  it('gleiche Version: nichts', () => {
    expect(anzuzeigen(LISTE, { gesehen: '1.6.0', aktuell: '1.6.0', an: true, bestehend: false })).toEqual([]);
  });
  it('Downgrade: nichts', () => {
    expect(anzuzeigen(LISTE, { gesehen: '1.10.0', aktuell: '1.4.0', an: true, bestehend: false })).toEqual([]);
  });
  it('ausgeschaltet: nichts', () => {
    expect(anzuzeigen(LISTE, { gesehen: '1.3.0', aktuell: '1.10.0', an: false, bestehend: false })).toEqual([]);
  });
  it('ungültige Versionen: nichts bzw. Eintrag übersprungen', () => {
    expect(anzuzeigen(LISTE, { gesehen: '1.3.0', aktuell: 'kaputt', an: true, bestehend: false })).toEqual([]);
    expect(versionen(anzuzeigen([e('1.5'), e('1.5.0')], { gesehen: '1.4.0', aktuell: '1.5.0', an: true, bestehend: false }))).toEqual(['1.5.0']);
  });
  it('Entwicklerversion 0.1.0: nichts', () => {
    expect(anzuzeigen(LISTE, { gesehen: '0.1.0', aktuell: '0.1.0', an: true, bestehend: false })).toEqual([]);
  });
  it('erste Version mit diesem Hinweis bei bestehender Installation: nur der Eintrag der laufenden Version', () => {
    expect(versionen(anzuzeigen(LISTE, { gesehen: null, aktuell: '1.6.0', an: true, bestehend: true }))).toEqual(['1.6.0']);
    expect(anzuzeigen(LISTE, { gesehen: null, aktuell: '1.6.1', an: true, bestehend: true })).toEqual([]);
    expect(anzuzeigen(LISTE, { gesehen: null, aktuell: '1.6.0', an: false, bestehend: true })).toEqual([]);
    expect(anzuzeigen(LISTE, { gesehen: null, aktuell: 'kaputt', an: true, bestehend: true })).toEqual([]);
  });
  it('bestehend zählt nur, solange noch nichts gesehen wurde', () => {
    expect(anzuzeigen(LISTE, { gesehen: '1.6.0', aktuell: '1.6.0', an: true, bestehend: true })).toEqual([]);
    expect(versionen(anzuzeigen(LISTE, { gesehen: '1.4.0', aktuell: '1.6.0', an: true, bestehend: true }))).toEqual([
      '1.6.0',
      '1.5.0',
    ]);
  });
  it('ändert die Liste nicht', () => {
    const l = [...LISTE];
    anzuzeigen(l, { gesehen: '1.0.0', aktuell: '2.0.0', an: true, bestehend: false });
    expect(l).toEqual(LISTE);
  });
});

describe('naechsteGesehen', () => {
  it('merkt die laufende Version (auch bei Neuinstallation)', () => {
    expect(naechsteGesehen(null, '1.3.0')).toBe('1.3.0');
    expect(naechsteGesehen('1.3.0', '1.4.0')).toBe('1.4.0');
    expect(naechsteGesehen('1.4.0', '1.4.0')).toBe('1.4.0');
  });
  it('wird bei einem Downgrade nicht kleiner, ungültige laufende Version ändert nichts', () => {
    expect(naechsteGesehen('1.10.0', '1.9.0')).toBe('1.10.0');
    expect(naechsteGesehen('1.4.0', 'kaputt')).toBe('1.4.0');
    expect(naechsteGesehen(null, 'kaputt')).toBeNull();
  });
});

describe('Prefs speichern', () => {
  it('Standard: an, noch nie gesehen', () => {
    expect(loadNeuigkeitenPrefs(mem())).toEqual({ an: true, gesehen: null });
    expect(loadNeuigkeitenPrefs(undefined)).toEqual(defaultNeuigkeitenPrefs());
  });
  it('liest Gespeichertes und verwirft Kaputtes', () => {
    const s = mem();
    saveNeuigkeitenPrefs(s, { an: false, gesehen: '1.3.0' });
    expect(loadNeuigkeitenPrefs(s)).toEqual({ an: false, gesehen: '1.3.0' });
    expect(loadNeuigkeitenPrefs(mem({ [NEUIGKEITEN_KEY]: '{"an":"ja","gesehen":"gestern"}' }))).toEqual({ an: true, gesehen: null });
    expect(loadNeuigkeitenPrefs(mem({ [NEUIGKEITEN_KEY]: 'kaputt' }))).toEqual({ an: true, gesehen: null });
    expect(loadNeuigkeitenPrefs(mem({ [NEUIGKEITEN_KEY]: 'null' }))).toEqual({ an: true, gesehen: null });
    expect(loadNeuigkeitenPrefs(mem({ [NEUIGKEITEN_KEY]: '{"gesehen":12}' }))).toEqual({ an: true, gesehen: null });
  });
  it('gesperrter Speicher wirft nicht', () => {
    const kaputt = {
      getItem: () => {
        throw new Error('gesperrt');
      },
      setItem: () => {
        throw new Error('gesperrt');
      },
    };
    expect(loadNeuigkeitenPrefs(kaputt)).toEqual({ an: true, gesehen: null });
    expect(() => saveNeuigkeitenPrefs(kaputt, { an: true, gesehen: '1.0.0' })).not.toThrow();
  });
});

describe('istBestehendeInstallation', () => {
  it('ja, sobald eine Update-Prüfung gespeichert ist', () => {
    expect(istBestehendeInstallation(mem({ [UPDATES_KEY]: '{"auto":true,"lastCheck":"2026-11-01T08:00:00.000Z"}' }))).toBe(true);
  });
  it('nein ohne Prüfung, bei Kaputtem oder ohne Speicher', () => {
    expect(istBestehendeInstallation(mem())).toBe(false);
    expect(istBestehendeInstallation(mem({ [UPDATES_KEY]: '{"auto":false,"lastCheck":null}' }))).toBe(false);
    expect(istBestehendeInstallation(mem({ [UPDATES_KEY]: 'kaputt' }))).toBe(false);
    expect(istBestehendeInstallation(undefined)).toBe(false);
  });
});

describe('pruefeNeuigkeiten', () => {
  it('übernimmt gültige Einträge, getrimmt; nur Titel ist erlaubt', () => {
    expect(
      pruefeNeuigkeiten([
        { version: '1.4.0', titel: ' Titel ', punkte: [' Eins ', '', 'Zwei'] },
        { version: '1.5.0', titel: 'Nur Titel', punkte: [] },
      ]),
    ).toEqual([
      { version: '1.4.0', titel: 'Titel', punkte: ['Eins', 'Zwei'] },
      { version: '1.5.0', titel: 'Nur Titel', punkte: [] },
    ]);
  });
  it('verwirft Ungültiges still', () => {
    expect(
      pruefeNeuigkeiten([
        null,
        'text',
        [],
        { version: '1.4', titel: 'a', punkte: [] },
        { version: 140, titel: 'a', punkte: [] },
        { version: '1.4.0', titel: '  ', punkte: [] },
        { version: '1.4.0', punkte: [] },
        { version: '1.4.0', titel: 'a' },
        { version: '1.4.0', titel: 'a', punkte: 'kein Array' },
        { version: '1.4.0', titel: 'a', punkte: ['ok', 3] },
      ]),
    ).toEqual([]);
    expect(pruefeNeuigkeiten(null)).toEqual([]);
    expect(pruefeNeuigkeiten({ version: '1.4.0', titel: 'a', punkte: [] })).toEqual([]);
  });
  it('je Version nur der erste Eintrag', () => {
    expect(
      pruefeNeuigkeiten([
        { version: '1.4.0', titel: 'erster', punkte: [] },
        { version: '1.4.0', titel: 'zweiter', punkte: [] },
      ]).map((x) => x.titel),
    ).toEqual(['erster']);
  });
});

describe('neuigkeiten.json', () => {
  it('ist eine Liste ohne ungültige oder doppelte Einträge (sonst würden sie still verworfen)', () => {
    expect(Array.isArray(daten)).toBe(true);
    expect(pruefeNeuigkeiten(daten)).toHaveLength((daten as unknown[]).length);
    expect(NEUIGKEITEN).toEqual(pruefeNeuigkeiten(daten));
  });
});

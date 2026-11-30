import { describe, expect, it } from 'vitest';
import { formatiere, liesListe, hinweisAusFeldern, pruefeEintrag, sortiere, vergleicheVersion, zusammenfuehren } from './neuigkeiten-lib.mjs';

const e = (version, titel = `Titel ${version}`, punkte = [`Punkt ${version}`]) => ({ version, titel, punkte });

describe('hinweisAusFeldern', () => {
  it('alle Felder leer oder nur Leerzeichen ⇒ kein Eintrag', () => {
    expect(hinweisAusFeldern('', [])).toBeNull();
    expect(hinweisAusFeldern('   ', ['\n\t', '', ' '])).toBeNull();
    expect(hinweisAusFeldern(undefined, undefined)).toBeNull();
  });
  it('Titel und mehrere Punkte, getrimmt, leere Felder weg', () => {
    expect(hinweisAusFeldern('  Belege per Drag & Drop ', [' Einfach Datei ziehen ', '', 'Geht auch mit PDFs  '])).toEqual({
      titel: 'Belege per Drag & Drop',
      punkte: ['Einfach Datei ziehen', 'Geht auch mit PDFs'],
    });
  });
  it('ein Satz (z. B. nur Punkt 1)', () => {
    expect(hinweisAusFeldern('Neue Auswertung', ['Alle Zahlen eines Jahres auf einen Blick.', '', ''])).toEqual({
      titel: 'Neue Auswertung',
      punkte: ['Alle Zahlen eines Jahres auf einen Blick.'],
    });
  });
  it('nur Titel geht', () => {
    expect(hinweisAusFeldern('Neue Auswertung', ['', '', ''])).toEqual({ titel: 'Neue Auswertung', punkte: [] });
  });
  it('Sonderzeichen wie „|“ bleiben stehen', () => {
    expect(hinweisAusFeldern('A | B', ['x | y'])).toEqual({ titel: 'A | B', punkte: ['x | y'] });
  });
  it('Zeilenumbrüche und mehrfache Leerzeichen werden zu einem', () => {
    expect(hinweisAusFeldern('Titel\n mit Umbruch', ['Punkt\r\n  zwei'])).toEqual({ titel: 'Titel mit Umbruch', punkte: ['Punkt zwei'] });
  });
  it('Inhalt ohne Titel ⇒ Fehler', () => {
    expect(() => hinweisAusFeldern('', ['Punkt'])).toThrow(/ohne Titel/);
    expect(() => hinweisAusFeldern('  ', ['', 'Punkt 2'])).toThrow(/ohne Titel/);
  });
});

describe('liesListe', () => {
  it('leerer Text ⇒ leere Liste', () => {
    expect(liesListe('', 'x')).toEqual({ eintraege: [], verworfen: [] });
    expect(liesListe('[]\n', 'x')).toEqual({ eintraege: [], verworfen: [] });
  });
  it('kaputtes JSON oder keine Liste ⇒ Fehler mit Quelle', () => {
    expect(() => liesListe('[{', 'Datei A')).toThrow(/Datei A: kein gültiges JSON/);
    expect(() => liesListe('{"version":"1.0.0"}', 'Datei B')).toThrow(/Datei B: erwartet eine Liste/);
  });
  it('ungültige Einträge werden gemeldet, nicht übernommen', () => {
    const text = JSON.stringify([e('1.4.0'), e('1.4'), { version: '1.5.0', titel: ' ', punkte: [] }, { version: '1.6.0', titel: 'a', punkte: [1] }]);
    const { eintraege, verworfen } = liesListe(text, 'x');
    expect(eintraege).toEqual([e('1.4.0')]);
    expect(verworfen).toHaveLength(3);
  });
});

describe('pruefeEintrag', () => {
  it('trimmt und lässt leere Punkte weg', () => {
    expect(pruefeEintrag({ version: ' 1.4.0 ', titel: ' T ', punkte: [' a ', ''] })).toEqual({ version: '1.4.0', titel: 'T', punkte: ['a'] });
  });
  it('verwirft falsche Typen', () => {
    for (const x of [null, [], 'x', { version: '1.4.0', titel: 'T' }, { version: '1.4.0', titel: 'T', punkte: 'a' }, { titel: 'T', punkte: [] }]) {
      expect(pruefeEintrag(x)).toBeNull();
    }
  });
});

describe('zusammenfuehren', () => {
  it('Einträge aus dem vorherigen Tag bleiben erhalten (main hat sie nicht)', () => {
    const r = zusammenfuehren({ arbeitsbaum: [], tag: [e('1.2.0'), e('1.3.0')], neu: e('1.4.0') });
    expect(r.liste.map((x) => x.version)).toEqual(['1.4.0', '1.3.0', '1.2.0']);
    expect(r.ersetzt).toBeNull();
  });
  it('bei gleicher Version gewinnt der Arbeitsbaum über den Tag', () => {
    const r = zusammenfuehren({ arbeitsbaum: [e('1.3.0', 'main')], tag: [e('1.3.0', 'tag'), e('1.2.0')] });
    expect(r.liste).toEqual([e('1.3.0', 'main'), e('1.2.0')]);
    expect(r.quellen).toEqual([
      { version: '1.3.0', quelle: 'arbeitsbaum' },
      { version: '1.2.0', quelle: 'tag' },
    ]);
  });
  it('der Hinweis aus dem Formular ersetzt einen vorhandenen Eintrag derselben Version', () => {
    const r = zusammenfuehren({ arbeitsbaum: [e('1.4.0', 'von Hand')], tag: [], neu: e('1.4.0', 'Formular', []) });
    expect(r.liste).toEqual([e('1.4.0', 'Formular', [])]);
    expect(r.ersetzt).toBe('arbeitsbaum');
    expect(zusammenfuehren({ tag: [e('1.4.0')], neu: e('1.4.0', 'Formular') }).ersetzt).toBe('tag');
  });
  it('ohne neuen Hinweis bleibt alles, wie es ist', () => {
    const r = zusammenfuehren({ arbeitsbaum: [e('1.3.0')], tag: [e('1.2.0')], neu: null });
    expect(r.liste.map((x) => x.version)).toEqual(['1.3.0', '1.2.0']);
  });
  it('je Version ein Eintrag, innerhalb einer Quelle der erste', () => {
    const r = zusammenfuehren({ arbeitsbaum: [e('1.3.0', 'erster'), e('1.3.0', 'zweiter')] });
    expect(r.liste).toEqual([e('1.3.0', 'erster')]);
  });
  it('sortiert nach SemVer, neueste zuerst', () => {
    const r = zusammenfuehren({ arbeitsbaum: [e('1.9.0'), e('1.10.0'), e('1.4.0-beta.1')], tag: [e('1.4.0')] });
    expect(r.liste.map((x) => x.version)).toEqual(['1.10.0', '1.9.0', '1.4.0', '1.4.0-beta.1']);
  });
  it('ändert die Eingaben nicht', () => {
    const a = [e('1.2.0'), e('1.3.0')];
    zusammenfuehren({ arbeitsbaum: a, neu: e('1.3.0', 'neu') });
    expect(a).toEqual([e('1.2.0'), e('1.3.0')]);
    expect(sortiere(a)).not.toBe(a);
  });
});

describe('vergleicheVersion (wie in der App)', () => {
  it('Zahl für Zahl, Vorabversion älter, ungültig ⇒ null', () => {
    expect(vergleicheVersion('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(vergleicheVersion('1.4.0-beta.1', '1.4.0')).toBeLessThan(0);
    expect(vergleicheVersion('1.3.0', '1.3.0')).toBe(0);
    expect(vergleicheVersion('1.3', '1.3.0')).toBeNull();
  });
});

describe('formatiere', () => {
  it('2 Leerzeichen eingerückt, mit Zeilenende', () => {
    expect(formatiere([])).toBe('[]\n');
    expect(formatiere([e('1.4.0', 'T', ['a'])])).toBe(
      '[\n  {\n    "version": "1.4.0",\n    "titel": "T",\n    "punkte": [\n      "a"\n    ]\n  }\n]\n',
    );
  });
});

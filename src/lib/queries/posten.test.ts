import { beforeEach, describe, expect, it, vi } from 'vitest';

// Datenbank nachgebildet: Posten und Kategorien als Listen, alle Schreibbefehle mitgeschrieben. Die Tabelle selbst
// (CHECKs, eindeutiger Text) prüft der Rust-Test der Migration 0016; hier geht es um Ablauf und Protokoll.
type Zeile = {
  id: number;
  typ: string;
  text: string;
  kategorie_id: number | null;
  lieferant: string | null;
  betrag_cent: number | null;
  sortierung: number;
  erstellt_am: string;
  geaendert_am: string;
};
const db = vi.hoisted(() => ({
  posten: [] as Zeile[],
  sql: [] as { sql: string; werte: unknown[] }[],
  protokoll: [] as unknown[][],
}));

vi.mock('../db', async (original) => ({
  ...(await original<typeof import('../db')>()),
  abfrage: vi.fn(async (sql: string) => {
    if (sql.includes('FROM posten')) return [...db.posten].sort((a, b) => b.typ.localeCompare(a.typ) || a.sortierung - b.sortierung || a.id - b.id);
    if (sql.includes('SELECT id, typ FROM kategorien'))
      return [
        { id: 1, typ: 'einnahme' },
        { id: 3, typ: 'ausgabe' },
      ];
    throw new Error(`unerwartete Abfrage: ${sql}`);
  }),
  eine: vi.fn(async (sql: string, werte: unknown[] = []) => {
    if (sql.includes('FROM posten WHERE id')) return db.posten.find((p) => p.id === werte[0]) ?? null;
    throw new Error(`unerwartete Abfrage: ${sql}`);
  }),
  ausfuehren: vi.fn(async (sql: string, werte: unknown[] = []) => {
    db.sql.push({ sql, werte });
    if (sql.startsWith('INSERT INTO protokoll')) {
      db.protokoll.push(werte);
      return { geaendert: 1, id: db.protokoll.length };
    }
    if (sql.startsWith('INSERT INTO posten')) {
      const [typ, text, kategorie_id, lieferant, betrag_cent, jetzt] = werte as [string, string, number | null, string | null, number | null, string];
      const id = Math.max(0, ...db.posten.map((x) => x.id)) + 1;
      const sortierung = Math.max(0, ...db.posten.filter((x) => x.typ === typ).map((x) => x.sortierung)) + 1;
      db.posten.push({ id, typ, text, kategorie_id, lieferant, betrag_cent, sortierung, erstellt_am: jetzt, geaendert_am: jetzt });
      return { geaendert: 1, id };
    }
    if (sql.startsWith('UPDATE posten SET text')) {
      const z = db.posten.find((x) => x.id === werte[5]);
      if (!z) return { geaendert: 0, id: null };
      Object.assign(z, { text: werte[0], kategorie_id: werte[1], lieferant: werte[2], betrag_cent: werte[3], geaendert_am: werte[4] });
      return { geaendert: 1, id: null };
    }
    if (sql.startsWith('UPDATE posten SET sortierung = CASE id')) {
      const paare = (sql.match(/WHEN \$\d+ THEN \$\d+/g) ?? []).length;
      for (let i = 0; i < paare; i++) {
        const z = db.posten.find((x) => x.id === werte[2 * i]);
        if (z) z.sortierung = werte[2 * i + 1] as number;
      }
      return { geaendert: paare, id: null };
    }
    if (sql.startsWith('DELETE FROM posten')) {
      const vorher = db.posten.length;
      db.posten = db.posten.filter((x) => x.id !== werte[0]);
      return { geaendert: vorher - db.posten.length, id: null };
    }
    throw new Error(`unerwarteter Befehl: ${sql}`);
  }),
}));

import { neuesPostenFormular, postenFormularAus } from '../posten';
import { ladePosten, postenAendern, postenAnlegen, postenLoeschen, postenVerschieben } from './posten';

const json = (t: unknown) => (typeof t === 'string' ? (JSON.parse(t) as unknown) : null);
const protokoll = () => db.protokoll.map(([, tabelle, datensatz_id, aktion, alt, neu]) => ({ tabelle, datensatz_id, aktion, alt: json(alt), neu: json(neu) }));
const befehle = () => db.sql.filter((s) => !s.sql.startsWith('INSERT INTO protokoll'));
const zeile = (id: number, typ: string, text: string, sortierung: number, extra: Partial<Zeile> = {}): Zeile => ({
  id,
  typ,
  text,
  kategorie_id: null,
  lieferant: null,
  betrag_cent: null,
  sortierung,
  erstellt_am: '2026-12-01T10:00:00Z',
  geaendert_am: '2026-12-01T10:00:00Z',
  ...extra,
});

beforeEach(() => {
  db.posten = [
    zeile(1, 'ausgabe', 'Diesel', 1, { kategorie_id: 3, lieferant: 'Aral Tankstelle' }),
    zeile(2, 'ausgabe', 'Handyvertrag', 2, { betrag_cent: 2999 }),
    zeile(3, 'einnahme', 'Heckenschnitt', 1, { kategorie_id: 1 }),
  ];
  db.sql.length = 0;
  db.protokoll.length = 0;
});

describe('Posten anlegen', () => {
  it('prüft, legt hinter den anderen derselben Art an und protokolliert die ganze Zeile', async () => {
    const id = await postenAnlegen({ ...neuesPostenFormular('ausgabe'), text: ' Blumenerde ', kategorieId: '3', lieferant: 'Gartencenter', betrag: '9,99' });
    expect(id).toBe(4);
    expect(db.posten.find((p) => p.id === 4)).toMatchObject({ typ: 'ausgabe', text: 'Blumenerde', kategorie_id: 3, lieferant: 'Gartencenter', betrag_cent: 999, sortierung: 3 });
    expect(protokoll()).toEqual([{ tabelle: 'posten', datensatz_id: 4, aktion: 'neu', alt: null, neu: expect.objectContaining({ text: 'Blumenerde', betrag_cent: 999 }) }]);
  });
  it('Dubletten (Groß/klein) und falsche Kategorie werfen, ohne zu schreiben', async () => {
    await expect(postenAnlegen({ ...neuesPostenFormular('ausgabe'), text: 'DIESEL' })).rejects.toThrow('„DIESEL“ gibt es schon als häufigen Eintrag.');
    await expect(postenAnlegen({ ...neuesPostenFormular('ausgabe'), text: 'Öl', kategorieId: '1' })).rejects.toThrow(/Ausgaben/);
    expect(db.sql).toEqual([]);
  });
});

describe('Posten ändern', () => {
  it('schreibt nur Änderungen ins Protokoll', async () => {
    const alt = (await ladePosten()).find((p) => p.id === 2)!;
    expect(await postenAendern(2, { ...postenFormularAus(alt), betrag: '', lieferant: 'Telekom' })).toBe(true);
    expect(db.posten.find((p) => p.id === 2)).toMatchObject({ betrag_cent: null, lieferant: 'Telekom' });
    expect(protokoll()).toEqual([
      { tabelle: 'posten', datensatz_id: 2, aktion: 'geaendert', alt: { lieferant: null, betrag_cent: 2999 }, neu: { lieferant: 'Telekom', betrag_cent: null } },
    ]);
  });
  it('ohne Änderung kein Befehl', async () => {
    const alt = (await ladePosten()).find((p) => p.id === 1)!;
    expect(await postenAendern(1, postenFormularAus(alt))).toBe(false);
    expect(db.sql).toEqual([]);
  });
  it('unbekannter Posten wirft', async () => {
    await expect(postenAendern(9, neuesPostenFormular('ausgabe'))).rejects.toThrow('Diesen häufigen Eintrag gibt es nicht (mehr).');
  });
});

describe('Posten löschen und verschieben', () => {
  it('löscht und protokolliert die ganze Zeile', async () => {
    await postenLoeschen(1);
    expect(db.posten.map((p) => p.id)).toEqual([2, 3]);
    expect(protokoll()).toEqual([{ tabelle: 'posten', datensatz_id: 1, aktion: 'geloescht', alt: expect.objectContaining({ text: 'Diesel' }), neu: null }]);
    await expect(postenLoeschen(1)).rejects.toThrow('Diesen häufigen Eintrag gibt es nicht (mehr).');
  });
  it('tauscht in einem Befehl und protokolliert je Posten', async () => {
    expect(await postenVerschieben(2, -1)).toBe(true);
    expect(befehle()).toHaveLength(1);
    expect(db.posten.filter((p) => p.typ === 'ausgabe').sort((a, b) => a.sortierung - b.sortierung).map((p) => p.text)).toEqual(['Handyvertrag', 'Diesel']);
    expect(protokoll().map((e) => [e.datensatz_id, e.alt, e.neu])).toEqual([
      [2, { sortierung: 2 }, { sortierung: 1 }],
      [1, { sortierung: 1 }, { sortierung: 2 }],
    ]);
  });
  it('am Rand nichts', async () => {
    expect(await postenVerschieben(3, 1)).toBe(false);
    expect(db.sql).toEqual([]);
    await expect(postenVerschieben(9, 1)).rejects.toThrow('Diesen häufigen Eintrag gibt es nicht (mehr).');
  });
});

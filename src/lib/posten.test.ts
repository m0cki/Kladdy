import { describe, expect, it } from 'vitest';
import {
  beschreibungsVorschlaege,
  ersterPostenFehler,
  neuesPostenFormular,
  positionUebernahme,
  postenFormularAus,
  postenNachTyp,
  postenPruefen,
  postenSchluessel,
  postenText,
  postenUebernahme,
  postenVorhanden,
  verschobeneReihenfolge,
  type FruehereBeschreibung,
  type Posten,
} from './posten';

const p = (id: number, typ: Posten['typ'], text: string, extra: Partial<Posten> = {}): Posten => ({
  id,
  typ,
  text,
  kategorie_id: null,
  lieferant: null,
  betrag_cent: null,
  sortierung: id,
  erstellt_am: '2026-12-01T10:00:00Z',
  geaendert_am: '2026-12-01T10:00:00Z',
  ...extra,
});

const POSTEN: Posten[] = [
  p(1, 'ausgabe', 'Diesel', { kategorie_id: 3, lieferant: 'Aral Tankstelle' }),
  p(2, 'ausgabe', 'Handyvertrag', { kategorie_id: 4, lieferant: 'Telekom Deutschland', betrag_cent: 2999 }),
  p(3, 'einnahme', 'Rasenmähen inkl. Grünschnitt', { kategorie_id: 1, betrag_cent: 4500 }),
  p(4, 'einnahme', 'Heckenschnitt', { kategorie_id: 1, sortierung: 0 }),
  p(5, 'ausgabe', 'Blumenerde & Rindenmulch', { kategorie_id: 2, lieferant: 'Gartencenter Grünland' }),
];
const KATEGORIEN = [
  { id: 1, typ: 'einnahme' as const },
  { id: 2, typ: 'ausgabe' as const },
  { id: 3, typ: 'ausgabe' as const },
  { id: 4, typ: 'ausgabe' as const },
];

describe('Normalisieren', () => {
  it('trimmt und fasst Leerraum zusammen, Schlüssel ohne Groß/klein', () => {
    expect(postenText('  Diesel   tanken \n')).toBe('Diesel tanken');
    expect(postenSchluessel(' ÖL  wechseln')).toBe('öl wechseln');
  });
  it('findet Dubletten nur in derselben Art', () => {
    expect(postenVorhanden(POSTEN, 'ausgabe', ' DIESEL ')?.id).toBe(1);
    expect(postenVorhanden(POSTEN, 'einnahme', 'Diesel')).toBeNull();
    expect(postenVorhanden(POSTEN, 'ausgabe', 'diesel', 1)).toBeNull();
    expect(postenVorhanden(POSTEN, 'ausgabe', '   ')).toBeNull();
  });
  it('sortiert je Art nach Reihenfolge', () => {
    expect(postenNachTyp(POSTEN, 'einnahme').map((x) => x.id)).toEqual([4, 3]);
    expect(postenNachTyp(POSTEN, 'ausgabe').map((x) => x.id)).toEqual([1, 2, 5]);
  });
});

describe('Formular prüfen', () => {
  it('liefert bereinigte Daten', () => {
    const r = postenPruefen(
      { typ: 'ausgabe', text: '  Werkzeug  leihen ', kategorieId: '2', lieferant: ' OBI Baumarkt ', betrag: '12,50 €' },
      POSTEN,
      KATEGORIEN,
      null,
    );
    expect(r).toEqual({ ok: true, daten: { typ: 'ausgabe', text: 'Werkzeug leihen', kategorie_id: 2, lieferant: 'OBI Baumarkt', betrag_cent: 1250 } });
  });
  it('leere Felder werden null, Geschäft bei Einnahmen verworfen', () => {
    const r = postenPruefen({ typ: 'einnahme', text: 'Laub entfernen', kategorieId: '', lieferant: 'egal', betrag: ' ' }, POSTEN, KATEGORIEN, null);
    expect(r).toEqual({ ok: true, daten: { typ: 'einnahme', text: 'Laub entfernen', kategorie_id: null, lieferant: null, betrag_cent: null } });
  });
  it('meldet Fehler je Feld', () => {
    const r = postenPruefen({ typ: 'ausgabe', text: 'diesel', kategorieId: '1', lieferant: 'x'.repeat(81), betrag: '-3' }, POSTEN, KATEGORIEN, null);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.fehler.text).toBe('„diesel“ gibt es schon als häufigen Eintrag.');
    expect(r.fehler.kategorie).toMatch(/Ausgaben/);
    expect(r.fehler.lieferant).toMatch(/80/);
    expect(r.fehler.betrag).toMatch(/über 0/);
    expect(ersterPostenFehler(r.fehler)).toBe(r.fehler.text);
  });
  it('leerer Text, unbekannte Kategorie, unlesbarer Betrag, Betrag 0', () => {
    const r = postenPruefen({ typ: 'ausgabe', text: '  ', kategorieId: '99', lieferant: '', betrag: '1,2,3' }, POSTEN, KATEGORIEN, null);
    expect(r.ok ? null : r.fehler).toEqual({ text: 'Bitte einen Text eingeben.', kategorie: 'Diese Kategorie gibt es nicht (mehr).', betrag: 'Betrag nicht lesbar, z. B. 29,99.' });
    const null0 = postenPruefen({ ...neuesPostenFormular('ausgabe'), text: 'x', betrag: '0' }, POSTEN, KATEGORIEN, null);
    expect(null0.ok).toBe(false);
    expect(postenPruefen({ ...neuesPostenFormular('ausgabe'), text: 'x'.repeat(121) }, POSTEN, KATEGORIEN, null).ok).toBe(false);
  });
  it('beim Bearbeiten: eigener Text erlaubt, Art bleibt', () => {
    const f = { ...postenFormularAus(POSTEN[1]), typ: 'einnahme' as const, text: 'HANDYVERTRAG' };
    expect(f.betrag).toBe('29,99');
    const r = postenPruefen(f, POSTEN, KATEGORIEN, POSTEN[1]);
    expect(r).toEqual({ ok: true, daten: { typ: 'ausgabe', text: 'HANDYVERTRAG', kategorie_id: 4, lieferant: 'Telekom Deutschland', betrag_cent: 2999 } });
  });
});

describe('Reihenfolge', () => {
  it('tauscht mit dem Nachbarn derselben Art und nummeriert neu', () => {
    expect(verschobeneReihenfolge(POSTEN, 5, -1)).toEqual([
      { id: 5, sortierung: 2 },
      { id: 2, sortierung: 3 },
    ]);
    expect(verschobeneReihenfolge(POSTEN, 3, -1)).toEqual([
      { id: 3, sortierung: 1 },
      { id: 4, sortierung: 2 },
    ]);
  });
  it('null am Rand oder bei unbekannter ID', () => {
    expect(verschobeneReihenfolge(POSTEN, 1, -1)).toBeNull();
    expect(verschobeneReihenfolge(POSTEN, 3, 1)).toBeNull();
    expect(verschobeneReihenfolge(POSTEN, 42, 1)).toBeNull();
  });
});

describe('Vorschläge für die Beschreibung', () => {
  const FRUEHER: FruehereBeschreibung[] = [
    { typ: 'ausgabe', text: 'Diesel', anzahl: 9, zuletzt: '2026-11-30' },
    { typ: 'ausgabe', text: 'Dieselfilter', anzahl: 1, zuletzt: '2026-03-01' },
    { typ: 'ausgabe', text: 'Rasendünger', anzahl: 2, zuletzt: '2026-05-01' },
    { typ: 'ausgabe', text: 'Ersatzteile Diesel-Mäher', anzahl: 4, zuletzt: '2026-06-01' },
    { typ: 'ausgabe', text: 'ersatzteile diesel-mäher', anzahl: 1, zuletzt: '2026-07-01' },
    { typ: 'einnahme', text: 'Diesel weiterberechnet', anzahl: 3, zuletzt: '2026-08-01' },
  ];
  const texte = (v: ReturnType<typeof beschreibungsVorschlaege>) => v.map((x) => (x.art === 'posten' ? `P:${x.posten.text}` : `${x.art}:${x.text}`));

  it('leeres Feld: alle Posten der Art in ihrer Reihenfolge, nichts sonst', () => {
    expect(texte(beschreibungsVorschlaege('  ', 'einnahme', POSTEN, FRUEHER, { merken: true }))).toEqual([
      'P:Heckenschnitt',
      'P:Rasenmähen inkl. Grünschnitt',
    ]);
  });
  it('Posten zuerst, dann frühere Texte ohne Dubletten, häufigste zuerst, am Ende merken', () => {
    expect(texte(beschreibungsVorschlaege('dies', 'ausgabe', POSTEN, FRUEHER, { merken: true }))).toEqual([
      'P:Diesel',
      'frueher:Dieselfilter',
      'frueher:Ersatzteile Diesel-Mäher',
      'merken:dies',
    ]);
  });
  it('Akzente egal, Wortanfang vor irgendwo', () => {
    expect(texte(beschreibungsVorschlaege('grun', 'einnahme', POSTEN, [])).slice(0, 1)).toEqual(['P:Rasenmähen inkl. Grünschnitt']);
    const v = beschreibungsVorschlaege('mulch', 'ausgabe', POSTEN, []);
    expect(texte(v)).toEqual(['P:Blumenerde & Rindenmulch']);
  });
  it('kein „merken“, wenn es den Posten schon gibt (Groß/klein egal) oder ohne Option', () => {
    expect(texte(beschreibungsVorschlaege(' DIESEL ', 'ausgabe', POSTEN, FRUEHER, { merken: true }))).toEqual([
      'P:Diesel',
      'frueher:Dieselfilter',
      'frueher:Ersatzteile Diesel-Mäher',
    ]);
    expect(beschreibungsVorschlaege('Rasendünger', 'ausgabe', POSTEN, FRUEHER).some((x) => x.art === 'merken')).toBe(false);
  });
  it('genau eingetippte frühere Beschreibung wird nicht nochmals vorgeschlagen; Begrenzung', () => {
    expect(texte(beschreibungsVorschlaege('rasendünger', 'ausgabe', POSTEN, FRUEHER, { merken: true }))).toEqual(['merken:rasendünger']);
    const viele = Array.from({ length: 10 }, (_, i) => ({ typ: 'ausgabe' as const, text: `Schraube ${i}`, anzahl: i, zuletzt: '2026-01-01' }));
    const v = beschreibungsVorschlaege('schraube', 'ausgabe', [], viele, { fruehereMax: 3 });
    expect(texte(v)).toEqual(['frueher:Schraube 9', 'frueher:Schraube 8', 'frueher:Schraube 7']);
  });
});

describe('Was ein Posten ausfüllt', () => {
  const frei = { kategorieFrei: true, wer: '', werVonPosten: null, betrag: '' };

  it('füllt leere Felder: Beschreibung, Kategorie, Geschäft, Betrag', () => {
    expect(postenUebernahme(POSTEN[1], frei, KATEGORIEN)).toEqual({
      beschreibung: 'Handyvertrag',
      kategorieId: 4,
      wer: 'Telekom Deutschland',
      betrag: '29,99',
    });
  });
  it('überschreibt nie einen eingetragenen Betrag, kein selbst gewähltes Geschäft und keine gewählte Kategorie', () => {
    expect(postenUebernahme(POSTEN[1], { kategorieFrei: false, wer: 'Vodafone', werVonPosten: null, betrag: '19,99' }, KATEGORIEN)).toEqual({
      beschreibung: 'Handyvertrag',
    });
  });
  it('ersetzt ein Geschäft, das ein früherer Posten eingetragen hat', () => {
    const u = postenUebernahme(POSTEN[0], { ...frei, wer: 'Telekom Deutschland', werVonPosten: 'Telekom Deutschland' }, KATEGORIEN);
    expect(u.wer).toBe('Aral Tankstelle');
  });
  it('Kategorie nur, wenn wählbar und von derselben Art; Einnahmen ohne Geschäft', () => {
    expect(postenUebernahme(POSTEN[0], frei, KATEGORIEN.filter((k) => k.id !== 3)).kategorieId).toBeUndefined();
    expect(postenUebernahme(POSTEN[2], { ...frei, wer: '' }, KATEGORIEN)).toEqual({
      beschreibung: 'Rasenmähen inkl. Grünschnitt',
      kategorieId: 1,
      betrag: '45,00',
    });
  });
  it('Positionen: Preis nur in ein leeres Feld', () => {
    expect(positionUebernahme(POSTEN[2], '')).toEqual({ beschreibung: 'Rasenmähen inkl. Grünschnitt', preis: '45,00' });
    expect(positionUebernahme(POSTEN[2], '50,00')).toEqual({ beschreibung: 'Rasenmähen inkl. Grünschnitt' });
    expect(positionUebernahme(POSTEN[3], '')).toEqual({ beschreibung: 'Heckenschnitt' });
  });
});

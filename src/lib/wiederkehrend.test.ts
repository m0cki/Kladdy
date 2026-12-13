import { describe, expect, it } from 'vitest';
import type { Faellig, Wiederkehrend } from './liquiditaet';
import {
  ersterWkFehler,
  faelligZaehlerText,
  neuesWkFormular,
  rhythmusText,
  weitereText,
  wkDatenAus,
  wkFormularAus,
  wkNaechste,
  wkPruefen,
  wkVorbelegung,
  fensterTage,
  imFenster,
  vorschlagRhythmus,
  wiederholenDaten,
  wiederholenHinweis,
  wiederholenToast,
  wkFormularAusBuchung,
  zuordenbarSortiert,
  type WkFormular,
} from './wiederkehrend';

const HEUTE = '2026-12-13';

const KATEGORIEN = [
  { id: 4, typ: 'ausgabe' as const },
  { id: 9, typ: 'einnahme' as const },
];
const KUNDEN = [{ id: 12 }];

function wk(x: Partial<Omit<Wiederkehrend, 'vorlage'>> & { vorlage?: Partial<Wiederkehrend['vorlage']> } = {}): Wiederkehrend {
  const { vorlage, ...rest } = x;
  return {
    id: 3,
    rhythmus: 'monatlich',
    naechstes_datum: '2027-01-31',
    aktiv: true,
    ...rest,
    vorlage: {
      name: 'Miete Lager',
      betrag_cent: 45_000,
      typ: 'ausgabe',
      kategorie_id: 4,
      tag: 31,
      lieferant: 'Hausverwaltung Kaiser',
      kunde_id: null,
      zahlungsart: 'bank',
      ...vorlage,
    },
  };
}

const formular = (x: Partial<WkFormular> = {}): WkFormular => ({ ...neuesWkFormular('ausgabe', HEUTE), name: 'Handyvertrag', betrag: '29,99', ...x });

describe('Formular der Einstellungen', () => {
  it('neues Formular: morgen fällig, monatlich, Ausgaben per Bank', () => {
    expect(neuesWkFormular('ausgabe', HEUTE)).toMatchObject({ typ: 'ausgabe', datum: '2026-12-14', rhythmus: 'monatlich', zahlungsart: 'bank', tag: null, aktiv: true });
    expect(neuesWkFormular('einnahme', HEUTE).zahlungsart).toBe('');
    expect(rhythmusText('halbjaehrlich')).toBe('Halbjährlich');
  });

  it('prüft wie Rust und liefert die Daten in Cent', () => {
    const r = wkPruefen(formular({ kategorieId: '4', lieferant: '  Telekom   Deutschland ' }), KATEGORIEN, KUNDEN);
    expect(r).toEqual({
      ok: true,
      daten: {
        name: 'Handyvertrag',
        betrag_cent: 2_999,
        typ: 'ausgabe',
        kategorie_id: 4,
        rhythmus: 'monatlich',
        naechstes_datum: '2026-12-14',
        tag: null,
        aktiv: true,
        lieferant: 'Telekom Deutschland',
        kunde_id: null,
        zahlungsart: 'bank',
      },
    });
  });

  it('meldet Fehler je Feld', () => {
    const r = wkPruefen(formular({ name: '  ', betrag: '0', kategorieId: '9', datum: '2026-02-30' }), KATEGORIEN, KUNDEN);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.fehler).sort()).toEqual(['betrag', 'datum', 'kategorie', 'name']);
    expect(ersterWkFehler(r.fehler)).toBe(r.fehler.name);
    expect(wkPruefen(formular({ betrag: 'abc' }), KATEGORIEN, KUNDEN)).toMatchObject({ ok: false, fehler: { betrag: expect.stringContaining('nicht lesbar') } });
    expect(wkPruefen(formular({ betrag: '1.000.000,01' }), KATEGORIEN, KUNDEN).ok).toBe(false);
    expect(wkPruefen(formular({ name: 'x'.repeat(81) }), KATEGORIEN, KUNDEN).ok).toBe(false);
  });

  it('Einnahmen: Kunde per ID (muss es geben), kein Geschäft', () => {
    const ein = formular({ typ: 'einnahme', kategorieId: '9', kundeId: '12', lieferant: 'wird ignoriert', zahlungsart: '' });
    expect(wkPruefen(ein, KATEGORIEN, KUNDEN)).toMatchObject({ ok: true, daten: { kunde_id: 12, lieferant: null, zahlungsart: null } });
    expect(wkPruefen({ ...ein, kundeId: '99' }, KATEGORIEN, KUNDEN)).toMatchObject({ ok: false, fehler: { kunde: expect.any(String) } });
    // Ausgaben nehmen keinen Kunden mit
    expect(wkPruefen(formular({ kundeId: '12' }), KATEGORIEN, KUNDEN)).toMatchObject({ ok: true, daten: { kunde_id: null } });
  });

  it('der Tag der Vorlage (31.) bleibt, solange das Datum nicht geändert wird', () => {
    const w = wk({ naechstes_datum: '2027-02-28' });
    const f = wkFormularAus(w);
    expect(f).toMatchObject({ datum: '2027-02-28', tag: 31, datumAlt: '2027-02-28', betrag: '450,00', kategorieId: '4', zahlungsart: 'bank' });
    expect(wkPruefen({ ...f, name: 'Miete Halle' }, KATEGORIEN, KUNDEN)).toMatchObject({ ok: true, daten: { tag: 31 } });
    // neues Datum ⇒ Tag des Datums (null = Rust nimmt den Tag von naechstes_datum)
    expect(wkPruefen({ ...f, datum: '2027-03-15' }, KATEGORIEN, KUNDEN)).toMatchObject({ ok: true, daten: { tag: null } });
  });

  it('wkDatenAus legt eine gelöschte Zahlung gleich wieder an (Rückgängig)', () => {
    const w = wk({ aktiv: false });
    expect(wkDatenAus(w)).toEqual({
      name: 'Miete Lager',
      betrag_cent: 45_000,
      typ: 'ausgabe',
      kategorie_id: 4,
      rhythmus: 'monatlich',
      naechstes_datum: '2027-01-31',
      tag: 31,
      aktiv: false,
      lieferant: 'Hausverwaltung Kaiser',
      kunde_id: null,
      zahlungsart: 'bank',
    });
  });
});

describe('„Buchen“ ⇒ Erfassen-Schublade', () => {
  it('Ausgabe: Betrag, Text, Datum = Fälligkeit, Kategorie, Geschäft, Zahlungsweg und der Verweis mit nächster Fälligkeit', () => {
    const f: Faellig = { w: wk(), datum: '2027-01-31', weitere: 0 };
    expect(wkVorbelegung(f)).toEqual({
      typ: 'ausgabe',
      betrag: 45_000,
      text: 'Miete Lager',
      datum: '2027-01-31',
      kategorie: 4,
      lieferant: 'Hausverwaltung Kaiser',
      zahlungsart: 'bank',
      wiederkehrend: { id: 3, faellig: '2027-01-31', name: 'Miete Lager', naechste: '2027-02-28' },
    });
    expect(wkNaechste(f.w, '2027-02-28')).toBe('2027-03-31');
  });

  it('Einnahme: Kunde per ID, ohne Geschäft; fehlende Angaben bleiben frei', () => {
    const w = wk({ rhythmus: 'jaehrlich', vorlage: { typ: 'einnahme', name: 'Winterdienst', kategorie_id: null, lieferant: null, kunde_id: 12, zahlungsart: null, tag: 1 } });
    const v = wkVorbelegung({ w, datum: '2026-12-01', weitere: 0 });
    expect(v).toEqual({
      typ: 'einnahme',
      betrag: 45_000,
      text: 'Winterdienst',
      datum: '2026-12-01',
      kunde: 12,
      wiederkehrend: { id: 3, faellig: '2026-12-01', name: 'Winterdienst', naechste: '2027-12-01' },
    });
  });

  it('Texte', () => {
    expect(weitereText(0)).toBe('');
    expect(weitereText(2)).toBe('+2 weitere fällig');
    expect(faelligZaehlerText(1)).toBe('1 Zahlung fällig');
    expect(faelligZaehlerText(3)).toBe('3 Zahlungen fällig');
  });
});

describe('Vorhandene Buchungen: wiederholen, zuordnen', () => {
  it('Wahl ⇒ Daten für Rust', () => {
    expect(wiederholenDaten({ art: 'nie' })).toBeUndefined();
    expect(wiederholenDaten({ art: 'neu', rhythmus: 'halbjaehrlich' })).toEqual({ art: 'neu', rhythmus: 'halbjaehrlich' });
    expect(wiederholenDaten({ art: 'zuordnen', id: 3 })).toEqual({ art: 'zuordnen', id: 3 });
  });

  it('Fenster = halber Schritt um die nächste Fälligkeit (wie im_fenster in Rust)', () => {
    expect([fensterTage('monatlich'), fensterTage('vierteljaehrlich'), fensterTage('halbjaehrlich'), fensterTage('jaehrlich')]).toEqual([15, 45, 91, 182]);
    expect(imFenster('2026-12-05', '2026-12-20', 'monatlich')).toBe(true);
    expect(imFenster('2026-12-04', '2026-12-20', 'monatlich')).toBe(false);
    expect(imFenster('2027-01-04', '2026-12-20', 'monatlich')).toBe(true);
    expect(imFenster('2027-01-05', '2026-12-20', 'monatlich')).toBe(false);
    expect(imFenster('2026-10-16', '2026-11-30', 'vierteljaehrlich')).toBe(true);
    expect(imFenster('2026-10-15', '2026-11-30', 'vierteljaehrlich')).toBe(false);
    expect(imFenster('2026-12-01', '2027-03-01', 'halbjaehrlich')).toBe(true);
    expect(imFenster('2026-11-29', '2027-03-01', 'halbjaehrlich')).toBe(false);
    expect(imFenster('2026-07-01', '2026-12-30', 'jaehrlich')).toBe(true);
  });

  it('Hinweis unter „Wiederholen“', () => {
    expect(wiederholenHinweis({ art: 'nie' }, '2027-01-31', [])).toBe('');
    expect(wiederholenHinweis({ art: 'neu', rhythmus: 'monatlich' }, '2027-01-31', [])).toContain('monatlich, nächste Fälligkeit 28.02.2027');
    expect(wiederholenHinweis({ art: 'neu', rhythmus: 'halbjaehrlich' }, '2026-08-31', [])).toContain('halbjährlich, nächste Fälligkeit 28.02.2027');
    const w = wk({ naechstes_datum: '2027-01-31' });
    expect(wiederholenHinweis({ art: 'zuordnen', id: 3 }, '2027-01-29', [w])).toBe('Die Fälligkeit am 31.01.2027 gilt damit als gebucht – nächste am 28.02.2027.');
    expect(wiederholenHinweis({ art: 'zuordnen', id: 3 }, '2026-11-30', [w])).toContain('Nur verknüpft');
    expect(wiederholenHinweis({ art: 'zuordnen', id: 99 }, '2026-11-30', [w])).toBe('');
  });

  it('Toast', () => {
    expect(wiederholenToast(undefined)).toBe('');
    expect(wiederholenToast({ name: 'Handy', naechstes_datum: '2027-02-28', neu: true, weitergerueckt: false })).toBe(
      ' · „Handy“ als wiederkehrende Zahlung angelegt, nächste Fälligkeit 28.02.2027',
    );
    expect(wiederholenToast({ name: 'Handy', naechstes_datum: '2027-02-28', neu: false, weitergerueckt: true })).toBe(' · zu „Handy“ zugeordnet, nächste Fälligkeit 28.02.2027');
    expect(wiederholenToast({ name: 'Handy', naechstes_datum: '2027-02-28', neu: false, weitergerueckt: false })).toBe(' · zu „Handy“ zugeordnet');
  });

  it('festgeschriebene Buchung ⇒ Formular der Einstellungen (Datum + ein Schritt, Rhythmus nimmt das Datum mit)', () => {
    const b = {
      typ: 'ausgabe' as const,
      zahlungsdatum: '2025-08-31',
      betrag_cent: 12_000,
      beschreibung: '  Kfz-Versicherung  ',
      kategorie_id: 4,
      lieferant: 'HUK',
      kunde_id: 12,
      zahlungsart: 'bank' as const,
    };
    const f = wkFormularAusBuchung(b);
    expect(f).toEqual({
      typ: 'ausgabe',
      name: 'Kfz-Versicherung',
      betrag: '120,00',
      kategorieId: '4',
      lieferant: 'HUK',
      kundeId: '',
      zahlungsart: 'bank',
      rhythmus: 'monatlich',
      datum: '2025-09-30',
      tag: 31,
      datumAlt: '2025-09-30',
      aktiv: true,
    });
    expect(vorschlagRhythmus(f, b.zahlungsdatum, 'halbjaehrlich')).toEqual({ rhythmus: 'halbjaehrlich', datum: '2026-02-28', datumAlt: '2026-02-28' });
    expect(vorschlagRhythmus(f, b.zahlungsdatum, 'jaehrlich')).toEqual({ rhythmus: 'jaehrlich', datum: '2026-08-31', datumAlt: '2026-08-31' });
    // Datum von Hand geändert bzw. kein Vorschlag: nur der Rhythmus
    expect(vorschlagRhythmus({ ...f, datum: '2026-12-31' }, b.zahlungsdatum, 'jaehrlich')).toEqual({ rhythmus: 'jaehrlich' });
    expect(vorschlagRhythmus(f, null, 'jaehrlich')).toEqual({ rhythmus: 'jaehrlich' });
    // Einnahme: Kunde per ID, kein Geschäft
    const e = wkFormularAusBuchung({ ...b, typ: 'einnahme' }, 'vierteljaehrlich');
    expect([e.kundeId, e.lieferant, e.datum]).toEqual(['12', '', '2025-11-30']);
    // gespeichert wird mit dem Tag 31 (Monatsende bleibt)
    const r = wkPruefen(f, KATEGORIEN, KUNDEN);
    expect(r.ok && r.daten.tag).toBe(31);
  });

  it('„Schon gebucht? Zuordnen“: nächster Betrag zuerst, dann nächstes Datum', () => {
    const l = [
      { id: 1, zahlungsdatum: '2026-12-20', betrag_cent: 5_000 },
      { id: 2, zahlungsdatum: '2026-12-25', betrag_cent: 2_999 },
      { id: 3, zahlungsdatum: '2026-12-21', betrag_cent: 2_999 },
      { id: 4, zahlungsdatum: '2026-12-19', betrag_cent: 2_999 },
      { id: 5, zahlungsdatum: '2026-12-20', betrag_cent: 3_000 },
    ];
    expect(zuordenbarSortiert(l, 2_999, '2026-12-20').map((x) => x.id)).toEqual([3, 4, 2, 5, 1]);
  });
});

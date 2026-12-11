import { describe, expect, it } from 'vitest';
import {
  aufteilen,
  beschreibungAus,
  formularPosition,
  positionAnzeige,
  positionenAnzahl,
  positionenFormular,
  positionenPruefen,
  positionenSumme,
  positionenZuordnen,
  zusammenfassen,
} from './buchungspositionen';

describe('Buchungspositionen', () => {
  it('Formular ⇄ gespeichert', () => {
    expect(formularPosition('Schrauben', 1250)).toEqual({ beschreibung: 'Schrauben', menge: '1', einheit: '', preis: '12,50', kategorieId: null });
    expect(formularPosition().preis).toBe('');
    expect(positionenFormular([{ text: 'Erde', betrag_cent: 123456 }])[0].preis).toBe('1234,56');
  });

  it('Summe: leere und unlesbare Beträge zählen 0', () => {
    expect(positionenSumme([formularPosition('a', 1250), { ...formularPosition('b'), preis: 'x' }, formularPosition()])).toBe(1250);
    expect(positionenSumme([formularPosition('a', 1250), { ...formularPosition('b'), preis: '2,005' }])).toBe(1250);
  });

  it('prüfen: leere Zeilen fallen weg, Texte werden bereinigt', () => {
    const r = positionenPruefen([formularPosition(' Schrauben\nM6 ', 1250), formularPosition(), formularPosition('Erde', 2400)]);
    expect(r).toEqual({
      ok: true,
      summe: 3650,
      liste: [
        { text: 'Schrauben M6', betrag_cent: 1250 },
        { text: 'Erde', betrag_cent: 2400 },
      ],
    });
  });

  it('prüfen: Ablehnungen mit Zeile für den Fokus', () => {
    expect(positionenPruefen([formularPosition('a', 100), { ...formularPosition(''), preis: '5' }])).toEqual({ ok: false, fehler: 'Position 2: Wofür? Bitte kurz beschreiben.', index: 1 });
    expect(positionenPruefen([formularPosition('a'), formularPosition('b', 100)])).toEqual({ ok: false, fehler: 'Position 1: Bitte den Betrag eintragen.', index: 0 });
    expect(positionenPruefen([formularPosition('a', 100), { ...formularPosition('b'), preis: '1,2,3' }])).toMatchObject({ ok: false, index: 1 });
    expect(positionenPruefen([formularPosition('a', 100), { ...formularPosition('b'), preis: '0' }])).toMatchObject({ ok: false, fehler: 'Position 2: Der Betrag muss größer als 0 sein.' });
    expect(positionenPruefen([formularPosition('a', 100), { ...formularPosition('b'), preis: '-5' }])).toMatchObject({ ok: false, index: 1 });
    // nur eine Position: einfach der Betrag – Fokus auf die freie Zeile
    expect(positionenPruefen([formularPosition('a', 100), formularPosition()])).toMatchObject({ ok: false, fehler: expect.stringContaining('mindestens zwei'), index: 1 });
    expect(positionenPruefen([])).toMatchObject({ ok: false, index: -1 });
    expect(positionenPruefen([formularPosition('x'.repeat(501), 100), formularPosition('b', 1)])).toMatchObject({ ok: false, index: 0 });
    expect(positionenPruefen([formularPosition('a', 9_000_000_000), formularPosition('b', 1_000_000_000)])).toMatchObject({ ok: false, index: -1 });
  });

  it('Beschreibung aus den Positionen wie der Buchungstext eines Belegs', () => {
    expect(beschreibungAus([{ text: 'Schrauben' }, { text: 'Erde' }, { text: 'Handschuhe' }])).toBe('Schrauben und 2 weitere');
    expect(beschreibungAus([{ text: ' ' }, { text: 'Erde' }])).toBe('Erde');
    expect(beschreibungAus([])).toBe('');
  });

  it('aufteilen ⇄ zusammenfassen ohne Verlust', () => {
    const p = aufteilen('48,50', ' Baumarkt ');
    expect(p).toEqual([formularPosition('Baumarkt', 4850), formularPosition()]);
    expect(aufteilen('', '')).toEqual([formularPosition(), formularPosition()]);
    expect(aufteilen('abc', 'x')[0].preis).toBe('');
    expect(zusammenfassen(p, 'Baumarkt')).toEqual({ betrag: '48,50', beschreibung: 'Baumarkt' });
    const zwei = [formularPosition('Schrauben', 1250), formularPosition('Erde', 2400)];
    expect(zusammenfassen(zwei, '  ')).toEqual({ betrag: '36,50', beschreibung: 'Schrauben und 1 weitere' });
    expect(zusammenfassen([formularPosition(), formularPosition()], '')).toEqual({ betrag: '', beschreibung: '' });
  });

  it('Liste: Anzahl und Vorzeichen (echtes Minus)', () => {
    expect(positionenAnzahl(3)).toBe('3 Positionen');
    expect(positionenAnzahl(1)).toBe('1 Position');
    expect(positionAnzeige('ausgabe', 1250)).toBe('−12,50 €');
    expect(positionAnzeige('einnahme', 1250)).toBe('+12,50 €');
  });

  it('zuordnen: eine Abfrage für alle Zeilen, Reihenfolge bleibt', () => {
    const zeilen = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const r = positionenZuordnen(zeilen, [
      { buchung_id: 3, text: 'a', betrag_cent: 1 },
      { buchung_id: 1, text: 'b', betrag_cent: 2 },
      { buchung_id: 3, text: 'c', betrag_cent: 3 },
    ]);
    expect(r).toEqual([
      { id: 1, positionen: [{ text: 'b', betrag_cent: 2 }] },
      { id: 2 },
      {
        id: 3,
        positionen: [
          { text: 'a', betrag_cent: 1 },
          { text: 'c', betrag_cent: 3 },
        ],
      },
    ]);
    expect(r[1]).toBe(zeilen[1]);
  });
});

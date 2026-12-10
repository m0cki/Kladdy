import { describe, expect, it } from 'vitest';
import { BAUSTEINE, BAUSTEIN_TYPEN, aufloesen, bausteineAusJson, nurErlaubte, sichtbare, type Baustein } from './bausteine';
import { BEISPIEL_FIRMA, beispielbeleg, firmaOderBeispiel, testbeleg } from './beispiel';
import {
  ARTEN,
  BELEGARTEN,
  belegSumme,
  datumText,
  empfaenger,
  ersetzen,
  istEntwurf,
  leistungLabel,
  leistungText,
  mengeText,
  platzhalterWerte,
  positionBetrag,
  zerlegen,
} from './dokument';
import { belegAkzent } from './farbe';
import { pflichtCheck, type Pflichtangabe } from './pflicht';
import { STANDARD_VORLAGEN, designFuer, designSchluessel, designsFuer, istDesign, standardVorlage } from './standard';

/** Alle Pflichtangaben erfüllt? */
const pflichtOk = (liste: readonly Pflichtangabe[]): boolean => liste.every((p) => p.ok);

const rechnung = () => testbeleg('rechnung', BEISPIEL_FIRMA, 'klein', '2026-10-18');
const quittung = () => testbeleg('quittung', BEISPIEL_FIRMA, 'klein', '2026-10-18');

describe('Positionen rechnen (Integer-Cent)', () => {
  it('Menge × Einzelpreis, kaufmännisch gerundet', () => {
    expect(positionBetrag({ menge: 3, einzelpreis_cent: 4500 })).toBe(13500);
    expect(positionBetrag({ menge: 2.5, einzelpreis_cent: 399 })).toBe(998); // 997,5 ⇒ 998
    expect(positionBetrag({ menge: 0.333, einzelpreis_cent: 100 })).toBe(33);
    expect(positionBetrag({ menge: 1.5, einzelpreis_cent: 1 })).toBe(2);
    expect(positionBetrag({ menge: -1.5, einzelpreis_cent: 1 })).toBe(-2);
    expect(positionBetrag({ menge: 0, einzelpreis_cent: 999 })).toBe(0);
  });
  it('Float-Mengen ohne Rundungsfehler (0,1 + 0,2)', () => {
    expect(positionBetrag({ menge: 0.1 + 0.2, einzelpreis_cent: 1000 })).toBe(300);
  });
  it('Cent müssen Ganzzahlen sein', () => {
    expect(() => positionBetrag({ menge: 1, einzelpreis_cent: 1.5 })).toThrow();
  });
  it('Summe des Testbelegs', () => {
    expect(belegSumme(rechnung())).toBe(13500 + 1800 + 998);
  });
  it('Menge deutsch formatiert', () => {
    expect(mengeText(2.5)).toBe('2,5');
    expect(mengeText(1000)).toBe('1.000');
    expect(mengeText(-1)).toBe('−1');
  });
});

describe('Anzeige', () => {
  it('Datum und Leistungszeitraum', () => {
    expect(datumText('2026-03-07')).toBe('07.03.2026');
    expect(datumText(null)).toBe('');
    const d = rechnung();
    expect(leistungLabel(d)).toBe('Leistungszeitraum');
    expect(leistungText(d)).toBe('12.10.–18.10.2026');
    expect(leistungLabel({ leistung_von: '2026-10-18', leistung_bis: null })).toBe('Leistungsdatum');
  });
  it('Quittung ohne Kunde ⇒ Barverkauf', () => {
    const q = { ...quittung(), kunde: null };
    expect(empfaenger(q).anzeige).toBe('Barverkauf');
    expect(empfaenger(q).name).toBe('');
  });
  it('Entwurf = ohne Nummer und nicht storniert', () => {
    expect(istEntwurf(rechnung())).toBe(true);
    expect(istEntwurf({ nummer: 'RE-2026-0001', storniert: false })).toBe(false);
  });
});

describe('Platzhalter', () => {
  it('zerlegen erkennt nur bekannte Namen', () => {
    expect(zerlegen('Hallo {kunde}, {unbekannt}!')).toEqual([
      { art: 'text', text: 'Hallo ' },
      { art: 'platzhalter', name: 'kunde' },
      { art: 'text', text: ', ' },
      { art: 'text', text: '{unbekannt}' },
      { art: 'text', text: '!' },
    ]);
  });
  it('ersetzen: Werte einsetzen, leere Nummer ⇒ „Entwurf“', () => {
    const w = platzhalterWerte(rechnung());
    expect(ersetzen('{art} {nr}', w)).toBe('Rechnung Entwurf');
    expect(ersetzen('{kunde} · {summe}', w)).toBe('Müller & Söhne 100% · 162,98 €');
    expect(ersetzen('Mit freundlichen Grüßen\n{inhaber}', w)).toBe('Mit freundlichen Grüßen\nMax Mustermann');
    expect(ersetzen('{zahlungsziel} Tage', w)).toBe('14 Tage');
    // ohne Nummer ausgestellt: kein „Entwurf“, die Nummer bleibt leer
    expect(ersetzen('{art} {nr}', platzhalterWerte({ ...rechnung(), nummer: '' }), false)).toBe('Rechnung');
  });
  it('ersetzen: leere Werte am Rand hinterlassen keine Leerzeilen', () => {
    const w = { ...platzhalterWerte(rechnung()), einleitung: '' };
    expect(ersetzen('Guten Tag,\n{einleitung}', w)).toBe('Guten Tag,');
  });
});

describe('Bausteine', () => {
  it('Katalog vollständig, Typen eindeutig', () => {
    expect(new Set(BAUSTEIN_TYPEN).size).toBe(BAUSTEIN_TYPEN.length);
    for (const t of BAUSTEIN_TYPEN) expect(BAUSTEINE[t].name).toBeTruthy();
  });
  it('Standardwerte greifen, eigene Werte gewinnen', () => {
    const b = aufloesen({ typ: 'summe' });
    expect(b.text('label')).toBe('Gesamtbetrag');
    expect(aufloesen({ typ: 'summe', label: 'Summe' }).text('label')).toBe('Summe');
    expect(aufloesen({ typ: 'fusszeile' }).an('bank')).toBe(true);
    expect(aufloesen({ typ: 'fusszeile', bank: false }).an('bank')).toBe(false);
  });
  it('ausgeblendete Bausteine fallen weg, Index bleibt', () => {
    const s = sichtbare([{ typ: 'titel' }, { typ: 'betreff', aus: true }, { typ: 'gruss' }]);
    expect(s.map((x) => [x.index, x.b.typ])).toEqual([
      [0, 'titel'],
      [2, 'gruss'],
    ]);
  });
  it('nurErlaubte entfernt Fremdes, Standardvorlagen sind schon passend', () => {
    expect(nurErlaubte([{ typ: 'titel' }, { typ: 'zahlung' }, { typ: 'quittung_felder' }], 'quittung').map((b) => b.typ)).toEqual(['titel', 'quittung_felder']);
    for (const art of BELEGARTEN) expect(nurErlaubte(standardVorlage(art), art)).toEqual(standardVorlage(art));
  });
  it('bausteineAusJson verwirft Unbekanntes', () => {
    const json = JSON.stringify([{ typ: 'titel', text: 'X', zahl: 3 }, { typ: 'gibtsnicht' }, null, 'x', { typ: 'gruss', aus: true }]);
    expect(bausteineAusJson(json)).toEqual([{ typ: 'titel', text: 'X' }, { typ: 'gruss', aus: true }]);
    expect(bausteineAusJson('kein json')).toEqual([]);
    expect(bausteineAusJson({})).toEqual([]);
  });
});

describe('Standardvorlagen (im Code)', () => {
  const alle = () => BELEGARTEN.flatMap((art) => STANDARD_VORLAGEN[art].map((d) => ({ art, d })));
  it('für jede Belegart, Format passend', () => {
    for (const art of BELEGARTEN) expect(STANDARD_VORLAGEN[art].length).toBeGreaterThan(0);
    expect(ARTEN.rechnung.format).toBe('a4');
    expect(ARTEN.angebot.format).toBe('a4');
    expect(ARTEN.quittung.format).toBe('a5q');
    expect(ARTEN.eigenbeleg.format).toBe('a5q');
  });
  it('jede Art hat „Klassisch“ zuerst, die Quittung auch „Formular“; Schlüssel je Art eindeutig', () => {
    for (const art of BELEGARTEN) {
      expect(designsFuer(art)[0]).toMatchObject({ schluessel: 'klassisch', name: 'Klassisch' });
      const keys = designsFuer(art).map((d) => d.schluessel);
      expect(new Set(keys).size).toBe(keys.length);
    }
    expect(designsFuer('quittung').map((d) => [d.schluessel, d.name])).toEqual([
      ['klassisch', 'Klassisch'],
      ['formular', 'Formular'],
    ]);
    for (const { d } of alle()) expect(d.beschreibung.trim()).not.toBe('');
  });
  it('unbekannte Designs fallen auf „Klassisch“ zurück', () => {
    expect(standardVorlage('quittung', 'gibtsnicht')).toEqual(standardVorlage('quittung'));
    expect(standardVorlage('rechnung', 'formular')).toEqual(standardVorlage('rechnung', 'klassisch'));
    expect(designFuer('quittung', 'formular').name).toBe('Formular');
    expect(designFuer('angebot', 'formular').schluessel).toBe('klassisch');
    expect(designSchluessel('quittung', 'formular')).toBe('formular');
    expect(designSchluessel('rechnung', 'formular')).toBe('klassisch');
    expect(designSchluessel('quittung', undefined)).toBe('klassisch');
    expect(designSchluessel('quittung', 7)).toBe('klassisch');
    expect(istDesign('quittung', 'formular')).toBe(true);
    expect(istDesign('eigenbeleg', 'formular')).toBe(false);
  });
  it('nur Bausteine, die zur Belegart passen', () => {
    for (const { art, d } of alle()) for (const b of d.bausteine) expect(BAUSTEINE[b.typ].arten, `${art}/${d.schluessel}/${b.typ}`).toContain(art);
  });
  it('Rechnung und Quittung drucken den § 19-Hinweis, die Quittung den Inhaber', () => {
    for (const d of [...STANDARD_VORLAGEN.rechnung, ...STANDARD_VORLAGEN.quittung]) expect(d.bausteine.some((b) => b.typ === 'steuerhinweis')).toBe(true);
    // Absenderzeile (Klassisch) bzw. Untertitel des Firmenkopfs (Formular), mit Standardwerten des Bausteins
    const druckt = (b: Baustein) => aufloesen(b).texte().some((t) => t.includes('{inhaber}'));
    for (const d of STANDARD_VORLAGEN.quittung) expect(d.bausteine.some(druckt), d.schluessel).toBe(true);
  });
  it('standardVorlage liefert eine Kopie', () => {
    const v = standardVorlage('rechnung');
    v[0].claim = 'geändert';
    v.pop();
    expect(STANDARD_VORLAGEN.rechnung[0].bausteine[0].claim).toBe('{inhaber}');
    expect(standardVorlage('rechnung')).toHaveLength(STANDARD_VORLAGEN.rechnung[0].bausteine.length);
    const f = standardVorlage('quittung', 'formular');
    f[0].linie = 'durchgezogen';
    expect(designFuer('quittung', 'formular').bausteine[0].linie).toBeUndefined();
  });
  it('Nummernkreise RE/QU/AN/EB', () => {
    expect([ARTEN.rechnung.prefix, ARTEN.quittung.prefix, ARTEN.angebot.prefix, ARTEN.eigenbeleg.prefix]).toEqual(['RE', 'QU', 'AN', 'EB']);
  });
});

describe('Testbeleg', () => {
  it('Entwurf ohne Nummer, Kunde Müller & Söhne 100%', () => {
    const d = rechnung();
    expect(d.nummer).toBeNull();
    expect(d.kunde?.name).toBe('Müller & Söhne 100%');
    expect(d.faellig_am).toBe('2026-11-01');
  });
  it('eigene Firmendaten nur, wenn ausgefüllt', () => {
    const leer = Object.fromEntries(Object.keys(BEISPIEL_FIRMA).map((k) => [k, ''])) as typeof BEISPIEL_FIRMA;
    expect(firmaOderBeispiel(leer)).toBe(BEISPIEL_FIRMA);
    expect(firmaOderBeispiel(null)).toBe(BEISPIEL_FIRMA);
    const eigen = { ...leer, name: 'Meine Firma' };
    expect(firmaOderBeispiel(eigen)).toBe(eigen);
  });
});

describe('Akzentfarbe fürs PDF', () => {
  it('86 % Akzent mit Schwarz in OKLab, Hex groß ohne #', () => {
    const h = belegAkzent('#6366f1');
    expect(h).toMatch(/^[0-9A-F]{6}$/);
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    // dunkler als das Original, Blau bleibt dominant
    expect(r).toBeLessThan(0x63);
    expect(g).toBeLessThan(0x66);
    expect(b).toBeLessThan(0xf1);
    expect(b).toBeGreaterThan(r);
  });
  it('Weiß bleibt grau, Schwarz bleibt schwarz, Ungültiges ⇒ Standard', () => {
    const w = belegAkzent('#ffffff');
    expect(w.slice(0, 2)).toBe(w.slice(2, 4));
    expect(belegAkzent('#000000')).toBe('000000');
    expect(belegAkzent('rot')).toBe(belegAkzent('#6366f1'));
  });
});

describe('Beispielbeleg der Vorlagen-Seite', () => {
  it('Standardvorlagen erfüllen mit Beispieldaten alle Pflichtangaben', () => {
    for (const art of BELEGARTEN) {
      const doc = beispielbeleg(art, BEISPIEL_FIRMA, 'klein', '2026-10-22');
      expect(doc.art).toBe(art);
      expect(doc.nummer).toBeNull();
      expect(pflichtOk(pflichtCheck(doc, standardVorlage(art)))).toBe(true);
    }
  });
  it('ohne „Steuerhinweis (§ 19)“ wird es sofort rot', () => {
    const doc = beispielbeleg('rechnung', BEISPIEL_FIRMA, 'klein', '2026-10-22');
    const ohne = standardVorlage('rechnung').filter((b) => b.typ !== 'steuerhinweis');
    const fehlt = pflichtCheck(doc, ohne).filter((p) => !p.ok);
    expect(fehlt.map((p) => p.label)).toEqual(['Entgelt und § 19-Hinweis']);
    expect(fehlt[0].hint).toBe('Baustein „Steuerhinweis (§ 19)“ fehlt');
    // ausgeblendet zählt wie entfernt
    const aus = standardVorlage('rechnung').map((b) => (b.typ === 'steuerhinweis' ? { ...b, aus: true } : b));
    expect(pflichtOk(pflichtCheck(doc, aus))).toBe(false);
  });
  it('Fälligkeit: Rechnung 14 Tage, Angebot 30 Tage gültig', () => {
    expect(beispielbeleg('rechnung', BEISPIEL_FIRMA, 'klein', '2026-10-22').faellig_am).toBe('2026-11-05');
    expect(beispielbeleg('angebot', BEISPIEL_FIRMA, 'klein', '2026-10-22').faellig_am).toBe('2026-11-21');
  });
});

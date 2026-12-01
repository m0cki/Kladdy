import { describe, expect, it } from 'vitest';
import {
  ABSCHNITTE,
  ABSCHNITT_TYPEN,
  GUELTIG_TEXT,
  PFLICHT_ABSCHNITTE,
  ZAHLUNG_TEXT,
  abschnittErlaubt,
  ausBausteinen,
  druckBausteine,
  istPflichtAbschnitt,
  normalisieren,
  standardAbschnitte,
  standardVorlageNeu,
  vorlageAusJson,
  vorlagePruefen,
  type Abschnitt,
  type AbschnittTyp,
  type BelegVorlage,
} from './abschnitte';
import { BAUSTEINE, BAUSTEIN_TYPEN, DATENSCHUTZ_TEXT, bausteineAusJson, standardWerte, type Baustein, type BausteinTyp } from './bausteine';
import { BEISPIEL_FIRMA, beispielbeleg } from './beispiel';
import { BELEGARTEN, type Belegart } from './dokument';
import { pflichtCheck, type Pflichtangabe } from './pflicht';
import { STANDARD_VORLAGEN, designsFuer, standardVorlage } from './standard';

/** Alle Pflichtangaben erfüllt? */
const pflichtOk = (liste: readonly Pflichtangabe[]): boolean => liste.every((p) => p.ok);

const HEUTE = '2026-11-30';
const typen = (l: readonly Abschnitt[]) => l.map((a) => a.typ);
const an = (l: readonly Abschnitt[]) => l.filter((a) => a.an).map((a) => a.typ);
const finde = (v: BelegVorlage, typ: AbschnittTyp) => v.abschnitte.find((a) => a.typ === typ);

/** Gültige Form: jeder erlaubte Typ (außer Freitext) genau einmal, Pflicht an, nichts Unerlaubtes. */
function gueltig(art: Belegart, v: BelegVorlage): void {
  expect(vorlagePruefen(art, v)).toBeNull();
  for (const t of ABSCHNITT_TYPEN) {
    const n = v.abschnitte.filter((a) => a.typ === t).length;
    if (!abschnittErlaubt(art, t)) expect(n, `${art}/${t} nicht erlaubt`).toBe(0);
    else if (!ABSCHNITTE[t].mehrfach) expect(n, `${art}/${t} genau einmal`).toBe(1);
  }
  for (const t of PFLICHT_ABSCHNITTE[art]) expect(finde(v, t)?.an, `${art}/${t} Pflicht`).toBe(true);
  for (const a of v.abschnitte) {
    expect(typeof a.text === 'string').toBe(ABSCHNITTE[a.typ].text);
    expect(a.girocode !== undefined).toBe(a.typ === 'zahlung');
  }
}

describe('Standard je Art und Design', () => {
  it('jede Art und jedes Design ist gültig', () => {
    for (const art of BELEGARTEN)
      for (const d of designsFuer(art)) {
        const v = standardVorlageNeu(art, d.schluessel);
        expect(v.design).toBe(d.schluessel);
        gueltig(art, v);
      }
  });
  it('unbekanntes Design ⇒ klassisch', () => {
    expect(standardVorlageNeu('rechnung', 'formular').design).toBe('klassisch');
    expect(standardVorlageNeu('quittung', 'gibtsnicht').design).toBe('klassisch');
  });
  it('Inhalte wie die bisherigen Standardvorlagen', () => {
    expect(an(standardAbschnitte('rechnung'))).toEqual(['betreff', 'einleitung', 'positionen', 'summe', 'zahlung', 'schlusstext', 'gruss']);
    expect(an(standardAbschnitte('angebot'))).toEqual(['betreff', 'einleitung', 'positionen', 'summe', 'freitext', 'schlusstext', 'gruss']);
    expect(standardAbschnitte('angebot').find((a) => a.typ === 'freitext')?.text).toBe(GUELTIG_TEXT);
    expect(an(standardAbschnitte('quittung'))).toEqual(['quittungsangaben', 'betrag_in_worten', 'schlusstext', 'unterschrift']);
    expect(an(standardAbschnitte('quittung', 'formular'))).toEqual(['quittungsangaben', 'schlusstext', 'unterschrift']);
    expect(an(standardAbschnitte('eigenbeleg'))).toEqual(['eigenbelegangaben', 'betrag_in_worten', 'unterschrift']);
    expect(standardAbschnitte('rechnung').find((a) => a.typ === 'zahlung')).toEqual({ typ: 'zahlung', an: true, text: ZAHLUNG_TEXT, girocode: true });
    expect(standardAbschnitte('rechnung').find((a) => a.typ === 'einleitung')?.text).toBe('Guten Tag,\n{einleitung}');
    expect(standardAbschnitte('rechnung').find((a) => a.typ === 'datenschutz')?.text).toBe(DATENSCHUTZ_TEXT);
  });
  it('Logo: A4 an, A5 aus', () => {
    expect(standardVorlageNeu('rechnung').gestaltung).toEqual({ akzent: null, logo: true, fusszeile: '' });
    expect(standardVorlageNeu('quittung').gestaltung.logo).toBe(false);
  });
  it('neue Objekte, keine geteilten', () => {
    const a = standardAbschnitte('rechnung');
    a[0].text = 'x';
    expect(standardAbschnitte('rechnung')[0].text).toBe('{betreff}');
  });
});

describe('Pflichtabschnitte', () => {
  it('je Art festgelegt', () => {
    expect(PFLICHT_ABSCHNITTE).toEqual({
      rechnung: ['positionen', 'summe'],
      angebot: ['positionen', 'summe'],
      quittung: ['quittungsangaben'],
      eigenbeleg: ['eigenbelegangaben', 'unterschrift'],
    });
    expect(istPflichtAbschnitt('quittung', 'positionen')).toBe(false);
  });
  it('ausgeschaltet ⇒ normalisieren schaltet wieder an, Prüfung meldet es', () => {
    const v = standardVorlageNeu('rechnung');
    const aus = { ...v, abschnitte: v.abschnitte.map((a) => (a.typ === 'summe' ? { ...a, an: false } : a)) };
    expect(vorlagePruefen('rechnung', aus)).toMatch(/Pflicht/);
    expect(finde({ ...v, abschnitte: normalisieren('rechnung', aus.abschnitte) }, 'summe')?.an).toBe(true);
  });
  it('fehlt ⇒ ergänzt und eingeschaltet, an der Standardstelle', () => {
    const l = normalisieren('rechnung', [{ typ: 'betreff', an: true }, { typ: 'gruss', an: true }]);
    expect(an(l)).toEqual(['betreff', 'positionen', 'summe', 'gruss']);
    expect(typen(l)).toEqual(['betreff', 'einleitung', 'positionen', 'summe', 'betrag_in_worten', 'zahlung', 'schlusstext', 'gruss', 'unterschrift', 'datenschutz']);
  });
});

describe('normalisieren', () => {
  it('Unbekanntes und Unerlaubtes fällt weg', () => {
    const l = normalisieren('quittung', [{ typ: 'zahlung' as AbschnittTyp, an: true }, { typ: 'gibtsnicht' as AbschnittTyp, an: true }, { typ: 'eigenbelegangaben', an: true }]);
    expect(l.some((a) => a.typ === 'zahlung' || a.typ === 'eigenbelegangaben')).toBe(false);
    expect(normalisieren('eigenbeleg', [{ typ: 'datenschutz', an: true }]).some((a) => a.typ === 'datenschutz')).toBe(false);
  });
  it('doppelt: erste Stelle, an wenn einer an, Text vom eingeschalteten', () => {
    const l = normalisieren('rechnung', [
      { typ: 'gruss', an: false, text: 'A' },
      { typ: 'positionen', an: true },
      { typ: 'gruss', an: true, text: 'B' },
      { typ: 'gruss', an: true, text: 'C' },
    ]);
    const g = l.filter((a) => a.typ === 'gruss');
    expect(g).toEqual([{ typ: 'gruss', an: true, text: 'B' }]);
    expect(typen(l).indexOf('gruss')).toBeLessThan(typen(l).indexOf('positionen'));
  });
  it('Freitexte dürfen mehrfach, Reihenfolge bleibt', () => {
    const l = normalisieren('rechnung', [
      { typ: 'freitext', an: true, text: 'eins' },
      { typ: 'positionen', an: true },
      { typ: 'freitext', an: false, text: 'zwei' },
      { typ: 'freitext', an: true, text: '' },
    ]);
    expect(l.filter((a) => a.typ === 'freitext').map((a) => [a.text, a.an])).toEqual([
      ['eins', true],
      ['zwei', false],
      ['', true],
    ]);
  });
  it('fehlender Text ⇒ Standardtext, leerer Text bleibt leer; GiroCode nur bei Zahlung', () => {
    const l = normalisieren('rechnung', [{ typ: 'gruss', an: true }, { typ: 'schlusstext', an: true, text: '' }, { typ: 'positionen', an: true, girocode: true, text: 'x' }]);
    expect(finde({ abschnitte: l } as BelegVorlage, 'gruss')?.text).toBe('Mit freundlichen Grüßen\n{inhaber}');
    expect(finde({ abschnitte: l } as BelegVorlage, 'schlusstext')?.text).toBe('');
    expect(finde({ abschnitte: l } as BelegVorlage, 'positionen')).toEqual({ typ: 'positionen', an: true });
    expect(finde({ abschnitte: l } as BelegVorlage, 'zahlung')?.girocode).toBe(true);
  });
  it('Eingabe bleibt unverändert', () => {
    const roh: Abschnitt[] = [{ typ: 'summe', an: false }];
    normalisieren('rechnung', roh);
    expect(roh).toEqual([{ typ: 'summe', an: false }]);
  });
});

describe('vorlageAusJson', () => {
  it('liest, was gespeichert wurde', () => {
    const v = standardVorlageNeu('rechnung');
    v.gestaltung = { akzent: '#1F5C4A', logo: false, fusszeile: 'Danke!' };
    v.abschnitte = [...v.abschnitte.slice(2), ...v.abschnitte.slice(0, 2)];
    const gelesen = vorlageAusJson('rechnung', JSON.stringify(v));
    expect(gelesen?.gestaltung).toEqual({ akzent: '#1f5c4a', logo: false, fusszeile: 'Danke!' });
    expect(typen(gelesen!.abschnitte)).toEqual(typen(v.abschnitte));
  });
  it('kaputt ⇒ null, nie ein Fehler', () => {
    expect(vorlageAusJson('rechnung', '{')).toBeNull();
    expect(vorlageAusJson('rechnung', null)).toBeNull();
    expect(vorlageAusJson('rechnung', '[]')).toBeNull();
    expect(vorlageAusJson('rechnung', '{"design":"klassisch"}')).toBeNull();
  });
  it('Unsinn in den Feldern ⇒ Standardwerte', () => {
    const v = vorlageAusJson('quittung', { design: 'zirkus', gestaltung: { akzent: 'rot', logo: 'ja', fusszeile: 7 }, abschnitte: [null, 5, { typ: 'gruss', an: 'x', text: 3 }] });
    expect(v?.design).toBe('klassisch');
    expect(v?.gestaltung).toEqual({ akzent: null, logo: false, fusszeile: '' });
    expect(finde(v!, 'gruss')).toEqual({ typ: 'gruss', an: true, text: 'Mit freundlichen Grüßen\n{inhaber}' });
    gueltig('quittung', v!);
  });
});

describe('vorlagePruefen', () => {
  it('Grenzen', () => {
    const v = standardVorlageNeu('rechnung');
    expect(vorlagePruefen('rechnung', { ...v, gestaltung: { ...v.gestaltung, akzent: 'blau' } })).toMatch(/Akzentfarbe/);
    expect(vorlagePruefen('rechnung', { ...v, gestaltung: { ...v.gestaltung, fusszeile: 'x'.repeat(301) } })).toMatch(/Fußzeile/);
    expect(vorlagePruefen('rechnung', { ...v, abschnitte: [...v.abschnitte, { typ: 'gruss', an: true, text: '' }] })).toMatch(/mehrfach/);
    expect(vorlagePruefen('rechnung', { ...v, abschnitte: [...v.abschnitte, { typ: 'freitext', an: true, text: 'x'.repeat(5001) }] })).toMatch(/länger/);
    const viele = Array.from({ length: 21 }, (): Abschnitt => ({ typ: 'freitext', an: true, text: '' }));
    expect(vorlagePruefen('rechnung', { ...v, abschnitte: [...v.abschnitte, ...viele] })).toMatch(/Freitexte/);
    expect(vorlagePruefen('quittung', { ...standardVorlageNeu('quittung'), abschnitte: [...standardAbschnitte('quittung'), { typ: 'zahlung', an: true, text: '', girocode: true }] })).toMatch(/gibt es hier nicht/);
  });
});

/* ---------- Übersetzung alter Vorlagen ---------- */

describe('ausBausteinen: mitgelieferte Designs ergeben die neuen Standards', () => {
  for (const art of BELEGARTEN)
    for (const d of STANDARD_VORLAGEN[art])
      it(`${art}/${d.schluessel}`, () => {
        const v = ausBausteinen(art, standardVorlage(art, d.schluessel));
        expect(v).toEqual(standardVorlageNeu(art, d.schluessel));
      });
});

describe('ausBausteinen: jeder alte Baustein', () => {
  /** Zuordnung je Baustein-Typ: Abschnitt, Design oder entfällt. Fehlt ein Typ hier, schlägt der Test fehl. */
  const ZIEL: Record<BausteinTyp, AbschnittTyp | 'design' | 'entfaellt'> = {
    kopf: 'design',
    firmenblock: 'design',
    absenderzeile: 'design',
    anschrift_meta: 'design',
    titel: 'design',
    betreff: 'betreff',
    text: 'freitext',
    positionen: 'positionen',
    summe: 'summe',
    betrag_worte: 'betrag_in_worten',
    steuerhinweis: 'design',
    zahlung: 'zahlung',
    quittung_felder: 'quittungsangaben',
    eigenbeleg_felder: 'eigenbelegangaben',
    gruss: 'gruss',
    unterschrift: 'unterschrift',
    trennlinie: 'entfaellt',
    abstand: 'entfaellt',
    fusszeile: 'design',
    datenschutz: 'datenschutz',
    rahmen: 'design',
  };
  it('der Katalog ist vollständig abgedeckt', () => {
    expect(Object.keys(ZIEL).sort()).toEqual([...BAUSTEIN_TYPEN].sort());
  });
  for (const typ of BAUSTEIN_TYPEN)
    for (const art of BELEGARTEN) {
      if (!BAUSTEINE[typ].arten.includes(art)) continue;
      for (const aus of [false, true])
        it(`${typ} auf ${art}${aus ? ' (ausgeblendet)' : ''}`, () => {
          // Baustein mit allen Einstellungen auf Nicht-Standard-Werte (Texte geändert, Schalter umgelegt)
          const b: Baustein = { typ, ...(aus ? { aus: true } : {}) };
          for (const f of BAUSTEINE[typ].felder) {
            if (f.typ === 'toggle') b[f.key] = !f.default;
            else if (f.typ === 'select') b[f.key] = f.optionen?.find(([k]) => k !== f.default)?.[0] ?? (f.default as string);
            else b[f.key] = `Eigener Text ${f.key} {kunde}`;
          }
          const v = ausBausteinen(art, [b]);
          gueltig(art, v);
          const ziel = ZIEL[typ];
          if (ziel === 'design' || ziel === 'entfaellt') {
            // alles andere als vorher: nur ergänzte Abschnitte
            expect(v.abschnitte).toEqual(normalisieren(art, []));
            return;
          }
          if (!abschnittErlaubt(art, ziel)) {
            expect(v.abschnitte.some((a) => a.typ === ziel)).toBe(false);
            return;
          }
          const a = v.abschnitte.find((x) => x.typ === ziel)!;
          expect(a.an).toBe(istPflichtAbschnitt(art, ziel) || !aus);
          if (ABSCHNITTE[ziel].text) expect(a.text).toBe(`Eigener Text text {kunde}`);
          if (ziel === 'zahlung') expect(a.girocode).toBe(false); // qr umgelegt
          if (typ === 'quittung_felder' || typ === 'eigenbeleg_felder') {
            // „Betrag in Worten“ (worte umgelegt ⇒ aus) direkt dahinter
            const i = v.abschnitte.indexOf(a);
            expect(v.abschnitte[i + 1]).toEqual({ typ: 'betrag_in_worten', an: false });
          }
        });
    }
});

describe('ausBausteinen: Texte, Reihenfolge, Schalter', () => {
  it('Freitexte: erster mit {einleitung} ⇒ Einleitung, erster mit {schlusstext} ⇒ Schlusstext, Rest Freitext', () => {
    const v = ausBausteinen('rechnung', [
      { typ: 'text', text: '<b>Hallo</b> {kunde},' },
      { typ: 'text', text: 'Guten Tag,\n{einleitung}' },
      { typ: 'positionen' },
      { typ: 'text', text: 'Noch mehr {einleitung}', aus: true },
      { typ: 'summe' },
      { typ: 'text', text: '{schlusstext}' },
      { typ: 'text', text: '' },
      { typ: 'text', text: 'Zweiter {schlusstext}' },
    ]);
    const l = v.abschnitte.filter((a) => ['freitext', 'einleitung', 'schlusstext'].includes(a.typ));
    expect(l).toEqual([
      { typ: 'freitext', an: true, text: '<b>Hallo</b> {kunde},' },
      { typ: 'einleitung', an: true, text: 'Guten Tag,\n{einleitung}' },
      { typ: 'freitext', an: false, text: 'Noch mehr {einleitung}' },
      { typ: 'schlusstext', an: true, text: '{schlusstext}' },
      { typ: 'freitext', an: true, text: '' },
      { typ: 'freitext', an: true, text: 'Zweiter {schlusstext}' },
    ]);
  });
  it('Reihenfolge bleibt (umsortierte Rechnung)', () => {
    const v = ausBausteinen('rechnung', [
      { typ: 'kopf', logo: false },
      { typ: 'gruss', text: 'Bis bald\n{inhaber}' },
      { typ: 'zahlung', qr: false, text: 'Zahlbar sofort.' },
      { typ: 'summe' },
      { typ: 'positionen' },
      { typ: 'betreff', text: 'Betreff: {betreff}' },
      { typ: 'datenschutz', text: 'Daten an {email}' },
    ]);
    expect(an(v.abschnitte)).toEqual(['gruss', 'zahlung', 'summe', 'positionen', 'betreff', 'datenschutz']);
    expect(finde(v, 'zahlung')).toEqual({ typ: 'zahlung', an: true, text: 'Zahlbar sofort.', girocode: false });
    expect(finde(v, 'datenschutz')?.text).toBe('Daten an {email}');
    expect(v.gestaltung.logo).toBe(false);
  });
  it('Logo aus Kopf oder Firmenkopf, nur sichtbar', () => {
    expect(ausBausteinen('rechnung', [{ typ: 'kopf', logo: true }]).gestaltung.logo).toBe(true);
    expect(ausBausteinen('rechnung', [{ typ: 'kopf', logo: true, aus: true }]).gestaltung.logo).toBe(false);
    expect(ausBausteinen('quittung', [{ typ: 'firmenblock', logo: true }]).gestaltung.logo).toBe(true);
    expect(ausBausteinen('quittung', []).gestaltung.logo).toBe(false);
  });
  it('Design Formular nur mit Rahmen und Firmenkopf in Versalien auf der Quittung', () => {
    const fb = (o: Partial<Baustein> = {}): Baustein => ({ typ: 'firmenblock', ...o });
    expect(ausBausteinen('quittung', [{ typ: 'rahmen' }, fb()]).design).toBe('formular');
    expect(ausBausteinen('quittung', [{ typ: 'rahmen', linie: 'durchgezogen' }, fb({ versal: true })]).design).toBe('formular');
    expect(ausBausteinen('quittung', [{ typ: 'rahmen' }, fb({ versal: false })]).design).toBe('klassisch');
    expect(ausBausteinen('quittung', [{ typ: 'rahmen', aus: true }, fb()]).design).toBe('klassisch');
    expect(ausBausteinen('quittung', [{ typ: 'rahmen' }, fb({ aus: true })]).design).toBe('klassisch');
    expect(ausBausteinen('quittung', [fb()]).design).toBe('klassisch');
    expect(ausBausteinen('rechnung', [{ typ: 'rahmen' }, fb()]).design).toBe('klassisch');
    expect(ausBausteinen('eigenbeleg', [{ typ: 'rahmen' }, fb()]).design).toBe('klassisch');
  });
  it('Quittungsangaben: Betrag in Worten wird eigener Abschnitt, ein separater Baustein zählt mit', () => {
    const mit = ausBausteinen('quittung', [{ typ: 'quittung_felder', worte: false }, { typ: 'betrag_worte' }]);
    expect(finde(mit, 'betrag_in_worten')?.an).toBe(true);
    const ohne = ausBausteinen('quittung', [{ typ: 'quittung_felder', worte: false }, { typ: 'betrag_worte', aus: true }]);
    expect(finde(ohne, 'betrag_in_worten')?.an).toBe(false);
    // alle Angaben abgeschaltet oder ausgeblendet: das Design druckt die Pflichtangaben trotzdem
    const leer = ausBausteinen('quittung', [{ typ: 'quittung_felder', aus: true, betrag: false, datum: false, kunde: false, zweck: false }]);
    expect(finde(leer, 'quittungsangaben')?.an).toBe(true);
  });
  it('Zahlung auf dem Angebot entfällt (nur Rechnungen fordern zur Zahlung auf)', () => {
    expect(ausBausteinen('angebot', [{ typ: 'zahlung' }]).abschnitte.some((a) => a.typ === 'zahlung')).toBe(false);
  });
  it('kaputte Einträge aus bloecke_json gehen nicht verloren, sie fallen nur weg', () => {
    const json = JSON.stringify([{ typ: 'zauber' }, { typ: 'gruss', text: 'Ciao' }, 'quatsch', null, { typ: 'positionen', aus: 'ja' }]);
    const v = ausBausteinen('rechnung', bausteineAusJson(json));
    expect(finde(v, 'gruss')?.text).toBe('Ciao');
    gueltig('rechnung', v);
    // unbekannter Typ direkt übergeben
    expect(() => ausBausteinen('rechnung', [{ typ: 'zauber' } as unknown as Baustein])).not.toThrow();
  });
  it('Eingabe bleibt unverändert', () => {
    const b = standardVorlage('rechnung');
    const vorher = JSON.stringify(b);
    ausBausteinen('rechnung', b);
    expect(JSON.stringify(b)).toBe(vorher);
  });
});

/** Realistische alte Vorlagen: alle Designs, jeder Baustein einzeln aus-, umsortiert oder mit geänderten Einstellungen. */
function permutationen(art: Belegart): Baustein[][] {
  const out: Baustein[][] = [];
  for (const d of STANDARD_VORLAGEN[art]) {
    const basis = standardVorlage(art, d.schluessel);
    out.push(basis);
    basis.forEach((_, i) => {
      out.push(basis.map((b, j) => (i === j ? { ...b, aus: true } : b)));
      out.push(basis.filter((_, j) => j !== i));
      const rot = [...basis.slice(i), ...basis.slice(0, i)];
      out.push(rot);
      out.push(basis.map((b, j) => (i === j ? { ...standardWerte(b.typ), ...b, typ: b.typ } : b)));
    });
    // alle erlaubten Bausteine dazu, einmal mit Standardwerten
    out.push([...basis, ...BAUSTEIN_TYPEN.filter((t) => BAUSTEINE[t].arten.includes(art)).map((typ): Baustein => ({ typ }))]);
    out.push([...basis].reverse());
  }
  return out;
}

describe('ausBausteinen: Permutationen realistischer alter Vorlagen', () => {
  for (const art of BELEGARTEN)
    it(`${art}: immer gültig, Reihenfolge der Abschnitte bleibt, Pflichtangaben vollständig`, () => {
      const doc = { ...beispielbeleg(art, BEISPIEL_FIRMA, 'klein', HEUTE), nummer: 'X-1' };
      const liste = permutationen(art);
      expect(liste.length).toBeGreaterThan(15);
      for (const bausteine of liste) {
        const v = ausBausteinen(art, bausteine);
        gueltig(art, v);
        // Abschnitte aus Bausteinen behalten ihre Reihenfolge
        const quelle = bausteine.flatMap((b): AbschnittTyp[] =>
          b.typ === 'betreff' ? ['betreff'] : b.typ === 'positionen' ? ['positionen'] : b.typ === 'summe' ? ['summe'] : b.typ === 'gruss' ? ['gruss'] : b.typ === 'unterschrift' ? ['unterschrift'] : [],
        );
        const ergebnis = v.abschnitte.map((a) => a.typ).filter((t) => quelle.includes(t));
        expect(ergebnis).toEqual([...new Set(quelle)]);
        // Pflichtangaben: das Design druckt sie immer (Firmendaten und Beleg vollständig)
        const p = pflichtCheck(doc, druckBausteine(art, v), { kleinbetrag_cent: 25_000 });
        expect(pflichtOk(p), `${art}: ${JSON.stringify(p.filter((x) => !x.ok))}`).toBe(true);
      }
    });
});

describe('druckBausteine (Abbild des Designs für den Pflichtangaben-Check)', () => {
  it('Standard jeder Art: alle Pflichtangaben gedruckt', () => {
    for (const art of BELEGARTEN)
      for (const d of designsFuer(art)) {
        const doc = { ...beispielbeleg(art, BEISPIEL_FIRMA, 'klein', HEUTE), nummer: 'X-1' };
        expect(pflichtOk(pflichtCheck(doc, druckBausteine(art, standardVorlageNeu(art, d.schluessel)))), `${art}/${d.schluessel}`).toBe(true);
      }
  });
  it('nur eingeschaltete Abschnitte; GiroCode aus dem Abschnitt Zahlung', () => {
    const v = standardVorlageNeu('rechnung');
    const z = druckBausteine('rechnung', v).find((b) => b.typ === 'zahlung');
    expect(z).toEqual({ typ: 'zahlung', text: ZAHLUNG_TEXT, qr: true, bank: true });
    const ohne = { ...v, abschnitte: v.abschnitte.map((a) => (a.typ === 'zahlung' ? { ...a, girocode: false } : a)) };
    expect(druckBausteine('rechnung', ohne).find((b) => b.typ === 'zahlung')).toMatchObject({ qr: false });
    const aus = { ...v, abschnitte: v.abschnitte.map((a) => (a.typ === 'zahlung' ? { ...a, an: false } : a)) };
    expect(druckBausteine('rechnung', aus).some((b) => b.typ === 'zahlung')).toBe(false);
  });
  it('Quittung: Stil nach Design, Betrag in Worten nach Abschnitt', () => {
    const k = druckBausteine('quittung', standardVorlageNeu('quittung')).find((b) => b.typ === 'quittung_felder');
    expect(k).toMatchObject({ stil: 'kacheln', worte: true });
    const f = druckBausteine('quittung', standardVorlageNeu('quittung', 'formular')).find((b) => b.typ === 'quittung_felder');
    expect(f).toMatchObject({ stil: 'formular', worte: false });
  });
  it('Logo der Gestaltung im Kopf bzw. Firmenkopf', () => {
    const v = standardVorlageNeu('rechnung');
    expect(druckBausteine('rechnung', v)[0]).toMatchObject({ typ: 'kopf', logo: true });
    const q = standardVorlageNeu('quittung', 'formular');
    q.gestaltung.logo = true;
    expect(druckBausteine('quittung', q).find((b) => b.typ === 'firmenblock')).toMatchObject({ logo: true });
  });
});

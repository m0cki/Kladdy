import { describe, expect, it } from 'vitest';
import { MAX_FREITEXTE, PFLICHT_ABSCHNITTE, standardAbschnitte, standardVorlageNeu, vorlagePruefen, type BelegVorlage } from './abschnitte';
import { BELEGARTEN } from './dokument';
import {
  abschnittKurz,
  abschnittName,
  designWechseln,
  freitextEntfernen,
  freitextHinzufuegen,
  freitextMoeglich,
  gestaltungSetzen,
  girocodeSetzen,
  gleicheVorlage,
  schalten,
  schieben,
  sperrGrund,
  stelleAusMitten,
  textSetzen,
  umstiegHinweisNoetig,
  uebernommeneVorlagen,
  wiederEinfuegen,
  ziehen,
  ziehenAendert,
  zuruecksetzen,
} from './editor';

const typen = (v: BelegVorlage) => v.abschnitte.map((a) => a.typ);
const R = () => standardVorlageNeu('rechnung');

describe('umsortieren', () => {
  it('↑/↓: tauscht mit dem Nachbarn, am Rand bleibt alles', () => {
    const v = R();
    const r = schieben(v, 1, -1);
    expect(typen(r.vorlage).slice(0, 2)).toEqual(['einleitung', 'betreff']);
    expect(r.index).toBe(0);
    expect(typen(v).slice(0, 2)).toEqual(['betreff', 'einleitung']); // Eingabe unverändert
    expect(schieben(v, 0, -1)).toEqual({ vorlage: v, index: 0 });
    expect(schieben(v, v.abschnitte.length - 1, 1).vorlage).toBe(v);
    expect(schieben(v, 99, 1).vorlage).toBe(v);
  });

  it('Ziehen an eine Einfügestelle; direkt vor/hinter sich selbst ändert nichts', () => {
    const v = R();
    const n = v.abschnitte.length;
    const r = ziehen(v, 0, n);
    expect(typen(r.vorlage)[n - 1]).toBe('betreff');
    expect(r.index).toBe(n - 1);
    const s = ziehen(v, 3, 0);
    expect(typen(s.vorlage)[0]).toBe(typen(v)[3]);
    expect(s.index).toBe(0);
    expect(ziehen(v, 2, 2).vorlage).toBe(v);
    expect(ziehen(v, 2, 3).vorlage).toBe(v);
    expect(ziehenAendert(2, 2)).toBe(false);
    expect(ziehenAendert(2, 3)).toBe(false);
    expect(ziehenAendert(2, 4)).toBe(true);
    expect(ziehenAendert(2, 0)).toBe(true);
  });

  it('Einfügestelle aus den Mitten der Einträge', () => {
    expect(stelleAusMitten([10, 30, 50], 5)).toBe(0);
    expect(stelleAusMitten([10, 30, 50], 31)).toBe(2);
    expect(stelleAusMitten([10, 30, 50], 99)).toBe(3);
  });

  it('Pflichtabschnitte lassen sich verschieben', () => {
    const v = R();
    const i = typen(v).indexOf('positionen');
    expect(typen(schieben(v, i, 1).vorlage)[i + 1]).toBe('positionen');
  });
});

describe('ein- und ausschalten, Sperre', () => {
  it('Pflichtabschnitte bleiben an, alle anderen schalten', () => {
    for (const art of BELEGARTEN) {
      const v = standardVorlageNeu(art);
      v.abschnitte.forEach((a, i) => {
        const aus = schalten(art, v, i, false);
        if (PFLICHT_ABSCHNITTE[art].includes(a.typ)) {
          expect(aus).toBe(v);
          expect(sperrGrund(art, a.typ)).toBeTruthy();
        } else {
          expect(aus.abschnitte[i].an).toBe(false);
          expect(sperrGrund(art, a.typ)).toBeNull();
          expect(schalten(art, aus, i, true).abschnitte[i].an).toBe(true);
        }
      });
    }
  });
  it('Begründung je Art', () => {
    expect(sperrGrund('rechnung', 'positionen')).toMatch(/§ 14/);
    expect(sperrGrund('angebot', 'summe')).toMatch(/kein Angebot/);
    expect(sperrGrund('quittung', 'quittungsangaben')).toMatch(/Quittung/);
    expect(sperrGrund('eigenbeleg', 'unterschrift')).toMatch(/Unterschrift/);
    // Unterschrift ist nur auf dem Eigenbeleg Pflicht
    expect(sperrGrund('quittung', 'unterschrift')).toBeNull();
  });
  it('gleicher Zustand oder ungültiger Index ⇒ dieselbe Vorlage', () => {
    const v = R();
    expect(schalten('rechnung', v, 0, true)).toBe(v);
    expect(schalten('rechnung', v, -1, false)).toBe(v);
  });
});

describe('Texte und GiroCode', () => {
  it('Text nur bei Abschnitten mit Text', () => {
    const v = R();
    const b = typen(v).indexOf('betreff');
    expect(textSetzen(v, b, '<b>Neu</b> {nr}').abschnitte[b].text).toBe('<b>Neu</b> {nr}');
    const p = typen(v).indexOf('positionen');
    expect(textSetzen(v, p, 'x')).toBe(v);
    expect(textSetzen(v, b, v.abschnitte[b].text!)).toBe(v);
  });
  it('GiroCode nur an der Zahlung', () => {
    const v = R();
    const z = typen(v).indexOf('zahlung');
    expect(girocodeSetzen(v, z, false).abschnitte[z].girocode).toBe(false);
    expect(girocodeSetzen(v, 0, false)).toBe(v);
  });
  it('Name und Kurzinfo', () => {
    let v = R();
    v = freitextHinzufuegen('rechnung', v, 0)!.vorlage;
    v = freitextHinzufuegen('rechnung', v, 0)!.vorlage;
    expect(abschnittName(v, 1)).toBe('Freitext 1');
    expect(abschnittName(v, 2)).toBe('Freitext 2');
    expect(abschnittName(R(), 0)).toBe('Betreff');
    expect(abschnittKurz({ typ: 'gruss', an: true, text: '<b>Mit freundlichen Grüßen</b>\n{inhaber}' })).toBe('Mit freundlichen Grüßen · {inhaber}');
    expect(abschnittKurz({ typ: 'freitext', an: true, text: '' })).toBe('Noch kein Text');
    expect(abschnittKurz({ typ: 'positionen', an: true })).toMatch(/Tabelle/);
  });
});

describe('Freitexte', () => {
  it('hinzufügen: hinter dem gewählten, sonst hinter dem letzten eingeschalteten', () => {
    const v = R();
    const r = freitextHinzufuegen('rechnung', v, 2)!;
    expect(r.index).toBe(3);
    expect(r.vorlage.abschnitte[3]).toEqual({ typ: 'freitext', an: true, text: '' });
    const ende = freitextHinzufuegen('rechnung', v)!;
    // Standard-Rechnung: zuletzt eingeschaltet ist die Grußformel, danach Unterschrift und Datenschutz (aus)
    expect(typen(ende.vorlage)[ende.index - 1]).toBe('gruss');
    expect(vorlagePruefen('rechnung', ende.vorlage)).toBeNull();
  });
  it('höchstens MAX_FREITEXTE', () => {
    let v = R();
    for (let i = 0; i < MAX_FREITEXTE; i++) v = freitextHinzufuegen('rechnung', v)!.vorlage;
    expect(freitextMoeglich(v)).toBe(false);
    expect(freitextHinzufuegen('rechnung', v)).toBeNull();
    expect(vorlagePruefen('rechnung', v)).toBeNull();
  });
  it('entfernen nur Freitexte; Rückgängig an dieselbe Stelle', () => {
    const v = freitextHinzufuegen('rechnung', R(), 1)!.vorlage;
    const { vorlage, weg } = freitextEntfernen(v, 2);
    expect(weg?.typ).toBe('freitext');
    expect(typen(vorlage)).toEqual(typen(R()));
    expect(freitextEntfernen(v, 0)).toEqual({ vorlage: v, weg: null });
    expect(wiederEinfuegen(vorlage, 2, weg!).vorlage).toEqual(v);
    expect(wiederEinfuegen(vorlage, 99, weg!).index).toBe(vorlage.abschnitte.length);
  });
});

describe('Design und Gestaltung', () => {
  it('Designwechsel behält Abschnitte, Texte und Gestaltung', () => {
    let v = standardVorlageNeu('quittung');
    v = gestaltungSetzen('quittung', v, { logo: true, fusszeile: 'Danke!' });
    v = freitextHinzufuegen('quittung', v, 0)!.vorlage;
    v = textSetzen(v, 1, 'Mein Text');
    v = schieben(v, 1, 1).vorlage;
    const f = designWechseln('quittung', v, 'formular');
    expect(f.design).toBe('formular');
    expect(f.abschnitte).toEqual(v.abschnitte);
    expect(f.gestaltung).toEqual(v.gestaltung);
    expect(designWechseln('quittung', f, 'formular')).toBe(f);
    // unbekanntes Design bzw. auf der Rechnung kein Formular ⇒ klassisch
    expect(designWechseln('rechnung', R(), 'formular').design).toBe('klassisch');
  });
  it('Gestaltung: Farbe nur #rrggbb (klein), null = App-Farbe', () => {
    const v = R();
    expect(gestaltungSetzen('rechnung', v, { akzent: '#AB12CD' }).gestaltung.akzent).toBe('#ab12cd');
    expect(gestaltungSetzen('rechnung', v, { akzent: 'rot' }).gestaltung.akzent).toBeNull();
    expect(gestaltungSetzen('rechnung', v, { akzent: null })).toBe(v);
    expect(gestaltungSetzen('rechnung', v, { logo: false }).gestaltung.logo).toBe(false);
    expect(gestaltungSetzen('rechnung', v, { fusszeile: 'Hallo' }).gestaltung.fusszeile).toBe('Hallo');
  });
  it('Zurücksetzen: Abschnitte des Designs, Gestaltung bleibt', () => {
    let v = designWechseln('quittung', standardVorlageNeu('quittung'), 'formular');
    v = gestaltungSetzen('quittung', v, { akzent: '#112233', logo: true });
    v = schalten('quittung', v, 0, true);
    v = freitextHinzufuegen('quittung', v)!.vorlage;
    const z = zuruecksetzen('quittung', v);
    expect(z.abschnitte).toEqual(standardAbschnitte('quittung', 'formular'));
    expect(z.gestaltung).toEqual(v.gestaltung);
    expect(z.design).toBe('formular');
  });
  it('gleicheVorlage vergleicht normalisiert', () => {
    const v = R();
    expect(gleicheVorlage('rechnung', v, standardVorlageNeu('rechnung'))).toBe(true);
    expect(gleicheVorlage('rechnung', v, { ...v, abschnitte: v.abschnitte.filter((a) => a.typ !== 'datenschutz') })).toBe(true);
    expect(gleicheVorlage('rechnung', v, schalten('rechnung', v, 0, false))).toBe(false);
  });
});

describe('Hinweis nach dem Umstieg', () => {
  const alt = { archiviert: false };
  const neu = { archiviert: false, modell: R() };
  const weg = { archiviert: true };
  it('nur mit einer nicht entfernten eigenen Vorlage ohne neues Modell, solange nicht weggeklickt', () => {
    expect(umstiegHinweisNoetig([], null)).toBe(false);
    expect(umstiegHinweisNoetig([neu], null)).toBe(false);
    expect(umstiegHinweisNoetig([weg], null)).toBe(false);
    expect(umstiegHinweisNoetig([neu, alt], null)).toBe(true);
    expect(umstiegHinweisNoetig([alt], undefined)).toBe(true);
    expect(umstiegHinweisNoetig([alt], true)).toBe(false);
    // unlesbares Modell (null) zählt wie keins
    expect(umstiegHinweisNoetig([{ archiviert: false, modell: null }], false)).toBe(true);
    expect(uebernommeneVorlagen([neu, alt, weg])).toEqual([alt]);
  });
});

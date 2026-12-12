import { describe, expect, it } from 'vitest';
import {
  listenAdresse,
  listenVorgabe,
  LEERER_FILTER,
  abziehbar,
  anzahlErweitert,
  anzahlText,
  betragAnzeige,
  fehltBeleg,
  filtere,
  formularSchluessel,
  gegenueber,
  heuhaufen,
  geschaefte,
  geschaeftZu,
  kannStornieren,
  kategorieAusText,
  kundeAufloesen,
  kundenLabel,
  listenSummen,
  nurStornierte,
  ohneErweitert,
  markiere,
  nameOhneNummer,
  ohnePositionen,
  privatProzent,
  papierMoeglich,
  pruefeFormular,
  belegNachholbar,
  sperre,
  type BuchungZeile,
  type Formular,
  type KategorieWahl,
  type KundeKurz,
  type PruefKontext,
} from './buchungen';
import { formularPosition } from './buchungspositionen';

const zeile = (z: Partial<BuchungZeile> & { id: number }): BuchungZeile => ({
  nummer: `2026-${String(z.id).padStart(4, '0')}`,
  typ: 'ausgabe',
  zahlungsdatum: '2026-10-01',
  belegdatum: null,
  betrag_cent: 1000,
  privatanteil_prozent: 0,
  kategorie_id: 3,
  kategorie_name: 'Sprit & Fahrzeug',
  kategorie_icon: 'fuel',
  kategorie_farbe: '#0ea5e9',
  kunde_id: null,
  kunde_name: null,
  kunde_nummer: null,
  lieferant: null,
  art: 'zahlung',
  zahlungsart: 'bank',
  belegnummer: null,
  beschreibung: 'Diesel',
  rechnung_id: null,
  rechnung_nummer: null,
  belege_anzahl: 0,
  storniert: 0,
  festgeschrieben: 0,
  papier: 0,
  ...z,
});

const KATS: KategorieWahl[] = [
  { id: 1, name: 'Dienstleistungen', typ: 'einnahme', icon: 'wrench', farbe: '#6366f1', stichworte: 'rasen,hecke,garten', euer_bereich: null, abziehbar_prozent: 100, wareneingang: 0, zaehlt_ku_umsatz: 1 },
  { id: 2, name: 'Produkte & Material', typ: 'ausgabe', icon: 'box', farbe: '#f59e0b', stichworte: 'bauhaus,obi,dünger,erde', euer_bereich: null, abziehbar_prozent: 100, wareneingang: 1, zaehlt_ku_umsatz: 0 },
  { id: 3, name: 'Sprit & Fahrzeug', typ: 'ausgabe', icon: 'fuel', farbe: '#0ea5e9', stichworte: 'tankstelle,aral,diesel', euer_bereich: null, abziehbar_prozent: 100, wareneingang: 0, zaehlt_ku_umsatz: 0 },
];

const KUNDEN: KundeKurz[] = [
  { id: 10, nummer: 'K-0010', name: 'Anna Schmidt', ort: 'Berlin' },
  { id: 11, nummer: 'K-0011', name: 'Anna  schmidt', ort: 'Hamburg' },
  { id: 12, nummer: 'K-0012', name: 'Bernd Müller', ort: null },
];

describe('Regeln', () => {
  it('fehltBeleg: nur Zahlungen ohne Datei und ohne Belegnummer, nicht storniert, ohne eigenen Beleg', () => {
    expect(fehltBeleg(zeile({ id: 1 }))).toBe(true);
    expect(fehltBeleg(zeile({ id: 1, belege_anzahl: 1 }))).toBe(false);
    expect(fehltBeleg(zeile({ id: 1, belegnummer: 'Quittungsblock 17' }))).toBe(false);
    expect(fehltBeleg(zeile({ id: 1, belegnummer: '  ' }))).toBe(true);
    expect(fehltBeleg(zeile({ id: 1, storniert: 1 }))).toBe(false);
    expect(fehltBeleg(zeile({ id: 1, rechnung_id: 4 }))).toBe(false);
    expect(fehltBeleg(zeile({ id: 1, art: 'afa' }))).toBe(false);
  });
  it('fehltBeleg: „Papierbeleg abgeheftet“ zählt wie ein Beleg – Liste (0/1) und Schublade (true/false) gleich', () => {
    expect(fehltBeleg(zeile({ id: 1, papier: 1 }))).toBe(false);
    // Schublade: Formularstand einer neuen Ausgabe ohne Dateien
    const neu = { art: 'zahlung' as const, storniert: 0, belege_anzahl: 0, rechnung_id: null };
    expect(fehltBeleg({ ...neu, belegnummer: '', papier: false })).toBe(true);
    expect(fehltBeleg({ ...neu, belegnummer: '', papier: true })).toBe(false);
    expect(fehltBeleg({ ...neu, belegnummer: 'Bon 4711', papier: false })).toBe(false);
    expect(fehltBeleg({ ...neu, belege_anzahl: 1 })).toBe(false);
    expect(fehltBeleg(neu)).toBe(true);
  });
  it('papierMoeglich: nur echte Ausgaben, nicht storniert, keine Gegenbuchung – auch festgeschrieben', () => {
    expect(papierMoeglich('ausgabe', null)).toBe(true);
    expect(papierMoeglich('einnahme', null)).toBe(false);
    expect(papierMoeglich('ausgabe', zeile({ id: 1, festgeschrieben: 1 }))).toBe(true);
    expect(papierMoeglich('ausgabe', zeile({ id: 1, storniert: 1 }))).toBe(false);
    expect(papierMoeglich('ausgabe', zeile({ id: 1, storno_von_id: 7 }))).toBe(false);
    expect(papierMoeglich('ausgabe', zeile({ id: 1, art: 'afa' }))).toBe(false);
  });
  it('sperre und kannStornieren', () => {
    expect(sperre(zeile({ id: 1 }))).toBeNull();
    expect(sperre(zeile({ id: 1, storniert: 1, rechnung_id: 3 }))).toBe('storniert');
    expect(sperre(zeile({ id: 1, rechnung_id: 3, festgeschrieben: 1 }))).toBe('beleg');
    expect(sperre(zeile({ id: 1, festgeschrieben: 1 }))).toBe('festgeschrieben');
    expect(sperre(zeile({ id: 1, art: 'pauschale' }))).toBe('modul');
    expect(kannStornieren(zeile({ id: 1 }))).toBe(true);
    expect(kannStornieren(zeile({ id: 1, festgeschrieben: 1 }))).toBe(true);
    expect(kannStornieren(zeile({ id: 1, rechnung_id: 2 }))).toBe(false);
    expect(kannStornieren(zeile({ id: 1, storniert: 1 }))).toBe(false);
  });
  it('Betrag mit Vorzeichen und echtem Minus', () => {
    expect(betragAnzeige({ typ: 'einnahme', betrag_cent: 123456 })).toBe('+1.234,56\u00a0€');
    expect(betragAnzeige({ typ: 'ausgabe', betrag_cent: 1250 })).toBe('\u221212,50\u00a0€');
  });
  it('gegenueber: Kunde mit Nummer bzw. Geschäft', () => {
    expect(gegenueber(zeile({ id: 1, typ: 'einnahme', kunde_name: 'Anna', kunde_nummer: 'K-0001' }))).toBe('Anna · K-0001');
    expect(gegenueber(zeile({ id: 1, lieferant: ' Aral ' }))).toBe('Aral');
    expect(gegenueber(zeile({ id: 1, typ: 'einnahme' }))).toBe('');
  });
  it('abziehbar: Privatanteil und Abzugsquote in Cent', () => {
    expect(abziehbar(10000, 30)).toBe(7000);
    expect(abziehbar(1999, 0, 70)).toBe(1399);
    expect(abziehbar(1001, 50)).toBe(500);
  });
});

describe('filtere', () => {
  const alle = [
    zeile({ id: 1, typ: 'einnahme', kategorie_id: 1, kategorie_name: 'Dienstleistungen', beschreibung: 'Rasen mähen', kunde_name: 'Anna Schmidt', kunde_nummer: 'K-0010', zahlungsart: 'bar', betrag_cent: 4500, zahlungsdatum: '2026-10-03' }),
    zeile({ id: 2, beschreibung: 'Diesel', lieferant: 'Aral Tankstelle', betrag_cent: 123456, zahlungsdatum: '2026-10-05' }),
    zeile({ id: 3, kategorie_id: 2, kategorie_name: 'Produkte & Material', beschreibung: 'Dünger', lieferant: 'Bauhaus', belege_anzahl: 1, zahlungsdatum: '2026-10-05' }),
    zeile({ id: 4, beschreibung: 'Storniert', storniert: 1, zahlungsdatum: '2026-10-01' }),
  ];

  it('ohne Filter: alles außer Stornierten, neueste zuerst, am selben Tag höhere ID zuerst', () => {
    const r = filtere(alle, LEERER_FILTER);
    expect(r.zeilen.map((b) => b.id)).toEqual([3, 2, 1]);
    expect(r.tabs).toEqual({ alle: 3, einnahme: 1, ausgabe: 2 });
    expect(r.ohneBeleg).toBe(2);
    expect(r.ausgeblendet).toBe(1);
  });
  it('Stornierte anzeigen: Paar sichtbar, Zähler passend, Summen unverändert', () => {
    const mit = [...alle, zeile({ id: 5, beschreibung: 'Storno zu 4', storno_von_id: 4, zahlungsdatum: '2026-10-02' })];
    const aus = filtere(mit, LEERER_FILTER);
    expect(aus.zeilen.map((b) => b.id)).toEqual([3, 2, 1]);
    expect(aus.ausgeblendet).toBe(2);
    const an = filtere(mit, { ...LEERER_FILTER, stornierte: true });
    expect(an.zeilen.map((b) => b.id)).toEqual([3, 2, 1, 5, 4]);
    expect(an.tabs).toEqual({ alle: 5, einnahme: 1, ausgabe: 4 });
    expect(an.ausgeblendet).toBe(0);
    expect(an.proKategorie.get(3)).toBe(3);
    expect(listenSummen(an.zeilen)).toEqual(listenSummen(aus.zeilen));
    // ausgeblendet zählt nur, was zu den übrigen Filtern passt
    expect(filtere(mit, { ...LEERER_FILTER, typ: 'einnahme' }).ausgeblendet).toBe(0);
    expect(filtere(mit, { ...LEERER_FILTER, q: 'storno zu' }).ausgeblendet).toBe(1);
  });
  it('nurStornierte: leerer Zustand „Nur stornierte Einträge im Zeitraum“', () => {
    expect(nurStornierte([])).toBe(false);
    expect(nurStornierte(alle)).toBe(false);
    expect(nurStornierte(alle.filter((b) => b.storniert))).toBe(true);
  });
  it('Papierbeleg abgeheftet: nicht im Filter/Zähler „ohne Beleg“, per Suche findbar', () => {
    const mit = [...alle, zeile({ id: 5, beschreibung: 'Parkschein', papier: 1, zahlungsdatum: '2026-09-30' })];
    expect(filtere(mit, LEERER_FILTER).ohneBeleg).toBe(2);
    expect(filtere(mit, { ...LEERER_FILTER, ohneBeleg: true }).zeilen.map((b) => b.id)).toEqual([2, 1]);
    expect(filtere(mit, { ...LEERER_FILTER, q: 'papierbeleg' }).zeilen.map((b) => b.id)).toEqual([5]);
  });
  it('Typ-Tab filtert, Zähler an den Tabs bleiben', () => {
    const r = filtere(alle, { ...LEERER_FILTER, typ: 'einnahme' });
    expect(r.zeilen.map((b) => b.id)).toEqual([1]);
    expect(r.tabs.alle).toBe(3);
  });
  it('Suche über Gegenüber, Kundennummer, Kategorie, Betrag (deutsch und mit Punkt), Akzente egal', () => {
    expect(filtere(alle, { ...LEERER_FILTER, q: 'aral' }).zeilen.map((b) => b.id)).toEqual([2]);
    expect(filtere(alle, { ...LEERER_FILTER, q: 'k-0010' }).zeilen.map((b) => b.id)).toEqual([1]);
    expect(filtere(alle, { ...LEERER_FILTER, q: '1.234,56' }).zeilen.map((b) => b.id)).toEqual([2]);
    expect(filtere(alle, { ...LEERER_FILTER, q: '1234.56' }).zeilen.map((b) => b.id)).toEqual([2]);
    expect(filtere(alle, { ...LEERER_FILTER, q: 'dunger' }).zeilen.map((b) => b.id)).toEqual([3]);
    expect(filtere(alle, { ...LEERER_FILTER, q: 'rasen anna' }).zeilen.map((b) => b.id)).toEqual([1]);
    expect(filtere(alle, { ...LEERER_FILTER, q: 'Überweisung bauhaus' }).zeilen.map((b) => b.id)).toEqual([3]);
  });
  it('Kategorie, Zahlungsweg, nur ohne Beleg', () => {
    expect(filtere(alle, { ...LEERER_FILTER, kategorien: [2] }).zeilen.map((b) => b.id)).toEqual([3]);
    expect(filtere(alle, { ...LEERER_FILTER, zahlungsart: 'bar' }).zeilen.map((b) => b.id)).toEqual([1]);
    const ob = filtere(alle, { ...LEERER_FILTER, ohneBeleg: true });
    expect(ob.zeilen.map((b) => b.id)).toEqual([2, 1]);
    expect(ob.ohneBeleg).toBe(2);
  });
  it('Zähler je Kategorie ignorieren den Kategorie-Filter', () => {
    const r = filtere(alle, { ...LEERER_FILTER, kategorien: [2] });
    expect(r.proKategorie.get(3)).toBe(1);
    expect(r.proKategorie.get(2)).toBe(1);
  });
  it('anzahlErweitert / anzahlText', () => {
    expect(anzahlErweitert({ ...LEERER_FILTER, kategorien: [1, 2], ohneBeleg: true, zahlungsart: 'bar' })).toBe(4);
    expect(anzahlErweitert({ ...LEERER_FILTER, stornierte: true })).toBe(1);
    expect(ohneErweitert({ typ: 'ausgabe', q: 'x', kategorien: [1], zahlungsart: 'bar', ohneBeleg: true, stornierte: true })).toEqual({
      ...LEERER_FILTER,
      typ: 'ausgabe',
      q: 'x',
    });
    expect(anzahlText(1)).toBe('1 Eintrag');
    expect(anzahlText(1420)).toBe('1.420 Einträge');
  });
});

describe('kategorieAusText', () => {
  it('über Stichworte, nur Kategorien des Typs, Umlaute egal', () => {
    expect(kategorieAusText('Diesel bei Aral', KATS, 'ausgabe')).toBe(3);
    expect(kategorieAusText('DUENGER', KATS, 'ausgabe')).toBeNull();
    expect(kategorieAusText('Dünger', KATS, 'ausgabe')).toBe(2);
    expect(kategorieAusText('Hecke schneiden', KATS, 'einnahme')).toBe(1);
    expect(kategorieAusText('Hecke schneiden', KATS, 'ausgabe')).toBeNull();
    expect(kategorieAusText('ob', KATS, 'ausgabe')).toBeNull();
  });
});

describe('Kunden', () => {
  it('Label und Name ohne Nummer', () => {
    expect(kundenLabel(KUNDEN[0])).toBe('Anna Schmidt · K-0010');
    expect(nameOhneNummer('Anna Schmidt · K-0010')).toBe('Anna Schmidt');
    expect(nameOhneNummer('Anna Schmidt (K-0010)')).toBe('Anna Schmidt');
  });
  it('gebunden nur über die Nummer', () => {
    expect(kundeAufloesen('Anna Schmidt · K-0011', KUNDEN)).toEqual({ art: 'kunde', kunde: KUNDEN[1] });
    expect(kundeAufloesen('k-0012', KUNDEN)).toEqual({ art: 'kunde', kunde: KUNDEN[2] });
  });
  it('gleicher Name ⇒ nachfragen, auch bei nur einem Treffer', () => {
    const r = kundeAufloesen('anna schmidt', KUNDEN);
    expect(r).toMatchObject({ art: 'wahl', name: 'anna schmidt' });
    expect(r.art === 'wahl' && r.liste.map((k) => k.id)).toEqual([10, 11]);
    expect(kundeAufloesen('Bernd Muller', KUNDEN)).toMatchObject({ art: 'wahl' });
  });
  it('bewusst neu bzw. unbekannt ⇒ neuer Kunde', () => {
    expect(kundeAufloesen('Anna Schmidt', KUNDEN, 'anna schmidt')).toMatchObject({ art: 'neu', name: 'Anna Schmidt' });
    expect(kundeAufloesen('  Clara Neu ', KUNDEN)).toEqual({ art: 'neu', name: 'Clara Neu', namensvettern: [] });
    expect(kundeAufloesen('Clara · K-9999', KUNDEN)).toMatchObject({ art: 'neu', name: 'Clara' });
    expect(kundeAufloesen('   ', KUNDEN)).toEqual({ art: 'leer' });
  });
});

describe('geschaefte', () => {
  const g = geschaefte([
    { lieferant: 'Aral', kategorie_id: 3, n: 4 },
    { lieferant: 'ARAL', kategorie_id: 2, n: 1 },
    { lieferant: 'Bauhaus', kategorie_id: 2, n: 2 },
    { lieferant: '  ', kategorie_id: 2, n: 9 },
  ]);
  it('zusammengefasst, häufigste zuerst, häufigste Kategorie und Schreibweise', () => {
    expect(g).toEqual([
      { name: 'Aral', anzahl: 5, kategorie_id: 3 },
      { name: 'Bauhaus', anzahl: 2, kategorie_id: 2 },
    ]);
    expect(geschaeftZu('aral', g)?.kategorie_id).toBe(3);
    expect(geschaeftZu('', g)).toBeNull();
  });
});

describe('pruefeFormular', () => {
  const ctx: PruefKontext = { kategorien: KATS, kunden: KUNDEN, heute: '2026-10-15', festBis: null };
  const basis: Formular = {
    typ: 'ausgabe',
    betrag: '12,5',
    kategorieId: 3,
    zahlungsdatum: '2026-10-14',
    belegnummer: ' Bon 4711 ',
    beschreibung: ' Diesel ',
    wer: ' Aral ',
    kundeBewusstNeu: null,
    privat: '',
    zahlungsart: 'bar',
  };

  it('Ausgabe ⇒ daten', () => {
    const r = pruefeFormular(basis, ctx);
    expect(r).toEqual({
      ok: true,
      daten: {
        typ: 'ausgabe',
        zahlungsdatum: '2026-10-14',
        belegdatum: null,
        betrag_cent: 1250,
        privatanteil_prozent: 0,
        kategorie_id: 3,
        kunde_id: null,
        neuer_kunde: null,
        lieferant: 'Aral',
        zahlungsart: 'bar',
        belegnummer: 'Bon 4711',
        beschreibung: 'Diesel',
        heute: '2026-10-15',
        papier: false,
        positionen: [],
      },
    });
  });
  it('Positionen: Summe ist der Betrag, leere Beschreibung kommt aus den Positionen', () => {
    const positionen = [formularPosition(' Schrauben ', 1250), formularPosition('Blumenerde', 2400), formularPosition()];
    const r = pruefeFormular({ ...basis, betrag: '', beschreibung: ' ', positionen }, ctx);
    expect(r).toMatchObject({
      ok: true,
      daten: {
        betrag_cent: 3650,
        beschreibung: 'Schrauben und 1 weitere',
        positionen: [
          { text: 'Schrauben', betrag_cent: 1250 },
          { text: 'Blumenerde', betrag_cent: 2400 },
        ],
      },
    });
    // eingetragene Beschreibung bleibt, das Betragsfeld zählt nicht
    const b = pruefeFormular({ ...basis, betrag: '999', positionen }, ctx);
    expect(b).toMatchObject({ ok: true, daten: { betrag_cent: 3650, beschreibung: 'Diesel' } });
    // Fehler stehen am Betrag (dort stehen die Positionen), keine zweite Meldung zur Beschreibung
    const f = pruefeFormular({ ...basis, beschreibung: '', positionen: [formularPosition('Schrauben', 1250), formularPosition('', 100)] }, ctx);
    expect(f).toEqual({ ok: false, fehler: { betrag: 'Position 2: Wofür? Bitte kurz beschreiben.' } });
    expect(pruefeFormular({ ...basis, positionen: [formularPosition('Schrauben', 1250)] }, ctx)).toMatchObject({ ok: false, fehler: { betrag: expect.stringContaining('mindestens zwei') } });
  });
  it('ohnePositionen: für den Beleg zur Buchung', () => {
    const r = pruefeFormular(basis, ctx);
    expect(r.ok && 'positionen' in ohnePositionen(r.daten)).toBe(false);
  });
  it('heuhaufen: Texte der Positionen sind suchbar', () => {
    const z = zeile({ id: 1, positionen: [{ text: 'Blumenerde', betrag_cent: 100 }] });
    expect(heuhaufen(z)).toContain('blumenerde');
  });
  it('Papierbeleg: nur bei Ausgaben', () => {
    const a = pruefeFormular({ ...basis, papier: true }, ctx);
    expect(a.ok && a.daten.papier).toBe(true);
    const e = pruefeFormular({ ...basis, typ: 'einnahme', kategorieId: 1, wer: '', papier: true }, ctx);
    expect(e.ok && e.daten.papier).toBe(false);
  });
  it('„12.50“ und Privatanteil', () => {
    const r = pruefeFormular({ ...basis, betrag: '12.50', privat: '30' }, ctx);
    expect(r.ok && r.daten).toMatchObject({ betrag_cent: 1250, privatanteil_prozent: 30 });
  });
  it('Einnahme: gewählter Kunde ⇒ kunde_id, neuer Name ⇒ neuer_kunde, kein Lieferant, kein Privatanteil', () => {
    const e = { ...basis, typ: 'einnahme' as const, kategorieId: 1, privat: '50' };
    const a = pruefeFormular({ ...e, wer: 'Anna Schmidt · K-0010' }, ctx);
    expect(a.ok && a.daten).toMatchObject({ kunde_id: 10, neuer_kunde: null, lieferant: null, privatanteil_prozent: 0 });
    const b = pruefeFormular({ ...e, wer: 'Clara Neu' }, ctx);
    expect(b.ok && b.daten).toMatchObject({ kunde_id: null, neuer_kunde: 'Clara Neu' });
    const c = pruefeFormular({ ...e, wer: '' }, ctx);
    expect(c.ok && c.daten).toMatchObject({ kunde_id: null, neuer_kunde: null });
  });
  it('gleicher Name ohne Wahl ⇒ Fehler; bewusst neu ⇒ ok', () => {
    const e = { ...basis, typ: 'einnahme' as const, kategorieId: 1, wer: 'Bernd Müller' };
    expect(pruefeFormular(e, ctx)).toEqual({ ok: false, fehler: { wer: 'Bitte wählen, wer gemeint ist.' } });
    const r = pruefeFormular({ ...e, kundeBewusstNeu: 'bernd muller' }, ctx);
    expect(r.ok && r.daten.neuer_kunde).toBe('Bernd Müller');
  });
  it('Fehler je Feld', () => {
    const r = pruefeFormular({ ...basis, betrag: '1,2,3', kategorieId: 1, zahlungsdatum: '', beschreibung: ' ', privat: '120' }, ctx);
    expect(r.ok).toBe(false);
    expect(!r.ok && Object.keys(r.fehler)).toEqual(['betrag', 'kategorie', 'zahlungsdatum', 'beschreibung', 'privat']);
    expect(pruefeFormular({ ...basis, betrag: '' }, ctx)).toMatchObject({ ok: false, fehler: { betrag: 'Bitte einen Betrag eingeben.' } });
    expect(pruefeFormular({ ...basis, betrag: '0' }, ctx).ok).toBe(false);
    expect(pruefeFormular({ ...basis, betrag: '-5' }, ctx).ok).toBe(false);
    expect(pruefeFormular({ ...basis, betrag: '100.000.000' }, ctx).ok).toBe(false);
  });
  it('festgeschriebener Zeitraum', () => {
    const r = pruefeFormular(basis, { ...ctx, festBis: '2026-10-14' });
    expect(r).toMatchObject({ ok: false, fehler: { zahlungsdatum: expect.stringContaining('14.10.2026') } });
    expect(pruefeFormular(basis, { ...ctx, festBis: '2026-10-13' }).ok).toBe(true);
  });
  it('Belegdatum beim Bearbeiten bleibt erhalten', () => {
    const r = pruefeFormular(basis, { ...ctx, belegdatum: '2026-10-10' });
    expect(r.ok && r.daten.belegdatum).toBe('2026-10-10');
  });
  it('privatProzent', () => {
    expect(privatProzent('')).toBe(0);
    expect(privatProzent('100')).toBe(100);
    expect(privatProzent('12,5')).toBeNull();
    expect(privatProzent('101')).toBeNull();
  });
  it('formularSchluessel: Leerzeichen und leerer Privatanteil egal', () => {
    expect(formularSchluessel(basis)).toBe(formularSchluessel({ ...basis, beschreibung: 'Diesel', privat: '0' }));
    expect(formularSchluessel(basis)).not.toBe(formularSchluessel({ ...basis, betrag: '12' }));
    expect(formularSchluessel(basis)).toBe(formularSchluessel({ ...basis, papier: false }));
    expect(formularSchluessel(basis)).not.toBe(formularSchluessel({ ...basis, papier: true }));
  });
  it('formularSchluessel: Positionen zählen, das Betragsfeld daneben nicht, leere Zeilen auch nicht', () => {
    const positionen = [formularPosition('Schrauben', 1250), formularPosition('Erde', 100)];
    const mit = formularSchluessel({ ...basis, positionen });
    expect(mit).not.toBe(formularSchluessel(basis));
    expect(mit).toBe(formularSchluessel({ ...basis, betrag: '1', positionen: [...positionen, formularPosition()] }));
    expect(mit).not.toBe(formularSchluessel({ ...basis, positionen: [positionen[1], positionen[0]] }));
  });
});

describe('markiere', () => {
  it('findet Wörter unabhängig von Groß/klein und Umlauten, verschmilzt Überlappungen', () => {
    expect(markiere('Dünger für Rasen', 'dunger')).toEqual([[0, 6]]);
    expect(markiere('Dünger für Rasen', 'rasen DÜN')).toEqual([[0, 3], [11, 16]]);
    expect(markiere('Aral', 'ar ral')).toEqual([[0, 4]]);
    expect(markiere('Aral', '  ')).toEqual([]);
  });
});

describe('Filter aus der Adresse (Sprung aus der Auswertung)', () => {
  it('Typ, „nur ohne Beleg“ und Zeitraum; übrige Filter leer', () => {
    expect(listenVorgabe(new URLSearchParams('typ=ausgabe&modus=monat&anker=2026-10-01'))).toEqual({
      filter: { ...LEERER_FILTER, typ: 'ausgabe' },
      zeitraum: { modus: 'monat', anker: '2026-10-01' },
    });
    expect(listenVorgabe(new URLSearchParams('ohne-beleg=1'))).toEqual({ filter: { ...LEERER_FILTER, ohneBeleg: true }, zeitraum: null });
  });
  it('nichts Bekanntes ⇒ null, unbekannter Typ ⇒ alle', () => {
    expect(listenVorgabe(new URLSearchParams(''))).toBeNull();
    expect(listenVorgabe(new URLSearchParams('typ=privat'))).toBeNull();
    expect(listenVorgabe(new URLSearchParams('typ=privat&ohne-beleg=1'))?.filter.typ).toBe('alle');
  });
  it('listenAdresse ⇒ listenVorgabe liefert genau diesen Filter', () => {
    const url = listenAdresse({ typ: 'einnahme', ohneBeleg: true, modus: 'quartal', anker: '2026-07-01' });
    expect(url).toBe('/ein-ausgaenge?typ=einnahme&ohne-beleg=1&modus=quartal&anker=2026-07-01');
    const v = listenVorgabe(new URLSearchParams(url.split('?')[1]));
    expect(v).toEqual({ filter: { ...LEERER_FILTER, typ: 'einnahme', ohneBeleg: true }, zeitraum: { modus: 'quartal', anker: '2026-07-01' } });
    expect(listenAdresse({ modus: 'jahr', anker: '2025-01-01' })).toBe('/ein-ausgaenge?modus=jahr&anker=2025-01-01');
  });
});

describe('Beleg nachträglich zu einer Buchung', () => {
  const einnahme = (z: Partial<BuchungZeile> = {}) =>
    zeile({ id: 42, typ: 'einnahme', betrag_cent: 8000, beschreibung: 'Rasen mähen', kunde_id: 7, zahlungsart: 'bar', kategorie_id: 1, zahlungsdatum: '2026-11-03', ...z });

  it('nur Einnahmen ohne eigenen Beleg, nicht storniert, nicht festgeschrieben', () => {
    expect(belegNachholbar(einnahme())).toBe(true);
    expect(belegNachholbar(zeile({ id: 1 }))).toBe(false);
    expect(belegNachholbar(einnahme({ rechnung_id: 3, rechnung_nummer: 'QU-2026-001' }))).toBe(false);
    expect(belegNachholbar(einnahme({ storniert: 1 }))).toBe(false);
    expect(belegNachholbar(einnahme({ storno_von_id: 5 }))).toBe(false);
    expect(belegNachholbar(einnahme({ festgeschrieben: 1 }))).toBe(false);
    expect(belegNachholbar(einnahme({ art: 'pauschale' }))).toBe(false);
  });
});

describe('Summenzeile', () => {
  it('Einnahmen, Ausgaben und Saldo ohne Stornos', () => {
    const z = [
      zeile({ id: 1, typ: 'einnahme', betrag_cent: 10_000 }),
      zeile({ id: 2, typ: 'ausgabe', betrag_cent: 2_500 }),
      zeile({ id: 3, typ: 'ausgabe', betrag_cent: 999, storniert: 1 }),
      zeile({ id: 4, typ: 'einnahme', betrag_cent: 999, storno_von_id: 3 }),
    ];
    expect(listenSummen(z)).toEqual({ einnahmen: 10_000, ausgaben: 2_500, saldo: 7_500 });
    expect(listenSummen([])).toEqual({ einnahmen: 0, ausgaben: 0, saldo: 0 });
  });
});

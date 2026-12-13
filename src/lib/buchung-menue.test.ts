import { describe, expect, it } from 'vitest';
import { buchungMenue, type BuchungMenueEintrag } from './buchung-menue';
import type { BuchungZeile } from './buchungen';

const zeile = (z: Partial<BuchungZeile> = {}): BuchungZeile => ({
  id: 7,
  nummer: '2026-0007',
  typ: 'ausgabe',
  zahlungsdatum: '2026-10-01',
  belegdatum: null,
  betrag_cent: 2_999,
  privatanteil_prozent: 0,
  kategorie_id: 4,
  kategorie_name: 'Telefon & Internet',
  kategorie_icon: null,
  kategorie_farbe: null,
  kunde_id: null,
  kunde_name: null,
  kunde_nummer: null,
  lieferant: 'Telekom',
  art: 'zahlung',
  zahlungsart: 'bank',
  belegnummer: null,
  beschreibung: 'Handyvertrag',
  rechnung_id: null,
  rechnung_nummer: null,
  storno_von_id: null,
  belege_anzahl: 0,
  storniert: 0,
  festgeschrieben: 0,
  papier: 0,
  wiederkehrend_id: null,
  wiederkehrend_name: null,
  ...z,
});

/** Kurzform: Aktionen, „—“ für den Trenner, „i:…“ für die Infozeile */
const kurz = (l: BuchungMenueEintrag[]): string[] => l.map((e) => ('trenner' in e ? '—' : 'info' in e ? `i:${e.info.slice(0, 20)}` : e.aktion));

describe('„⋯“-Menü je Zeile (Ein- & Ausgänge)', () => {
  it('änderbare Ausgabe: Bearbeiten · anhängen · wiederkehrend · — · Stornieren · Löschen', () => {
    const m = buchungMenue(zeile());
    expect(kurz(m)).toEqual(['bearbeiten', 'anhaengen', 'wk-anlegen', '—', 'stornieren', 'loeschen']);
    expect(m.filter((e) => 'neg' in e && e.neg).map((e) => 'label' in e && e.label)).toEqual(['Stornieren …', 'Löschen …']);
  });

  it('Einnahme ohne eigenen Beleg: dazu „Beleg erstellen“', () => {
    expect(kurz(buchungMenue(zeile({ typ: 'einnahme' })))).toEqual(['bearbeiten', 'anhaengen', 'beleg', 'wk-anlegen', '—', 'stornieren', 'loeschen']);
  });

  it('verknüpft: „Verknüpfung lösen“ mit dem Namen statt „anlegen“', () => {
    const m = buchungMenue(zeile({ wiederkehrend_id: 3, wiederkehrend_name: 'Handy' }));
    expect(kurz(m)).toEqual(['bearbeiten', 'anhaengen', 'wk-loesen', '—', 'stornieren', 'loeschen']);
    expect(m.find((e) => 'aktion' in e && e.aktion === 'wk-loesen')).toMatchObject({ label: 'Verknüpfung lösen', sub: expect.stringContaining('„Handy“') });
  });

  it('festgeschrieben: Ansehen, kein Löschen, Infozeile; verknüpft bleibt verknüpft', () => {
    expect(kurz(buchungMenue(zeile({ festgeschrieben: 1 })))).toEqual(['ansehen', 'anhaengen', 'wk-anlegen', '—', 'stornieren', 'i:Der Zeitraum ist fes']);
    expect(kurz(buchungMenue(zeile({ festgeschrieben: 1, wiederkehrend_id: 3 })))).toEqual(['ansehen', 'anhaengen', '—', 'stornieren', 'i:Der Zeitraum ist fes']);
    const anlegen = buchungMenue(zeile({ festgeschrieben: 1 })).find((e) => 'aktion' in e && e.aktion === 'wk-anlegen');
    expect(anlegen).toMatchObject({ sub: expect.stringContaining('Einstellungen') });
  });

  it('zu einem ausgestellten Beleg: kein Stornieren/Löschen hier, Infozeile mit der Nummer', () => {
    const m = buchungMenue(zeile({ typ: 'einnahme', rechnung_id: 5, rechnung_nummer: 'RE-2026-007', festgeschrieben: 1 }));
    expect(kurz(m)).toEqual(['ansehen', 'anhaengen', 'wk-anlegen', '—', 'i:Gehört zu RE-2026-00']);
    const ohneNrListe = buchungMenue(zeile({ typ: 'einnahme', rechnung_id: 5, rechnung_nummer: '' }));
    const ohneNr = ohneNrListe[ohneNrListe.length - 1];
    expect(ohneNr).toEqual({ info: expect.stringMatching(/^Gehört zu einem Beleg ohne Nr\./) });
  });

  it('AfA/Pauschale: nur Ansehen, anhängen und Infozeile', () => {
    expect(kurz(buchungMenue(zeile({ art: 'afa', zahlungsart: null })))).toEqual(['ansehen', 'anhaengen', '—', 'i:Buchung ohne Geldflu']);
  });

  it('storniert: nur „Löschen …“ (Buchung und Storno gemeinsam) bzw. gar nichts', () => {
    expect(kurz(buchungMenue(zeile({ storniert: 1 })))).toEqual(['loeschen']);
    expect(buchungMenue(zeile({ storniert: 1, festgeschrieben: 1 }))).toEqual([]);
  });
});

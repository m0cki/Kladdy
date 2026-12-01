import { describe, expect, it } from 'vitest';
import { aufloesen, type Baustein } from './bausteine';
import { BEISPIEL_FIRMA, testbeleg } from './beispiel';
import { datumFormat, datumLang, leistungText, type BelegDokument } from './dokument';
import { META_REIHENFOLGE, metaStandardLabel } from './meta';
import { pflichtCheck } from './pflicht';
import { standardVorlage } from './standard';

const rechnung = (): BelegDokument => ({ ...testbeleg('rechnung', BEISPIEL_FIRMA, 'klein', '2026-10-18'), nummer: 'RE-2026-007' });
const meta = (b: Partial<Baustein> = {}) => aufloesen({ typ: 'anschrift_meta', ...b });

describe('Datumsformat', () => {
  it('lang: Tag ohne Null, Monat ausgeschrieben', () => {
    expect(datumLang('2026-11-21')).toBe('21. November 2026');
    expect(datumLang('2026-03-01')).toBe('1. März 2026');
    expect(datumLang('')).toBe('');
    expect(datumLang(null)).toBe('');
    expect(datumFormat('2026-11-21', 'kurz')).toBe('21.11.2026');
    expect(datumFormat('2026-11-21')).toBe('21.11.2026');
  });

  it('Leistungszeitraum lang: gleicher Monat, gleiches Jahr, über den Jahreswechsel', () => {
    expect(leistungText({ leistung_von: '2026-10-01', leistung_bis: '2026-10-07' }, 'lang')).toBe('1.–7. Oktober 2026');
    expect(leistungText({ leistung_von: '2026-10-28', leistung_bis: '2026-11-03' }, 'lang')).toBe('28. Oktober – 3. November 2026');
    expect(leistungText({ leistung_von: '2026-12-28', leistung_bis: '2027-01-03' }, 'lang')).toBe('28. Dezember 2026 – 3. Januar 2027');
    expect(leistungText({ leistung_von: '2026-10-01', leistung_bis: null }, 'lang')).toBe('1. Oktober 2026');
    // kurz unverändert
    expect(leistungText({ leistung_von: '2026-10-01', leistung_bis: '2026-10-07' })).toBe('01.10.–07.10.2026');
  });
});

describe('Belegdaten (alte Bausteine)', () => {
  it('Standard-Beschriftung je Art', () => {
    expect(metaStandardLabel('nr', 'rechnung')).toBe('Rechnungs-Nr.');
    expect(metaStandardLabel('nr', 'angebot')).toBe('Angebots-Nr.');
    expect(metaStandardLabel('faellig', 'rechnung')).toBe('Fällig am');
    expect(metaStandardLabel('faellig', 'angebot')).toBe('Gültig bis');
  });

  it('Reihenfolge zählt nicht als Text (Pflichtangaben-Check, Platzhalter)', () => {
    expect(meta().texte()).not.toContain(META_REIHENFOLGE);
  });
});

describe('Belegdaten: Pflichtangaben-Check', () => {
  const mitMeta = (b: Partial<Baustein>) => standardVorlage('rechnung').map((x) => (x.typ === 'anschrift_meta' ? { ...x, ...b } : x));
  const punkt = (v: Baustein[], label: string) => pflichtCheck(rechnung(), v).find((p) => p.label === label)!;

  it('Reihenfolge und Beschriftung ändern nichts: Nummer, Datum und Leistungsdatum gelten als gedruckt', () => {
    const v = mitMeta({ reihenfolge: 'leistung,datum,nr', nr_label: 'Rechnungsnummer', datum_label: 'Rechnungsdatum', datumsformat: 'lang' });
    expect(punkt(v, 'Fortlaufende Nummer').ok).toBe(true);
    expect(punkt(v, 'Ausstellungsdatum').ok).toBe(true);
    expect(punkt(v, 'Leistungsdatum / -zeitraum').ok).toBe(true);
  });

  it('abgeschaltet ⇒ fehlt (sofern nicht anderswo gedruckt)', () => {
    const ohne = mitMeta({ nr: false, leistung: false }).map((x) => (x.typ === 'titel' ? { ...x, text: '{art}' } : x));
    expect(punkt(ohne, 'Fortlaufende Nummer').ok).toBe(false);
    expect(punkt(ohne, 'Leistungsdatum / -zeitraum').ok).toBe(false);
  });
});

describe('Kopf mit Logo: alte Daten', () => {
  it('falscher Typ in alten Daten ⇒ Standard', () => {
    const k = aufloesen({ typ: 'kopf', logopos: true, logogroesse: false });
    expect(k.text('logopos')).toBe('rechts');
    expect(k.text('logogroesse')).toBe('standard');
  });
});

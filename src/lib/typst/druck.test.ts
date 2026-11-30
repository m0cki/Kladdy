import { describe, expect, it } from 'vitest';
import { ibanFormat } from '../firma';
import { BEISPIEL_FIRMA, beispielbeleg, testbeleg } from '../vorlagen/beispiel';
import { HINWEIS_19, leistungText, zweckOhneNummer, type BelegDokument } from '../vorlagen/dokument';
import { belegAkzent } from '../vorlagen/farbe';
import { druckNutzlast } from './befehle';
import { belegDruck, DRUCK_VERSION, EIGENBELEG_UNTERTITEL, type DruckGestaltung } from './druck';

const fs = (globalThis as unknown as { process: { getBuiltinModule(id: string): { readFileSync(p: URL, enc: 'utf8'): string } } }).process.getBuiltinModule('node:fs');
/** Derselbe Auftrag liegt für cargo test bereit (typst_beleg/tests.rs): beide Seiten lesen denselben Vertrag. */
const BEISPIEL_AUFTRAG = new URL('../../../src-tauri/src/typst_beleg/beispiel-auftrag.json', import.meta.url);

const HEUTE = '2026-11-30';
const G: DruckGestaltung = { design: 'klassisch', akzent: '#6366f1', logo: false, girocode: false };
const LOGO = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

const rechnung = (aenderung: Partial<BelegDokument> = {}): BelegDokument => ({ ...testbeleg('rechnung', BEISPIEL_FIRMA, 'klein', HEUTE), ...aenderung });

describe('belegDruck', () => {
  it('Rechnung (Entwurf, Kleinunternehmer): fertig formatierte Texte', () => {
    const doc = rechnung();
    const d = belegDruck(doc, G);
    expect(d.version).toBe(DRUCK_VERSION);
    expect(d.art).toBe('rechnung');
    expect(d.design).toBe('klassisch');
    expect(d.entwurf).toBe(true);
    expect(d.storniert).toBe(false);
    expect(d.gestaltung.akzent).toBe('#' + belegAkzent('#6366f1').toLowerCase());
    expect(d.gestaltung.einleitung).toBe(doc.einleitung);
    expect(d.gestaltung.girocode_mm).toBe(28);
    const k = d.dokument;
    expect(k.titel).toBe('Rechnung');
    expect(k.nummer).toBe('');
    expect(k.nummer_label).toBe('Rechnungs-Nr.');
    expect(k.datum).toBe('30.11.2026');
    expect(k.datum_iso).toBe(HEUTE);
    expect(k.leistung).toBe(leistungText(doc));
    expect(k.faellig).toBe('14.12.2026');
    expect(k.firma.iban).toBe(ibanFormat(BEISPIEL_FIRMA.iban));
    expect(k.kunde).toEqual({ name: 'Müller & Söhne 100%', anzeige: 'Müller & Söhne 100%', zusatz: 'z. Hd. Frau Müller', strasse: 'Gartenweg 3', ort: '12390 Seehausen', nummer: 'K-0042' });
    expect(k.positionen[0]).toEqual({ beschreibung: 'Heckenschnitt & Rasenpflege', menge: '3', einheit: 'Std.', einzelpreis: '45,00 €', gesamt: '135,00 €', ust: '' });
    expect(k.positionen[2].menge).toBe('2,5');
    // 135,00 + 18,00 + 9,98 (2,5 × 3,99 = 9,975 ⇒ kaufmännisch 9,98)
    expect(k.summen).toEqual({ zeilen: [], gesamt: '162,98 €' });
    expect(k.betrag_in_worten).toMatch(/^einhundertzweiundsechzig Euro/);
    expect(k.steuerhinweis).toBe(HINWEIS_19);
    // im Entwurf ohne eingetragene Nummer: Verwendungszweck leer (grau „Rechnungsnummer“ auf dem Blatt)
    expect(k.zahlung).toEqual({ quittiert: '', verwendungszweck: '' });
    expect(k.unterschrift.ort_datum).toBe(`${BEISPIEL_FIRMA.ort}, 30.11.2026`);
    expect(d.logo).toBeNull();
    expect(d.girocode).toBeNull();
  });

  it('kein Escaping: Sonderzeichen bleiben, wie sie sind (Typst setzt sie nur als Text)', () => {
    const d = belegDruck(rechnung(), G);
    expect(d.dokument.positionen[1].beschreibung).toBe('Grünschnitt-Entsorgung\n(Anhänger_1, inkl. Fahrt)');
    expect(d.dokument.positionen[2].beschreibung).toBe('Dünger "Bio" #5 – 50 % Rabatt {Aktion} ~ ^ \\ $');
    expect(d.dokument.betreff).toBe('Gartenpflege & Heckenschnitt (100% erledigt)');
  });

  it('ausgestellt mit und ohne Nummer', () => {
    const mit = belegDruck(rechnung({ nummer: 'RE-2026-014' }), G);
    expect(mit.entwurf).toBe(false);
    expect(mit.dokument.nummer).toBe('RE-2026-014');
    expect(mit.dokument.zahlung.verwendungszweck).toBe('RE-2026-014');
    const ohne = rechnung({ nummer: '' });
    const d = belegDruck(ohne, G);
    expect(d.entwurf).toBe(false);
    expect(d.dokument.nummer).toBe('');
    expect(d.dokument.zahlung.verwendungszweck).toBe(zweckOhneNummer(ohne));
  });

  it('Regelbesteuerung: kein § 19-Hinweis, (noch) keine USt-Spalte', () => {
    const d = belegDruck(testbeleg('rechnung', BEISPIEL_FIRMA, 'regel', HEUTE), G);
    expect(d.dokument.steuerhinweis).toBe('');
    expect(d.dokument.positionen.every((p) => p.ust === '')).toBe(true);
    expect(d.dokument.summen.zeilen).toEqual([]);
  });

  it('GiroCode nur auf offenen Rechnungen und nur eingeschaltet', () => {
    const an = { ...G, girocode: true };
    const d = belegDruck(rechnung(), an);
    expect(d.gestaltung.girocode).toBe(true);
    expect(Array.from(d.girocode!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(belegDruck(rechnung(), G).girocode).toBeNull();
    const bezahlt = belegDruck(rechnung({ nummer: 'RE-1', quittiert: { am: HEUTE, zahlungsweg: 'bar' } }), an);
    expect(bezahlt.girocode).toBeNull();
    expect(bezahlt.gestaltung.girocode).toBe(false);
    expect(bezahlt.dokument.zahlung.quittiert).toMatch(/^Den Betrag von 162,98 € habe ich am 30\.11\.2026 bar dankend erhalten\.$/);
    expect(belegDruck(testbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE), an).girocode).toBeNull();
    expect(belegDruck(rechnung(), { ...an, girocodeMm: 99 }).gestaltung.girocode_mm).toBe(45);
  });

  it('Logo nur mit Schalter und Bytes', () => {
    expect(belegDruck(rechnung(), { ...G, logo: true }, LOGO).logo).toBe(LOGO);
    expect(belegDruck(rechnung(), { ...G, logo: true }, LOGO).gestaltung.logo).toBe(true);
    expect(belegDruck(rechnung(), G, LOGO).logo).toBeNull();
    expect(belegDruck(rechnung(), { ...G, logo: true }, null).gestaltung.logo).toBe(false);
    expect(belegDruck(rechnung(), { ...G, logo: true }, new Uint8Array()).logo).toBeNull();
  });

  it('Design: Formular nur für die Quittung, Unbekanntes ⇒ klassisch', () => {
    const q = testbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE);
    expect(belegDruck(q, { ...G, design: 'formular' }).design).toBe('formular');
    expect(belegDruck(rechnung(), { ...G, design: 'formular' }).design).toBe('klassisch');
    expect(belegDruck(q, { ...G, design: 'modern' }).design).toBe('klassisch');
  });

  it('Quittung: Zahlungsweg, „Für“, Barverkauf ohne Kunden', () => {
    const q = { ...beispielbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE), nummer: 'QU-2026-007' };
    const d = belegDruck(q, G);
    expect(d.dokument.zahlungsweg).toBe('bar');
    expect(d.dokument.zahlungsweg_text).toBe('Bar');
    expect(d.dokument.quittung).toEqual({ fuer: 'Rasenmähen inkl. Kantenschnitt', buchung_nr: '2026-0123' });
    expect(d.dokument.nummer_label).toBe('Quittungs-Nr.');
    expect(d.dokument.steuerhinweis).toBe(HINWEIS_19);
    expect(belegDruck({ ...q, kunde: null }, G).dokument.kunde.anzeige).toBe('Barverkauf');
  });

  it('Eigenbeleg: Untertitel, Grund, kein Steuerhinweis, Unterschrift mit Ausstellungstag', () => {
    const e = { ...beispielbeleg('eigenbeleg', BEISPIEL_FIRMA, 'klein', HEUTE), ausgestellt_am: '2026-12-01' };
    const d = belegDruck(e, G);
    expect(d.dokument.eigenbeleg.untertitel).toBe(EIGENBELEG_UNTERTITEL);
    expect(d.dokument.eigenbeleg.grund).toBe('Kein Beleg erhältlich (z. B. Parkautomat, Trinkgeld)');
    expect(d.dokument.steuerhinweis).toBe('');
    expect(d.dokument.unterschrift.ort_datum).toBe(`${BEISPIEL_FIRMA.ort}, 01.12.2026`);
    expect(belegDruck(rechnung(), G).dokument.eigenbeleg).toEqual({ untertitel: '', grund: '', gebucht_als: '' });
  });

  it('Storno: Titel, negative Beträge mit echtem Minuszeichen, storniertes Original', () => {
    const s = rechnung({
      nummer: 'RE-2026-015',
      storno_von: { nummer: 'RE-2026-014', datum: HEUTE },
      positionen: [{ beschreibung: 'Heckenschnitt', menge: 3, einheit: 'Std.', einzelpreis_cent: -4500 }],
    });
    const d = belegDruck(s, G);
    expect(d.dokument.titel).toBe('Stornorechnung');
    expect(d.dokument.storno).toBe(true);
    expect(d.dokument.summen.gesamt).toBe('−135,00 €');
    expect(belegDruck(rechnung({ nummer: 'RE-1', storniert: true }), G).storniert).toBe(true);
  });

  it('Blanko-Formular wird (noch) nicht gedruckt', () => {
    expect(() => belegDruck({ ...rechnung(), blanko: true }, G)).toThrow(/Blanko/);
  });
});

describe('Vertrag mit Rust', () => {
  it('Bilder gehen als Zahlenliste an invoke', () => {
    const d = belegDruck(rechnung(), { ...G, logo: true }, LOGO);
    const n = druckNutzlast(d);
    expect(n.logo).toEqual(Array.from(LOGO));
    expect(n.girocode).toBeNull();
    expect(n.dokument).toBe(d.dokument);
  });

  it('Beispielauftrag ist derselbe, den cargo test setzt', () => {
    const d = belegDruck(rechnung({ nummer: 'RE-2026-014' }), { design: 'klassisch', akzent: '#6366f1', logo: false, girocode: false, fusszeile: 'Vielen Dank!' });
    const datei: unknown = JSON.parse(fs.readFileSync(BEISPIEL_AUFTRAG, 'utf8'));
    expect(druckNutzlast(d)).toEqual(datei);
  });
});

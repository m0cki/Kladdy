import { describe, expect, it } from 'vitest';
import { ibanFormat } from '../firma';
import { BEISPIEL_FIRMA, beispielbeleg, blankobeleg, testbeleg } from '../vorlagen/beispiel';
import { HINWEIS_19, leistungText, zweckOhneNummer, type BelegDokument } from '../vorlagen/dokument';
import { belegAkzent } from '../vorlagen/farbe';
import { ausBausteinen, standardVorlageNeu, ZAHLUNG_TEXT, type Abschnitt, type BelegVorlage } from '../vorlagen/abschnitte';
import { formatBetrag } from '../money';
import { druckNutzlast } from './befehle';
import { belegDruck, druckAbschnitte, DRUCK_VERSION, EIGENBELEG_UNTERTITEL, type DruckOptionen } from './druck';

type Fs = { readFileSync(p: URL, enc: 'utf8'): string; writeFileSync(p: URL, daten: string): void };
const proc = (globalThis as unknown as { process: { getBuiltinModule(id: string): Fs; env: Record<string, string | undefined> } }).process;
const fs = proc.getBuiltinModule('node:fs');
/** Derselbe Auftrag liegt für cargo test bereit (typst_beleg/tests.rs): beide Seiten lesen denselben Vertrag.
 *  Neu schreiben nach einer Vertragsänderung: `KLADDY_DRUCK_FIXTURE=1 npx vitest run src/lib/typst/druck.test.ts`. */
const BEISPIEL_AUFTRAG = new URL('../../../src-tauri/src/typst_beleg/beispiel-auftrag.json', import.meta.url);

const HEUTE = '2026-11-30';
const O: DruckOptionen = { akzent: '#6366f1' };
const LOGO = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
const V = standardVorlageNeu('rechnung');
const mitLogo = (v: BelegVorlage = V): BelegVorlage => ({ ...v, gestaltung: { ...v.gestaltung, logo: true } });
const ohneLogo = (v: BelegVorlage = V): BelegVorlage => ({ ...v, gestaltung: { ...v.gestaltung, logo: false } });
const ohneGirocode = (v: BelegVorlage = V): BelegVorlage => ({ ...v, abschnitte: v.abschnitte.map((a) => (a.typ === 'zahlung' ? { ...a, girocode: false } : a)) });

const rechnung = (aenderung: Partial<BelegDokument> = {}): BelegDokument => ({ ...testbeleg('rechnung', BEISPIEL_FIRMA, 'klein', HEUTE), ...aenderung });
const klar = (a: { text: { text: string }[] }) => a.text.map((l) => l.text).join('');

describe('belegDruck', () => {
  it('Rechnung (Entwurf, Kleinunternehmer): fertig formatierte Texte', () => {
    const doc = rechnung();
    const d = belegDruck(doc, ohneGirocode(), O);
    expect(d.version).toBe(DRUCK_VERSION);
    expect(d.art).toBe('rechnung');
    expect(d.design).toBe('klassisch');
    expect(d.entwurf).toBe(true);
    expect(d.storniert).toBe(false);
    expect(d.gestaltung.akzent).toBe('#' + belegAkzent('#6366f1').toLowerCase());
    expect(d.gestaltung).toEqual({ akzent: d.gestaltung.akzent, logo: false, girocode_mm: 28, fusszeile: '' });
    expect(d.abschnitte.map((a) => a.typ)).toEqual(['betreff', 'einleitung', 'positionen', 'summe', 'zahlung', 'schlusstext', 'gruss']);
    expect(klar(d.abschnitte[1])).toBe(`Guten Tag,\n${doc.einleitung}`);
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
    const d = belegDruck(rechnung(), V, O);
    expect(d.dokument.positionen[1].beschreibung).toBe('Grünschnitt-Entsorgung\n(Anhänger_1, inkl. Fahrt)');
    expect(d.dokument.positionen[2].beschreibung).toBe('Dünger "Bio" #5 – 50 % Rabatt {Aktion} ~ ^ \\ $');
    expect(d.dokument.betreff).toBe('Gartenpflege & Heckenschnitt (100% erledigt)');
  });

  it('ausgestellt mit und ohne Nummer', () => {
    const mit = belegDruck(rechnung({ nummer: 'RE-2026-014' }), V, O);
    expect(mit.entwurf).toBe(false);
    expect(mit.dokument.nummer).toBe('RE-2026-014');
    expect(mit.dokument.zahlung.verwendungszweck).toBe('RE-2026-014');
    const ohne = rechnung({ nummer: '' });
    const d = belegDruck(ohne, V, O);
    expect(d.entwurf).toBe(false);
    expect(d.dokument.nummer).toBe('');
    expect(d.dokument.zahlung.verwendungszweck).toBe(zweckOhneNummer(ohne));
  });

  it('Regelbesteuerung: kein § 19-Hinweis, (noch) keine USt-Spalte', () => {
    const d = belegDruck(testbeleg('rechnung', BEISPIEL_FIRMA, 'regel', HEUTE), V, O);
    expect(d.dokument.steuerhinweis).toBe('');
    expect(d.dokument.positionen.every((p) => p.ust === '')).toBe(true);
    expect(d.dokument.summen.zeilen).toEqual([]);
  });

  it('GiroCode nur auf offenen Rechnungen und nur eingeschaltet', () => {
    const d = belegDruck(rechnung(), V, O);
    expect(d.abschnitte.find((a) => a.typ === 'zahlung')?.girocode).toBe(true);
    expect(Array.from(d.girocode!.slice(0, 4))).toEqual([0x89, 0x50, 0x4e, 0x47]);
    expect(belegDruck(rechnung(), ohneGirocode(), O).girocode).toBeNull();
    const zahlungAus = { ...V, abschnitte: V.abschnitte.map((a) => (a.typ === 'zahlung' ? { ...a, an: false } : a)) };
    expect(belegDruck(rechnung(), zahlungAus, O).girocode).toBeNull();
    const bezahlt = belegDruck(rechnung({ nummer: 'RE-1', quittiert: { am: HEUTE, zahlungsweg: 'bar' } }), V, O);
    expect(bezahlt.girocode).toBeNull();
    expect(bezahlt.dokument.zahlung.quittiert).toBe(`Den Betrag von ${formatBetrag(16_298)} habe ich am 30.11.2026 bar dankend erhalten.`);
    expect(belegDruck(testbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE), standardVorlageNeu('quittung'), O).girocode).toBeNull();
    expect(belegDruck(rechnung(), V, { ...O, girocodeMm: 99 }).gestaltung.girocode_mm).toBe(45);
  });

  it('Logo nur mit Schalter und Bytes', () => {
    expect(belegDruck(rechnung(), mitLogo(), { ...O, logo: LOGO }).logo).toBe(LOGO);
    expect(belegDruck(rechnung(), mitLogo(), { ...O, logo: LOGO }).gestaltung.logo).toBe(true);
    expect(belegDruck(rechnung(), ohneLogo(), { ...O, logo: LOGO }).logo).toBeNull();
    expect(belegDruck(rechnung(), mitLogo(), { ...O, logo: null }).gestaltung.logo).toBe(false);
    expect(belegDruck(rechnung(), mitLogo(), { ...O, logo: new Uint8Array() }).logo).toBeNull();
  });

  it('Akzent: eigener der Vorlage, sonst der App; Fußzeile mit Platzhaltern', () => {
    const eigen = { ...V, gestaltung: { ...V.gestaltung, akzent: '#1f5c4a', fusszeile: 'Danke, {kunde}!' } };
    const d = belegDruck(rechnung(), eigen, O);
    expect(d.gestaltung.akzent).toBe('#' + belegAkzent('#1f5c4a').toLowerCase());
    expect(d.gestaltung.fusszeile).toBe('Danke, Müller & Söhne 100%!');
    expect(belegDruck(rechnung(), V, O).gestaltung.akzent).toBe('#' + belegAkzent('#6366f1').toLowerCase());
  });

  it('Design: Formular nur für die Quittung, Unbekanntes ⇒ klassisch', () => {
    const q = testbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE);
    expect(belegDruck(q, standardVorlageNeu('quittung', 'formular'), O).design).toBe('formular');
    expect(belegDruck(rechnung(), { ...V, design: 'formular' }, O).design).toBe('klassisch');
    expect(belegDruck(q, { ...standardVorlageNeu('quittung'), design: 'modern' }, O).design).toBe('klassisch');
  });

  it('Quittung: Zahlungsweg, „Für“, Barverkauf ohne Kunden', () => {
    const q = { ...beispielbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE), nummer: 'QU-2026-007' };
    const d = belegDruck(q, standardVorlageNeu('quittung'), O);
    expect(d.dokument.zahlungsweg).toBe('bar');
    expect(d.dokument.zahlungsweg_text).toBe('Bar');
    expect(d.dokument.quittung).toEqual({ fuer: 'Rasenmähen inkl. Kantenschnitt', buchung_nr: '2026-0123' });
    expect(d.dokument.nummer_label).toBe('Quittungs-Nr.');
    expect(d.dokument.steuerhinweis).toBe(HINWEIS_19);
    expect(belegDruck({ ...q, kunde: null }, standardVorlageNeu('quittung'), O).dokument.kunde.anzeige).toBe('Barverkauf');
  });

  it('Eigenbeleg: Untertitel, Grund, kein Steuerhinweis, Unterschrift mit Ausstellungstag', () => {
    const e = { ...beispielbeleg('eigenbeleg', BEISPIEL_FIRMA, 'klein', HEUTE), ausgestellt_am: '2026-12-01' };
    const d = belegDruck(e, standardVorlageNeu('eigenbeleg'), O);
    expect(d.dokument.eigenbeleg.untertitel).toBe(EIGENBELEG_UNTERTITEL);
    expect(d.dokument.eigenbeleg.grund).toBe('Kein Beleg erhältlich (z. B. Parkautomat, Trinkgeld)');
    expect(d.dokument.steuerhinweis).toBe('');
    expect(d.dokument.unterschrift.ort_datum).toBe(`${BEISPIEL_FIRMA.ort}, 01.12.2026`);
    expect(belegDruck(rechnung(), V, O).dokument.eigenbeleg).toEqual({ untertitel: '', grund: '', gebucht_als: '' });
  });

  it('Storno: Titel, negative Beträge mit echtem Minuszeichen, storniertes Original', () => {
    const s = rechnung({
      nummer: 'RE-2026-015',
      storno_von: { nummer: 'RE-2026-014', datum: HEUTE },
      positionen: [{ beschreibung: 'Heckenschnitt', menge: 3, einheit: 'Std.', einzelpreis_cent: -4500 }],
    });
    const d = belegDruck(s, V, O);
    expect(d.dokument.titel).toBe('Stornorechnung');
    expect(d.dokument.storno).toBe(true);
    expect(d.dokument.summen.gesamt).toBe(formatBetrag(-13_500));
    expect(d.dokument.summen.gesamt.startsWith('−')).toBe(true);
    // keine Zahlungsaufforderung, kein GiroCode auf dem Storno
    expect(d.abschnitte.some((a) => a.typ === 'zahlung')).toBe(false);
    expect(d.girocode).toBeNull();
    expect(belegDruck(rechnung({ nummer: 'RE-1', storniert: true }), V, O).storniert).toBe(true);
  });

  it('Blanko-Formular: alle Werte leer, Lücken statt Platzhaltern, kein GiroCode', () => {
    const doc = blankobeleg('rechnung', BEISPIEL_FIRMA, 'klein');
    const d = belegDruck(doc, mitLogo(), { ...O, logo: LOGO, heute: HEUTE });
    expect(d.blanko).toBe(true);
    expect(d.entwurf).toBe(false);
    expect(d.storniert).toBe(false);
    expect(d.girocode).toBeNull();
    expect(d.gestaltung.logo).toBe(true);
    const k = d.dokument;
    expect(k.nummer).toBe('');
    expect(k.datum).toBe('');
    expect(k.datum_iso).toBe(HEUTE);
    expect(k.kunde.anzeige).toBe('');
    expect(k.positionen).toEqual([]);
    expect(k.summen).toEqual({ zeilen: [], gesamt: '' });
    expect(k.betrag_in_worten).toBe('');
    expect(k.firma.name).toBe(BEISPIEL_FIRMA.name);
    const z = d.abschnitte.find((a) => a.typ === 'zahlung')!;
    expect(z.girocode).toBe(false);
    // Betrag und Fälligkeit werden zu Schreiblinien, der feste Text bleibt
    expect(z.text.some((l) => l.luecke)).toBe(true);
    expect(klar(z)).toMatch(/^Bitte überweisen Sie/);
    // ein normaler Beleg hat keine Lücken
    expect(belegDruck(rechnung(), V, O).abschnitte.every((a) => a.text.every((l) => !l.luecke))).toBe(true);
    for (const art of ['quittung', 'angebot', 'eigenbeleg'] as const) {
      const b = belegDruck(blankobeleg(art, BEISPIEL_FIRMA, 'klein'), standardVorlageNeu(art), { ...O, heute: HEUTE });
      expect(b.blanko).toBe(true);
      expect(b.dokument.eigenbeleg.grund).toBe('');
      expect(b.dokument.quittung.fuer).toBe('');
    }
  });
});

describe('druckAbschnitte', () => {
  const mit = (_art: 'rechnung' | 'quittung', abschnitte: Abschnitt[]) => ({ abschnitte });
  it('nur eingeschaltete, in ihrer Reihenfolge; Pflicht immer dabei', () => {
    const l = druckAbschnitte(rechnung(), mit('rechnung', [
      { typ: 'gruss', an: true, text: 'Tschüss {inhaber}' },
      { typ: 'freitext', an: true, text: 'eins' },
      { typ: 'summe', an: false },
      { typ: 'freitext', an: false, text: 'aus' },
      { typ: 'betreff', an: true, text: '{betreff}' },
    ]));
    expect(l.map((a) => a.typ)).toEqual(['gruss', 'freitext', 'summe', 'betreff', 'positionen']);
    expect(klar(l[0])).toBe(`Tschüss ${BEISPIEL_FIRMA.inhaber}`);
  });
  it('leer aufgelöste Texte fallen weg, die Zahlung nicht', () => {
    const l = druckAbschnitte(rechnung({ betreff: '', schlusstext: '' }), mit('rechnung', [
      { typ: 'betreff', an: true, text: '{betreff}' },
      { typ: 'schlusstext', an: true, text: '  {schlusstext}\n' },
      { typ: 'zahlung', an: true, text: '', girocode: false },
    ]));
    expect(l.map((a) => a.typ)).toEqual(['positionen', 'summe', 'zahlung']);
    expect(l[2].text).toEqual([]);
  });
  it('Zahlung ohne Fälligkeit: „bis zum …“ entfällt', () => {
    const z = (doc: BelegDokument) => klar(druckAbschnitte(doc, mit('rechnung', [{ typ: 'zahlung', an: true, text: ZAHLUNG_TEXT, girocode: true }])).find((a) => a.typ === 'zahlung')!);
    const summe = formatBetrag(16_298);
    expect(z(rechnung())).toBe(`Bitte überweisen Sie ${summe} bis zum 14.12.2026 unter Angabe der Rechnungsnummer.`);
    expect(z(rechnung({ faellig_am: null }))).toBe(`Bitte überweisen Sie ${summe} unter Angabe der Rechnungsnummer.`);
  });
  it('Formatierung, Zeilenwechsel und fehlende Nummer im Entwurf', () => {
    const frei = (doc: BelegDokument, text: string) => druckAbschnitte(doc, mit('rechnung', [{ typ: 'freitext', an: true, text }])).find((x) => x.typ === 'freitext')!;
    const a = frei(rechnung(), '<b>Nr.</b> {nr}\n<i>zwei</i>');
    expect(a.text).toEqual([
      { text: 'Nr.', fett: true, kursiv: false, unterstrichen: false, entwurf: false, luecke: false },
      { text: ' ', fett: false, kursiv: false, unterstrichen: false, entwurf: false, luecke: false },
      { text: 'Entwurf', fett: false, kursiv: false, unterstrichen: false, entwurf: true, luecke: false },
      { text: '\n', fett: false, kursiv: false, unterstrichen: false, entwurf: false, luecke: false },
      { text: 'zwei', fett: false, kursiv: true, unterstrichen: false, entwurf: false, luecke: false },
    ]);
    // ohne Nummer ausgestellt: {nr} bleibt leer
    expect(klar(frei(rechnung({ nummer: '' }), 'Nr. {nr}'))).toBe('Nr. ');
  });
  it('Werte bleiben wörtlich (kein Markup aus Werten)', () => {
    const a = druckAbschnitte(rechnung({ betreff: '<b>#panic("x")</b> $x$' }), mit('rechnung', [{ typ: 'betreff', an: true, text: '{betreff}' }]))[0];
    expect(a.text).toEqual([{ text: '<b>#panic("x")</b> $x$', fett: false, kursiv: false, unterstrichen: false, entwurf: false, luecke: false }]);
  });
  it('Unerlaubtes fällt weg; Zahlung nur auf Rechnungen', () => {
    const q = testbeleg('quittung', BEISPIEL_FIRMA, 'klein', HEUTE);
    const l = druckAbschnitte(q, mit('quittung', [{ typ: 'zahlung', an: true, text: 'x', girocode: true }, { typ: 'eigenbelegangaben', an: true }]));
    expect(l.map((a) => a.typ)).toEqual(['quittungsangaben']);
  });
  it('übersetzte alte Vorlage druckt wie die neue Standardvorlage', () => {
    for (const art of ['rechnung', 'angebot', 'quittung', 'eigenbeleg'] as const) {
      const doc = { ...beispielbeleg(art, BEISPIEL_FIRMA, 'klein', HEUTE), nummer: 'X-1' };
      expect(druckAbschnitte(doc, ausBausteinen(art, []))).toEqual(druckAbschnitte(doc, { abschnitte: [] }));
    }
  });
});

describe('Vertrag mit Rust', () => {
  it('Bilder gehen als Zahlenliste an invoke', () => {
    const d = belegDruck(rechnung(), mitLogo(ohneGirocode()), { ...O, logo: LOGO });
    const n = druckNutzlast(d);
    expect(n.logo).toEqual(Array.from(LOGO));
    expect(n.girocode).toBeNull();
    expect(n.dokument).toBe(d.dokument);
  });

  it('Beispielauftrag ist derselbe, den cargo test setzt', () => {
    const v = ohneLogo(ohneGirocode());
    v.gestaltung.fusszeile = 'Vielen Dank!';
    // ein Freitext mit Formatierung und Platzhaltern
    v.abschnitte.splice(4, 0, { typ: 'freitext', an: true, text: '<b>Leistung:</b> {leistungsdatum}, <i>Kunde</i> <u>{kunde}</u>' });
    const d = druckNutzlast(belegDruck(rechnung({ nummer: 'RE-2026-014' }), v, O));
    if (proc.env.KLADDY_DRUCK_FIXTURE) fs.writeFileSync(BEISPIEL_AUFTRAG, JSON.stringify(d, null, 2) + '\n');
    const datei: unknown = JSON.parse(fs.readFileSync(BEISPIEL_AUFTRAG, 'utf8'));
    expect(d).toEqual(datei);
  });
});

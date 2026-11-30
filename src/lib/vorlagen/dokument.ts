/* Beleg-Dokument: die eine Eingabe für Vorschau (components/beleg/Blatt.tsx), LaTeX (lib/latex/) und
 * Pflichtangaben-Check (pflicht.ts). ANLEITUNG §5 (rechnungen, rechnungspositionen), §6.6, §7.
 *
 * - Die Beleg-Maske (Phase 3 Teil 2) baut es aus dem Formular, das Finalisieren friert es als `snapshot_json` ein:
 *   Kunde und Firma stehen deshalb als Schnappschuss drin (GoBD: ein Nachdruck sieht aus wie das Original).
 * - Kunde per ID verknüpft (`kunde.id`), nie per Name; beim Eigenbeleg ist der Empfänger ein Geschäft (id null).
 * - Geld nur in Cent. Menge darf Nachkommastellen haben (Spalte `menge REAL`); der Positionsbetrag wird ganzzahlig
 *   über Tausendstel gerechnet und kaufmännisch auf Cent gerundet.
 * - `nummer` null = Entwurf (Nummern gibt es erst beim Ausstellen).
 * - `blanko` = Formular zum Ausfüllen von Hand (Vorlagen-Seite, §7.0): Firmendaten gedruckt, Werte des Belegs als
 *   Schreiblinien, kein Wasserzeichen. Nie gespeichert, nie mit Nummer.
 * Tests: vorlagen.test.ts */
import type { Zahlungsart } from '../buchungen';
import type { Firma } from '../firma';
import { ibanFormat } from '../firma';
import { formatBetrag, pruefeCent, summe } from '../money';
import type { UstModus } from '../queries/einstellungen';
import { betragInWorten } from '../latex/zahl-in-worten';

export type Belegart = 'rechnung' | 'quittung' | 'angebot' | 'eigenbeleg';
/** a4 = A4 hochkant, a5q = A5 quer */
export type Blattformat = 'a4' | 'a5q';

export interface ArtInfo {
  label: string;
  prefix: string;
  format: Blattformat;
  nrLabel: string;
}

export const BELEGARTEN: readonly Belegart[] = ['quittung', 'rechnung', 'angebot', 'eigenbeleg'];

/** Wie im Prototyp (ART): Rechnung/Angebot A4 hoch, Quittung/Eigenbeleg A5 quer. */
export const ARTEN: Readonly<Record<Belegart, ArtInfo>> = {
  rechnung: { label: 'Rechnung', prefix: 'RE', format: 'a4', nrLabel: 'Rechnungs-Nr.' },
  quittung: { label: 'Quittung', prefix: 'QU', format: 'a5q', nrLabel: 'Quittungs-Nr.' },
  angebot: { label: 'Angebot', prefix: 'AN', format: 'a4', nrLabel: 'Angebots-Nr.' },
  eigenbeleg: { label: 'Eigenbeleg', prefix: 'EB', format: 'a5q', nrLabel: 'Beleg-Nr.' },
};

export const istBelegart = (v: unknown): v is Belegart => typeof v === 'string' && (BELEGARTEN as readonly string[]).includes(v);
export const formatVon = (art: Belegart): Blattformat => ARTEN[art].format;

export const HINWEIS_19 = 'Umsatzsteuerfrei aufgrund der Kleinunternehmerregelung gemäß § 19 UStG.';
/** Aufbewahrungshinweis (§ 14 Abs. 4 Satz 1 Nr. 9, § 14b UStG): Pflicht bei Leistungen im Zusammenhang mit einem Grundstück
 *  an Privatkunden – der Text nennt den Anwendungsbereich, damit er auf anderen Belegen nicht falsch verstanden wird. */
export const HINWEIS_14B = 'Hinweis für Privatkunden bei Arbeiten an Haus oder Grundstück: Bitte bewahren Sie diesen Beleg zwei Jahre auf (§ 14b UStG).';

/** Standardtexte der Maske je Art (Prototyp TEXTE). */
export const STANDARD_TEXTE: Readonly<Record<Belegart, { einleitung: string; schlusstext: string }>> = {
  rechnung: { einleitung: 'vielen Dank für Ihren Auftrag. Ich berechne Ihnen folgende Leistungen:', schlusstext: HINWEIS_14B },
  // Quittungen sind meist Kleinbetragsrechnungen (§ 33 UStDV) – dort ist der § 14b-Hinweis nicht vorgeschrieben
  quittung: { einleitung: '', schlusstext: '' },
  angebot: { einleitung: 'vielen Dank für Ihre Anfrage. Gerne biete ich Ihnen an:', schlusstext: 'Ich freue mich auf Ihren Auftrag.' },
  eigenbeleg: { einleitung: '', schlusstext: '' },
};

/** Schnappschuss des Kunden (bzw. beim Eigenbeleg des Zahlungsempfängers) im Beleg. */
export interface KundeSchnappschuss {
  /** Verknüpfung per ID; null = (noch) kein Kunde in der Kartei, z. B. Geschäft beim Eigenbeleg */
  id: number | null;
  /** Kundennummer „K-0012“ oder '' */
  nummer: string;
  name: string;
  zusatz: string;
  strasse: string;
  plz: string;
  ort: string;
  email: string;
}

export interface BelegPosition {
  beschreibung: string;
  /** darf Nachkommastellen haben (höchstens drei zählen) */
  menge: number;
  einheit: string;
  einzelpreis_cent: number;
}

export type EigenbelegGrund = 'verloren' | 'kein' | 'unleserlich' | 'sonstiges';
export const EIGENBELEG_GRUENDE: Readonly<Record<EigenbelegGrund, string>> = {
  verloren: 'Beleg verloren',
  kein: 'Kein Beleg erhältlich (z. B. Parkautomat, Trinkgeld)',
  unleserlich: 'Beleg unleserlich',
  sonstiges: 'Sonstiges',
};

export interface BelegDokument {
  art: Belegart;
  /** null = Entwurf, '' = ohne Nummer ausgestellt (kein „Nr.“ auf dem Blatt, kein Wasserzeichen) */
  nummer: string | null;
  /** nur Entwurf: selbst eingetragene Nummer für die Vorschau (BelegFormular.eigeneNummer); vergeben wird sie erst beim
   *  Ausstellen, Rust entfernt das Feld aus dem Schnappschuss */
  nummer_vorschau?: string | null;
  storniert: boolean;
  /** Belegdatum 'YYYY-MM-DD' (Eigenbeleg: Datum der Zahlung) */
  datum: string;
  leistung_von: string | null;
  leistung_bis: string | null;
  /** Rechnung: fällig am · Angebot: gültig bis */
  faellig_am: string | null;
  kunde: KundeSchnappschuss | null;
  betreff: string;
  einleitung: string;
  schlusstext: string;
  positionen: BelegPosition[];
  /** Quittung/Eigenbeleg: wie bezahlt wurde (nur Info, keine Konten) */
  zahlungsweg: Zahlungsart | null;
  /** Rechnung, die bei Ausstellung schon bezahlt war (eingefroren): Quittungstext statt Zahlungsaufforderung */
  quittiert: { am: string; zahlungsweg: Zahlungsart } | null;
  /** nur Eigenbeleg */
  eigenbeleg: { grund: EigenbelegGrund; grund_text: string; gebucht: { nummer: string; kategorie: string } | null } | null;
  /** Quittung: Nummer der Buchung (Ein- & Ausgänge), beim Ausstellen festgehalten; fehlt bei älteren Schnappschüssen */
  buchung_nr?: string | null;
  /** Ausstellungstag (Unterschrift beim Eigenbeleg); null = `datum` */
  ausgestellt_am: string | null;
  /** Schnappschuss der Firmendaten beim Ausstellen */
  firma: Firma;
  /** Firmenlogo beim Ausstellen: Dateiname in <appDataDir>/assets (`logo-<sha256>.png`, lib/firmenlogo.ts); fehlt oder
   * leer = keins. Steht im Schnappschuss (`snapshot_json.dokument.logo`), damit ein Nachdruck das Logo von damals trägt. */
  logo?: string | null;
  ust_modus: UstModus;
  /** Stornobeleg: Verweis auf das Original (Titel „Stornorechnung“ usw., Beträge negativ, kein Zahlungsaufruf) */
  storno_von?: { nummer: string; datum: string } | null;
  /** Blanko-Formular zum Ausfüllen von Hand (nur Vorschau/PDF der Vorlagen-Seite, nie gespeichert): Werte des Belegs
   * werden Schreiblinien, Firmendaten bleiben, kein Wasserzeichen und kein „Entwurf“ (beispiel.ts `blankobeleg`) */
  blanko?: boolean;
}

/* ---------- Rechnen (nur Ganzzahlen) ---------- */

/** Menge in Tausendstel (1,5 ⇒ 1500). Mehr als drei Nachkommastellen werden gerundet. */
export function mengeTausendstel(menge: number): number {
  if (!Number.isFinite(menge)) throw new RangeError(`Menge: ${menge} ist keine Zahl`);
  return Math.round(menge * 1000);
}

/** Positionsbetrag in Cent = Menge × Einzelpreis, kaufmännisch gerundet (halbe Cent vom Nullpunkt weg). */
export function positionBetrag(p: Pick<BelegPosition, 'menge' | 'einzelpreis_cent'>): number {
  pruefeCent(p.einzelpreis_cent, 'Einzelpreis');
  const produkt = mengeTausendstel(p.menge) * p.einzelpreis_cent;
  if (!Number.isSafeInteger(produkt)) throw new RangeError('Positionsbetrag außerhalb des sicheren Bereichs');
  const vz = produkt < 0 ? -1 : 1;
  const abs = Math.abs(produkt);
  const ganz = (abs - (abs % 1000)) / 1000;
  return vz * (abs % 1000 >= 500 ? ganz + 1 : ganz) || 0;
}

export const belegSumme = (doc: Pick<BelegDokument, 'positionen'>): number => summe(doc.positionen.map(positionBetrag));

/* ---------- Anzeige ---------- */

const MENGE = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 3 });
/** 1.5 ⇒ „1,5“, 3 ⇒ „3“ */
export const mengeText = (menge: number): string => MENGE.format(mengeTausendstel(menge) / 1000).replace('-', '−');

/** 'YYYY-MM-DD' ⇒ '09.10.2026' ('' bei leer) */
export const datumText = (iso: string | null | undefined): string => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '');
const tagMonat = (iso: string): string => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;

/** Datumsformat der Belegdaten (Baustein „Anschrift & Belegdaten“): kurz „21.11.2026“ (Standard), lang „21. November 2026“. */
export type Datumsformat = 'kurz' | 'lang';
const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'] as const;
const monatName = (iso: string): string | undefined => MONATE[Number(iso.slice(5, 7)) - 1];
const tagZahl = (iso: string): string => String(Number(iso.slice(8, 10)));

/** 'YYYY-MM-DD' ⇒ '9. Oktober 2026' ('' bei leer; unlesbar ⇒ kurz) */
export function datumLang(iso: string | null | undefined): string {
  if (!iso) return '';
  const m = monatName(iso);
  return m && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${tagZahl(iso)}. ${m} ${iso.slice(0, 4)}` : datumText(iso);
}

/** Datum im gewählten Format. */
export const datumFormat = (iso: string | null | undefined, format: Datumsformat = 'kurz'): string => (format === 'lang' ? datumLang(iso) : datumText(iso));

/** Leistungsdatum oder -zeitraum: „01.10.2026“, „01.10.–07.10.2026“, über den Jahreswechsel voll.
 *  Lang: „1. Oktober 2026“, „1.–7. Oktober 2026“, „28. Oktober – 3. November 2026“, über den Jahreswechsel voll. */
export function leistungText(doc: Pick<BelegDokument, 'leistung_von' | 'leistung_bis'>, format: Datumsformat = 'kurz'): string {
  const a = doc.leistung_von;
  const b = doc.leistung_bis;
  if (!a) return '';
  if (format === 'lang') {
    if (!b || b === a) return datumLang(a);
    const lesbar = !!monatName(a) && !!monatName(b);
    if (lesbar && a.slice(0, 7) === b.slice(0, 7)) return `${tagZahl(a)}.–${datumLang(b)}`;
    if (lesbar && a.slice(0, 4) === b.slice(0, 4)) return `${tagZahl(a)}. ${monatName(a)} – ${datumLang(b)}`;
    return `${datumLang(a)} – ${datumLang(b)}`;
  }
  if (!b || b === a) return datumText(a);
  return a.slice(0, 4) === b.slice(0, 4) ? `${tagMonat(a)}–${datumText(b)}` : `${datumText(a)}–${datumText(b)}`;
}

export const leistungLabel = (doc: Pick<BelegDokument, 'leistung_von' | 'leistung_bis'>): string =>
  doc.leistung_bis && doc.leistung_von && doc.leistung_bis !== doc.leistung_von ? 'Leistungszeitraum' : 'Leistungsdatum';

/** Tage zwischen zwei ISO-Daten (UTC, ohne Sommerzeit-Versatz). */
export function tageZwischen(von: string, bis: string): number {
  const t = (iso: string) => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10)));
  return Math.round((t(bis) - t(von)) / 86_400_000);
}

const ZAHLUNGSWEG_TEXT: Readonly<Record<Zahlungsart, string>> = { bar: 'Bar', bank: 'Überweisung', paypal: 'PayPal' };
export const zahlungswegText = (z: Zahlungsart | null | undefined): string => (z ? ZAHLUNGSWEG_TEXT[z] : '');
/** Alle Zahlungswege in Druckreihenfolge (Ankreuzfelder der Quittung „Formular“: Bar · Überweisung · PayPal). */
export const ZAHLUNGSWEGE: readonly Zahlungsart[] = ['bar', 'bank', 'paypal'];
/** Zahlungsweg, der auf Quittung bzw. Eigenbeleg steht (bei einer quittierten Rechnung der dort festgehaltene). */
export const gedruckterZahlungsweg = (doc: Pick<BelegDokument, 'zahlungsweg' | 'quittiert'>): Zahlungsart | null => doc.quittiert?.zahlungsweg ?? doc.zahlungsweg;

/** Empfänger wie er gedruckt wird: Name (Quittung ohne Namen: „Barverkauf“) und Anschriftzeilen. */
export interface Empfaenger {
  name: string;
  anzeige: string;
  zeilen: string[];
  ort: string;
  nummer: string;
}

export function empfaenger(doc: Pick<BelegDokument, 'art' | 'kunde'>): Empfaenger {
  const k = doc.kunde;
  const t = (s: string | undefined) => (s ?? '').trim();
  const name = t(k?.name);
  const ort = [t(k?.plz), t(k?.ort)].filter(Boolean).join(' ');
  const zeilen = [t(k?.zusatz), t(k?.strasse), ort].filter(Boolean);
  return { name, anzeige: name || (doc.art === 'quittung' ? 'Barverkauf' : ''), zeilen, ort, nummer: t(k?.nummer) };
}

/** Rechnung war bei Ausstellung schon bezahlt ⇒ Satz für den Baustein „Zahlung“ (sonst ''). */
export function quittiertText(doc: Pick<BelegDokument, 'art' | 'quittiert' | 'positionen'>): string {
  if (doc.art !== 'rechnung' || !doc.quittiert) return '';
  const wie = doc.quittiert.zahlungsweg === 'bar' ? 'bar ' : doc.quittiert.zahlungsweg === 'paypal' ? 'per PayPal ' : '';
  return `Den Betrag von ${formatBetrag(belegSumme(doc))} habe ich am ${datumText(doc.quittiert.am)} ${wie}dankend erhalten.`;
}

export function eigenbelegGrundText(doc: Pick<BelegDokument, 'eigenbeleg'>): string {
  const e = doc.eigenbeleg;
  if (!e) return '—';
  if (e.grund === 'sonstiges') return e.grund_text.trim() || EIGENBELEG_GRUENDE.sonstiges;
  return EIGENBELEG_GRUENDE[e.grund];
}

export function gebuchtText(doc: Pick<BelegDokument, 'eigenbeleg'>): string {
  const g = doc.eigenbeleg?.gebucht;
  return g ? [g.nummer, g.kategorie].filter(Boolean).join(' · ') : '';
}

/** „Für“ auf der Quittung bei höchstens einer Position: Betreff, sonst Text der Position, sonst „—“. */
export function quittungFuer(doc: Pick<BelegDokument, 'betreff' | 'positionen'>): string {
  return doc.betreff.trim() || doc.positionen[0]?.beschreibung.trim() || '—';
}

/** Datum für „Ort, Datum“ der Unterschrift: Eigenbeleg = Ausstellungstag, sonst Belegdatum. */
export const unterschriftDatum = (doc: Pick<BelegDokument, 'art' | 'datum' | 'ausgestellt_am'>): string =>
  datumText(doc.art === 'eigenbeleg' ? (doc.ausgestellt_am ?? doc.datum) : doc.datum);

/** Entwurf ⇒ Wasserzeichen ENTWURF. Entwurf heißt nummer null – ein ohne Nummer ausgestellter Beleg (nummer '') ist
 *  keiner. Ein Blanko-Formular ist kein Beleg (keine Nummer, aber auch kein Entwurf). */
export const istEntwurf = (doc: Pick<BelegDokument, 'nummer' | 'storniert' | 'blanko'>): boolean => !doc.storniert && doc.nummer == null && !doc.blanko;

/**
 * Verwendungszweck einer ohne Nummer ausgestellten Rechnung (Zahlungsblock, GiroCode): Kunde und Belegdatum
 * („Anna Schmidt 14.10.2026“). Der Name ist auf 70 Zeichen gekürzt – so bleibt der Zweck unter den 140 Zeichen und der
 * GiroCode unter den 331 Byte des EPC-Standards.
 */
export function zweckOhneNummer(doc: BelegDokument): string {
  const name = [...empfaenger(doc).name.replace(/\s+/g, ' ').trim()].slice(0, 70).join('').trim();
  return [name, datumText(doc.datum)].filter(Boolean).join(' ');
}

/** Verwendungszweck auf dem Blatt: Nummer (im Entwurf die eingetragene), ohne Nummer ausgestellt `zweckOhneNummer`;
 *  '' = Entwurf ohne Nummer (Vorschau grau „Rechnungsnummer“). */
export function verwendungszweck(doc: BelegDokument): string {
  if (doc.nummer) return doc.nummer;
  if (doc.nummer === '') return zweckOhneNummer(doc);
  return doc.nummer_vorschau ?? '';
}

/** Titel der Belegart; ein Stornobeleg heißt „Stornorechnung“, „Storno-Quittung“ bzw. „Storno-Eigenbeleg“. */
export function belegTitel(doc: Pick<BelegDokument, 'art' | 'storno_von'>): string {
  if (!doc.storno_von) return ARTEN[doc.art].label;
  return doc.art === 'rechnung' ? 'Stornorechnung' : `Storno-${ARTEN[doc.art].label}`;
}

/** Bausteine, wie sie für dieses Dokument gedruckt werden: Ein Stornobeleg fordert nicht zur Zahlung auf (ohne „Zahlung“). */
export const bausteineFuer = <T extends { typ: string }>(doc: Pick<BelegDokument, 'storno_von'>, bausteine: readonly T[]): T[] =>
  doc.storno_von ? bausteine.filter((b) => b.typ !== 'zahlung') : [...bausteine];

/* ---------- Platzhalter (§7.0: {kunde}, {nr}, {summe}, {faellig} …) ---------- */

export const PLATZHALTER = [
  ['kunde', 'Name des Kunden / Empfängers'],
  ['nr', 'Belegnummer'],
  ['art', 'Belegart (Rechnung, Quittung …)'],
  ['datum', 'Belegdatum'],
  ['leistungsdatum', 'Leistungsdatum oder -zeitraum'],
  ['faellig', 'Fällig am / gültig bis'],
  ['summe', 'Gesamtbetrag'],
  ['betrag_worte', 'Betrag in Worten'],
  ['betreff', 'Betreff des Belegs'],
  ['einleitung', 'Einleitungstext aus der Maske'],
  ['schlusstext', 'Schlusstext aus der Maske'],
  ['zahlungsziel', 'Zahlungsziel in Tagen'],
  ['firma', 'Firmenname'],
  ['inhaber', 'Inhaber'],
  ['strasse', 'Straße (Firma)'],
  ['plz', 'PLZ (Firma)'],
  ['ort', 'Ort (Firma)'],
  ['steuernummer', 'Steuernummer'],
  ['telefon', 'Telefon'],
  ['email', 'E-Mail'],
  ['web', 'Website'],
  ['bank', 'Bank'],
  ['iban', 'IBAN'],
  ['bic', 'BIC'],
] as const;

export type PlatzhalterName = (typeof PLATZHALTER)[number][0];

/** Kurzer, lesbarer Name eines Platzhalters (Marke in der Bausteinliste statt „{kunde}“). */
export const PLATZHALTER_KURZ: Readonly<Record<PlatzhalterName, string>> = {
  kunde: 'Kunde',
  nr: 'Nummer',
  art: 'Belegart',
  datum: 'Datum',
  leistungsdatum: 'Leistungsdatum',
  faellig: 'Fällig am',
  summe: 'Betrag',
  betrag_worte: 'Betrag in Worten',
  betreff: 'Betreff',
  einleitung: 'Einleitung',
  schlusstext: 'Schlusstext',
  zahlungsziel: 'Zahlungsziel',
  firma: 'Firma',
  inhaber: 'Inhaber',
  strasse: 'Straße',
  plz: 'PLZ',
  ort: 'Ort',
  steuernummer: 'Steuernummer',
  telefon: 'Telefon',
  email: 'E-Mail',
  web: 'Website',
  bank: 'Bank',
  iban: 'IBAN',
  bic: 'BIC',
};
const NAMEN = new Set<string>(PLATZHALTER.map(([n]) => n));
export const istPlatzhalter = (n: string): n is PlatzhalterName => NAMEN.has(n);

export type Textteil = { art: 'text'; text: string } | { art: 'platzhalter'; name: PlatzhalterName };

/** Text mit Platzhaltern zerlegen; unbekannte {namen} bleiben Text. */
export function zerlegen(text: string): Textteil[] {
  const teile: Textteil[] = [];
  for (const stueck of String(text ?? '').split(/(\{\w+\})/)) {
    if (!stueck) continue;
    const m = /^\{(\w+)\}$/.exec(stueck);
    if (m && istPlatzhalter(m[1])) teile.push({ art: 'platzhalter', name: m[1] });
    else teile.push({ art: 'text', text: stueck });
  }
  return teile;
}

/** Platzhalter mit Werten des Belegs (nicht der Firma): im Blanko-Formular eine Schreiblinie statt eines Werts.
 *  {art}, {einleitung} und {schlusstext} bleiben Text (Belegart bzw. Standardtexte der Art). */
export const BELEG_PLATZHALTER: ReadonlySet<PlatzhalterName> = new Set<PlatzhalterName>([
  'kunde',
  'nr',
  'datum',
  'leistungsdatum',
  'faellig',
  'summe',
  'betrag_worte',
  'betreff',
  'zahlungsziel',
]);
const KEINE_LUECKEN: ReadonlySet<PlatzhalterName> = new Set();

/** Platzhalter, die als Schreiblinie gedruckt werden (nur im Blanko-Formular, sonst keine). */
export const luecken = (doc: Pick<BelegDokument, 'blanko'>): ReadonlySet<PlatzhalterName> => (doc.blanko ? BELEG_PLATZHALTER : KEINE_LUECKEN);

/** Werte aller Platzhalter für ein Dokument (Klartext, unmaskiert). Blanko: Werte des Belegs leer (Vorschau und PDF
 *  drucken dort eine Linie, siehe `luecken`). */
export function platzhalterWerte(doc: BelegDokument): Record<PlatzhalterName, string> {
  const w = platzhalterWerteRoh(doc);
  if (doc.blanko) for (const n of BELEG_PLATZHALTER) w[n] = '';
  return w;
}

function platzhalterWerteRoh(doc: BelegDokument): Record<PlatzhalterName, string> {
  const F = doc.firma;
  const s = belegSumme(doc);
  return {
    kunde: empfaenger(doc).anzeige,
    nr: doc.nummer ?? doc.nummer_vorschau ?? '',
    art: belegTitel(doc),
    datum: datumText(doc.datum),
    leistungsdatum: leistungText(doc),
    faellig: datumText(doc.faellig_am),
    summe: formatBetrag(s),
    betrag_worte: betragInWorten(s),
    betreff: doc.betreff,
    einleitung: doc.einleitung,
    schlusstext: doc.schlusstext,
    zahlungsziel: doc.faellig_am && doc.datum ? String(Math.max(0, tageZwischen(doc.datum, doc.faellig_am))) : '',
    firma: F.name,
    inhaber: F.inhaber,
    strasse: F.strasse,
    plz: F.plz,
    ort: F.ort,
    steuernummer: F.steuernummer,
    telefon: F.telefon,
    email: F.email,
    web: F.web,
    bank: F.bank,
    iban: F.iban ? ibanFormat(F.iban) : '',
    bic: F.bic,
  };
}

/** Platzhalter als Klartext ersetzen (fehlende Nummer im Entwurf ⇒ „Entwurf“; `entwurf` false = ohne Nummer
 *  ausgestellt, {nr} bleibt leer), Leerzeilen am Rand entfernt. */
export function ersetzen(text: string, werte: Record<PlatzhalterName, string>, entwurf = true): string {
  return zerlegen(text)
    .map((t) => (t.art === 'text' ? t.text : t.name === 'nr' && !werte.nr && entwurf ? 'Entwurf' : werte[t.name]))
    .join('')
    .replace(/[ \t]+(\n|$)/g, '$1')
    .replace(/^\n+|\n+$/g, '');
}

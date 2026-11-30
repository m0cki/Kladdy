/* Vorlagen-Modell für den Typst-Satz (ANLEITUNG §7.8, Typst-Umstieg Phase 2, Entscheidung vom 30.11.2026).
 *
 * Eine Vorlage besteht aus
 * - dem **Design** (fester Rahmen: Kopf mit Logo, Anschriftfeld, Belegdaten, Fußzeile; je Art 'klassisch', bei der
 *   Quittung auch 'formular' = Quittungsblock; Liste wie bisher in standard.ts),
 * - der **Gestaltung** (Akzentfarbe, sonst die der App; Logo an/aus; eigene Zeile in der Fußzeile) und
 * - einer geordneten Liste von **Abschnitten** zwischen Kopf und Fuß, die man ein- und ausschalten, umsortieren und
 *   deren Texte man ändern kann (Platzhalter wie {kunde}, {nr}, {summe}, {faellig}; Formatierung <b>, <i>, <u>).
 * Jeder Abschnittstyp außer „Freitext“ steht genau einmal in der Liste (ausgeschaltete auch). Pflichtabschnitte
 * (PFLICHT_ABSCHNITTE) lassen sich nicht ausschalten; die Pflichtangaben des Rahmens (Nummer, Datum, Steuernummer,
 * § 19-Hinweis, Aussteller, Empfänger) druckt das Design immer.
 *
 * Alte Vorlagen (`vorlagen.bloecke_json`, Bausteine aus bausteine.ts) bleiben unverändert in der Datenbank und werden
 * beim Lesen mit `ausBausteinen` übersetzt (reine Funktion, Zuordnung siehe ANLEITUNG §7.8). Gespeichert wird das neue
 * Modell zusätzlich in `vorlagen.abschnitte_json` (Migration 0014); `bloecke_json` wird dabei nie überschrieben.
 *
 * `druckBausteine` bildet ab, was ein Design mit seinen Abschnitten druckt, in Bausteinen ausgedrückt: So prüfen der
 * Pflichtangaben-Check (pflicht.ts), GiroCode- und Bank-Hinweise unverändert gegen das, was wirklich gedruckt wird.
 * Tests: abschnitte.test.ts */
import { DATENSCHUTZ_TEXT, aufloesen, type Baustein } from './bausteine';
import type { Belegart } from './dokument';
import { klartext } from './formatierung';
import { STANDARD_DESIGN, designSchluessel } from './standard';

export const ABSCHNITT_TYPEN = [
  'betreff',
  'einleitung',
  'quittungsangaben',
  'eigenbelegangaben',
  'positionen',
  'summe',
  'betrag_in_worten',
  'zahlung',
  'freitext',
  'schlusstext',
  'gruss',
  'unterschrift',
  'datenschutz',
] as const;

export type AbschnittTyp = (typeof ABSCHNITT_TYPEN)[number];
export const istAbschnittTyp = (v: unknown): v is AbschnittTyp => typeof v === 'string' && (ABSCHNITT_TYPEN as readonly string[]).includes(v);

/** Ein Abschnitt, wie er in `abschnitte_json` und im Schnappschuss (Version 2) steht. */
export interface Abschnitt {
  typ: AbschnittTyp;
  /** gedruckt (Pflichtabschnitte immer) */
  an: boolean;
  /** nur Abschnitte mit Text (ABSCHNITTE[typ].text): Markup mit Platzhaltern */
  text?: string;
  /** nur „Zahlung“: GiroCode drucken (nur auf offenen Rechnungen) */
  girocode?: boolean;
}

export interface VorlagenGestaltung {
  /** '#rrggbb' oder null = Akzentfarbe der App */
  akzent: string | null;
  logo: boolean;
  /** eigene Zeile in der Fußzeile ('' = keine) */
  fusszeile: string;
}

export interface BelegVorlage {
  /** Version des Modells (abschnitte_json, Schnappschuss) */
  version: 1;
  /** Design-Schlüssel der Art (standard.ts) */
  design: string;
  gestaltung: VorlagenGestaltung;
  abschnitte: Abschnitt[];
}

export const MODELL_VERSION = 1 as const;
/** Grenzen beim Speichern (vorlagePruefen) */
export const MAX_ABSCHNITTE = 40;
export const MAX_FREITEXTE = 20;
export const MAX_TEXT = 5_000;
export const MAX_FUSSZEILE = 300;

export interface AbschnittInfo {
  name: string;
  beschreibung: string;
  /** hat einen änderbaren Text */
  text: boolean;
  /** darf mehrfach vorkommen (nur Freitext) */
  mehrfach?: boolean;
  /** nur für diese Arten (sonst alle) */
  arten?: readonly Belegart[];
}

export const ABSCHNITTE: Readonly<Record<AbschnittTyp, AbschnittInfo>> = {
  betreff: { name: 'Betreff', beschreibung: 'Betreffzeile in Fett', text: true },
  einleitung: { name: 'Einleitung', beschreibung: 'Anrede und Einleitungstext', text: true },
  quittungsangaben: { name: 'Quittungsangaben', beschreibung: 'Betrag, Datum, Zahlungsart, erhalten von, für', text: false, arten: ['quittung'] },
  eigenbelegangaben: {
    name: 'Eigenbeleg-Angaben',
    beschreibung: 'Betrag, Datum, Empfänger, Zweck und Grund',
    text: false,
    arten: ['eigenbeleg'],
  },
  positionen: { name: 'Positionen', beschreibung: 'Tabelle der Leistungen mit Menge und Preis', text: false },
  summe: { name: 'Gesamtbetrag', beschreibung: 'Summenzeile, Betrag in Akzentfarbe', text: false },
  betrag_in_worten: { name: 'Betrag in Worten', beschreibung: 'z. B. „einhundertdreiundfünfzig Euro“', text: false },
  zahlung: { name: 'Zahlung & GiroCode', beschreibung: 'Zahlungshinweis, Bankverbindung und QR-Code', text: true, arten: ['rechnung'] },
  freitext: { name: 'Freitext', beschreibung: 'Beliebiger Text mit Platzhaltern', text: true, mehrfach: true },
  schlusstext: { name: 'Schlusstext', beschreibung: 'Text nach den Angaben (Standard: Schlusstext der Maske)', text: true },
  gruss: { name: 'Grußformel', beschreibung: 'z. B. „Mit freundlichen Grüßen“ und Name', text: true },
  unterschrift: { name: 'Unterschrift', beschreibung: 'Linien für Ort, Datum und Unterschrift', text: false },
  datenschutz: {
    name: 'Datenschutzhinweis',
    beschreibung: 'Kurz: wofür du die Kundendaten speicherst (DSGVO)',
    text: true,
    arten: ['rechnung', 'quittung', 'angebot'],
  },
};

/** Gibt es den Abschnitt für die Art? */
export const abschnittErlaubt = (art: Belegart, typ: AbschnittTyp): boolean => {
  const arten = ABSCHNITTE[typ].arten;
  return !arten || arten.includes(art);
};

/**
 * Pflichtabschnitte je Art: immer an, lassen sich nicht ausschalten (§2.3, § 14 Abs. 4 UStG, § 33 UStDV, pflicht.ts).
 * - Rechnung: Menge und Art der Leistung (Positionen) und Entgelt (Gesamtbetrag).
 * - Angebot: keine Rechnung, ohne Positionen und Summe aber kein Angebot (Entscheidung vom 30.11.2026).
 * - Quittung: Quittungsangaben (Datum, Betrag, Zahlungsart, erhalten von, für).
 * - Eigenbeleg: Eigenbeleg-Angaben (Datum, Betrag, Empfänger, Zweck, Grund) und Unterschrift.
 * Nummer, Datum, Steuernummer, § 19-Hinweis bzw. Steuerangaben, Aussteller und Empfänger druckt das Design immer.
 */
export const PFLICHT_ABSCHNITTE: Readonly<Record<Belegart, readonly AbschnittTyp[]>> = {
  rechnung: ['positionen', 'summe'],
  angebot: ['positionen', 'summe'],
  quittung: ['quittungsangaben'],
  eigenbeleg: ['eigenbelegangaben', 'unterschrift'],
};

export const istPflichtAbschnitt = (art: Belegart, typ: AbschnittTyp): boolean => PFLICHT_ABSCHNITTE[art].includes(typ);

export const ZAHLUNG_TEXT = 'Bitte überweisen Sie {summe} bis zum {faellig} unter Angabe der Rechnungsnummer.';
export const GUELTIG_TEXT = 'Dieses Angebot ist gültig bis zum {faellig}.';

/** Standardtext eines Abschnitts (für neue und ergänzte Abschnitte). */
export function standardText(art: Belegart, typ: AbschnittTyp): string {
  switch (typ) {
    case 'betreff':
      return '{betreff}';
    case 'einleitung':
      return art === 'rechnung' || art === 'angebot' ? 'Guten Tag,\n{einleitung}' : '{einleitung}';
    case 'zahlung':
      return ZAHLUNG_TEXT;
    case 'schlusstext':
      return '{schlusstext}';
    case 'gruss':
      return 'Mit freundlichen Grüßen\n{inhaber}';
    case 'datenschutz':
      return DATENSCHUTZ_TEXT;
    default:
      return '';
  }
}

/** Neuer Abschnitt mit Standardwerten. */
export function neuerAbschnitt(art: Belegart, typ: AbschnittTyp, an = true): Abschnitt {
  const a: Abschnitt = { typ, an: an || istPflichtAbschnitt(art, typ) };
  if (ABSCHNITTE[typ].text) a.text = standardText(art, typ);
  if (typ === 'zahlung') a.girocode = true;
  return a;
}

/* ---------- Standard je Art und Design ---------- */

type Eintrag = AbschnittTyp | [AbschnittTyp, boolean] | { typ: AbschnittTyp; an: boolean; text: string };

/** Reihenfolge und Schalter der mitgelieferten Designs (wie die bisherigen Standardvorlagen in standard.ts). Die Liste
 *  enthält jeden Abschnitt der Art genau einmal (ausgeschaltete mit `false`); Freitexte nach Bedarf. */
const STANDARD: Readonly<Record<Belegart, Readonly<Record<string, readonly Eintrag[]>>>> = {
  rechnung: {
    klassisch: [
      'betreff',
      'einleitung',
      'positionen',
      'summe',
      ['betrag_in_worten', false],
      'zahlung',
      'schlusstext',
      'gruss',
      ['unterschrift', false],
      ['datenschutz', false],
    ],
  },
  angebot: {
    klassisch: [
      'betreff',
      'einleitung',
      'positionen',
      'summe',
      ['betrag_in_worten', false],
      { typ: 'freitext', an: true, text: GUELTIG_TEXT },
      'schlusstext',
      'gruss',
      ['unterschrift', false],
      ['datenschutz', false],
    ],
  },
  quittung: {
    klassisch: [
      ['betreff', false],
      ['einleitung', false],
      'quittungsangaben',
      'betrag_in_worten',
      ['positionen', false],
      ['summe', false],
      'schlusstext',
      ['gruss', false],
      'unterschrift',
      ['datenschutz', false],
    ],
    formular: [
      ['betreff', false],
      ['einleitung', false],
      'quittungsangaben',
      ['betrag_in_worten', false],
      ['positionen', false],
      ['summe', false],
      'schlusstext',
      ['gruss', false],
      'unterschrift',
      ['datenschutz', false],
    ],
  },
  eigenbeleg: {
    klassisch: [
      ['betreff', false],
      ['einleitung', false],
      'eigenbelegangaben',
      'betrag_in_worten',
      ['positionen', false],
      ['summe', false],
      ['schlusstext', false],
      ['gruss', false],
      'unterschrift',
    ],
  },
};

/** Standard-Gestaltung: Logo im A4-Kopf (wie der bisherige Baustein „Kopf mit Logo“), auf A5 ohne. */
export const standardGestaltung = (art: Belegart): VorlagenGestaltung => ({
  akzent: null,
  logo: art === 'rechnung' || art === 'angebot',
  fusszeile: '',
});

function eintragZuAbschnitt(art: Belegart, e: Eintrag): Abschnitt {
  if (typeof e === 'string') return neuerAbschnitt(art, e, true);
  if (Array.isArray(e)) return neuerAbschnitt(art, e[0], e[1]);
  return { ...neuerAbschnitt(art, e.typ, e.an), text: e.text };
}

/** Abschnitte eines mitgelieferten Designs (neue Objekte); unbekanntes Design ⇒ 'klassisch'. */
export function standardAbschnitte(art: Belegart, design: string = STANDARD_DESIGN): Abschnitt[] {
  const d = designSchluessel(art, design);
  const liste = STANDARD[art][d] ?? STANDARD[art][STANDARD_DESIGN];
  return liste.map((e) => eintragZuAbschnitt(art, e));
}

/** Mitgeliefertes Design als Vorlage (neue Objekte). */
export function standardVorlageNeu(art: Belegart, design: string = STANDARD_DESIGN): BelegVorlage {
  const d = designSchluessel(art, design);
  return { version: MODELL_VERSION, design: d, gestaltung: standardGestaltung(art), abschnitte: standardAbschnitte(art, d) };
}

/** Feste Reihenfolge aller Abschnitte der Art (zum Einordnen ergänzter Abschnitte). */
const reihenfolge = (art: Belegart): AbschnittTyp[] => [
  ...new Set([...STANDARD[art][STANDARD_DESIGN].map((e) => eintragZuAbschnitt(art, e).typ), ...ABSCHNITT_TYPEN.filter((t) => abschnittErlaubt(art, t))]),
];

/* ---------- Normalisieren ---------- */

/**
 * Liste in die gültige Form bringen (Ergebnis immer neu, Eingabe unverändert):
 * 1. unbekannte und für die Art nicht erlaubte Abschnitte fallen weg;
 * 2. jeder Typ außer Freitext genau einmal: die erste Stelle zählt, an = irgendeiner an, Text und GiroCode vom ersten
 *    eingeschalteten (sonst vom ersten);
 * 3. Pflichtabschnitte sind an;
 * 4. fehlende Typen werden ergänzt (Pflicht an, sonst aus) und nach der festen Reihenfolge eingeordnet: hinter den
 *    letzten vorhandenen Abschnitt, der in der Reihenfolge davor steht;
 * 5. Texte sind Zeichenketten (fehlt ⇒ Standardtext), GiroCode nur bei „Zahlung“.
 */
export function normalisieren(art: Belegart, liste: readonly Partial<Abschnitt>[]): Abschnitt[] {
  const out: Abschnitt[] = [];
  const index = new Map<AbschnittTyp, number>();
  const textHat = (a: Partial<Abschnitt>) => typeof a.text === 'string';
  for (const roh of liste) {
    if (!roh || !istAbschnittTyp(roh.typ) || !abschnittErlaubt(art, roh.typ)) continue;
    const typ = roh.typ;
    const info = ABSCHNITTE[typ];
    const an = roh.an !== false;
    const neu: Abschnitt = { typ, an };
    if (info.text) neu.text = textHat(roh) ? (roh.text as string) : standardText(art, typ);
    if (typ === 'zahlung') neu.girocode = roh.girocode !== false;
    const i = info.mehrfach ? undefined : index.get(typ);
    if (i === undefined) {
      if (!info.mehrfach) index.set(typ, out.length);
      out.push(neu);
      continue;
    }
    // doppelt: erste Stelle bleibt; ist sie aus und diese an, gelten Text und GiroCode von dieser
    const alt = out[i];
    if (!alt.an && an) out[i] = { ...neu, an: true };
  }
  for (const a of out) if (istPflichtAbschnitt(art, a.typ)) a.an = true;
  const folge = reihenfolge(art);
  for (const typ of folge) {
    if (ABSCHNITTE[typ].mehrfach || out.some((a) => a.typ === typ)) continue;
    const neu = neuerAbschnitt(art, typ, false);
    const vorher = folge.slice(0, folge.indexOf(typ));
    let stelle = 0;
    for (let i = out.length - 1; i >= 0; i--) {
      if (vorher.includes(out[i].typ)) {
        stelle = i + 1;
        break;
      }
    }
    out.splice(stelle, 0, neu);
  }
  return out;
}

/** Vorlage normalisieren: Design der Art, Akzent nur '#rrggbb', Abschnitte wie `normalisieren`. */
export function vorlageNormalisieren(art: Belegart, v: { design?: unknown; gestaltung?: Partial<VorlagenGestaltung> | null; abschnitte?: readonly Partial<Abschnitt>[] }): BelegVorlage {
  const g = v.gestaltung ?? {};
  const std = standardGestaltung(art);
  return {
    version: MODELL_VERSION,
    design: designSchluessel(art, v.design),
    gestaltung: {
      akzent: typeof g.akzent === 'string' && /^#[0-9a-f]{6}$/i.test(g.akzent) ? g.akzent.toLowerCase() : null,
      logo: typeof g.logo === 'boolean' ? g.logo : std.logo,
      fusszeile: typeof g.fusszeile === 'string' ? g.fusszeile : '',
    },
    abschnitte: normalisieren(art, v.abschnitte ?? []),
  };
}

/* ---------- Lesen und Prüfen ---------- */

const istObjekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** `abschnitte_json` bzw. der Vorlagen-Teil eines Schnappschusses ⇒ Vorlage. Lesen schlägt nie fehl: Unbekanntes fällt
 *  weg, Fehlendes wird ergänzt. null = kein lesbares Modell (dann gilt `bloecke_json`). */
export function vorlageAusJson(art: Belegart, json: unknown): BelegVorlage | null {
  let roh: unknown = json;
  if (typeof json === 'string') {
    try {
      roh = JSON.parse(json);
    } catch {
      return null;
    }
  }
  if (!istObjekt(roh) || !Array.isArray(roh.abschnitte)) return null;
  const abschnitte = roh.abschnitte.flatMap((a): Partial<Abschnitt>[] => {
    if (!istObjekt(a) || !istAbschnittTyp(a.typ)) return [];
    const x: Partial<Abschnitt> = { typ: a.typ, an: a.an !== false };
    if (typeof a.text === 'string') x.text = a.text;
    if (typeof a.girocode === 'boolean') x.girocode = a.girocode;
    return [x];
  });
  const g = istObjekt(roh.gestaltung) ? (roh.gestaltung as Partial<VorlagenGestaltung>) : null;
  return vorlageNormalisieren(art, { design: roh.design, gestaltung: g, abschnitte });
}

/** Vor dem Speichern prüfen; null = in Ordnung, sonst die Meldung. */
export function vorlagePruefen(art: Belegart, v: BelegVorlage): string | null {
  if (v.abschnitte.length > MAX_ABSCHNITTE) return `Höchstens ${MAX_ABSCHNITTE} Abschnitte.`;
  if (v.abschnitte.filter((a) => a.typ === 'freitext').length > MAX_FREITEXTE) return `Höchstens ${MAX_FREITEXTE} Freitexte.`;
  for (const a of v.abschnitte) {
    if (!abschnittErlaubt(art, a.typ)) return `Den Abschnitt „${ABSCHNITTE[a.typ].name}“ gibt es hier nicht.`;
    if (istPflichtAbschnitt(art, a.typ) && !a.an) return `„${ABSCHNITTE[a.typ].name}“ ist Pflicht und lässt sich nicht ausschalten.`;
    if ((a.text ?? '').length > MAX_TEXT) return `Der Text in „${ABSCHNITTE[a.typ].name}“ ist länger als ${MAX_TEXT} Zeichen.`;
  }
  for (const t of ABSCHNITT_TYPEN) {
    if (ABSCHNITTE[t].mehrfach) continue;
    if (v.abschnitte.filter((a) => a.typ === t).length > 1) return `„${ABSCHNITTE[t].name}“ steht mehrfach in der Vorlage.`;
  }
  if (v.gestaltung.akzent !== null && !/^#[0-9a-f]{6}$/i.test(v.gestaltung.akzent)) return 'Die Akzentfarbe muss im Format #rrggbb sein.';
  if (v.gestaltung.fusszeile.length > MAX_FUSSZEILE) return `Die Fußzeile ist länger als ${MAX_FUSSZEILE} Zeichen.`;
  return null;
}

/* ---------- Alte Bausteine ⇒ neues Modell ---------- */

/**
 * Bausteine einer alten Vorlage (bloecke_json) ins neue Modell übersetzen. Reine Funktion, ändert nichts.
 * Zuordnung (ANLEITUNG §7.8):
 * - kopf, firmenblock, absenderzeile, anschrift_meta, titel, steuerhinweis, fusszeile, rahmen ⇒ Design (Logo aus
 *   „Kopf“/„Firmenkopf“ ⇒ Gestaltung „Logo“); Rahmen + Firmenkopf in Versalien auf der Quittung ⇒ Design „Formular“;
 * - trennlinie, abstand ⇒ entfallen (Abstände und Linien setzt das Design);
 * - betreff ⇒ Betreff (Text); text ⇒ Einleitung (erster mit {einleitung}), Schlusstext (erster mit {schlusstext}),
 *   sonst Freitext (Text bleibt, auch leer); gruss, datenschutz ⇒ gleichnamig (Text);
 * - positionen, summe ⇒ gleichnamig; betrag_worte ⇒ Betrag in Worten;
 * - zahlung ⇒ Zahlung (Zahlungshinweis, GiroCode = „qr“);
 * - quittung_felder, eigenbeleg_felder ⇒ Quittungs- bzw. Eigenbeleg-Angaben, „Betrag in Worten“ darin ⇒ eigener
 *   Abschnitt direkt dahinter;
 * - unterschrift ⇒ Unterschrift;
 * - ausgeblendet (`aus`) ⇒ an: false; Reihenfolge bleibt; Unbekanntes fällt weg (bloecke_json bleibt unberührt).
 * Einstellungen nur zur Gestaltung eines Bausteins (Größen, Linien, Spalten, Beschriftungen, Stil) entfallen.
 */
export function ausBausteinen(art: Belegart, bausteine: readonly Baustein[]): BelegVorlage {
  const liste: Partial<Abschnitt>[] = [];
  let logo = false;
  let rahmen = false;
  let firmenkopfVersal = false;
  let einleitung = false;
  let schluss = false;
  for (const b of bausteine) {
    if (!b || typeof b !== 'object') continue;
    let r: ReturnType<typeof aufloesen>;
    try {
      r = aufloesen(b);
    } catch {
      continue; // unbekannter Typ: fällt weg
    }
    const an = !b.aus;
    switch (b.typ) {
      case 'kopf':
        if (an && r.an('logo')) logo = true;
        break;
      case 'firmenblock':
        if (an && r.an('logo')) logo = true;
        if (an && r.an('versal')) firmenkopfVersal = true;
        break;
      case 'rahmen':
        if (an) rahmen = true;
        break;
      case 'absenderzeile':
      case 'anschrift_meta':
      case 'titel':
      case 'steuerhinweis':
      case 'fusszeile':
      case 'trennlinie':
      case 'abstand':
        break;
      case 'betreff':
        liste.push({ typ: 'betreff', an, text: r.text('text') });
        break;
      case 'text': {
        const text = r.text('text');
        const klar = klartext(text);
        if (!einleitung && klar.includes('{einleitung}')) {
          einleitung = true;
          liste.push({ typ: 'einleitung', an, text });
        } else if (!schluss && klar.includes('{schlusstext}')) {
          schluss = true;
          liste.push({ typ: 'schlusstext', an, text });
        } else liste.push({ typ: 'freitext', an, text });
        break;
      }
      case 'positionen':
        liste.push({ typ: 'positionen', an });
        break;
      case 'summe':
        liste.push({ typ: 'summe', an });
        break;
      case 'betrag_worte':
        liste.push({ typ: 'betrag_in_worten', an });
        break;
      case 'zahlung':
        liste.push({ typ: 'zahlung', an, text: r.text('text'), girocode: r.an('qr') });
        break;
      case 'quittung_felder':
        liste.push({ typ: 'quittungsangaben', an }, { typ: 'betrag_in_worten', an: an && r.an('worte') });
        break;
      case 'eigenbeleg_felder':
        liste.push({ typ: 'eigenbelegangaben', an }, { typ: 'betrag_in_worten', an: an && r.an('worte') });
        break;
      case 'gruss':
        liste.push({ typ: 'gruss', an, text: r.text('text') });
        break;
      case 'unterschrift':
        liste.push({ typ: 'unterschrift', an });
        break;
      case 'datenschutz':
        liste.push({ typ: 'datenschutz', an, text: r.text('text') });
        break;
    }
  }
  const design = art === 'quittung' && rahmen && firmenkopfVersal ? 'formular' : STANDARD_DESIGN;
  return vorlageNormalisieren(art, { design, gestaltung: { akzent: null, logo, fusszeile: '' }, abschnitte: liste });
}

/* ---------- Was das Design druckt, als Bausteine (Pflichtangaben-Check, Hinweise) ---------- */

/** Absenderzeile der A5-Designs (§ 33 UStDV: Name und Anschrift des Ausstellers) wie im Typst-Satz. */
const AUSGESTELLT_QUITTUNG = 'Ausgestellt von {firma} · {strasse} · {plz} {ort}\nInh. {inhaber} · Steuernr. {steuernummer}';
const AUSGESTELLT_EIGENBELEG = 'Ausgestellt von {inhaber} · {firma} · {strasse} · {plz} {ort}';

/**
 * Bausteine, die das Design mit diesen Abschnitten druckt (nur eingeschaltete Abschnitte; Rahmen, Kopf, Belegdaten
 * und Fußzeile wie im Typst-Satz src-tauri/typst/*.typ). Für pflichtCheck, vorlageZeigtGirocode und bankHinweise.
 */
export function druckBausteine(art: Belegart, v: BelegVorlage): Baustein[] {
  const an = v.abschnitte.filter((a) => a.an);
  const worte = an.some((a) => a.typ === 'betrag_in_worten');
  const formular = art === 'quittung' && v.design === 'formular';
  const fluss = an.map((a): Baustein => {
    switch (a.typ) {
      case 'betreff':
        return { typ: 'betreff', text: a.text ?? '' };
      case 'einleitung':
      case 'freitext':
      case 'schlusstext':
        return { typ: 'text', text: a.text ?? '' };
      case 'quittungsangaben':
        return { typ: 'quittung_felder', stil: formular ? 'formular' : 'kacheln', worte };
      case 'eigenbelegangaben':
        return { typ: 'eigenbeleg_felder', worte };
      case 'betrag_in_worten':
        return { typ: 'betrag_worte' };
      case 'zahlung':
        return { typ: 'zahlung', text: a.text ?? '', qr: a.girocode !== false, bank: true };
      case 'gruss':
        return { typ: 'gruss', text: a.text ?? '' };
      case 'datenschutz':
        return { typ: 'datenschutz', text: a.text ?? '' };
      default:
        return { typ: a.typ };
    }
  });
  if (art === 'rechnung' || art === 'angebot') {
    const rechnung = art === 'rechnung';
    return [
      { typ: 'kopf', logo: v.gestaltung.logo, claim: '{inhaber}' },
      { typ: 'absenderzeile' },
      { typ: 'anschrift_meta', nr: true, datum: true, leistung: rechnung, kundennr: true, steuernr: rechnung, faellig: !rechnung },
      { typ: 'titel', text: '{art} {nr}' },
      ...fluss,
      { typ: 'steuerhinweis' },
      { typ: 'fusszeile' },
    ];
  }
  if (formular) {
    return [{ typ: 'rahmen' }, { typ: 'firmenblock', logo: v.gestaltung.logo }, { typ: 'titel', text: '{art}', versal: true }, ...fluss, { typ: 'steuerhinweis' }];
  }
  if (art === 'quittung') {
    return [
      { typ: 'titel', text: '{art}', rechts: 'Nr. {nr}', stil: 'akzent', linie: true },
      ...fluss,
      { typ: 'steuerhinweis' },
      { typ: 'absenderzeile', text: AUSGESTELLT_QUITTUNG, linie: false },
    ];
  }
  return [
    { typ: 'titel', text: '{art}', rechts: 'Nr. {nr}', stil: 'akzent', linie: true },
    ...fluss,
    { typ: 'absenderzeile', text: AUSGESTELLT_EIGENBELEG, linie: false },
  ];
}

/** Zeigt die Vorlage den GiroCode (Abschnitt „Zahlung“ an, GiroCode an)? */
export const vorlageMitGirocode = (v: BelegVorlage): boolean => v.abschnitte.some((a) => a.typ === 'zahlung' && a.an && a.girocode !== false);

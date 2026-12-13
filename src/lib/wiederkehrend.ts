/* Wiederkehrende Zahlungen (ANLEITUNG §6.3, §6.10, Entscheidung vom 13.12.2026): einmal hinterlegt (Handy monatlich,
 * Versicherung jährlich, Winterdienst-Vertrag …), gepflegt in Einstellungen › Ein- & Ausgänge, fällig in
 * Ein- & Ausgänge › „Fällig“. Gebucht wird nie automatisch (Ist-Prinzip): „Buchen“ öffnet die eine Erfassen-Schublade
 * vorbelegt, Rust bucht und rückt die Fälligkeit in derselben Transaktion weiter (src-tauri/src/liquiditaet.rs).
 * Tabelle, Spalten und Commands heißen weiter `wiederkehrend`; Termine, Fälligkeit und Vorlage in lib/liquiditaet.ts.
 * Hier nur reine Logik (mit Vitest getestet, wiederkehrend.test.ts): Formular der Einstellungen prüfen, Daten für die
 * Rust-Commands, Vorbelegung der Schublade, Texte; dazu „Wiederholen“ und „Zuordnen“ vorhandener Buchungen (Fenster,
 * Reihenfolge der Vorschläge, Vorschlag an die Einstellungen). */
import { datumKurz, type BuchungDaten, type BuchungTyp, type Zahlungsart } from './buchungen';
import type { Vorbelegung } from './erfassen';
import { RHYTHMEN, naechsteFaelligkeit, type Faellig, type Rhythmus, type Wiederkehrend } from './liquiditaet';
import { betragAlsEingabe, parseBetrag } from './money';
import type { WiederkehrendDaten } from './queries/liquiditaet';
import { plusTage } from './zeitraum';

/** wie TEXT_MAX in liquiditaet.rs (Beschreibung und Geschäft) */
export const WK_TEXT_MAX = 80;
/** Höchstbetrag wie BETRAG_MAX in liquiditaet.rs (1 Mio. €) */
export const WK_BETRAG_MAX = 100_000_000;

export const rhythmusText = (r: Rhythmus): string => RHYTHMEN.find((x) => x.value === r)?.label ?? r;

const text = (s: string): string => s.trim().replace(/\s+/g, ' ');
const istDatum = (s: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);

/* ---------- Formular (Einstellungen › Ein- & Ausgänge › Wiederkehrende Zahlungen) ---------- */

export interface WkFormular {
  typ: BuchungTyp;
  name: string;
  /** wie eingegeben */
  betrag: string;
  /** '' = keine Kategorie */
  kategorieId: string;
  /** nur Ausgaben */
  lieferant: string;
  /** nur Einnahmen, '' = kein Kunde */
  kundeId: string;
  /** '' = Vorgabe der Schublade */
  zahlungsart: Zahlungsart | '';
  rhythmus: Rhythmus;
  /** nächste Fälligkeit 'YYYY-MM-DD' */
  datum: string;
  /** beim Ändern: Tag aus der Vorlage und das dazu gezeigte Datum – der Tag (z. B. 31.) bleibt, solange das Datum bleibt */
  tag: number | null;
  datumAlt: string | null;
  aktiv: boolean;
}

export type WkFeld = 'name' | 'betrag' | 'kategorie' | 'lieferant' | 'kunde' | 'datum';

export const neuesWkFormular = (typ: BuchungTyp, heute: string): WkFormular => ({
  typ,
  name: '',
  betrag: '',
  kategorieId: '',
  lieferant: '',
  kundeId: '',
  zahlungsart: typ === 'ausgabe' ? 'bank' : '',
  rhythmus: 'monatlich',
  datum: plusTage(heute, 1),
  tag: null,
  datumAlt: null,
  aktiv: true,
});

export const wkFormularAus = (w: Wiederkehrend): WkFormular => ({
  typ: w.vorlage.typ,
  name: w.vorlage.name,
  betrag: betragAlsEingabe(w.vorlage.betrag_cent),
  kategorieId: w.vorlage.kategorie_id == null ? '' : String(w.vorlage.kategorie_id),
  lieferant: w.vorlage.lieferant ?? '',
  kundeId: w.vorlage.kunde_id == null ? '' : String(w.vorlage.kunde_id),
  zahlungsart: w.vorlage.zahlungsart ?? '',
  rhythmus: w.rhythmus,
  datum: w.naechstes_datum,
  tag: w.vorlage.tag,
  datumAlt: w.naechstes_datum,
  aktiv: w.aktiv,
});

/** Daten einer bestehenden Zahlung (Rückgängig nach dem Löschen legt sie so wieder an). */
export const wkDatenAus = (w: Wiederkehrend): WiederkehrendDaten => ({
  name: w.vorlage.name,
  betrag_cent: w.vorlage.betrag_cent,
  typ: w.vorlage.typ,
  kategorie_id: w.vorlage.kategorie_id,
  rhythmus: w.rhythmus,
  naechstes_datum: w.naechstes_datum,
  tag: w.vorlage.tag,
  aktiv: w.aktiv,
  lieferant: w.vorlage.lieferant,
  kunde_id: w.vorlage.kunde_id,
  zahlungsart: w.vorlage.zahlungsart,
});

export type WkPruefung = { ok: true; daten: WiederkehrendDaten } | { ok: false; fehler: Partial<Record<WkFeld, string>> };

/** Prüft das Formular wie Rust (wiederkehrend_pruefen); Kategorie und Kunde müssen in den Listen stehen. */
export function wkPruefen(
  f: WkFormular,
  kategorien: readonly { id: number; typ: BuchungTyp }[],
  kunden: readonly { id: number }[],
): WkPruefung {
  const fehler: Partial<Record<WkFeld, string>> = {};
  const name = text(f.name);
  if (!name) fehler.name = 'Bitte eine Beschreibung eingeben.';
  else if (name.length > WK_TEXT_MAX) fehler.name = `Höchstens ${WK_TEXT_MAX} Zeichen.`;

  const cent = parseBetrag(f.betrag);
  if (cent === null) fehler.betrag = f.betrag.trim() ? 'Betrag nicht lesbar, z. B. 29,99.' : 'Bitte einen Betrag eingeben.';
  else if (cent <= 0 || cent > WK_BETRAG_MAX) fehler.betrag = 'Bitte einen Betrag zwischen 0,01 € und 1.000.000 € eingeben.';

  let kategorie_id: number | null = null;
  if (f.kategorieId) {
    const k = kategorien.find((x) => x.id === Number(f.kategorieId));
    if (!k) fehler.kategorie = 'Diese Kategorie gibt es nicht (mehr).';
    else if (k.typ !== f.typ) fehler.kategorie = `Bitte eine Kategorie für ${f.typ === 'einnahme' ? 'Einnahmen' : 'Ausgaben'} wählen.`;
    else kategorie_id = k.id;
  }

  let lieferant: string | null = null;
  let kunde_id: number | null = null;
  if (f.typ === 'ausgabe') {
    const l = text(f.lieferant);
    if (l.length > WK_TEXT_MAX) fehler.lieferant = `Höchstens ${WK_TEXT_MAX} Zeichen.`;
    else lieferant = l || null;
  } else if (f.kundeId) {
    const k = kunden.find((x) => x.id === Number(f.kundeId));
    if (!k) fehler.kunde = 'Diesen Kunden gibt es nicht (mehr).';
    else kunde_id = k.id;
  }

  if (!istDatum(f.datum)) fehler.datum = 'Bitte die nächste Fälligkeit wählen.';

  if (Object.keys(fehler).length || cent === null) return { ok: false, fehler };
  return {
    ok: true,
    daten: {
      name,
      betrag_cent: cent,
      typ: f.typ,
      kategorie_id,
      rhythmus: f.rhythmus,
      naechstes_datum: f.datum,
      // der Tag bleibt (31. mit Datum am 28.2.), solange das Datum nicht geändert wurde; sonst der Tag des Datums
      tag: f.datum === f.datumAlt ? f.tag : null,
      aktiv: f.aktiv,
      lieferant,
      kunde_id,
      zahlungsart: f.zahlungsart || null,
    },
  };
}

export const ersterWkFehler = (fehler: Partial<Record<WkFeld, string>>): string =>
  fehler.name ?? fehler.betrag ?? fehler.kategorie ?? fehler.lieferant ?? fehler.kunde ?? fehler.datum ?? 'Bitte die Eingaben prüfen.';

/* ---------- Fällig ⇒ Erfassen-Schublade ---------- */

/** Fälligkeit nach `datum` für diese Zahlung (wie Rust beim Buchen bzw. Überspringen). */
export const wkNaechste = (w: Wiederkehrend, datum: string): string => naechsteFaelligkeit(datum, w.rhythmus, w.vorlage.tag);

/** „Buchen“: die eine Erfassen-Schublade, vorbelegt aus der Vorlage; Datum = Fälligkeit (änderbar). */
export function wkVorbelegung(f: Faellig): Vorbelegung {
  const v = f.w.vorlage;
  return {
    typ: v.typ,
    betrag: v.betrag_cent,
    text: v.name,
    datum: f.datum,
    ...(v.kategorie_id != null ? { kategorie: v.kategorie_id } : {}),
    ...(v.typ === 'ausgabe' && v.lieferant ? { lieferant: v.lieferant } : {}),
    ...(v.typ === 'einnahme' && v.kunde_id != null ? { kunde: v.kunde_id } : {}),
    ...(v.zahlungsart ? { zahlungsart: v.zahlungsart } : {}),
    wiederkehrend: { id: f.w.id, faellig: f.datum, name: v.name, naechste: wkNaechste(f.w, f.datum) },
  };
}

/** „+2 weitere fällig“ bzw. '' */
export const weitereText = (n: number): string => (n <= 0 ? '' : `+${n} weitere fällig`);

/** Menüzähler: „1 Zahlung fällig“ / „3 Zahlungen fällig“ */
export const faelligZaehlerText = (n: number): string => (n === 1 ? '1 Zahlung fällig' : `${n} Zahlungen fällig`);

/* ---------- Vorhandene Buchungen: wiederholen, zuordnen, lösen (Entscheidung vom 13.12.2026) ---------- */

/** Auswahl „Wiederholen“ in der Erfassen-Schublade. */
export type WiederholenWahl = { art: 'nie' } | { art: 'neu'; rhythmus: Rhythmus } | { art: 'zuordnen'; id: number };

export const WIEDERHOLEN_NIE: WiederholenWahl = { art: 'nie' };

/** Was mit der Buchung an Rust geht (BuchungDaten.wiederholen); undefined = nichts. */
export const wiederholenDaten = (w: WiederholenWahl): BuchungDaten['wiederholen'] =>
  w.art === 'neu' ? { art: 'neu', rhythmus: w.rhythmus } : w.art === 'zuordnen' ? { art: 'zuordnen', id: w.id } : undefined;

const tagNummer = (iso: string): number => Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))) / 86_400_000;
const tageAbstand = (a: string, b: string): number => Math.abs(tagNummer(a) - tagNummer(b));

/** Halber Schritt in Tagen (wie im_fenster in liquiditaet.rs): monatlich 15, vierteljährlich 45, halbjährlich 91,
 *  jährlich 182. */
export const fensterTage = (r: Rhythmus): number => Math.floor(((RHYTHMEN.find((x) => x.value === r)?.monate ?? 1) * 365) / 24);

/** Liegt eine zugeordnete Buchung (Zahlungsdatum `datum`) nah genug an der nächsten Fälligkeit, gilt die damit als
 *  gebucht und rückt einen Schritt weiter – sonst wird nur verknüpft (z. B. eine ältere Zahlung nachträglich). */
export const imFenster = (datum: string, naechstes: string, r: Rhythmus): boolean => tageAbstand(datum, naechstes) <= fensterTage(r);

/** Hinweis unter „Wiederholen“: was Speichern damit macht. */
export function wiederholenHinweis(wahl: WiederholenWahl, datum: string, zahlungen: readonly Wiederkehrend[]): string {
  if (wahl.art === 'neu') {
    const tag = istDatum(datum) ? Number(datum.slice(8, 10)) : null;
    const naechste = istDatum(datum) && tag ? naechsteFaelligkeit(datum, wahl.rhythmus, tag) : null;
    return `Speichern legt daraus eine wiederkehrende Zahlung an (${rhythmusText(wahl.rhythmus).toLowerCase()}${naechste ? `, nächste Fälligkeit ${datumKurz(naechste)}` : ''}). Gebucht wird trotzdem nie automatisch.`;
  }
  if (wahl.art === 'zuordnen') {
    const w = zahlungen.find((x) => x.id === wahl.id);
    if (!w) return '';
    if (istDatum(datum) && imFenster(datum, w.naechstes_datum, w.rhythmus))
      return `Die Fälligkeit am ${datumKurz(w.naechstes_datum)} gilt damit als gebucht – nächste am ${datumKurz(wkNaechste(w, w.naechstes_datum))}.`;
    return `Nur verknüpft: die Buchung liegt nicht in der Nähe der nächsten Fälligkeit (${datumKurz(w.naechstes_datum)}), die bleibt.`;
  }
  return '';
}

/** Zusatz im Toast nach dem Speichern: „ · „Handy“ wiederkehrend angelegt, nächste Fälligkeit 28.02.2027“ */
export function wiederholenToast(v: { name: string; naechstes_datum: string; neu: boolean; weitergerueckt: boolean } | undefined): string {
  if (!v) return '';
  if (v.neu) return ` · „${v.name}“ als wiederkehrende Zahlung angelegt, nächste Fälligkeit ${datumKurz(v.naechstes_datum)}`;
  return ` · zu „${v.name}“ zugeordnet${v.weitergerueckt ? `, nächste Fälligkeit ${datumKurz(v.naechstes_datum)}` : ''}`;
}

/** „Als wiederkehrende Zahlung anlegen“ (festgeschriebene Buchung): Formular der Einstellungen aus der Buchung,
 *  nächste Fälligkeit = Zahlungsdatum + ein Schritt (Monatsende gekappt) – der Nutzer passt sie an. */
export function wkFormularAusBuchung(
  b: { typ: BuchungTyp; zahlungsdatum: string; betrag_cent: number; beschreibung: string; kategorie_id: number | null; lieferant: string | null; kunde_id: number | null; zahlungsart: Zahlungsart | null },
  rhythmus: Rhythmus = 'monatlich',
): WkFormular {
  const tag = Number(b.zahlungsdatum.slice(8, 10));
  const datum = naechsteFaelligkeit(b.zahlungsdatum, rhythmus, tag);
  return {
    typ: b.typ,
    name: text(b.beschreibung).slice(0, WK_TEXT_MAX),
    betrag: betragAlsEingabe(b.betrag_cent),
    kategorieId: b.kategorie_id == null ? '' : String(b.kategorie_id),
    lieferant: b.typ === 'ausgabe' ? (b.lieferant ?? '').slice(0, WK_TEXT_MAX) : '',
    kundeId: b.typ === 'einnahme' && b.kunde_id != null ? String(b.kunde_id) : '',
    zahlungsart: b.zahlungsart ?? '',
    rhythmus,
    datum,
    tag,
    datumAlt: datum,
    aktiv: true,
  };
}

/** Vorschlag aus der Schublade an die Einstellungen (Router-State, siehe Wiederkehrend.tsx): Formular und das
 *  Buchungsdatum, von dem aus beim Wechsel des Rhythmus die nächste Fälligkeit neu gerechnet wird. */
export interface WkVorschlag {
  formular: WkFormular;
  basis: string;
}

/** Rhythmus im Vorschlag wechseln: solange das Datum nicht von Hand geändert wurde, wandert es mit. */
export function vorschlagRhythmus(f: WkFormular, basis: string | null, rhythmus: Rhythmus): Partial<WkFormular> {
  if (!basis || f.datum !== f.datumAlt || f.tag == null) return { rhythmus };
  const datum = naechsteFaelligkeit(basis, rhythmus, f.tag);
  return { rhythmus, datum, datumAlt: datum };
}

/* ---------- „Schon gebucht? Zuordnen“ (Ein- & Ausgänge › Fällig) ---------- */

/** Suchfenster um die Fälligkeit (± Tage). */
export const ZUORDNEN_TAGE = 10;

export interface ZuordenbareBuchung {
  id: number;
  nummer: string;
  zahlungsdatum: string;
  betrag_cent: number;
  beschreibung: string;
  lieferant: string | null;
  kunde_name: string | null;
}

/** Nächster Betrag zuerst, dann nächstes Datum, dann Nummer (ID). */
export const zuordenbarSortiert = <T extends Pick<ZuordenbareBuchung, 'id' | 'zahlungsdatum' | 'betrag_cent'>>(liste: readonly T[], betrag: number, faellig: string): T[] =>
  [...liste].sort(
    (a, b) =>
      Math.abs(a.betrag_cent - betrag) - Math.abs(b.betrag_cent - betrag) ||
      tageAbstand(a.zahlungsdatum, faellig) - tageAbstand(b.zahlungsdatum, faellig) ||
      a.id - b.id,
  );

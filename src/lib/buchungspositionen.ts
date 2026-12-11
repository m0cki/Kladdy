/* Buchungspositionen (§5, §6.3, §6.4, Entscheidung vom 11.12.2026): Eine Ausgabe oder eine Einnahme ohne eigenen Beleg
 * lässt sich in Positionen aufteilen – Text und Zeilenbetrag (brutto, wie auf dem Bon), keine Menge, keine Kategorie je
 * Zeile. Gebucht wird der Gesamtbetrag; Auswertung, EÜR und Export rechnen weiter mit der Buchung.
 * Reine Logik ohne Datenbank: Formular-Positionen (PositionenEditor im Modus ohne Menge) prüfen und in die Daten für
 * buchung_anlegen / buchung_aendern umwandeln, verlustfrei zwischen Betragsfeld und Positionen wechseln, die
 * Beschreibung aus den Positionen bilden (wie Rust: „Schrauben und 2 weitere“) und die geladenen Positionen den Zeilen
 * der Liste zuordnen. Rust prüft dasselbe noch einmal (src-tauri/src/buchungspositionen.rs). Tests:
 * buchungspositionen.test.ts */
import { betragAlsEingabe, formatBetrag, parseBetrag } from './money';
import type { PositionFormular } from './rechnungen';

/** Eine Position, wie Rust sie erwartet und wie sie gespeichert ist (Tabelle buchungspositionen). */
export interface BuchungsPosition {
  text: string;
  /** Zeilenbetrag in Cent, > 0 */
  betrag_cent: number;
}

/** Zeile aus lib/queries/buchungen.ts (ladePositionen): Position samt Buchung, in ihrer Reihenfolge. */
export interface GeladenePosition extends BuchungsPosition {
  buchung_id: number;
}

/** Höchstbetrag wie MAX_CENT in lib/buchungen.ts (100 Mio. €). */
const MAX_CENT = 10_000_000_000;
/** Höchstlänge eines Texts (wie Rust). */
export const TEXT_MAX = 500;

/** Position im Formular. Menge 1 und keine Einheit: der PositionenEditor zeigt im Modus `ohneMenge` nur Text und Betrag. */
export const formularPosition = (text = '', cent = 0): PositionFormular => ({
  beschreibung: text,
  menge: '1',
  einheit: '',
  preis: cent > 0 ? betragAlsEingabe(cent) : '',
  kategorieId: null,
});

/** Gespeicherte Positionen ⇒ Formular. */
export const positionenFormular = (liste: readonly BuchungsPosition[]): PositionFormular[] => liste.map((p) => formularPosition(p.text, p.betrag_cent));

/** Ganz leere Zeile (weder Text noch Betrag) – fällt beim Speichern weg. */
const leer = (p: PositionFormular): boolean => !p.beschreibung.trim() && !p.preis.trim();

/** Summe der Zeilenbeträge in Cent; leere oder unlesbare Beträge zählen 0 (Anzeige „Gesamtbetrag“). */
export function positionenSumme(positionen: readonly PositionFormular[]): number {
  let s = 0;
  for (const p of positionen) {
    const c = parseBetrag(p.preis);
    if (c !== null && c > 0) s += c;
  }
  return s;
}

/** Text einer Position: Zeilenumbrüche und Tabs zu Leerzeichen, außen getrimmt (wie Rust). */
const textSauber = (t: string): string =>
  t
    .split(/[\n\r\t]/)
    .map((x) => x.trim())
    .filter(Boolean)
    .join(' ');

export type PositionenPruefung =
  | { ok: true; liste: BuchungsPosition[]; summe: number }
  /** `index`: erste betroffene Zeile im Formular (für den Fokus), -1 = keine bestimmte */
  | { ok: false; fehler: string; index: number };

/**
 * Positionen prüfen und umwandeln. Ganz leere Zeilen fallen weg. Jede übrige braucht Text und einen lesbaren Betrag
 * über 0; es müssen mindestens zwei sein (eine einzige ist einfach der Betrag). Die Summe ist der Betrag der Buchung.
 */
export function positionenPruefen(positionen: readonly PositionFormular[]): PositionenPruefung {
  const liste: BuchungsPosition[] = [];
  let summe = 0;
  for (const [i, p] of positionen.entries()) {
    if (leer(p)) continue;
    const nr = `Position ${i + 1}: `;
    const text = textSauber(p.beschreibung);
    if (!text) return { ok: false, fehler: `${nr}Wofür? Bitte kurz beschreiben.`, index: i };
    if ([...text].length > TEXT_MAX) return { ok: false, fehler: `${nr}Der Text ist zu lang (höchstens ${TEXT_MAX} Zeichen).`, index: i };
    if (!p.preis.trim()) return { ok: false, fehler: `${nr}Bitte den Betrag eintragen.`, index: i };
    const cent = parseBetrag(p.preis);
    if (cent === null) return { ok: false, fehler: `${nr}Betrag nicht lesbar – z. B. 12,50 oder 1.234,56`, index: i };
    if (cent <= 0) return { ok: false, fehler: `${nr}Der Betrag muss größer als 0 sein.`, index: i };
    summe += cent;
    liste.push({ text, betrag_cent: cent });
  }
  if (liste.length < 2) {
    const frei = positionen.findIndex(leer);
    return { ok: false, fehler: 'Bitte mindestens zwei Positionen eintragen – oder „Zu einem Betrag zusammenfassen“.', index: frei };
  }
  if (summe >= MAX_CENT) return { ok: false, fehler: 'Dieser Gesamtbetrag ist unrealistisch hoch.', index: -1 };
  return { ok: true, liste, summe };
}

/** Beschreibung der Buchung aus den Positionen, wenn keine eingetragen ist: „Schrauben und 2 weitere“ (wie der
 *  Buchungstext eines Belegs). */
export function beschreibungAus(positionen: readonly Pick<BuchungsPosition, 'text'>[]): string {
  const texte = positionen.map((p) => textSauber(p.text)).filter(Boolean);
  if (!texte.length) return '';
  return texte.length > 1 ? `${texte[0]} und ${texte.length - 1} weitere` : texte[0];
}

/**
 * „In Positionen aufteilen“: der Betrag wird die erste Position (Text = Beschreibung, solange dort etwas steht),
 * darunter eine leere zweite Zeile. Nichts geht verloren – „Zu einem Betrag zusammenfassen“ führt zurück.
 */
export function aufteilen(betrag: string, beschreibung: string): PositionFormular[] {
  const cent = parseBetrag(betrag);
  return [formularPosition(textSauber(beschreibung), cent !== null && cent > 0 ? cent : 0), formularPosition()];
}

/**
 * „Zu einem Betrag zusammenfassen“: die Summe kommt ins Betragsfeld (leer bei 0); eine leere Beschreibung bekommt den
 * Text aus den Positionen, eine eingetragene bleibt.
 */
export function zusammenfassen(positionen: readonly PositionFormular[], beschreibung: string): { betrag: string; beschreibung: string } {
  const summe = positionenSumme(positionen);
  const text = beschreibung.trim() ? beschreibung : beschreibungAus(positionen.map((p) => ({ text: p.beschreibung })));
  return { betrag: summe > 0 ? betragAlsEingabe(summe) : '', beschreibung: text };
}

/** Für „ungespeichert“: gleiche Eingaben ⇒ gleicher Schlüssel (ganz leere Zeilen zählen nicht). */
export const positionenSchluessel = (positionen: readonly PositionFormular[] | null | undefined): string | null =>
  positionen ? JSON.stringify(positionen.filter((p) => !leer(p)).map((p) => [p.beschreibung.trim(), p.preis.trim()])) : null;

/** „3 Positionen“ (Liste). */
export const positionenAnzahl = (n: number): string => `${n} ${n === 1 ? 'Position' : 'Positionen'}`;

/** Zeilenbetrag mit dem Vorzeichen der Buchung (Liste: Eingang „+12,50 €“, Ausgang „−12,50 €“, nie nur über Farbe). */
export const positionAnzeige = (typ: 'einnahme' | 'ausgabe', cent: number): string =>
  formatBetrag(typ === 'einnahme' ? cent : -cent, { vorzeichen: 'immer' });

/** Geladene Positionen den Zeilen zuordnen (eine Abfrage für alle sichtbaren Buchungen, keine je Zeile). Zeilen ohne
 *  Positionen bleiben unverändert. */
export function positionenZuordnen<T extends { id: number }>(zeilen: readonly T[], positionen: readonly GeladenePosition[]): (T & { positionen?: BuchungsPosition[] })[] {
  const je = new Map<number, BuchungsPosition[]>();
  for (const p of positionen) {
    const l = je.get(p.buchung_id) ?? [];
    l.push({ text: p.text, betrag_cent: p.betrag_cent });
    je.set(p.buchung_id, l);
  }
  return zeilen.map((z) => {
    const l = je.get(z.id);
    return l ? { ...z, positionen: l } : z;
  });
}

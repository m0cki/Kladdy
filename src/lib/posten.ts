/* Posten: hinterlegte Beschreibungen für wiederkehrende Einnahmen und Ausgaben (ANLEITUNG §5 Tabelle posten, §6.4,
 * §6.10, Entscheidung vom 11.12.2026). In der Oberfläche heißen sie seit 13.12.2026 „Häufige Einträge“ (Einstellungen ›
 * Ein- & Ausgänge); Code, Tabelle und Protokoll behalten den Namen posten. Reine Eingabehilfe: Ein Posten füllt beim Erfassen die Beschreibung und, wenn
 * hinterlegt und das Feld noch frei ist, Kategorie, Geschäft und Betrag vor. Buchungen verweisen nicht auf Posten, daher
 * dürfen Posten jederzeit geändert und gelöscht werden (Protokoll wie bei Kategorien, queries/posten.ts).
 * Hier nur reine Logik (mit Vitest getestet, posten.test.ts): Normalisieren, Duplikatprüfung, Formularprüfung,
 * Reihenfolge, Vorschläge für das Beschreibungsfeld und was eine Auswahl ausfüllt. */
import type { BuchungTyp } from './buchungen';
import { betragAlsEingabe, parseBetrag } from './money';
import { preisEingabe } from './rechnungen';
import { normalize } from './suche';

export interface Posten {
  id: number;
  typ: BuchungTyp;
  text: string;
  kategorie_id: number | null;
  /** Geschäft (nur bei Ausgaben) */
  lieferant: string | null;
  /** optionaler Standardbetrag in Cent */
  betrag_cent: number | null;
  sortierung: number;
  erstellt_am: string;
  geaendert_am: string;
}

export const TEXT_MAX = 120;
export const LIEFERANT_MAX = 80;

/** Text, wie er gespeichert wird: ohne Leerraum an den Rändern, mehrfacher Leerraum zu einem Leerzeichen. */
export const postenText = (s: string): string => s.trim().replace(/\s+/g, ' ');

/** Schlüssel für „gibt es schon“: wie postenText, Groß/klein egal (Datenbank: UNIQUE (typ, text COLLATE NOCASE)). */
export const postenSchluessel = (s: string): string => postenText(s).toLocaleLowerCase('de-DE');

/** Posten einer Art in der eingestellten Reihenfolge. */
export const postenNachTyp = (alle: readonly Posten[], typ: BuchungTyp): Posten[] =>
  alle.filter((p) => p.typ === typ).sort((a, b) => a.sortierung - b.sortierung || a.id - b.id);

/** Gibt es zu diesem Text schon einen Posten derselben Art (außer `ohneId`)? */
export const postenVorhanden = (alle: readonly Posten[], typ: BuchungTyp, text: string, ohneId: number | null = null): Posten | null => {
  const s = postenSchluessel(text);
  return (s && alle.find((p) => p.typ === typ && p.id !== ohneId && postenSchluessel(p.text) === s)) || null;
};

/* ---------- Formular (Einstellungen) ---------- */

export interface PostenFormular {
  typ: BuchungTyp;
  text: string;
  /** '' = keine Kategorie */
  kategorieId: string;
  lieferant: string;
  /** wie eingegeben, '' = kein Betrag */
  betrag: string;
}

export interface PostenDaten {
  typ: BuchungTyp;
  text: string;
  kategorie_id: number | null;
  lieferant: string | null;
  betrag_cent: number | null;
}

export type PostenFeld = 'text' | 'kategorie' | 'lieferant' | 'betrag';
export type PostenPruefung = { ok: true; daten: PostenDaten } | { ok: false; fehler: Partial<Record<PostenFeld, string>> };

/** Kategorie, wie die Prüfung sie braucht. */
export interface PostenKategorie {
  id: number;
  typ: BuchungTyp;
}

export const neuesPostenFormular = (typ: BuchungTyp): PostenFormular => ({ typ, text: '', kategorieId: '', lieferant: '', betrag: '' });

export const postenFormularAus = (p: Posten): PostenFormular => ({
  typ: p.typ,
  text: p.text,
  kategorieId: p.kategorie_id == null ? '' : String(p.kategorie_id),
  lieferant: p.lieferant ?? '',
  betrag: p.betrag_cent == null ? '' : betragAlsEingabe(p.betrag_cent),
});

/**
 * Formular prüfen. `bisher` = der bearbeitete Posten (seine Art bleibt), null beim Anlegen.
 * Kategorie nur derselben Art; Geschäft nur bei Ausgaben (bei Einnahmen verworfen); Betrag leer = keiner, sonst > 0.
 */
export function postenPruefen(
  f: PostenFormular,
  alle: readonly Posten[],
  kategorien: readonly PostenKategorie[],
  bisher: Posten | null,
): PostenPruefung {
  const typ = bisher?.typ ?? f.typ;
  const fehler: Partial<Record<PostenFeld, string>> = {};

  const text = postenText(f.text);
  if (!text) fehler.text = 'Bitte einen Text eingeben.';
  else if (text.length > TEXT_MAX) fehler.text = `Höchstens ${TEXT_MAX} Zeichen.`;
  else if (postenVorhanden(alle, typ, text, bisher?.id ?? null)) fehler.text = `„${text}“ gibt es schon als häufigen Eintrag.`;

  let kategorie_id: number | null = null;
  if (f.kategorieId.trim()) {
    const id = Number(f.kategorieId);
    const k = kategorien.find((x) => x.id === id);
    if (!k) fehler.kategorie = 'Diese Kategorie gibt es nicht (mehr).';
    else if (k.typ !== typ) fehler.kategorie = `Bitte eine Kategorie für ${typ === 'einnahme' ? 'Einnahmen' : 'Ausgaben'} wählen.`;
    else kategorie_id = id;
  }

  let lieferant: string | null = null;
  if (typ === 'ausgabe') {
    const l = postenText(f.lieferant);
    if (l.length > LIEFERANT_MAX) fehler.lieferant = `Höchstens ${LIEFERANT_MAX} Zeichen.`;
    else lieferant = l || null;
  }

  let betrag_cent: number | null = null;
  if (f.betrag.trim()) {
    const c = parseBetrag(f.betrag);
    if (c === null) fehler.betrag = 'Betrag nicht lesbar, z. B. 29,99.';
    else if (c <= 0) fehler.betrag = 'Leer lassen oder einen Betrag über 0 eintragen.';
    else betrag_cent = c;
  }

  if (Object.keys(fehler).length) return { ok: false, fehler };
  return { ok: true, daten: { typ, text, kategorie_id, lieferant, betrag_cent } };
}

export function ersterPostenFehler(fehler: Partial<Record<PostenFeld, string>>): string {
  return fehler.text ?? fehler.kategorie ?? fehler.lieferant ?? fehler.betrag ?? 'Bitte die Eingaben prüfen.';
}

/* ---------- Reihenfolge ---------- */

/**
 * Posten innerhalb seiner Art um eine Stelle nach oben (-1) oder unten (+1) schieben. Ergebnis: neue Sortierung
 * (fortlaufend ab 1) nur für die Posten, deren Wert sich ändert; null, wenn es nicht weitergeht.
 */
export function verschobeneReihenfolge(alle: readonly Posten[], id: number, richtung: -1 | 1): { id: number; sortierung: number }[] | null {
  const p = alle.find((x) => x.id === id);
  if (!p) return null;
  const liste = postenNachTyp(alle, p.typ);
  const i = liste.findIndex((x) => x.id === id);
  const j = i + richtung;
  if (j < 0 || j >= liste.length) return null;
  [liste[i], liste[j]] = [liste[j], liste[i]];
  const neu: { id: number; sortierung: number }[] = [];
  liste.forEach((x, k) => {
    if (x.sortierung !== k + 1) neu.push({ id: x.id, sortierung: k + 1 });
  });
  return neu;
}

/* ---------- Vorschläge im Beschreibungsfeld ---------- */

/** Frühere Beschreibung aus den Buchungen (queries/posten.ts → ladeFruehereBeschreibungen). */
export interface FruehereBeschreibung {
  typ: BuchungTyp;
  text: string;
  /** wie oft verwendet */
  anzahl: number;
  /** jüngstes Zahlungsdatum 'YYYY-MM-DD' */
  zuletzt: string;
}

export type BeschreibungsVorschlag =
  | { art: 'posten'; posten: Posten }
  | { art: 'frueher'; text: string }
  /** „„…“ als häufigen Eintrag merken“ */
  | { art: 'merken'; text: string };

export const FRUEHERE_MAX = 6;

/** 0 = beginnt mit der Eingabe, 1 = ein Wort beginnt damit, 2 = steht irgendwo drin, null = kein Treffer. */
function trefferRang(text: string, q: string): number | null {
  const t = normalize(text);
  if (t.startsWith(q)) return 0;
  const i = t.indexOf(q);
  if (i < 0) return null;
  return /[\s\-/(,.&+]/.test(t[i - 1] ?? '') ? 1 : 2;
}

/**
 * Vorschläge für das Feld „Beschreibung“: leeres Feld = alle Posten der Art in ihrer Reihenfolge. Sonst zuerst passende
 * Posten (Anfang vor Wortanfang vor irgendwo, dann Reihenfolge), danach frühere Beschreibungen derselben Art, ohne die,
 * die schon als Posten oder genau so im Feld stehen, ohne Dopplungen (Groß/klein), häufigste und jüngste zuerst, höchstens
 * `fruehereMax`. Zuletzt „als häufigen Eintrag merken“, wenn `merken` und es den Text noch nicht als Posten gibt.
 */
export function beschreibungsVorschlaege(
  eingabe: string,
  typ: BuchungTyp,
  posten: readonly Posten[],
  frueher: readonly FruehereBeschreibung[],
  optionen: { merken?: boolean; fruehereMax?: number } = {},
): BeschreibungsVorschlag[] {
  const eigene = postenNachTyp(posten, typ);
  const text = postenText(eingabe);
  const q = normalize(text);
  if (!q) return eigene.map((p) => ({ art: 'posten', posten: p }));

  const nachRang = <T>(liste: readonly T[], textVon: (x: T) => string) =>
    liste
      .map((x, i) => ({ x, i, rang: trefferRang(textVon(x), q) }))
      .filter((t): t is { x: T; i: number; rang: number } => t.rang !== null)
      .sort((a, b) => a.rang - b.rang || a.i - b.i)
      .map((t) => t.x);

  const aus: BeschreibungsVorschlag[] = nachRang(eigene, (p) => p.text).map((p) => ({ art: 'posten', posten: p }));

  const schon = new Set(eigene.map((p) => postenSchluessel(p.text)));
  schon.add(postenSchluessel(text));
  const sortiert = frueher
    .filter((f) => f.typ === typ && postenText(f.text))
    .slice()
    .sort((a, b) => b.anzahl - a.anzahl || b.zuletzt.localeCompare(a.zuletzt));
  const eindeutig: string[] = [];
  for (const f of sortiert) {
    const s = postenSchluessel(f.text);
    if (schon.has(s)) continue;
    schon.add(s);
    eindeutig.push(postenText(f.text));
  }
  for (const t of nachRang(eindeutig, (x) => x).slice(0, optionen.fruehereMax ?? FRUEHERE_MAX)) aus.push({ art: 'frueher', text: t });

  if (optionen.merken && text.length <= TEXT_MAX && !postenVorhanden(posten, typ, text)) aus.push({ art: 'merken', text });
  return aus;
}

/* ---------- Was eine Auswahl ausfüllt ---------- */

/** Stand des Erfassen-Formulars, soweit ein Posten ihn ändern darf. */
export interface ErfassenStand {
  /** Darf die Kategorie noch vorgeschlagen werden (nicht selbst gewählt, keine Bearbeitung)? */
  kategorieFrei: boolean;
  wer: string;
  /** Geschäft, das zuletzt ein Posten eingetragen hat (null = keins): nur das darf ein Posten wieder ersetzen */
  werVonPosten: string | null;
  betrag: string;
}

export interface PostenUebernahme {
  beschreibung: string;
  kategorieId?: number;
  wer?: string;
  betrag?: string;
}

/**
 * Was die Auswahl eines Postens beim Erfassen ausfüllt: immer die Beschreibung (genau der Text). Kategorie nur, wenn der
 * Posten eine hat, sie wählbar ist (`kategorien`: sichtbare derselben Art) und die Kategorie nicht selbst gewählt wurde.
 * Geschäft nur bei Ausgaben, wenn das Feld leer ist oder noch das vom letzten Posten trägt. Betrag nur in ein leeres Feld –
 * ein eingetragener Betrag wird nie überschrieben.
 */
export function postenUebernahme(p: Posten, stand: ErfassenStand, kategorien: readonly PostenKategorie[]): PostenUebernahme {
  const u: PostenUebernahme = { beschreibung: p.text };
  if (p.kategorie_id != null && stand.kategorieFrei && kategorien.some((k) => k.id === p.kategorie_id && k.typ === p.typ)) {
    u.kategorieId = p.kategorie_id;
  }
  const wer = stand.wer.trim();
  if (p.typ === 'ausgabe' && p.lieferant && (!wer || (stand.werVonPosten !== null && stand.wer === stand.werVonPosten))) {
    u.wer = p.lieferant;
  }
  if (p.betrag_cent != null && p.betrag_cent > 0 && !stand.betrag.trim()) u.betrag = betragAlsEingabe(p.betrag_cent);
  return u;
}

/** Positionen eines Belegs: Text immer, Einzelpreis nur, wenn der Posten einen Betrag hat und das Preisfeld leer ist. */
export function positionUebernahme(p: Posten, preis: string): { beschreibung: string; preis?: string } {
  const u: { beschreibung: string; preis?: string } = { beschreibung: p.text };
  if (p.betrag_cent != null && p.betrag_cent > 0 && !preis.trim()) u.preis = preisEingabe(p.betrag_cent);
  return u;
}

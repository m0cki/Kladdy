/* Auswertung › Liquidität (§6.9.2): Planposten, wiederkehrende Zahlungen, bezahlte Rechnungen (Ø Zahlungsverzug) und die
 * gespeicherten Annahmen lesen; Planposten (Liquidität) und wiederkehrende Zahlungen (Einstellungen › Ein- & Ausgänge,
 * Ein- & Ausgänge › Fällig) schreiben, vorhandene Buchungen zuordnen bzw. lösen. Gerechnet wird in lib/liquiditaet.ts.
 * Schreiben über Rust (src-tauri/src/liquiditaet.rs): je eine Transaktion mit Protokolleintrag, wie bei den Kunden.
 * Die Annahmen sind eine Einstellung ('liquiditaet_annahmen', protokolliert wie alle Einstellungen). */
import { invoke } from '@tauri-apps/api/core';
import { abfrage, nacheinander } from '../db';
import {
  annahmenAusWert,
  wiederkehrendAusZeile,
  type Annahmen,
  type BezahlteRechnung,
  type Planposten,
  type Rhythmus,
  type Wiederkehrend,
  type WiederkehrendZeile,
} from '../liquiditaet';
import type { BuchungTyp, Zahlungsart } from '../buchungen';
import { ZUORDNEN_TAGE, type ZuordenbareBuchung } from '../wiederkehrend';
import { plusTage } from '../zeitraum';
import { einstellungLesen, einstellungSchreiben } from './einstellungen';

export const ANNAHMEN_SCHLUESSEL = 'liquiditaet_annahmen';

const PLANPOSTEN_SQL = 'SELECT id, datum, text, betrag_cent FROM planposten ORDER BY datum, id';
const WIEDERKEHREND_SQL = 'SELECT id, vorlage_json, rhythmus, naechstes_datum, aktiv FROM wiederkehrend ORDER BY id';
/** Für den Ø Zahlungsverzug: ausgestellte, bezahlte Rechnungen mit Fälligkeit. */
const BEZAHLT_SQL = `
  SELECT faellig_am, bezahlt_am FROM rechnungen
   WHERE art = 'rechnung' AND status = 'bezahlt' AND nummer IS NOT NULL AND faellig_am IS NOT NULL AND bezahlt_am IS NOT NULL`;

/** Alles für die Vorschau außer Buchungen und offenen Rechnungen (die lädt lib/queries/auswertung.ts mit). */
export interface VorschauZusatz {
  bezahlt: BezahlteRechnung[];
  planposten: Planposten[];
  wiederkehrend: Wiederkehrend[];
  annahmen: Annahmen;
}

/** Alle lesbaren wiederkehrenden Zahlungen (Zeilen mit kaputter Vorlage werden übergangen). */
export async function ladeWiederkehrend(): Promise<Wiederkehrend[]> {
  const zeilen = await abfrage<WiederkehrendZeile>(WIEDERKEHREND_SQL);
  return zeilen.map(wiederkehrendAusZeile).filter((w): w is Wiederkehrend => w != null);
}

export async function ladeVorschauZusatz(): Promise<VorschauZusatz> {
  const [bezahlt, planposten, zeilen, annahmen] = await Promise.all([
    abfrage<BezahlteRechnung>(BEZAHLT_SQL),
    abfrage<Planposten>(PLANPOSTEN_SQL),
    abfrage<WiederkehrendZeile>(WIEDERKEHREND_SQL),
    einstellungLesen(ANNAHMEN_SCHLUESSEL),
  ]);
  const wiederkehrend = zeilen.map(wiederkehrendAusZeile).filter((w): w is Wiederkehrend => w != null);
  return { bezahlt, planposten, wiederkehrend, annahmen: annahmenAusWert(annahmen) };
}

/** Annahmen speichern (Regler: vorher entprellen, sonst landet jeder Zwischenwert im Protokoll). */
export const speichereAnnahmen = (a: Annahmen): Promise<boolean> => einstellungSchreiben(ANNAHMEN_SCHLUESSEL, a);

/* ---------- Schreiben (Rust) ---------- */

export interface PostenErgebnis {
  id: number;
  /** false = nichts geändert */
  geaendert: boolean;
}

/** Wie PlanpostenEingabe in liquiditaet.rs. */
export interface PlanpostenDaten {
  datum: string;
  text: string;
  /** negativ = Ausgabe */
  betrag_cent: number;
}

/** Wie WiederkehrendEingabe in liquiditaet.rs. */
export interface WiederkehrendDaten {
  name: string;
  /** > 0 */
  betrag_cent: number;
  typ: BuchungTyp;
  kategorie_id: number | null;
  rhythmus: Rhythmus;
  /** Anker: nächster Termin */
  naechstes_datum: string;
  /** Tag im Monat; null = Tag von naechstes_datum */
  tag: number | null;
  aktiv: boolean;
  /** nur Ausgaben: Geschäft */
  lieferant: string | null;
  /** nur Einnahmen: Kunde per ID */
  kunde_id: number | null;
  zahlungsart: Zahlungsart | null;
}

/** Wie WkSchritt in liquiditaet.rs: Fälligkeit vorher und jetzt. */
export interface WkSchritt {
  id: number;
  vorher: string;
  naechstes_datum: string;
}

export const planpostenAnlegen = (daten: PlanpostenDaten, heute: string): Promise<PostenErgebnis> =>
  nacheinander(() => invoke<PostenErgebnis>('planposten_anlegen', { daten, heute }));
export const planpostenAendern = (id: number, daten: PlanpostenDaten, heute: string): Promise<PostenErgebnis> =>
  nacheinander(() => invoke<PostenErgebnis>('planposten_aendern', { id, daten, heute }));
export const planpostenLoeschen = (id: number): Promise<PostenErgebnis> => nacheinander(() => invoke<PostenErgebnis>('planposten_loeschen', { id }));

export const wiederkehrendAnlegen = (daten: WiederkehrendDaten): Promise<PostenErgebnis> =>
  nacheinander(() => invoke<PostenErgebnis>('wiederkehrend_anlegen', { daten }));
export const wiederkehrendAendern = (id: number, daten: WiederkehrendDaten): Promise<PostenErgebnis> =>
  nacheinander(() => invoke<PostenErgebnis>('wiederkehrend_aendern', { id, daten }));
export const wiederkehrendAktiv = (id: number, aktiv: boolean): Promise<PostenErgebnis> =>
  nacheinander(() => invoke<PostenErgebnis>('wiederkehrend_aktiv', { id, aktiv }));
export const wiederkehrendLoeschen = (id: number): Promise<PostenErgebnis> => nacheinander(() => invoke<PostenErgebnis>('wiederkehrend_loeschen', { id }));

/** „Überspringen“: eine Fälligkeit weiter ohne Buchung (nur wenn `faellig` noch die nächste ist). */
export const wiederkehrendUeberspringen = (id: number, faellig: string): Promise<WkSchritt> =>
  nacheinander(() => invoke<WkSchritt>('wiederkehrend_ueberspringen', { id, faellig }));
/** „Rückgängig“: zurück auf `vorher`, nur wenn die Fälligkeit seitdem `nachher` geblieben ist. */
export const wiederkehrendZuruecksetzen = (id: number, vorher: string, nachher: string): Promise<WkSchritt> =>
  nacheinander(() => invoke<WkSchritt>('wiederkehrend_zuruecksetzen', { id, vorher, nachher }));

/* ---------- Vorhandene Buchungen zuordnen bzw. lösen (Entscheidung vom 13.12.2026) ---------- */

/** „Schon gebucht? Zuordnen“ (Ein- & Ausgänge › Fällig): die Buchung `buchungId` gehört zur Fälligkeit `faellig` –
 *  Rust verknüpft sie und rückt die Fälligkeit in derselben Transaktion weiter (nur wenn `faellig` noch die nächste ist
 *  und die Buchung frei, nicht storniert und nicht festgeschrieben ist). */
export const wiederkehrendZuordnen = (id: number, faellig: string, buchungId: number): Promise<WkSchritt> =>
  nacheinander(() => invoke<WkSchritt>('wiederkehrend_zuordnen', { id, faellig, buchungId }));

/** „Verknüpfung lösen“ (Erfassen-Schublade): die Buchung gehört zu keiner wiederkehrenden Zahlung mehr; die Zahlung
 *  und ihre Fälligkeit bleiben, wie sie sind. Antwort: id = die Zahlung. */
export const buchungWiederkehrendLoesen = (buchungId: number): Promise<PostenErgebnis> =>
  nacheinander(() => invoke<PostenErgebnis>('buchung_wiederkehrend_loesen', { id: buchungId }));

/** Verweise der Buchungen je Zahlung: `alle` (auch Storno-Gegenbuchungen – solange > 0, lässt Rust nicht löschen) und
 *  `gebucht` (ohne Gegenbuchungen, für die Anzeige „3 Buchungen“). */
export interface WkVerweise {
  alle: number;
  gebucht: number;
}

export async function ladeWkVerweise(): Promise<Map<number, WkVerweise>> {
  const zeilen = await abfrage<{ id: number; alle: number; gebucht: number }>(
    `SELECT wiederkehrend_id AS id, COUNT(*) AS alle, SUM(CASE WHEN storno_von_id IS NULL THEN 1 ELSE 0 END) AS gebucht
       FROM buchungen WHERE wiederkehrend_id IS NOT NULL GROUP BY wiederkehrend_id`,
  );
  return new Map(zeilen.map((z) => [z.id, { alle: z.alle, gebucht: z.gebucht }]));
}

/** Buchungen, die sich einer Fälligkeit zuordnen lassen (Reihenfolge: lib/wiederkehrend.ts → zuordenbarSortiert). */
export async function ladeZuordenbare(typ: BuchungTyp, faellig: string): Promise<ZuordenbareBuchung[]> {
  return abfrage<ZuordenbareBuchung>(
    `SELECT b.id, b.nummer, b.zahlungsdatum, b.betrag_cent, b.beschreibung, b.lieferant, ku.name AS kunde_name
       FROM buchungen b LEFT JOIN kunden ku ON ku.id = b.kunde_id
      WHERE b.typ = $1 AND b.art = 'zahlung' AND b.wiederkehrend_id IS NULL AND b.storno_von_id IS NULL
        AND NOT EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id)
        AND b.festgeschrieben = 0 AND b.zahlungsdatum > COALESCE((SELECT MAX(bis_datum) FROM festschreibungen), '')
        AND b.zahlungsdatum BETWEEN $2 AND $3`,
    [typ, plusTage(faellig, -ZUORDNEN_TAGE), plusTage(faellig, ZUORDNEN_TAGE)],
  );
}

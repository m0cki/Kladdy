/* Ein- & Ausgänge: Lesen per SQL, Schreiben NUR über Rust-Commands (Transaktion, Nummernvergabe, Protokoll, GoBD-Prüfungen).
 * - ladeBuchungen: Zeilen eines Zeitraums nach Zahlungsdatum. Storno-Gegenbuchungen selbst werden nicht gezeigt,
 *   das Original trägt `storniert = 1`. Dazu die Positionen (Tabelle buchungspositionen) aller dieser Zeilen in EINER
 *   weiteren Abfrage, zugeordnet über positionenZuordnen (lib/buchungspositionen.ts).
 * - ladeOhneBelegAnzahl: Zähler in der Seitenleiste (§6.1) – gleiche Regel wie fehltBeleg() in lib/buchungen.ts.
 * - buchungAnlegen / buchungAendern / buchungStornieren / buchungLoeschbar / buchungLoeschen / papierbelegSetzen:
 *   invoke; Fehler kommen als deutscher Text. */
import { invoke } from '@tauri-apps/api/core';
import { abfrage, eine } from '../db';
import type { BuchungDaten, BuchungZeile, KategorieWahl, KundeKurz } from '../buchungen';
import { positionenZuordnen, type GeladenePosition } from '../buchungspositionen';

/** Festgeschrieben: Spalte gesetzt oder Zahlungsdatum bis zum letzten festgeschriebenen Tag. */
const FEST = `(b.festgeschrieben = 1 OR b.zahlungsdatum <= COALESCE((SELECT MAX(bis_datum) FROM festschreibungen), ''))`;
const STORNIERT = `EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id)`;
const BELEGE = `(SELECT COUNT(*) FROM belege be WHERE be.buchung_id = b.id)`;
/** Vermerk „Papierbeleg abgeheftet“ (Tabelle papierbelege, Migration 0016) */
const PAPIER = `EXISTS (SELECT 1 FROM papierbelege pb WHERE pb.buchung_id = b.id)`;

const ZEILE_SQL = `
  SELECT b.id, b.nummer, b.typ, b.zahlungsdatum, b.belegdatum, b.betrag_cent, b.privatanteil_prozent, b.kategorie_id,
         k.name AS kategorie_name, k.icon AS kategorie_icon, k.farbe AS kategorie_farbe,
         b.kunde_id, ku.name AS kunde_name, ku.nummer AS kunde_nummer, b.lieferant, b.art, b.zahlungsart,
         b.belegnummer, b.beschreibung, b.rechnung_id, r.nummer AS rechnung_nummer, b.storno_von_id,
         ${BELEGE} AS belege_anzahl,
         CASE WHEN ${STORNIERT} THEN 1 ELSE 0 END AS storniert,
         CASE WHEN ${FEST} THEN 1 ELSE 0 END AS festgeschrieben,
         CASE WHEN ${PAPIER} THEN 1 ELSE 0 END AS papier,
         b.wiederkehrend_id, json_extract(w.vorlage_json, '$.name') AS wiederkehrend_name
    FROM buchungen b
    JOIN kategorien k ON k.id = b.kategorie_id
    LEFT JOIN kunden ku ON ku.id = b.kunde_id
    LEFT JOIN rechnungen r ON r.id = b.rechnung_id
    LEFT JOIN wiederkehrend w ON w.id = b.wiederkehrend_id AND json_valid(w.vorlage_json)`;

const POSITIONEN_SQL = `
  SELECT p.buchung_id, p.text, p.betrag_cent FROM buchungspositionen p JOIN buchungen b ON b.id = p.buchung_id`;

/** Zeilen mit Zahlungsdatum von–bis, neueste zuerst, samt ihren Positionen (zwei Abfragen, nicht eine je Zeile). */
export async function ladeBuchungen(von: string, bis: string): Promise<BuchungZeile[]> {
  const [zeilen, positionen] = await Promise.all([
    abfrage<BuchungZeile>(
      `${ZEILE_SQL}
       WHERE b.storno_von_id IS NULL AND b.zahlungsdatum BETWEEN $1 AND $2
       ORDER BY b.zahlungsdatum DESC, b.id DESC`,
      [von, bis],
    ),
    abfrage<GeladenePosition>(
      `${POSITIONEN_SQL}
       WHERE b.storno_von_id IS NULL AND b.rechnung_id IS NULL AND b.zahlungsdatum BETWEEN $1 AND $2
       ORDER BY p.buchung_id, p.pos`,
      [von, bis],
    ),
  ]);
  return positionenZuordnen(zeilen, positionen);
}

/** Eine Zeile (zum Bearbeiten) samt Positionen, null wenn es sie nicht (mehr) gibt. */
export async function ladeBuchung(id: number): Promise<BuchungZeile | null> {
  const [zeile, positionen] = await Promise.all([
    eine<BuchungZeile>(`${ZEILE_SQL} WHERE b.id = $1`, [id]),
    abfrage<GeladenePosition>(`${POSITIONEN_SQL} WHERE p.buchung_id = $1 AND b.rechnung_id IS NULL ORDER BY p.pos`, [id]),
  ]);
  return zeile ? positionenZuordnen([zeile], positionen)[0] : null;
}

/** Anzahl der Zahlungen ohne Beleg (Zähler in der Seitenleiste). */
export async function ladeOhneBelegAnzahl(): Promise<number> {
  const r = await eine<{ n: number }>(
    `SELECT COUNT(*) AS n FROM buchungen b
      WHERE b.storno_von_id IS NULL AND b.art = 'zahlung' AND b.rechnung_id IS NULL
        AND NOT ${STORNIERT} AND ${BELEGE} = 0 AND TRIM(COALESCE(b.belegnummer, '')) = ''
        AND NOT ${PAPIER}`,
  );
  return r?.n ?? 0;
}

/**
 * Kategorien für Kacheln und Filter in fester Reihenfolge: die sichtbaren (nicht ausgeblendet, lib/kategorien.ts).
 * Dazu `auch` (die Kategorie der Buchung, die gerade bearbeitet wird – Rust erlaubt sie beim Ändern weiter) bzw. mit
 * `benutzte` alle ausgeblendeten, auf die Buchungen verweisen (Filter in Ein- & Ausgänge).
 */
export const ladeKategorienWahl = (opt: { auch?: number | null; benutzte?: boolean } = {}): Promise<KategorieWahl[]> =>
  abfrage<KategorieWahl>(
    `SELECT k.id, k.name, k.typ, k.icon, k.farbe, k.stichworte, k.euer_bereich, k.abziehbar_prozent, k.wareneingang, k.zaehlt_ku_umsatz
       FROM kategorien k
      WHERE k.archiviert = 0 OR k.id = $1 OR ($2 = 1 AND EXISTS (SELECT 1 FROM buchungen b WHERE b.kategorie_id = k.id))
      ORDER BY k.sortierung, k.name`,
    [opt.auch ?? null, opt.benutzte ?? false],
  );

/** Kunden für die Vorschläge „Name · K-0012“ (zuletzt mit Einnahme zuerst, dann nach Name). */
export const ladeKundenKurz = (): Promise<KundeKurz[]> =>
  abfrage<KundeKurz>(
    `SELECT k.id, k.nummer, k.name, k.ort FROM kunden k
      ORDER BY (SELECT MAX(b.zahlungsdatum) FROM buchungen b WHERE b.kunde_id = k.id) DESC, k.name COLLATE NOCASE`,
  );

/** Bisherige Geschäfte (Ausgaben) mit Kategorie und Anzahl – zusammengefasst von geschaefte() in lib/buchungen.ts. */
export const ladeLieferanten = (): Promise<{ lieferant: string; kategorie_id: number; n: number }[]> =>
  abfrage(
    `SELECT lieferant, kategorie_id, COUNT(*) AS n FROM buchungen
      WHERE typ = 'ausgabe' AND storno_von_id IS NULL AND lieferant IS NOT NULL AND TRIM(lieferant) <> ''
      GROUP BY lieferant, kategorie_id ORDER BY n DESC LIMIT 500`,
  );

/** Letzter festgeschriebener Tag oder null. */
export async function ladeFestBis(): Promise<string | null> {
  const r = await eine<{ bis: string | null }>('SELECT MAX(bis_datum) AS bis FROM festschreibungen');
  return r?.bis ?? null;
}

/* ---------- Schreiben (Rust) ---------- */

/** Antwort der Rust-Commands (src-tauri/src/buchungen.rs → BuchungErgebnis). Beim Stornieren: die Storno-Buchung. */
export interface BuchungErgebnis {
  id: number;
  nummer: string;
  kunde_id: number | null;
  kunde_nummer: string | null;
  /** Kunde wurde in diesem Vorgang neu angelegt (neuer_kunde) */
  kunde_neu: boolean;
  /** Anzahl der in diesem Vorgang abgelegten Belegdateien (daten.belege) */
  belege_neu?: number;
  /** „Wiederholen“: neu angelegte bzw. zugeordnete wiederkehrende Zahlung (liquiditaet.rs → WkVerknuepfung) */
  wiederholen?: WkVerknuepfung;
}

/** Wie WkVerknuepfung in liquiditaet.rs. */
export interface WkVerknuepfung {
  id: number;
  name: string;
  /** nächste Fälligkeit danach */
  naechstes_datum: string;
  /** true = aus der Buchung neu angelegt, false = einer vorhandenen zugeordnet */
  neu: boolean;
  /** zugeordnet und dabei eine Fälligkeit weiter (Buchung lag im Fenster um die nächste Fälligkeit) */
  weitergerueckt: boolean;
}

export const buchungAnlegen = (daten: BuchungDaten): Promise<BuchungErgebnis> => invoke<BuchungErgebnis>('buchung_anlegen', { daten });

export const buchungAendern = (id: number, daten: BuchungDaten): Promise<BuchungErgebnis> =>
  invoke<BuchungErgebnis>('buchung_aendern', { id, daten });

/** Gegenbuchung anlegen; liegt das Original im festgeschriebenen Zeitraum, datiert Rust sie auf `heute`. */
export const buchungStornieren = (id: number, heute: string): Promise<BuchungErgebnis> =>
  invoke<BuchungErgebnis>('buchung_stornieren', { id, heute });

/** Was das Löschen umfasst (src-tauri/src/buchungen.rs → Loeschbarkeit). Ändert nichts. */
export interface Loeschbarkeit {
  loeschbar: boolean;
  /** warum nicht (deutscher Satz), null wenn löschbar */
  grund: string | null;
  /** Nummern, die gelöscht werden: Original zuerst, ggf. dann die Storno-Buchung */
  nummern: string[];
  /** Buchung und Storno-Buchung gehen nur gemeinsam */
  storno_paar: boolean;
  /** angehängte Dateien: bleiben in der Belegablage, nur die Verknüpfung wird gelöst */
  dateien: number;
  /** Beleg-Entwürfe (ohne Nummer) mit dieser Zahlung: bleiben, ohne Verknüpfung */
  entwuerfe: number;
  /** die Einnahme hatte einen Termin „ohne eigenen Beleg“ abgeschlossen; der Termin bleibt erledigt */
  termin: boolean;
}

/** Antwort von `buchung_loeschen`. */
export interface LoeschErgebnis {
  nummern: string[];
  dateien: number;
  entwuerfe: number;
}

export const buchungLoeschbar = (id: number): Promise<Loeschbarkeit> => invoke<Loeschbarkeit>('buchung_loeschbar', { id });

/** Endgültig löschen (nur vor der Festschreibung, ohne ausgestellten Beleg; ein Storno-Paar gemeinsam) – Rust prüft erneut. */
export const buchungLoeschen = (id: number): Promise<LoeschErgebnis> => invoke<LoeschErgebnis>('buchung_loeschen', { id });

/** Vermerk „Papierbeleg abgeheftet“ einer Ausgabe setzen oder entfernen – auch bei festgeschriebenen Buchungen, die
 *  Buchung selbst bleibt unverändert (src-tauri/src/papierbelege.rs, mit Protokoll). true = es hat sich etwas geändert. */
export const papierbelegSetzen = (id: number, papier: boolean): Promise<boolean> => invoke<boolean>('papierbeleg_setzen', { id, papier });

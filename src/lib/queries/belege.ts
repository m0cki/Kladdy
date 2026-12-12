/* Belegdateien (§6.4 „Beleg“): Lesen per SQL, alles andere über Rust-Commands.
 * Belege werden nie gelöscht (GoBD) – es gibt deshalb kein Entfernen, nur Ablegen, Öffnen und im Finder zeigen.
 * - belegPruefen: liest die Dateien nur (Typ, Größe, Hash, schon vorhanden?), kopiert nichts.
 * - belegAnhaengen: legt Dateien zu einer bestehenden Buchung ab (auch im festgeschriebenen Zeitraum, nicht an Gegenbuchungen).
 * - belegPdfLesen: Bytes einer PDF für die Erkennung (pdf.js im Webview), legt nichts ab.
 * - Neue Buchungen bekommen ihre Dateien über `belege` in buchung_anlegen/_aendern (gleiche Transaktion).
 * - ladeScans: Belegdateien für die Liste Belege (Art „Scan“, lib/scans.ts).
 * - Dokument-Vorschau (§6.6): ladeVorschauDateien (Datei + Buchung), belegInhaltLesen (Bytes über Rust, Pfad aus
 *   belege.id, Prüfsumme gegen belege.sha256 – lib/dokumentvorschau.ts). */
import { invoke } from '@tauri-apps/api/core';
import { abfrage } from '../db';
import type { BelegPruefung } from '../belege';
import { inhaltAuspacken, type Inhalt, type VorschauDatei } from '../dokumentvorschau';
import type { ScanRoh } from '../scans';

/** Zeile aus der Tabelle `belege`. */
export interface BelegZeile {
  id: number;
  buchung_id: number | null;
  rechnung_id: number | null;
  pfad: string;
  originalname: string | null;
  mime: string | null;
  sha256: string;
  groesse: number | null;
  art: 'beleg' | 'erechnung_xml' | 'rechnung_pdf';
  aufbewahren_bis: string;
  erstellt_am: string;
}

/** Alle Dateien zu einer Buchung, älteste zuerst. */
export const ladeBelegeZuBuchung = (buchungId: number): Promise<BelegZeile[]> =>
  abfrage<BelegZeile>(
    `SELECT id, buchung_id, rechnung_id, pfad, originalname, mime, sha256, groesse, art, aufbewahren_bis, erstellt_am
       FROM belege WHERE buchung_id = $1 ORDER BY id`,
    [buchungId],
  );

/**
 * Belegdateien, die nicht zu einem Kladdy-Beleg gehören, neueste zuerst, mit der verknüpften Buchung (falls es sie noch
 * gibt). Ausgeschlossen: Dateien mit rechnung_id (PDF eines ausgestellten Belegs – `rechnung_pdf`, hängt zusätzlich an
 * dessen Zahlung – und unterschriebenes Exemplar, rechnungen.rs pdf_ablegen/scan_anhaengen), jede Zeile der Art
 * `rechnung_pdf` und jede, auf die ein Beleg als pdf_beleg_id/scan_beleg_id zeigt. Kunde per ID, sonst das Geschäft.
 */
export const ladeScans = (): Promise<ScanRoh[]> =>
  abfrage<ScanRoh>(
    `SELECT be.id, be.buchung_id, be.pfad, be.originalname, be.mime, be.erstellt_am,
            b.nummer AS buchung_nummer, b.typ, b.betrag_cent, b.belegdatum, b.zahlungsdatum, b.belegnummer, b.beschreibung, b.zahlungsart,
            COALESCE(ku.name, NULLIF(TRIM(b.lieferant), '')) AS gegenueber,
            CASE WHEN b.id IS NULL THEN 0
                 WHEN b.storno_von_id IS NOT NULL OR EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id) THEN 1
                 ELSE 0 END AS storniert
       FROM belege be
       LEFT JOIN buchungen b ON b.id = be.buchung_id
       LEFT JOIN kunden ku ON ku.id = b.kunde_id
      WHERE be.rechnung_id IS NULL AND be.art <> 'rechnung_pdf'
        AND NOT EXISTS (SELECT 1 FROM rechnungen r WHERE r.pdf_beleg_id = be.id OR r.scan_beleg_id = be.id)
      ORDER BY be.id DESC`,
  );

/** Dateien für die Dokument-Vorschau samt Buchung (falls es sie noch gibt), in der Reihenfolge von `ids`. */
export async function ladeVorschauDateien(ids: readonly number[]): Promise<VorschauDatei[]> {
  if (!ids.length) return [];
  const platz = ids.map((_, i) => `$${i + 1}`).join(', ');
  const zeilen = await abfrage<VorschauDatei>(
    `SELECT be.id, be.buchung_id, be.pfad, be.originalname, be.mime, be.groesse, be.erstellt_am,
            b.nummer AS buchung_nummer, b.typ, b.betrag_cent, b.zahlungsdatum, b.beschreibung,
            CASE WHEN b.id IS NULL THEN 0
                 WHEN b.storno_von_id IS NOT NULL OR EXISTS (SELECT 1 FROM buchungen s WHERE s.storno_von_id = b.id) THEN 1
                 ELSE 0 END AS storniert
       FROM belege be
       LEFT JOIN buchungen b ON b.id = be.buchung_id
      WHERE be.id IN (${platz})`,
    [...ids],
  );
  const nachId = new Map(zeilen.map((z) => [z.id, z]));
  return ids.map((id) => nachId.get(id)).filter((z): z is VorschauDatei => z !== undefined);
}

/** Inhalt einer abgelegten Datei für die Vorschau (nur lesen; Rust löst den Pfad über die ID auf und prüft die Prüfsumme). */
export const belegInhaltLesen = async (id: number): Promise<Inhalt> => inhaltAuspacken(await invoke<ArrayBuffer>('beleg_inhalt_lesen', { id }));

export const belegPruefen = (pfade: string[]): Promise<BelegPruefung[]> => invoke<BelegPruefung[]>('beleg_pruefen', { pfade });

export const belegAnhaengen = (buchungId: number, pfade: string[]): Promise<{ ids: number[] }> =>
  invoke<{ ids: number[] }>('beleg_anhaengen', { buchungId, pfade });

/** Inhalt einer gezogenen bzw. gewählten PDF für die Belegerkennung (nur lesen; Rust prüft Typ und Größe). */
export const belegPdfLesen = (pfad: string): Promise<ArrayBuffer> => invoke<ArrayBuffer>('beleg_pdf_lesen', { pfad });

/** Datei mit dem Standardprogramm öffnen. */
export const belegOeffnen = (id: number): Promise<void> => invoke<void>('beleg_oeffnen', { id });

/** Datei im Finder zeigen. */
export const belegZeigen = (id: number): Promise<void> => invoke<void>('beleg_zeigen', { id });

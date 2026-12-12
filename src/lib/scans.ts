/* Belegdateien in der Liste Belege (§6.6, Art „Scan“) – reine Logik ohne Datenbank.
 * Gezeigt wird jede abgelegte Datei aus `belege`, die NICHT zu einem Kladdy-Beleg gehört (Auswahl in
 * lib/queries/belege.ts → ladeScans): ohne rechnung_id (PDF eines ausgestellten Belegs und unterschriebenes Exemplar
 * tragen sie, src-tauri/src/rechnungen.rs pdf_ablegen/scan_anhaengen), nicht art 'rechnung_pdf' und von keinem
 * Beleg als pdf_beleg_id/scan_beleg_id referenziert. Übrig bleiben die Dateien, die an Buchungen hängen (Drop, ⌘O,
 * „Beleg anhängen“), auch nach dem Löschen der Buchung (buchung_id NULL, Migration 0012).
 * Dateien ändern sich nie (GoBD): kein Status-Menü, kein Neu-Verknüpfen (der Trigger aus 0012 verbietet NULL ⇒ Wert).
 * Tests: scans.test.ts */
import { PAPIER_BELEG } from './ertrag';
import { DATEI_ART_NAME, dateiArt, dateiName, type DateiArt } from './belege';
import { formatBetrag } from './money';
import { heute as lokalesDatum } from './zeitraum';
import type { BuchungTyp, Zahlungsart } from './buchungen';

/** Zeile aus lib/queries/belege.ts → ladeScans (Datei samt verknüpfter Buchung, falls es sie noch gibt). */
export interface ScanRoh {
  /** belege.id */
  id: number;
  buchung_id: number | null;
  pfad: string;
  originalname: string | null;
  mime: string | null;
  /** UTC-Zeitstempel der Ablage */
  erstellt_am: string;
  buchung_nummer: string | null;
  typ: BuchungTyp | null;
  betrag_cent: number | null;
  belegdatum: string | null;
  zahlungsdatum: string | null;
  belegnummer: string | null;
  beschreibung: string | null;
  /** Kunde (über kunde_id) bzw. Geschäft (lieferant) */
  gegenueber: string | null;
  /** 1 = Buchung storniert (Gegenbuchung vorhanden) bzw. selbst eine Gegenbuchung */
  storniert: number | null;
  /** Zahlungsweg der Buchung (Filter „Zahlungsweg“ der Belegliste) */
  zahlungsart?: Zahlungsart | null;
}

export type ScanStatus = 'gebucht' | 'ohne-buchung' | 'storniert';

/** Eine Scan-Zeile der Belegliste; die gemeinsamen Felder heißen wie in BelegZeile (Zeitraum, Sortierung). */
export interface ScanZeile {
  art: 'scan';
  /** belege.id (nicht rechnungen.id!) */
  id: number;
  buchung_id: number | null;
  /** Spalte Nr.: Belegnummer der Buchung, sonst ihre Buchungsnummer, sonst null */
  nummer: string | null;
  /** true, wenn `nummer` die Buchungsnummer ist */
  nummer_ist_buchung: boolean;
  buchung_nummer: string | null;
  /** Kunde bzw. Geschäft */
  kunde_name: string | null;
  /** Beschreibung der Buchung, sonst der Dateiname */
  betreff: string;
  /** Dateiname als zweite Zeile, nur wenn `betreff` die Beschreibung ist */
  betreff_datei: string | null;
  dateiname: string;
  datei_art: DateiArt;
  /** Belegdatum der Buchung, sonst Zahlungsdatum, sonst Tag der Ablage – nach diesem Datum filtert der Zeitraum */
  datum: string | null;
  zahlungsdatum: string | null;
  /** Zahlungsweg der verknüpften Buchung, sonst null */
  zahlungsart: Zahlungsart | null;
  /** mit Vorzeichen: Ausgaben negativ; 0 ohne Buchung */
  summe_cent: number;
  status: ScanStatus;
}

/** Tag der Ablage nach lokaler Uhr (erstellt_am ist UTC). */
function ablageTag(ts: string): string | null {
  const d = new Date(ts);
  if (!Number.isNaN(d.getTime())) return lokalesDatum(d);
  return /^\d{4}-\d{2}-\d{2}/.test(ts) ? ts.slice(0, 10) : null;
}

const leer = (s: string | null | undefined): string | null => (s && s.trim() ? s.trim() : null);

export function scanZeile(r: ScanRoh): ScanZeile {
  const verknuepft = r.buchung_id != null && r.buchung_nummer != null;
  const dateiname = leer(r.originalname) ?? dateiName(r.pfad);
  // „Papier“ = Merker für „Papierquittung im Ordner“ (Nur buchen), keine Nummer
  const belegnummer = verknuepft && leer(r.belegnummer) !== PAPIER_BELEG ? leer(r.belegnummer) : null;
  const nummer = belegnummer ?? (verknuepft ? r.buchung_nummer : null);
  const beschreibung = verknuepft ? leer(r.beschreibung) : null;
  const betrag = verknuepft ? (r.betrag_cent ?? 0) : 0;
  return {
    art: 'scan',
    id: r.id,
    buchung_id: verknuepft ? r.buchung_id : null,
    nummer,
    nummer_ist_buchung: nummer != null && belegnummer == null,
    buchung_nummer: verknuepft ? r.buchung_nummer : null,
    kunde_name: verknuepft ? leer(r.gegenueber) : null,
    betreff: beschreibung ?? dateiname,
    betreff_datei: beschreibung ? dateiname : null,
    dateiname,
    datei_art: dateiArt(dateiname, r.mime),
    datum: (verknuepft ? (r.belegdatum ?? r.zahlungsdatum) : null) ?? ablageTag(r.erstellt_am),
    zahlungsdatum: verknuepft ? r.zahlungsdatum : null,
    zahlungsart: verknuepft ? (r.zahlungsart ?? null) : null,
    summe_cent: r.typ === 'ausgabe' ? -betrag : betrag,
    status: !verknuepft ? 'ohne-buchung' : r.storniert ? 'storniert' : 'gebucht',
  };
}

export const SCAN_BADGE: Readonly<Record<ScanStatus, { klasse: string; text: string }>> = {
  gebucht: { klasse: 'bezahlt', text: 'Gebucht' },
  'ohne-buchung': { klasse: 'entwurf', text: 'Ohne Buchung' },
  storniert: { klasse: 'storniert', text: 'Storniert' },
};

/** Erklärung zum Badge (Tooltip). */
export function scanStatusTitel(z: Pick<ScanZeile, 'status' | 'buchung_nummer'>): string {
  if (z.status === 'gebucht') return `Gehört zur Buchung ${z.buchung_nummer ?? ''} in Ein- & Ausgänge`;
  if (z.status === 'storniert') return `Die Buchung ${z.buchung_nummer ?? ''} ist storniert – die Datei bleibt aufbewahrt (GoBD)`;
  return 'Die Buchung wurde gelöscht – die Datei bleibt unverändert aufbewahrt (GoBD)';
}

/** Tooltip der Spalte „Art“: Originalname und Dateityp. */
export const scanArtTitel = (z: Pick<ScanZeile, 'dateiname' | 'datei_art'>): string => `Scan · ${z.dateiname} · ${DATEI_ART_NAME[z.datei_art]}`;

/** Betrag in der Liste: Ausgaben mit echtem Minuszeichen, Einnahmen ohne Vorzeichen (wie die übrigen Belege); ohne Buchung „—“. */
export const scanBetrag = (z: Pick<ScanZeile, 'buchung_id' | 'summe_cent'>): string => (z.buchung_id == null ? '—' : formatBetrag(z.summe_cent));

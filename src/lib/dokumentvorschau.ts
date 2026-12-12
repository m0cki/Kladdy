/* Dokument-Vorschau (§6.6, Entscheidung vom 12.12.2026): reine Logik ohne Tauri und ohne DOM.
 * - Antwort von `beleg_inhalt_lesen` auspacken (Dateiinhalt + Statusbyte am Ende, src-tauri/src/belege.rs inhalt_paket)
 * - Art der Vorschau (PDF, Bild, E-Rechnung, keine) und MIME-Typ für die Blob-URL eines Bildes
 * - Blättern zwischen mehreren Dateien („1 von 3“), Zoomstufen
 * - Texte für Kopf, Buchung und die Meldungen (Datei fehlt, Prüfsumme weicht ab)
 * Gelesen wird in lib/queries/belege.ts, angezeigt in components/belege/DokumentVorschau.tsx. Tests: dokumentvorschau.test.ts */
import { betragAnzeige, datumKurz, typName, type BuchungTyp } from './buchungen';
import { DATEI_ART_NAME, dateiArt, dateiName, endung, groesseText, zeitpunktDatum } from './belege';

/* ---------- Antwort von beleg_inhalt_lesen ---------- */

/** Statusbyte am Ende der Antwort (wie INHALT_* in belege.rs). */
export const INHALT_PASST = 0;
export const INHALT_VERAENDERT = 1;
export const INHALT_FEHLT = 2;

export type InhaltStatus = 'passt' | 'veraendert' | 'fehlt';

export interface Inhalt {
  status: InhaltStatus;
  /** Dateiinhalt (Sicht auf den Puffer, ohne Kopie); leer bei 'fehlt' */
  daten: Uint8Array;
}

/** Antwort auspacken; wirft bei einer leeren bzw. unbekannten Antwort. */
export function inhaltAuspacken(puffer: ArrayBuffer | Uint8Array): Inhalt {
  const alles = puffer instanceof Uint8Array ? puffer : new Uint8Array(puffer);
  if (!alles.length) throw new Error('Leere Antwort beim Lesen der Datei.');
  const code = alles[alles.length - 1];
  const daten = alles.subarray(0, alles.length - 1);
  if (code === INHALT_PASST) return { status: 'passt', daten };
  if (code === INHALT_VERAENDERT) return { status: 'veraendert', daten };
  if (code === INHALT_FEHLT) return { status: 'fehlt', daten: new Uint8Array(0) };
  throw new Error('Unbekannte Antwort beim Lesen der Datei.');
}

/* ---------- Art der Vorschau ---------- */

export type VorschauArt = 'pdf' | 'bild' | 'xml' | 'keine';

/** Wie die Datei in Kladdy gezeigt wird – nach MIME, sonst nach Endung (wie das Dateisymbol). */
export function vorschauArt(name: string, mime?: string | null): VorschauArt {
  const a = dateiArt(name, mime);
  return a === 'datei' ? 'keine' : a;
}

const BILD_MIME: Readonly<Record<string, string>> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  heic: 'image/heic',
  heif: 'image/heif',
  webp: 'image/webp',
  tif: 'image/tiff',
  tiff: 'image/tiff',
};

/** MIME-Typ für die Blob-URL eines Bildes (gespeicherter Typ, sonst nach Endung). */
export function bildMime(name: string, mime?: string | null): string {
  const m = (mime ?? '').toLowerCase();
  if (m.startsWith('image/')) return m;
  return BILD_MIME[endung(name)] ?? 'application/octet-stream';
}

/** HEIC/HEIF: WebKit zeigt sie auf neueren Macs, sonst Hinweis + extern öffnen. */
export const istHeic = (name: string, mime?: string | null): boolean => /^image\/hei[cf]$/.test(bildMime(name, mime));

/* ---------- Blättern ---------- */

/** Nächster Index beim Blättern (‹ › bzw. ←/→); bleibt am Anfang bzw. Ende stehen (kein Umlauf). */
export function blaettern(index: number, anzahl: number, richtung: -1 | 1): number {
  if (anzahl <= 0) return 0;
  const i = Math.min(Math.max(index, 0), anzahl - 1);
  return Math.min(Math.max(i + richtung, 0), anzahl - 1);
}

/** „1 von 3“ (leer bei nur einer Datei). */
export const positionText = (index: number, anzahl: number): string => (anzahl > 1 ? `${index + 1} von ${anzahl}` : '');

/* ---------- Zoom ---------- */

/** Feste Stufen für + und − (1 = 100 %). */
export const ZOOM_STUFEN: readonly number[] = [0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4];
export const ZOOM_MIN = ZOOM_STUFEN[0];
export const ZOOM_MAX = ZOOM_STUFEN[ZOOM_STUFEN.length - 1];

/** Nächste Stufe über bzw. unter `aktuell` (z. B. vom eingepassten Maßstab 0,83 ⇒ 0,9 bzw. 0,75). */
export function zoomSchritt(aktuell: number, richtung: -1 | 1): number {
  const a = Number.isFinite(aktuell) && aktuell > 0 ? aktuell : 1;
  const eps = 0.001;
  if (richtung > 0) return ZOOM_STUFEN.find((s) => s > a + eps) ?? ZOOM_MAX;
  for (let i = ZOOM_STUFEN.length - 1; i >= 0; i--) if (ZOOM_STUFEN[i] < a - eps) return ZOOM_STUFEN[i];
  return ZOOM_MIN;
}

const PROZENT = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });

/** 1.25 ⇒ „125 %“ (geschütztes Leerzeichen). */
export const zoomText = (faktor: number): string => `${PROZENT.format(Math.round(faktor * 100))} %`;

/** Maßstab, bei dem die breiteste Seite in den Platz passt (nie über 100 %·`max`, nie unter der kleinsten Stufe). */
export function einpassen(platz: number, breite: number, max = 2): number {
  if (!(platz > 0) || !(breite > 0)) return 1;
  return Math.min(Math.max(platz / breite, ZOOM_MIN), max);
}

/* ---------- Texte ---------- */

/** Datei samt verknüpfter Buchung (lib/queries/belege.ts → ladeVorschauDateien). */
export interface VorschauDatei {
  /** belege.id */
  id: number;
  buchung_id: number | null;
  pfad: string;
  originalname: string | null;
  mime: string | null;
  groesse: number | null;
  /** UTC-Zeitstempel der Ablage */
  erstellt_am: string;
  buchung_nummer: string | null;
  typ: BuchungTyp | null;
  betrag_cent: number | null;
  zahlungsdatum: string | null;
  beschreibung: string | null;
  /** 1 = Buchung storniert bzw. selbst eine Gegenbuchung */
  storniert: number | null;
}

/** Originalname, sonst der Name in der Ablage. */
export const vorschauName = (d: Pick<VorschauDatei, 'originalname' | 'pfad'>): string => d.originalname?.trim() || dateiName(d.pfad);

/** „340 KB · PDF · abgelegt am 03.09.2026“ */
export function dateiMeta(d: Pick<VorschauDatei, 'originalname' | 'pfad' | 'mime' | 'groesse' | 'erstellt_am'>): string {
  const art = dateiArt(vorschauName(d), d.mime);
  const tag = zeitpunktDatum(d.erstellt_am);
  return [groesseText(d.groesse), DATEI_ART_NAME[art], tag ? `abgelegt am ${tag}` : ''].filter(Boolean).join(' · ');
}

/** Hat die Datei (noch) eine Buchung? */
export const hatBuchung = (d: Pick<VorschauDatei, 'buchung_id' | 'buchung_nummer'>): boolean => d.buchung_id != null && d.buchung_nummer != null;

/** Teile der Buchungszeile: „Ausgabe 2026-0004“ · „12.09.2026“ · „−47,83 €“ · Beschreibung; null ohne Buchung. */
export function buchungTeile(d: VorschauDatei): string[] | null {
  if (!hatBuchung(d) || d.typ == null) return null;
  const teile = [`${typName(d.typ)} ${d.buchung_nummer}`];
  if (d.zahlungsdatum) teile.push(datumKurz(d.zahlungsdatum));
  if (d.betrag_cent != null) teile.push(betragAnzeige({ typ: d.typ, betrag_cent: d.betrag_cent }));
  const b = d.beschreibung?.trim();
  if (b) teile.push(b);
  return teile;
}

/** Hinweis statt Buchungszeile bzw. zusätzlich bei stornierter Buchung. */
export function buchungHinweis(d: VorschauDatei): string | null {
  if (!hatBuchung(d)) return 'Ohne Buchung – die Buchung wurde gelöscht, die Datei bleibt unverändert aufbewahrt (GoBD).';
  if (d.storniert) return 'Die Buchung ist storniert – die Datei bleibt aufbewahrt (GoBD).';
  return null;
}

/** Meldung, wenn die Datei fehlt (Wortlaut wie Einstellungen › Daten › „Belegdateien prüfen“). */
export function fehltText(d: Pick<VorschauDatei, 'originalname' | 'pfad'>): { titel: string; fund: string; rat: string } {
  return {
    titel: 'Die Datei fehlt in der Belegablage.',
    fund: d.originalname ? `Fehlt: ${d.originalname} (${d.pfad})` : `Fehlt: ${d.pfad}`,
    rat: 'Kladdy ändert und löscht dabei nichts. Fehlende Dateien aus einer eigenen Kopie des Ordners zurücklegen.',
  };
}

/** Warnung, wenn die Prüfsumme nicht mehr passt. */
export const VERAENDERT_TEXT =
  'Achtung: Die Datei passt nicht mehr zur gespeicherten Prüfsumme – sie wurde nach dem Ablegen verändert. Angezeigt wird der jetzige Inhalt. Kladdy ändert und löscht dabei nichts; Einstellungen › Daten › „Belegdateien prüfen“ listet alle Funde.';

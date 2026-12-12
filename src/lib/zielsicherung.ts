/* Sicherung in ein Ziel außerhalb des Macs (Issue #60, ANLEITUNG §5 „Sicherung ins Ziel“, §6.10 Datensicherung;
 * Entscheidung vom 12.12.2026). Die Arbeit macht Rust (src-tauri/src/zielsicherung.rs):
 * - Ziel: iCloud Drive, USB-Stick oder externe Platte. Gespeichert in `einstellungen['sicherungsziel']` als
 *   `{ ordner, seit }` (mit Protokoll); `null` = kein Ziel. Im Ziel: Markerdatei `kladdy-sicherung.json`,
 *   `datenbank/<art>/` (geprüfte Kopien, Rotation wie lokal), `belege/<JJJJ>/<sha256>.<endung>` und `logos/`
 *   (jede Datei einmal, nie überschrieben, nie gelöscht). Die Entwicklerversion schreibt nur in `entwicklung/`.
 * - Läuft automatisch einmal am Tag nach dem Start (im Hintergrund, `beimStart`), vor jedem Update (lib/updates.ts)
 *   und über „Jetzt sichern“. Fehlt das Ziel, geht nichts kaputt: Der Fehler wird gemerkt und in den Einstellungen
 *   gezeigt; nach 7 Tagen ohne Erfolg ein Hinweis beim Start.
 * - Wiederherstellen aus dem Ziel (auch auf einem leeren Mac): Kopie und fehlende Belegdateien holen, vormerken,
 *   Neustart – danach wie lokal (lib/sicherungen.ts).
 * Reine Anzeige-Helfer sind mit Vitest getestet (zielsicherung.test.ts). */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { einstellungLesen, einstellungSchreiben } from './queries/einstellungen';
import { anzahlText, groesseText, zeitpunktText, type Sicherung } from './sicherungen';

export const EINSTELLUNG = 'sicherungsziel';
/** Nach so vielen Tagen ohne erfolgreiche Sicherung ins Ziel ein Hinweis beim Start. */
export const WARN_TAGE = 7;

export interface ZielInfo {
  ordner: string;
  icloud: boolean;
  /** gleicher Datenträger wie die Daten und kein iCloud-Ordner */
  gleicher_datentraeger: boolean;
  erreichbar: boolean;
}

export interface Fortschritt {
  schritt: 'datenbank' | 'belege' | 'logos';
  erledigt: number;
  gesamt: number;
}

export type ProblemArt =
  | 'ziel-abweichend'
  | 'ziel-ungueltig'
  | 'ziel-fehlt'
  | 'nicht-geladen'
  | 'lokal-fehlt'
  | 'lokal-veraendert'
  | 'pfad-ungueltig';

export interface Problem {
  art: ProblemArt;
  pfad: string;
}

export interface Lauf {
  /** UTC, `JJJJ-MM-TTThh:mm:ssZ` */
  zeitpunkt: string;
  anlass: 'automatisch' | 'manuell' | 'vor-update';
  datenbank: string;
  belegdateien: number;
  logos: number;
  neu: number;
  bytes: number;
  aufgeraeumt: number;
  probleme: Problem[];
}

export interface Fehlschlag {
  zeitpunkt: string;
  anlass: string;
  text: string;
}

export interface ZielStatus {
  ziel: ZielInfo | null;
  laeuft: Fortschritt | null;
  letzter_erfolg: Lauf | null;
  letzter_fehler: Fehlschlag | null;
  demo: boolean;
}

export interface PruefBericht {
  belegdateien: number;
  logos: number;
  probleme: Problem[];
}

export interface HolBericht {
  kopie: string;
  zeitpunkt: string;
  dateien: number;
  geholt: number;
  vorhanden: number;
  probleme: Problem[];
}

export interface ZielKopien {
  ordner: string;
  kopien: Sicherung[];
}

/** Gespeicherte Einstellung. */
export interface ZielEinstellung {
  ordner: string;
  /** Tag, an dem das Ziel gewählt wurde (`JJJJ-MM-TT`, Ortszeit) */
  seit: string;
}

/* ---------- Reine Helfer ---------- */

/** Gespeicherten Wert lesen; Unbekanntes oder `null` ⇒ kein Ziel. */
export function zielAusWert(v: unknown): ZielEinstellung | null {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return null;
  const o = v as Record<string, unknown>;
  if (typeof o.ordner !== 'string' || !o.ordner) return null;
  return { ordner: o.ordner, seit: typeof o.seit === 'string' ? o.seit : '' };
}

const zwei = (n: number) => String(n).padStart(2, '0');
const tagSchluessel = (d: Date) => `${d.getFullYear()}-${zwei(d.getMonth() + 1)}-${zwei(d.getDate())}`;

/** Heutiger Tag in Ortszeit, `JJJJ-MM-TT`. */
export const heuteText = (jetzt = new Date()): string => tagSchluessel(jetzt);

/** „heute 09:12“, „gestern 18:40“, sonst „13.10.2026, 22:15“ (Ortszeit). */
export function wannText(iso: string, jetzt = new Date()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return iso;
  const d = new Date(t);
  const uhr = `${zwei(d.getHours())}:${zwei(d.getMinutes())}`;
  const gestern = new Date(jetzt);
  gestern.setDate(gestern.getDate() - 1);
  if (tagSchluessel(d) === tagSchluessel(jetzt)) return `heute ${uhr}`;
  if (tagSchluessel(d) === tagSchluessel(gestern)) return `gestern ${uhr}`;
  return zeitpunktText(iso);
}

const mehrzahl = (n: number, eins: string, viele: string) => `${anzahlText(n)} ${n === 1 ? eins : viele}`;

/** „heute 09:12 · 312 Belegdateien · 48,0 MB“ */
export function laufText(l: Lauf, jetzt = new Date()): string {
  return [wannText(l.zeitpunkt, jetzt), mehrzahl(l.belegdateien, 'Belegdatei', 'Belegdateien'), groesseText(l.bytes)].join(' · ');
}

/** Ganze Tage seit der letzten erfolgreichen Sicherung ins Ziel (ohne Erfolg: seit das Ziel gewählt wurde). */
export function tageOhneSicherung(letzterErfolg: string | null, seit: string, jetzt = new Date()): number | null {
  const basis = letzterErfolg ? Date.parse(letzterErfolg) : seit ? Date.parse(`${seit}T00:00:00`) : Number.NaN;
  if (Number.isNaN(basis)) return null;
  return Math.max(0, Math.floor((jetzt.getTime() - basis) / 86_400_000));
}

/** Hinweis beim Start fällig? Nur mit Ziel, nicht im Demo-Modus. */
export function warnungFaellig(s: ZielStatus, e: ZielEinstellung | null, jetzt = new Date()): boolean {
  if (!s.ziel || !e || s.demo) return false;
  const tage = tageOhneSicherung(s.letzter_erfolg?.zeitpunkt ?? null, e.seit, jetzt);
  return tage !== null && tage >= WARN_TAGE;
}

export function warnText(s: ZielStatus, e: ZielEinstellung, jetzt = new Date()): string {
  const tage = tageOhneSicherung(s.letzter_erfolg?.zeitpunkt ?? null, e.seit, jetzt) ?? WARN_TAGE;
  const grund = s.letzter_fehler ? ` ${s.letzter_fehler.text}` : '';
  return `Seit ${anzahlText(tage)} Tagen keine Sicherung ins Sicherungsziel.${grund}`;
}

export const PROBLEM_TEXT: Record<ProblemArt, string> = {
  'ziel-abweichend': 'Im Ziel liegt eine andere Datei unter diesem Namen (nicht überschrieben)',
  'ziel-ungueltig': 'Im Ziel kein gewöhnlicher Eintrag (z. B. Verknüpfung), nicht angefasst',
  'ziel-fehlt': 'Fehlt im Sicherungsziel',
  'nicht-geladen': 'Liegt nur in iCloud und wurde nicht rechtzeitig geladen',
  'lokal-fehlt': 'Fehlt auf diesem Mac',
  'lokal-veraendert': 'Auf diesem Mac verändert (Prüfsumme passt nicht), nicht überschrieben',
  'pfad-ungueltig': 'Ungültiger Dateiname, übergangen',
};

/** Probleme nach Art gruppiert, in fester Reihenfolge. */
export function problemeNachArt(probleme: Problem[]): { art: ProblemArt; pfade: string[] }[] {
  const reihenfolge = Object.keys(PROBLEM_TEXT) as ProblemArt[];
  return reihenfolge
    .map((art) => ({ art, pfade: probleme.filter((p) => p.art === art).map((p) => p.pfad) }))
    .filter((g) => g.pfade.length > 0);
}

/** „Belegdateien: 120 von 312“ */
export function fortschrittText(f: Fortschritt): string {
  if (f.schritt === 'datenbank') return 'Datenbank wird kopiert und geprüft …';
  return `Belegdateien und Logos: ${anzahlText(f.erledigt)} von ${anzahlText(f.gesamt)}`;
}

/** Anteil 0–1 für den Balken; Datenbankschritt ⇒ null (unbestimmt). */
export const fortschrittAnteil = (f: Fortschritt): number | null =>
  f.schritt === 'datenbank' || f.gesamt <= 0 ? null : Math.min(1, f.erledigt / f.gesamt);

/** Ergebnis von „Jetzt sichern“ als Satz. */
export function ergebnisText(l: Lauf): string {
  const neu = l.neu ? `${mehrzahl(l.neu, 'Datei', 'Dateien')} neu kopiert` : 'keine neuen Dateien';
  const probleme = l.probleme.length ? `, ${mehrzahl(l.probleme.length, 'Datei', 'Dateien')} mit Problemen` : '';
  return `Ins Ziel gesichert: Datenbank, ${mehrzahl(l.belegdateien, 'Belegdatei', 'Belegdateien')}, ${neu}${probleme}.`;
}

export function pruefText(b: PruefBericht): string {
  const teil = `${mehrzahl(b.belegdateien, 'Belegdatei', 'Belegdateien')} und ${mehrzahl(b.logos, 'Logo', 'Logos')} im Ziel in Ordnung`;
  return b.probleme.length ? `${teil}, ${mehrzahl(b.probleme.length, 'Datei', 'Dateien')} mit Problemen.` : `${teil}.`;
}

export function holText(b: HolBericht): string {
  const teile = [`${mehrzahl(b.geholt, 'Datei', 'Dateien')} aus dem Ziel geholt`, `${anzahlText(b.vorhanden)} schon auf diesem Mac`];
  if (b.probleme.length) teile.push(`${mehrzahl(b.probleme.length, 'Datei', 'Dateien')} mit Problemen`);
  return `Sicherung vom ${zeitpunktText(b.zeitpunkt)} vorgemerkt. Belegdateien und Logos: ${teile.join(', ')}.`;
}

/* ---------- Rust-Commands ---------- */

export const zielStatus = (): Promise<ZielStatus> => invoke<ZielStatus>('sicherungsziel_status');
/** Vorschlag `iCloud Drive/Kladdy-Sicherung`; null, wenn es iCloud Drive auf diesem Mac nicht gibt. */
export const icloudVorschlag = (): Promise<string | null> => invoke<string | null>('sicherungsziel_icloud');
/** Prüft den Ordner, legt bei Bedarf `Kladdy-Sicherung` und die Markerdatei an. Gespeichert wird mit `zielSpeichern`. */
export const zielEinrichten = (ordner: string): Promise<ZielInfo> => invoke<ZielInfo>('sicherungsziel_einrichten', { ordner });
export const zielZeigen = (): Promise<void> => invoke<void>('sicherungsziel_zeigen');
export const zielsicherungAusfuehren = (anlass: Lauf['anlass']): Promise<Lauf | null> =>
  invoke<Lauf | null>('zielsicherung_ausfuehren', { anlass });
export const zielPruefen = (): Promise<PruefBericht> => invoke<PruefBericht>('zielsicherung_pruefen');
export const zielKopien = (ordner: string): Promise<ZielKopien> => invoke<ZielKopien>('zielsicherung_kopien', { ordner });
/** Kopie und fehlende Belegdateien holen und vormerken. Danach neu starten (`relaunch()`). */
export const ausZielWiederherstellen = (ordner: string, name: string): Promise<HolBericht> =>
  invoke<HolBericht>('zielsicherung_wiederherstellen', { ordner, name });

/* ---------- Einstellung ---------- */

export const zielLesen = async (): Promise<ZielEinstellung | null> => zielAusWert(await einstellungLesen(EINSTELLUNG));
export const zielSpeichern = (ordner: string): Promise<boolean> =>
  einstellungSchreiben(EINSTELLUNG, { ordner, seit: heuteText() } satisfies ZielEinstellung);
/** Ziel entfernen: Die Sicherungen im Ziel bleiben, wie sie sind. */
export const zielEntfernen = (): Promise<boolean> => einstellungSchreiben(EINSTELLUNG, null);

/* ---------- Beim Start ---------- */

/** So oft wird nachgesehen, ob die heutige Sicherung noch fehlt (USB-Stick später eingesteckt). */
const NOCHMAL_MS = 30 * 60 * 1000;

/**
 * Nach dem Öffnen der Datenbank (und damit nach der lokalen Sicherung beim Start): einmal am Tag ins Ziel sichern,
 * im Hintergrund. Danach, wenn seit `WARN_TAGE` Tagen nichts gelungen ist, `warnen` aufrufen. Gibt eine Abmeldung
 * zurück (Intervall).
 */
export function beimStart(warnen: (text: string) => void): () => void {
  if (!isTauri()) return () => undefined;
  let gewarnt = false;
  const versuchen = async (ersterLauf: boolean) => {
    try {
      await zielsicherungAusfuehren('automatisch');
    } catch {
      // Fehler stehen im Stand (Einstellungen › Datensicherung)
    }
    if (!ersterLauf || gewarnt) return;
    try {
      const [s, e] = await Promise.all([zielStatus(), zielLesen()]);
      if (e && warnungFaellig(s, e)) {
        gewarnt = true;
        warnen(warnText(s, e));
      }
    } catch {
      // nur ein Hinweis
    }
  };
  void versuchen(true);
  const id = window.setInterval(() => void versuchen(false), NOCHMAL_MS);
  return () => window.clearInterval(id);
}

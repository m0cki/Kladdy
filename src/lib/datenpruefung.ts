/* Datensicherheit bei Migrationen und Updates (ANLEITUNG §5). Die Arbeit macht Rust (src-tauri/src/datenpruefung.rs):
 * - Sperre beim Start (`datenbank_sperre`): Daten aus einer neueren Kladdy-Version, abgebrochenes oder abweichendes
 *   Datenbank-Update. Die Datei wird dann gar nicht geöffnet (`datenbank_url` liefert die Meldung).
 * - Scheitert `Database.load` (lib/db.ts), fragt `datenbank_ladefehler`, ob jetzt gesperrt werden muss (offene
 *   Migrationen: nie mit einer halb umgestellten Datei weiterarbeiten).
 * - Nach dem Laden einmal `migration_pruefen`: Zeilen je Tabelle wie in der Sicherung von vor dem Update?
 *   Sonst Sperrseite mit „Sicherung wiederherstellen“ und „Trotzdem öffnen“ (components/shell/DatenbankSperre.tsx).
 * - Einstellungen › Daten: `belegdateien_pruefen` (nur lesend).
 * Reine Anzeige-Helfer sind mit Vitest getestet (datenpruefung.test.ts). */
import { invoke, isTauri } from '@tauri-apps/api/core';
import { create } from 'zustand';

export type SperrArt = 'neuer' | 'abgebrochen' | 'abweichend' | 'fehlgeschlagen' | 'pruefung';

export interface Verweis {
  /** `<art>/<datei>` für `wiederherstellenVormerken` */
  name: string;
  /** UTC, `JJJJ-MM-TTThh:mm:ssZ` */
  zeitpunkt: string;
}

export interface Verlust {
  tabelle: string;
  vorher: number;
  /** null = Tabelle fehlt */
  nachher: number | null;
}

export interface Sperre {
  art: SperrArt;
  /** fertiger Text: was, warum, was tun */
  text: string;
  sicherung: Verweis | null;
  verluste: Verlust[];
  integritaet: string[];
}

export interface DateiFund {
  /** belege.id, bei Logos 0 */
  id: number;
  pfad: string;
  originalname: string | null;
}

export interface DateiBericht {
  belege: number;
  logos: number;
  fehlend: DateiFund[];
  veraendert: DateiFund[];
}

const ZAHL = new Intl.NumberFormat('de-DE');

/** Überschrift der Sperrseite. */
export function sperrTitel(art: SperrArt): string {
  switch (art) {
    case 'neuer':
      return 'Daten aus einer neueren Kladdy-Version';
    case 'pruefung':
      return 'Nach dem Update fehlen Daten';
    default:
      return 'Datenbank-Update nicht abgeschlossen';
  }
}

/** „Buchungen: 120 ⇒ 118“ bzw. „Kunden: 12 ⇒ Tabelle fehlt“. */
export function verlustText(v: Verlust): string {
  const nachher = v.nachher === null ? 'Tabelle fehlt' : ZAHL.format(v.nachher);
  return `${v.tabelle}: ${ZAHL.format(v.vorher)} ⇒ ${nachher}`;
}

/** Ergebnis von „Belegdateien prüfen“ in einem Satz. */
export function dateiBerichtText(b: DateiBericht): string {
  const geprueft = `${ZAHL.format(b.belege)} ${b.belege === 1 ? 'Belegdatei' : 'Belegdateien'} und ${ZAHL.format(b.logos)} ${b.logos === 1 ? 'Logo' : 'Logos'} geprüft`;
  if (!b.fehlend.length && !b.veraendert.length) return `${geprueft}: alle vorhanden und unverändert.`;
  const teile: string[] = [];
  if (b.fehlend.length) teile.push(`${ZAHL.format(b.fehlend.length)} ${b.fehlend.length === 1 ? 'fehlt' : 'fehlen'}`);
  if (b.veraendert.length) teile.push(`${ZAHL.format(b.veraendert.length)} ${b.veraendert.length === 1 ? 'wurde' : 'wurden'} verändert`);
  return `${geprueft}: ${teile.join(', ')}.`;
}

/** Eine Zeile der Fundliste: „Rechnung.pdf (2026/ab12….pdf)“. */
export function fundText(f: DateiFund): string {
  return f.originalname ? `${f.originalname} (${f.pfad})` : f.pfad;
}

/* ---------- Zustand der Sperrseite ---------- */

interface SperrZustand {
  sperre: Sperre | null;
  /** nur bei `pruefung`: „Trotzdem öffnen“ gibt die Datenbank frei */
  freigeben: (() => void) | null;
}

export const useSperre = create<SperrZustand>(() => ({ sperre: null, freigeben: null }));

/** Sperrseite zeigen (bleibt, bis die App neu startet). */
export function sperreZeigen(sperre: Sperre): void {
  useSperre.setState({ sperre, freigeben: null });
}

/** Sperrseite mit „Trotzdem öffnen“ zeigen; erfüllt sich, sobald der Nutzer das wählt. */
export function sperreAbwarten(sperre: Sperre): Promise<void> {
  return new Promise((fertig) => {
    useSperre.setState({
      sperre,
      freigeben: () => {
        useSperre.setState({ sperre: null, freigeben: null });
        fertig();
      },
    });
  });
}

/* ---------- Rust-Commands ---------- */

/** Sperre beim Start (neuere Version, abgebrochenes Update …), sonst null. */
export const sperreBeimStart = (): Promise<Sperre | null> => (isTauri() ? invoke<Sperre | null>('datenbank_sperre') : Promise.resolve(null));

/** Nach fehlgeschlagenem `Database.load`: Sperre oder null (dann ist ein neuer Versuch harmlos). */
export const ladefehlerMelden = (fehler: string): Promise<Sperre | null> => invoke<Sperre | null>('datenbank_ladefehler', { fehler });

/** Direkt nach dem Laden: Vergleich mit der Sicherung von vor dem Update. null = in Ordnung oder nichts migriert. */
export const migrationPruefen = (): Promise<Sperre | null> => invoke<Sperre | null>('migration_pruefen');

/** Einstellungen › Daten: alle Belegdateien und Logos prüfen (nur lesend). */
export const belegdateienPruefen = (): Promise<DateiBericht> => invoke<DateiBericht>('belegdateien_pruefen');

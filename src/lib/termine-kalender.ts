/* Termine › Kalender (§6.5, Entscheidung vom 13.12.2026): Ansicht-Umschalter Liste | Kalender (je Gerät gemerkt) und
 * die reine Logik der Monatsansicht – Raster ab Montag mit ISO-KW, Termine je Tag (nach Uhrzeit), Monatstitel, Blättern,
 * Eintrag je Termin (Zustand aus lib/termine.ts, keine eigenen Regeln). Daten nur als 'YYYY-MM-DD', Rechnen in UTC über
 * die Helfer aus lib/zeitraum.ts und lib/liquiditaet.ts. Tests: termine-kalender.test.ts */
import { isoWoche, wochenStart } from './liquiditaet';
import type { KeyValueStore } from './settings';
import { chrono, zeilenStatus, type Termin } from './termine';
import { plusTage, verschiebe, zeitraum } from './zeitraum';

/* ================= Ansicht (je Gerät gemerkt) ================= */

export type TerminAnsicht = 'liste' | 'kalender';
export const TERMINE_ANSICHT_KEY = 'kladdy.termine.ansicht';
export const ANSICHTEN: readonly { value: TerminAnsicht; label: string }[] = [
  { value: 'liste', label: 'Liste' },
  { value: 'kalender', label: 'Kalender' },
];

/** Zuletzt gewählte Ansicht; Standard „Liste“ (fehlt, ungültig oder Speicher gesperrt). */
export function ansichtLaden(store: KeyValueStore | undefined): TerminAnsicht {
  try {
    return store?.getItem(TERMINE_ANSICHT_KEY) === 'kalender' ? 'kalender' : 'liste';
  } catch {
    return 'liste';
  }
}

export function ansichtMerken(store: KeyValueStore | undefined, a: TerminAnsicht): void {
  try {
    store?.setItem(TERMINE_ANSICHT_KEY, a);
  } catch {
    /* Speicher gesperrt: gilt dann nur bis zum Neustart */
  }
}

/** localStorage, falls erreichbar (im Test bzw. bei gesperrtem Speicher undefined). */
export function lokalerSpeicher(): KeyValueStore | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

/* ================= Monat ================= */

const MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];
export const WOCHENTAGE_KURZ = ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'] as const;

/** Erster Tag des Monats: '2026-12-13' ⇒ '2026-12-01'. */
export const monatAnker = (iso: string): string => `${iso.slice(0, 7)}-01`;

/** „Dezember 2026“ */
export const monatTitel = (anker: string): string => zeitraum('monat', anker).label;

/** „Dezember“ */
export const monatName = (anker: string): string => MONATE[Number(anker.slice(5, 7)) - 1] ?? '';

/** Vorheriger (−1) bzw. nächster (+1) Monat, immer der Erste. */
export const monatSchritt = (anker: string, richtung: -1 | 1): string => verschiebe('monat', anker, richtung);

/** Termine je Tag, innerhalb des Tages nach Uhrzeit (ohne Uhrzeit zuerst, wie die Liste). */
export function termineNachTag(liste: readonly Termin[]): Map<string, Termin[]> {
  const m = new Map<string, Termin[]>();
  for (const t of liste) {
    const tag = m.get(t.datum);
    if (tag) tag.push(t);
    else m.set(t.datum, [t]);
  }
  for (const tag of m.values()) tag.sort(chrono);
  return m;
}

export interface KalenderTag {
  datum: string;
  /** Tag (1–31) */
  tag: number;
  imMonat: boolean;
  heute: boolean;
  vorbei: boolean;
  wochenende: boolean;
  termine: Termin[];
}

export interface KalenderWoche {
  /** ISO-Kalenderwoche des Montags */
  kw: number;
  tage: KalenderTag[];
}

/** Monatsraster: volle Wochen (Mo–So) vom Montag vor dem 1. bis zum Sonntag nach dem Letzten (4–6 Wochen). Alle
 *  Termine der sichtbaren Tage, auch abgesagte und solche aus den Nachbarmonaten. */
export function monatsRaster(anker: string, liste: readonly Termin[], heute: string): KalenderWoche[] {
  const z = zeitraum('monat', anker);
  const proTag = termineNachTag(liste);
  const wochen: KalenderWoche[] = [];
  for (let mo = wochenStart(z.von); mo <= z.bis; mo = plusTage(mo, 7)) {
    wochen.push({
      kw: isoWoche(mo).woche,
      tage: [0, 1, 2, 3, 4, 5, 6].map((i): KalenderTag => {
        const d = plusTage(mo, i);
        return {
          datum: d,
          tag: Number(d.slice(8, 10)),
          imMonat: d >= z.von && d <= z.bis,
          heute: d === heute,
          vorbei: d < heute,
          wochenende: i >= 5,
          termine: proTag.get(d) ?? [],
        };
      }),
    });
  }
  return wochen;
}

/** Wie viele Termine des Monats (ohne Nachbartage)? */
export const termineImMonat = (raster: readonly KalenderWoche[]): number =>
  raster.reduce((n, w) => n + w.tage.reduce((m, d) => m + (d.imMonat ? d.termine.length : 0), 0), 0);

/** Hinweis unter einem leeren Monat. */
export const leerHinweis = (anker: string): string => `Keine Termine im ${monatName(anker)}`;

/** Höchstens so viele Zeilen je Tag; mehr Termine ⇒ einer weniger plus „+N weitere“ (die Zelle bleibt gleich hoch). */
export const KALENDER_ZEILEN = 3;

export function tagAuszug<T>(termine: readonly T[], aufgeklappt = false, zeilen = KALENDER_ZEILEN): { zeigen: T[]; mehr: number } {
  if (aufgeklappt || termine.length <= zeilen) return { zeigen: [...termine], mehr: 0 };
  const n = Math.max(1, zeilen - 1);
  return { zeigen: termine.slice(0, n), mehr: termine.length - n };
}

export const mehrText = (n: number): string => `+${n} weitere`;

/* ================= Eintrag je Termin ================= */

export type KalenderStatus = ReturnType<typeof zeilenStatus>;

const STATUS_TEXT: Readonly<Record<KalenderStatus, string>> = {
  geplant: 'geplant',
  erledigt: 'erledigt',
  nach: 'nachtragen',
  fehlt: 'Beleg fehlt',
  abgesagt: 'abgesagt',
};

/** Text des Eintrags: Kunde, sonst Leistung. */
export const eintragName = (t: Pick<Termin, 'kunde_name' | 'leistung'>): string => t.kunde_name?.trim() || t.leistung.trim() || 'Termin';

/** Eintrag im Kalender: Zustand wie die Zeile der Liste (`zeilenStatus`), Text und Name für Screenreader/Tooltip. */
export function kalenderEintrag(t: Termin, heute: string): { status: KalenderStatus; name: string; label: string } {
  const status = zeilenStatus(t, heute);
  const name = eintragName(t);
  const leistung = t.kunde_name?.trim() && t.leistung.trim() ? ` – ${t.leistung.trim()}` : '';
  const zeit = t.von ? `${t.von}${t.bis ? `–${t.bis}` : ''} ` : '';
  return { status, name, label: `${zeit}${name}${leistung} (${STATUS_TEXT[status]})` };
}

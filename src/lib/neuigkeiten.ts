/* Hinweis „Neu in Kladdy“ nach einem Update (§3.2, §6.10 Updates). Kein „Was ist neu?“ mit allen Release-Notizen
 * (Entscheidung vom 30.11.2026): Nur Versionen mit etwas Wichtigem bekommen hier einen Eintrag, alles andere bleibt still.
 *
 * Die Einträge stehen in neuigkeiten.json (`[{ "version", "titel", "punkte" }]`). Zwei Wege, einen hinzuzufügen:
 * 1. Beim Release in den Feldern der GitHub-Action „Release“: „Neu in Kladdy – Titel“ und „Inhalt / Punkt 1“ bis
 *    „Punkt 3“ (je ein Satz; nur Titel geht auch). Ein einzelner Punkt erscheint als Absatz, mehrere als Aufzählung.
 *    scripts/neuigkeiten.mjs schreibt den Eintrag für die neue Version in die Datei des Release-Commits und übernimmt
 *    dabei die Einträge aus dem vorherigen Tag (die Release-Commits landen nicht auf main, RELEASE.md).
 * 2. Von Hand per PR in neuigkeiten.json: `version` = die Version, die das Neue ausliefert (wie in
 *    package.json/tauri.conf.json, z. B. "1.4.0"), `titel` ein kurzer Satz, `punkte` null bis vier kurze Sätze.
 * Nur Text, kein HTML, kein Markdown. Die Reihenfolge ist egal (angezeigt wird die neueste zuerst). Alte Einträge nie
 * löschen müssen: gezeigt werden nur Einträge, die neuer als die zuletzt gesehene Version sind. Ungültige Einträge
 * (Version kaputt, Titel leer, `punkte` kein Text-Array) werden beim Laden still verworfen; der Test meldet sie.
 *
 * Regeln (beim Start, nur in der Mac-App, erst wenn die Datenbank offen ist – nie über der Sperrseite):
 * - Laufende Version neuer als die zuletzt gesehene ⇒ alle Einträge mit gesehen < version ≤ aktuell in einem Dialog.
 * - Noch nie eine Version gemerkt: Neuinstallation ⇒ nichts zeigen, nur die Version merken. Bestehende Installation
 *   (beim Programmstart gab es schon eine Update-Prüfung, `lastCheck` in lib/updates.ts) bei der ersten Version mit
 *   diesem Hinweis ⇒ nur den Eintrag genau dieser Version zeigen.
 * - Gleiche oder ältere Version (Downgrade) ⇒ nichts; die gemerkte Version wird nie kleiner.
 * - Schalter „Hinweise zu neuen Versionen anzeigen“ (Einstellungen › Updates, Standard: an) oder „Solche Hinweise nicht
 *   mehr anzeigen“ im Dialog: aus ⇒ nichts zeigen, die gesehene Version wird trotzdem fortgeschrieben.
 * Gespeichert in localStorage (`kladdy.neuigkeiten.v1`) wie die Update-Einstellungen (lib/updates.ts).
 * Reine Funktionen (Versionsvergleich, Prüfen der Einträge, Auswahl, Laden/Speichern) sind mit Vitest getestet. */
import { isTauri } from '@tauri-apps/api/core';
import { create } from 'zustand';
import type { KeyValueStore } from './settings';
import { appVersion, loadPrefs } from './updates';
import neuigkeitenDaten from './neuigkeiten.json';

export interface Neuigkeit {
  /** Version, die das Neue ausliefert (SemVer x.y.z) */
  version: string;
  titel: string;
  punkte: string[];
}

export const NEUIGKEITEN_KEY = 'kladdy.neuigkeiten.v1';

/* ---------- Versionen (SemVer, ohne Bibliothek) ---------- */
interface Semver {
  kern: [number, number, number];
  /** Vorabversion (z. B. „beta.1“), leer bei einer normalen Version */
  vorab: string[];
}

const SEMVER = /^v?(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/;

function lies(v: unknown): Semver | null {
  if (typeof v !== 'string') return null;
  const m = SEMVER.exec(v.trim());
  if (!m) return null;
  return { kern: [Number(m[1]), Number(m[2]), Number(m[3])], vorab: m[4] ? m[4].split('.') : [] };
}

/** Gültige Version x.y.z (optional mit Vorabversion)? */
export const istVersion = (v: unknown): v is string => lies(v) !== null;

/** Vergleich nach SemVer: negativ (a älter), 0 (gleich), positiv (a neuer); null, wenn eine der beiden ungültig ist.
 * 1.10.0 > 1.9.0; eine Vorabversion ist älter als die fertige (1.4.0-beta.1 < 1.4.0). */
export function vergleicheVersion(a: string, b: string): number | null {
  const x = lies(a);
  const y = lies(b);
  if (!x || !y) return null;
  for (let i = 0; i < 3; i++) if (x.kern[i] !== y.kern[i]) return x.kern[i] - y.kern[i];
  if (!x.vorab.length || !y.vorab.length) return (x.vorab.length ? -1 : 0) + (y.vorab.length ? 1 : 0);
  for (let i = 0; i < Math.max(x.vorab.length, y.vorab.length); i++) {
    const p = x.vorab[i];
    const q = y.vorab[i];
    if (p === undefined) return -1;
    if (q === undefined) return 1;
    if (p === q) continue;
    const pz = /^\d+$/.test(p);
    const qz = /^\d+$/.test(q);
    if (pz && qz) return Number(p) - Number(q);
    if (pz !== qz) return pz ? -1 : 1;
    return p < q ? -1 : 1;
  }
  return 0;
}

/* ---------- Einträge (neuigkeiten.json) ---------- */
function pruefeEintrag(x: unknown): Neuigkeit | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  if (!istVersion(o.version) || typeof o.titel !== 'string' || !o.titel.trim()) return null;
  if (!Array.isArray(o.punkte) || !o.punkte.every((p): p is string => typeof p === 'string')) return null;
  return { version: o.version.trim(), titel: o.titel.trim(), punkte: o.punkte.map((p) => p.trim()).filter(Boolean) };
}

/** Einträge aus der JSON-Datei prüfen: ungültige still verwerfen, je Version nur der erste. */
export function pruefeNeuigkeiten(roh: unknown): Neuigkeit[] {
  if (!Array.isArray(roh)) return [];
  const erg: Neuigkeit[] = [];
  for (const x of roh) {
    const n = pruefeEintrag(x);
    if (n && !erg.some((e) => vergleicheVersion(e.version, n.version) === 0)) erg.push(n);
  }
  return erg;
}

/** Nur wichtige Neuerungen. Leer = nach keinem Update ein Hinweis. */
export const NEUIGKEITEN: readonly Neuigkeit[] = pruefeNeuigkeiten(neuigkeitenDaten);

/* ---------- Auswahl ---------- */
export interface NeuigkeitenStand {
  /** zuletzt gesehene Version, null = noch nie gespeichert (Neuinstallation) */
  gesehen: string | null;
  /** laufende Version */
  aktuell: string;
  /** Schalter „Hinweise zu neuen Versionen anzeigen“ */
  an: boolean;
  /** Bestehende Installation (beim Programmstart gab es schon eine Update-Prüfung); zählt nur, solange gesehen null ist */
  bestehend: boolean;
}

/** Welche Einträge zeigen? Neueste zuerst; leer bei Neuinstallation, gleicher/älterer Version oder ausgeschaltet.
 * Noch nie etwas gesehen, aber bestehende Installation (erste Version mit diesem Hinweis) ⇒ nur der Eintrag der
 * laufenden Version. */
export function anzuzeigen(eintraege: readonly Neuigkeit[], s: NeuigkeitenStand): Neuigkeit[] {
  if (!s.an) return [];
  if (s.gesehen === null) {
    if (!s.bestehend || !istVersion(s.aktuell)) return [];
    return eintraege.filter((e) => vergleicheVersion(e.version, s.aktuell) === 0).slice(0, 1);
  }
  const schonNeuer = vergleicheVersion(s.aktuell, s.gesehen);
  if (schonNeuer === null || schonNeuer <= 0) return [];
  const gesehen = s.gesehen;
  return eintraege
    .filter((e) => {
      const nachGesehen = vergleicheVersion(e.version, gesehen);
      const bisAktuell = vergleicheVersion(e.version, s.aktuell);
      return nachGesehen !== null && bisAktuell !== null && nachGesehen > 0 && bisAktuell <= 0;
    })
    .sort((a, b) => vergleicheVersion(b.version, a.version) ?? 0);
}

/** Neue „zuletzt gesehen“-Version: die laufende, außer sie ist älter als die gemerkte (Downgrade) oder ungültig. */
export function naechsteGesehen(gesehen: string | null, aktuell: string): string | null {
  if (!istVersion(aktuell)) return gesehen;
  if (gesehen === null) return aktuell;
  const v = vergleicheVersion(aktuell, gesehen);
  return v === null || v > 0 ? aktuell : gesehen;
}

/* ---------- Speichern (localStorage, wie lib/updates.ts) ---------- */
export interface NeuigkeitenPrefs {
  an: boolean;
  gesehen: string | null;
}

export const defaultNeuigkeitenPrefs = (): NeuigkeitenPrefs => ({ an: true, gesehen: null });

export function loadNeuigkeitenPrefs(store: KeyValueStore | undefined): NeuigkeitenPrefs {
  try {
    const raw = store?.getItem(NEUIGKEITEN_KEY);
    const r: unknown = raw ? JSON.parse(raw) : {};
    if (!r || typeof r !== 'object') return defaultNeuigkeitenPrefs();
    const o = r as Record<string, unknown>;
    return { an: typeof o.an === 'boolean' ? o.an : true, gesehen: istVersion(o.gesehen) ? o.gesehen.trim() : null };
  } catch {
    return defaultNeuigkeitenPrefs();
  }
}

export function saveNeuigkeitenPrefs(store: KeyValueStore | undefined, p: NeuigkeitenPrefs): void {
  try {
    store?.setItem(NEUIGKEITEN_KEY, JSON.stringify(p));
  } catch {
    /* Speicher gesperrt – dann eben beim nächsten Start */
  }
}

/** Bestehende Installation? Ja, wenn die Update-Einstellungen schon eine Prüfung (`lastCheck`) enthalten. */
export const istBestehendeInstallation = (store: KeyValueStore | undefined): boolean => loadPrefs(store).lastCheck !== null;

/* ---------- Zustand ---------- */
const storage = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

/* Beim Laden des Moduls festhalten, also vor der ersten Update-Prüfung dieses Programmlaufs (die setzt `lastCheck`). */
const BESTEHEND_BEIM_START = istBestehendeInstallation(storage());

interface NeuigkeitenState {
  an: boolean;
  /** offener Dialog: laufende Version und die Einträge (neueste zuerst) */
  offen: { version: string; eintraege: Neuigkeit[] } | null;
  setAn: (an: boolean) => void;
  schliessen: () => void;
}

export const useNeuigkeiten = create<NeuigkeitenState>((set) => ({
  an: loadNeuigkeitenPrefs(storage()).an,
  offen: null,
  setAn: (an) => {
    set({ an });
    const s = storage();
    saveNeuigkeitenPrefs(s, { ...loadNeuigkeitenPrefs(s), an });
  },
  schliessen: () => set({ offen: null }),
}));

/** Beim Start (nur Mac-App, einmal je Programmlauf): passende Einträge zeigen und die laufende Version merken. */
let startGeprueft = false;
export async function neuigkeitenBeimStart(): Promise<void> {
  if (startGeprueft || !isTauri()) return;
  startGeprueft = true;
  const aktuell = await appVersion();
  const s = storage();
  const prefs = loadNeuigkeitenPrefs(s);
  const eintraege = anzuzeigen(NEUIGKEITEN, {
    gesehen: prefs.gesehen,
    aktuell,
    an: prefs.an,
    bestehend: BESTEHEND_BEIM_START,
  });
  saveNeuigkeitenPrefs(s, { an: prefs.an, gesehen: naechsteGesehen(prefs.gesehen, aktuell) });
  if (eintraege.length) useNeuigkeiten.setState({ offen: { version: aktuell, eintraege } });
}

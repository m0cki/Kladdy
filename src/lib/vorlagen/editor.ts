/* Abschnitte-Editor der Vorlagen-Seite (ANLEITUNG §7.0, §7.8; Typst-Umstieg Phase 2b, Entscheidung vom 30.11.2026).
 *
 * Reine Funktionen für pages/Vorlagen.tsx: Abschnitte umsortieren (Ziehen und ↑/↓), ein- und ausschalten
 * (Pflichtabschnitte gesperrt, mit Begründung), Texte setzen, Freitexte hinzufügen und entfernen, Design wechseln,
 * Gestaltung (Logo, Akzentfarbe, Fußzeile) setzen und auf die Abschnitte des Designs zurücksetzen. Jede Funktion lässt
 * die übergebene Vorlage unverändert und liefert eine neue (React-Zustand); ungültige Aufrufe liefern dieselbe zurück.
 * Dazu der einmalige Hinweis „Deine Vorlagen wurden in den neuen Baukasten übernommen“ (`umstiegHinweisNoetig`).
 * Tests: editor.test.ts */
import {
  ABSCHNITTE,
  MAX_ABSCHNITTE,
  MAX_FREITEXTE,
  istPflichtAbschnitt,
  neuerAbschnitt,
  standardAbschnitte,
  vorlageNormalisieren,
  type Abschnitt,
  type AbschnittTyp,
  type BelegVorlage,
  type VorlagenGestaltung,
} from './abschnitte';
import type { Belegart } from './dokument';
import { klartext } from './formatierung';
import { designSchluessel } from './standard';

/* ---------- Sperre der Pflichtabschnitte ---------- */

const SPERRE: Readonly<Record<Belegart, Partial<Record<AbschnittTyp, string>>>> = {
  rechnung: {
    positionen: 'Pflicht auf jeder Rechnung: Menge und Art der Leistung (§ 14 Abs. 4 UStG).',
    summe: 'Pflicht auf jeder Rechnung: der Betrag (Entgelt, § 14 Abs. 4 UStG).',
  },
  angebot: {
    positionen: 'Ohne Positionen ist es kein Angebot.',
    summe: 'Ohne Angebotssumme ist es kein Angebot.',
  },
  quittung: {
    quittungsangaben: 'Pflicht auf jeder Quittung: Datum, Betrag, Zahlungsart, erhalten von und wofür.',
  },
  eigenbeleg: {
    eigenbelegangaben: 'Pflicht auf jedem Eigenbeleg: Datum, Betrag, Empfänger, Zweck und Grund.',
    unterschrift: 'Ein Eigenbeleg gilt nur mit deiner Unterschrift.',
  },
};

/** Warum sich ein Abschnitt nicht ausschalten lässt (Tooltip am Schloss); null = lässt sich ausschalten. */
export function sperrGrund(art: Belegart, typ: AbschnittTyp): string | null {
  if (!istPflichtAbschnitt(art, typ)) return null;
  return SPERRE[art][typ] ?? 'Pflichtangabe – lässt sich nicht ausschalten.';
}

/* ---------- Anzeige in der Liste ---------- */

/** Name in der Liste; mehrere Freitexte werden durchgezählt („Freitext 2“). */
export function abschnittName(v: BelegVorlage, index: number): string {
  const a = v.abschnitte[index];
  if (!a) return '';
  const name = ABSCHNITTE[a.typ].name;
  if (a.typ !== 'freitext') return name;
  const freitexte = v.abschnitte.filter((x) => x.typ === 'freitext');
  if (freitexte.length < 2) return name;
  return `${name} ${v.abschnitte.slice(0, index + 1).filter((x) => x.typ === 'freitext').length}`;
}

/** Kurzinfo: Text ohne Formatierung in einer Zeile (Zeilenwechsel als „ · “), sonst die Beschreibung. */
export function abschnittKurz(a: Abschnitt): string {
  const info = ABSCHNITTE[a.typ];
  if (!info.text) return info.beschreibung;
  const t = klartext(a.text ?? '')
    .split('\n')
    .map((z) => z.trim())
    .filter(Boolean)
    .join(' · ');
  return t || 'Noch kein Text';
}

/* ---------- Ändern ---------- */

const mit = (v: BelegVorlage, abschnitte: Abschnitt[]): BelegVorlage => ({ ...v, abschnitte });
const gueltig = (v: BelegVorlage, i: number) => Number.isInteger(i) && i >= 0 && i < v.abschnitte.length;

/** Ziehen: Abschnitt `von` an die Einfügestelle `stelle` (0 … Länge, gezählt in der alten Liste). `index` = neue Stelle. */
export function ziehen(v: BelegVorlage, von: number, stelle: number): { vorlage: BelegVorlage; index: number } {
  if (!gueltig(v, von)) return { vorlage: v, index: von };
  const s = Math.max(0, Math.min(v.abschnitte.length, stelle));
  const index = s > von ? s - 1 : s;
  if (index === von) return { vorlage: v, index };
  const neu = [...v.abschnitte];
  const [a] = neu.splice(von, 1);
  neu.splice(index, 0, a);
  return { vorlage: mit(v, neu), index };
}

/** Ändert das Ziehen an `stelle` etwas? (direkt vor oder hinter sich selbst = nein) */
export const ziehenAendert = (von: number, stelle: number): boolean => stelle !== von && stelle !== von + 1;

/** Einfügestelle beim Ziehen aus den senkrechten Mitten der Listeneinträge und der Zeigerhöhe. */
export function stelleAusMitten(mitten: readonly number[], y: number): number {
  const i = mitten.findIndex((m) => y < m);
  return i === -1 ? mitten.length : i;
}

/** Einen Platz nach oben (-1) oder unten (1); am Rand bleibt alles, wie es ist. */
export function schieben(v: BelegVorlage, index: number, richtung: -1 | 1): { vorlage: BelegVorlage; index: number } {
  const j = index + richtung;
  if (!gueltig(v, index) || !gueltig(v, j)) return { vorlage: v, index };
  const neu = [...v.abschnitte];
  [neu[index], neu[j]] = [neu[j], neu[index]];
  return { vorlage: mit(v, neu), index: j };
}

/** Ein- oder ausschalten; Pflichtabschnitte bleiben an. */
export function schalten(art: Belegart, v: BelegVorlage, index: number, an: boolean): BelegVorlage {
  if (!gueltig(v, index)) return v;
  const a = v.abschnitte[index];
  if (a.an === an || (!an && istPflichtAbschnitt(art, a.typ))) return v;
  return mit(v, v.abschnitte.map((x, i) => (i === index ? { ...x, an } : x)));
}

/** Text eines Abschnitts mit Text setzen (Markup mit Platzhaltern). */
export function textSetzen(v: BelegVorlage, index: number, text: string): BelegVorlage {
  if (!gueltig(v, index) || !ABSCHNITTE[v.abschnitte[index].typ].text || v.abschnitte[index].text === text) return v;
  return mit(v, v.abschnitte.map((x, i) => (i === index ? { ...x, text } : x)));
}

/** GiroCode im Abschnitt „Zahlung“ an/aus. */
export function girocodeSetzen(v: BelegVorlage, index: number, an: boolean): BelegVorlage {
  if (!gueltig(v, index) || v.abschnitte[index].typ !== 'zahlung' || v.abschnitte[index].girocode === an) return v;
  return mit(v, v.abschnitte.map((x, i) => (i === index ? { ...x, girocode: an } : x)));
}

export const anzahlFreitexte = (v: BelegVorlage): number => v.abschnitte.filter((a) => a.typ === 'freitext').length;

/** Passt noch ein Freitext hinein? (MAX_FREITEXTE, MAX_ABSCHNITTE) */
export const freitextMoeglich = (v: BelegVorlage): boolean => anzahlFreitexte(v) < MAX_FREITEXTE && v.abschnitte.length < MAX_ABSCHNITTE;

/**
 * Neuen Freitext einfügen (eingeschaltet, leer): hinter `nach`, ohne Angabe hinter den letzten eingeschalteten Abschnitt
 * (so steht er im Beleg am Ende des Inhalts). null = es passt keiner mehr hinein.
 */
export function freitextHinzufuegen(art: Belegart, v: BelegVorlage, nach?: number | null): { vorlage: BelegVorlage; index: number } | null {
  if (!freitextMoeglich(v)) return null;
  let index: number;
  if (nach != null && gueltig(v, nach)) index = nach + 1;
  else {
    let letzte = -1;
    v.abschnitte.forEach((a, i) => {
      if (a.an) letzte = i;
    });
    index = letzte + 1;
  }
  const neu = [...v.abschnitte];
  neu.splice(index, 0, { ...neuerAbschnitt(art, 'freitext'), text: '' });
  return { vorlage: mit(v, neu), index };
}

/** Freitext entfernen (andere Abschnitte lassen sich nur ausschalten). `weg` für „Rückgängig“. */
export function freitextEntfernen(v: BelegVorlage, index: number): { vorlage: BelegVorlage; weg: Abschnitt | null } {
  if (!gueltig(v, index) || v.abschnitte[index].typ !== 'freitext') return { vorlage: v, weg: null };
  return { vorlage: mit(v, v.abschnitte.filter((_, i) => i !== index)), weg: v.abschnitte[index] };
}

/** „Rückgängig“ nach dem Entfernen: wieder an dieselbe Stelle (höchstens ans Ende). */
export function wiederEinfuegen(v: BelegVorlage, index: number, a: Abschnitt): { vorlage: BelegVorlage; index: number } {
  const i = Math.max(0, Math.min(v.abschnitte.length, index));
  const neu = [...v.abschnitte];
  neu.splice(i, 0, a);
  return { vorlage: mit(v, neu), index: i };
}

/** Anderes Design der Art: Abschnitte (Reihenfolge, Schalter, Texte) und Gestaltung bleiben. */
export function designWechseln(art: Belegart, v: BelegVorlage, design: string): BelegVorlage {
  const d = designSchluessel(art, design);
  if (d === v.design) return v;
  return vorlageNormalisieren(art, { ...v, design: d });
}

/** Gestaltung ändern (Logo, Akzentfarbe, Fußzeile); Akzent nur '#rrggbb' oder null. */
export function gestaltungSetzen(art: Belegart, v: BelegVorlage, teil: Partial<VorlagenGestaltung>): BelegVorlage {
  const g = { ...v.gestaltung, ...teil };
  const neu = vorlageNormalisieren(art, { ...v, gestaltung: g });
  if (JSON.stringify(neu.gestaltung) === JSON.stringify(v.gestaltung)) return v;
  return { ...v, gestaltung: neu.gestaltung };
}

/** „Zurücksetzen“: Abschnitte wie im Design der Vorlage; Design und Gestaltung (Logo, Farbe, Fußzeile) bleiben. */
export const zuruecksetzen = (art: Belegart, v: BelegVorlage): BelegVorlage => mit(v, standardAbschnitte(art, v.design));

/** Gleiche Vorlage? (nach dem Normalisieren; für „nichts geändert“) */
export const gleicheVorlage = (art: Belegart, a: BelegVorlage, b: BelegVorlage): boolean =>
  JSON.stringify(vorlageNormalisieren(art, a)) === JSON.stringify(vorlageNormalisieren(art, b));

/* ---------- Einmaliger Hinweis nach dem Umstieg ---------- */

/** Einstellung: Hinweis „in den neuen Baukasten übernommen“ weggeklickt (true) */
export const UMSTIEG_EINSTELLUNG = 'vorlagen_umstieg_gesehen';

export const UMSTIEG_TEXT = 'Deine Vorlagen wurden in den neuen Baukasten übernommen. Bitte einmal kurz ansehen.';
/** Schlüssel des Start-Toasts (AppShell); „Verstanden“ auf der Vorlagen-Seite schließt ihn mit */
export const UMSTIEG_TOAST = 'vorlagen-umstieg';

/**
 * Hinweis zeigen? Nur, solange er nicht weggeklickt ist und es mindestens eine nicht entfernte eigene Vorlage gibt, die
 * noch kein neues Modell hat (`abschnitte_json` leer, also nur aus den alten Bausteinen übersetzt).
 */
export const umstiegHinweisNoetig = (eigene: readonly { archiviert: boolean; modell?: BelegVorlage | null }[], gesehen: unknown): boolean =>
  gesehen !== true && eigene.some((v) => !v.archiviert && v.modell == null);

/** Eigene Vorlagen, die der Hinweis meint (nicht entfernt, ohne neues Modell). */
export const uebernommeneVorlagen = <V extends { archiviert: boolean; modell?: BelegVorlage | null }>(eigene: readonly V[]): V[] =>
  eigene.filter((v) => !v.archiviert && v.modell == null);

/* Angaben des alten Bausteins „Anschrift & Belegdaten“ (ANLEITUNG §7.0, gilt für Bausteine aus `bloecke_json` und
 * Schnappschüssen Version 1): Schlüssel, Namen, Standardfolge und die Standard-Beschriftung je Art. Der Typst-Satz
 * nimmt `metaStandardLabel` für die Belegdaten (typst/druck.ts). Tests: meta.test.ts */
import { ARTEN, type Belegart } from './dokument';

export const META_ANGABEN = ['nr', 'datum', 'leistung', 'kundennr', 'steuernr', 'faellig'] as const;
export type MetaAngabe = (typeof META_ANGABEN)[number];

/** Standard-Reihenfolge (wie bisher gedruckt) */
export const META_REIHENFOLGE = META_ANGABEN.join(',');

/** Name der Angabe in der Einstellungskarte */
export const META_NAME: Readonly<Record<MetaAngabe, string>> = {
  nr: 'Belegnummer',
  datum: 'Datum',
  leistung: 'Leistungsdatum',
  kundennr: 'Kunden-Nr.',
  steuernr: 'Steuernummer',
  faellig: 'Fälligkeit / gültig bis',
};

/** Schlüssel der eigenen Beschriftung einer Angabe */
export const labelKey = (k: MetaAngabe): string => `${k}_label`;

/** Standard-Beschriftung je Art (wie bisher). Leistung: „Leistungsdatum“; mit Zeitraum nimmt der Satz
 *  `leistungLabel` (dokument.ts). */
export function metaStandardLabel(key: MetaAngabe, art: Belegart): string {
  switch (key) {
    case 'nr':
      return ARTEN[art].nrLabel;
    case 'datum':
      return 'Datum';
    case 'leistung':
      return 'Leistungsdatum';
    case 'kundennr':
      return 'Kunden-Nr.';
    case 'steuernr':
      return 'Steuernummer';
    case 'faellig':
      return art === 'angebot' ? 'Gültig bis' : 'Fällig am';
  }
}

/* „Stornierte anzeigen“ (Entscheidung vom 12.12.2026): Schalter im Filter von Ein- & Ausgänge (§6.3) und Belege (§6.6),
 * Standard aus. Stornierte Buchungen bzw. Belege stehen dann samt ihrem Gegenstück (Storno-Gegenbuchung,
 * Stornobeleg) nicht in der Liste; der Tabellenfuß nennt die Zahl der ausgeblendeten als Link zum Einschalten.
 * Der Wert gilt je Gerät (localStorage). Reine Logik, mit Vitest getestet (stornierte.test.ts). */
import type { KeyValueStore } from './settings';

/** Gehört die Buchung zu einem Storno-Paar? Original (`storniert` = 1, es gibt eine Gegenbuchung) oder die
 *  Gegenbuchung selbst (`storno_von_id` gesetzt). Beide verschwinden zusammen, die Summen ändern sich dadurch nicht. */
export const istStornoPaar = (b: { storniert?: number | boolean | null; storno_von_id?: number | null }): boolean =>
  !!b.storniert || b.storno_von_id != null;

/** Schlüssel im localStorage je Liste. */
export const STORNIERTE_ANZEIGEN_KEY = {
  buchungen: 'kladdy.buchungen.stornierteAnzeigen',
  belege: 'kladdy.belege.stornierteAnzeigen',
} as const;
export type StornoListe = keyof typeof STORNIERTE_ANZEIGEN_KEY;

/** Alter Schlüssel der Belege-Liste (bis 12.12.2026: freistehender Schalter „Stornierte ausblenden“, '1'/'0'). */
export const ALT_STORNIERTE_AUS_KEY = 'kladdy.belege.stornierteAus';

/** Gemerkten Wert lesen; Standard aus. Für Belege gilt ohne neuen Wert der alte Schalter: nur wer dort bewusst
 *  „ausblenden“ ausgeschaltet hatte ('0'), sieht die Stornierten weiter. */
export function stornierteAnzeigenLaden(store: KeyValueStore | undefined, liste: StornoListe): boolean {
  try {
    const neu = store?.getItem(STORNIERTE_ANZEIGEN_KEY[liste]);
    if (neu === '1' || neu === '0') return neu === '1';
    return liste === 'belege' && store?.getItem(ALT_STORNIERTE_AUS_KEY) === '0';
  } catch {
    return false;
  }
}

export function stornierteAnzeigenMerken(store: KeyValueStore | undefined, liste: StornoListe, an: boolean): void {
  try {
    store?.setItem(STORNIERTE_ANZEIGEN_KEY[liste], an ? '1' : '0');
  } catch {
    /* Speicher gesperrt: gilt dann nur bis zum Neustart */
  }
}

/** Hinweis im Tabellenfuß: „2 stornierte ausgeblendet“, „1 stornierter Eintrag ausgeblendet“. */
export const ausgeblendetText = (n: number, eins = 'stornierter Eintrag'): string =>
  `${new Intl.NumberFormat('de-DE').format(n)} ${n === 1 ? eins : 'stornierte'} ausgeblendet`;

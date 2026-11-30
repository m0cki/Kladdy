/* Nummernkreise in der Datenbank (ANLEITUNG §5 Tabelle nummernkreise, §6.10 „Muster mit Vorschau“).
 * Vergeben wird hier nichts (das macht der Rust-Command beim Ausstellen). Hier nur: Muster ändern und die nächste
 * Nummer setzen (auch senken; schon vergebene überspringt die Vergabe) – beides als ein UPDATE mit Prüfung des alten
 * Stands (ändert sich der Kreis zwischendurch, wird nichts geschrieben). Logik und Prüfungen in lib/numbering.ts.
 * Protokoll: tabelle 'nummernkreise', schluessel = Kreis-ID ('rechnung'). */
import { abfrage, ausfuehren, nacheinander } from '../db';
import {
  belegnummernAutomatisch,
  EINSTELLUNG_BELEGNUMMERN_AUTO,
  KREIS_NAMEN,
  KREIS_REIHENFOLGE,
  type Nummernkreis,
  type NummernkreisId,
  type VorhandeneBelege,
} from '../numbering';
import { einstellungLesen, einstellungSchreiben } from './einstellungen';
import { protokollieren } from './protokoll';

export type NummernTabelle = 'buchungen' | 'rechnungen' | 'kunden';

/** Wo die Nummern eines Kreises landen. buchungen.nummer und kunden.nummer sind eindeutig, rechnungen.nummer seit 0013
 *  nicht mehr (Belegnummern trägt man selbst ein; doppelt ist nur ein Hinweis). */
export function nummernTabelle(id: NummernkreisId): NummernTabelle {
  if (id === 'buchung') return 'buchungen';
  if (id === 'kunde') return 'kunden';
  return 'rechnungen';
}

/** Die anderen Kreise, deren Nummern in derselben Tabelle stehen (für die Prüfung auf doppelte Muster). */
export function nachbarn(kreise: readonly Nummernkreis[], id: NummernkreisId): { name: string; muster: string }[] {
  const tabelle = nummernTabelle(id);
  return kreise.filter((k) => k.id !== id && nummernTabelle(k.id) === tabelle).map((k) => ({ name: KREIS_NAMEN[k.id], muster: k.muster }));
}

const istKreisId = (id: string): id is NummernkreisId => (KREIS_REIHENFOLGE as readonly string[]).includes(id);

export async function ladeNummernkreise(): Promise<Nummernkreis[]> {
  const zeilen = await abfrage<{ id: string; muster: string; jahr: number; naechste: number }>(
    'SELECT id, muster, jahr, naechste FROM nummernkreise',
  );
  return zeilen
    .filter((z): z is Nummernkreis => istKreisId(z.id))
    .sort((a, b) => KREIS_REIHENFOLGE.indexOf(a.id) - KREIS_REIHENFOLGE.indexOf(b.id));
}

/**
 * Alle schon vergebenen Nummern einer Tabelle (Entwürfe haben keine Nummer), auch die gelöschter Buchungen bzw.
 * Kunden (im Protokoll mit der ganzen Zeile) – die Vergabe überspringt sie alle (nummer_vergeben in nummern.rs).
 */
export async function vergebeneInTabelle(tabelle: NummernTabelle): Promise<Set<string>> {
  const zeilen = await abfrage<{ nummer: string }>(
    `SELECT nummer FROM ${tabelle} WHERE nummer IS NOT NULL AND nummer <> ''
     UNION
     SELECT json_extract(alt_json, '$.nummer') FROM protokoll
      WHERE tabelle = $1 AND aktion = 'geloescht' AND json_valid(alt_json) AND json_extract(alt_json, '$.nummer') IS NOT NULL AND json_extract(alt_json, '$.nummer') <> ''`,
    [tabelle],
  );
  return new Set(zeilen.map((z) => String(z.nummer)));
}

/**
 * Alle Belegnummern mit dem (ersten) Beleg, der sie trägt – für den Hinweis „Diese Nummer gibt es schon: Rechnung
 * RE-2026-005 vom 03.11.2026“ und als Menge der vergebenen für den Vorschlag. Ausgestellte Belege werden nie gelöscht.
 */
export async function vorhandeneBelege(): Promise<VorhandeneBelege> {
  const zeilen = await abfrage<{ nummer: string; art: string; datum: string | null }>(
    "SELECT nummer, art, datum FROM rechnungen WHERE nummer IS NOT NULL AND nummer <> '' ORDER BY id",
  );
  const m = new Map<string, { art: string; datum: string | null }>();
  for (const z of zeilen) {
    const n = String(z.nummer);
    if (!m.has(n)) m.set(n, { art: z.art, datum: z.datum });
  }
  return m;
}

/** „Belegnummern automatisch vergeben“ (Einstellungen › Nummernkreise); Standard aus. */
export const ladeBelegnummernAuto = async (): Promise<boolean> => belegnummernAutomatisch(await einstellungLesen(EINSTELLUNG_BELEGNUMMERN_AUTO));
export const speichereBelegnummernAuto = (an: boolean): Promise<boolean> => einstellungSchreiben(EINSTELLUNG_BELEGNUMMERN_AUTO, an);

/** Alle schon vergebenen Nummern in der Tabelle des Kreises. */
export async function vergebeneNummern(id: NummernkreisId): Promise<string[]> {
  return [...(await vergebeneInTabelle(nummernTabelle(id)))];
}

const GEAENDERT = 'Der Nummernkreis wurde inzwischen verändert. Bitte die Seite neu öffnen und es noch einmal versuchen.';

/** Muster ändern (vorher mit musterWechselFehler prüfen). */
export function speichereMuster(kreis: Nummernkreis, muster: string): Promise<void> {
  return nacheinander(async () => {
    const r = await ausfuehren('UPDATE nummernkreise SET muster = $1 WHERE id = $2 AND muster = $3 AND jahr = $4 AND naechste = $5', [
      muster,
      kreis.id,
      kreis.muster,
      kreis.jahr,
      kreis.naechste,
    ]);
    if (r.geaendert !== 1) throw new Error(GEAENDERT);
    await protokollieren({ tabelle: 'nummernkreise', schluessel: kreis.id, aktion: 'geaendert', alt: { muster: kreis.muster }, neu: { muster } });
  });
}

/**
 * Neuen Stand setzen (nur aus zaehlerSetzen). Auch nach unten: Die Vergabe überspringt schon vergebene Nummern, keine
 * wird doppelt vergeben. Das Jahr läuft nie zurück, der Stand muss noch der gelesene sein.
 */
export function speichereZaehler(kreis: Nummernkreis, stand: Pick<Nummernkreis, 'jahr' | 'naechste'>): Promise<void> {
  return nacheinander(async () => {
    const r = await ausfuehren(
      'UPDATE nummernkreise SET jahr = $1, naechste = $2 WHERE id = $3 AND muster = $4 AND jahr = $5 AND naechste = $6 AND (naechste <> $7 OR jahr <> $8) AND jahr <= $9',
      [stand.jahr, stand.naechste, kreis.id, kreis.muster, kreis.jahr, kreis.naechste, stand.naechste, stand.jahr, stand.jahr],
    );
    if (r.geaendert !== 1) throw new Error(GEAENDERT);
    await protokollieren({
      tabelle: 'nummernkreise',
      schluessel: kreis.id,
      aktion: 'geaendert',
      alt: { jahr: kreis.jahr, naechste: kreis.naechste },
      neu: { jahr: stand.jahr, naechste: stand.naechste },
    });
  });
}

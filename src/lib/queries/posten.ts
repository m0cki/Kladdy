/* Posten-Vorlagen in der Datenbank (Tabelle posten, Migration 0016; ANLEITUNG §5, §6.4, §6.10, Entscheidung vom
 * 11.12.2026). Reine Eingabehilfe: Buchungen verweisen nicht auf Posten, daher Ändern und Löschen jederzeit.
 * Schreiben wie bei den Kategorien (queries/kategorien.ts): je Änderung EIN SQL-Befehl und danach der Protokolleintrag
 * (tabelle 'posten', datensatz_id = ID), beides in der Schreib-Warteschlange (nacheinander). Umsortieren ist ein einziges
 * UPDATE mit CASE. Prüfen rechnet lib/posten.ts. Mit Vitest getestet (posten.test.ts, Datenbank nachgebildet). */
import { abfrage, ausfuehren, eine, nacheinander, zeitstempel } from '../db';
import {
  ersterPostenFehler,
  postenPruefen,
  verschobeneReihenfolge,
  type FruehereBeschreibung,
  type Posten,
  type PostenDaten,
  type PostenFormular,
  type PostenKategorie,
} from '../posten';
import { aenderungen, protokollieren } from './protokoll';

const FEHLT = 'Diesen häufigen Eintrag gibt es nicht (mehr).';

const POSTEN_SQL = `
  SELECT id, typ, text, kategorie_id, lieferant, betrag_cent, sortierung, erstellt_am, geaendert_am
    FROM posten
   ORDER BY typ DESC, sortierung, id`;

/** Alle Posten: Einnahmen zuerst, je Art in der eingestellten Reihenfolge. */
export const ladePosten = (): Promise<Posten[]> => abfrage<Posten>(POSTEN_SQL);

const ladeKategorienKurz = (): Promise<PostenKategorie[]> => abfrage<PostenKategorie>('SELECT id, typ FROM kategorien');

/**
 * Frühere Beschreibungen beider Arten für die Vorschläge beim Erfassen: nur echte Zahlungen ohne Stornogegenbuchungen,
 * je Text gezählt, mit jüngstem Zahlungsdatum; die häufigsten zuerst, begrenzt.
 */
export const ladeFruehereBeschreibungen = (): Promise<FruehereBeschreibung[]> =>
  abfrage<FruehereBeschreibung>(
    `SELECT typ, beschreibung AS text, COUNT(*) AS anzahl, MAX(zahlungsdatum) AS zuletzt FROM buchungen
      WHERE art = 'zahlung' AND storno_von_id IS NULL AND TRIM(beschreibung) <> ''
      GROUP BY typ, beschreibung ORDER BY anzahl DESC, zuletzt DESC LIMIT 1000`,
  );

const FELDER = ['text', 'kategorie_id', 'lieferant', 'betrag_cent'] as const;
const felderVon = (d: Pick<PostenDaten, (typeof FELDER)[number]>): Record<string, unknown> =>
  Object.fromEntries(FELDER.map((f) => [f, d[f]]));

/** Neuen Posten anlegen, hinter allen derselben Art. Gibt die ID zurück; ungültige Eingaben und Dubletten werfen. */
export function postenAnlegen(f: PostenFormular): Promise<number> {
  return nacheinander(async () => {
    const [alle, kategorien] = await Promise.all([ladePosten(), ladeKategorienKurz()]);
    const r = postenPruefen(f, alle, kategorien, null);
    if (!r.ok) throw new Error(ersterPostenFehler(r.fehler));
    const d = r.daten;
    const jetzt = zeitstempel();
    const { id } = await ausfuehren(
      `INSERT INTO posten (typ, text, kategorie_id, lieferant, betrag_cent, sortierung, erstellt_am, geaendert_am)
       SELECT $1, $2, $3, $4, $5, COALESCE(MAX(sortierung), 0) + 1, $6, $6 FROM posten WHERE typ = $1`,
      [d.typ, d.text, d.kategorie_id, d.lieferant, d.betrag_cent, jetzt],
    );
    if (id == null) throw new Error('Der häufige Eintrag wurde nicht angelegt.');
    const zeile = await eine<Record<string, unknown>>('SELECT * FROM posten WHERE id = $1', [id]);
    await protokollieren({ tabelle: 'posten', datensatzId: id, aktion: 'neu', neu: zeile ?? { ...d } });
    return id;
  });
}

/** Posten ändern (alles außer der Art). false = nichts geändert (dann auch kein Protokoll). */
export function postenAendern(id: number, f: PostenFormular): Promise<boolean> {
  return nacheinander(async () => {
    const [alle, kategorien] = await Promise.all([ladePosten(), ladeKategorienKurz()]);
    const alt = alle.find((p) => p.id === id);
    if (!alt) throw new Error(FEHLT);
    const r = postenPruefen(f, alle, kategorien, alt);
    if (!r.ok) throw new Error(ersterPostenFehler(r.fehler));
    const d = r.daten;
    const diff = aenderungen(felderVon(alt), felderVon(d));
    if (!diff) return false;
    const geaendert = await ausfuehren(
      `UPDATE posten SET text = $1, kategorie_id = $2, lieferant = $3, betrag_cent = $4, geaendert_am = $5 WHERE id = $6`,
      [d.text, d.kategorie_id, d.lieferant, d.betrag_cent, zeitstempel(), id],
    );
    if (geaendert.geaendert === 0) throw new Error(FEHLT);
    await protokollieren({ tabelle: 'posten', datensatzId: id, aktion: 'geaendert', ...diff });
    return true;
  });
}

/** Posten löschen (Buchungen bleiben unberührt, sie tragen ihre Beschreibung selbst). Protokoll mit der ganzen Zeile. */
export function postenLoeschen(id: number): Promise<void> {
  return nacheinander(async () => {
    const zeile = await eine<Record<string, unknown>>('SELECT * FROM posten WHERE id = $1', [id]);
    if (!zeile) throw new Error(FEHLT);
    const r = await ausfuehren('DELETE FROM posten WHERE id = $1', [id]);
    if (r.geaendert === 0) throw new Error(FEHLT);
    await protokollieren({ tabelle: 'posten', datensatzId: id, aktion: 'geloescht', alt: zeile });
  });
}

/** Posten innerhalb seiner Art eine Stelle nach oben (-1) oder unten (+1). false = geht nicht weiter. */
export function postenVerschieben(id: number, richtung: -1 | 1): Promise<boolean> {
  return nacheinander(async () => {
    const alle = await ladePosten();
    const neu = verschobeneReihenfolge(alle, id, richtung);
    if (!neu) {
      if (!alle.some((p) => p.id === id)) throw new Error(FEHLT);
      return false;
    }
    if (!neu.length) return false;
    const vorher = new Map(alle.map((p) => [p.id, p.sortierung]));
    // ein Befehl für alle Zeilen: Reihenfolge ändert sich ganz oder gar nicht
    const werte: number[] = [];
    const faelle = neu.map((n) => {
      werte.push(n.id, n.sortierung);
      return `WHEN $${werte.length - 1} THEN $${werte.length}`;
    });
    const ids = neu.map((n) => n.id);
    await ausfuehren(
      `UPDATE posten SET sortierung = CASE id ${faelle.join(' ')} END WHERE id IN (${ids.map((_, i) => `$${werte.length + i + 1}`).join(', ')})`,
      [...werte, ...ids],
    );
    for (const n of neu) {
      const alt = vorher.get(n.id) ?? null;
      await protokollieren({ tabelle: 'posten', datensatzId: n.id, aktion: 'geaendert', alt: { sortierung: alt }, neu: { sortierung: n.sortierung } });
    }
    return true;
  });
}

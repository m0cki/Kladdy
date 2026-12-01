/* Vorlagen des Baukastens in der Datenbank (ANLEITUNG §5 Tabelle vorlagen, §7.0, §7.8; Seite pages/Vorlagen.tsx).
 *
 * Bedeutung der Tabelle `vorlagen` (Spalte `basis` seit Migration 0010, `archiviert` seit 0011, `abschnitte_json` seit 0014):
 * - Die mitgelieferten Designs liegen im Code (lib/vorlagen/standard.ts und abschnitte.ts: 'klassisch', bei der
 *   Quittung auch 'formular'), nie in der Tabelle, und werden nie verändert. Die Tabelle hält **eigene Vorlagen**,
 *   beliebig viele je Art, jede mit Namen („Meine Quittung“, „Quittung Garten“ …) und `basis` = ihr Design.
 * - Eine eigene Vorlage entsteht über „Neue Vorlage“ (Name frei, Stand der gerade gezeigten) oder bei der ersten
 *   Änderung an einem Design (Name „Meine Quittung“, „Meine Quittung (Formular)“, bei Bedarf mit Nummer). Jede weitere
 *   Änderung überschreibt `abschnitte_json` (und bei einem Designwechsel `basis`) derselben Zeile.
 * - `abschnitte_json` = Modell des Abschnitte-Editors (lib/vorlagen/abschnitte.ts, §7.8; seit Phase 2b der einzige
 *   Editor). NULL = noch keins (Vorlage aus der Zeit vor dem Typst-Satz): Dann gilt beim Lesen die Übersetzung von
 *   `bloecke_json` (`ausBausteinen`, eigene.ts `eigeneTypstVorlage`), bis die Vorlage zum ersten Mal gespeichert wird.
 * - `bloecke_json` (Bausteine wie in lib/vorlagen/bausteine.ts) wird nie überschrieben oder gelöscht. Neue Zeilen
 *   bekommen dort einmalig, was ihr Modell druckt (`druckBausteine`), weil die Spalte NOT NULL ist. Beim Lesen fallen
 *   unbekannte und für die Art nicht erlaubte Bausteine weg (`nurErlaubte`).
 * - „Entfernen“ löscht nie, sondern setzt `archiviert` = 1: Verweise aus `rechnungen.vorlage_id` (Entwürfe, ausgestellte
 *   Belege) bleiben gültig, „Rückgängig“ setzt 0. Entfernte sind nicht mehr wählbar; ein Entwurf, der eine nutzt, zeigt
 *   sie weiter.
 * - `ist_standard` hat seit 0011 keine Bedeutung mehr (neue Zeilen 0). Bis 0010 hieß 1 „Kopie gilt statt des Designs“;
 *   die Migration hat das in die Einstellung übertragen (siehe 0011).
 * - Welche Vorlage neue Belege einer Art nehmen, steht in der Einstellung 'vorlagen_design' ({ art: schluessel },
 *   Schlüssel 'klassisch' … oder 'eigen:<id>', lib/vorlagen/eigene.ts; fehlt oder ungültig ⇒ das Design bzw.
 *   'klassisch').
 * - Ausgestellte Belege frieren ihre Vorlage im `snapshot_json` ein (Version 2: Design, Gestaltung, Abschnitte; ältere
 *   Belege Version 1 mit Bausteinen): Spätere Änderungen hier oder ein App-Update der Standards verändern sie nicht.
 * - Einmaliger Hinweis nach dem Umstieg (Phase 2b): Einstellung 'vorlagen_umstieg_gesehen' (editor.ts).
 * Keine GoBD-Daten, aber wie die Einstellungen protokolliert (tabelle 'vorlagen', bei Änderungen nur die geänderten
 * Felder) und aus dem Frontend über die Schreib-Warteschlange (`nacheinander`) geschrieben. Lesen geht direkt (auch
 * innerhalb eines `nacheinander`-Auftrags, z. B. beim Finalisieren, ohne auf sich selbst zu warten).
 * Ohne Datenbank (Browser, npm run dev) gibt es nur die Designs, aktiv ist 'klassisch'. Tests: vorlagen.test.ts */
import { abfrage, ausfuehren, datenbankVerfuegbar, nacheinander, zeitstempel } from '../db';
import { druckBausteine, vorlageAusJson, vorlageNormalisieren, vorlagePruefen, type BelegVorlage } from '../vorlagen/abschnitte';
import { bausteineAusJson } from '../vorlagen/bausteine';
import { eigenerName, nurErlaubte } from '../vorlagen/baukasten';
import { BELEGARTEN, istBelegart, type Belegart } from '../vorlagen/dokument';
import { UMSTIEG_EINSTELLUNG, uebernommeneVorlagen, umstiegHinweisNoetig } from '../vorlagen/editor';
import {
  aktiverSchluessel,
  eigeneId,
  eigenSchluessel,
  freierName,
  istWaehlbar,
  nameBereinigen,
  namePruefen,
  vergebeneNamen,
  wahlListe,
  type EigeneVorlage,
  type VorlagenWahl,
} from '../vorlagen/eigene';
import { STANDARD_DESIGN, designSchluessel } from '../vorlagen/standard';
import { einstellungAendernDirekt, einstellungLesen, einstellungSchreiben } from './einstellungen';
import { aenderungen, protokollieren } from './protokoll';

export type { EigeneVorlage, VorlagenWahl } from '../vorlagen/eigene';

/** Zeile der Tabelle `vorlagen`, wie SQLite sie liefert. */
export interface VorlageZeile {
  id: number;
  name: string;
  art: string;
  /** Design der Vorlage; fehlt nur in Zeilen ohne die Spalte (Tests) ⇒ 'klassisch' */
  basis?: string | null;
  bloecke_json: string;
  /** 1 = entfernt; fehlt nur in Zeilen ohne die Spalte ⇒ 0 */
  archiviert?: number | null;
  /** neues Modell (Migration 0014); NULL bzw. fehlt = aus bloecke_json übersetzen */
  abschnitte_json?: string | null;
}

/** Einstellung: aktive Vorlage je Art, { rechnung: 'klassisch', quittung: 'eigen:12', … } */
export const DESIGN_EINSTELLUNG = 'vorlagen_design';

const SPALTEN = 'id, name, art, basis, bloecke_json, archiviert, abschnitte_json';
const ZEILEN_SQL = `SELECT ${SPALTEN} FROM vorlagen WHERE art = $1 ORDER BY id`;
const ZEILE_SQL = `SELECT ${SPALTEN} FROM vorlagen WHERE id = $1`;
const ANLEGEN_SQL =
  'INSERT INTO vorlagen (name, art, bloecke_json, ist_standard, geaendert_am, basis, archiviert, abschnitte_json) VALUES ($1, $2, $3, 0, $4, $5, 0, $6)';
const ABSCHNITTE_SQL = 'UPDATE vorlagen SET abschnitte_json = $1, basis = $2, geaendert_am = $3 WHERE id = $4';
const NAME_SQL = 'UPDATE vorlagen SET name = $1, geaendert_am = $2 WHERE id = $3';
const ARCHIV_SQL = 'UPDATE vorlagen SET archiviert = $1, geaendert_am = $2 WHERE id = $3';

/** Zeile lesen; fremde Arten (z. B. 'gutschrift') ⇒ null. */
export function vorlageAusZeile(z: VorlageZeile): EigeneVorlage | null {
  if (!istBelegart(z.art)) return null;
  return {
    id: z.id,
    name: z.name,
    art: z.art,
    basis: z.basis || STANDARD_DESIGN,
    bausteine: nurErlaubte(bausteineAusJson(z.bloecke_json), z.art),
    // neues Modell nur, wenn gespeichert (sonst übersetzt eigeneTypstVorlage die Bausteine)
    ...(z.abschnitte_json ? { modell: vorlageAusJson(z.art, z.abschnitte_json) } : {}),
    archiviert: !!z.archiviert,
  };
}

const zeilenDerArt = async (art: Belegart): Promise<EigeneVorlage[]> =>
  (await abfrage<VorlageZeile>(ZEILEN_SQL, [art])).flatMap((z) => {
    const v = vorlageAusZeile(z);
    return v ? [v] : [];
  });

async function zeileLesen(id: number): Promise<EigeneVorlage & { json: string; abschnitteJson: string | null }> {
  const z = (await abfrage<VorlageZeile>(ZEILE_SQL, [id]))[0];
  const v = z ? vorlageAusZeile(z) : null;
  if (!z || !v) throw new Error('Diese Vorlage gibt es nicht (mehr).');
  return { ...v, json: z.bloecke_json, abschnitteJson: z.abschnitte_json ?? null };
}

function ohneJson(z: EigeneVorlage & { json: string }): EigeneVorlage {
  const { id, name, art, basis, bausteine, modell, archiviert } = z;
  return { id, name, art, basis, bausteine, modell, archiviert };
}

/* ---------- Aktive Vorlage je Art (Einstellung 'vorlagen_design') ---------- */

const istObjekt = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

/** Gespeicherter Wert für eine Art (roh, noch nicht geprüft). */
export const wertFuerArt = (wert: unknown, art: Belegart): unknown => (istObjekt(wert) ? wert[art] : undefined);

/** Alle eigenen Vorlagen der Art, auch entfernte (`archiviert`). Ohne Datenbank keine. */
export async function ladeEigeneVorlagen(art: Belegart): Promise<EigeneVorlage[]> {
  if (!datenbankVerfuegbar()) return [];
  return zeilenDerArt(art);
}

/** Schlüssel der Vorlage, die neue Belege der Art nehmen. Ohne Datenbank 'klassisch'. */
export async function ladeAktivenSchluessel(art: Belegart, eigene?: readonly EigeneVorlage[]): Promise<string> {
  if (!datenbankVerfuegbar()) return STANDARD_DESIGN;
  const [wert, liste] = await Promise.all([einstellungLesen(DESIGN_EINSTELLUNG), eigene ?? zeilenDerArt(art)]);
  return aktiverSchluessel(art, wertFuerArt(wert, art), liste);
}

async function aktivSetzen(art: Belegart, schluessel: string): Promise<boolean> {
  return einstellungAendernDirekt(DESIGN_EINSTELLUNG, (alt) => ({ ...(istObjekt(alt) ? alt : {}), [art]: schluessel }));
}

/** Vorlage für neue Belege der Art festlegen (protokolliert). Andere Arten bleiben. false = keine Änderung. */
export function speichereAktiveVorlage(art: Belegart, schluessel: string): Promise<boolean> {
  return nacheinander(async () => {
    if (!istWaehlbar(art, schluessel, await zeilenDerArt(art))) throw new Error('Diese Vorlage gibt es nicht (mehr).');
    return aktivSetzen(art, schluessel);
  });
}

/* ---------- Lesen (auch für Beleg-Maske, Erfassen-Schublade, Termine) ---------- */

/** Wählbare Vorlagen der Art: Designs, dann eigene (entfernte mit `archiviert`); genau eine ist `aktiv`. */
export async function ladeVorlagenFuerArt(art: Belegart): Promise<VorlagenWahl[]> {
  const eigene = await ladeEigeneVorlagen(art);
  return wahlListe(art, eigene, await ladeAktivenSchluessel(art, eigene));
}

/** Die aktive Vorlage der Art (für neue Entwürfe, z. B. Duplizieren). */
export async function ladeAktiveWahl(art: Belegart): Promise<VorlagenWahl> {
  const liste = await ladeVorlagenFuerArt(art);
  return liste.find((v) => v.aktiv) ?? liste[0];
}

/* ---------- Hinweis nach dem Umstieg auf den Abschnitte-Editor (Phase 2b) ---------- */

/** Eigene Vorlage, die der Hinweis nach dem Umstieg nennt */
export interface UmstiegVorlage {
  id: number;
  art: Belegart;
  name: string;
}

/**
 * Hinweis „Deine Vorlagen wurden in den neuen Baukasten übernommen“: die nicht entfernten eigenen Vorlagen aller Arten,
 * die noch kein neues Modell haben (editor.ts `umstiegHinweisNoetig`); leer = kein Hinweis (weggeklickt, keine
 * solche Vorlage, ohne Datenbank).
 */
export async function ladeUmstiegHinweis(): Promise<UmstiegVorlage[]> {
  if (!datenbankVerfuegbar()) return [];
  const [gesehen, ...arten] = await Promise.all([einstellungLesen(UMSTIEG_EINSTELLUNG), ...BELEGARTEN.map((a) => zeilenDerArt(a))]);
  const alle = arten.flat();
  if (!umstiegHinweisNoetig(alle, gesehen)) return [];
  return uebernommeneVorlagen(alle).map(({ id, art, name }) => ({ id, art, name }));
}

/** Hinweis weggeklickt: kommt nie wieder (Einstellung, protokolliert). */
export const umstiegHinweisGesehen = (): Promise<boolean> => einstellungSchreiben(UMSTIEG_EINSTELLUNG, true);

/* ---------- Schreiben (Vorlagen-Seite) ---------- */

export interface AnlegenOptionen {
  /** fehlt ⇒ „Meine Quittung“ (bzw. „Meine Quittung (Formular)“), bei Bedarf mit Nummer */
  name?: string;
  /** gleich als aktive Vorlage der Art eintragen (erste Änderung am aktiven Design: neue Belege nehmen die Änderung) */
  aktivieren?: boolean;
}

/**
 * Neue eigene Vorlage mit diesem Modell anlegen (protokolliert): normalisiert und geprüft (vorlagePruefen), `basis` =
 * ihr Design, `abschnitte_json` = das Modell, `bloecke_json` = was es druckt (druckBausteine; NOT NULL, nur für alte
 * App-Stände). Name wird geprüft (nicht leer, nicht doppelt in der Art).
 */
export function vorlageAnlegen(art: Belegart, vorlage: BelegVorlage, o: AnlegenOptionen = {}): Promise<EigeneVorlage> {
  return nacheinander(async () => {
    const modell = vorlageNormalisieren(art, vorlage);
    const fehler = vorlagePruefen(art, modell);
    if (fehler) throw new Error(fehler);
    const vergeben = vergebeneNamen(art, await zeilenDerArt(art));
    const name = o.name === undefined ? freierName(eigenerName(art, modell.design), vergeben) : nameBereinigen(o.name);
    const nameFehler = namePruefen(name, vergeben);
    if (nameFehler) throw new Error(nameFehler);
    const bloecke = JSON.stringify(nurErlaubte(druckBausteine(art, modell), art));
    const json = JSON.stringify(modell);
    const { id } = await ausfuehren(ANLEGEN_SQL, [name, art, bloecke, zeitstempel(), modell.design, json]);
    if (id == null) throw new Error('Die eigene Vorlage wurde nicht angelegt.');
    await protokollieren({ tabelle: 'vorlagen', datensatzId: id, aktion: 'neu', neu: { name, art, basis: modell.design, abschnitte_json: json } });
    if (o.aktivieren) await aktivSetzen(art, eigenSchluessel(id));
    return { id, name, art, basis: modell.design, bausteine: bausteineAusJson(bloecke), modell, archiviert: false };
  });
}

/**
 * Modell einer eigenen Vorlage speichern (Spalte `abschnitte_json`, §7.8; bei einem Designwechsel auch `basis`):
 * normalisiert und geprüft (vorlagePruefen), protokolliert; `bloecke_json` bleibt unverändert. Ohne Änderung wird
 * weder geschrieben noch protokolliert. Für den Abschnitte-Editor der Vorlagen-Seite.
 */
export function speichereVorlageAbschnitte(id: number, vorlage: BelegVorlage): Promise<EigeneVorlage> {
  return nacheinander(async () => {
    const alt = await zeileLesen(id);
    const neu = vorlageNormalisieren(alt.art, vorlage);
    const fehler = vorlagePruefen(alt.art, neu);
    if (fehler) throw new Error(fehler);
    const json = JSON.stringify(neu);
    const diff = aenderungen({ abschnitte_json: alt.abschnitteJson, basis: alt.basis }, { abschnitte_json: json, basis: neu.design });
    if (diff) {
      await ausfuehren(ABSCHNITTE_SQL, [json, neu.design, zeitstempel(), id]);
      await protokollieren({ tabelle: 'vorlagen', datensatzId: id, aktion: 'geaendert', ...diff });
    }
    return { ...ohneJson(alt), basis: neu.design, modell: neu };
  });
}

/** Eigene Vorlage umbenennen (geprüft wie beim Anlegen). */
export function vorlageUmbenennen(id: number, name: string): Promise<EigeneVorlage> {
  return nacheinander(async () => {
    const alt = await zeileLesen(id);
    const neu = nameBereinigen(name);
    const fehler = namePruefen(neu, vergebeneNamen(alt.art, await zeilenDerArt(alt.art), id));
    if (fehler) throw new Error(fehler);
    if (neu !== alt.name) {
      await ausfuehren(NAME_SQL, [neu, zeitstempel(), id]);
      await protokollieren({ tabelle: 'vorlagen', datensatzId: id, aktion: 'geaendert', alt: { name: alt.name }, neu: { name: neu } });
    }
    return { ...ohneJson(alt), name: neu };
  });
}

/**
 * Eigene Vorlage entfernen: nie löschen, nur `archiviert` = 1 (Belege und Entwürfe verweisen weiter auf sie). War sie
 * die aktive, nehmen neue Belege wieder ihr Design. `warAktiv` für „Rückgängig“.
 */
export function vorlageEntfernen(id: number): Promise<{ vorlage: EigeneVorlage; warAktiv: boolean }> {
  return nacheinander(async () => {
    const v = ohneJson(await zeileLesen(id));
    if (v.archiviert) return { vorlage: v, warAktiv: false };
    const warAktiv = eigeneId(wertFuerArt(await einstellungLesen(DESIGN_EINSTELLUNG), v.art)) === id;
    await ausfuehren(ARCHIV_SQL, [1, zeitstempel(), id]);
    await protokollieren({ tabelle: 'vorlagen', datensatzId: id, aktion: 'geaendert', alt: { archiviert: 0 }, neu: { archiviert: 1 } });
    if (warAktiv) await aktivSetzen(v.art, designSchluessel(v.art, v.basis));
    return { vorlage: { ...v, archiviert: true }, warAktiv };
  });
}

/** „Rückgängig“ nach dem Entfernen: wieder wählbar, auf Wunsch wieder aktiv. */
export function vorlageWiederherstellen(id: number, aktivieren = false): Promise<EigeneVorlage> {
  return nacheinander(async () => {
    const v = ohneJson(await zeileLesen(id));
    if (v.archiviert) {
      await ausfuehren(ARCHIV_SQL, [0, zeitstempel(), id]);
      await protokollieren({ tabelle: 'vorlagen', datensatzId: id, aktion: 'geaendert', alt: { archiviert: 1 }, neu: { archiviert: 0 } });
    }
    if (aktivieren) await aktivSetzen(v.art, eigenSchluessel(id));
    return { ...v, archiviert: false };
  });
}

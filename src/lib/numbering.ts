/* Nummernkreise (ANLEITUNG §5 Tabelle nummernkreise, §6 „Laufende Nummern“, §6.10 „Nummernkreise (Muster mit Vorschau)“).
 * Reine Logik: Muster prüfen, Nummer formatieren, nächsten Stand berechnen. Vergeben wird atomar in Rust (nummern.rs:
 * eine Transaktion, Nummer erst beim Ausstellen, schon vergebene werden übersprungen, nie wiederverwenden).
 * Belegnummern (Quittung, Rechnung, Angebot, Eigenbeleg) trägt man standardmäßig selbst ein (Entscheidung vom
 * 29.11.2026); die Kreise liefern dann nur den Vorschlag. Automatisch vergeben nur mit der Einstellung
 * „Belegnummern automatisch vergeben“ (belegnummernAutomatisch). Schon vorhandene Nummern und unübliche Zeichen sind nur
 * Hinweise (eigeneNummerHinweise), hart sind nur Steuerzeichen und Länge (eigeneNummerFehler, wie Rust). Ohne Automatik
 * darf die Nummer leer bleiben: der Beleg wird ohne Nummer ausgestellt (rechnungen.nummer '', Entwurf = null;
 * istAusgestellt, nummerText).
 * Buchungs- und Kundennummern bleiben automatisch und eindeutig. Tests: numbering.test.ts
 *
 * Platzhalter im Muster:  {JJJJ} Jahr vierstellig · {JJ} Jahr zweistellig · {N…} laufende Nummer, mit Nullen auf so viele
 * Stellen aufgefüllt, wie N dastehen (1–8). Größere Nummern werden nicht abgeschnitten (RE-2026-1000).
 * Kreise mit Jahr im Muster beginnen jedes Jahr wieder bei 1; Kreise ohne Jahr (Kunde) laufen immer weiter. */

export type NummernkreisId = 'buchung' | 'rechnung' | 'quittung' | 'angebot' | 'eigenbeleg' | 'kunde';

/** Zeile aus der Tabelle nummernkreise. jahr = 0: noch nie benutzt bzw. jahresunabhängig. */
export interface Nummernkreis {
  id: NummernkreisId;
  muster: string;
  jahr: number;
  naechste: number;
}

/** Standardmuster wie in 0002_standarddaten.sql und im Prototyp (QU-2026-105, RE-2026-014, 2026-0001, K-0012). */
export const STANDARD_MUSTER: Readonly<Record<NummernkreisId, string>> = {
  buchung: '{JJJJ}-{NNNN}',
  rechnung: 'RE-{JJJJ}-{NNN}',
  quittung: 'QU-{JJJJ}-{NNN}',
  angebot: 'AN-{JJJJ}-{NNN}',
  eigenbeleg: 'EB-{JJJJ}-{NNN}',
  kunde: 'K-{NNNN}',
};

export const KREIS_NAMEN: Readonly<Record<NummernkreisId, string>> = {
  buchung: 'Buchung',
  rechnung: 'Rechnung',
  quittung: 'Quittung',
  angebot: 'Angebot',
  eigenbeleg: 'Eigenbeleg',
  kunde: 'Kunde',
};

/** Bezeichnung der Nummer selbst (Einstellungen, Suche). */
export const NUMMER_NAMEN: Readonly<Record<NummernkreisId, string>> = {
  buchung: 'Buchungsnummer',
  rechnung: 'Rechnungsnummer',
  quittung: 'Quittungsnummer',
  angebot: 'Angebotsnummer',
  eigenbeleg: 'Eigenbelegnummer',
  kunde: 'Kundennummer',
};

/** Anzeige-Reihenfolge: Buchungen, dann Belege (Quittung zuerst, sie ist der Standard), zuletzt Kunden. */
export const KREIS_REIHENFOLGE: readonly NummernkreisId[] = ['buchung', 'quittung', 'rechnung', 'angebot', 'eigenbeleg', 'kunde'];

const PLATZHALTER = /\{([^{}]*)\}/g;
/** Zeichen außerhalb der Platzhalter: Buchstaben (auch Umlaute), Ziffern und - _ / . (keine Leerzeichen, nichts für LaTeX/Dateinamen Heikles). */
const ERLAUBT = /^[\p{L}\d\-_/.]*$/u;
const MAX_LAENGE = 40;

/** Prüft ein Muster. Gibt eine Fehlermeldung (deutsch, für die Einstellungen) oder null zurück. */
export function musterFehler(muster: string): string | null {
  if (!muster.trim()) return 'Das Muster darf nicht leer sein.';
  if (muster.length > MAX_LAENGE) return `Das Muster darf höchstens ${MAX_LAENGE} Zeichen lang sein.`;
  let nummern = 0;
  for (const [, name] of muster.matchAll(PLATZHALTER)) {
    if (/^N{1,8}$/.test(name)) nummern++;
    else if (name !== 'JJJJ' && name !== 'JJ') return `Unbekannter Platzhalter {${name}}. Erlaubt: {JJJJ}, {JJ}, {NNN} …`;
  }
  if (nummern === 0) return 'Das Muster braucht eine laufende Nummer, z. B. {NNN}.';
  if (nummern > 1) return 'Das Muster darf nur eine laufende Nummer enthalten.';
  const rest = muster.replace(PLATZHALTER, '');
  if (/[{}]/.test(rest)) return 'Geschweifte Klammern nur für Platzhalter verwenden.';
  if (!ERLAUBT.test(rest)) return 'Erlaubt sind Buchstaben, Ziffern und - _ / . (keine Leerzeichen).';
  return null;
}

/** Enthält das Muster ein Jahr? Dann beginnt der Kreis jedes Jahr neu. */
export function istJahresabhaengig(muster: string): boolean {
  return /\{JJ(JJ)?\}/.test(muster);
}

/** Nummer nach Muster, z. B. formatNummer('RE-{JJJJ}-{NNN}', 2026, 14) = 'RE-2026-014'. */
export function formatNummer(muster: string, jahr: number, laufend: number): string {
  const fehler = musterFehler(muster);
  if (fehler) throw new Error(`Ungültiges Muster „${muster}“: ${fehler}`);
  if (!Number.isSafeInteger(laufend) || laufend < 1) throw new RangeError(`Laufende Nummer ${laufend} ist ungültig`);
  if (istJahresabhaengig(muster) && !(Number.isInteger(jahr) && jahr >= 1000 && jahr <= 9999)) {
    throw new RangeError(`Jahr ${jahr} ist ungültig`);
  }
  return muster.replace(PLATZHALTER, (_, name: string) => {
    if (name === 'JJJJ') return String(jahr);
    if (name === 'JJ') return String(jahr % 100).padStart(2, '0');
    return String(laufend).padStart(name.length, '0');
  });
}

/** Vorschau für die Einstellungen: die erste Nummer im Jahr, z. B. 'QU-2026-001'. null bei ungültigem Muster. */
export function vorschau(muster: string, jahr: number): string | null {
  return musterFehler(muster) ? null : formatNummer(muster, jahr, 1);
}

export interface Vergabe {
  /** die vergebene Nummer, z. B. 'QU-2026-105' */
  nummer: string;
  /** laufender Teil der vergebenen Nummer */
  laufend: number;
  /** neuer Stand des Kreises (jahr, naechste), der in derselben Transaktion gespeichert wird */
  stand: Pick<Nummernkreis, 'jahr' | 'naechste'>;
}

/**
 * Nächste Nummer eines Kreises im Jahr `jahrJetzt` (Jahr des Belegs bzw. Zahlungsdatums), ohne etwas zu speichern.
 * - Jahresabhängig und neues Jahr ⇒ beginnt bei 1, jahr wird gesetzt.
 * - Jahresabhängig und älteres Jahr als der Kreis ⇒ Fehler: Der Kreis hat nur einen Stand (eine Zeile je Kreis),
 *   ein abgeschlossenes Jahr lässt sich nicht weiterzählen, ohne Nummern doppelt zu vergeben.
 * - Ohne Jahr im Muster ⇒ jahr bleibt 0, es wird einfach weitergezählt.
 * Für die Anzeige „erhält Nr. QU-2026-105“ genügt `naechsteNummer(kreis, jahr).nummer`.
 */
export function naechsteNummer(kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'>, jahrJetzt: number): Vergabe {
  if (!Number.isSafeInteger(kreis.naechste) || kreis.naechste < 1) {
    throw new RangeError(`Nummernkreis-Stand ${kreis.naechste} ist ungültig`);
  }
  if (!istJahresabhaengig(kreis.muster)) {
    const laufend = kreis.naechste;
    return { nummer: formatNummer(kreis.muster, jahrJetzt, laufend), laufend, stand: { jahr: 0, naechste: laufend + 1 } };
  }
  if (jahrJetzt < kreis.jahr) {
    throw new RangeError(`Der Nummernkreis steht schon auf ${kreis.jahr}; für ${jahrJetzt} kann keine Nummer mehr vergeben werden`);
  }
  const laufend = jahrJetzt > kreis.jahr ? 1 : kreis.naechste;
  return {
    nummer: formatNummer(kreis.muster, jahrJetzt, laufend),
    laufend,
    stand: { jahr: jahrJetzt, naechste: laufend + 1 },
  };
}

/* ---------- Einstellungen › Nummernkreise: Muster wechseln, Zähler setzen (GoBD: nie eine Nummer doppelt) ---------- */

const regexText = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');

/** Regex für genau die Nummern dieses Musters im Jahr `jahr`; Gruppe 1 = laufende Nummer (auch länger als die Nullen). */
export function musterRegex(muster: string, jahr: number): RegExp {
  let quelle = '';
  let pos = 0;
  for (const m of muster.matchAll(PLATZHALTER)) {
    quelle += regexText(muster.slice(pos, m.index));
    const name = m[1];
    if (name === 'JJJJ') quelle += String(jahr);
    else if (name === 'JJ') quelle += String(jahr % 100).padStart(2, '0');
    else quelle += `(\\d{${name.length},})`;
    pos = m.index + m[0].length;
  }
  quelle += regexText(muster.slice(pos));
  return new RegExp(`^${quelle}$`);
}

/** Höchste laufende Nummer unter `nummern`, die zum Muster im Jahr `jahr` passt (0 = keine). */
export function hoechsteLaufende(muster: string, jahr: number, nummern: readonly string[]): number {
  const re = musterRegex(muster, jahr);
  let max = 0;
  for (const n of nummern) {
    const m = re.exec(n);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return max;
}

/** Könnten zwei Muster dieselbe Nummer erzeugen? Vorsichtig: gleiche Form ohne Rücksicht auf Stellenzahl und Jahresformat. */
export function musterKollidieren(a: string, b: string): boolean {
  const form = (m: string) => m.replace(/\{JJ(JJ)?\}/g, '{J}').replace(/\{N+\}/g, '{N}');
  return form(a) === form(b);
}

/**
 * Prüft ein neues Muster für einen Kreis, bevor es gespeichert wird. null = in Ordnung.
 * - `vergebene`: alle Nummern, die es in der Zieltabelle schon gibt (buchungen, rechnungen bzw. kunden)
 * - `andere`: die übrigen Kreise, die in dieselbe Tabelle schreiben (Vorschläge und automatische Nummern sollen über alle
 *   Belegarten verschieden bleiben, auch wenn rechnungen.nummer seit 0013 nicht mehr eindeutig ist)
 */
export function musterWechselFehler(
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'>,
  neu: string,
  jahrJetzt: number,
  vergebene: readonly string[],
  andere: readonly { name: string; muster: string }[] = [],
): string | null {
  const fehler = musterFehler(neu);
  if (fehler) return fehler;
  const gleich = andere.find((k) => musterKollidieren(k.muster, neu));
  if (gleich) return `Zu ähnlich wie das Muster für ${gleich.name} (${gleich.muster}) – Nummern könnten doppelt vorkommen.`;
  let v: Vergabe;
  try {
    v = naechsteNummer({ ...kreis, muster: neu }, jahrJetzt);
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
  const hoechste = hoechsteLaufende(neu, jahrJetzt, vergebene);
  if (hoechste >= v.laufend) {
    return `Mit diesem Muster wäre ${v.nummer} schon vergeben (bis ${formatNummer(neu, jahrJetzt, hoechste)}). Nummern werden nie wiederverwendet.`;
  }
  return null;
}

/** Größte erlaubte laufende Nummer (Schutz vor Tippfehlern wie 1000000; wie ZAEHLER_MAX in nummern.rs). */
export const ZAEHLER_MAX = 99_999_999;

/**
 * Nächste laufende Nummer setzen, z. B. beim Umstieg aus einem anderen Programm (RE-2026-015 statt -001) oder
 * zurück nach einem Tippfehler. Auch nach unten: Schon vergebene Nummern überspringt die Vergabe (nummern.rs), es
 * wird also nie eine Nummer doppelt vergeben; Lücken darunter bleiben Lücken.
 * Liefert den neuen Stand (jahr, naechste) für ein UPDATE (`senkt` = kleiner als bisher) oder eine Fehlermeldung.
 */
export function zaehlerSetzen(
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'>,
  neu: number,
  jahrJetzt: number,
): { stand: Pick<Nummernkreis, 'jahr' | 'naechste'>; senkt: boolean } | { fehler: string } {
  let v: Vergabe;
  try {
    v = naechsteNummer(kreis, jahrJetzt);
  } catch (e) {
    return { fehler: e instanceof Error ? e.message : String(e) };
  }
  if (!Number.isSafeInteger(neu) || neu < 1 || neu > ZAEHLER_MAX) return { fehler: `Bitte eine ganze Zahl von 1 bis ${ZAEHLER_MAX.toLocaleString('de-DE')} eintragen.` };
  if (neu === v.laufend) return { fehler: `${v.nummer} ist schon die nächste Nummer.` };
  return { stand: { jahr: istJahresabhaengig(kreis.muster) ? jahrJetzt : 0, naechste: neu }, senkt: neu < v.laufend };
}

/** Schon vergebene Nummern: ein Set oder die Map der vorhandenen Belege (VorhandeneBelege) – gebraucht wird nur `has`. */
export type NummernMenge = Pick<ReadonlySet<string>, 'has' | 'size'>;

/**
 * Die Nummer, die die Vergabe wirklich vergibt: wie `naechsteNummer`, aber schon vergebene Nummern (`vergebene`, aus
 * der Tabelle des Kreises, auch gelöschte) werden übersprungen – wie `vergeben_mit` in nummern.rs. Nie rückwärts.
 */
export function naechsteFreieNummer(
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'>,
  jahrJetzt: number,
  vergebene: NummernMenge = new Set(),
): Vergabe {
  let v = naechsteNummer(kreis, jahrJetzt);
  // jede Runde überspringt eine andere vergebene Nummer, endet also spätestens nach vergebene.size Runden
  for (let i = 0; i <= vergebene.size && vergebene.has(v.nummer); i++) {
    v = naechsteNummer({ muster: kreis.muster, ...v.stand }, jahrJetzt);
  }
  return v;
}

/* ---------- Belegnummer selbst eintragen (Beleg-Maske, Erfassen; geprüft wird beim Ausstellen in nummern.rs) ---------- */

/** Einstellung „Belegnummern automatisch vergeben“ (Einstellungen › Nummernkreise); fehlt sie, ist sie aus. */
export const EINSTELLUNG_BELEGNUMMERN_AUTO = 'belegnummern_auto';

/** Gespeicherten Wert lesen (wie nummern::automatisch in Rust): nur `true` schaltet die automatische Vergabe ein. */
export const belegnummernAutomatisch = (wert: unknown): boolean => wert === true;

/** Höchstlänge einer Belegnummer in Zeichen (wie MAX_NUMMER in nummern.rs). */
export const MAX_NUMMER = 60;

/* ---------- Ausgestellt oder Entwurf, Anzeige der Nummer ---------- */

/**
 * Ausgestellt? Entwurf = nummer null. Ausgestellt ist jede gesetzte Nummer, auch '' – so steht ein Beleg, der ohne
 * Automatik und ohne eingetragene Nummer ausgestellt wurde (Entscheidung vom 29.11.2026). Nie über Wahrheitswert prüfen
 * (`!!nummer`), sonst gilt er als Entwurf. Wie `ist_ausgestellt` in rechnungen.rs und die Trigger aus 0007.
 */
export const istAusgestellt = (b: { nummer?: string | null }): boolean => b.nummer != null;

/** Ohne Nummer ausgestellt (nummer '')? */
export const ohneNummer = (n: string | null | undefined): boolean => n === '';

/** Text für „ohne Nummer ausgestellt“ (Liste, Titel, Meldungen; wie nummer_anzeige in nummern.rs). */
export const OHNE_NR = 'ohne Nr.';

/** Belegnummer zur Anzeige: '' ⇒ „ohne Nr.“, null/undefined (Entwurf, keine) ⇒ `sonst`. */
export const nummerText = (n: string | null | undefined, sonst = ''): string => (n ? n : n === '' ? OHNE_NR : sonst);

/** Hinweis im Nummernfeld, wenn ohne Automatik nichts eingetragen ist (blockiert nicht). */
export const HINWEIS_OHNE_NUMMER = 'Ohne Belegnummer – der Beleg wird ohne Nummer ausgestellt.';

/** Schon vorhandene Belegnummern: Nummer ⇒ der (erste) Beleg, der sie trägt – für den Hinweis „gibt es schon“. */
export type VorhandeneBelege = ReadonlyMap<string, { art: string; datum: string | null }>;

/** Rechtlicher Hinweis bei selbst eingetragenen Nummern (§ 14 Abs. 4 Nr. 4 UStG). */
export const HINWEIS_EINDEUTIG = 'Rechnungsnummern sollten rechtlich eindeutig sein – jede Nummer nur einmal vergeben.';

export const HINWEIS_UNUEBLICH = 'Enthält Zeichen außer Buchstaben, Ziffern und - _ / . – das geht, ist aber unüblich';

/**
 * Prüft eine selbst eingetragene Belegnummer auf das, was das Ausstellen wirklich verhindert (wie eigene_nummer_fehler
 * in nummern.rs): länger als MAX_NUMMER Zeichen, Zeilenumbrüche oder Steuerzeichen; leer nur, wenn „Eigene Nummer“ bei
 * automatischer Vergabe gewählt ist (ohne Automatik ist leer erlaubt: eigeneNummerPruefen ⇒ 'leer'). null = ausstellbar.
 * Schon vorhandene Nummern und unübliche Zeichen sind nur Hinweise (eigeneNummerHinweise).
 */
export function eigeneNummerFehler(nummer: string): string | null {
  const n = nummer.trim();
  if (!n) return 'Bitte eine Belegnummer eintragen.';
  if ([...n].length > MAX_NUMMER) return `Die Nummer darf höchstens ${MAX_NUMMER} Zeichen lang sein.`;
  if (/\p{Cc}/u.test(n)) return 'Die Nummer darf keine Zeilenumbrüche oder Steuerzeichen enthalten.';
  return null;
}

const ART_ANZEIGE: Readonly<Record<string, string>> = {
  rechnung: 'Rechnung',
  quittung: 'Quittung',
  angebot: 'Angebot',
  eigenbeleg: 'Eigenbeleg',
  gutschrift: 'Gutschrift',
  storno: 'Storno',
};
const datumDe = (iso: string): string => (/^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : iso);

/** Hinweise zu einer eingetragenen Nummer (blockieren nie): gibt es schon (mit Art und Datum des Belegs), unübliche Zeichen. */
export function eigeneNummerHinweise(eingabe: string, vorhandene?: VorhandeneBelege): string[] {
  const n = eingabe.trim();
  if (!n) return [];
  const hinweise: string[] = [];
  const da = vorhandene?.get(n);
  if (da) {
    const art = ART_ANZEIGE[da.art] ?? 'Beleg';
    hinweise.push(`Diese Nummer gibt es schon: ${art} ${n}${da.datum ? ` vom ${datumDe(da.datum)}` : ''}`);
  }
  if (!ERLAUBT.test(n)) hinweise.push(HINWEIS_UNUEBLICH);
  return hinweise;
}

/** Laufender Teil einer Nummer, wenn sie genau zum Muster im Jahr `jahr` passt (wie laufende_aus_nummer in Rust). */
export function laufendeAusNummer(muster: string, jahr: number, nummer: string): number | null {
  if (musterFehler(muster)) return null;
  if (istJahresabhaengig(muster) && !(Number.isInteger(jahr) && jahr >= 1000 && jahr <= 9999)) return null;
  const m = musterRegex(muster, jahr).exec(nummer);
  if (!m || !/^\d+$/.test(m[1])) return null;
  const ziffern = m[1].replace(/^0+/, '');
  if (ziffern.length > 8) return null;
  const laufend = Number(ziffern || '0');
  return laufend >= 1 && laufend <= ZAEHLER_MAX ? laufend : null;
}

/**
 * Neuer Stand des Kreises nach einer eigenen Nummer für einen Beleg vom Jahr `jahrBeleg` (wie stand_nach_eigener in
 * Rust). null = Zähler bleibt: passt nicht zum Muster, liegt darunter (füllt eine Lücke) oder gehört zu einem älteren Jahr.
 */
export function standNachEigener(
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'>,
  jahrBeleg: number,
  nummer: string,
): Pick<Nummernkreis, 'jahr' | 'naechste'> | null {
  const laufend = laufendeAusNummer(kreis.muster, jahrBeleg, nummer.trim());
  if (laufend === null) return null;
  if (!istJahresabhaengig(kreis.muster)) return laufend >= kreis.naechste ? { jahr: 0, naechste: laufend + 1 } : null;
  if (jahrBeleg > kreis.jahr) return { jahr: jahrBeleg, naechste: laufend + 1 };
  return jahrBeleg === kreis.jahr && laufend >= kreis.naechste ? { jahr: kreis.jahr, naechste: laufend + 1 } : null;
}

export interface EigeneNummerPruefung {
  /** fehler: so nicht ausstellbar · leer: ohne Automatik nichts eingetragen ⇒ ohne Nummer ausgestellt (Hinweis, sperrt
   *  nicht) · sprung: Zähler läuft danach dahinter weiter · luecke: liegt darunter · fremd: anderes Format */
  art: 'fehler' | 'leer' | 'sprung' | 'luecke' | 'fremd';
  /** Rückmeldung (leer = nichts zu sagen) */
  text: string;
  /** Hinweise im Warnstil (schon vorhanden, unübliche Zeichen) – blockieren nie */
  hinweise: string[];
}

/**
 * Live-Rückmeldung zur eingetragenen Nummer im Nummernfeld. `kreis` = Kreis der Belegart (null = unbekannt, z. B. im
 * Browser ohne Datenbank), `vorhandene` = schon vorhandene Belegnummern (rechnungen), `automatisch` = Einstellung
 * „Belegnummern automatisch vergeben“ (sonst ist der Kreis nur der Vorschlag).
 */
export function eigeneNummerPruefen(
  eingabe: string,
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'> | null,
  jahrBeleg: number,
  vorhandene?: VorhandeneBelege,
  automatisch = true,
): EigeneNummerPruefung {
  const nummer = eingabe.trim();
  // ohne Automatik darf das Feld leer bleiben: der Beleg wird dann ohne Nummer ausgestellt (nummer '')
  if (!nummer && !automatisch) return { art: 'leer', text: HINWEIS_OHNE_NUMMER, hinweise: [] };
  const fehler = eigeneNummerFehler(nummer);
  if (fehler) return { art: 'fehler', text: fehler, hinweise: [] };
  const hinweise = eigeneNummerHinweise(nummer, vorhandene);
  if (!kreis) return { art: 'fremd', text: automatisch ? 'Wird beim Ausstellen geprüft.' : '', hinweise };
  const stand = standNachEigener(kreis, jahrBeleg, nummer);
  if (stand) {
    try {
      const weiter = naechsteFreieNummer({ muster: kreis.muster, ...stand }, Math.max(jahrBeleg, stand.jahr), vorhandene);
      const text = automatisch
        ? `Automatische Nummern laufen danach ab ${weiter.nummer} weiter.`
        : `Nächster Vorschlag danach: ${weiter.nummer}.`;
      return { art: 'sprung', text, hinweise };
    } catch {
      const text = automatisch ? 'Automatische Nummern laufen danach hinter dieser Nummer weiter.' : '';
      return { art: 'sprung', text, hinweise };
    }
  }
  if (laufendeAusNummer(kreis.muster, jahrBeleg, nummer) !== null) {
    const text = automatisch
      ? 'Liegt unter der nächsten automatischen Nummer und füllt eine Lücke; der Zähler bleibt.'
      : 'Liegt unter dem nächsten Vorschlag; der Zähler bleibt.';
    return { art: 'luecke', text, hinweise };
  }
  const text = automatisch ? 'Eigenes Format – die automatischen Nummern laufen unverändert weiter.' : '';
  return { art: 'fremd', text, hinweise };
}

/* ---------- Nummer des Stornobelegs (Storno-Dialog, gesetzt in rechnungen.rs stornieren) ---------- */

/** Hinweis im Storno-Dialog, wenn ohne Automatik nichts eingetragen ist (blockiert nicht). */
export const HINWEIS_STORNO_OHNE_NUMMER = 'Ohne Belegnummer – der Stornobeleg wird ohne Nummer ausgestellt.';

/**
 * Vorschlag für die Nummer des Stornobelegs: die nächste freie aus dem Kreis des Originals im Jahr von heute (wie
 * nummer_festlegen in rechnungen.rs, nie rückwärts). null = Kreis unbekannt oder Muster kaputt.
 */
export function stornoNummerVorschlag(
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'> | null | undefined,
  jahrHeute: number,
  vergebene?: NummernMenge,
): string | null {
  if (!kreis) return null;
  try {
    return naechsteFreieNummer(kreis, Math.max(jahrHeute, kreis.jahr), vergebene).nummer;
  } catch {
    return null;
  }
}

/**
 * Live-Rückmeldung zur Nummer des Stornobelegs ohne Automatik: wie eigeneNummerPruefen (schon vorhanden, unübliche
 * Zeichen nur Hinweise), leer ⇒ HINWEIS_STORNO_OHNE_NUMMER.
 */
export function stornoNummerPruefen(
  eingabe: string,
  kreis: Pick<Nummernkreis, 'muster' | 'jahr' | 'naechste'> | null,
  jahrHeute: number,
  vorhandene?: VorhandeneBelege,
): EigeneNummerPruefung {
  const p = eigeneNummerPruefen(eingabe, kreis, jahrHeute, vorhandene, false);
  return p.art === 'leer' ? { ...p, text: HINWEIS_STORNO_OHNE_NUMMER } : p;
}

/**
 * Was der Storno-Dialog an Rust schickt (`eigene_nummer`): mit Automatik nichts (null ⇒ nächste freie Nummer), ohne die
 * Eingabe wie getippt ('' ⇒ ohne Nummer; Rust schneidet Leerraum ab).
 */
export const stornoEigeneNummer = (automatisch: boolean, eingabe: string): string | null => (automatisch ? null : eingabe);

/* ---------- Anzeige in Einstellungen › Nummernkreise ---------- */

/**
 * Live-Vorschau: nächste Nummer des Kreises mit (ggf. gerade getipptem) Muster, oder eine Fehlermeldung.
 * Mit `vergebene` die wirklich vergebene (schon vergebene übersprungen, s. naechsteFreieNummer).
 */
export function kreisVorschau(
  kreis: Pick<Nummernkreis, 'jahr' | 'naechste'>,
  muster: string,
  jahrJetzt: number,
  vergebene?: NummernMenge,
): { nummer: string; laufend: number } | { fehler: string } {
  const fehler = musterFehler(muster);
  if (fehler) return { fehler };
  try {
    const v = naechsteFreieNummer({ ...kreis, muster }, jahrJetzt, vergebene);
    return { nummer: v.nummer, laufend: v.laufend };
  } catch (e) {
    return { fehler: e instanceof Error ? e.message : String(e) };
  }
}

/** Eingabe „Nächste laufende Nummer“ lesen (Leerzeichen und Tausenderpunkte erlaubt); null = keine ganze Zahl. */
export function laufendeLesen(eingabe: string): number | null {
  const t = eingabe.replace(/[\s. ]/g, '');
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return Number.isSafeInteger(n) ? n : null;
}

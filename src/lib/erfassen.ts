/* Der eine Erfassen-Weg (§6, §6.4): `erfassen(vorbelegung)` öffnet die Erfassen-Schublade von jeder Seite aus
 * („+ Erfassen“ im Kopf von Ein- & Ausgänge, ⌘N, Befehlspalette; andere Seiten nur vorbelegt, z. B. Termine mit
 * `termin` und `entwurf` zum Ausstellen des vorbereiteten Belegs, Ein- & Ausgänge › Fällig mit `wiederkehrend`).
 * `bearbeiten(id)` öffnet
 * dieselbe Schublade mit einer bestehenden Buchung. Mit ungespeicherten Eingaben wird vorher nachgefragt
 * (Toast „Verwerfen“ / „Weiter bearbeiten“), ebenso beim Schließen.
 * Belegerkennung (Datei-Drop, ⌘O): lib/belegablage.ts startet sie nach dem Öffnen bzw. Vormerken, das Ergebnis kommt als
 * `erkennung` hierher (gebunden an Auftrag und Datei); die Schublade füllt damit leere Felder (lib/erkennung/anwenden.ts). */
import { create } from 'zustand';
import { useUi } from '../store/ui';
import { belegeZusammenfuehren, type VorgemerkterBeleg } from './belege';
import type { BuchungTyp, Zahlungsart } from './buchungen';
import type { ErtragsArt } from './ertrag';
import type { Erkennung } from './erkennung/regeln';

export interface Vorbelegung {
  typ?: BuchungTyp;
  /** Cent */
  betrag?: number;
  /** Beschreibung */
  text?: string;
  /** Zahlungsdatum 'YYYY-MM-DD' */
  datum?: string;
  /** Kunden-ID (immer eine Einnahme) */
  kunde?: number;
  /** Geschäft (Ausgabe) */
  lieferant?: string;
  zahlungsart?: Zahlungsart;
  belegnummer?: string;
  /** schon geprüfte Belegdateien (Datei-Drop, ⌘O) */
  belege?: VorgemerkterBeleg[];
  /** Einnahme mit eigenem Beleg, Art vorgewählt (Neu-Menü, Befehlspalette, Menü „Quittung/Rechnung schreiben …“) */
  beleg?: ErtragsArt;
  /** Termin, zu dem die Einnahme gehört (Termine › „Quittung ausstellen“): wird beim Speichern abgehakt bzw. „ohne
   *  Beleg“ bzw. mit der zugeordneten Rechnung abgeschlossen (§6.5) */
  termin?: number;
  /** vorbereiteter Beleg ohne Nummer: „Beleg erstellen“ stellt diesen Entwurf mit Nummer aus statt einen neuen */
  entwurf?: number;
  /** Vorlage des Belegs vorgewählt (Vorlagen › „Damit ausstellen“): eigene Vorlage (id) bzw. Design (id null) */
  vorlage?: { id: number | null; design: string };
  /** Kategorie vorgewählt (nur wenn sie zum Typ passt und wählbar ist) */
  kategorie?: number;
  /** fällige wiederkehrende Zahlung (Ein- & Ausgänge › Fällig › „Buchen“): Speichern bucht sie und rückt ihre Fälligkeit
   *  in derselben Transaktion weiter (immer „Ohne eigenen Beleg“; ein Beleg lässt sich danach an der Zeile erstellen) */
  wiederkehrend?: { id: number; faellig: string; name: string; naechste: string };
}

/** `beleg` beim Bearbeiten: gleich „Beleg erstellen“ dieser Art (Einnahme ohne eigenen Beleg, nachträglich). */
/** bearbeiten: `beleg` = „Beleg erstellen“ vorgewählt; `wiederholen` = gleich zu „Wiederholen“ (Ein- & Ausgänge › „⋯“ ›
 *  „Als wiederkehrend anlegen …“) */
export type Auftrag = { art: 'neu'; vorbelegung: Vorbelegung; n: number } | { art: 'bearbeiten'; id: number; n: number; beleg?: ErtragsArt; wiederholen?: boolean };

interface ErfassenState {
  auftrag: Auftrag | null;
  /** Vorgemerkte Belegdateien der offenen Schublade (werden beim Speichern bzw. „Beleg anhängen“ abgelegt). Hier statt im
   *  Formular, damit ein Drop auch während des Ladens ankommt. Jeder neue Auftrag beginnt mit seiner Vorbelegung. */
  belege: VorgemerkterBeleg[];
  /** Kann die offene Schublade Dateien annehmen? (false z. B. bei einer Gegenbuchung oder ohne Datenbank) */
  nimmtBelege: boolean;
  /** Belegerkennung zu einer vorgemerkten Datei der offenen Schublade (null = keine) */
  erkennung: ErkennungsStand | null;
}

/** Erkennung läuft bzw. ist fertig. `fuer` = Auftrag (n), `pfad` = erkannte Datei; `id` wechselt bei jeder neuen Erkennung. */
export type ErkennungsStand =
  | { id: number; fuer: number; pfad: string; status: 'laeuft' }
  | { id: number; fuer: number; pfad: string; status: 'fertig'; ergebnis: Erkennung };

/** Was die Schublade gerade zeigen soll. `n` wechselt bei jedem Öffnen ⇒ Formular neu aufbauen. */
export const useErfassen = create<ErfassenState>(() => ({ auftrag: null, belege: [], nimmtBelege: true, erkennung: null }));

/** Dateien zur offenen Schublade hinzufügen (gleiche Datei nur einmal). */
export function belegeVormerken(neu: VorgemerkterBeleg[]): void {
  useErfassen.setState((s) => ({ belege: belegeZusammenfuehren(s.belege, neu) }));
}

/** Eine vorgemerkte Datei wieder herausnehmen (abgelegte Belege bleiben, die werden nie gelöscht). Ihre Erkennung endet mit. */
export function belegEntfernen(pfad: string): void {
  useErfassen.setState((s) => ({ belege: s.belege.filter((b) => b.pfad !== pfad), erkennung: s.erkennung?.pfad === pfad ? null : s.erkennung }));
}

export const belegeLeeren = (): void => useErfassen.setState({ belege: [], erkennung: null });

let erkennungZaehler = 0;

/** Erkennung für eine vorgemerkte Datei der offenen Schublade beginnen. Kennung oder null (Datei nicht vorgemerkt). */
export function erkennungBeginnen(pfad: string): number | null {
  const s = useErfassen.getState();
  if (!s.auftrag || !s.belege.some((b) => b.pfad === pfad)) return null;
  const id = ++erkennungZaehler;
  useErfassen.setState({ erkennung: { id, fuer: s.auftrag.n, pfad, status: 'laeuft' } });
  return id;
}

/** Ergebnis eintragen – nur wenn seitdem keine andere Erkennung begonnen hat und die Datei noch vorgemerkt ist. */
export function erkennungFertig(id: number, ergebnis: Erkennung): void {
  const s = useErfassen.getState();
  const e = s.erkennung;
  if (!e || e.id !== id) return;
  if (!s.belege.some((b) => b.pfad === e.pfad)) useErfassen.setState({ erkennung: null });
  else useErfassen.setState({ erkennung: { id: e.id, fuer: e.fuer, pfad: e.pfad, status: 'fertig', ergebnis } });
}

let zaehler = 0;
const FRAGE = 'erfassen-frage';

function frageToastWeg(): void {
  const ui = useUi.getState();
  const t = ui.toasts.find((x) => x.key === FRAGE);
  if (t) ui.dismissToast(t.id);
}

/** Bei ungespeicherten Eingaben erst nachfragen, sonst gleich `weiter`. */
function nachVerwerfen(text: string, weiter: () => void): void {
  const ui = useUi.getState();
  if (ui.drawer !== 'erfassen' || !ui.ungespeichert) {
    frageToastWeg();
    weiter();
    return;
  }
  ui.showToast({
    key: FRAGE,
    text,
    icon: 'warn',
    sticky: true,
    actions: [
      {
        label: 'Verwerfen',
        run: () => {
          frageToastWeg();
          useUi.getState().setUngespeichert(false);
          weiter();
        },
      },
      { label: 'Weiter bearbeiten', run: frageToastWeg },
    ],
  });
}

function oeffne(auftrag: Auftrag): void {
  useErfassen.setState({ auftrag, belege: auftrag.art === 'neu' ? belegeZusammenfuehren([], auftrag.vorbelegung.belege ?? []) : [], nimmtBelege: true, erkennung: null });
  const ui = useUi.getState();
  if (ui.drawer === 'erfassen') ui.setUngespeichert(false);
  else ui.openDrawer('erfassen');
}

/** Neue Einnahme/Ausgabe erfassen, optional vorbelegt. */
export function erfassen(vorbelegung: Vorbelegung = {}): void {
  nachVerwerfen('Die offene Eingabe ist noch nicht gespeichert. Verwerfen und neu beginnen?', () =>
    oeffne({ art: 'neu', vorbelegung, n: ++zaehler }),
  );
}

/** Bestehende Buchung in der Schublade öffnen (bearbeiten bzw. ansehen, wenn gesperrt). `beleg`: bei einer Einnahme ohne
 *  eigenen Beleg gleich „Beleg erstellen“ (Quittung bzw. bezahlte Rechnung nachträglich, Ein- & Ausgänge). */
export function bearbeiten(id: number, o: { beleg?: ErtragsArt; wiederholen?: boolean } = {}): void {
  nachVerwerfen('Die offene Eingabe ist noch nicht gespeichert. Verwerfen?', () =>
    oeffne({ art: 'bearbeiten', id, n: ++zaehler, ...(o.beleg ? { beleg: o.beleg } : {}), ...(o.wiederholen ? { wiederholen: true } : {}) }),
  );
}

/** Schublade schließen – mit Nachfrage bei ungespeicherten Eingaben. */
export function erfassenSchliessen(): void {
  nachVerwerfen('Ungespeicherte Eingaben verwerfen?', () => {
    const ui = useUi.getState();
    if (ui.drawer === 'erfassen') ui.closeDrawer();
    belegeLeeren();
  });
}

/** Nach dem Speichern: ohne Nachfrage schließen. */
export function erfassenFertig(): void {
  frageToastWeg();
  const ui = useUi.getState();
  if (ui.drawer === 'erfassen') ui.closeDrawer();
  belegeLeeren();
}

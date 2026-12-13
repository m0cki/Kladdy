/* Die eine Erfassen-Schublade (§6.4, 520 px): Einnahme oder Ausgabe erfassen bzw. eine Buchung bearbeiten.
 * Geöffnet nur über lib/erfassen.ts (erfassen(vorbelegung) · bearbeiten(id)); hängt im AppShell, also auf jeder Seite.
 * Reihenfolge wie im Prototyp (referenz/prototyp/js/pages/buchungen.js): Typ · Betrag groß · Kategorie-Kacheln (Vorschlag
 * über Stichworte) · Zahlungsdatum, Beleg-Nr., Beschreibung, Kunde bzw. Geschäft · Mehr Optionen (Privatanteil) ·
 * Bezahlt per · Beleg. Speichern ⌘↩, „Speichern & neu“ ⇧⌘↩. Geschrieben wird nur über Rust (buchung_anlegen/_aendern).
 * Ungespeicherte Eingaben setzen useUi.ungespeichert (Neustart nach Update fragt dann nach; Schließen auch).
 * Belege: vorgemerkte Dateien (Drop aufs Fenster, ⌘O, Klick auf die Dropzone) stehen in useErfassen.belege und gehen
 * beim Speichern als `belege` mit; bei gesperrten Einträgen (festgeschrieben) nur über „Beleg anhängen“ (beleg_anhaengen).
 * Neue Einnahme: „Beleg zum Ertrag“ (BelegZumErtrag.tsx, lib/ertrag.ts) – Beleg erstellen stellt Quittung bzw. Rechnung
 * samt Einnahme in EINER Transaktion aus (beleg_ausstellen), „Offene Rechnung zuordnen“ bucht deren Zahlung
 * (beleg_bezahlt), „Ohne eigenen Beleg“ ist die einfache Einnahme (buchung_anlegen). Bei „Beleg erstellen“ stehen oben
 * links die Positionen samt Gesamtbetrag an Stelle von Betrag und Beschreibung (BelegPositionen; gebucht wird der
 * Gesamtbetrag, Wechsel über zuPositionen/betragAusPositionen), unter dem Datum Leistungsdatum und Zahlungsziel
 * (BelegDatumFelder), unter „Kunde“ die Anschrift (BelegAnschrift); rechts nur Zahlungsweg, Weg, Art, Vorlage, Status,
 * Nummer (Entscheidung vom 01.12.2026), daneben auf Wunsch die Live-Vorschau des Belegs.
 * Belegerkennung: useBelegErkennung (BelegErkennung.tsx) füllt leere Felder, zeigt oben die Zusammenfassung und an den
 * Feldern „aus PDF“ / „aus Dateiname“.
 * Termin bzw. vorbereiteter Beleg (Vorbelegung `termin`/`entwurf`, §6.5): oben eine Hinweiszeile; „Beleg erstellen“ stellt
 * den Entwurf mit Nummer aus (Termin ⇒ erledigt), „Offene Rechnung zuordnen“ macht die Rechnung zum Beleg des Termins,
 * „Ohne eigenen Beleg“ schließt ihn „ohne Beleg“ ab – der Entwurf wird dabei verworfen, alles in Rust.
 * Buchung bearbeiten einer Einnahme ohne eigenen Beleg (belegNachholbar): „Beleg erstellen“ stellt Quittung bzw. bezahlte
 * Rechnung nachträglich aus und verknüpft sie mit DIESER Einnahme (beleg_zu_buchung, eine Transaktion; geänderte Angaben
 * oben laufen vorher über den normalen Änderungsweg). Die Positionen müssen den Betrag genau ergeben (summenAbweichung).
 * „In der Maske ergänzen“ nimmt das ganze Formular mit (maskenZustand: Positionen, Leistungsdatum, Zahlungsziel …).
 * „Wiederholen“ (WiederholenBereich, §6.4): aus der Buchung eine wiederkehrende Zahlung machen bzw. einer vorhandenen
 * zuordnen (geht als `wiederholen` mit buchung_anlegen/buchung_aendern), verknüpfte zeigen „Gehört zu …“ mit
 * „Verknüpfung lösen“, festgeschriebene nur „Als wiederkehrende Zahlung anlegen“ (Formular in den Einstellungen).
 * Fällige wiederkehrende Zahlung (Vorbelegung `wiederkehrend`, Ein- & Ausgänge › Fällig › „Buchen“, §6.3): oben eine
 * Hinweiszeile, Einnahmen immer „Ohne eigenen Beleg“ (kein Beleg-Kasten; Beleg danach an der Zeile); Speichern übergibt
 * `wiederkehrend` an buchung_anlegen – Rust bucht und rückt die Fälligkeit in derselben Transaktion weiter. Betrag, Datum
 * usw. lassen sich für diese eine Buchung ändern, die Vorlage bleibt. „Rückgängig“ storniert und setzt die Fälligkeit
 * zurück (nur wenn sie seitdem unverändert ist). */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  ArrowLeftRight,
  Ban,
  CalendarDays,
  Check,
  ChevronDown,
  Clock,
  FilePlus,
  Info,
  Lock,
  Minus,
  Paperclip,
  Pencil,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  TriangleAlert,
  User,
  Users,
} from 'lucide-react';
import {
  SPERR_TEXT,
  ZAHLUNGSWEGE,
  abziehbar,
  belegNachholbar,
  datumKurz,
  fehltBeleg,
  formularSchluessel,
  geschaefte,
  geschaeftZu,
  kannStornieren,
  kategorieAusText,
  kundeAufloesen,
  kundenLabel,
  nameSchluessel,
  ohnePositionen,
  papierMoeglich,
  privatProzent,
  pruefeFormular,
  sperre,
  typName,
  type BuchungTyp,
  type BuchungZeile,
  type FormFeld,
  type Formular,
  type Geschaeft,
  type KategorieWahl,
  type KundeKurz,
  type Sperre,
  type Zahlungsart,
} from '../../lib/buchungen';
import { anhaengen, vorgemerkteAnhaengen } from '../../lib/belegablage';
import { aufteilen, beschreibungAus, positionenFormular, positionenSumme, zusammenfassen } from '../../lib/buchungspositionen';
import { pdfNachholen } from '../../lib/belegaktionen';
import { belegZusatz, belegeAnzahl, type VorgemerkterBeleg } from '../../lib/belege';
import { datenbankVerfuegbar } from '../../lib/db';
import { belegeLeeren, erfassenFertig, erfassenSchliessen, useErfassen, type Vorbelegung } from '../../lib/erfassen';
import {
  belegVorbereiten,
  betragAusPositionen,
  ertragBuchungstext,
  ertragNachtraeglich,
  ertragOeffnen,
  ertragPosition,
  ertragPruefen,
  ertragSchluessel,
  ertragStart,
  ertragSumme,
  maskenPfad,
  maskenZustand,
  naechsteBelegNummer,
  PAPIER_BELEG,
  papierGewaehlt,
  rechnungOffen,
  summenAbweichung,
  zuPositionen,
  type BelegVorbereitet,
  type Ertrag,
  type ErtragFehler,
  type ErtragsArt,
  type Ertragsweg,
} from '../../lib/ertrag';
import { fehlerText } from '../../lib/fehler';
import { betragAlsEingabe, formatBetrag, parseBetrag } from '../../lib/money';
import {
  buchungAendern,
  buchungAnlegen,
  buchungLoeschbar,
  ladeBuchung,
  ladeFestBis,
  ladeKategorienWahl,
  ladeKundenKurz,
  ladeLieferanten,
  papierbelegSetzen,
  type Loeschbarkeit,
} from '../../lib/queries/buchungen';
import { ladeErtragStamm, type ErtragStamm } from '../../lib/queries/ertrag';
import { ladeFruehereBeschreibungen, ladePosten, postenAnlegen } from '../../lib/queries/posten';
import { LIEFERANT_MAX, beschreibungsVorschlaege, postenText, postenUebernahme, type FruehereBeschreibung, type Posten } from '../../lib/posten';
import { belegAusstellen, belegBezahlt, belegScanAnhaengen, belegZuBuchung, ladeBeleg } from '../../lib/queries/rechnungen';
import { ladeTermin } from '../../lib/queries/termine';
import { belegName, formularAusEntwurf, type BelegZeile as RechnungsZeile, type PositionFormular } from '../../lib/rechnungen';
import { istAusgestellt, nummerText } from '../../lib/numbering';
import { storniere, storniereMitNachfrage } from '../../lib/storno';
import { buchungWiederkehrendLoesen, ladeWiederkehrend, wiederkehrendLoeschen, wiederkehrendZuruecksetzen } from '../../lib/queries/liquiditaet';
import type { Wiederkehrend } from '../../lib/liquiditaet';
import { WIEDERHOLEN_NIE, wiederholenDaten, wiederholenToast, type WiederholenWahl } from '../../lib/wiederkehrend';
import { ART_LABEL, erfassenHinweis, ertragAusEntwurf, ertragBezug, vorbelegungMitBezug, type ErfassenBezug } from '../../lib/termine';
import { heute, imZeitraum, istDatum, zeitraum } from '../../lib/zeitraum';
import { useUi, type Toast, type ToastAction } from '../../store/ui';
import { akzentPapier } from '../../lib/settings';
import { Drawer } from '../ui/Drawer';
import { EmptyState } from '../ui/EmptyState';
import { Seg } from '../ui/Seg';
import { Vorschlagsfeld, type Vorschlag } from '../ui/Vorschlagsfeld';
import { KategorieIcon, ZAHLUNGSWEG_ICON } from '../buchungen/Symbole';
import { BelegDropzone, VorgemerkteBelege, VorhandeneBelege, useBelegeZuBuchung } from '../belege/BelegDateien';
import { dokumentVorschau } from '../belege/DokumentVorschau';
import { belegDialog } from '../belege/BelegDialog';
import { loeschDialog } from '../buchungen/LoeschDialog';
import { TypstVorschau } from '../belege/TypstVorschau';
import { PositionenEditor } from '../belege/PositionenEditor';
import { BelegAnschrift, BelegDatumFelder, BelegPositionen, BelegZumErtrag } from './BelegZumErtrag';
import { useBelegErkennung, type ErkennungAnsicht } from './BelegErkennung';
import { WiederholenBereich } from './WiederholenBereich';

interface Stamm {
  kategorien: KategorieWahl[];
  kunden: KundeKurz[];
  geschaefte: Geschaeft[];
  festBis: string | null;
  /** Posten-Vorlagen (Vorschläge für die Beschreibung, §6.4) */
  posten: Posten[];
  /** frühere Beschreibungen (Vorschläge nach den Posten) */
  frueher: FruehereBeschreibung[];
}

/** `behalten`: Kategorie der bearbeiteten Buchung – bleibt als Kachel wählbar, auch wenn sie inzwischen ausgeblendet ist. */
async function ladeStamm(behalten: number | null = null): Promise<Stamm> {
  const [kategorien, kunden, lieferanten, festBis, posten, frueher] = await Promise.all([
    ladeKategorienWahl({ auch: behalten }),
    ladeKundenKurz(),
    ladeLieferanten(),
    ladeFestBis(),
    // Vorschläge sind nur eine Hilfe – fehlen sie, geht das Erfassen trotzdem
    ladePosten().catch((): Posten[] => []),
    ladeFruehereBeschreibungen().catch((): FruehereBeschreibung[] => []),
  ]);
  return { kategorien, kunden, geschaefte: geschaefte(lieferanten), festBis, posten, frueher };
}

const standardKategorie = (kats: readonly KategorieWahl[], typ: BuchungTyp): number | null => kats.find((k) => k.typ === typ)?.id ?? null;

/** Termin bzw. vorbereiteter Beleg zur neuen Einnahme (Termine › „Quittung ausstellen“, Maske eines vorbereiteten
 *  Belegs, §6.5). Ein schon ausgestellter Entwurf zählt nicht mehr; ohne `entwurf` gilt der des Termins. */
async function ladeBezug(v: Vorbelegung, h: string): Promise<ErfassenBezug | null> {
  if (v.termin == null && v.entwurf == null) return null;
  let termin = v.termin != null ? await ladeTermin(v.termin) : null;
  const entwurfId = v.entwurf ?? termin?.entwurf?.id ?? null;
  let entwurf: ErfassenBezug['entwurf'] = null;
  if (entwurfId != null) {
    const b = await ladeBeleg(entwurfId);
    if (b && !istAusgestellt(b.beleg)) {
      entwurf = { id: entwurfId, kundeId: b.beleg.kunde_id, formular: formularAusEntwurf(b.beleg, b.positionen, h) };
      if (!termin && b.beleg.termin_id != null) termin = await ladeTermin(b.beleg.termin_id);
    }
  }
  return termin || entwurf ? { termin, entwurf } : null;
}

/** Text zum Termin im Toast nach dem Speichern. */
function terminText(b: ErfassenBezug | null, abschluss: string): string {
  if (!b?.termin) return '';
  const art = b.entwurf?.formular.art;
  const verworfen = abschluss !== 'erledigt' && (art === 'quittung' || art === 'rechnung') ? ` · vorbereitete ${ART_LABEL[art]} verworfen` : '';
  return ` · Termin ${abschluss}${verworfen}`;
}

/** Toast, dessen Knöpfe ihn auch schließen. */
function toastMit(t: Omit<Toast, 'id' | 'actions'>, aktionen: ToastAction[]): void {
  let id = 0;
  id = useUi.getState().showToast({
    ...t,
    actions: aktionen.map((a) => ({
      label: a.label,
      run: () => {
        useUi.getState().dismissToast(id);
        a.run();
      },
    })),
  });
}

/** Feld bzw. Kasten kurz wackeln lassen und in Sicht holen. */
function wackeln(el: Element | null): void {
  if (!(el instanceof HTMLElement)) return;
  el.scrollIntoView({ block: 'nearest' });
  el.classList.remove('bu-shake');
  void el.offsetWidth;
  el.classList.add('bu-shake');
}

function leeresFormular(stamm: Stamm, v: Vorbelegung): Formular {
  const typ: BuchungTyp = v.typ ?? (v.kunde != null || v.beleg ? 'einnahme' : 'ausgabe');
  const kunde = v.kunde != null ? stamm.kunden.find((k) => k.id === v.kunde) : undefined;
  // vorgewählte Kategorie nur, wenn sie wählbar ist und zum Typ passt
  const kategorie = v.kategorie != null ? stamm.kategorien.find((k) => k.id === v.kategorie && k.typ === typ) : undefined;
  return {
    typ,
    betrag: v.betrag && v.betrag > 0 ? betragAlsEingabe(v.betrag) : '',
    kategorieId: kategorie?.id ?? standardKategorie(stamm.kategorien, typ),
    zahlungsdatum: v.datum ?? heute(),
    belegnummer: v.belegnummer ?? '',
    beschreibung: v.text ?? '',
    wer: typ === 'einnahme' ? (kunde ? kundenLabel(kunde) : '') : (v.lieferant ?? ''),
    kundeBewusstNeu: null,
    privat: '',
    zahlungsart: v.zahlungsart ?? standardZahlungsweg(typ),
    papier: false,
    positionen: null,
  };
}

/** Vorgabe beim Erfassen: Einnahmen meist bar vor Ort, Ausgaben meist per Überweisung oder Karte. */
const standardZahlungsweg = (typ: BuchungTyp): Zahlungsart => (typ === 'einnahme' ? 'bar' : 'bank');

function formularAus(b: BuchungZeile): Formular {
  return {
    typ: b.typ,
    betrag: betragAlsEingabe(b.betrag_cent),
    kategorieId: b.kategorie_id,
    zahlungsdatum: b.zahlungsdatum,
    belegnummer: b.belegnummer ?? '',
    beschreibung: b.beschreibung,
    wer: b.typ === 'einnahme' ? (b.kunde_name ? kundenLabel({ name: b.kunde_name, nummer: b.kunde_nummer ?? '' }) : '') : (b.lieferant ?? ''),
    kundeBewusstNeu: null,
    privat: b.privatanteil_prozent ? String(b.privatanteil_prozent) : '',
    zahlungsart: b.zahlungsart ?? 'bank',
    papier: !!b.papier,
    // aufgeteilt (Tabelle buchungspositionen): die Positionen stehen an Stelle des Betragsfelds
    positionen: b.positionen && b.positionen.length >= 2 ? positionenFormular(b.positionen) : null,
  };
}

/** Positionen der Buchung ⇒ Positionen des Belegs („Beleg erstellen“: Menge 1, Preis = Zeilenbetrag); null = nicht
 *  aufgeteilt. Ganz leere Zeilen fallen weg. */
function belegPositionenAus(f: Formular): PositionFormular[] | null {
  const voll = (f.positionen ?? []).filter((p) => p.beschreibung.trim() || p.preis.trim());
  return voll.length ? voll.map((p) => ertragPosition(p.beschreibung, parseBetrag(p.preis) ?? 0)) : null;
}

/** Live-Vorschau des Belegs ein/aus – je Mac gemerkt (Darstellung, kein Geschäftsdatum). */
const VORSCHAU_KEY = 'kladdy.erfassen.vorschau';
function vorschauGemerkt(): boolean {
  try {
    return typeof localStorage === 'undefined' || localStorage.getItem(VORSCHAU_KEY) !== '0';
  } catch {
    return true;
  }
}
function vorschauMerken(an: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(VORSCHAU_KEY, an ? '1' : '0');
  } catch {
    /* ohne Speicher gilt der Schalter nur bis zum Schließen */
  }
}

/** Wohin der Fokus zum Betrag geht: das Betragsfeld, bei „Beleg erstellen“ (Positionen an seiner Stelle, id am Kasten)
 *  die erste noch leere Beschreibung bzw. der erste leere Preis, sonst die erste Beschreibung. */
function betragFokus(): HTMLInputElement | null {
  const el = document.getElementById('bf-betrag');
  if (!el || el instanceof HTMLInputElement) return el;
  const felder = [...el.querySelectorAll<HTMLInputElement>('.bl-pos-text, .bl-pos .money')];
  return felder.find((x) => !x.value.trim()) ?? felder[0] ?? null;
}

type Ladezustand = { status: 'laden' } | { status: 'ohne-db' } | { status: 'fehler'; fehler: string } | { status: 'ok' };

export function ErfassenSchublade() {
  const navigate = useNavigate();
  const open = useUi((s) => s.drawer === 'erfassen');
  const auftrag = useErfassen((s) => s.auftrag);
  const belege = useErfassen((s) => s.belege);
  const [laden, setLaden] = useState<Ladezustand>({ status: 'laden' });
  // Beleg zum Ertrag (nur neue Einnahmen)
  const [ertrag, setErtragWert] = useState<Ertrag>(() => ertragStart({}, 'quittung'));
  const [ertragStartWert, setErtragStartWert] = useState('');
  const [ertragStamm, setErtragStamm] = useState<ErtragStamm | null>(null);
  const [ertragLadeFehler, setErtragLadeFehler] = useState<string | null>(null);
  const [ertragFehler, setErtragFehler] = useState<ErtragFehler | undefined>(undefined);
  const [vorschau, setVorschauWert] = useState(vorschauGemerkt);
  const setVorschau = useCallback((an: boolean) => {
    setVorschauWert(an);
    vorschauMerken(an);
  }, []);
  const setErtrag = useCallback((teil: Partial<Ertrag>) => {
    setErtragWert((e) => ({ ...e, ...teil }));
    setErtragFehler(undefined);
  }, []);
  const [stamm, setStamm] = useState<Stamm | null>(null);
  // Termin bzw. vorbereiteter Beleg (nur neue Einnahmen aus Termine bzw. der Maske eines vorbereiteten Belegs)
  const [bezug, setBezug] = useState<ErfassenBezug | null>(null);
  // fällige wiederkehrende Zahlung, die mit dieser neuen Buchung gebucht wird (Ein- & Ausgänge › Fällig)
  const [wk, setWk] = useState<Vorbelegung['wiederkehrend'] | null>(null);
  // „Wiederholen“ (§6.4): aus dieser Buchung eine wiederkehrende Zahlung machen bzw. einer vorhandenen zuordnen
  const [wied, setWied] = useState<WiederholenWahl>(WIEDERHOLEN_NIE);
  const [wkListe, setWkListe] = useState<Wiederkehrend[]>([]);
  const [zeile, setZeile] = useState<BuchungZeile | null>(null);
  const [form, setForm] = useState<Formular | null>(null);
  const [start, setStart] = useState('');
  const [fehler, setFehler] = useState<Partial<Record<FormFeld, string>>>({});
  const [katVorschlag, setKatVorschlag] = useState(false);
  const [katGewaehlt, setKatGewaehlt] = useState(false);
  /** Posten-Auswahl: Kategorie kam aus einem Posten (dann schlägt der Text keine andere mehr vor) bzw. welches
   *  Geschäft ein Posten eingetragen hat (nur das darf ein anderer Posten wieder ersetzen) */
  const [katVonPosten, setKatVonPosten] = useState(false);
  const [werVonPosten, setWerVonPosten] = useState<string | null>(null);
  const [speichert, setSpeichert] = useState(false);
  /** zu welchem Auftrag (n) das geladene Formular gehört – bis zum Laden zeigt die Schublade noch den alten Stand */
  const [geladenN, setGeladenN] = useState(0);

  // Öffnen bzw. neuer Auftrag ⇒ Stammdaten (und ggf. die Buchung) laden, Formular aufbauen
  const auftragN = open ? (auftrag?.n ?? 0) : 0;
  useEffect(() => {
    if (!open || !auftrag) return;
    if (!datenbankVerfuegbar()) {
      setLaden({ status: 'ohne-db' });
      return;
    }
    let aktiv = true;
    setLaden({ status: 'laden' });
    setFehler({});
    setKatVorschlag(false);
    setKatGewaehlt(false);
    setKatVonPosten(false);
    setWerVonPosten(null);
    (async () => {
      const neu = auftrag.art === 'neu';
      // Beim Bearbeiten zuerst die Buchung: ihre Kategorie bleibt wählbar, auch wenn sie inzwischen ausgeblendet ist
      let z: BuchungZeile | null = null;
      if (auftrag.art === 'bearbeiten') {
        z = await ladeBuchung(auftrag.id);
        if (!z) throw new Error('Diesen Eintrag gibt es nicht (mehr).');
      }
      // Belege zum Ertrag für neue Einträge und Einnahmen ohne eigenen Beleg (nachträglich); scheitert das Laden,
      // bleibt „Ohne eigenen Beleg“
      const nachholbar = z !== null && belegNachholbar(z);
      const [s, es, b, wl] = await Promise.all([
        ladeStamm(z?.kategorie_id ?? null),
        neu || nachholbar ? ladeErtragStamm().then((x): ErtragStamm | string => x, (e: unknown) => fehlerText(e)) : Promise.resolve(null),
        neu ? ladeBezug(auftrag.vorbelegung, heute()) : Promise.resolve(null),
        // nur für „Wiederholen“ – scheitert das Laden, gibt es eben nichts zum Zuordnen
        ladeWiederkehrend().catch((): Wiederkehrend[] => []),
      ]);
      // was der Aufrufer nicht vorgibt, kommt aus Termin bzw. Entwurf (Kunde, Betrag, Leistung, Art)
      const v: Vorbelegung = auftrag.art === 'neu' ? vorbelegungMitBezug(auftrag.vorbelegung, b) : {};
      const f0: Formular = z ? formularAus(z) : leeresFormular(s, v);
      if (!aktiv) return;
      const esOk = es && typeof es !== 'string' ? es : null;
      // Positionen, Leistungsdatum und Zahlungsziel aus Entwurf bzw. Termin (dessen Tag ist das Leistungsdatum)
      // nachträglich: Start „Ohne eigenen Beleg“ (so wie gebucht), „Beleg erstellen“ füllt die Position aus der Buchung
      const e0: Ertrag = nachholbar
        ? ertragOeffnen(ertragNachtraeglich(esOk?.belegArt ?? 'quittung'), { zielTage: esOk?.zahlungszielTage ?? null })
        : ertragOeffnen(ertragStart(v, esOk?.belegArt ?? 'quittung', esOk?.einnahmeWeg ?? 'beleg'), {
            entwurf: b?.entwurf ? ertragAusEntwurf(b.entwurf) : null,
            terminDatum: b?.termin?.datum ?? null,
            zielTage: esOk?.zahlungszielTage ?? null,
          });
      const e1: Ertrag = esOk ? e0 : { ...e0, weg: 'ohne' };
      // Ein- & Ausgänge › „Beleg erstellen“ an der Zeile: gleich mit der Position aus Betrag und Text der Buchung
      const vorwahl = auftrag.art === 'bearbeiten' && nachholbar && esOk ? auftrag.beleg : undefined;
      const e: Ertrag = vorwahl ? { ...e1, art: vorwahl, weg: 'beleg', positionen: belegPositionenAus(f0) ?? zuPositionen(e1, f0).positionen } : e1;
      // „Beleg erstellen“: der Betrag ist die Summe der Positionen
      const summe = !z && f0.typ === 'einnahme' && e.weg === 'beleg' ? ertragSumme(e) : 0;
      const f: Formular = summe > 0 ? { ...f0, betrag: betragAlsEingabe(summe) } : f0;
      setStamm(s);
      setBezug(b);
      setWk(auftrag.art === 'neu' ? (auftrag.vorbelegung.wiederkehrend ?? null) : null);
      setWied(WIEDERHOLEN_NIE);
      setWkListe(wl);
      setZeile(z);
      setForm(f);
      setStart(formularSchluessel(f));
      setErtragStamm(esOk);
      setErtragLadeFehler(typeof es === 'string' ? es : null);
      setErtragWert(e);
      setErtragStartWert(ertragSchluessel(e));
      setErtragFehler(undefined);
      setGeladenN(auftrag.n);
      setLaden({ status: 'ok' });
      // „Als wiederkehrend anlegen …“ aus dem Zeilenmenü: gleich zu „Wiederholen“
      if (auftrag.art === 'bearbeiten' && auftrag.wiederholen) {
        setTimeout(() => {
          const el = document.getElementById('bf-wiederholen');
          el?.scrollIntoView({ block: 'center' });
          el?.focus({ preventScroll: true });
        }, 60);
      }
    })().catch((e: unknown) => {
      if (aktiv) setLaden({ status: 'fehler', fehler: fehlerText(e) });
    });
    return () => {
      aktiv = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuem Auftrag
  }, [auftragN]);

  const sp: Sperre | null = zeile ? sperre(zeile) : null;
  const nurLesen = sp !== null;
  const bearbeitung = auftrag?.art === 'bearbeiten';
  // Belege annehmen: nicht an Gegenbuchungen (Rust lehnt ab) und nicht an stornierte Einträge
  const gegenbuchung = zeile?.storno_von_id != null;
  const aktuell = laden.status === 'ok' && geladenN === auftragN;
  const nimmtBelege = aktuell ? !gegenbuchung && sp !== 'storniert' : laden.status === 'laden' || laden.status === 'ok';
  // Beleg zum Ertrag: bei neuen Einnahmen und nachträglich zu einer Einnahme ohne eigenen Beleg, sonst wie „Ohne eigenen Beleg“
  const nachtraeglich = bearbeitung && zeile !== null && belegNachholbar(zeile) && form?.typ === 'einnahme';
  // zur wiederkehrenden Zahlung immer „Ohne eigenen Beleg“ (gebucht wird über buchung_anlegen mit Bezug)
  const ertragAktiv = form?.typ === 'einnahme' && (!bearbeitung || nachtraeglich) && !wk;
  const weg: Ertragsweg = ertragAktiv ? ertrag.weg : 'ohne';
  // „Wiederholen“ geht mit dem Speichern über buchung_anlegen bzw. buchung_aendern – nicht beim eigenen Beleg, nicht
  // zur fälligen Zahlung („Buchen“ verknüpft schon), nicht an gesperrten oder schon verknüpften Buchungen
  const wiederholenFrei = !nurLesen && !wk && weg === 'ohne' && !gegenbuchung && (zeile?.wiederkehrend_id ?? null) == null;
  const wiederholenAktiv = wiederholenFrei && wied.art !== 'nie';
  const dirty =
    laden.status === 'ok' &&
    !!form &&
    ((!nurLesen && formularSchluessel(form) !== start) || (nimmtBelege && belege.length > 0) || (ertragAktiv && ertragSchluessel(ertrag) !== ertragStartWert) || wiederholenAktiv);

  useEffect(() => {
    if (!open) return;
    useErfassen.setState({ nimmtBelege });
    // während des Ladens angekommene Dateien, die hier nicht abgelegt werden können, wieder verwerfen
    if (aktuell && !nimmtBelege && useErfassen.getState().belege.length) belegeLeeren();
  }, [open, nimmtBelege, aktuell]);

  useEffect(() => {
    if (open) useUi.getState().setUngespeichert(dirty);
  }, [open, dirty]);

  // Löschen (nur „Buchung bearbeiten“): Rust sagt, ob es geht und warum nicht – Knopf aktiv bzw. mit Grund gesperrt
  const datenStand = useUi((s) => s.datenStand);
  const zeileId = aktuell && bearbeitung ? (zeile?.id ?? null) : null;
  const [loeschbar, setLoeschbar] = useState<{ id: number; l: Loeschbarkeit } | null>(null);
  useEffect(() => {
    if (zeileId == null || !datenbankVerfuegbar()) return;
    let aktiv = true;
    buchungLoeschbar(zeileId).then(
      (l) => {
        if (aktiv) setLoeschbar({ id: zeileId, l });
      },
      (e: unknown) => {
        if (aktiv) setLoeschbar({ id: zeileId, l: { loeschbar: false, grund: fehlerText(e), nummern: [], storno_paar: false, dateien: 0, entwuerfe: 0, termin: false } });
      },
    );
    return () => {
      aktiv = false;
    };
  }, [zeileId, datenStand]);

  // Betrag fokussieren, sobald das Formular steht
  useEffect(() => {
    if (laden.status !== 'ok' || nurLesen) return;
    const t = setTimeout(() => {
      const el = betragFokus();
      el?.focus({ preventScroll: true });
      if (bearbeitung) el?.select();
    }, 260);
    return () => clearTimeout(t);
  }, [laden.status, auftragN, nurLesen, bearbeitung]);

  const set = useCallback(<K extends keyof Formular>(k: K, v: Formular[K]) => {
    setForm((f) => (f ? { ...f, [k]: v } : f));
  }, []);
  const fehlerWeg = (k: FormFeld) => setFehler((x) => (x[k] ? { ...x, [k]: undefined } : x));

  // Posten gewählt (Beschreibung, §6.4): Text immer, Kategorie/Geschäft/Betrag nur in freie Felder (lib/posten.ts)
  const postenGewaehlt = useCallback(
    (p: Posten) => {
      if (!form || !stamm) return;
      const u = postenUebernahme(p, { kategorieFrei: !katGewaehlt && !bearbeitung, wer: form.wer, werVonPosten, betrag: form.betrag }, stamm.kategorien);
      setForm((f) =>
        f
          ? {
              ...f,
              beschreibung: u.beschreibung,
              ...(u.kategorieId != null ? { kategorieId: u.kategorieId } : {}),
              ...(u.wer != null ? { wer: u.wer } : {}),
              // aufgeteilt: der Betrag ist die Summe der Positionen
              ...(u.betrag != null && !f.positionen ? { betrag: u.betrag } : {}),
            }
          : f,
      );
      setFehler((x) => ({
        ...x,
        beschreibung: undefined,
        ...(u.kategorieId != null ? { kategorie: undefined } : {}),
        ...(u.wer != null ? { wer: undefined } : {}),
        ...(u.betrag != null ? { betrag: undefined } : {}),
      }));
      if (u.kategorieId != null) {
        setKatVorschlag(true);
        setKatVonPosten(true);
      }
      if (u.wer != null) setWerVonPosten(u.wer);
    },
    [form, stamm, katGewaehlt, bearbeitung, werVonPosten],
  );

  // „„…“ als häufigen Eintrag merken“ (Tabelle posten): Text mit der aktuellen Kategorie (und bei Ausgaben dem Geschäft), ohne Betrag
  const postenMerken = useCallback(
    async (text: string) => {
      if (!form || !stamm) return;
      const ui = useUi.getState();
      const kat = stamm.kategorien.find((k) => k.id === form.kategorieId && k.typ === form.typ);
      const wer = form.typ === 'ausgabe' ? postenText(form.wer) : '';
      try {
        await postenAnlegen({ typ: form.typ, text, kategorieId: kat ? String(kat.id) : '', lieferant: wer.length <= LIEFERANT_MAX ? wer : '', betrag: '' });
        const posten = await ladePosten().catch(() => null);
        if (posten) setStamm((s) => (s ? { ...s, posten } : s));
        ui.showToast({ text: `„${postenText(text)}“ als häufigen Eintrag gemerkt (im Protokoll) · ändern unter Einstellungen › Ein- & Ausgänge`, icon: 'check' });
      } catch (e) {
        ui.showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
      }
    },
    [form, stamm],
  );

  // „Papierbeleg abgeheftet“ an einer gesperrten (festgeschriebenen) Ausgabe: sofort speichern, eigener Command –
  // die Buchung selbst bleibt unverändert, der Vermerk kommt ins Protokoll (src-tauri/src/papierbelege.rs)
  const [papierSpeichert, setPapierSpeichert] = useState(false);
  const papierSofort = useCallback(
    async (papier: boolean) => {
      if (!zeile) return;
      const ui = useUi.getState();
      setPapierSpeichert(true);
      try {
        await papierbelegSetzen(zeile.id, papier);
        setForm((f) => (f ? { ...f, papier } : f));
        setZeile((z) => (z && z.id === zeile.id ? { ...z, papier: papier ? 1 : 0 } : z));
        ui.datenGeaendert();
        ui.showToast({ text: `${papier ? 'Papierbeleg vermerkt' : 'Vermerk „Papierbeleg“ entfernt'} (im Protokoll) · ${zeile.nummer}`, icon: 'check' });
      } catch (e) {
        ui.showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
      } finally {
        setPapierSpeichert(false);
      }
    },
    [zeile],
  );
  // beim eigenen Beleg ist die Datei das unterschriebene Exemplar – daraus wird nichts ins Formular übernommen
  const erkannt = useBelegErkennung({
    auftragN,
    bereit: aktuell,
    form,
    start,
    neu: !bearbeitung,
    nurLesen: nurLesen || weg === 'beleg',
    katGewaehlt,
    kategorien: stamm?.kategorien,
    setForm,
    fehlerWeg,
  });

  /* ---------- Speichern ---------- */
  const speichern = useCallback(
    async (undNeu: boolean) => {
      if (!form || !stamm || nurLesen || speichert) return;
      const h = heute();
      const ui = useUi.getState();

      /** Nach dem Speichern: schließen bzw. („Speichern & neu“) Typ, Datum, Zahlungsweg und Beleg-Art stehen lassen. */
      const danach = async () => {
        if (!undNeu) {
          erfassenFertig();
          return;
        }
        const [s, es] = await Promise.all([
          ladeStamm().catch(() => stamm),
          ertragAktiv ? ladeErtragStamm().catch(() => ertragStamm) : Promise.resolve(ertragStamm),
        ]);
        const f = leeresFormular(s, { typ: form.typ, datum: form.zahlungsdatum, zahlungsart: form.zahlungsart });
        // Art, Vorlage und Zahlungsziel bleiben stehen; Positionen und Leistungsdatum gehören zum gespeicherten Beleg
        const e: Ertrag = {
          ...ertrag,
          adresse: '',
          positionen: [ertragPosition()],
          leistungVon: '',
          leistungBis: '',
          offenId: null,
          ...(bezug ? { vorlage: null, bezahlt: true } : {}),
        };
        setStamm(s);
        setBezug(null); // der nächste Eintrag gehört zu keinem Termin mehr
        setWk(null); // … und zu keiner wiederkehrenden Zahlung
        setWied(WIEDERHOLEN_NIE);
        void ladeWiederkehrend().then(setWkListe, () => undefined);
        setForm(f);
        setStart(formularSchluessel(f));
        setErtragStamm(es);
        setErtragWert(e);
        setErtragStartWert(ertragSchluessel(e));
        setErtragFehler(undefined);
        belegeLeeren();
        setFehler({});
        setKatVorschlag(false);
        setKatGewaehlt(false);
        setKatVonPosten(false);
        setWerVonPosten(null);
        document.querySelector('.bu-drawer .drawer-body')?.scrollTo({ top: 0 });
        setTimeout(() => betragFokus()?.focus({ preventScroll: true }), 30);
      };

      /* Offene Rechnung zuordnen: Betrag, Text und Kunde kommen aus der Rechnung – hier zählt nur das Zahlungsdatum */
      if (weg === 'offen') {
        const re = ertragStamm?.offene.find((x) => x.id === ertrag.offenId);
        if (!re) {
          setErtragFehler(ertragPruefen(form, ertrag, belege.length) ?? { feld: 'offen', text: 'Bitte eine offene Rechnung auswählen.' });
          wackeln(document.querySelector('.bu-drawer .bu-offen, .bu-drawer .bu-offen-empty'));
          return;
        }
        const datumFehler = !istDatum(form.zahlungsdatum)
          ? 'Bitte das Zahlungsdatum wählen.'
          : stamm.festBis && form.zahlungsdatum <= stamm.festBis
            ? `Bis ${datumKurz(stamm.festBis)} ist festgeschrieben – bitte ein späteres Datum.`
            : null;
        if (datumFehler) {
          setFehler({ zahlungsdatum: datumFehler });
          wackeln(document.getElementById('bf-zahlungsdatum')?.closest('.field') ?? null);
          return;
        }
        setSpeichert(true);
        try {
          // zum Termin: die bezahlte Rechnung wird sein Beleg, ein vorbereiteter Entwurf wird verworfen (Rust)
          const termin = bezug?.termin?.id ?? null;
          const res = await belegBezahlt(re.id, form.zahlungsdatum, form.zahlungsart, h, termin);
          ui.datenGeaendert();
          if (belege.length && res.buchung_id != null && res.buchung_nummer) {
            await anhaengen({ id: res.buchung_id, nummer: res.buchung_nummer, typ: 'einnahme' }, belege);
          }
          const ziel = { ...re, status: 'bezahlt' as const, bezahlt_am: form.zahlungsdatum, zahlungsart: form.zahlungsart };
          const zumTermin = re.termin_id != null && re.termin_id === termin ? '' : terminText(bezug, 'erledigt (mit dieser Rechnung)');
          toastMit({ text: `${belegName(re)} bezahlt · Einnahme ${res.buchung_nummer ?? ''} gespeichert${zumTermin}`, icon: 'check' }, [
            { label: 'Beleg öffnen', run: () => navigate(`/belege/${re.id}`) },
            { label: 'Rückgängig', run: () => belegDialog('doch-offen', ziel) },
          ]);
          await danach();
        } catch (e) {
          ui.showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
        } finally {
          setSpeichert(false);
        }
        return;
      }

      const offenRechnung = weg === 'beleg' && rechnungOffen(ertrag);
      // eine noch offene Rechnung trägt das Rechnungsdatum, keine Zahlung – die Festschreibung betrifft sie nicht;
      // beim eigenen Beleg ersetzen die Positionen die Beschreibung (geprüft in ertragPruefen)
      // nachträglich bleibt der Text der Einnahme, wie er ist (geändert nur, wenn oben geändert)
      const pruefText = weg === 'beleg' && (!nachtraeglich || !form.beschreibung.trim()) ? ertragBuchungstext(ertrag) : form.beschreibung;
      // Positionen der Buchung gelten nur ohne eigenen Beleg („Nur buchen“, Ausgaben); sonst bleiben sie nur stehen
      const r = pruefeFormular({ ...form, beschreibung: pruefText, positionen: weg === 'ohne' ? form.positionen : null }, {
        kategorien: stamm.kategorien,
        kunden: stamm.kunden,
        heute: h,
        festBis: offenRechnung ? null : stamm.festBis,
        belegdatum: zeile?.belegdatum ?? erkannt.belegdatum,
      });
      const abweichung = weg === 'beleg' && nachtraeglich ? summenAbweichung(ertrag, r.ok ? r.daten.betrag_cent : parseBetrag(form.betrag)) : null;
      const ef = weg === 'beleg' ? (ertragPruefen(form, ertrag, belege.length) ?? (abweichung ? { feld: 'positionen' as const, text: abweichung } : null)) : null;
      if (!r.ok || ef) {
        const alle: Partial<Record<FormFeld, string>> = { ...(ef?.feld === 'wer' ? { wer: ef.text } : {}), ...(r.ok ? {} : r.fehler) };
        setFehler(alle);
        if (ef && ef.feld !== 'wer') setErtragFehler(ef);
        const erstes = (['betrag', 'kategorie', 'zahlungsdatum', 'beschreibung', 'wer', 'privat'] as const).find((k) => alle[k]);
        if (erstes) {
          const el = document.getElementById(`bf-${erstes}`);
          if (erstes === 'privat') (el?.closest('details') as HTMLDetailsElement | null)?.setAttribute('open', '');
          (erstes === 'betrag' ? betragFokus() : el?.matches('input') ? el : el?.querySelector<HTMLElement>('button'))?.focus();
          wackeln(el?.closest('.field') ?? null);
        } else wackeln(document.querySelector(ef?.feld === 'positionen' ? '.bu-drawer .bu-pos' : '.bu-drawer .bu-scan'));
        return;
      }

      /* Beleg nachträglich: ausstellen und mit DIESER Einnahme verknüpfen – keine zweite Einnahme (beleg_zu_buchung) */
      if (weg === 'beleg' && nachtraeglich && zeile) {
        if (!ertragStamm) return;
        const v = belegVorbereiten(form, ertrag, { ...ertragStamm, heute: h });
        // oben geändert ⇒ die Änderung läuft in derselben Transaktion über den normalen Änderungsweg (Protokoll)
        const geaendert = formularSchluessel(form) !== start;
        const was = ertrag.art === 'rechnung' ? 'Rechnung' : 'Quittung';
        // Belegnummer fehlt bzw. geht so nicht: das Feld steht hier in der Schublade, kein Umweg über die Maske
        if (v.eigene?.art === 'fehler') {
          ui.showToast({ key: 'ertrag-pflicht', text: v.eigene.text, icon: 'warn' });
          const el = document.getElementById('bf-nummer-eigen');
          el?.focus();
          wackeln(el?.closest('.field') ?? null);
          return;
        }
        if (v.fehlt.length || !v.daten) {
          const fehlt = `Für die ${was} fehlt noch: ${v.fehlt.join(' · ')}`;
          if (geaendert) {
            // die Maske kennt nur die gespeicherte Einnahme – erst die Änderung speichern
            ui.showToast({ key: 'ertrag-pflicht', text: `${fehlt}. Bitte zuerst die Änderung an der Einnahme speichern („Ohne eigenen Beleg“), dann in der Maske ergänzen.`, icon: 'warn', sticky: true });
            return;
          }
          const pfad = maskenPfad(ertrag.art, {
            betrag: zeile.betrag_cent,
            datum: zeile.zahlungsdatum,
            text: zeile.beschreibung,
            kundeId: zeile.kunde_id,
            zahlungsart: zeile.zahlungsart ?? undefined,
            bezahlt: ertrag.art === 'rechnung',
            kategorieId: zeile.kategorie_id,
            buchung: zeile.id,
          });
          const zustand = maskenZustand({ ...v.formular, buchungId: zeile.id });
          toastMit({ key: 'ertrag-pflicht', text: fehlt, icon: 'warn', sticky: true }, [
            {
              label: 'In der Maske ergänzen',
              run: () => {
                erfassenFertig();
                navigate(pfad, { state: zustand });
              },
            },
          ]);
          return;
        }
        setSpeichert(true);
        try {
          // die Positionen der Einnahme weichen denen des Belegs (Rust entfernt sie samt Protokoll)
          const res = await belegZuBuchung(zeile.id, geaendert ? ohnePositionen(r.daten) : null, v.daten, {
            dokument: { ...v.dokument, akzent: akzentPapier(ui.settings) },
            vorlage: v.vorlage,
            kategorie_id: r.daten.kategorie_id,
            heute: h,
            eigene_nummer: v.formular.eigeneNummer,
          });
          ui.datenGeaendert();
          const teile = [`${was} ${nummerText(res.nummer)} erstellt · mit Einnahme ${zeile.nummer} verknüpft`];
          if (geaendert) teile.push('Änderung gespeichert (im Protokoll)');
          if (res.kunde_neu && res.kunde_nummer) teile.push(`neuer Kunde ${res.kunde_nummer}`);
          const scan = belege[0];
          if (scan) {
            try {
              await belegScanAnhaengen(res.id, scan.pfad);
              teile.push('unterschriebenes Exemplar abgelegt');
            } catch (e) {
              ui.showToast({ text: `Das unterschriebene Exemplar ließ sich nicht anhängen: ${fehlerText(e)} – in der Maske erneut versuchen.`, icon: 'warn', sticky: true });
            }
          }
          // kein „Rückgängig“: ein Storno nähme die schon vorher gebuchte Einnahme mit
          toastMit({ text: teile.join(' · '), icon: 'check' }, [{ label: 'Beleg öffnen', run: () => navigate(`/belege/${res.id}`) }]);
          void pdfNachholen(res.id);
          erfassenFertig();
        } catch (e) {
          ui.showToast({ text: `Ausstellen ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
        } finally {
          setSpeichert(false);
        }
        return;
      }

      /* Beleg erstellen: Quittung bzw. Rechnung samt Einnahme (außer bei offener Rechnung) in einer Transaktion */
      if (weg === 'beleg') {
        if (!ertragStamm) return;
        // mit vorbereitetem Entwurf: genau dieser bekommt seine Nummer (Termin ⇒ erledigt, beides in Rust)
        const entwurfId = bezug?.entwurf?.id ?? null;
        const v = belegVorbereiten(form, ertrag, { ...ertragStamm, heute: h }, ertragBezug(bezug));
        // Belegnummer fehlt bzw. geht so nicht: das Feld steht hier in der Schublade, kein Umweg über die Maske
        if (v.eigene?.art === 'fehler') {
          ui.showToast({ key: 'ertrag-pflicht', text: v.eigene.text, icon: 'warn' });
          const el = document.getElementById('bf-nummer-eigen');
          el?.focus();
          wackeln(el?.closest('.field') ?? null);
          return;
        }
        if (v.fehlt.length || !v.daten) {
          const pfad = entwurfId != null ? `/belege/${entwurfId}` : maskenPfad(ertrag.art, {
            betrag: r.daten.betrag_cent,
            datum: form.zahlungsdatum,
            text: v.buchungstext,
            kundeId: r.daten.kunde_id,
            name: r.daten.neuer_kunde ?? undefined,
            zahlungsart: form.zahlungsart,
            bezahlt: ertrag.art === 'rechnung' && ertrag.bezahlt,
            kategorieId: r.daten.kategorie_id,
          });
          const was = ertrag.art === 'rechnung' ? 'Rechnung' : 'Quittung';
          // Positionen, Leistungsdatum/-zeitraum, Zahlungsziel, Vorlage und Anschrift gehen als Zustand mit
          const zustand = maskenZustand(v.formular);
          toastMit({ key: 'ertrag-pflicht', text: `Für die ${was} fehlt noch: ${v.fehlt.join(' · ')}`, icon: 'warn', sticky: true }, [
            {
              label: 'In der Maske ergänzen',
              run: () => {
                erfassenFertig();
                navigate(pfad, { state: zustand });
              },
            },
          ]);
          return;
        }
        setSpeichert(true);
        try {
          const res = await belegAusstellen(entwurfId, v.daten, {
            dokument: { ...v.dokument, akzent: akzentPapier(ui.settings) },
            vorlage: v.vorlage,
            kategorie_id: r.daten.kategorie_id,
            heute: h,
            eigene_nummer: v.formular.eigeneNummer,
          });
          ui.datenGeaendert();
          const teile = [offenRechnung ? `${belegName({ art: ertrag.art, nummer: res.nummer })} ausgestellt · noch offen` : `Einnahme gespeichert · ${belegName({ art: ertrag.art, nummer: res.nummer })} erstellt`];
          if (bezug?.termin) teile.push('Termin erledigt');
          if (res.kunde_neu && res.kunde_nummer) teile.push(`neuer Kunde ${res.kunde_nummer}`);
          // Schritt 2: unterschriebenes Exemplar (ergänzt den Beleg, ersetzt ihn nicht)
          const scan = belege[0];
          if (scan) {
            try {
              await belegScanAnhaengen(res.id, scan.pfad);
              teile.push('unterschriebenes Exemplar abgelegt');
            } catch (e) {
              ui.showToast({ text: `Das unterschriebene Exemplar ließ sich nicht anhängen: ${fehlerText(e)} – in der Maske erneut versuchen.`, icon: 'warn', sticky: true });
            }
          }
          const ziel = {
            id: res.id,
            nummer: res.nummer,
            art: ertrag.art,
            status: offenRechnung ? ('offen' as const) : ('bezahlt' as const),
            summe_cent: ertragSumme(ertrag),
            zahlungsart: offenRechnung ? null : form.zahlungsart,
            bezahlt_am: offenRechnung ? null : form.zahlungsdatum,
            termin_id: bezug?.termin?.id ?? null,
          };
          toastMit({ text: teile.join(' · '), icon: 'check' }, [
            { label: 'Beleg öffnen', run: () => navigate(`/belege/${res.id}`) },
            { label: 'Rückgängig', run: () => belegDialog('stornieren', ziel) },
          ]);
          void pdfNachholen(res.id);
          await danach();
        } catch (e) {
          ui.showToast({ text: `Ausstellen ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
        } finally {
          setSpeichert(false);
        }
        return;
      }

      // neue Einnahme ohne eigenen Beleg zum Termin: schließt ihn „ohne Beleg“ ab (Rust, dieselbe Transaktion)
      const terminId = !zeile && r.daten.typ === 'einnahme' ? (bezug?.termin?.id ?? null) : null;
      // „Nur buchen“ mit Papierquittung ohne eigene Nummer: als „Papier“ belegt (Zettel trägt die Buchungsnummer)
      const papier = !zeile && r.daten.typ === 'einnahme' && weg === 'ohne' && papierGewaehlt(ertrag, form.zahlungsart) && !r.daten.belegnummer && !belege.length;
      const basis = papier ? { ...r.daten, belegnummer: PAPIER_BELEG } : r.daten;
      const mitDateien = belege.length ? { ...basis, belege: belege.map((b) => b.pfad) } : basis;
      const mitTermin = terminId != null ? { ...mitDateien, termin_id: terminId } : mitDateien;
      // fällige wiederkehrende Zahlung: Rust bucht und rückt ihre Fälligkeit in derselben Transaktion weiter
      const mitWk = wk && !zeile ? { ...mitTermin, wiederkehrend: { id: wk.id, faellig: wk.faellig } } : mitTermin;
      // „Wiederholen“: Rust legt die Zahlung an bzw. ordnet zu – in derselben Transaktion wie das Speichern
      const wiederholen = wiederholenAktiv ? wiederholenDaten(wied) : undefined;
      const daten = wiederholen ? { ...mitWk, wiederholen } : mitWk;
      // für „Rückgängig“: die Fälligkeit der zugeordneten Zahlung vor dem Speichern
      const vorherFaellig = wiederholen?.art === 'zuordnen' ? (wkListe.find((x) => x.id === wiederholen.id)?.naechstes_datum ?? null) : null;
      setSpeichert(true);
      try {
        if (zeile) {
          const res = await buchungAendern(zeile.id, daten);
          ui.datenGeaendert();
          ui.showToast({ text: `Änderung gespeichert (im Protokoll) · ${zeile.nummer}${belegZusatz(res.belege_neu)}${wiederholenToast(res.wiederholen)}`, icon: 'check' });
          erfassenFertig();
          return;
        }
        const res = await buchungAnlegen(daten);
        ui.datenGeaendert();
        const { modus, anker } = ui.zeitraum;
        const z = zeitraum(modus, anker);
        const extra = `${res.kunde_neu && res.kunde_nummer ? ` · neuer Kunde ${res.kunde_nummer}` : ''}${imZeitraum(z, r.daten.zahlungsdatum) ? '' : ` · liegt außerhalb von ${z.label}`}`;
        const zumTermin = terminId != null ? terminText(bezug, 'ohne Beleg abgeschlossen') : '';
        const ziel = { id: res.id, nummer: res.nummer, typ: r.daten.typ };
        const gebucht = wk && !zeile ? wk : null;
        const zurWk = gebucht ? ` · „${gebucht.name}“ als nächstes am ${datumKurz(gebucht.naechste)} fällig` : wiederholenToast(res.wiederholen);
        const wv = res.wiederholen;
        toastMit({ text: `${typName(r.daten.typ)} gespeichert · ${res.nummer}${belegZusatz(res.belege_neu)}${extra}${zumTermin}${zurWk}`, icon: 'check' }, [
          {
            label: 'Rückgängig',
            run: () =>
              void wiederholenZurueck(res.id, wv, vorherFaellig).then((zurueck) =>
                storniere(ziel, undefined, `${typName(r.daten.typ)} ${res.nummer} zurückgenommen · storniert (im Protokoll)${gebucht ? ` · „${gebucht.name}“ wieder fällig` : zurueck}`),
              ).then(
                async (ok) => {
                  if (!ok || !gebucht) return;
                  // die Fälligkeit zurück (nur wenn sie seitdem unverändert ist); ein Storno allein ändert sie nicht
                  try {
                    await wiederkehrendZuruecksetzen(gebucht.id, gebucht.faellig, gebucht.naechste);
                    useUi.getState().datenGeaendert();
                  } catch (e) {
                    useUi.getState().showToast({ text: `Fälligkeit nicht zurückgesetzt: ${fehlerText(e)}`, icon: 'warn', sticky: true });
                  }
                },
              ),
          },
        ]);
        await danach();
      } catch (e) {
        ui.showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
      } finally {
        setSpeichert(false);
      }
    },
    [form, stamm, zeile, nurLesen, speichert, belege, weg, ertrag, ertragStamm, ertragAktiv, nachtraeglich, start, navigate, erkannt.belegdatum, bezug, wk, wied, wiederholenAktiv, wkListe],
  );

  // ⌘↩ speichern, ⇧⌘↩ speichern & neu
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
        e.preventDefault();
        void speichern(e.shiftKey && !bearbeitung);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, speichern, bearbeitung]);

  /* ---------- Kopf und Fuß ---------- */
  const typ = form?.typ ?? 'ausgabe';
  const titel = bearbeitung ? (nurLesen ? 'Buchung ansehen' : 'Buchung bearbeiten') : `${typName(typ)} erfassen`;
  const naechsteBuchung = !zeile && !bearbeitung && ertragStamm && form ? naechsteBelegNummer(ertragStamm.kreise, 'buchung', heute(), heute(), ertragStamm.vergebene?.buchungen) : null;
  const sub = zeile
    ? `Nr. ${zeile.nummer}${sp === 'storniert' ? ' · storniert' : sp === 'beleg' || sp === 'festgeschrieben' ? ' · festgeschrieben' : ''}`
    : bearbeitung
      ? undefined
      : naechsteBuchung
        ? `wird Buchung ${naechsteBuchung}`
        : 'Nr. wird beim Speichern vergeben';
  const icon = nurLesen ? Lock : bearbeitung ? Pencil : ArrowLeftRight;

  const stornoKnopf =
    zeile && kannStornieren(zeile) ? (
      <button
        type="button"
        className="btn danger"
        title="Stornieren statt Löschen: Gegenbuchung, das Original bleibt sichtbar (GoBD)"
        onClick={() =>
          storniereMitNachfrage(zeile, () => {
            if (useErfassen.getState().auftrag === auftrag) erfassenFertig();
          })
        }
      >
        <Ban />
        Stornieren
      </button>
    ) : null;
  const loesch = zeile && zeileId === zeile.id && loeschbar?.id === zeile.id ? loeschbar.l : null;
  const loeschKnopf =
    zeile && zeileId === zeile.id ? (
      loesch?.loeschbar ? (
        <button
          type="button"
          className="btn danger"
          title="Endgültig löschen – nur vor der Festschreibung und ohne ausgestellten Beleg; angehängte Dateien bleiben"
          onClick={() =>
            loeschDialog(zeile, {
              ungespeichert: dirty,
              danach: () => {
                if (useErfassen.getState().auftrag === auftrag) erfassenFertig();
              },
            })
          }
        >
          <Trash2 />
          Löschen
        </button>
      ) : (
        <span className="bu-loesch-zu" title={loesch?.grund ?? 'Prüfe, ob sich der Eintrag löschen lässt …'}>
          <button type="button" className="btn danger" disabled aria-label={loesch?.grund ? `Löschen geht nicht: ${loesch.grund}` : 'Löschen'}>
            <Trash2 />
            Löschen
          </button>
        </span>
      )
    ) : null;

  /* ---------- Beleg zum Ertrag ---------- */
  const onWeg = (w: Ertragsweg) => {
    if (w === ertrag.weg) return;
    // „Offene Rechnung zuordnen“ verlassen: deren Nummer gehört nicht an eine andere Einnahme (die Rechnung bleibt offen)
    const re = ertrag.weg === 'offen' ? ertragStamm?.offene.find((x) => x.id === ertrag.offenId) : undefined;
    if (re) setForm((f) => (f && f.belegnummer.trim() === re.nummer ? { ...f, belegnummer: '' } : f));
    if (w === 'beleg' && form) {
      // Betrag und Beschreibung wandern in die Position, der Betrag oben ist ab jetzt deren Summe; aufgeteilt werden
      // die Positionen der Buchung die des Belegs (sie selbst bleiben für „Nur buchen“ stehen)
      const aufgeteilt = belegPositionenAus(form);
      const z = aufgeteilt ? { positionen: aufgeteilt, betrag: betragAusPositionen({ positionen: aufgeteilt }) } : zuPositionen(ertrag, form);
      setErtrag({ weg: w, offenId: null, positionen: z.positionen });
      // nachträglich bleibt der Betrag der Einnahme stehen – die Positionen müssen ihn ergeben
      if (!nachtraeglich) setForm((f) => (f ? { ...f, betrag: z.betrag } : f));
    } else if (w === 'ohne' && form?.positionen) {
      // zurück zu „Nur buchen“ mit aufgeteilter Buchung: der Betrag ist wieder die Summe ihrer Positionen
      const summe = positionenSumme(form.positionen);
      setForm((f) => (f ? { ...f, betrag: summe > 0 ? betragAlsEingabe(summe) : '' } : f));
      setErtrag({ weg: w, offenId: null });
    } else {
      // „Beleg erstellen“ verlassen: die Positionen geben die Beschreibung der Buchung vor (falls noch leer)
      const text = ertrag.weg === 'beleg' && ertrag.positionen.some((x) => x.beschreibung.trim()) ? ertragBuchungstext(ertrag) : '';
      if (text) setForm((f) => (f && !f.beschreibung.trim() ? { ...f, beschreibung: text } : f));
      setErtrag({ weg: w, offenId: null });
    }
    setFehler({});
  };
  /* ---------- Positionen der Buchung (ohne eigenen Beleg, Entscheidung vom 11.12.2026) ---------- */
  // „In Positionen aufteilen“: der Betrag wird die erste Position, der Fokus geht in die leere zweite Zeile
  const onAufteilen = () => {
    setForm((f) => (f ? { ...f, positionen: aufteilen(f.betrag, f.beschreibung) } : f));
    fehlerWeg('betrag');
    setTimeout(() => betragFokus()?.focus(), 30);
  };
  // „Zu einem Betrag zusammenfassen“: die Summe ins Betragsfeld, eine leere Beschreibung aus den Positionen
  const onZusammenfassen = () => {
    setForm((f) => {
      if (!f?.positionen) return f;
      const z = zusammenfassen(f.positionen, f.beschreibung);
      return { ...f, positionen: null, betrag: z.betrag, beschreibung: z.beschreibung };
    });
    setFehler((x) => ({ ...x, betrag: undefined, beschreibung: undefined }));
    setTimeout(() => document.getElementById('bf-betrag')?.focus(), 30);
  };
  // der Betrag folgt der Summe (für Hinweise und einen späteren Wechsel zu „Beleg erstellen“)
  const onBuchungsPositionen = (positionen: PositionFormular[]) => {
    const summe = positionenSumme(positionen);
    setForm((f) => (f ? { ...f, positionen, betrag: summe > 0 ? betragAlsEingabe(summe) : '' } : f));
    fehlerWeg('betrag');
  };

  const onPositionen = (positionen: PositionFormular[]) => {
    setErtrag({ positionen });
    if (nachtraeglich) return; // der Betrag der Einnahme wird nie still angepasst
    // „Beleg erstellen“: kein eigenes Betragsfeld – gebucht wird der Gesamtbetrag
    const betrag = betragAusPositionen({ positionen });
    setForm((f) => (f ? { ...f, betrag } : f));
    fehlerWeg('betrag');
  };
  // Live-Vorschau: der Beleg, wie er jetzt ausgestellt würde (Fehler beim Rechnen ⇒ keine Vorschau)
  const papierAkzent = useUi((s) => akzentPapier(s.settings));
  const vorbereitet: BelegVorbereitet | null = useMemo(() => {
    if (weg !== 'beleg' || !ertragStamm || !form) return null;
    try {
      return belegVorbereiten(form, ertrag, { ...ertragStamm, heute: heute() }, ertragBezug(bezug));
    } catch {
      return null;
    }
  }, [weg, ertragStamm, form, ertrag, bezug]);
  const mitVorschau = weg === 'beleg' && vorschau && vorbereitet !== null;
  const onOffen = (z: RechnungsZeile) => {
    const k = stamm?.kunden.find((x) => x.id === z.kunde_id);
    setErtrag({ offenId: z.id });
    setForm((f) =>
      f
        ? {
            ...f,
            betrag: betragAlsEingabe(z.summe_cent),
            beschreibung: z.betreff ?? f.beschreibung,
            wer: k ? kundenLabel(k) : (z.kunde_name ?? ''),
            kundeBewusstNeu: null,
            belegnummer: z.nummer ?? '',
          }
        : f,
    );
    setFehler({});
  };
  // Ausgabe ohne Beleg ⇒ Eigenbeleg in der Maske, mit den Eingaben (dort bucht „Buchen“ die Ausgabe mit)
  const eigenbeleg = () => {
    if (!form) return;
    const pfad = maskenPfad('eigenbeleg', {
      betrag: parseBetrag(form.betrag),
      datum: form.zahlungsdatum,
      text: form.beschreibung,
      name: form.wer,
      zahlungsart: form.zahlungsart,
      kategorieId: form.kategorieId,
    });
    erfassenFertig();
    navigate(pfad);
  };

  const fuss = (
    <>
      {stornoKnopf}
      {loeschKnopf}
      {nurLesen && sp !== 'festgeschrieben' ? (
        <span className="bu-foot-lock" title={sp ? SPERR_TEXT[sp] : undefined}>
          <Lock />
          {sp === 'storniert' ? 'storniert' : 'festgeschrieben'}
        </span>
      ) : null}
      <span className="spacer" />
      <button type="button" className="btn ghost" onClick={erfassenSchliessen}>
        {nurLesen ? 'Schließen' : 'Abbrechen'}
      </button>
      {nurLesen && zeile && nimmtBelege && belege.length ? (
        <button
          type="button"
          className="btn-primary sm"
          title="Nur die Dateien ablegen – der Eintrag selbst bleibt unverändert"
          onClick={() => void vorgemerkteAnhaengen({ id: zeile.id, nummer: zeile.nummer, typ: zeile.typ })}
        >
          <Paperclip />
          {belege.length === 1 ? 'Beleg anhängen' : `${belegeAnzahl(belege.length)} anhängen`}
        </button>
      ) : null}
      {nurLesen ? null : (
        <>
          {bearbeitung ? null : (
            <button type="button" className="btn subtle" title="Speichern und gleich den nächsten Eintrag erfassen (⇧⌘↩)" disabled={laden.status !== 'ok' || speichert} onClick={() => void speichern(true)}>
              Speichern &amp; neu
            </button>
          )}
          <button type="button" className="btn-primary sm" title="Speichern (⌘↩)" disabled={laden.status !== 'ok' || speichert} onClick={() => void speichern(false)}>
            <Check />
            Speichern
            <kbd>⌘↩</kbd>
          </button>
        </>
      )}
    </>
  );

  return (
    <Drawer open={open} onClose={erfassenSchliessen} title={titel} sub={sub} icon={icon} width={mitVorschau ? 1240 : 900} foot={fuss} className="bu-drawer">
      <>
        {laden.status === 'ohne-db' ? (
          <section>
            <EmptyState icon={ArrowLeftRight} title="Nur in der Mac-App">
              Ein- und Ausgänge liegen in der Datenbank auf diesem Mac. Im Browser-Vorschaumodus gibt es sie nicht – bitte die App starten (npm run tauri dev).
            </EmptyState>
          </section>
        ) : laden.status === 'fehler' ? (
          <section>
            <EmptyState icon={TriangleAlert} title="Konnte nicht geladen werden">
              {laden.fehler}
            </EmptyState>
          </section>
        ) : laden.status === 'laden' || !form || !stamm ? (
          <section aria-busy="true">
            <div className="sk bu-sk" />
          </section>
        ) : (
          <FormularInhalt
            key={auftragN}
            form={form}
            stamm={stamm}
            zeile={zeile}
            sp={sp}
            belege={belege}
            nimmtBelege={nimmtBelege}
            fehler={fehler}
            katVorschlag={katVorschlag}
            erkannt={erkannt}
            set={set}
            fehlerWeg={fehlerWeg}
            weg={weg}
            belegArt={weg === 'beleg' ? ertrag.art : null}
            offenRechnung={weg === 'beleg' && rechnungOffen(ertrag)}
            ertragBereich={
              ertragAktiv ? (
                <BelegZumErtrag
                  form={form}
                  ertrag={ertrag}
                  setErtrag={setErtrag}
                  stamm={ertragStamm}
                  ladeFehler={ertragLadeFehler}
                  belege={belege}
                  nimmtBelege={nimmtBelege}
                  fehler={ertragFehler}
                  vorbereitet={vorbereitet}
                  vorschau={vorschau}
                  onVorschau={setVorschau}
                  onWeg={onWeg}
                  onOffen={onOffen}
                  onNummer={(nr) => set('belegnummer', nr)}
                  buchung={nachtraeglich && zeile ? zeile.nummer : null}
                />
              ) : null
            }
            nachtraeglich={nachtraeglich}
            positionenBereich={
              weg === 'beleg' && ertragStamm ? (
                <BelegPositionen
                  form={form}
                  ertrag={ertrag}
                  stamm={ertragStamm}
                  posten={stamm.posten}
                  onPositionen={onPositionen}
                  fehler={ertragFehler}
                  betragFehler={nachtraeglich ? undefined : fehler.betrag}
                  buchung={nachtraeglich && zeile ? zeile.nummer : null}
                />
              ) : null
            }
            anschriftBereich={weg === 'beleg' && ertragStamm ? <BelegAnschrift form={form} ertrag={ertrag} setErtrag={setErtrag} stamm={ertragStamm} /> : null}
            datumZusatz={
              weg === 'beleg' && ertragStamm ? (
                <BelegDatumFelder form={form} ertrag={ertrag} setErtrag={setErtrag} zielStandard={ertragStamm.zahlungszielTage} nachtraeglich={nachtraeglich} />
              ) : null
            }
            vorschauSpalte={
              mitVorschau && vorbereitet ? (
                <aside className="bu-vorschau" aria-label="Vorschau des Belegs">
                  <div className="bu-vorschau-kopf">
                    <span>Vorschau</span>
                    <small>so wird der Beleg gedruckt</small>
                  </div>
                  <TypstVorschau doc={vorbereitet.dokument} vorlage={vorbereitet.vorlage} akzent={papierAkzent} maxScale={0.75} />
                  {vorbereitet.fehlt.length ? (
                    <p className="hint warn">
                      <TriangleAlert />
                      Für den Beleg fehlt noch: {vorbereitet.fehlt.join(' · ')}
                    </p>
                  ) : (
                    <p className="hint">
                      <Check />
                      Alle Pflichtangaben sind da.
                    </p>
                  )}
                </aside>
              ) : null
            }
            onEigenbeleg={eigenbeleg}
            onPapierSofort={nurLesen ? (p) => void papierSofort(p) : null}
            papierSpeichert={papierSpeichert}
            wiederholenBereich={
              wk || weg !== 'ohne' ? null : (
                <WiederholenBereich
                  typ={form.typ}
                  datum={form.zahlungsdatum}
                  zeile={zeile}
                  gesperrt={nurLesen}
                  zahlungen={wkListe}
                  wahl={wiederholenFrei ? wied : WIEDERHOLEN_NIE}
                  onWahl={setWied}
                  onGeloest={(id) => setZeile((z) => (z && z.id === id ? { ...z, wiederkehrend_id: null, wiederkehrend_name: null } : z))}
                />
              )
            }
            terminHinweis={
              wk && !bearbeitung ? (
                <WiederkehrendHinweis wk={wk} />
              ) : bezug && form.typ === 'einnahme' && !bearbeitung ? (
                <TerminHinweis bezug={bezug} weg={weg} art={ertrag.art} />
              ) : null
            }
            onTyp={(t) => {
              if (t === 'einnahme' && form.typ !== t && !bearbeitung && ertrag.weg === 'beleg') {
                const zb = zuPositionen(ertrag, form);
                setErtrag({ positionen: zb.positionen });
                setForm((f) => (f ? { ...f, betrag: zb.betrag } : f));
              }
              // zurück zur Ausgabe: die Beschreibung ist wieder sichtbar – aus den Positionen, falls leer
              if (t === 'ausgabe' && form.typ === 'einnahme' && !bearbeitung && ertrag.weg === 'beleg' && ertrag.positionen.some((x) => x.beschreibung.trim())) {
                const text = ertragBuchungstext(ertrag);
                setForm((f) => (f && !f.beschreibung.trim() ? { ...f, beschreibung: text } : f));
              }
              setForm((f) => {
                if (!f || f.typ === t) return f;
                const kat = stamm.kategorien.find((k) => k.id === f.kategorieId);
                // Ausgabe: das Geschäft ist Freitext – Kundennummer aus dem Feld nehmen
                const wer = t === 'ausgabe' ? kundeAufloesen(f.wer, stamm.kunden).art === 'kunde' ? f.wer.replace(/\s*·\s*K-\d{3,}\s*$/i, '') : f.wer : f.wer;
                // Zahlungsweg nur mitwechseln, solange er noch der Vorgabe der bisherigen Art entspricht
                const zahlungsart = f.zahlungsart === standardZahlungsweg(f.typ) ? standardZahlungsweg(t) : f.zahlungsart;
                return { ...f, typ: t, wer, zahlungsart, kategorieId: kat?.typ === t ? f.kategorieId : standardKategorie(stamm.kategorien, t) };
              });
              setKatVorschlag(false);
              setKatVonPosten(false);
              setWerVonPosten(null);
              setFehler({});
              // zugeordnet wird nur eine Zahlung derselben Art
              setWied((w) => (w.art === 'zuordnen' ? WIEDERHOLEN_NIE : w));
            }}
            onKategorie={(id) => {
              set('kategorieId', id);
              setKatGewaehlt(true);
              setKatVorschlag(false);
              fehlerWeg('kategorie');
            }}
            onPosten={postenGewaehlt}
            onPostenMerken={(text) => void postenMerken(text)}
            onAufteilen={onAufteilen}
            onZusammenfassen={onZusammenfassen}
            onBuchungsPositionen={onBuchungsPositionen}
            vorschlagen={(id) => {
              if (katGewaehlt || bearbeitung || katVonPosten || id == null) return;
              setForm((f) => (f && f.kategorieId !== id ? { ...f, kategorieId: id } : f));
              setKatVorschlag(true);
            }}
          />
        )}
      </>
    </Drawer>
  );
}

/** „Rückgängig“ nach dem Anlegen mit „Wiederholen“ – vor dem Storno (eine stornierte Buchung behält ihre Verknüpfung):
 *  neu angelegt ⇒ Verknüpfung lösen und die Zahlung wieder löschen; zugeordnet ⇒ lösen und, falls sie dabei
 *  weitergerückt ist, die Fälligkeit zurück. Liefert den Zusatz für den Toast; Fehler nur als Hinweis. */
async function wiederholenZurueck(
  buchungId: number,
  v: { id: number; name: string; naechstes_datum: string; neu: boolean; weitergerueckt: boolean } | undefined,
  vorher: string | null,
): Promise<string> {
  if (!v) return '';
  try {
    await buchungWiederkehrendLoesen(buchungId);
    if (v.neu) {
      await wiederkehrendLoeschen(v.id);
      return ` · „${v.name}“ wieder entfernt`;
    }
    if (v.weitergerueckt && vorher) await wiederkehrendZuruecksetzen(v.id, vorher, v.naechstes_datum);
    return v.weitergerueckt ? ` · „${v.name}“ wieder fällig` : '';
  } catch (e) {
    useUi.getState().showToast({ text: `„${v.name}“ nicht zurückgesetzt: ${fehlerText(e)}`, icon: 'warn', sticky: true });
    return '';
  }
}

/* ================= Formular ================= */

interface InhaltProps {
  form: Formular;
  stamm: Stamm;
  zeile: BuchungZeile | null;
  sp: Sperre | null;
  /** vorgemerkte Dateien (useErfassen.belege) */
  belege: VorgemerkterBeleg[];
  /** dürfen hier Dateien abgelegt werden? */
  nimmtBelege: boolean;
  fehler: Partial<Record<FormFeld, string>>;
  katVorschlag: boolean;
  /** Belegerkennung: Kasten oben und Marken „aus PDF“ / „aus Dateiname“ an den Feldern */
  erkannt: ErkennungAnsicht;
  set: <K extends keyof Formular>(k: K, v: Formular[K]) => void;
  fehlerWeg: (k: FormFeld) => void;
  onTyp: (t: BuchungTyp) => void;
  onKategorie: (id: number) => void;
  /** Posten aus den Vorschlägen der Beschreibung gewählt */
  onPosten: (p: Posten) => void;
  /** „„…“ als häufigen Eintrag merken“ */
  onPostenMerken: (text: string) => void;
  /** „In Positionen aufteilen“ bzw. „Zu einem Betrag zusammenfassen“ (Positionen der Buchung) */
  onAufteilen: () => void;
  onZusammenfassen: () => void;
  onBuchungsPositionen: (p: PositionFormular[]) => void;
  /** Kategorie als Vorschlag setzen (nur solange nicht selbst gewählt) */
  vorschlagen: (id: number | null) => void;
  /** Beleg zum Ertrag (neue Einnahme), sonst 'ohne' */
  weg: Ertragsweg;
  /** Art des Belegs, der beim Speichern ausgestellt wird */
  belegArt: ErtragsArt | null;
  /** Rechnung „noch offen“: das Datum ist das Rechnungsdatum, gezahlt wird später */
  offenRechnung: boolean;
  ertragBereich: ReactNode;
  /** Hinweiszeile zum Termin bzw. vorbereiteten Beleg (oben) */
  terminHinweis: ReactNode;
  /** Buchung bearbeiten einer Einnahme ohne eigenen Beleg: der Beleg lässt sich nachträglich erstellen */
  nachtraeglich: boolean;
  /** „Beleg erstellen“: Positionen mit Gesamtbetrag (BelegPositionen) an Stelle des Betragsfelds; nachträglich unter dem
   *  Betrag der Einnahme */
  positionenBereich: ReactNode;
  /** „Beleg erstellen“: Anschrift des Kunden (BelegAnschrift), direkt unter „Kunde“ */
  anschriftBereich: ReactNode;
  /** Felder unter dem Datum (Leistungsdatum, Zahlungsziel – BelegDatumFelder) */
  datumZusatz: ReactNode;
  /** Live-Vorschau des Belegs als dritte Spalte */
  vorschauSpalte: ReactNode;
  onEigenbeleg: () => void;
  /** gesperrte Buchung: „Papierbeleg abgeheftet“ sofort speichern (papierbeleg_setzen); null = mit dem Formular speichern */
  onPapierSofort: ((papier: boolean) => void) | null;
  papierSpeichert: boolean;
  /** Abschnitt „Wiederholen“ (WiederholenBereich), rechte Spalte unter „Bezahlt per“ */
  wiederholenBereich: ReactNode;
}

const Fehler = ({ text }: { text?: string }) =>
  text ? (
    <p className="hint neg bu-err" role="alert">
      {text}
    </p>
  ) : null;

const TIP_DATUM = 'Für die EÜR zählt der Tag, an dem das Geld geflossen ist (Zufluss-/Abflussprinzip, § 11 EStG) – nicht das Rechnungsdatum.';
const TIP_RECHNUNGSDATUM = 'Datum der Rechnung. Die Einnahme wird erst erfasst, wenn das Geld eingeht – dann zählt der Zahlungstag (§ 11 EStG).';
const TIP_RECHNUNGSDATUM_BEZAHLT = 'Datum der Rechnung – bei „bereits bezahlt“ zugleich der Zahlungstag: an diesem Tag wird die Einnahme gebucht (§ 11 EStG).';
const TIP_NR = 'Bei Ausgaben die Rechnungs- oder Bonnummer des Geschäfts. Bei Einnahmen ohne Beleg aus Kladdy z. B. die Nummer einer handschriftlichen Quittung. Quittungen und Rechnungen aus Kladdy (QU-/RE-…) bekommen ihre Nummer beim Ausstellen.';

function FormularInhalt(props: InhaltProps) {
  const { form, stamm, zeile, sp, belege, nimmtBelege, fehler, katVorschlag, erkannt, set, fehlerWeg, onTyp, onKategorie, vorschlagen } = props;
  const { weg, belegArt, offenRechnung, ertragBereich, onEigenbeleg, terminHinweis, nachtraeglich, positionenBereich, anschriftBereich, datumZusatz, vorschauSpalte } = props;
  const { onPapierSofort, papierSpeichert, onPosten, onPostenMerken, onAufteilen, onZusammenfassen, onBuchungsPositionen, wiederholenBereich } = props;
  const { pathname } = useLocation();
  const seiteZeitraum = useUi((s) => s.zeitraum);
  const ro = sp !== null;
  const typ = form.typ;
  const ausgabe = typ === 'ausgabe';
  // „Offene Rechnung zuordnen“: Betrag, Text und Kunde kommen aus der Rechnung
  const zuordnen = weg === 'offen';
  // „Beleg erstellen“: die Positionen beschreiben die Leistung – keine zweite Beschreibung
  const mitBeschreibung = weg !== 'beleg';
  const rechnung = weg === 'beleg' && belegArt === 'rechnung';
  // Beleg-Nr. nur ohne eigenen Beleg (sonst vergibt der Beleg die Nummer); bei neuen Einnahmen steht sie bei „Nur buchen“
  // nachträglich (Buchung bearbeiten) bleibt das Feld, wie es war
  const mitNr = weg === 'ohne' && !(typ === 'einnahme' && ertragBereich != null && !nachtraeglich);
  const kats = stamm.kategorien.filter((k) => k.typ === typ);
  const kat = stamm.kategorien.find((k) => k.id === form.kategorieId);
  // Positionen der Buchung: nur ohne eigenen Beleg („Nur buchen“, Ausgaben), nicht bei Beleg erstellen / offener Rechnung
  const aufgeteilt = weg === 'ohne' && form.positionen ? form.positionen : null;
  const aufteilbar = weg === 'ohne' && !ro && !aufgeteilt;
  const cent = aufgeteilt ? positionenSumme(aufgeteilt) : parseBetrag(form.betrag);

  /* Hinweise */
  let betragHint: ReactNode = null;
  if (ausgabe && cent !== null && cent > 0) {
    const pr = privatProzent(form.privat) ?? 0;
    const a = abziehbar(cent, pr, kat?.abziehbar_prozent ?? 100);
    if (a !== cent)
      betragHint = (
        <>
          Als Betriebsausgabe zählen <b className="num">{formatBetrag(a)}</b>
          {pr ? ` (${pr} % privat)` : ''}
        </>
      );
  }
  const katBits: string[] = [];
  if (kat?.euer_bereich) katBits.push(`EÜR: ${kat.euer_bereich}`);
  if (kat?.wareneingang) katBits.push('erscheint im Wareneingangsbuch');
  if (kat && kat.abziehbar_prozent < 100) katBits.push(`nur ${kat.abziehbar_prozent} % abziehbar`);

  const h = heute();
  const z = zeitraum(seiteZeitraum.modus, seiteZeitraum.anker);
  // eine offene Rechnung trägt das Rechnungsdatum – Zahlungshinweise passen dort nicht
  let datumHint: ReactNode = null;
  if (!offenRechnung && form.zahlungsdatum && form.zahlungsdatum > h)
    datumHint = (
      <>
        <Clock />
        Liegt in der Zukunft – erfasst wird, wenn das Geld tatsächlich fließt.
      </>
    );
  else if (!offenRechnung && form.zahlungsdatum && pathname === '/ein-ausgaenge' && !imZeitraum(z, form.zahlungsdatum))
    datumHint = (
      <>
        <CalendarDays />
        Liegt außerhalb von {z.label} – der Eintrag erscheint deshalb nicht in der aktuellen Liste.
      </>
    );

  const kundenOptionen = useMemo(() => stamm.kunden.map((k) => ({ value: kundenLabel(k), label: k.ort || 'ohne Adresse' })), [stamm.kunden]);
  const katName = useMemo(() => new Map(stamm.kategorien.map((k) => [k.id, k.name])), [stamm.kategorien]);
  // Beschreibung: Posten zuerst, dann frühere Beschreibungen, am Ende „als häufigen Eintrag merken“ (lib/posten.ts)
  const beschreibungsListe = useMemo(
    (): Vorschlag[] =>
      beschreibungsVorschlaege(form.beschreibung, typ, stamm.posten, stamm.frueher, { merken: true }).map((v): Vorschlag => {
        if (v.art !== 'posten') return { schluessel: `${v.art[0]}${v.text}`, art: v.art, text: v.text };
        const p = v.posten;
        const sub = [p.kategorie_id != null ? katName.get(p.kategorie_id) : null, p.lieferant].filter(Boolean).join(' · ');
        return { schluessel: `p${p.id}`, art: 'posten', text: p.text, sub: sub || undefined, rechts: p.betrag_cent ? formatBetrag(p.betrag_cent) : undefined };
      }),
    [form.beschreibung, typ, stamm.posten, stamm.frueher, katName],
  );
  const beschreibungAendern = (text: string) => {
    set('beschreibung', text);
    fehlerWeg('beschreibung');
    vorschlagen(kategorieAusText(text, stamm.kategorien, typ));
  };
  const abgelegt = useBelegeZuBuchung(zeile?.id ?? null);
  const hatDateien = abgelegt.length > 0 || belege.length > 0;
  // dieselbe Regel wie in der Liste (fehltBeleg): Datei, eigener Beleg, Belegnummer oder „Papierbeleg abgeheftet“
  const ohneBeleg =
    ausgabe &&
    fehltBeleg({
      art: zeile?.art ?? 'zahlung',
      storniert: zeile?.storniert ?? 0,
      belege_anzahl: abgelegt.length + belege.length,
      rechnung_id: zeile?.rechnung_id ?? null,
      belegnummer: form.belegnummer,
      papier: form.papier,
    });
  // Häkchen auch bei festgeschriebenen Ausgaben (dort sofort gespeichert); bei angehängter Datei nur zum Entfernen
  const papierOk = papierMoeglich(typ, zeile) && (ro ? onPapierSofort !== null : true) && (!hatDateien || !!form.papier);
  const wann = ro ? 'wird mit „Beleg anhängen“ abgelegt' : 'wird beim Speichern abgelegt';

  return (
    <>
      {erkannt.kopf}
      {terminHinweis}
      {zeile && sp ? (
        <div className={`bu-link ${sp !== 'festgeschrieben' ? 'lock' : ''}`}>
          <Lock />
          <span>
            {sp === 'beleg' && zeile.rechnung_id != null ? (
              <>
                Zahlung zu <b>{nummerText(zeile.rechnung_nummer, 'Beleg')}</b>
              </>
            ) : sp === 'storniert' ? (
              'Storniert'
            ) : (
              'Festgeschrieben'
            )}
            <small>{SPERR_TEXT[sp]}</small>
          </span>
        </div>
      ) : null}

      <div className={`bu-spalten ${vorschauSpalte ? 'mit-vorschau' : ''}`}>
      <div className="bu-spalte">
      <section className="bu-sec-betrag">
        <Seg
          className={`full ${ro ? 'bu-locked' : ''}`}
          ariaLabel="Ausgabe oder Einnahme"
          value={typ}
          onChange={(t) => {
            if (!ro) onTyp(t);
          }}
          options={[
            {
              value: 'ausgabe',
              label: (
                <>
                  <Minus />
                  Ausgabe
                </>
              ),
            },
            {
              value: 'einnahme',
              label: (
                <>
                  <Plus />
                  Einnahme
                </>
              ),
            },
          ]}
        />
        {/* „Beleg erstellen“: die Positionen stehen an Stelle des Betrags, gebucht wird ihr Gesamtbetrag (Entscheidung vom
            01.12.2026); nachträglich bleibt der Betrag der Einnahme darüber stehen */}
        {positionenBereich && !nachtraeglich ? (
          positionenBereich
        ) : aufgeteilt ? (
          <div className="field bu-pos bu-bpos" id="bf-betrag">
            <span className="field-label">
              Positionen
              <small className="muted">gebucht wird der Gesamtbetrag</small>
              {ro ? null : (
                <button type="button" className="link bu-bpos-link" onClick={onZusammenfassen}>
                  Zu einem Betrag zusammenfassen
                </button>
              )}
            </span>
            <PositionenEditor
              ohneMenge
              positionen={aufgeteilt}
              onChange={onBuchungsPositionen}
              vorschlaege={[]}
              posten={ro ? undefined : stamm.posten}
              postenTyp={typ}
              nurLesen={ro}
              summe={cent ?? 0}
            />
            <Fehler text={fehler.betrag} />
            {betragHint && !fehler.betrag ? <p className="hint">{betragHint}</p> : null}
          </div>
        ) : (
          <div className="field">
            <label className="field-label" htmlFor="bf-betrag">
              Betrag
              {erkannt.marke('betrag')}
            </label>
            <div className="input-wrap">
              <input
                id="bf-betrag"
                className={`input money-input ${fehler.betrag ? 'invalid' : ''}`}
                inputMode="decimal"
                autoComplete="off"
                spellCheck={false}
                placeholder="0,00"
                value={form.betrag}
                readOnly={ro || zuordnen}
                onChange={(e) => {
                  set('betrag', e.target.value);
                  fehlerWeg('betrag');
                }}
                onBlur={(e) => {
                  const c = parseBetrag(e.target.value);
                  if (c !== null && c > 0) set('betrag', betragAlsEingabe(c));
                }}
              />
              <span className="suffix">€</span>
            </div>
            <Fehler text={fehler.betrag} />
            {betragHint && !fehler.betrag ? <p className="hint">{betragHint}</p> : null}
            {zuordnen && !ro ? <p className="hint">Betrag der gewählten Rechnung – gebucht wird die Rechnungssumme.</p> : null}
            {weg === 'beleg' && nachtraeglich && !ro && !fehler.betrag ? <p className="hint">Betrag der Einnahme – die Positionen darunter müssen ihn genau ergeben.</p> : null}
            {aufteilbar ? (
              <button type="button" className="link bu-bpos-link" title="Mehrere Positionen auf einem Bon oder einer Zahlung – gebucht wird der Gesamtbetrag" onClick={onAufteilen}>
                In Positionen aufteilen
              </button>
            ) : null}
          </div>
        )}
        {positionenBereich && nachtraeglich ? positionenBereich : null}
        {!zuordnen && (kats.length > 1 || (kat && kat.typ !== typ)) ? (
          <div className="field">
            <span className="field-label">
              Kategorie
              {erkannt.marke('kategorieId') ??
                (katVorschlag ? (
                  <span className="sugg-tag" title="Aus den Stichworten vorgeschlagen – bitte kurz prüfen">
                    <Sparkles />
                    Vorschlag
                  </span>
                ) : null)}
            </span>
            <div id="bf-kategorie" className={`bu-tiles bu-kat-tiles ${katVorschlag ? 'suggested' : ''} ${fehler.kategorie ? 'invalid' : ''}`} role="radiogroup" aria-label="Kategorie">
              {kats.map((k) => {
                const an = k.id === form.kategorieId;
                return (
                  <button
                    key={k.id}
                    type="button"
                    className={`bu-tile ${an ? 'on' : ''}`}
                    role="radio"
                    aria-checked={an}
                    disabled={ro}
                    style={{ '--c': k.farbe ?? 'var(--accent)' } as React.CSSProperties}
                    onClick={() => onKategorie(k.id)}
                  >
                    <i className="bu-tile-ic">
                      <KategorieIcon icon={k.icon} />
                    </i>
                    <b>{k.name}</b>
                  </button>
                );
              })}
            </div>
            <Fehler text={fehler.kategorie} />
            {katBits.length ? <p className="hint">{katBits.join(' · ')}</p> : null}
          </div>
        ) : null}
      </section>

      <section>
        <h3>Angaben</h3>
        <div className="form-grid">
          <div className={mitNr || rechnung ? 'field' : 'field full'}>
            <label
              className="field-label"
              htmlFor="bf-zahlungsdatum"
              title={offenRechnung ? TIP_RECHNUNGSDATUM : rechnung ? TIP_RECHNUNGSDATUM_BEZAHLT : TIP_DATUM}
            >
              {rechnung ? 'Rechnungsdatum' : 'Zahlungsdatum'}
              <span className="q" aria-hidden="true">
                ?
              </span>
              {erkannt.marke('zahlungsdatum')}
            </label>
            <input
              id="bf-zahlungsdatum"
              type="date"
              className={`input ${fehler.zahlungsdatum ? 'invalid' : ''}`}
              value={form.zahlungsdatum}
              readOnly={ro}
              required
              onChange={(e) => {
                set('zahlungsdatum', e.target.value);
                fehlerWeg('zahlungsdatum');
              }}
            />
          </div>
          {datumZusatz}
          {mitNr ? (
            <div className="field">
              <label className="field-label" htmlFor="bf-belegnummer" title={TIP_NR}>
                {ausgabe ? 'Beleg-Nr.' : 'Nr. auf der Papierquittung'}
                <span className="q" aria-hidden="true">
                  ?
                </span>
                {erkannt.marke('belegnummer')}
              </label>
              <input
                id="bf-belegnummer"
                className="input bu-nr-in"
                autoComplete="off"
                spellCheck={false}
                placeholder={ausgabe ? 'z. B. Bon 4711' : 'optional'}
                value={form.belegnummer}
                readOnly={ro}
                onChange={(e) => set('belegnummer', e.target.value)}
              />
            </div>
          ) : null}
          {fehler.zahlungsdatum ? (
            <div className="full">
              <Fehler text={fehler.zahlungsdatum} />
            </div>
          ) : datumHint ? (
            <p className="hint full">{datumHint}</p>
          ) : null}
          {mitBeschreibung ? (
          <div className="field full">
            <label className="field-label" htmlFor="bf-beschreibung">
              Beschreibung
              {erkannt.marke('beschreibung')}
            </label>
            <Vorschlagsfeld
              id="bf-beschreibung"
              className={`input ${fehler.beschreibung ? 'invalid' : ''}`}
              placeholder={
                aufgeteilt
                  ? beschreibungAus(aufgeteilt.map((p) => ({ text: p.beschreibung })))
                    ? `Optional – sonst „${beschreibungAus(aufgeteilt.map((p) => ({ text: p.beschreibung })))}“`
                    : 'Optional – sonst aus den Positionen'
                  : ausgabe
                    ? 'Wofür? z. B. Diesel für den Transporter'
                    : 'Wofür? z. B. Rasen mähen, Hecke schneiden'
              }
              value={form.beschreibung}
              readOnly={ro || zuordnen}
              onChange={beschreibungAendern}
              vorschlaege={beschreibungsListe}
              onWahl={(v) => {
                if (v.art === 'merken') onPostenMerken(v.text);
                else if (v.art === 'frueher') beschreibungAendern(v.text);
                else {
                  const p = stamm.posten.find((x) => `p${x.id}` === v.schluessel);
                  if (p) onPosten(p);
                }
              }}
            />
            <Fehler text={fehler.beschreibung} />
          </div>
          ) : null}
          {zuordnen ? null : (
            <div className="field full">
              <label className="field-label" htmlFor="bf-wer">
                {ausgabe ? 'Geschäft' : 'Kunde'}
                <small className="muted">{belegArt === 'rechnung' ? 'für die Rechnung nötig' : 'optional'}</small>
                {erkannt.marke('wer')}
              </label>
              <input
                id="bf-wer"
                className={`input ${fehler.wer ? 'invalid' : ''}`}
                list={ro ? undefined : ausgabe ? 'bf-wer-geschaefte' : 'bf-wer-kunden'}
                autoComplete="off"
                placeholder={ausgabe ? 'z. B. Aral Tankstelle, Bauhaus …' : 'Name – aus deinen Kunden oder neu'}
                value={form.wer}
                readOnly={ro}
                onChange={(e) => {
                  const v = e.target.value;
                  set('wer', v);
                  fehlerWeg('wer');
                  if (ausgabe) vorschlagen(geschaeftZu(v, stamm.geschaefte)?.kategorie_id ?? kategorieAusText(v, stamm.kategorien, typ));
                }}
              />
              {ausgabe ? (
                <datalist id="bf-wer-geschaefte">
                  {stamm.geschaefte.map((g) => (
                    <option key={g.name} value={g.name}>
                      {`${g.anzahl}× · ${g.kategorie_id != null ? (katName.get(g.kategorie_id) ?? '') : ''}`}
                    </option>
                  ))}
                </datalist>
              ) : (
                <datalist id="bf-wer-kunden">
                  {kundenOptionen.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </datalist>
              )}
              {!ausgabe && !ro ? <KundenHinweis form={form} kunden={stamm.kunden} set={set} fehlerWeg={fehlerWeg} /> : null}
              <Fehler text={fehler.wer} />
            </div>
          )}
          {ausgabe ? null : anschriftBereich}
        </div>
        {ausgabe ? (
          <details className="bu-more" open={Boolean(privatProzent(form.privat)) || Boolean(fehler.privat)}>
            <summary>
              Mehr Optionen
              <ChevronDown />
            </summary>
            <div className="bu-more-body">
              <div className="field">
                <label className="field-label" htmlFor="bf-privat">
                  Privatanteil
                </label>
                <div className="input-wrap">
                  <input
                    id="bf-privat"
                    type="number"
                    min={0}
                    max={100}
                    step={5}
                    className={`input num ${fehler.privat ? 'invalid' : ''}`}
                    value={form.privat}
                    placeholder="0"
                    readOnly={ro}
                    onChange={(e) => {
                      set('privat', e.target.value);
                      fehlerWeg('privat');
                    }}
                  />
                  <span className="suffix">%</span>
                </div>
                <Fehler text={fehler.privat} />
              </div>
              <p className="hint">Nur wenn etwas auch privat genutzt wird (z. B. Handy zu 30 % privat) – dann zählt nur der Rest als Ausgabe.</p>
            </div>
          </details>
        ) : null}
      </section>
      </div>

      <div className="bu-spalte">
      {offenRechnung ? null : (
        <section>
          <h3>Bezahlt per</h3>
          <div className="bu-zw" role="radiogroup" aria-label="Bezahlt per">
            {ZAHLUNGSWEGE.map((zw) => {
              const Icon = ZAHLUNGSWEG_ICON[zw.id];
              const an = form.zahlungsart === zw.id;
              return (
                <button key={zw.id} type="button" className={`bu-zw-opt ${an ? 'on' : ''}`} role="radio" aria-checked={an} disabled={ro} onClick={() => set('zahlungsart', zw.id)}>
                  <Icon />
                  <b>{zw.name}</b>
                  <small>{zw.text}</small>
                </button>
              );
            })}
          </div>
          {form.zahlungsart === 'bar' && !ro && ausgabe ? (
            <p className="hint">Bargeld einzeln und zeitnah festhalten (§ 146 AO) – Bon bzw. Quittung aufheben.</p>
          ) : null}
        </section>
      )}

      {wiederholenBereich}

      <section>
        <h3>{ausgabe ? 'Beleg' : 'Beleg zur Einnahme'}</h3>
        {ausgabe ? null : ertragBereich}
        <VorhandeneBelege
          liste={abgelegt}
          ansehen={(index, ausloeser) => dokumentVorschau(abgelegt.map((b) => b.id), { index, ausSchublade: true, ausloeser })}
        />
        {nimmtBelege && weg !== 'beleg' ? <VorgemerkteBelege belege={belege} wann={wann} /> : null}
        {nimmtBelege && weg !== 'beleg' ? (
          hatDateien ? (
            <BelegDropzone kompakt titel="Weiteren Beleg hierher ziehen oder klicken" text="" />
          ) : !ausgabe && ertragBereich != null && !nachtraeglich ? (
            <BelegDropzone kompakt titel="Scan oder Datei anhängen (optional)" text="" />
          ) : (
            <BelegDropzone
              titel={ausgabe ? 'Beleg hierher ziehen' : 'Abrechnung oder Zahlungsnachweis hierher ziehen'}
              text={ausgabe ? 'oder klicken zum Auswählen · PDF, Foto oder E-Rechnung (XML), bis 50 MB' : 'oder klicken zum Auswählen · auch Scan oder Foto einer Quittung'}
            />
          )
        ) : null}
        {ausgabe && !ro && !hatDateien && !form.papier ? (
          <div className="bu-nobeleg">
            {/* die Warnung erst, wenn ein Betrag da ist – im leeren Formular nur der Weg zum Eigenbeleg */}
            {ohneBeleg && (cent ?? 0) > 0 ? (
              <p className="hint warn">
                <TriangleAlert />
                Ohne Beleg fehlt der Nachweis fürs Finanzamt. Rechnung oder Kassenbon hierher ziehen.
              </p>
            ) : null}
            <div className="bu-nobeleg-links">
              <button type="button" className="link" title="Eigenbeleg mit diesen Angaben in der Beleg-Maske erstellen – „Buchen“ bucht die Ausgabe mit" onClick={onEigenbeleg}>
                <FilePlus />
                Kein Beleg? Eigenbeleg erstellen
              </button>
            </div>
          </div>
        ) : null}
        {ausgabe && papierOk ? (
          <label className="bu-nur-opt bu-papier-opt">
            <input
              type="checkbox"
              checked={!!form.papier}
              disabled={papierSpeichert}
              onChange={(e) => (onPapierSofort ? onPapierSofort(e.target.checked) : set('papier', e.target.checked))}
            />
            <span>
              <b>Papierbeleg abgeheftet</b>
              <small>
                Der Beleg liegt auf Papier im Ordner. Digital erhaltene Rechnungen (PDF per E-Mail, E-Rechnung) als Datei
                anhängen – ein Ausdruck reicht dafür nicht (GoBD).
                {ro ? ' Lässt sich jederzeit ändern, der Eintrag selbst bleibt unverändert (im Protokoll).' : ''}
              </small>
            </span>
          </label>
        ) : null}
        {ro && nimmtBelege && belege.length ? (
          <p className="hint">
            <Lock />
            Der Eintrag selbst bleibt unverändert – „Beleg anhängen“ legt nur die Dateien dazu ab (im Protokoll).
          </p>
        ) : null}
        {zeile ? (
          <p className="hint">
            <Info />
            Erfasst am Zahlungstag {datumKurz(zeile.zahlungsdatum)} · Nr. {zeile.nummer}. Änderungen landen im Protokoll.
          </p>
        ) : null}
      </section>
      </div>
      {vorschauSpalte}
      </div>
    </>
  );
}

/* ---------- Oben: Termin bzw. vorbereiteter Beleg (Prototyp terminHint) ---------- */

function TerminHinweis({ bezug, weg, art }: { bezug: ErfassenBezug; weg: Ertragsweg; art: ErtragsArt }) {
  const teile = erfassenHinweis({ termin: bezug.termin, entwurfArt: bezug.entwurf?.formular.art ?? null, weg, art });
  if (!teile.length) return null;
  return (
    <div className="bu-link bu-termin" role="note">
      <CalendarDays />
      <span>{teile.map((t, i) => (t.fett ? <b key={i}>{t.text}</b> : <span key={i}>{t.text}</span>))}</span>
    </div>
  );
}

/* ---------- Oben: fällige wiederkehrende Zahlung (Ein- & Ausgänge › Fällig › „Buchen“) ---------- */

function WiederkehrendHinweis({ wk }: { wk: NonNullable<Vorbelegung['wiederkehrend']> }) {
  return (
    <div className="bu-link bu-termin" role="note">
      <Repeat />
      <span>
        Wiederkehrende Zahlung <b>{wk.name}</b>, fällig am {datumKurz(wk.faellig)}
        <small>Speichern bucht sie und stellt die nächste Fälligkeit auf {datumKurz(wk.naechste)}. Betrag und Datum gelten nur für diese Buchung.</small>
      </span>
    </div>
  );
}

/* ---------- Unter „Kunde“: bekannter Kunde, Nachfrage bei gleichem Namen oder „neu“ ---------- */

function KundenHinweis({
  form,
  kunden,
  set,
  fehlerWeg,
}: {
  form: Formular;
  kunden: readonly KundeKurz[];
  set: InhaltProps['set'];
  fehlerWeg: InhaltProps['fehlerWeg'];
}) {
  const k = kundeAufloesen(form.wer, kunden, form.kundeBewusstNeu);
  const waehle = (kunde: KundeKurz) => {
    set('wer', kundenLabel(kunde));
    set('kundeBewusstNeu', null);
    fehlerWeg('wer');
    document.getElementById('bf-wer')?.focus({ preventScroll: true });
  };
  if (k.art === 'leer') return null;
  if (k.art === 'kunde')
    return (
      <p className="hint bu-wer-hint">
        <User />
        Bekannter Kunde · {[k.kunde.nummer, k.kunde.ort].filter(Boolean).join(' · ')}
      </p>
    );
  if (k.art === 'wahl')
    return (
      <div className="hint bu-wer-hint bu-wahl">
        <span>
          <Users />
          {k.liste.length > 1 ? `Mehrere Kunden heißen „${k.name}“ – wer ist gemeint?` : `Es gibt schon einen Kunden „${k.name}“ – ist es derselbe?`}
        </span>
        <span className="bu-kwahl">
          {k.liste.map((x) => (
            <button key={x.id} type="button" className="bu-kwahl-btn" onClick={() => waehle(x)}>
              <b className="mono">{x.nummer}</b>
              {x.ort || 'ohne Adresse'}
            </button>
          ))}
          <button
            type="button"
            className="bu-kwahl-btn neu"
            onClick={() => {
              set('wer', k.name);
              set('kundeBewusstNeu', nameSchluessel(k.name));
              fehlerWeg('wer');
            }}
          >
            <Plus />
            Neuer Kunde mit diesem Namen
          </button>
        </span>
      </div>
    );
  return (
    <p className="hint bu-wer-hint">
      <Plus />
      {k.namensvettern.length ? `Neuer Kunde „${k.name}“ mit eigener Nummer` : 'Neuer Kunde'} – wird beim Speichern unter „Kunden“ angelegt.
      {k.namensvettern.length === 1 ? (
        <button type="button" className="link bu-kalt" onClick={() => waehle(k.namensvettern[0])}>
          Doch {k.namensvettern[0].nummer} nehmen
        </button>
      ) : k.namensvettern.length > 1 ? (
        <button type="button" className="link bu-kalt" onClick={() => set('kundeBewusstNeu', null)}>
          Doch einen der bestehenden wählen
        </button>
      ) : null}
    </p>
  );
}


/* Vorlagen (ANLEITUNG §7.0, §7.8, §6.7; Typst-Umstieg Phase 2b, Entscheidung vom 30.11.2026): So sehen die Belege aus.
 * - Art-Umschalter Quittung · Rechnung · Angebot · Eigenbeleg, auch aus der Adresse (?art=rechnung). Ohne ?art= gilt die
 *   zuletzt gewählte Art, zu Beginn die Quittung.
 * - Leiste: alle mitgelieferten Designs (lib/vorlagen/standard.ts) und die eigenen Vorlagen der Art
 *   (lib/vorlagen/eigene.ts), gezeigt wird die gewählte (?design=formular bzw. ?design=eigen:12; sonst die zuletzt
 *   gezeigte je Art, sonst die aktive). Zeigen ändert nie, was neue Belege nehmen – das tun „Diese verwenden“
 *   (Einstellung 'vorlagen_design') und die erste Änderung am aktiven Design (die eigene Vorlage wird aktiv).
 *   „Neue Vorlage“ legt mit Namen eine eigene an (Stand der gezeigten), Stift = umbenennen, Papierkorb = entfernen
 *   (archiviert, mit Rückgängig; Belege, die sie nutzen, bleiben gültig).
 * - Links der Abschnitte-Editor (einziger Editor; Logik lib/vorlagen/editor.ts, Modell abschnitte.ts):
 *   Karte „Design“ mit der Galerie der Designs der Art (kleine Typst-Bilder) und der Gestaltung (Logo, Akzentfarbe,
 *   eigene Fußzeile); Karte „Abschnitte“ mit der geordneten Liste: Griff zum Ziehen (Zeiger) bzw. ↑/↓ auf dem Griff
 *   und als Knöpfe, Schalter an/aus (Pflichtabschnitte mit Schloss und Begründung statt Schalter), Klick klappt den
 *   Text auf (FormatEditor: fett, kursiv, unterstrichen, Platzhalter), „Zahlung“ mit GiroCode-Schalter, beliebig viele
 *   Freitexte (hinzufügen, entfernen mit Rückgängig). Darunter der Pflichtangaben-Check (§2.3) mit dem, was das Design
 *   druckt (druckBausteine).
 * - Rechts die Typst-Vorschau (TypstVorschau, genau das, was gedruckt wird) mit „Vorschau mit Blanko · Beispiel ·
 *   Letzter Beleg“ (lib/vorlagen/vorschau.ts). „Blanko drucken“ setzt das Formular zum Ausfüllen von Hand mit Typst
 *   (Kladdy-Blanko-<Art>.pdf, ohne Nummer, nichts wird abgelegt), sonst „Drucken / PDF“ mit den gezeigten Daten.
 * - Speichern: Mitgelieferte Designs bleiben unverändert. Die erste Änderung an einem Design legt sofort eine eigene
 *   Vorlage an („Meine Quittung“, bei Bedarf mit Nummer; war das Design aktiv, wird sie es auch), der Editor bleibt
 *   dabei offen. Danach automatisch (entprellt, beim Verlassen sofort) über `speichereVorlageAbschnitte`
 *   (abschnitte_json; bloecke_json bleibt). „Zurücksetzen“ (nur eigene) holt die Abschnitte ihres Designs (Gestaltung
 *   bleibt, mit Rückgängig). Bei einer eigenen Vorlage wechselt die Galerie ihr Design, bei einem Design zeigt sie das
 *   andere.
 * - Einmaliger Hinweis „Deine Vorlagen wurden in den neuen Baukasten übernommen“, solange es eigene Vorlagen ohne neues
 *   Modell gibt und er nicht weggeklickt ist (Einstellung 'vorlagen_umstieg_gesehen'; editor.ts).
 * - „Damit ausstellen“ im Seitenkopf (je Art: „Quittung ausstellen“, „Rechnung ausstellen“, „Angebot schreiben“,
 *   „Eigenbeleg ausstellen“): derselbe Weg wie Belege › Neu – Quittung/Rechnung über die Erfassen-Schublade
 *   (Vorbelegung `vorlage`), Angebot/Eigenbeleg in der Beleg-Maske – mit der gezeigten Vorlage; ausstehende Änderungen
 *   werden vorher geschrieben. Ohne Datenbank gesperrt („Nur in der Mac-App“).
 * - Firmendaten und Nummernformat ohne Umweg: Schublade mit dem Formular aus Einstellungen › Firma bzw. dem Nummernkreis
 *   der Art. Im Browser ohne Datenbank: nur die Designs, Änderungen nur auf dieser Seite.
 * Bedeutung der Tabelle `vorlagen`: lib/queries/vorlagen.ts. Stile: styles/vorlagen.css (.vl-*). */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  Building2,
  Check,
  ChevronDown,
  CircleCheck,
  Clock,
  FileText,
  GripVertical,
  Hash,
  Info,
  LoaderCircle,
  Lock,
  Package,
  Palette,
  Pencil,
  Plus,
  Printer,
  RotateCcw,
  Trash2,
  TriangleAlert,
  X,
} from 'lucide-react';
import { FormatEditor, type FormatEditorHandle } from '../components/belege/FormatEditor';
import { TypstGross, TypstVorschau } from '../components/belege/TypstVorschau';
import { Drawer } from '../components/ui/Drawer';
import { PageHead, reveal } from '../components/ui/PageHead';
import { Seg, type SegOption } from '../components/ui/Seg';
import { Switch } from '../components/ui/Switch';
import { entwurfOeffnenAls } from '../lib/belegpdf';
import { datenbankVerfuegbar } from '../lib/db';
import { erfassen } from '../lib/erfassen';
import { fehlerText } from '../lib/fehler';
import type { Firma } from '../lib/firma';
import { useFirmenlogo } from '../lib/logoablage';
import { inTauri } from '../lib/menu';
import { istAusgestellt, kreisVorschau, nummerText, NUMMER_NAMEN } from '../lib/numbering';
import { UST_MODUS_STANDARD, ladeFirma, ladeUstModus, type UstModus } from '../lib/queries/einstellungen';
import { ladeBelegnummernAuto, ladeNummernkreise, vergebeneInTabelle } from '../lib/queries/nummernkreise';
import { ladeBelege } from '../lib/queries/rechnungen';
import {
  ladeAktivenSchluessel,
  ladeEigeneVorlagen,
  ladeUmstiegHinweis,
  speichereAktiveVorlage,
  speichereVorlageAbschnitte,
  umstiegHinweisGesehen,
  vorlageAnlegen,
  vorlageEntfernen,
  vorlageUmbenennen,
  vorlageWiederherstellen,
  type EigeneVorlage,
  type UmstiegVorlage,
} from '../lib/queries/vorlagen';
import type { BelegZeile } from '../lib/rechnungen';
import { akzentPapier } from '../lib/settings';
import { belegVorschauTypst } from '../lib/typst/befehle';
import { belegDruck } from '../lib/typst/druck';
import { ABSCHNITTE, MAX_FUSSZEILE, druckBausteine, standardVorlageNeu, type BelegVorlage, type VorlagenGestaltung } from '../lib/vorlagen/abschnitte';
import { istBausteinTyp } from '../lib/vorlagen/bausteine';
import { BEISPIEL_FIRMA, beispielbeleg, blankobeleg, firmaOderBeispiel } from '../lib/vorlagen/beispiel';
import { ARTEN, BELEGARTEN, PLATZHALTER, PLATZHALTER_KURZ, bausteineFuer, istBelegart, zerlegen, type BelegDokument, type Belegart, type PlatzhalterName } from '../lib/vorlagen/dokument';
import {
  UMSTIEG_TEXT,
  UMSTIEG_TOAST,
  abschnittKurz,
  abschnittName,
  designWechseln,
  freitextEntfernen,
  freitextHinzufuegen,
  freitextMoeglich,
  gestaltungSetzen,
  girocodeSetzen,
  schalten,
  schieben,
  sperrGrund,
  stelleAusMitten,
  textSetzen,
  wiederEinfuegen,
  ziehen,
  ziehenAendert,
  zuruecksetzen,
} from '../lib/vorlagen/editor';
import { NAME_MAX, designName, eigenSchluessel, istWaehlbar, nameBereinigen, namePruefen, vergebeneNamen, wahlListe, type VorlagenWahl } from '../lib/vorlagen/eigene';
import { pflichtCheck, type Pflichtangabe } from '../lib/vorlagen/pflicht';
import { designFuer, designSchluessel, designsFuer } from '../lib/vorlagen/standard';
import {
  ladeGezeigteDesigns,
  ladeQuellen,
  ladeVorschauBeleg,
  letzterBeleg,
  speichereGezeigtesDesign,
  speichereQuelle,
  type Vorschauquelle,
} from '../lib/vorlagen/vorschau';
import { heute } from '../lib/zeitraum';
import { useUi } from '../store/ui';
import { ART_SYMBOL } from './Belege';
import { FirmaBearbeiten } from './einstellungen/FirmaFormular';
import { Ladeansicht } from './einstellungen/Laden';
import { NummernkreisEinzeln } from './einstellungen/Nummernkreise';

const ART_OPTIONEN: readonly SegOption<Belegart>[] = BELEGARTEN.map((a) => ({ value: a, label: ARTEN[a].label }));

/** Autosave: so lange nach der letzten Änderung warten (sonst landet jeder Tastendruck im Protokoll) */
const SPEICHERN_MS = 600;
/** Toast mit „Rückgängig“: ein neuer ersetzt den alten, beim Verlassen der Seite verschwindet er */
const RUECKGAENGIG = 'vorlage-rueckgaengig';
/** Rechtsgrundlage im Pflichtangaben-Check */
const GRUNDLAGE: Readonly<Record<Belegart, string>> = { rechnung: '§ 34a UStDV', quittung: '§ 33/§ 34a UStDV', angebot: '', eigenbeleg: '' };
/** Hinweis unter dem Blanko-Formular: von Hand ausgefüllt heißt nicht gebucht */
const BLANKO_HINWEIS: Readonly<Record<Belegart, string>> = {
  quittung:
    'Ohne Nummer gedruckt, nichts wird gespeichert. Hat der Zettel eine eigene Nummer, trag sie beim Buchen als Beleg-Nr. ein oder beim späteren Ausstellen (Buchung bearbeiten › Beleg erstellen) als Belegnummer.',
  eigenbeleg:
    'Ohne Nummer gedruckt, nichts wird gespeichert. Trag eine eigene Nummer ins Feld „Nr.“ ein und gib sie beim Buchen der Ausgabe als Beleg-Nr. an – oder stell den Eigenbeleg gleich mit „Eigenbeleg ausstellen“ aus.',
  rechnung:
    'Ohne Nummer gedruckt, nichts wird gespeichert. Für eine Rechnung mit Nummer: „Rechnung ausstellen“ oben – mit dieser Vorlage; die Nummer trägst du beim Ausstellen ein (mit Vorschlag aus dem Nummernkreis).',
  angebot:
    'Ohne Nummer gedruckt, nichts wird gespeichert – zum Ausfüllen von Hand, z. B. beim Kunden vor Ort. Mit Nummer und Kunde: „Angebot schreiben“ oben, mit dieser Vorlage.',
};
/** Knopf „Damit ausstellen“ je Art (Seitenkopf) */
const AUSSTELLEN_LABEL: Readonly<Record<Belegart, string>> = {
  quittung: 'Quittung ausstellen',
  rechnung: 'Rechnung ausstellen',
  angebot: 'Angebot schreiben',
  eigenbeleg: 'Eigenbeleg ausstellen',
};
/** „Neue Quittungen verwenden …“ */
const MEHRZAHL: Readonly<Record<Belegart, string>> = { rechnung: 'Rechnungen', quittung: 'Quittungen', angebot: 'Angebote', eigenbeleg: 'Eigenbelege' };
const QUELLE_BEISPIEL: SegOption<Vorschauquelle> = { value: 'beispiel', label: 'Beispiel' };
const QUELLE_BELEG: SegOption<Vorschauquelle> = { value: 'beleg', label: 'Letzter Beleg' };
const QUELLE_BLANKO: SegOption<Vorschauquelle> = { value: 'blanko', label: 'Blanko' };

const speicher = (): Storage | undefined => {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
};

// Zuletzt gewählte Art bleibt beim Seitenwechsel erhalten (wenn die Adresse keine nennt)
let zuletzt: Belegart = 'quittung';

/** Letzter Schreibauftrag dieser Seite. Laden wartet darauf, damit ein eben (beim Verlassen der Art) gespeicherter
 *  Stand nicht veraltet zurückkommt; untereinander laufen die Aufträge ohnehin der Reihe nach (nacheinander). */
let schreibt: Promise<unknown> = Promise.resolve();
function merkeSchreiben<T>(auftrag: Promise<T>): Promise<T> {
  schreibt = auftrag.catch(() => undefined);
  return auftrag;
}

type Basis = { firma: Firma; ust: UstModus };
/** Letzter Beleg je Art (null = keiner); ohne Datenbank oder bei Fehler: keiner, dann gibt es nur Beispieldaten */
type Letzte = Record<Belegart, BelegZeile | null>;
const KEINE: Letzte = { rechnung: null, quittung: null, angebot: null, eigenbeleg: null };
/** Gelesen für eine Art: eigene Vorlagen (auch entfernte) und der Schlüssel der aktiven */
type Stand =
  | { art: Belegart; status: 'ok'; eigene: readonly EigeneVorlage[]; aktiv: string }
  | { art: Belegart; status: 'fehler'; fehler: string };
/** Namensfeld der Leiste: neue Vorlage anlegen oder die gezeigte umbenennen */
type NamensEingabe = { modus: 'neu' | 'umbenennen'; wert: string; gezeigt: boolean };

export default function Vorlagen() {
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const roh = params.get('art');
  const art: Belegart = istBelegart(roh) ? roh : zuletzt;
  // gewünschte Vorlage: aus der Adresse, sonst die zuletzt gezeigte der Art; '' = die aktive
  const wunsch = params.get('design') ?? ladeGezeigteDesigns(speicher())[art] ?? '';
  const [basis, setBasis] = useState<Basis | null>(null);
  const [stand, setStand] = useState<Stand | null>(null);
  const [versuch, setVersuch] = useState(0);
  /** null = wird noch gelesen (ein gemerktes „Letzter Beleg“ soll nicht erst die Beispieldaten zeigen) */
  const [letzte, setLetzte] = useState<Letzte | null>(() => (datenbankVerfuegbar() ? null : KEINE));
  const [laeuft, setLaeuft] = useState(false);
  /** Editor neu aufbauen: zählt bei jedem Wechsel der gezeigten Vorlage hoch */
  const [wechsel, setWechsel] = useState(0);
  /** Erste Änderung an einem Design hat eine eigene Vorlage angelegt: Der Editor bleibt (Schreibmarke, Auswahl), nur
   *  die Leiste zeigt jetzt die neue. `key` = Schlüssel des Editors von vorher. */
  const [uebernommen, setUebernommen] = useState<{ zu: string; key: string } | null>(null);
  /** neuester Stand des Editors (für „Neue Vorlage“: startet mit der gerade gezeigten) */
  const aktuelleVorlage = useRef<BelegVorlage | null>(null);
  /** Schublade „Firmendaten“ bzw. „Nummernformat“ (dieselben Formulare wie in den Einstellungen) */
  const [schublade, setSchublade] = useState<'firma' | 'nummer' | null>(null);
  /** nächste Nummer je Art (nur gelesen, vergeben wird erst beim Ausstellen); neu gelesen nach jeder Änderung des Formats */
  const [naechste, setNaechste] = useState<Partial<Record<Belegart, string>>>({});
  // „Belegnummern automatisch vergeben“: sonst ist die nächste Nummer nur ein Vorschlag
  const [nummernAuto, setNummernAuto] = useState(false);
  const [nkStand, setNkStand] = useState(0);
  /** Hinweis nach dem Umstieg: eigene Vorlagen ohne neues Modell (leer = kein Hinweis) */
  const [umstieg, setUmstieg] = useState<UmstiegVorlage[]>([]);
  /** vom Editor: ausstehende Änderungen schreiben und die Vorlage nennen, die neue Belege damit nehmen */
  const fertigmachen = useRef<(() => Promise<{ id: number | null; design: string }>) | null>(null);

  useEffect(() => {
    zuletzt = art;
  }, [art]);

  // Letzter Beleg je Art für „Beispiel · Letzter Beleg“ (nur lesen)
  useEffect(() => {
    if (!datenbankVerfuegbar()) return;
    let weg = false;
    ladeBelege().then(
      (zeilen) => {
        if (!weg) setLetzte(Object.fromEntries(BELEGARTEN.map((a) => [a, letzterBeleg(zeilen, a)])) as Letzte);
      },
      () => {
        if (!weg) setLetzte(KEINE); // ohne Liste eben nur Beispieldaten
      },
    );
    return () => {
      weg = true;
    };
  }, []);

  // Firmendaten für die Beispieldaten (ohne Datenbank oder bei Fehler: Beispielfirma, wie beim Testbeleg)
  useEffect(() => {
    let weg = false;
    const fertig = (b: Basis) => {
      if (!weg) setBasis(b);
    };
    if (!datenbankVerfuegbar()) fertig({ firma: BEISPIEL_FIRMA, ust: UST_MODUS_STANDARD });
    else
      Promise.all([ladeFirma(), ladeUstModus()]).then(
        ([f, ust]) => fertig({ firma: firmaOderBeispiel(f), ust }),
        () => fertig({ firma: BEISPIEL_FIRMA, ust: UST_MODUS_STANDARD }),
      );
    return () => {
      weg = true;
    };
  }, []);

  // Hinweis nach dem Umstieg (einmal beim Öffnen der Seite; nach dem Speichern bleibt er bis zum nächsten Besuch)
  useEffect(() => {
    let weg = false;
    schreibt
      .then(() => ladeUmstiegHinweis())
      .then(
        (l) => {
          if (!weg) setUmstieg(l);
        },
        () => {},
      );
    return () => {
      weg = true;
    };
  }, []);

  // Nächste Nummer je Art für den Hinweis „Nummernformat“ (ohne Datenbank oder bei Fehler: kein Hinweis)
  useEffect(() => {
    void nkStand;
    if (!datenbankVerfuegbar()) return;
    let weg = false;
    Promise.all([ladeNummernkreise(), vergebeneInTabelle('rechnungen').catch(() => new Set<string>()), ladeBelegnummernAuto().catch(() => false)]).then(
      ([kreise, vergebene, auto]) => {
        if (weg) return;
        setNummernAuto(auto);
        const jahr = new Date().getFullYear();
        const m: Partial<Record<Belegart, string>> = {};
        for (const k of kreise) {
          if (!istBelegart(k.id)) continue;
          // die wirklich vergebene: schon vergebene Nummern werden übersprungen
          const v = kreisVorschau(k, k.muster, jahr, vergebene);
          if ('nummer' in v) m[k.id] = v.nummer;
        }
        setNaechste(m);
      },
      () => {},
    );
    return () => {
      weg = true;
    };
  }, [nkStand]);

  /** Firmendaten in der Schublade gespeichert: Vorschau und Pflichtangaben-Check sofort mit dem neuen Stand */
  const firmaGespeichert = (f: Firma) => setBasis((b) => (b ? { ...b, firma: firmaOderBeispiel(f) } : b));
  const schubladeZu = () => setSchublade(null);

  // Eigene Vorlagen und aktive Vorlage der Art, erst nach dem letzten Schreibauftrag dieser Seite gelesen
  useEffect(() => {
    void versuch; // „Erneut versuchen“
    let weg = false;
    schreibt
      .then(async () => {
        const eigene = await ladeEigeneVorlagen(art);
        return { eigene, aktiv: await ladeAktivenSchluessel(art, eigene) };
      })
      .then(
        ({ eigene, aktiv }) => {
          if (!weg) setStand({ art, status: 'ok', eigene, aktiv });
        },
        (e: unknown) => {
          if (!weg) setStand({ art, status: 'fehler', fehler: fehlerText(e) });
        },
      );
    return () => {
      weg = true;
    };
  }, [art, versuch]);

  const bereit = basis && stand?.art === art ? stand : null;
  const ok = bereit?.status === 'ok' ? bereit : null;
  const liste = useMemo(() => (ok ? wahlListe(art, ok.eigene, ok.aktiv) : []), [art, ok]);
  // gezeigt: die gewünschte, wenn es sie (noch) gibt, sonst die aktive
  const gezeigt = ok ? (istWaehlbar(art, wunsch, ok.eigene) ? wunsch : ok.aktiv) : null;
  const wahl = liste.find((v) => v.schluessel === gezeigt) ?? null;

  // Vorlage aus der Adresse (z. B. aus der Beleg-Maske) als gezeigte merken; ohne Wunsch bleibt es bei der aktiven
  useEffect(() => {
    if (gezeigt && wunsch === gezeigt) speichereGezeigtesDesign(speicher(), art, gezeigt);
  }, [art, gezeigt, wunsch]);

  const adresse = (n: { art?: Belegart; design?: string | null }) =>
    setParams(
      (p) => {
        const x = new URLSearchParams(p);
        if (n.art) x.set('art', n.art);
        if (n.design) x.set('design', n.design);
        else if (n.design === null) x.delete('design');
        return x;
      },
      { replace: true },
    );
  // andere Art ⇒ deren zuletzt gezeigte (sonst aktive) Vorlage
  const artWaehlen = (v: Belegart) => {
    setUebernommen(null);
    setWechsel((n) => n + 1);
    adresse({ art: v, design: null });
  };
  const zeigen = (s: string) => {
    speichereGezeigtesDesign(speicher(), art, s);
    setUebernommen(null);
    setWechsel((n) => n + 1);
    adresse({ design: s });
  };
  const designWaehlen = (s: string) => {
    if (s !== gezeigt) zeigen(s);
  };
  /** aus dem Hinweis nach dem Umstieg: eine übernommene Vorlage zeigen (auch einer anderen Art) */
  const umstiegZeigen = (v: UmstiegVorlage) => {
    const s = eigenSchluessel(v.id);
    speichereGezeigtesDesign(speicher(), v.art, s);
    setUebernommen(null);
    setWechsel((n) => n + 1);
    adresse({ art: v.art, design: s });
  };
  const umstiegWeg = () => {
    setUmstieg([]);
    const t = useUi.getState().toasts.find((x) => x.key === UMSTIEG_TOAST);
    if (t) useUi.getState().dismissToast(t.id);
    if (!datenbankVerfuegbar()) return;
    merkeSchreiben(umstiegHinweisGesehen()).catch((e: unknown) =>
      useUi.getState().showToast({ text: `Hinweis nicht gespeichert: ${fehlerText(e)}`, icon: 'warn' }),
    );
  };

  /** Stand der Seite ändern (eigene Vorlage neu/geändert, aktive), ohne neu zu lesen. */
  const standSetzen = (f: (st: Extract<Stand, { status: 'ok' }>) => Partial<Extract<Stand, { status: 'ok' }>>) =>
    setStand((st) => (st?.status === 'ok' && st.art === art ? { ...st, ...f(st) } : st));
  const eigeneSetzen = (v: EigeneVorlage) =>
    standSetzen((st) => ({ eigene: st.eigene.some((x) => x.id === v.id) ? st.eigene.map((x) => (x.id === v.id ? v : x)) : [...st.eigene, v] }));

  /** Erste Änderung an einem Design: eigene Vorlage angelegt (und, wenn das Design aktiv war, gleich aktiv). */
  const kopieAngelegt = (v: EigeneVorlage, vonKey: string, aktiviert: boolean) => {
    const s = eigenSchluessel(v.id);
    setUebernommen({ zu: s, key: vonKey });
    standSetzen((st) => ({ eigene: [...st.eigene.filter((x) => x.id !== v.id), v], ...(aktiviert ? { aktiv: s } : {}) }));
    speichereGezeigtesDesign(speicher(), art, s);
    adresse({ design: s });
  };

  const verwenden = () => {
    if (!wahl || !ok) return;
    const w = wahl;
    setLaeuft(true);
    merkeSchreiben(speichereAktiveVorlage(art, w.schluessel)).then(
      () => {
        setLaeuft(false);
        standSetzen(() => ({ aktiv: w.schluessel }));
        useUi.getState().toast(`Neue ${MEHRZAHL[art]} verwenden jetzt „${w.name}“`);
      },
      (e: unknown) => {
        setLaeuft(false);
        useUi.getState().showToast({ text: `Vorlage nicht übernommen: ${fehlerText(e)}`, icon: 'warn', sticky: true });
      },
    );
  };

  const anlegen = (name: string) => {
    if (!wahl) return Promise.resolve(false);
    setLaeuft(true);
    return merkeSchreiben(vorlageAnlegen(art, aktuelleVorlage.current ?? wahl.vorlage, { name })).then(
      (v) => {
        setLaeuft(false);
        eigeneSetzen(v);
        zeigen(eigenSchluessel(v.id));
        useUi.getState().toast(`Vorlage „${v.name}“ angelegt – Änderungen speichern sich automatisch`);
        return true;
      },
      (e: unknown) => {
        setLaeuft(false);
        useUi.getState().showToast({ text: `Vorlage nicht angelegt: ${fehlerText(e)}`, icon: 'warn', sticky: true });
        return false;
      },
    );
  };

  const umbenennen = (name: string) => {
    if (wahl?.id == null) return Promise.resolve(false);
    setLaeuft(true);
    return merkeSchreiben(vorlageUmbenennen(wahl.id, name)).then(
      (v) => {
        setLaeuft(false);
        eigeneSetzen(v);
        useUi.getState().toast(`Vorlage heißt jetzt „${v.name}“`);
        return true;
      },
      (e: unknown) => {
        setLaeuft(false);
        useUi.getState().showToast({ text: `Nicht umbenannt: ${fehlerText(e)}`, icon: 'warn', sticky: true });
        return false;
      },
    );
  };

  const entfernen = () => {
    if (wahl?.id == null) return;
    const { id, design, name } = wahl;
    // zuerst wegschalten: der Editor schreibt dabei ausstehende Änderungen
    zeigen(design);
    merkeSchreiben(vorlageEntfernen(id)).then(
      ({ vorlage, warAktiv }) => {
        standSetzen(() => ({ ...(warAktiv ? { aktiv: designSchluessel(art, vorlage.basis) } : {}) }));
        eigeneSetzen(vorlage);
        useUi.getState().showToast({
          key: RUECKGAENGIG,
          text: `Vorlage „${name}“ entfernt${warAktiv ? ` – neue ${MEHRZAHL[art]} nehmen wieder „${designName(art, vorlage.basis)}“` : ''}`,
          actions: [
            {
              label: 'Rückgängig',
              run: () => {
                rueckgaengigWeg();
                merkeSchreiben(vorlageWiederherstellen(id, warAktiv)).then(
                  (v) => {
                    eigeneSetzen(v);
                    if (warAktiv) standSetzen(() => ({ aktiv: eigenSchluessel(id) }));
                    zeigen(eigenSchluessel(id));
                  },
                  (e: unknown) => useUi.getState().showToast({ text: `Nicht wiederhergestellt: ${fehlerText(e)}`, icon: 'warn', sticky: true }),
                );
              },
            },
          ],
        });
      },
      (e: unknown) => {
        zeigen(eigenSchluessel(id));
        useUi.getState().showToast({ text: `Vorlage nicht entfernt: ${fehlerText(e)}`, icon: 'warn', sticky: true });
      },
    );
  };

  /** „Damit ausstellen“: wie Belege › Neu, mit der gezeigten Vorlage vorgewählt. Ausstehende Änderungen werden vorher
   *  geschrieben. */
  const ausstellen = async () => {
    if (!wahl || !datenbankVerfuegbar()) return;
    let v: { id: number | null; design: string } = { id: wahl.id, design: wahl.design };
    setLaeuft(true);
    try {
      v = (await fertigmachen.current?.()) ?? v;
    } finally {
      setLaeuft(false);
    }
    if (art === 'quittung' || art === 'rechnung') erfassen({ typ: 'einnahme', beleg: art, vorlage: v });
    else navigate(`/belege/neu?${new URLSearchParams({ art, vorlage: v.id != null ? eigenSchluessel(v.id) : v.design }).toString()}`);
  };
  const AusstellIcon = ART_SYMBOL[art];

  // Schlüssel des Editors: neu bei jedem Wechsel; nach dem automatischen Anlegen einer Kopie derselbe wie vorher
  const editorKey = uebernommen && uebernommen.zu === gezeigt ? uebernommen.key : `${art}-${gezeigt ?? ''}-${wechsel}`;

  return (
    <div className="page vl-page">
      <PageHead
        icon={Blocks}
        title="Vorlagen"
        sub="So sehen deine Belege aus. Design wählen, Abschnitte ein- und ausschalten, sortieren und Texte ändern."
        back={{ to: '/belege', label: 'Belege' }}
        actions={
          <>
            <Seg className="tabs" options={ART_OPTIONEN} value={art} onChange={artWaehlen} ariaLabel="Belegart der Vorlage" />
            <button
              type="button"
              className="btn-primary sm"
              disabled={!datenbankVerfuegbar() || !wahl || laeuft}
              title={datenbankVerfuegbar() ? `${AUSSTELLEN_LABEL[art]} mit der Vorlage „${wahl?.name ?? '…'}“` : 'Nur in der Mac-App'}
              onClick={() => void ausstellen()}
            >
              <AusstellIcon />
              {AUSSTELLEN_LABEL[art]}
            </button>
          </>
        }
      />
      {umstieg.length ? <UmstiegHinweis liste={umstieg} zeigen={umstiegZeigen} weg={umstiegWeg} /> : null}
      {!basis || !bereit || !letzte ? (
        <Skelett />
      ) : bereit.status === 'fehler' ? (
        <Ladeansicht
          zustand={{ status: 'fehler', fehler: bereit.fehler }}
          icon={Blocks}
          was="Die Vorlagen"
          erneut={() => {
            setStand(null);
            setVersuch((n) => n + 1);
          }}
        />
      ) : (
        wahl &&
        ok && (
          <>
            <VorlagenLeiste
              art={art}
              liste={liste}
              wahl={wahl}
              aktiv={ok.aktiv}
              vergeben={(ohneId) => vergebeneNamen(art, ok.eigene, ohneId)}
              waehlen={designWaehlen}
              verwenden={verwenden}
              anlegen={anlegen}
              umbenennen={umbenennen}
              entfernen={entfernen}
              laeuft={laeuft}
            />
            <Editor
              key={editorKey}
              art={art}
              wahl={wahl}
              aktiv={ok.aktiv === wahl.schluessel}
              basis={basis}
              letzter={letzte[art]}
              aktuell={aktuelleVorlage}
              angelegt={(v, aktiviert) => kopieAngelegt(v, editorKey, aktiviert)}
              gespeichert={eigeneSetzen}
              designZeigen={designWaehlen}
              naechsteNummer={naechste[art] ?? null}
              nummernAuto={nummernAuto}
              fertigmachen={fertigmachen}
              firmaOeffnen={() => setSchublade('firma')}
              nummerOeffnen={() => setSchublade('nummer')}
            />
          </>
        )
      )}
      {createPortal(
        <>
          <Drawer
            open={schublade === 'firma'}
            onClose={schubladeZu}
            title="Firmendaten"
            sub="Gelten für alle Vorlagen und neuen Belege – ausgestellte behalten ihren Stand"
            icon={Building2}
            width={720}
          >
            <FirmaBearbeiten schublade onGespeichert={firmaGespeichert} />
          </Drawer>
          <Drawer
            open={schublade === 'nummer'}
            onClose={schubladeZu}
            title={`Nummernformat: ${NUMMER_NAMEN[art]}`}
            sub="Dieselbe Einstellung wie unter Einstellungen › Nummernkreise"
            icon={Hash}
            width={640}
          >
            <NummernkreisEinzeln id={art} onGeaendert={() => setNkStand((n) => n + 1)} />
          </Drawer>
        </>,
        document.body,
      )}
    </div>
  );
}

/* ================= Hinweis nach dem Umstieg ================= */

function UmstiegHinweis({ liste, zeigen, weg }: { liste: readonly UmstiegVorlage[]; zeigen: (v: UmstiegVorlage) => void; weg: () => void }) {
  return (
    <div className="set-note vl-umstieg reveal" style={reveal(1)} role="status">
      <Info />
      <span>
        <b>{UMSTIEG_TEXT}</b> Übernommen:{' '}
        {liste.map((v, i) => (
          <span key={v.id}>
            {i ? ', ' : ''}
            <button type="button" className="link vl-umstieg-link" onClick={() => zeigen(v)}>
              {v.name} ({ARTEN[v.art].label})
            </button>
          </span>
        ))}
        . Der Hinweis verschwindet, sobald jede einmal gespeichert ist.
      </span>
      <button type="button" className="btn subtle vl-design-btn" onClick={weg}>
        <Check />
        Verstanden
      </button>
    </div>
  );
}

/* ================= Leiste: Designs und eigene Vorlagen der Art ================= */

interface LeisteProps {
  art: Belegart;
  liste: readonly VorlagenWahl[];
  wahl: VorlagenWahl;
  aktiv: string;
  /** vergebene Namen der Art (ohne die Vorlage mit `ohneId`) */
  vergeben: (ohneId?: number) => string[];
  waehlen: (schluessel: string) => void;
  verwenden: () => void;
  anlegen: (name: string) => Promise<boolean>;
  umbenennen: (name: string) => Promise<boolean>;
  entfernen: () => void;
  laeuft: boolean;
}

function VorlagenLeiste({ art, liste, wahl, aktiv, vergeben, waehlen, verwenden, anlegen, umbenennen, entfernen, laeuft }: LeisteProps) {
  const mitDb = datenbankVerfuegbar();
  const [eingabe, setEingabe] = useState<NamensEingabe | null>(null);
  const eigen = wahl.id != null;
  const aktivName = liste.find((v) => v.schluessel === aktiv)?.name ?? '';
  const fehler = eingabe?.gezeigt ? namePruefen(eingabe.wert, vergeben(eingabe.modus === 'umbenennen' ? (wahl.id ?? undefined) : undefined)) : null;
  const nurMac = 'Nur in der Mac-App';

  const oeffnen = (modus: NamensEingabe['modus']) => setEingabe({ modus, wert: modus === 'umbenennen' ? wahl.name : '', gezeigt: false });
  const absenden = () => {
    if (!eingabe) return;
    const f = namePruefen(eingabe.wert, vergeben(eingabe.modus === 'umbenennen' ? (wahl.id ?? undefined) : undefined));
    if (f) return setEingabe({ ...eingabe, gezeigt: true });
    if (eingabe.modus === 'umbenennen' && nameBereinigen(eingabe.wert) === wahl.name) return setEingabe(null);
    void (eingabe.modus === 'neu' ? anlegen(eingabe.wert) : umbenennen(eingabe.wert)).then((fertig) => {
      if (fertig) setEingabe(null);
    });
  };

  return (
    <div className="vl-designs reveal" style={reveal(1)}>
      <span className="vl-quelle-l">Vorlage</span>
      <select className="select vl-wahl" aria-label="Vorlage" value={wahl.schluessel} onChange={(e) => waehlen(e.target.value)}>
        {liste
          .filter((v) => !v.archiviert)
          .map((v) => (
            <option key={v.schluessel} value={v.schluessel}>
              {v.name}
              {v.id != null ? ' (eigene)' : ''}
            </option>
          ))}
      </select>
      <div className="vl-design-tools">
        <button
          type="button"
          className="btn subtle vl-design-btn"
          disabled={!mitDb || laeuft}
          title={mitDb ? `Neue eigene Vorlage mit dem Stand von „${wahl.name}“ anlegen` : nurMac}
          onClick={() => oeffnen('neu')}
        >
          <Plus />
          Neue Vorlage …
        </button>
        {eigen && (
          <>
            <button type="button" className="icon-btn sm" title="Umbenennen" aria-label={`„${wahl.name}“ umbenennen`} disabled={laeuft} onClick={() => oeffnen('umbenennen')}>
              <Pencil />
            </button>
            <button
              type="button"
              className="icon-btn sm"
              title="Entfernen (mit Rückgängig) – Belege, die sie nutzen, bleiben, wie sie sind"
              aria-label={`„${wahl.name}“ entfernen`}
              disabled={laeuft}
              onClick={entfernen}
            >
              <Trash2 />
            </button>
          </>
        )}
      </div>
      {eingabe && (
        <form
          className="vl-name"
          onSubmit={(e) => {
            e.preventDefault();
            absenden();
          }}
        >
          <label htmlFor="vl-name">{eingabe.modus === 'neu' ? 'Name der neuen Vorlage' : 'Neuer Name'}</label>
          <input
            id="vl-name"
            className={`input sm${fehler ? ' invalid' : ''}`}
            value={eingabe.wert}
            maxLength={NAME_MAX + 10}
            placeholder={eingabe.modus === 'neu' ? `z. B. ${ARTEN[art].label} Garten` : undefined}
            autoFocus
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setEingabe({ ...eingabe, wert: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEingabe(null);
            }}
            aria-invalid={!!fehler}
            aria-describedby={fehler ? 'vl-name-fehler' : undefined}
          />
          <button type="submit" className="btn primary vl-design-btn" disabled={laeuft}>
            {laeuft ? <LoaderCircle className="ic spin" /> : <Check />}
            {eingabe.modus === 'neu' ? 'Anlegen' : 'Speichern'}
          </button>
          <button type="button" className="btn ghost vl-design-btn" onClick={() => setEingabe(null)}>
            Abbrechen
          </button>
          {fehler && (
            <small id="vl-name-fehler" className="vl-name-fehler" role="alert">
              {fehler}
            </small>
          )}
        </form>
      )}
      <div className="vl-design-info">
        {wahl.aktiv ? (
          <span className="vl-design-aktiv">
            <CircleCheck />
            Neue {MEHRZAHL[art]} verwenden diese Vorlage
          </span>
        ) : (
          <span className="vl-design-aktiv">
            Neue {MEHRZAHL[art]} verwenden „{aktivName}“ ·
            <button
              type="button"
              className="btn subtle vl-design-btn"
              disabled={laeuft || !mitDb}
              title={mitDb ? `Neue ${MEHRZAHL[art]} mit „${wahl.name}“ ausstellen – bestehende Belege bleiben, wie sie sind` : nurMac}
              onClick={verwenden}
            >
              {laeuft ? <LoaderCircle className="ic spin" /> : <Check />}
              Diese verwenden
            </button>
          </span>
        )}
      </div>
    </div>
  );
}

function Skelett() {
  return (
    <div className="vl-layout" aria-busy="true" aria-label="Wird geladen">
      <div className="stack">
        <div className="sk vl-sk-liste reveal" style={reveal(1)} />
        <div className="sk vl-sk-feld reveal" style={reveal(2)} />
      </div>
      <div className="sk vl-sk-blatt reveal" style={reveal(2)} />
    </div>
  );
}

/* ================= Speichern: entprellt, beim Verlassen sofort ================= */

/**
 * `ziel` = ID der eigenen Vorlage, in die gespeichert wird (Promise, solange sie bei der ersten Änderung an einem Design
 * noch angelegt wird; null = es gibt keine, dann wird nichts geschrieben). `gespeichert` meldet den neuen Stand.
 */
function useAutosave(ziel: RefObject<Promise<number> | null>, gespeichert: (v: EigeneVorlage) => void) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const offen = useRef<BelegVorlage | null>(null);
  const melden = useRef(gespeichert);
  useEffect(() => {
    melden.current = gespeichert;
  });

  /** Ausstehende Änderung jetzt schreiben (Seite/Vorlage verlassen, Zurücksetzen). Ohne Datenbank: nichts. */
  const jetzt = useMemo(
    () => () => {
      clearTimeout(timer.current);
      const v = offen.current;
      offen.current = null;
      const z = ziel.current;
      if (!v || !z || !datenbankVerfuegbar()) return;
      merkeSchreiben(z.then((id) => speichereVorlageAbschnitte(id, v))).then(
        (e) => melden.current(e),
        (e: unknown) => {
          useUi.getState().showToast({ text: `Vorlage nicht gespeichert: ${fehlerText(e)}`, icon: 'warn', sticky: true });
        },
      );
    },
    [ziel],
  );

  useEffect(() => () => jetzt(), [jetzt]);

  return {
    jetzt,
    vormerken: (v: BelegVorlage) => {
      offen.current = v;
      clearTimeout(timer.current);
      timer.current = setTimeout(jetzt, SPEICHERN_MS);
    },
    sofort: (v: BelegVorlage) => {
      offen.current = v;
      jetzt();
    },
  };
}

const rueckgaengigWeg = () => {
  const ui = useUi.getState();
  const t = ui.toasts.find((x) => x.key === RUECKGAENGIG);
  if (t) ui.dismissToast(t.id);
};

/* ================= Editor einer Vorlage ================= */

type PdfLauf = { status: 'laeuft' } | { status: 'fehler'; meldung: string } | null;
/** Geladener echter Beleg (Dokument ohne Nummer) */
type Echt = { id: number; doc: BelegDokument };

interface EditorProps {
  art: Belegart;
  /** gezeigte Vorlage (Design oder eigene) */
  wahl: VorlagenWahl;
  /** ist die aktive der Art (dann wird eine automatisch angelegte Kopie gleich aktiv) */
  aktiv: boolean;
  basis: Basis;
  letzter: BelegZeile | null;
  /** neuester Stand für die Seite („Neue Vorlage“) */
  aktuell: RefObject<BelegVorlage | null>;
  /** erste Änderung an einem Design hat eine eigene Vorlage angelegt */
  angelegt: (v: EigeneVorlage, aktiviert: boolean) => void;
  /** eigene Vorlage gespeichert */
  gespeichert: (v: EigeneVorlage) => void;
  /** Galerie bei einem mitgelieferten Design: das andere Design zeigen */
  designZeigen: (schluessel: string) => void;
  /** nächste Nummer der Art (null = unbekannt, z. B. ohne Datenbank) */
  naechsteNummer: string | null;
  /** „Belegnummern automatisch vergeben“ – sonst ist `naechsteNummer` nur der Vorschlag */
  nummernAuto: boolean;
  /** für „Damit ausstellen“: ausstehende Änderungen schreiben, dann die Vorlage nennen (eigene id bzw. Design) */
  fertigmachen: RefObject<(() => Promise<{ id: number | null; design: string }>) | null>;
  firmaOeffnen: () => void;
  nummerOeffnen: () => void;
}

function Editor({
  art,
  wahl,
  aktiv,
  basis,
  letzter,
  aktuell: seiteAktuell,
  angelegt,
  gespeichert: seiteGespeichert,
  designZeigen,
  naechsteNummer,
  nummernAuto,
  fertigmachen,
  firmaOeffnen,
  nummerOeffnen,
}: EditorProps) {
  const accent = useUi((s) => akzentPapier(s.settings));
  const showToast = useUi((s) => s.showToast);
  const mitDb = datenbankVerfuegbar();
  const [vorlage, setVorlage] = useState<BelegVorlage>(() => structuredClone(wahl.vorlage));
  /** eigene Vorlage, in die gespeichert wird (Promise, solange sie angelegt wird); null = gezeigt wird ein Design */
  const ziel = useRef<Promise<number> | null>(wahl.id != null ? Promise.resolve(wahl.id) : null);
  /** Design gezeigt und schon geändert (ohne Datenbank: nur auf dieser Seite) */
  const [geaendert, setGeaendert] = useState(false);
  /** aufgeklappter Abschnitt; -1 = keiner */
  const [sel, setSel] = useState(-1);
  /** Ziehen am Griff: Abschnitt `von` an die Einfügestelle `stelle` */
  const [zug, setZug] = useState<{ von: number; stelle: number } | null>(null);
  const [gespeichert, setGespeichert] = useState(0);
  const [pdf, setPdf] = useState<PdfLauf>(null);
  const [quelle, setQuelle] = useState<Vorschauquelle>(() => ladeQuellen(speicher())[art]);
  const [echt, setEcht] = useState<Echt | null>(null);
  const listeRef = useRef<HTMLUListElement>(null);
  const lebt = useRef(false);
  /** neuester Stand (schnelles Tippen, „Rückgängig“ aus dem Toast) */
  const aktuell = useRef(vorlage);
  useEffect(() => {
    aktuell.current = vorlage;
    seiteAktuell.current = vorlage;
  });

  const { jetzt, vormerken, sofort } = useAutosave(ziel, (v) => {
    setGespeichert((n) => n + 1);
    seiteGespeichert(v);
  });

  // „Damit ausstellen“: ausstehende Änderung sofort schreiben, auf alle Schreibaufträge warten
  useEffect(() => {
    fertigmachen.current = async () => {
      jetzt();
      await schreibt;
      let id = wahl.id;
      if (ziel.current) {
        try {
          id = await ziel.current;
        } catch {
          /* Kopie nicht angelegt: dann das Design */
        }
      }
      return { id, design: aktuell.current.design };
    };
    return () => {
      fertigmachen.current = null;
    };
  });

  useEffect(() => {
    lebt.current = true;
    return () => {
      lebt.current = false;
      rueckgaengigWeg();
    };
  }, []);

  const logo = useFirmenlogo((s) => s.name);
  const mitBeleg = quelle === 'beleg' && letzter != null;
  const blanko = quelle === 'blanko';
  const quellen = [QUELLE_BLANKO, QUELLE_BEISPIEL, ...(letzter ? [QUELLE_BELEG] : [])];
  const belegId = mitBeleg ? letzter.id : null;

  // Letzten Beleg lesen wie die Beleg-Maske (nichts wird geschrieben); weg oder Fehler ⇒ zurück zu den Beispieldaten
  useEffect(() => {
    if (belegId == null) return;
    let weg = false;
    const zurueck = (text: string) => {
      if (weg) return;
      setEcht(null);
      setQuelle('beispiel');
      useUi.getState().showToast({ text, icon: 'warn' });
    };
    ladeVorschauBeleg(belegId, { firma: basis.firma, ustModus: basis.ust, logo: '', heute: heute() }).then(
      (d) => {
        if (weg) return;
        if (d) setEcht({ id: belegId, doc: d });
        else zurueck('Der letzte Beleg ist nicht mehr da – Vorschau mit Beispieldaten');
      },
      (e: unknown) => zurueck(`Beleg nicht geladen: ${fehlerText(e)} – Vorschau mit Beispieldaten`),
    );
    return () => {
      weg = true;
    };
  }, [belegId, basis]);

  const echtDoc = belegId != null && echt?.id === belegId ? echt.doc : null;
  const laedt = belegId != null && !echtDoc;
  // aktuelles Firmenlogo auch beim echten Beleg: gezeigt wird, wie die Vorlage heute aussieht
  const doc = useMemo(
    () => ({
      ...(echtDoc ?? (blanko ? blankobeleg(art, basis.firma, basis.ust) : beispielbeleg(art, basis.firma, basis.ust, heute()))),
      logo: logo || null,
    }),
    [echtDoc, blanko, art, basis, logo],
  );
  // Pflichtangaben-Check mit dem, was das Design mit diesen Abschnitten druckt (wie in der Beleg-Maske)
  const pflicht = useMemo(() => pflichtCheck(doc, bausteineFuer(doc, druckBausteine(art, vorlage)).filter((b) => istBausteinTyp(b.typ))), [doc, art, vorlage]);
  const pflichtFehlt = pflicht.filter((p) => !p.ok).length;
  const eigeneFirma = basis.firma !== BEISPIEL_FIRMA;

  const quelleWaehlen = (q: Vorschauquelle) => {
    setQuelle(q);
    speichereQuelle(speicher(), art, q);
  };

  /** Erste Änderung an einem Design: gleich eine eigene Vorlage mit diesem Stand anlegen (und, wenn das Design aktiv
   *  ist, aktiv setzen). Weitere Änderungen warten, bis sie da ist. */
  const kopieAnlegen = (v: BelegVorlage) => {
    const auftrag = merkeSchreiben(vorlageAnlegen(art, v, { aktivieren: aktiv }));
    ziel.current = auftrag.then((x) => x.id);
    auftrag.then(
      (x) => {
        setGespeichert((n) => n + 1);
        angelegt(x, aktiv);
      },
      (e: unknown) => {
        ziel.current = null; // nächste Änderung versucht es erneut
        showToast({ text: `Eigene Vorlage nicht angelegt: ${fehlerText(e)}`, icon: 'warn', sticky: true });
      },
    );
  };

  /** Jede Änderung: Stand setzen, beim ersten Mal an einem Design eine eigene Vorlage anlegen, entprellt speichern. */
  const aendern = (v: BelegVorlage, auswahl?: number) => {
    if (v === aktuell.current) return;
    aktuell.current = v;
    setVorlage(v);
    if (auswahl !== undefined) setSel(auswahl);
    if (wahl.id == null && !geaendert) {
      setGeaendert(true);
      if (mitDb && !ziel.current) {
        kopieAnlegen(v);
        return;
      }
    }
    vormerken(v);
  };

  const neu = (f: (v: BelegVorlage) => BelegVorlage) => aendern(f(aktuell.current));

  const designKlick = (d: string) => {
    if (d === vorlage.design) return;
    // mitgeliefertes Design: das andere zeigen; eigene Vorlage: ihr Design wechseln (Abschnitte bleiben)
    if (wahl.id == null && !geaendert) designZeigen(d);
    else neu((v) => designWechseln(art, v, d));
  };

  const gestaltung = (teil: Partial<VorlagenGestaltung>) => neu((v) => gestaltungSetzen(art, v, teil));

  const griffFokus = (i: number) => {
    requestAnimationFrame(() => listeRef.current?.querySelector<HTMLElement>(`li[data-i="${i}"] .vl-grip`)?.focus());
  };
  const verschieben = (i: number, richtung: -1 | 1, fokus: boolean) => {
    const r = schieben(aktuell.current, i, richtung);
    if (r.vorlage === aktuell.current) return;
    aendern(r.vorlage, sel === i ? r.index : sel === r.index ? i : sel);
    if (fokus) griffFokus(r.index);
  };
  const griffTaste = (e: KeyboardEvent<HTMLElement>, i: number) => {
    const richtung = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0;
    if (!richtung) return;
    e.preventDefault();
    verschieben(i, richtung, true);
  };

  /* Ziehen mit Zeiger-Ereignissen (nicht HTML5-DnD: die Mac-App fängt Datei-Drops am Fenster ab) */
  const griffRunter = (e: PointerEvent<HTMLElement>, i: number) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setZug({ von: i, stelle: i });
  };
  const griffZiehen = (e: PointerEvent<HTMLElement>) => {
    const lis = listeRef.current?.querySelectorAll<HTMLElement>('li[data-i]');
    if (!zug || !lis) return;
    const mitten = Array.from(lis, (li) => {
      const r = li.getBoundingClientRect();
      return r.top + r.height / 2;
    });
    const stelle = stelleAusMitten(mitten, e.clientY);
    if (stelle !== zug.stelle) setZug({ von: zug.von, stelle });
  };
  const griffLos = () => {
    if (!zug) return;
    setZug(null);
    if (!ziehenAendert(zug.von, zug.stelle)) return;
    const geoeffnet = sel >= 0 ? aktuell.current.abschnitte[sel] : null;
    const r = ziehen(aktuell.current, zug.von, zug.stelle);
    aendern(r.vorlage, geoeffnet ? r.vorlage.abschnitte.indexOf(geoeffnet) : -1);
  };

  const freitextNeu = () => {
    const r = freitextHinzufuegen(art, aktuell.current, sel >= 0 ? sel : null);
    if (!r) return;
    aendern(r.vorlage, r.index);
    requestAnimationFrame(() => listeRef.current?.querySelector<HTMLElement>(`li[data-i="${r.index}"]`)?.scrollIntoView({ block: 'nearest' }));
  };

  const freitextWeg = (i: number) => {
    const r = freitextEntfernen(aktuell.current, i);
    const weg = r.weg;
    if (!weg) return;
    aendern(r.vorlage, -1);
    showToast({
      key: RUECKGAENGIG,
      text: 'Freitext entfernt',
      actions: [
        {
          label: 'Rückgängig',
          run: () => {
            rueckgaengigWeg();
            if (!lebt.current) return;
            const z = wiederEinfuegen(aktuell.current, i, weg);
            aendern(z.vorlage, z.index);
          },
        },
      ],
    });
  };

  /** Eigene Vorlage: Abschnitte wieder wie im Design (Gestaltung bleibt; mit Rückgängig). */
  const zuruecksetzenKlick = () => {
    const vorher = aktuell.current;
    aendern(zuruecksetzen(art, vorher), -1);
    jetzt();
    showToast({
      key: RUECKGAENGIG,
      text: `Abschnitte wie im Design „${designName(art, vorher.design)}“`,
      actions: [
        {
          label: 'Rückgängig',
          run: () => {
            rueckgaengigWeg();
            if (!lebt.current) return;
            aendern(vorher, -1);
            sofort(vorher);
          },
        },
      ],
    });
  };

  const pdfErzeugen = async () => {
    setPdf({ status: 'laeuft' });
    const name = blanko ? `Kladdy-Blanko-${ARTEN[art].label}.pdf` : `Kladdy-Vorlage-${ARTEN[art].label}.pdf`;
    try {
      await entwurfOeffnenAls(doc, aktuell.current, accent, name);
      setPdf(null);
      useUi.getState().toast('PDF erzeugt und in der Vorschau-App geöffnet');
    } catch (e) {
      setPdf({ status: 'fehler', meldung: fehlerText(e) });
    }
  };

  const zielStelle = zug && ziehenAendert(zug.von, zug.stelle) ? zug.stelle : null;
  const pdfLaeuft = pdf?.status === 'laeuft';
  const nativ = inTauri();
  const n = vorlage.abschnitte.length;

  return (
    <div className="vl-layout">
      <div className="stack">
        <DesignKarte
          art={art}
          vorlage={vorlage}
          eigen={wahl.id != null || geaendert}
          accent={accent}
          firma={basis.firma}
          ust={basis.ust}
          logoName={logo}
          designKlick={designKlick}
          gestaltung={gestaltung}
          firmaOeffnen={firmaOeffnen}
        />
        <section className="card reveal" style={reveal(2)}>
          <div className="card-head">
            <div>
              <div className="card-title">
                <Blocks />
                Abschnitte
              </div>
              <div className="card-sub">
                {wahl.id != null ? (
                  <span className="vl-stand">
                    <span className="vl-stand-chip eigen">
                      <Check />
                      Eigene Vorlage „{wahl.name}“ · gespeichert
                    </span>
                    {gespeichert > 0 && (
                      <span key={gespeichert} className="vl-saved">
                        gerade eben
                      </span>
                    )}
                  </span>
                ) : geaendert && !mitDb ? (
                  `${wahl.name} · geändert, nur auf dieser Seite`
                ) : (
                  <span className="vl-stand">
                    <span className="vl-stand-chip">
                      <Package />
                      Mitgelieferte Vorlage
                    </span>
                    <span>Kladdy speichert sofort – deine erste Änderung wird „Meine {ARTEN[art].label}“, die mitgelieferte bleibt.</span>
                  </span>
                )}
                {pflicht.length ? (
                  <span className={`vl-pflicht-stand${pflichtFehlt ? ' bad' : ''}`}>
                    {pflichtFehlt ? <TriangleAlert /> : <CircleCheck />}
                    {pflichtFehlt ? `${pflichtFehlt} Pflichtangabe${pflichtFehlt === 1 ? '' : 'n'} fehlt – Einzelheiten unten` : 'Pflichtangaben vollständig'}
                  </span>
                ) : null}
              </div>
            </div>
            {wahl.id != null && (
              <button
                type="button"
                className="btn subtle vl-reset"
                title={`Abschnitte wieder wie im Design „${designName(art, vorlage.design)}“ – Logo, Farbe und Fußzeile bleiben (mit Rückgängig)`}
                onClick={zuruecksetzenKlick}
              >
                <RotateCcw />
                Zurücksetzen
              </button>
            )}
          </div>
          {!mitDb && <p className="hint vl-ohne-db">Im Browser-Vorschaumodus wird nichts gespeichert – das geht nur in der Mac-App.</p>}
          <ul className={`vl-abschnitte${zug ? ' zieht' : ''}`} ref={listeRef}>
            {vorlage.abschnitte.map((a, i) => {
              const info = ABSCHNITTE[a.typ];
              const name = abschnittName(vorlage, i);
              const sperre = sperrGrund(art, a.typ);
              const offen = i === sel && !zug;
              const klasse = [
                'vl-ab',
                offen && 'on',
                !a.an && 'aus',
                zug?.von === i && 'dragging',
                zielStelle === i && 'drop-before',
                zielStelle === n && i === n - 1 && 'drop-after',
              ]
                .filter(Boolean)
                .join(' ');
              return (
                <li key={i} data-i={i} className={klasse}>
                  <div className="vl-ab-zeile">
                    <span
                      className="vl-grip"
                      role="button"
                      tabIndex={0}
                      aria-label={`„${name}“ verschieben (Pfeiltasten)`}
                      title="Ziehen oder mit ↑/↓ verschieben"
                      onPointerDown={(e) => griffRunter(e, i)}
                      onPointerMove={griffZiehen}
                      onPointerUp={griffLos}
                      onPointerCancel={() => setZug(null)}
                      onKeyDown={(e) => griffTaste(e, i)}
                    >
                      <GripVertical />
                    </span>
                    <button
                      type="button"
                      className="vl-ab-meta"
                      aria-expanded={offen}
                      aria-controls={`vl-ab-${i}`}
                      onClick={() => setSel((s) => (s === i ? -1 : i))}
                    >
                      <b>{name}</b>
                      <small>
                        <Kurzinfo text={abschnittKurz(a)} />
                      </small>
                    </button>
                    <span className="vl-ab-tools">
                      <button type="button" className="icon-btn sm" title="Nach oben" aria-label={`„${name}“ nach oben`} disabled={i === 0} onClick={() => verschieben(i, -1, false)}>
                        <ArrowUp />
                      </button>
                      <button type="button" className="icon-btn sm" title="Nach unten" aria-label={`„${name}“ nach unten`} disabled={i === n - 1} onClick={() => verschieben(i, 1, false)}>
                        <ArrowDown />
                      </button>
                    </span>
                    {sperre ? (
                      <span className="vl-schloss" title={sperre} aria-label={`${name}: immer gedruckt. ${sperre}`} role="img">
                        <Lock />
                      </span>
                    ) : (
                      <Switch checked={a.an} onChange={(an) => neu((v) => schalten(art, v, i, an))} label={`„${name}“ drucken`} />
                    )}
                    <ChevronDown className="ic vl-ab-pfeil" aria-hidden="true" />
                  </div>
                  {offen ? (
                    <div className="vl-ab-karte" id={`vl-ab-${i}`} role="group" aria-label={`Einstellungen: ${name}`}>
                      {sperre ? (
                        <p className="vl-pflicht-hinweis">
                          <Lock />
                          <span>{sperre} Der Abschnitt wird immer gedruckt; verschieben geht.</span>
                        </p>
                      ) : null}
                      {info.text ? (
                        <TextFeld
                          key={`${i}-${a.typ}`}
                          id={`vl-text-${i}`}
                          label={a.typ === 'freitext' ? 'Text' : `Text: ${info.name}`}
                          wert={a.text ?? ''}
                          mehrzeilig={a.typ !== 'betreff'}
                          setze={(t) => neu((v) => textSetzen(v, i, t))}
                          autoFokus={a.typ === 'freitext' && !a.text}
                        />
                      ) : (
                        <p className="hint">{info.beschreibung}. Die Werte kommen aus dem Beleg und den Firmendaten.</p>
                      )}
                      {a.typ === 'zahlung' ? (
                        <div className="toggle-row">
                          <span>
                            GiroCode drucken
                            <small className="vl-ab-klein">QR-Code für die Banking-App, nur auf offenen Rechnungen mit IBAN</small>
                          </span>
                          <Switch checked={a.girocode !== false} onChange={(an) => neu((v) => girocodeSetzen(v, i, an))} label="GiroCode drucken" />
                        </div>
                      ) : null}
                      {a.typ === 'freitext' ? (
                        <div className="vl-ab-aktionen">
                          <button type="button" className="btn subtle sm vl-del-btn" onClick={() => freitextWeg(i)}>
                            <X />
                            Freitext entfernen
                          </button>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <div className="vl-add">
            <button
              type="button"
              className="btn subtle"
              disabled={!freitextMoeglich(vorlage)}
              title={freitextMoeglich(vorlage) ? (sel >= 0 ? 'Kommt unter den aufgeklappten Abschnitt' : 'Kommt hinter den letzten gedruckten Abschnitt') : 'Mehr Freitexte gehen nicht'}
              onClick={freitextNeu}
            >
              <Plus />
              Freitext hinzufügen
            </button>
          </div>
          <p className="vl-legende">
            Angaben in ‹ › füllt Kladdy beim Ausstellen aus · <Lock className="ic vl-leg-ic" /> Pflicht, wird immer gedruckt. Kopf, Anschrift, Belegdaten und
            Fußzeile gehören zum Design.
          </p>
          <NummerHinweis art={art} naechste={naechsteNummer} auto={nummernAuto} oeffnen={nummerOeffnen} />
        </section>
        <PflichtKarte art={art} liste={pflicht} eigeneFirma={eigeneFirma} quelle={blanko ? 'blanko' : mitBeleg ? 'beleg' : 'beispiel'} />
      </div>

      <div className="vl-right reveal" style={reveal(2)}>
        <div className="vl-toolbar">
          {quellen.length > 1 && (
            <div className="vl-quelle">
              <span className="vl-quelle-l">Vorschau mit</span>
              <Seg options={quellen} value={blanko ? 'blanko' : mitBeleg ? 'beleg' : 'beispiel'} onChange={quelleWaehlen} ariaLabel="Daten der Vorschau" />
            </div>
          )}
          <span className="spacer" />
          <button type="button" className="btn ghost" title="Name, Anschrift, Steuernummer, Bankverbindung und Logo – gelten für alle Vorlagen" onClick={firmaOeffnen}>
            <Building2 />
            Firmendaten
          </button>
          {blanko ? null : mitBeleg ? (
            <span className="vl-doc" title="Gezeigt als Entwurf ohne Nummer mit dieser Vorlage – der Beleg selbst bleibt unverändert">
              {laedt ? <LoaderCircle className="ic spin" /> : <FileText />}
              {[nummerText(letzter.nummer, 'Entwurf'), letzter.kunde_name, istAusgestellt(letzter) && 'als Entwurf'].filter(Boolean).join(' · ')}
            </span>
          ) : null}
          {!laedt ? <TypstGross kompakt doc={doc} vorlage={vorlage} akzent={accent} titel={blanko ? 'Blanko in Lesegröße' : 'Vorlage in Lesegröße'} /> : null}
          <button
            type="button"
            className={blanko ? 'btn-primary sm' : 'btn ghost'}
            disabled={pdfLaeuft || laedt || !nativ}
            title={
              !nativ
                ? 'Nur in der Mac-App'
                : blanko
                  ? `Blanko-${ARTEN[art].label} als PDF setzen und öffnen (zum Ausfüllen von Hand, ohne Nummer, wird nicht abgelegt)`
                  : `Als PDF setzen und öffnen (${mitBeleg ? 'Entwurf ohne Nummer mit dem letzten Beleg' : 'mit Beispieldaten'}, wird nicht abgelegt)`
            }
            onClick={() => void pdfErzeugen()}
          >
            {pdfLaeuft ? <LoaderCircle className="ic spin" /> : <Printer />}
            {pdfLaeuft ? 'Setze PDF …' : blanko ? 'Blanko drucken' : 'Drucken / PDF'}
          </button>
        </div>
        {blanko ? (
          <p className="vl-blanko-hint">
            <Printer />
            <span>
              <b>Zum Ausdrucken und Ausfüllen von Hand.</b> {BLANKO_HINWEIS[art]}
            </span>
          </p>
        ) : null}
        {pdf?.status === 'fehler' ? (
          <div className="set-note warn vl-pdf-fehler" role="alert">
            <TriangleAlert />
            <span>
              <b>PDF nicht erzeugt:</b> {pdf.meldung}
            </span>
            <button type="button" className="icon-btn sm" title="Schließen" aria-label="Hinweis schließen" onClick={() => setPdf(null)}>
              <X />
            </button>
          </div>
        ) : null}
        {laedt ? (
          <div className="sk vl-sk-blatt" aria-busy="true" aria-label="Beleg wird geladen" />
        ) : (
          <TypstVorschau doc={doc} vorlage={vorlage} akzent={accent} maxScale={1.2} className="vl-desk" />
        )}
      </div>
    </div>
  );
}

/** Kurzinfo eines Abschnitts: Platzhalter als ‹Marke› (lesbar, nicht nur über die Farbe). */
function Kurzinfo({ text }: { text: string }) {
  return (
    <>
      {zerlegen(text).map((t, k) =>
        t.art === 'text' ? (
          t.text
        ) : (
          <span key={k} className="vl-ph-txt" title="Setzt Kladdy beim Ausstellen ein">
            {PLATZHALTER_KURZ[t.name]}
          </span>
        ),
      )}
    </>
  );
}

/* ================= Text eines Abschnitts ================= */

function TextFeld({
  id,
  label,
  wert,
  mehrzeilig,
  setze,
  autoFokus,
}: {
  id: string;
  label: string;
  wert: string;
  mehrzeilig: boolean;
  setze: (text: string) => void;
  autoFokus?: boolean;
}) {
  const feld = useRef<FormatEditorHandle | null>(null);
  const platzhalter = (name: PlatzhalterName) => feld.current?.platzhalter(name);
  return (
    <div className="field">
      <label id={`${id}-label`} onClick={() => feld.current?.fokus()}>
        {label}
      </label>
      <FormatEditor
        ref={feld}
        id={id}
        wert={wert}
        onChange={setze}
        mehrzeilig={mehrzeilig}
        leiste="fest"
        als="div"
        label={label}
        labelledBy={`${id}-label`}
        className={mehrzeilig ? 'textarea' : 'input'}
        leerText=""
        autoFokus={autoFokus}
      />
      <details className="vl-ph-wrap">
        <summary>Daten einfügen (Kunde, Betrag, Datum …)</summary>
        <div className="vl-ph" role="group" aria-label={`Daten in „${label}“ einfügen`}>
          {PLATZHALTER.map(([name, titel]) => (
            <button
              key={name}
              type="button"
              className="chip"
              title={`${titel} – wird im Beleg durch den echten Wert ersetzt`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => platzhalter(name)}
            >
              {PLATZHALTER_KURZ[name]}
            </button>
          ))}
        </div>
      </details>
    </div>
  );
}

/* ================= Design und Gestaltung ================= */

interface DesignKarteProps {
  art: Belegart;
  vorlage: BelegVorlage;
  /** eigene Vorlage (oder schon geändert): Galerie wechselt das Design, sonst zeigt sie das andere */
  eigen: boolean;
  accent: string;
  firma: Firma;
  ust: UstModus;
  logoName: string;
  designKlick: (design: string) => void;
  gestaltung: (teil: Partial<VorlagenGestaltung>) => void;
  firmaOeffnen: () => void;
}

function DesignKarte({ art, vorlage, eigen, accent, firma, ust, logoName, designKlick, gestaltung, firmaOeffnen }: DesignKarteProps) {
  const designs = designsFuer(art);
  const g = vorlage.gestaltung;
  const farbe = g.akzent ?? accent;
  return (
    <section className="card reveal" style={reveal(1)}>
      <div className="card-head">
        <div>
          <div className="card-title">
            <Palette />
            Design
          </div>
          <div className="card-sub">{designFuer(art, vorlage.design).beschreibung}</div>
        </div>
      </div>
      <div className="vl-galerie" role="radiogroup" aria-label="Design">
        {designs.map((d) => {
          const an = d.schluessel === vorlage.design;
          return (
            <button
              key={d.schluessel}
              type="button"
              role="radio"
              aria-checked={an}
              className={`vl-design-kachel${an ? ' on' : ''}`}
              title={eigen ? `Design „${d.name}“ für diese Vorlage – Abschnitte und Texte bleiben` : `Mitgeliefertes Design „${d.name}“ zeigen`}
              onClick={() => designKlick(d.schluessel)}
            >
              <DesignBild art={art} design={d.schluessel} akzent={accent} firma={firma} ust={ust} />
              <span className="vl-design-name">
                {an ? <CircleCheck /> : null}
                {d.name}
              </span>
            </button>
          );
        })}
      </div>
      <div className="form vl-gestaltung">
        <div className="toggle-row">
          <span>
            Logo drucken
            {!logoName ? (
              <small className="vl-ab-klein">
                Noch kein Logo hinterlegt –{' '}
                <button type="button" className="link vl-firma-link" onClick={firmaOeffnen}>
                  Firmendaten
                </button>
              </small>
            ) : null}
          </span>
          <Switch checked={g.logo} onChange={(an) => gestaltung({ logo: an })} label="Logo drucken" />
        </div>
        <div className="toggle-row">
          <span>
            Eigene Akzentfarbe
            <small className="vl-ab-klein">{g.akzent ? 'Nur für diese Vorlage' : 'Aus: die Akzentfarbe der App'}</small>
          </span>
          <span className="vl-farbe">
            {g.akzent ? (
              <input
                type="color"
                className="vl-farbwahl"
                value={farbe}
                aria-label="Akzentfarbe der Vorlage"
                onChange={(e) => gestaltung({ akzent: e.target.value })}
              />
            ) : null}
            <Switch checked={g.akzent !== null} onChange={(an) => gestaltung({ akzent: an ? accent : null })} label="Eigene Akzentfarbe" />
          </span>
        </div>
        <div className="field">
          <label htmlFor="vl-fusszeile">Eigene Zeile in der Fußzeile</label>
          <input
            id="vl-fusszeile"
            className="input"
            value={g.fusszeile}
            maxLength={MAX_FUSSZEILE}
            placeholder="z. B. Termine nach Vereinbarung · Mo bis Fr 8 bis 17 Uhr"
            onChange={(e) => gestaltung({ fusszeile: e.target.value })}
          />
        </div>
      </div>
    </section>
  );
}

/** Kleines Bild eines Designs (Typst, erste Seite mit Beispieldaten), je Eingabe einmal gesetzt und gemerkt. */
const bildCache = new Map<string, Promise<string>>();

function DesignBild({
  art,
  design,
  akzent,
  firma,
  ust,
}: {
  art: Belegart;
  design: string;
  akzent: string;
  firma: Firma;
  ust: UstModus;
}) {
  const [url, setUrl] = useState<string | null>(null);
  // nur das Design (App-Farbe, ohne Logo und eigene Fußzeile): die Gestaltung zeigt die große Vorschau
  const schluessel = JSON.stringify([art, design, akzent, firma.name, ust]);
  useEffect(() => {
    if (!inTauri()) return;
    let weg = false;
    let svg = bildCache.get(schluessel);
    if (!svg) {
      const v = { ...standardVorlageNeu(art, design), gestaltung: { akzent: null, logo: false, fusszeile: '' } };
      const doc = { ...beispielbeleg(art, firma, ust, heute()), logo: null };
      svg = belegVorschauTypst(belegDruck(doc, v, { akzent })).then((s) => s[0] ?? '');
      bildCache.set(schluessel, svg);
      svg.catch(() => bildCache.delete(schluessel));
    }
    let u: string | null = null;
    svg.then(
      (s) => {
        if (weg || !s) return;
        u = URL.createObjectURL(new Blob([s], { type: 'image/svg+xml' }));
        setUrl(u);
      },
      () => {},
    );
    return () => {
      weg = true;
      if (u) URL.revokeObjectURL(u);
    };
    // gestaltung steckt (soweit fürs Bild nötig) im Schlüssel
  }, [schluessel]);
  return (
    <span className={`vl-design-bild ${art === 'rechnung' || art === 'angebot' ? 'a4' : 'a5'}`}>
      {url ? <img src={url} alt="" draggable={false} /> : <span className="vl-design-leer">{inTauri() ? 'wird gesetzt …' : ''}</span>}
    </span>
  );
}

/** Nächste Nummer der Art (bzw. Vorschlag, wenn Belegnummern eingetragen werden) und der Weg zum Nummernformat. */
function NummerHinweis({ art, naechste, auto, oeffnen }: { art: Belegart; naechste: string | null; auto: boolean; oeffnen: () => void }) {
  if (!naechste) return null;
  return (
    <p className="hint vl-firma vl-nummer">
      <Hash />
      <span>
        {auto ? (
          <>
            Nächste {NUMMER_NAMEN[art]}: <span className="mono">{naechste}</span> – vergeben beim Ausstellen.
          </>
        ) : (
          <>
            Die {NUMMER_NAMEN[art]} trägst du beim Ausstellen ein – Vorschlag: <span className="mono">{naechste}</span>.
          </>
        )}{' '}
        <button type="button" className="link vl-firma-link" onClick={oeffnen}>
          Nummernformat ändern …
        </button>
      </span>
    </p>
  );
}

/* ================= Pflichtangaben-Check (§2.3) ================= */

function PflichtKarte({ art, liste, eigeneFirma, quelle }: { art: Belegart; liste: readonly Pflichtangabe[]; eigeneFirma: boolean; quelle: Vorschauquelle }) {
  const fehlt = liste.filter((p) => !p.ok).length;
  const stand = fehlt ? `${fehlt} ${fehlt === 1 ? 'Angabe fehlt' : 'Angaben fehlen'}` : quelle === 'blanko' ? 'alle Felder vorgesehen' : 'alles drin';
  return (
    <details className="card reveal vl-check-karte" style={reveal(3)} open={fehlt > 0}>
      <summary className="card-head">
        <div>
          <div className={`card-title vl-check-titel${fehlt ? ' bad' : ''}`}>
            {fehlt ? <TriangleAlert /> : <CircleCheck />}
            {art === 'eigenbeleg' ? 'Angaben im Eigenbeleg' : 'Pflichtangaben'}: {liste.length ? stand : 'keine (Angebot)'}
          </div>
          <div className="card-sub">
            {liste.length ? `${GRUNDLAGE[art] ? `${GRUNDLAGE[art]} – ` : ''}Einzelheiten aufklappen` : 'Angebote sind keine Rechnungen – keine Pflichtangaben nach UStDV'}
          </div>
        </div>
      </summary>
      {liste.length > 0 && (
        <ul className="vl-check">
          {liste.map((p) => (
            <li key={p.label} className={p.ok ? (p.offen ? 'offen' : 'ok') : 'bad'}>
              {!p.ok ? <X /> : p.offen ? <Clock /> : <Check />}
              <span>
                {p.label}
                {p.hint && <small>{p.hint}</small>}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="hint vl-check-fuss">
        {quelle === 'blanko'
          ? 'Geprüft für die Blanko-Vorlage (Werte werden von Hand eingetragen)'
          : quelle === 'beleg'
            ? 'Geprüft mit dem letzten Beleg'
            : `Geprüft mit Beispieldaten und ${eigeneFirma ? 'deinen Firmendaten' : 'einer Beispielfirma'}`}{' '}
        – es zählt nur, was das Design mit diesen Abschnitten druckt.
      </p>
    </details>
  );
}

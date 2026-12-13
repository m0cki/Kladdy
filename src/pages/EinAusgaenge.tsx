/* Ein- & Ausgänge (Startseite, §6.3): ruhige Liste aller geschäftlichen Zahlungen eines Zeitraums – keine Salden, keine Summen.
 * Kopf (Titel · Suche · „+ Erfassen“), klebrige Filterleiste (Tabs, Zeitraum, Filter-Popover aus components/ui/Filter.tsx
 * mit „Stornierte anzeigen“, Chips, „N ohne Beleg“), Tabelle neueste zuerst, darunter Anzahl und Summenzeile. Ändern über die Erfassen-Schublade, Entfernen = Storno
 * (oder vor der Festschreibung und ohne ausgestellten Beleg: Löschen).
 * Filter und Zeitraum lassen sich per Adresse vorgeben (Sprung aus der Auswertung, lib/buchungen.ts → listenVorgabe).
 * Büroklammer öffnet den Beleg (mehrere: Menü), „Beleg anhängen …“ im „⋯“-Menü der Zeile (nicht bei Gegenbuchungen).
 * „Löschen …“ im Zeilenmenü (auch an stornierten Zeilen: Buchung und Storno gemeinsam) öffnet den Dialog „Eintrag löschen?“.
 * Über der Liste „Fällig“ (Entscheidung vom 13.12.2026, nur wenn etwas fällig ist): je fälliger wiederkehrender Zahlung
 * eine Zeile mit der ältesten offenen Fälligkeit („+N weitere fällig“). „Buchen“ öffnet die eine Erfassen-Schublade
 * vorbelegt (Rust bucht und rückt die Fälligkeit in derselben Transaktion weiter), „Überspringen“ rückt ohne Buchung
 * weiter (mit „Rückgängig“), „Schon gebucht?“ ordnet eine schon erfasste Buchung (±10 Tage, gleiche Art, frei, nicht
 * festgeschrieben; nächster Betrag zuerst) der Fälligkeit zu und rückt sie weiter. Gepflegt werden die Zahlungen in
 * Einstellungen › Ein- & Ausgänge. Verknüpfte Buchungen tragen in der Liste ein Wiederholen-Symbol (Tooltip: Name).
 * Zeilenaktionen über „⋯“ am Zeilenende (Entscheidung vom 13.12.2026): welche Einträge, sagt lib/buchung-menue.ts,
 * das Menü selbst ist components/ui/MehrMenue.tsx (wie auf „Termine“).
 * Optik und Verhalten wie referenz/prototyp/js/pages/buchungen.js; Logik in lib/buchungen.ts, Daten in lib/queries/buchungen.ts. */
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { PAPIER_BELEG } from '../lib/ertrag';
import {
  ArrowLeftRight,
  Ban,
  CalendarDays,
  ChevronRight,
  Ellipsis,
  Eye,
  FileText,
  FileUp,
  Funnel,
  History,
  Lock,
  Pencil,
  Plus,
  ReceiptText,
  Repeat,
  RotateCcw,
  Search,
  Trash2,
  TriangleAlert,
  Unlink,
  type LucideIcon,
} from 'lucide-react';
import {
  LEERER_FILTER,
  ZAHLUNGSWEGE,
  anzahlErweitert,
  anzahlText,
  betragAnzeige,
  datumKurz,
  datumTagMonat,
  fehltBeleg,
  filtere,
  gegenueber,
  listenSummen,
  listenVorgabe,
  markiere,
  nurStornierte,
  ohneErweitert,
  sperre,
  zahlungswegName,
  type BuchungZeile,
  type Filter,
  type KategorieWahl,
  type TypFilter,
} from '../lib/buchungen';
import { belegAnhaengenDialog } from '../lib/belegablage';
import { positionAnzeige, positionenAnzahl } from '../lib/buchungspositionen';
import { bearbeiten, erfassen } from '../lib/erfassen';
import { fehlerText } from '../lib/fehler';
import { faelligeZahlungen, type Faellig } from '../lib/liquiditaet';
import { ladeBuchungen, ladeKategorienWahl } from '../lib/queries/buchungen';
import { ladeKategorien } from '../lib/queries/kategorien';
import {
  buchungWiederkehrendLoesen,
  ladeWiederkehrend,
  ladeZuordenbare,
  wiederkehrendUeberspringen,
  wiederkehrendZuordnen,
  wiederkehrendZuruecksetzen,
} from '../lib/queries/liquiditaet';
import { ZUORDNEN_TAGE, weitereText, wkFormularAusBuchung, wkVorbelegung, zuordenbarSortiert, type WkVorschlag, type ZuordenbareBuchung } from '../lib/wiederkehrend';
import { buchungMenue, type BuchungAktion } from '../lib/buchung-menue';
import { bereichPfad } from '../lib/einstellungen-index';
import { storniereMitNachfrage } from '../lib/storno';
import { ausgeblendetText, stornierteAnzeigenLaden, stornierteAnzeigenMerken } from '../lib/stornierte';
import { teile } from '../lib/suche';
import { formatBetrag } from '../lib/money';
import { nummerText } from '../lib/numbering';
import { heute as heuteIso, plusTage as plusTageAnzeige, zeitraum } from '../lib/zeitraum';
import { useUi } from '../store/ui';
import { EmptyState } from '../components/ui/EmptyState';
import { MehrMenue, type MehrEintrag } from '../components/ui/MehrMenue';
import { AktiveFilter, FilterAbschnitt, FilterHaken, FilterKnopf, FilterSchalter, FilterWahl, type AktiverFilter } from '../components/ui/Filter';
import { reveal } from '../components/ui/PageHead';
import { Seg } from '../components/ui/Seg';
import { ZeitraumWahl } from '../components/ui/ZeitraumWahl';
import { KategorieIcon, ZAHLUNGSWEG_ICON } from '../components/buchungen/Symbole';
import { BelegClip } from '../components/belege/BelegClip';
import { loeschDialog } from '../components/buchungen/LoeschDialog';
import { Ladeansicht, useLaden } from './einstellungen/Laden';

const DF_LANG = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const datumLang = (iso: string) => DF_LANG.format(new Date(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1, Number(iso.slice(8, 10))));
const zahl = (n: number) => new Intl.NumberFormat('de-DE').format(n);
/** Kategorie-Farbe kommt aus den Daten (kategorien.farbe) und wird nur als CSS-Variable gesetzt, wie im Prototyp. */
const farbe = (c: string | null): CSSProperties => ({ '--c': c ?? 'var(--muted)' }) as CSSProperties;

function Hl({ text, q }: { text: string; q: string }) {
  const marks = useMemo(() => markiere(text, q), [text, q]);
  if (!marks.length) return <>{text}</>;
  return (
    <>
      {teile(text, marks).map((p, i) => (p.mark ? <mark key={i}>{p.text}</mark> : <span key={i}>{p.text}</span>))}
    </>
  );
}

type Daten = {
  zeilen: BuchungZeile[];
  kategorien: KategorieWahl[];
  /** fällige wiederkehrende Zahlungen (unabhängig vom Zeitraum) */
  faellig: Faellig[];
  /** Kategorienamen für „Fällig“ (alle, auch ausgeblendete) */
  katNamen: Map<number, string>;
};

export default function EinAusgaenge() {
  const { modus, anker } = useUi((s) => s.zeitraum);
  const setZeitraum = useUi((s) => s.setZeitraum);
  const datenStand = useUi((s) => s.datenStand);
  const z = zeitraum(modus, anker);

  // Sprung aus der Auswertung (?typ=…&ohne-beleg=1&modus=…&anker=…): Filter und Zeitraum übernehmen, Adresse wieder leeren
  const [params, setParams] = useSearchParams();
  const [listenKey, setListenKey] = useState(0);
  useLayoutEffect(() => {
    const v = listenVorgabe(params);
    if (!v) return;
    if (v.zeitraum) setZeitraum(v.zeitraum);
    gemerkterFilter = { ...v.filter, stornierte: gemerkterFilter.stornierte };
    setListenKey((k) => k + 1); // Liste neu aufbauen ⇒ übernimmt den Filter
    setParams({}, { replace: true });
  }, [params, setParams, setZeitraum]);

  const laden = useCallback(
    async (): Promise<Daten> => {
      void datenStand; // nach jedem Schreibvorgang neu laden
      // Filter: auch ausgeblendete Kategorien, die Buchungen haben (Einstellungen › Ein- & Ausgänge)
      const [zeilen, kategorien, wiederkehrend, alleKategorien] = await Promise.all([
        ladeBuchungen(z.von, z.bis),
        ladeKategorienWahl({ benutzte: true }),
        ladeWiederkehrend(),
        ladeKategorien(),
      ]);
      const faellig = faelligeZahlungen(wiederkehrend, heuteIso());
      return { zeilen, kategorien, faellig, katNamen: new Map(alleKategorien.map((k) => [k.id, k.name])) };
    },
    [z.von, z.bis, datenStand],
  );
  const { zustand, erneut } = useLaden(laden);

  return (
    <div className="page bu-page">
      <div className="page-head bu-head reveal" style={reveal(0)}>
        <div className="bu-head-titel">
          <h1>
            <ArrowLeftRight />
            Ein- &amp; Ausgänge
          </h1>
          <p className="page-sub">Alle geschäftlichen Zahlungen · es zählt das Zahlungsdatum</p>
        </div>
        <div className="bu-head-suche" id="bu-suche-slot" />
        <div className="bu-head-neu">
          <button type="button" className="btn-primary head-add" title="Einnahme oder Ausgabe erfassen (⌘N)" onClick={() => erfassen()}>
            <Plus />
            <span>Erfassen</span>
          </button>
        </div>
      </div>
      {zustand.status === 'ok' && zustand.daten.faellig.length ? <FaelligListe liste={zustand.daten.faellig} katNamen={zustand.daten.katNamen} /> : null}
      {zustand.status === 'ok' ? (
        <Liste
          key={listenKey}
          zeilen={zustand.daten.zeilen}
          kategorien={zustand.daten.kategorien}
          zeitraumLabel={z.label}
          zeitraumWahl={<ZeitraumWahl modus={modus} anker={anker} onChange={setZeitraum} />}
        />
      ) : (
        <Ladeansicht zustand={zustand} icon={ArrowLeftRight} was="Ein- und Ausgänge" erneut={erneut} />
      )}
    </div>
  );
}

/* ================= Fällig (wiederkehrende Zahlungen) ================= */

function FaelligListe({ liste, katNamen }: { liste: readonly Faellig[]; katNamen: ReadonlyMap<number, string> }) {
  const [laeuft, setLaeuft] = useState<number | null>(null);
  // „Schon gebucht?“ aufgeklappt: Zahlung und ihre Vorschläge (null = lädt)
  const [suche, setSuche] = useState<{ id: number; faellig: string; liste: ZuordenbareBuchung[] | null } | null>(null);
  const h = heuteIso();

  const schonGebucht = async (f: Faellig) => {
    if (suche?.id === f.w.id) return setSuche(null);
    setSuche({ id: f.w.id, faellig: f.datum, liste: null });
    try {
      const l = await ladeZuordenbare(f.w.vorlage.typ, f.datum);
      setSuche((x) => (x?.id === f.w.id ? { ...x, liste: zuordenbarSortiert(l, f.w.vorlage.betrag_cent, f.datum) } : x));
    } catch (err) {
      setSuche(null);
      useUi.getState().toast(`Buchungen nicht geladen: ${fehlerText(err)}`, 'warn');
    }
  };

  const zuordnen = async (f: Faellig, b: ZuordenbareBuchung) => {
    const ui = useUi.getState();
    const name = f.w.vorlage.name;
    setLaeuft(f.w.id);
    try {
      const s = await wiederkehrendZuordnen(f.w.id, f.datum, b.id);
      setSuche(null);
      ui.datenGeaendert();
      ui.showToast({
        text: `${b.nummer} gehört jetzt zu „${name}“ (${datumKurz(s.vorher)}) · als nächstes am ${datumKurz(s.naechstes_datum)} fällig`,
        icon: 'check',
        actions: [
          {
            label: 'Rückgängig',
            run: () => {
              // erst lösen, dann die Fälligkeit zurück (nur wenn sie seitdem unverändert ist)
              buchungWiederkehrendLoesen(b.id)
                .then(() => wiederkehrendZuruecksetzen(f.w.id, s.vorher, s.naechstes_datum))
                .then(
                  () => useUi.getState().datenGeaendert(),
                  (err: unknown) => {
                    useUi.getState().datenGeaendert();
                    useUi.getState().toast(`Nicht rückgängig gemacht: ${fehlerText(err)}`, 'warn');
                  },
                );
            },
          },
        ],
      });
    } catch (err) {
      ui.toast(`Nicht zugeordnet: ${fehlerText(err)}`, 'warn');
      ui.datenGeaendert();
    } finally {
      setLaeuft(null);
    }
  };

  const ueberspringen = async (f: Faellig) => {
    const ui = useUi.getState();
    const name = f.w.vorlage.name;
    setLaeuft(f.w.id);
    try {
      const s = await wiederkehrendUeberspringen(f.w.id, f.datum);
      ui.datenGeaendert();
      ui.showToast({
        text: `„${name}“ für ${datumKurz(s.vorher)} übersprungen · als nächstes am ${datumKurz(s.naechstes_datum)} fällig`,
        icon: 'check',
        actions: [
          {
            label: 'Rückgängig',
            run: () => {
              wiederkehrendZuruecksetzen(f.w.id, s.vorher, s.naechstes_datum).then(
                () => useUi.getState().datenGeaendert(),
                (err: unknown) => useUi.getState().toast(`Nicht rückgängig gemacht: ${fehlerText(err)}`, 'warn'),
              );
            },
          },
        ],
      });
    } catch (err) {
      ui.toast(`Nicht übersprungen: ${fehlerText(err)}`, 'warn');
      ui.datenGeaendert(); // Stand neu laden (z. B. inzwischen gebucht)
    } finally {
      setLaeuft(null);
    }
  };

  return (
    <section className="bu-faellig reveal" style={reveal(1)} aria-labelledby="bu-faellig-h">
      <h2 className="bu-faellig-h" id="bu-faellig-h">
        <Repeat />
        <b>Fällig</b>
        <span>· {anzahlText(liste.length, 'wiederkehrende Zahlung', 'wiederkehrende Zahlungen')} · gebucht wird erst mit „Buchen“</span>
      </h2>
      <ul className="bu-faellig-list">
        {liste.map((f) => {
          const v = f.w.vorlage;
          const betrag = (v.typ === 'einnahme' ? 1 : -1) * v.betrag_cent;
          const kat = v.kategorie_id != null ? (katNamen.get(v.kategorie_id) ?? null) : null;
          const weitere = weitereText(f.weitere);
          const offen = suche?.id === f.w.id;
          return (
            <li key={f.w.id} className="bu-faellig-item">
              <span className="bu-faellig-dat">
                <small>{f.datum === h ? 'heute fällig' : 'fällig seit'}</small>
                <b className="num">{datumKurz(f.datum)}</b>
              </span>
              <span className="bu-faellig-t">
                <b>{v.name}</b>
                <small>
                  {kat ?? 'ohne Kategorie'}
                  {weitere ? <em> · {weitere}</em> : null}
                </small>
              </span>
              <span className={`bu-amt num ${betrag > 0 ? 'ein' : 'aus'}`}>{formatBetrag(betrag, { vorzeichen: 'immer' })}</span>
              <span className="bu-faellig-a">
                <button
                  type="button"
                  className={`btn ghost bu-faellig-btn ${offen ? 'open' : ''}`}
                  disabled={laeuft === f.w.id}
                  aria-expanded={offen}
                  aria-controls={`bu-zuo-${f.w.id}`}
                  title={`Schon von Hand erfasst? Eine Buchung (±${ZUORDNEN_TAGE} Tage) dieser Fälligkeit zuordnen`}
                  onClick={() => void schonGebucht(f)}
                >
                  Schon gebucht?
                </button>
                <button
                  type="button"
                  className="btn ghost bu-faellig-btn"
                  disabled={laeuft === f.w.id}
                  title="Diesen Termin auslassen, ohne zu buchen"
                  aria-label={`„${v.name}“ für ${datumKurz(f.datum)} überspringen`}
                  onClick={() => void ueberspringen(f)}
                >
                  Überspringen
                </button>
                <button
                  type="button"
                  className="btn-primary sm bu-faellig-btn"
                  disabled={laeuft === f.w.id}
                  title="Erfassen öffnen, schon ausgefüllt"
                  aria-label={`„${v.name}“ für ${datumKurz(f.datum)} buchen`}
                  onClick={() => erfassen(wkVorbelegung(f))}
                >
                  Buchen
                </button>
              </span>
              {offen ? <Zuordenbare id={`bu-zuo-${f.w.id}`} f={f} liste={suche.liste} laeuft={laeuft === f.w.id} onZuordnen={(b) => void zuordnen(f, b)} /> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** „Schon gebucht?“: passende Buchungen unter der Fälligkeit, nächster Betrag zuerst. */
function Zuordenbare({
  id,
  f,
  liste,
  laeuft,
  onZuordnen,
}: {
  id: string;
  f: Faellig;
  liste: readonly ZuordenbareBuchung[] | null;
  laeuft: boolean;
  onZuordnen: (b: ZuordenbareBuchung) => void;
}) {
  const typ = f.w.vorlage.typ;
  const art = typ === 'einnahme' ? 'Einnahme' : 'Ausgabe';
  return (
    <div className="bu-zuo" id={id}>
      {liste === null ? (
        <p className="hint">Suche passende Buchungen …</p>
      ) : liste.length ? (
        <>
          <p className="hint">
            {art} ±{ZUORDNEN_TAGE} Tage um den {datumKurz(f.datum)}, noch zu keiner wiederkehrenden Zahlung – Zuordnen rückt die Fälligkeit weiter, die Buchung bleibt, wie sie ist.
          </p>
          <ul className="bu-zuo-list">
            {liste.map((b) => {
              const betrag = (typ === 'einnahme' ? 1 : -1) * b.betrag_cent;
              const wer = typ === 'einnahme' ? b.kunde_name : b.lieferant;
              return (
                <li key={b.id}>
                  <span className="bu-zuo-dat num">{datumKurz(b.zahlungsdatum)}</span>
                  <span className="bu-zuo-t">
                    <b>{b.beschreibung}</b>
                    <small>
                      Nr. {b.nummer}
                      {wer ? ` · ${wer}` : ''}
                    </small>
                  </span>
                  <span className={`bu-amt num ${betrag > 0 ? 'ein' : 'aus'}`}>{formatBetrag(betrag, { vorzeichen: 'immer' })}</span>
                  <button type="button" className="btn ghost bu-faellig-btn" disabled={laeuft} aria-label={`${b.nummer} der Fälligkeit ${datumKurz(f.datum)} zuordnen`} onClick={() => onZuordnen(b)}>
                    Zuordnen
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        <p className="hint">
          Keine passende {art} zwischen {datumKurz(plusTageAnzeige(f.datum, -ZUORDNEN_TAGE))} und {datumKurz(plusTageAnzeige(f.datum, ZUORDNEN_TAGE))} – nur freie, nicht stornierte und nicht festgeschriebene Buchungen lassen sich zuordnen.
        </p>
      )}
    </div>
  );
}

/* ================= Filterleiste + Tabelle ================= */

const TABS: { value: TypFilter; label: string }[] = [
  { value: 'alle', label: 'Alle' },
  { value: 'einnahme', label: 'Einnahmen' },
  { value: 'ausgabe', label: 'Ausgaben' },
];

// Filter überleben den Seitenwechsel (wie im Prototyp: Modulvariable); „Stornierte anzeigen“ gilt je Gerät
let gemerkterFilter: Filter = { ...LEERER_FILTER, stornierte: stornierteAnzeigenLaden(globalThis.localStorage, 'buchungen') };

function Liste({
  zeilen,
  kategorien,
  zeitraumLabel,
  zeitraumWahl,
}: {
  zeilen: BuchungZeile[];
  kategorien: KategorieWahl[];
  zeitraumLabel: string;
  /** Zeitraum steht bei den Reitern (wie auf „Belege“) */
  zeitraumWahl: ReactNode;
}) {
  // Suche steht im Seitenkopf (wie auf „Belege“ und „Kunden“), ihr Zustand bleibt hier
  const [sucheSlot, setSucheSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => setSucheSlot(document.getElementById('bu-suche-slot')), []);
  const [f, setF] = useState<Filter>(gemerkterFilter);
  const [q, setQ] = useState(f.q); // Eingabe sofort, Filter kurz entprellt
  const barRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    gemerkterFilter = f;
  }, [f]);
  useEffect(() => {
    stornierteAnzeigenMerken(globalThis.localStorage, 'buchungen', f.stornierte);
  }, [f.stornierte]);
  useEffect(() => {
    if (q === f.q) return;
    const t = setTimeout(() => setF((x) => ({ ...x, q })), 90);
    return () => clearTimeout(t);
  }, [q, f.q]);

  const r = useMemo(() => filtere(zeilen, f), [zeilen, f]);
  const nErweitert = anzahlErweitert(f);
  const katById = useMemo(() => new Map(kategorien.map((k) => [k.id, k])), [kategorien]);
  const popKats = kategorien.filter((k) => f.typ === 'alle' || k.typ === f.typ || f.kategorien.includes(k.id));

  // Höhe der Filterleiste ⇒ klebriger Tabellenkopf sitzt direkt darunter
  useLayoutEffect(() => {
    const bar = barRef.current;
    const page = bar?.closest<HTMLElement>('.bu-page');
    if (!bar || !page) return;
    const ro = new ResizeObserver(() => page.style.setProperty('--bu-bar-h', `${bar.offsetHeight}px`));
    ro.observe(bar);
    return () => ro.disconnect();
  }, []);

  const setTyp = (typ: TypFilter) =>
    setF((x) => ({ ...x, typ, kategorien: typ === 'alle' ? x.kategorien : x.kategorien.filter((id) => katById.get(id)?.typ === typ) }));
  const toggleKat = (id: number) =>
    setF((x) => ({ ...x, kategorien: x.kategorien.includes(id) ? x.kategorien.filter((k) => k !== id) : [...x.kategorien, id] }));
  const sucheLeeren = () => {
    setQ('');
    setF((x) => ({ ...x, q: '' }));
  };
  const allesZuruecksetzen = () => {
    setQ('');
    setF(LEERER_FILTER);
  };
  const stornierteZeigen = () => setF((x) => ({ ...x, stornierte: true }));

  const aktiv: AktiverFilter[] = [];
  if (f.q.trim())
    aktiv.push({
      key: 'q',
      inhalt: (
        <>
          <Search />„{f.q.trim()}“
        </>
      ),
      weg: sucheLeeren,
    });
  for (const id of f.kategorien) {
    const k = katById.get(id);
    aktiv.push({
      key: `k${id}`,
      inhalt: (
        <>
          <i className="dot bu-dot" style={farbe(k?.farbe ?? null)} />
          {k?.name ?? 'Kategorie'}
        </>
      ),
      weg: () => toggleKat(id),
    });
  }
  if (f.zahlungsart !== 'alle') {
    const Icon = ZAHLUNGSWEG_ICON[f.zahlungsart];
    aktiv.push({
      key: 'za',
      inhalt: (
        <>
          <Icon />
          {zahlungswegName(f.zahlungsart)}
        </>
      ),
      weg: () => setF((x) => ({ ...x, zahlungsart: 'alle' })),
    });
  }
  if (f.ohneBeleg)
    aktiv.push({
      key: 'ob',
      inhalt: (
        <>
          <TriangleAlert />
          ohne Beleg
        </>
      ),
      weg: () => setF((x) => ({ ...x, ohneBeleg: false })),
    });
  if (f.stornierte)
    aktiv.push({
      key: 'st',
      inhalt: (
        <>
          <History />
          mit Stornierten
        </>
      ),
      weg: () => setF((x) => ({ ...x, stornierte: false })),
    });

  return (
    <>
      <div className="sticky-bar bu-bar reveal" style={reveal(1)} ref={barRef}>
        <div className="bu-bar-top">
          <Seg
            className="tabs"
            ariaLabel="Ein- oder Ausgänge"
            value={f.typ}
            onChange={setTyp}
            options={TABS.map((t) => ({
              value: t.value,
              label: (
                <>
                  {t.label}
                  <span className="cnt">{zahl(r.tabs[t.value])}</span>
                </>
              ),
            }))}
          />
          {zeitraumWahl}
          {sucheSlot ? createPortal(
          <label className="bu-search">
              <Search />
              <input
                type="search"
                className="input sm"
                value={q}
                placeholder="Suchen …"
                aria-label="Einnahmen und Ausgaben durchsuchen (Text, Nr., Name, Betrag)"
                autoComplete="off"
                spellCheck={false}
                onChange={(e) => setQ(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape' && q) {
                    e.preventDefault();
                    e.stopPropagation();
                    sucheLeeren();
                  }
                }}
              />
            </label>,
            sucheSlot,
          ) : null}
          <span className="spacer" />
          {r.ohneBeleg || f.ohneBeleg ? (
            <button type="button" className={`bu-ob-link ${f.ohneBeleg ? 'on' : ''}`} onClick={() => setF((x) => ({ ...x, ohneBeleg: !x.ohneBeleg }))}>
              <TriangleAlert />
              <span>{f.ohneBeleg ? 'Nur ohne Beleg · aufheben' : `${zahl(r.ohneBeleg)} ohne Beleg`}</span>
            </button>
          ) : null}
          <FilterKnopf anzahl={nErweitert} onZuruecksetzen={() => setF(ohneErweitert)}>
            <FilterAbschnitt titel="Kategorie">
              <FilterHaken
                optionen={popKats.map((k) => ({
                  value: k.id,
                  label: k.name,
                  vor: <i className="dot bu-dot" style={farbe(k.farbe)} />,
                  anzahl: r.proKategorie.get(k.id) ?? 0,
                }))}
                gewaehlt={f.kategorien}
                onUmschalten={toggleKat}
              />
            </FilterAbschnitt>
            <FilterAbschnitt titel="Zahlungsweg">
              <FilterWahl
                wert={f.zahlungsart}
                onChange={(zahlungsart) => setF((x) => ({ ...x, zahlungsart }))}
                optionen={[
                  { value: 'alle' as const, label: 'Alle' },
                  ...ZAHLUNGSWEGE.map((zw) => {
                    const Icon = ZAHLUNGSWEG_ICON[zw.id];
                    return {
                      value: zw.id,
                      label: (
                        <>
                          <Icon />
                          {zw.name}
                        </>
                      ),
                    };
                  }),
                ]}
              />
            </FilterAbschnitt>
            <FilterAbschnitt>
              <FilterSchalter
                label="Nur ohne Beleg (weder Datei noch Belegnummer)"
                klein={anzahlText(r.ohneBeleg)}
                an={f.ohneBeleg}
                onChange={(an) => setF((x) => ({ ...x, ohneBeleg: an }))}
              />
              <FilterSchalter
                label="Stornierte anzeigen"
                klein={f.stornierte ? 'Stornierte Einträge stehen durchgestrichen in der Liste' : r.ausgeblendet ? ausgeblendetText(r.ausgeblendet) : 'Stornierte und ihre Gegenbuchungen ausgeblendet'}
                an={f.stornierte}
                onChange={(an) => setF((x) => ({ ...x, stornierte: an }))}
              />
            </FilterAbschnitt>
          </FilterKnopf>
        </div>
        <AktiveFilter
          filter={aktiv}
          onAlleEntfernen={() => {
            setQ('');
            setF((x) => ({ ...ohneErweitert(x), q: '' }));
          }}
        />
      </div>

      <div className="card bu-card reveal" style={reveal(2)}>
        <div className="table-wrap">
          <table className="fin-table bu-table">
            <thead>
              <tr>
                <th className="l bu-c-dat">Datum</th>
                <th className="l bu-c-bnr" title="Buchungsnummer, darunter der Beleg (Quittung oder Rechnung aus Kladdy, Nummer eines fremden Belegs oder Datei)">Buchung · Beleg</th>
                <th className="l">Beschreibung</th>
                <th className="l bu-c-kat">Kategorie</th>
                <th className="l bu-c-zw">Zahlungsweg</th>
                <th className="bu-c-amt">Betrag</th>
              </tr>
            </thead>
            <tbody>
              {r.zeilen.length ? (
                r.zeilen.map((b) => <Zeile key={b.id} b={b} q={f.q} />)
              ) : (
                <tr className="bu-empty">
                  <td colSpan={6}>
                    {zeilen.length === 0 ? (
                      <EmptyState icon={CalendarDays} title={`Noch nichts in ${zeitraumLabel}`}>
                        Oben rechts{' '}
                        <span className="bu-erf">
                          <Plus />
                          Erfassen
                        </span>{' '}
                        (⌘N) oder ein Beleg-PDF aufs Fenster ziehen.
                      </EmptyState>
                    ) : !f.stornierte && nurStornierte(zeilen) ? (
                      <EmptyState icon={History} title={`Nur stornierte Einträge in ${zeitraumLabel}`}>
                        Sie sind ausgeblendet – Filter › Stornierte anzeigen.
                        <span className="row">
                          <button type="button" className="btn ghost" onClick={stornierteZeigen}>
                            <History />
                            Stornierte anzeigen
                          </button>
                        </span>
                      </EmptyState>
                    ) : (
                      <EmptyState icon={Funnel} title="Kein Eintrag passt zu diesem Filter">
                        Filter lockern oder zurücksetzen.
                        <span className="row">
                          <button type="button" className="btn ghost" onClick={allesZuruecksetzen}>
                            <RotateCcw />
                            Filter zurücksetzen
                          </button>
                        </span>
                      </EmptyState>
                    )}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        {r.zeilen.length ? (
          <p className="bu-foot">
            <span>
              {anzahlText(r.zeilen.length)}
              {r.ausgeblendet ? (
                <button type="button" className="link flt-ausgeblendet" title="Filter › Stornierte anzeigen einschalten" onClick={stornierteZeigen}>
                  · {ausgeblendetText(r.ausgeblendet)}
                </button>
              ) : null}
              {r.zeilen.some((b) => sperre(b)) ? (
                <span className="bu-foot-legende">
                  <Lock /> an ausgestellten Beleg gebunden – ändern per Storno
                </span>
              ) : null}
            </span>
            <Summenzeile zeilen={r.zeilen} label={zeitraumLabel} />
          </p>
        ) : null}
      </div>
    </>
  );
}

/* ---------- eine Tabellenzeile ---------- */

const AKTION_ICON: Readonly<Record<BuchungAktion, LucideIcon>> = {
  bearbeiten: Pencil,
  ansehen: Eye,
  anhaengen: FileUp,
  beleg: ReceiptText,
  'wk-anlegen': Repeat,
  'wk-loesen': Unlink,
  stornieren: Ban,
  loeschen: Trash2,
};

const mitSymbol = (l: ReturnType<typeof buchungMenue>): MehrEintrag<BuchungAktion>[] =>
  l.map((p) => ('aktion' in p ? { ...p, icon: AKTION_ICON[p.aktion] } : p));

/** Eintrag aus dem „⋯“-Menü einer Zeile ausführen. */
function zeilenAktion(a: BuchungAktion, b: BuchungZeile, navigate: ReturnType<typeof useNavigate>): void {
  switch (a) {
    case 'bearbeiten':
    case 'ansehen':
      return bearbeiten(b.id);
    case 'anhaengen':
      return void belegAnhaengenDialog({ id: b.id, nummer: b.nummer, typ: b.typ });
    case 'beleg':
      return bearbeiten(b.id, { beleg: 'quittung' });
    case 'wk-anlegen': {
      // änderbar: in der Schublade unter „Wiederholen“ (verknüpft in derselben Transaktion); gesperrt: nur ein
      // vorbelegtes Formular in den Einstellungen, die Buchung bleibt ohne Verknüpfung
      if (!sperre(b)) return bearbeiten(b.id, { wiederholen: true });
      const vorschlag: WkVorschlag = { formular: wkFormularAusBuchung(b), basis: b.zahlungsdatum };
      return void navigate(bereichPfad('erfassen', 'wiederkehrend-neu'), { state: { wkVorschlag: vorschlag } });
    }
    case 'wk-loesen': {
      const name = b.wiederkehrend_name ?? 'der wiederkehrenden Zahlung';
      buchungWiederkehrendLoesen(b.id).then(
        () => {
          useUi.getState().datenGeaendert();
          useUi.getState().toast(`${b.nummer} gehört nicht mehr zu „${name}“ (im Protokoll) – die Zahlung bleibt, wie sie ist`);
        },
        (err: unknown) => useUi.getState().toast(`Nicht gelöst: ${fehlerText(err)}`, 'warn'),
      );
      return;
    }
    case 'stornieren':
      return storniereMitNachfrage(b);
    case 'loeschen':
      return loeschDialog(b);
  }
}

function Zeile({ b, q }: { b: BuchungZeile; q: string }) {
  const s = sperre(b);
  const storniert = s === 'storniert';
  const wer = gegenueber(b);
  // Beleg ohne Nummer ausgestellt (rechnung_nummer ''): Verweis „ohne Nr.“
  const nr = b.belegnummer || (b.rechnung_id != null ? nummerText(b.rechnung_nummer) : '');
  const za = b.zahlungsart;
  const ZaIcon = za ? ZAHLUNGSWEG_ICON[za] : null;
  const oeffnen = () => {
    if (!storniert) bearbeiten(b.id);
  };
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      oeffnen();
    }
  };
  // „⋯“-Menü (lib/buchung-menue.ts): ohne Einträge kein Knopf
  const punkte = buchungMenue(b);
  const [menueAnker, setMenueAnker] = useState<HTMLElement | null>(null);
  const menueZu = useCallback(() => setMenueAnker(null), []);
  const navigate = useNavigate();
  const aktion = (a: BuchungAktion) => {
    setMenueAnker(null);
    zeilenAktion(a, b, navigate);
  };
  let text = b.beschreibung;
  if (wer && text.endsWith(` · ${wer}`)) text = text.slice(0, -(wer.length + 3)); // Name steht in der zweiten Zeile
  // aufgeteilt in Positionen (nur Zahlungen ohne eigenen Beleg): die Zeile zeigt den Gesamtbetrag, aufklappbar
  const positionen = b.positionen ?? [];
  const [auf, setAuf] = useState(false);
  const posId = `bu-pos-${b.id}`;

  return (
    <Fragment>
      <tr
        className={`row bu-${b.typ} ${storniert ? 'bu-storniert' : ''}`}
        tabIndex={storniert ? undefined : 0}
        onClick={(e) => {
          // Klicks im „⋯“-Menü (Portal am <body>) kommen über React auch hier an – nur echte Klicks in die Zeile
          if (e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest('a, button')) oeffnen();
        }}
        onKeyDown={onKey}
      >
        <td className="l bu-dat" title={`${datumLang(b.zahlungsdatum)} · Nr. ${b.nummer}`}>
          {datumTagMonat(b.zahlungsdatum)}
        </td>
        <td className="l bu-nrzelle">
          <span className="bu-bunr" title={`Buchungsnummer ${b.nummer} – auf Papierbelege schreiben, dann findest du beides wieder`}>
            <Hl text={b.nummer} q={q} />
          </span>
          <span className="bu-bnr">
            {nr ? (
              b.rechnung_id != null && b.rechnung_nummer != null ? (
                <Link className="bu-nr-chip" to={`/belege/${b.rechnung_id}`} title="Beleg öffnen">
                  <Hl text={nr} q={q} />
                </Link>
              ) : nr === PAPIER_BELEG ? (
                // „Nur buchen“ mit Papierquittung: der Zettel trägt die Buchungsnummer
                <span className="bu-papier" title="Papierquittung im Ordner – auf dem Zettel steht diese Buchungsnummer">
                  <FileText />
                  Papierquittung
                </span>
              ) : (
                <span className="bu-nr" title={nr}>
                  <Hl text={nr} q={q} />
                </span>
              )
            ) : null}
            {b.belege_anzahl ? (
              <BelegClip buchungId={b.id} anzahl={b.belege_anzahl} />
            ) : b.papier ? (
              // Ausgabe mit Häkchen „Papierbeleg abgeheftet“ (Tabelle papierbelege)
              <span className="bu-papier" title="Papierbeleg im Ordner abgeheftet – auf den Beleg diese Buchungsnummer schreiben">
                <FileText />
                Papier
              </span>
            ) : fehltBeleg(b) ? (
              <span
                className="badge warn bu-missing"
                title={`Für diesen Eintrag fehlt noch der Beleg. ${b.typ === 'einnahme' ? 'Datei anhängen oder Quittung bzw. Rechnung erstellen.' : 'Datei anhängen oder Eigenbeleg erstellen.'}`}
              >
                Beleg fehlt
              </span>
            ) : null}
            {!nr && !b.belege_anzahl && !b.papier && !fehltBeleg(b) ? <span className="bu-dash">ohne Beleg</span> : null}
          </span>
        </td>
        <td className="l">
          <div className="cell-main">
            <div className="t">
              <b>
                <Hl text={text} q={q} />
              </b>
              {wer ? (
                <small>
                  <Hl text={wer} q={q} />
                </small>
              ) : null}
            </div>
            {positionen.length ? (
              <button
                type="button"
                className={`bu-pos-tog ${auf ? 'auf' : ''}`}
                aria-expanded={auf}
                aria-controls={positionen.map((_, i) => `${posId}-${i}`).join(' ')}
                title={auf ? 'Positionen zuklappen' : 'Positionen aufklappen'}
                onClick={() => setAuf((x) => !x)}
              >
                <ChevronRight />
                {positionenAnzahl(positionen.length)}
              </button>
            ) : null}
            {b.wiederkehrend_id != null ? (
              <span className="bu-wk-ic" title={`Wiederkehrende Zahlung „${b.wiederkehrend_name ?? 'gelöscht'}“`} aria-label={`Wiederkehrende Zahlung „${b.wiederkehrend_name ?? 'gelöscht'}“`} role="img">
                <Repeat />
              </span>
            ) : null}
            {storniert ? <span className="badge storniert">storniert</span> : null}
          </div>
        </td>
        <td className="l">
          <span className="cat-tag" style={farbe(b.kategorie_farbe)}>
            <i />
            <span className="bu-kat-n">
              <Hl text={b.kategorie_name} q={q} />
            </span>
          </span>
          {b.typ === 'ausgabe' && b.privatanteil_prozent ? <span className="pill bu-pill">{b.privatanteil_prozent} % privat</span> : null}
        </td>
        <td className="l">
          <span className="bu-zw-c" title={zahlungswegName(za)}>
            {ZaIcon ? <ZaIcon /> : <KategorieIcon icon={b.kategorie_icon} />}
            <span>{za ? <Hl text={zahlungswegName(za)} q={q} /> : 'ohne Geldfluss'}</span>
          </span>
        </td>
        <td className="num bu-amt-td">
          <div className="bu-amt-w">
            {s === 'beleg' ? (
              <span className="bu-lock-ic" title="nur per Storno des Belegs änderbar">
                <Lock />
              </span>
            ) : null}
            <span className={`bu-amt ${b.typ === 'einnahme' ? 'ein' : 'aus'}`} title={storniert ? 'storniert – zählt nicht mehr' : undefined}>
              {betragAnzeige(b)}
            </span>
            {punkte.length ? (
              <button
                type="button"
                className={`icon-btn sm bu-mehr ${menueAnker ? 'open' : ''}`}
                aria-haspopup="menu"
                aria-expanded={!!menueAnker}
                title="Aktionen"
                aria-label={`Aktionen zu ${b.nummer}`}
                onClick={(e) => {
                  const ziel = e.currentTarget;
                  setMenueAnker((x) => (x ? null : ziel));
                }}
              >
                <Ellipsis />
              </button>
            ) : (
              <span className="bu-mehr-platz" aria-hidden="true" />
            )}
            {menueAnker ? <MehrMenue anker={menueAnker} punkte={mitSymbol(punkte)} titel={`Aktionen zu ${b.nummer}`} onZu={menueZu} onWahl={aktion} /> : null}
          </div>
        </td>
      </tr>
      {/* Positionen eingerückt unter der Zeile: nur Text und Betrag, gedämpft, ohne Aktionen */}
      {auf
        ? positionen.map((p, i) => (
            <tr key={i} id={`${posId}-${i}`} className={`bu-posrow ${storniert ? 'bu-storniert' : ''}`}>
              <td />
              <td />
              <td className="l bu-pos-t" colSpan={3}>
                <Hl text={p.text} q={q} />
              </td>
              <td className="num">
                <span className={`bu-pos-b ${b.typ === 'einnahme' ? 'ein' : 'aus'}`}>{positionAnzeige(b.typ, p.betrag_cent)}</span>
              </td>
            </tr>
          ))
        : null}
    </Fragment>
  );
}

/** Schlanke Summenzeile unter der Liste (nur Text, keine Kacheln): Zahlungen im gezeigten Ausschnitt. */
function Summenzeile({ zeilen, label }: { zeilen: readonly BuchungZeile[]; label: string }) {
  const s = listenSummen(zeilen);
  return (
    <span className="bu-summen" aria-label={`Summen ${label}`}>
      <span>
        Einnahmen <b className={s.einnahmen ? 'ein' : undefined}>{formatBetrag(s.einnahmen, { vorzeichen: 'immer' })}</b>
      </span>
      <span>
        Ausgaben <b className={s.ausgaben ? 'aus' : undefined}>{formatBetrag(-s.ausgaben, { vorzeichen: 'immer' })}</b>
      </span>
      <span>
        Saldo <b>{formatBetrag(s.saldo, { vorzeichen: 'immer' })}</b>
      </span>
    </span>
  );
}

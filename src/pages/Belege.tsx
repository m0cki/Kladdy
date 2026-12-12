/* Belege (§6.6): Liste nach laufender Nummer mit genau drei Reitern (Alle · Offen · Bezahlt), Suche,
 * Zeitraum Monat · Jahr · Gesamt nach Belegdatum (Offen und Suche über alle Zeiträume), Status-Menü am Badge, „Vorlagen“
 * und kleinem „Neu“-Menü mit den nächsten Nummern. Keine KPI-Kacheln, unten nur die Anzahl.
 * Dazu die abgelegten Belegdateien (Art „Scan“, lib/scans.ts; ohne PDFs und unterschriebene Exemplare der Kladdy-Belege):
 * unter „Alle“, mit gebuchter Zahlung auch unter „Bezahlt“, nie unter „Offen“. Klick öffnet die Datei in der
 * Dokument-Vorschau (von dort „Zur Buchung …“), das Symbol rechts im Standardprogramm. Kein Status-Menü (GoBD).
 * Optik und Verhalten wie referenz/prototyp/js/pages/belege.js (renderListe); Logik in lib/rechnungen.ts. */
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeftRight, ArrowRight, Blocks, Check, ChevronDown, ChevronLeft, ChevronRight, Clock, ExternalLink, FileText, Funnel, Handshake, History, Info, Paperclip, Printer, ReceiptEuro, RotateCcw, ScanLine, Search, Stamp, TriangleAlert, type LucideIcon } from 'lucide-react';
import { speichereQuelle } from '../lib/vorlagen/vorschau';
import { pdfOeffnenFuer } from '../lib/belegaktionen';
import { ZAHLUNGSWEGE, anzahlText, zahlungswegName } from '../lib/buchungen';
import { erfassen } from '../lib/erfassen';
import { istAusgestellt, naechsteFreieNummer, nummerText, OHNE_NR } from '../lib/numbering';
import { ladeBelegnummernAuto, ladeNummernkreise, vergebeneInTabelle } from '../lib/queries/nummernkreise';
import { ladeScans } from '../lib/queries/belege';
import { ladeBelege } from '../lib/queries/rechnungen';
import {
  ART_NAME,
  BELEG_FILTER_ARTEN,
  LEERER_BELEG_FILTER,
  LISTEN_ZEITRAEUME,
  REITER,
  reiterAusAdresse,
  SORT_START,
  anzahlBelegFilter,
  faelligText,
  filtere,
  istUeberfaellig,
  listenBetrag,
  listenZeitraum,
  mitStornierten,
  statusSchluessel,
  type BelegFilter,
  type BelegFilterArt,
  type BelegZeile,
  type ListenArt,
  type ListenZeile,
  type ListenZeitraumModus,
  type Reiter,
  type SortFeld,
  type Sortierung,
} from '../lib/rechnungen';
import { SCAN_BADGE, scanArtTitel, scanBetrag, scanStatusTitel, scanZeile, type ScanZeile } from '../lib/scans';
import { ausgeblendetText, stornierteAnzeigenLaden, stornierteAnzeigenMerken } from '../lib/stornierte';
import { heute as heuteIso, verschiebe } from '../lib/zeitraum';
import { datumText, type Belegart } from '../lib/vorlagen/dokument';
import { useUi } from '../store/ui';
import { EmptyState } from '../components/ui/EmptyState';
import { AktiveFilter, FilterAbschnitt, FilterHaken, FilterKnopf, FilterSchalter, FilterWahl, type AktiverFilter } from '../components/ui/Filter';
import { ZAHLUNGSWEG_ICON } from '../components/buchungen/Symbole';
import { reveal } from '../components/ui/PageHead';
import { Seg } from '../components/ui/Seg';
import { DateiSymbol, belegAktion } from '../components/belege/BelegDateien';
import { dokumentVorschau } from '../components/belege/DokumentVorschau';
import { StatusKnopf, statusAktionAusfuehren } from '../components/belege/BelegStatus';
import { Ladeansicht, useLaden } from './einstellungen/Laden';

export const ART_SYMBOL: Readonly<Record<ListenArt, LucideIcon>> = {
  rechnung: FileText,
  quittung: ReceiptEuro,
  angebot: Handshake,
  eigenbeleg: Stamp,
  storno: FileText,
};

/** Zeichen der Arten im Filter (Belegdatei: Scan) */
const FILTER_SYMBOL: Readonly<Record<BelegFilterArt, LucideIcon>> = { ...ART_SYMBOL, scan: ScanLine };

const zahl = (n: number) => new Intl.NumberFormat('de-DE').format(n);

/* Reiter, Zeitraum, Sortierung und Filter überleben den Seitenwechsel (Modulvariablen wie im Prototyp); der Zeitraum
 * beginnt bei jedem Start mit dem aktuellen Jahr – die Nummernkreise zählen je Jahr (QU-2026-…), so steht die Liste
 * lückenlos. „Stornierte anzeigen“ gilt je Gerät (lib/stornierte.ts, Standard aus). */
let gemerkt: { reiter: Reiter; sortierung: Sortierung; modus: ListenZeitraumModus; anker: string; filter: BelegFilter } = {
  reiter: 'alle',
  sortierung: { feld: 'datum', richtung: -1 },
  modus: 'jahr',
  anker: heuteIso(),
  filter: { ...LEERER_BELEG_FILTER, stornierte: stornierteAnzeigenLaden(globalThis.localStorage, 'belege') },
};

type Daten = { zeilen: ListenZeile[]; naechste: Partial<Record<Belegart, string>> };

export default function Belege() {
  const datenStand = useUi((s) => s.datenStand);
  const laden = useCallback(async (): Promise<Daten> => {
    void datenStand; // nach jedem Schreibvorgang neu laden
    const [belege, scans, kreise, vergebene, auto] = await Promise.all([
      ladeBelege(),
      ladeScans(),
      ladeNummernkreise(),
      vergebeneInTabelle('rechnungen').catch(() => new Set<string>()),
      ladeBelegnummernAuto().catch(() => false),
    ]);
    const zeilen: ListenZeile[] = [...belege, ...scans.map(scanZeile)];
    const jahr = Number(heuteIso().slice(0, 4));
    const naechste: Partial<Record<Belegart, string>> = {};
    // ohne automatische Vergabe verspricht das Menü keine Nummer (sie wird beim Ausstellen eingetragen)
    for (const k of auto ? kreise : []) {
      if (k.id === 'rechnung' || k.id === 'quittung' || k.id === 'angebot' || k.id === 'eigenbeleg') {
        try {
          // schon vergebene Nummern überspringt die Vergabe – die Vorschau auch
          naechste[k.id] = naechsteFreieNummer(k, Math.max(jahr, k.jahr), vergebene).nummer;
        } catch {
          /* kaputtes Muster: dann ohne Vorschau */
        }
      }
    }
    return { zeilen, naechste };
  }, [datenStand]);
  const { zustand, erneut } = useLaden(laden);

  return zustand.status === 'ok' ? (
    <Liste zeilen={zustand.daten.zeilen} naechste={zustand.daten.naechste} />
  ) : (
    <div className="page bl-list">
      <Kopf naechste={{}} />
      <Ladeansicht zustand={zustand} icon={FileText} was="Belege" erneut={erneut} />
    </div>
  );
}

/* ---------- Seitenkopf mit Zeitraum, „Vorlagen“ und „Neu“-Menü ---------- */

interface ZeitraumSteuerung {
  modus: ListenZeitraumModus;
  label: string;
  aus: boolean;
  hinweis: string;
  zurueck: boolean;
  vor: boolean;
  setModus: (m: ListenZeitraumModus) => void;
  blaettern: (r: -1 | 1) => void;
}

const NEU: readonly { art: Belegart; sub: string }[] = [
  { art: 'quittung', sub: 'Ausstellen und die Einnahme gleich buchen' },
  { art: 'rechnung', sub: 'Mit Zahlungsziel – Einnahme, sobald bezahlt' },
  { art: 'angebot', sub: 'Für einen Kunden – noch keine Einnahme' },
  { art: 'eigenbeleg', sub: 'Originalbeleg einer Ausgabe fehlt' },
];

function NeuMenue({ naechste }: { naechste: Partial<Record<Belegart, string>> }) {
  const [offen, setOffen] = useState(false);
  const navigate = useNavigate();
  const box = useRef<HTMLDivElement>(null);
  const knopf = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!offen) return;
    box.current?.querySelector<HTMLButtonElement>('.bl-mi')?.focus({ preventScroll: true });
    const maus = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOffen(false);
    };
    const taste = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOffen(false);
        knopf.current?.focus();
      }
    };
    document.addEventListener('mousedown', maus);
    window.addEventListener('keydown', taste, true);
    return () => {
      document.removeEventListener('mousedown', maus);
      window.removeEventListener('keydown', taste, true);
    };
  }, [offen]);

  // Quittung und Rechnung über die eine Erfassen-Schublade (Beleg und Einnahme zusammen), Angebot und Eigenbeleg in der Maske
  const waehle = (art: Belegart) => {
    setOffen(false);
    if (art === 'quittung' || art === 'rechnung') erfassen({ typ: 'einnahme', beleg: art });
    else navigate(`/belege/neu?art=${art}`);
  };

  // Blanko-Quittung: Vorlagen-Seite mit der Vorschau „Blanko“ (dort Drucken / PDF)
  const blankoDrucken = () => {
    setOffen(false);
    try {
      speichereQuelle(localStorage, 'quittung', 'blanko');
    } catch {
      /* ohne Speicher startet die Quittung ohnehin mit „Blanko“ (Standard, vorschau.ts) */
    }
    navigate('/belege/vorlagen?art=quittung');
  };

  const tasten = (e: KeyboardEvent<HTMLDivElement>) => {
    const liste = [...(box.current?.querySelectorAll<HTMLButtonElement>('.bl-mi') ?? [])];
    const i = liste.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (liste.length) liste[(i + (e.key === 'ArrowDown' ? 1 : liste.length - 1)) % liste.length].focus();
    } else if (e.key === 'Tab') setOffen(false);
  };

  return (
    <div ref={box} className={`bl-neu ${offen ? 'open' : ''}`} onKeyDown={tasten}>
      <button
        ref={knopf}
        type="button"
        className="btn-primary bl-neu-btn"
        aria-haspopup="menu"
        aria-expanded={offen}
        title="Neuer Beleg mit der nächsten laufenden Nummer"
        onClick={() => setOffen((o) => !o)}
      >
        Neu
        <ChevronDown />
      </button>
      <div className="bl-menu" role="menu" aria-label="Neuer Beleg">
        <div className="bl-menu-head">Neuer Beleg</div>
        {NEU.map(({ art, sub }, i) => {
          const Icon = ART_SYMBOL[art];
          return (
            <div key={art}>
              {i === 2 ? <div className="bl-menu-sep" role="separator" /> : null}
              <button type="button" className="bl-mi" role="menuitem" tabIndex={-1} onClick={() => waehle(art)}>
                <Icon />
                <span>
                  <b>{ART_NAME[art]}</b>
                  <small>{sub}</small>
                </span>
                {naechste[art] ? <code>{naechste[art]}</code> : <span />}
              </button>
            </div>
          );
        })}
        <div className="bl-menu-sep" role="separator" />
        <div className="bl-menu-head">Zum Ausdrucken</div>
        <button type="button" className="bl-mi" role="menuitem" tabIndex={-1} onClick={blankoDrucken}>
          <Printer />
          <span>
            <b>Blanko-Quittung</b>
            <small>Von Hand ausfüllen – mit Feld für die Buchungsnummer</small>
          </span>
          <span />
        </button>
        <div className="bl-menu-sep" role="separator" />
        <div className="bl-menu-head">Ohne Beleg aus Kladdy</div>
        <button
          type="button"
          className="bl-mi"
          role="menuitem"
          tabIndex={-1}
          onClick={() => {
            setOffen(false);
            erfassen({ typ: 'einnahme' });
          }}
        >
          <ArrowLeftRight />
          <span>
            <b>Nur buchen</b>
            <small>Einnahme mit Buchungsnummer – Papierquittung oder Datei dazu</small>
          </span>
          <span />
        </button>
      </div>
    </div>
  );
}

function Kopf({ naechste, suche }: { naechste: Partial<Record<Belegart, string>>; suche?: ReactNode }) {
  return (
    <div className="page-head reveal" style={reveal(0)}>
      <div>
        <h1>
          <FileText />
          Belege
        </h1>
        <p className="page-sub">Alle Belege mit Nummer, auch Angebote, und abgelegte Belegdateien · es zählt das Belegdatum</p>
      </div>
      <div className="page-actions">
        {suche}
        <Link className="btn ghost" to="/belege/vorlagen" title="Quittung & Rechnung aus Bausteinen gestalten">
          <Blocks />
          Vorlagen
        </Link>
        <NeuMenue naechste={naechste} />
      </div>
    </div>
  );
}

/** Zeitraum der Liste – steht direkt bei den Reitern, deren Zähler davon abhängen */
function ZeitraumLeiste({ zeitraum }: { zeitraum: ZeitraumSteuerung }) {
  return (
    <div className={`period bl-zr ${zeitraum.aus ? 'aus' : ''}`} title={zeitraum.aus ? zeitraum.hinweis : undefined}>
      <Seg options={LISTEN_ZEITRAEUME} value={zeitraum.modus} onChange={zeitraum.setModus} ariaLabel="Zeitraum" />
      {zeitraum.modus !== 'gesamt' ? (
        <div className="period-nav">
          <button type="button" className="icon-btn sm" title="Vorheriger Zeitraum" aria-label="Vorheriger Zeitraum" disabled={!zeitraum.zurueck} onClick={() => zeitraum.blaettern(-1)}>
            <ChevronLeft />
          </button>
          <b aria-live="polite">{zeitraum.label}</b>
          <button type="button" className="icon-btn sm" title="Nächster Zeitraum" aria-label="Nächster Zeitraum" disabled={!zeitraum.vor} onClick={() => zeitraum.blaettern(1)}>
            <ChevronRight />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/* ---------- Liste ---------- */

const SPALTEN: readonly { feld: SortFeld | null; label: string; klasse: string }[] = [
  { feld: 'nr', label: 'Beleg-Nr. · Buchung', klasse: 'l' },
  { feld: null, label: 'Art', klasse: 'l' },
  { feld: 'kunde', label: 'Kunde', klasse: 'l' },
  { feld: null, label: 'Betreff', klasse: 'l bl-c-betreff' },
  { feld: 'datum', label: 'Datum', klasse: '' },
  { feld: 'faellig', label: 'Fällig / Zahlung', klasse: 'l' },
  { feld: 'betrag', label: 'Betrag', klasse: '' },
];

function Liste({ zeilen, naechste }: { zeilen: ListenZeile[]; naechste: Partial<Record<Belegart, string>> }) {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const h = heuteIso();
  const [reiter, setReiter] = useState<Reiter>(gemerkt.reiter);
  const [sortierung, setSortierung] = useState<Sortierung>(gemerkt.sortierung);
  const [modus, setModus] = useState<ListenZeitraumModus>(gemerkt.modus);
  const [anker, setAnker] = useState(gemerkt.anker);
  const [q, setQ] = useState('');
  // Filter-Popover (§6.6); „Stornierte anzeigen“ je Gerät gemerkt, Standard aus
  const [filter, setFilter] = useState<BelegFilter>(gemerkt.filter);
  useEffect(() => {
    stornierteAnzeigenMerken(globalThis.localStorage, 'belege', filter.stornierte);
  }, [filter.stornierte]);
  const stornierteZeigen = () => setFilter((x) => mitStornierten(x, true));

  // „Offen“ sortiert nach Fälligkeit (älteste überfällige zuerst), die anderen nach Nummer
  const waehleReiter = (r: Reiter) => {
    setReiter(r);
    if (r === 'offen') setSortierung({ feld: 'faellig', richtung: 1 });
    else setSortierung((s) => (s.feld === 'faellig' ? { feld: 'datum', richtung: -1 } : s));
  };

  // Adresse ?reiter=offen (Sprung aus der Auswertung bzw. der Seitenleiste) – übernehmen und wieder leeren
  useEffect(() => {
    const r = reiterAusAdresse(params.get('reiter'));
    if (r) {
      waehleReiter(r);
      setParams({}, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuer Adresse
  }, [params]);

  useEffect(() => {
    gemerkt = { reiter, sortierung, modus, anker, filter };
  }, [reiter, sortierung, modus, anker, filter]);

  const zr = listenZeitraum(modus, anker);
  const r = useMemo(
    () => filtere(zeilen, { reiter, q, zeitraum: zr, sortierung, heute: h, filter }),
    [zeilen, reiter, q, zr?.von, zr?.bis, sortierung, h, filter], // eslint-disable-line react-hooks/exhaustive-deps
  );
  // überfällige Rechnungen, die filtere() bei der Standard-Sortierung vorne einreiht (Gruppenzeilen erklären das)
  const angeheftet =
    !q.trim() && (sortierung.feld === 'nr' || sortierung.feld === 'datum') && sortierung.richtung < 0 && (reiter === 'alle' || reiter === 'offen') ? r.zeilen.filter((z) => istUeberfaellig(z, h)).length : 0;
  const erster = zeilen.reduce((m, z) => (z.datum && z.datum < m ? z.datum : m), h);
  const letzter = zeilen.reduce((m, z) => (z.datum && z.datum > m ? z.datum : m), h);
  const zeitraum: ZeitraumSteuerung = {
    modus,
    label: zr?.label ?? 'Gesamt',
    aus: r.ohneZeitraum,
    hinweis: 'Suche über alle Belege und Zeiträume',
    zurueck: !!zr && zr.von > erster,
    vor: !!zr && modus !== 'gesamt' && verschiebe(modus, anker, 1) <= letzter,
    setModus: (m) => {
      setModus(m);
      if (m !== 'gesamt') setAnker(h);
    },
    blaettern: (richtung) => {
      if (modus !== 'gesamt') setAnker(verschiebe(modus, anker, richtung));
    },
  };

  const sortiere = (feld: SortFeld) =>
    setSortierung((s) => (s.feld === feld ? { feld, richtung: s.richtung === 1 ? -1 : 1 } : { feld, richtung: SORT_START[feld] }));

  const nFilter = anzahlBelegFilter(filter) - (filter.stornierte ? 1 : 0);
  const leer = () => {
    if (q.trim()) return <EmptyState icon={Search} title="Nichts gefunden">{`Keine Belege zu „${q.trim()}“ – in keinem Zeitraum.`}</EmptyState>;
    if (r.ausgeblendet > 0 && !nFilter)
      return (
        <EmptyState icon={History} title={zr ? `Nur stornierte Belege in ${zr.label}` : 'Nur stornierte Belege'}>
          Sie sind ausgeblendet – Filter › Stornierte anzeigen.
          <span className="row">
            <button type="button" className="btn ghost" onClick={stornierteZeigen}>
              <History />
              Stornierte anzeigen
            </button>
          </span>
        </EmptyState>
      );
    if (nFilter)
      return (
        <EmptyState icon={Funnel} title="Kein Beleg passt zu diesem Filter">
          Filter lockern oder zurücksetzen.
          <span className="row">
            <button type="button" className="btn ghost" onClick={() => setFilter((x) => ({ ...LEERER_BELEG_FILTER, stornierte: x.stornierte }))}>
              <RotateCcw />
              Filter zurücksetzen
            </button>
          </span>
        </EmptyState>
      );
    if (reiter === 'offen')
      return (
        <EmptyState icon={Check} title="Nichts offen">
          Alle Rechnungen sind bezahlt.
        </EmptyState>
      );
    if (reiter === 'entwuerfe')
      return (
        <EmptyState icon={Check} title="Keine Entwürfe">
          Für Termine vorbereitete Belege erscheinen hier, bis sie ausgestellt sind.
        </EmptyState>
      );
    if (zr)
      return (
        <EmptyState icon={FileText} title={`${modus === 'jahr' ? 'Im Jahr' : 'Im'} ${zr.label} ${reiter === 'bezahlt' ? 'nichts bezahlt' : 'keine Belege'}`}>
          <button type="button" className="link" onClick={() => zeitraum.setModus('gesamt')}>
            Gesamt anzeigen
            <ArrowRight />
          </button>
        </EmptyState>
      );
    return (
      <EmptyState icon={FileText} title={reiter === 'bezahlt' ? 'Noch nichts bezahlt' : 'Noch keine Belege'}>
        Quittungen und Rechnungen entstehen über „Neu“ oder beim Erfassen einer Einnahme.
      </EmptyState>
    );
  };

  const aktiv: AktiverFilter[] = [];
  for (const art of filter.arten) {
    const Icon = FILTER_SYMBOL[art];
    aktiv.push({
      key: `a-${art}`,
      inhalt: (
        <>
          <Icon />
          {BELEG_FILTER_ARTEN.find((a) => a.value === art)?.label ?? art}
        </>
      ),
      weg: () => setFilter((x) => ({ ...x, arten: x.arten.filter((a) => a !== art) })),
    });
  }
  if (filter.zahlungsart !== 'alle') {
    const Icon = ZAHLUNGSWEG_ICON[filter.zahlungsart];
    aktiv.push({
      key: 'za',
      inhalt: (
        <>
          <Icon />
          {zahlungswegName(filter.zahlungsart)}
        </>
      ),
      weg: () => setFilter((x) => ({ ...x, zahlungsart: 'alle' })),
    });
  }
  if (filter.ueberfaellig)
    aktiv.push({
      key: 'ue',
      inhalt: (
        <>
          <TriangleAlert />
          überfällig
        </>
      ),
      weg: () => setFilter((x) => ({ ...x, ueberfaellig: false })),
    });
  if (filter.stornierte)
    aktiv.push({
      key: 'st',
      inhalt: (
        <>
          <History />
          mit Stornierten
        </>
      ),
      weg: () => setFilter((x) => mitStornierten(x, false)),
    });

  const nOffen = r.zeilen.length;
  const fussText = q.trim()
    ? `${zahl(nOffen)} ${nOffen === 1 ? 'Treffer' : 'Treffer'} · alle Zeiträume`
    : reiter === 'offen'
      ? `${anzahlText(nOffen, 'offene Rechnung', 'offene Rechnungen')} · ${zr ? zr.label : 'alle Zeiträume'}`
      : reiter === 'entwuerfe'
        ? `${anzahlText(nOffen, 'Entwurf', 'Entwürfe')} · ${zr ? zr.label : 'alle Zeiträume'}`
        : `${anzahlText(nOffen, 'Beleg', 'Belege')} · ${zr ? zr.label : 'alle Zeiträume'}`;

  return (
    <div className="page bl-list">
      <Kopf
        naechste={naechste}
        suche={
          <label className="bl-filter">
            <Search />
            <input
              className="input sm"
              type="search"
              value={q}
              placeholder="Belege durchsuchen …"
              aria-label="Belege filtern"
              autoComplete="off"
              spellCheck={false}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && q) {
                  e.preventDefault();
                  e.stopPropagation();
                  setQ('');
                }
              }}
            />
          </label>
        }
      />
      <section className="card flush bl-tablecard reveal" style={reveal(1)}>
        <div className="bl-tabs">
          <div className="bl-tabsl">
            <Seg
              className="tabs"
              ariaLabel="Belege filtern"
              value={reiter}
              onChange={waehleReiter}
              options={REITER.filter((t) => t.value !== 'entwuerfe' && (t.value !== 'angebote' || r.reiter.angebote > 0 || reiter === 'angebote')).map((t) => ({
                value: t.value,
                title: t.titel,
                label: (
                  <>
                    {t.label}
                    <span className="cnt">{zahl(r.reiter[t.value])}</span>
                  </>
                ),
              }))}
            />
            <button
              type="button"
              className={`bl-entwuerfe ${reiter === 'entwuerfe' ? 'on' : ''}`}
              aria-pressed={reiter === 'entwuerfe'}
              title="Entwürfe und für Termine vorbereitete Belege – noch ohne Nummer, nicht im Belegregister"
              onClick={() => waehleReiter(reiter === 'entwuerfe' ? 'alle' : 'entwuerfe')}
            >
              Entwürfe <span className="cnt">{zahl(r.reiter.entwuerfe)}</span>
            </button>
            <ZeitraumLeiste zeitraum={zeitraum} />
            {r.ohneZeitraum ? (
              <span className="bl-zrhint">
                <Info />
                {zeitraum.hinweis}
              </span>
            ) : null}
          </div>
          <FilterKnopf anzahl={anzahlBelegFilter(filter)} onZuruecksetzen={() => setFilter(LEERER_BELEG_FILTER)}>
            <FilterAbschnitt titel="Art">
              <FilterHaken
                optionen={BELEG_FILTER_ARTEN.filter((a) => a.value !== 'storno' || filter.stornierte).map((a) => {
                  const Icon = FILTER_SYMBOL[a.value];
                  return { value: a.value, label: a.label, vor: <Icon />, anzahl: r.proArt[a.value] };
                })}
                gewaehlt={filter.arten}
                onUmschalten={(art) =>
                  setFilter((x) => ({ ...x, arten: x.arten.includes(art) ? x.arten.filter((a) => a !== art) : [...x.arten, art] }))
                }
              />
            </FilterAbschnitt>
            <FilterAbschnitt titel="Zahlungsweg">
              <FilterWahl
                wert={filter.zahlungsart}
                onChange={(zahlungsart) => setFilter((x) => ({ ...x, zahlungsart }))}
                optionen={[
                  { value: 'alle' as const, label: 'Alle' },
                  ...ZAHLUNGSWEGE.map((zw) => {
                    const Icon = ZAHLUNGSWEG_ICON[zw.id];
                    return {
                      value: zw.id,
                      titel: 'Bezahlte Rechnungen, Quittungen, Eigenbelege und Belegdateien gebuchter Zahlungen',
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
                label="Nur überfällige Rechnungen"
                klein={anzahlText(r.nUeberfaellig, 'Rechnung', 'Rechnungen')}
                an={filter.ueberfaellig}
                onChange={(an) => setFilter((x) => ({ ...x, ueberfaellig: an }))}
              />
              <FilterSchalter
                label="Stornierte anzeigen"
                klein={
                  r.ohneZeitraum
                    ? 'Die Suche findet Stornierte immer'
                    : filter.stornierte
                      ? 'Stornierte Belege, Stornobelege und Scans stornierter Buchungen'
                      : r.ausgeblendet
                        ? ausgeblendetText(r.ausgeblendet, 'stornierter Beleg')
                        : 'Stornierte Belege und Stornobelege ausgeblendet'
                }
                an={filter.stornierte}
                onChange={(an) => setFilter((x) => mitStornierten(x, an))}
              />
            </FilterAbschnitt>
          </FilterKnopf>
        </div>
        <AktiveFilter className="bl-aktiv" filter={aktiv} onAlleEntfernen={() => setFilter(LEERER_BELEG_FILTER)} />
        {!r.ohneZeitraum && r.offenFrueher > 0 ? (
          <div className="bl-hinweiszeile">
            <button
              type="button"
              className={`bl-frueher ${r.ueberfaellig ? 'alarm' : ''}`}
              title="Alle offenen Rechnungen zeigen, egal aus welchem Monat"
              onClick={() => {
                zeitraum.setModus('gesamt');
                waehleReiter('offen');
              }}
            >
              {r.ueberfaellig ? <TriangleAlert /> : <Clock />}
              Außerdem offen aus früheren Zeiträumen: {r.offenFrueher === 1 ? '1 Rechnung' : `${zahl(r.offenFrueher)} Rechnungen`}
              {r.ueberfaellig ? ` (${zahl(r.ueberfaellig)} überfällig)` : ''} · anzeigen
            </button>
          </div>
        ) : null}
        <div className="table-wrap">
          <table className="fin-table bl-table">
            <thead>
              <tr>
                {SPALTEN.map((s) =>
                  s.feld ? (
                    <th
                      key={s.label}
                      className={`${s.klasse} sortable ${sortierung.feld === s.feld ? 'on' : ''}`}
                      data-dir={sortierung.feld === s.feld ? (sortierung.richtung < 0 ? '↓' : '↑') : ''}
                      aria-sort={sortierung.feld === s.feld ? (sortierung.richtung < 0 ? 'descending' : 'ascending') : undefined}
                      onClick={() => sortiere(s.feld as SortFeld)}
                    >
                      {s.label}
                    </th>
                  ) : (
                    <th key={s.label} className={s.klasse}>
                      {s.label}
                    </th>
                  ),
                )}
                <th className="c">Status</th>
                <th className="bl-c-acts" />
              </tr>
            </thead>
            <tbody>
              {r.zeilen.length ? (
                r.zeilen.map((z, i) => (
                  <Fragment key={`${z.art === 'scan' ? 's' : 'b'}${z.id}`}>
                  {angeheftet > 0 && i === 0 ? (
                    <tr className="bl-gruppe alarm">
                      <td colSpan={9}>Überfällig – zuerst gezeigt</td>
                    </tr>
                  ) : null}
                  {angeheftet > 0 && i === angeheftet ? (
                    <tr className="bl-gruppe">
                      <td colSpan={9}>Weitere Belege, neueste zuerst</td>
                    </tr>
                  ) : null}
                  {z.art === 'scan' ? (
                    <ScanZeileTr z={z} />
                  ) : (
                    <Zeile z={z} heute={h} oeffnen={() => navigate(`/belege/${z.id}`)} aktion={(a) => statusAktionAusfuehren(a, z, navigate)} />
                  )}
                  </Fragment>
                ))
              ) : (
                <tr>
                  <td colSpan={9}>{leer()}</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="bl-tfoot">
          <span>
            {fussText}
            {r.ausgeblendet > 0 ? (
              <button type="button" className="link flt-ausgeblendet" title="Filter › Stornierte anzeigen einschalten" onClick={stornierteZeigen}>
                · {ausgeblendetText(r.ausgeblendet, 'stornierter Beleg')}
              </button>
            ) : null}
          </span>
        </div>
      </section>
      {/* der Erfassen-Weg bleibt der eine: Einnahmen ohne eigenen Beleg über „+ Erfassen“ */}
      <p className="hint bl-erfassen-hint reveal" style={reveal(2)}>
        <Info />
        Zahlungen ohne eigenen Beleg (z. B. Plattform-Auszahlungen) erfasst du über{' '}
        <button type="button" className="link" onClick={() => erfassen({ typ: 'einnahme' })}>
          + Erfassen
        </button>
      </p>
    </div>
  );
}

function Zeile({ z, heute, oeffnen, aktion }: { z: BelegZeile; heute: string; oeffnen: () => void; aktion: Parameters<typeof StatusKnopf>[0]['onAktion'] }) {
  const Icon = ART_SYMBOL[z.art];
  const f = faelligText(z, heute);
  const s = statusSchluessel(z, heute);
  const kunde = z.kunde_name || (z.art === 'quittung' && istAusgestellt(z) ? 'Barverkauf' : '—');
  const offen = z.art === 'rechnung' && z.status === 'offen' && istAusgestellt(z);
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      oeffnen();
    }
  };
  return (
    <tr
      className={`row ${z.status === 'storniert' && z.art !== 'storno' ? 'is-storno' : ''} ${s === 'ueberfaellig' ? 'is-ueber' : ''}`}
      tabIndex={0}
      onClick={(e) => {
        if (!(e.target as Element).closest('a, button')) oeffnen();
      }}
      onKeyDown={onKey}
    >
      <td className="l bl-nr">
        <Link to={`/belege/${z.id}`} className={istAusgestellt(z) ? '' : 'bl-draftnr'} title={z.nummer ? undefined : istAusgestellt(z) ? 'Ohne Nummer ausgestellt' : 'Die Nummer wird beim Ausstellen vergeben'}>
          {nummerText(z.nummer, OHNE_NR)}
        </Link>
        {z.buchung_nummer ? (
          <small
            className="bl-buchnr"
            title={`${z.nummer ? `Belegnummer ${z.nummer}` : 'Den Beleg (ohne Nummer)'} bekommt der Kunde. Unter der Buchungsnummer ${z.buchung_nummer} steht die Einnahme in Ein- & Ausgänge.`}
          >
            Buchung {z.buchung_nummer}
          </small>
        ) : null}
        {z.scan_beleg_id != null ? (
          <span className="bl-clip" title="Unterschriebenes Exemplar angehängt">
            <Paperclip />
          </span>
        ) : null}
      </td>
      <td className="l bl-artc">
        <span className="bl-art" title={ART_NAME[z.art]}>
          <Icon />
          <span>{ART_NAME[z.art]}</span>
        </span>
      </td>
      <td className="l bl-kunde">
        {kunde}
        {z.betreff ? <small className="bl-sub2">{z.betreff}</small> : null}
      </td>
      <td className="l bl-betreff">{z.betreff || '—'}</td>
      <td className="num">{z.datum ? `${z.datum.slice(8, 10)}.${z.datum.slice(5, 7)}.${z.datum.slice(0, 4)}` : '—'}</td>
      <td className="l bl-due">
        <span className={f.klasse ? `${f.klasse}-t` : ''} title={f.titel}>
          {f.text}
        </span>
      </td>
      <td className="num bl-amt">{listenBetrag(z)}</td>
      <td className="c">
        <StatusKnopf z={z} heute={heute} onAktion={aktion} />
      </td>
      <td className="bl-acts">
        <div className="row-acts">
          {offen ? (
            <button type="button" className="icon-btn sm ok" title="Als bezahlt markieren …" aria-label="Als bezahlt markieren" onClick={() => aktion('bezahlt')}>
              <Check />
            </button>
          ) : null}
          {istAusgestellt(z) ? (
            <button type="button" className="icon-btn sm" title="PDF öffnen (drucken, sichern)" aria-label="PDF öffnen" onClick={() => void pdfOeffnenFuer(z.id)}>
              <Printer />
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}

/** Belegdatei (Art „Scan“): Klick bzw. ↩ öffnet die Datei in der Dokument-Vorschau (Entscheidung vom 12.12.2026; die
 *  Buchung erreicht man dort über „Zur Buchung …“); das Symbol rechts öffnet die Datei im Standardprogramm.
 *  Badge ohne Menü – Dateien ändern sich nie. */
function ScanZeileTr({ z }: { z: ScanZeile }) {
  const datei = () => belegAktion('oeffnen', z.id);
  const oeffnen = (zeile: HTMLElement) => dokumentVorschau([z.id], { ausloeser: zeile });
  const onKey = (e: KeyboardEvent<HTMLTableRowElement>) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      oeffnen(e.currentTarget);
    }
  };
  const badge = SCAN_BADGE[z.status];
  const artTitel = scanArtTitel(z);
  return (
    <tr
      className={`row ${z.status === 'storniert' ? 'is-storno' : ''}`}
      tabIndex={0}
      onClick={(e) => {
        if (!(e.target as Element).closest('a, button')) oeffnen(e.currentTarget);
      }}
      onKeyDown={onKey}
    >
      <td className="l bl-nr">
        {z.nummer ? (
          <span className="bl-scannr" title={z.nummer_ist_buchung ? `Buchungsnummer ${z.nummer}` : `Belegnummer ${z.nummer}`}>
            {z.nummer}
          </span>
        ) : (
          <span className="bl-scannr leer">—</span>
        )}
        {z.buchung_nummer && !z.nummer_ist_buchung ? (
          <small className="bl-buchnr" title={`Unter der Buchungsnummer ${z.buchung_nummer} steht die Zahlung in Ein- & Ausgänge.`}>
            Buchung {z.buchung_nummer}
          </small>
        ) : null}
      </td>
      <td className="l bl-artc">
        <span className="bl-art" title={artTitel}>
          <DateiSymbol art={z.datei_art} />
          <span>Scan</span>
        </span>
      </td>
      <td className="l bl-kunde">
        {z.kunde_name || '—'}
        <small className="bl-sub2">{z.betreff}</small>
      </td>
      <td className="l bl-betreff">
        {z.betreff}
        {z.betreff_datei ? <small className="bl-datei">{z.betreff_datei}</small> : null}
      </td>
      <td className="num">{z.datum ? datumText(z.datum) : '—'}</td>
      <td className="l bl-due">
        <span className="muted-t" title={z.zahlungsdatum ? `Zahlungsdatum der Buchung ${z.buchung_nummer ?? ''}` : undefined}>
          {z.zahlungsdatum ? datumText(z.zahlungsdatum) : '—'}
        </span>
      </td>
      <td className="num bl-amt">{scanBetrag(z)}</td>
      <td className="c">
        <span className={`badge ${badge.klasse}`} title={scanStatusTitel(z)}>
          {badge.text}
        </span>
      </td>
      <td className="bl-acts">
        <div className="row-acts">
          <button type="button" className="icon-btn sm" title={`${z.dateiname} in Vorschau öffnen (Standardprogramm)`} aria-label={`${z.dateiname} in Vorschau öffnen`} onClick={datei}>
            <ExternalLink />
          </button>
        </div>
      </td>
    </tr>
  );
}

/* Dokument-Vorschau (§6.6, Entscheidung vom 12.12.2026): abgelegte Belegdateien in Kladdy ansehen, nur lesen (GoBD).
 * Geöffnet von überall über `dokumentVorschau(ids, …)` bzw. `dokumentVorschauZuBuchung(id)`; hängt im AppShell und liegt
 * per Portal über allem, auch über der Erfassen-Schublade. Aufrufer: Belege (Zeile „Scan“), Büroklammer in
 * Ein- & Ausgänge und der Kundenkartei, Dateikarte im Beleg-Bereich der Erfassen-Schublade.
 * - Inhalt über Rust (`beleg_inhalt_lesen`: Pfad aus belege.id, nur Dateien der Ablage, Prüfsumme gegen belege.sha256);
 *   weicht sie ab, steht eine deutliche Warnung über dem Inhalt; fehlt die Datei, steht die Meldung wie bei
 *   „Belegdateien prüfen“ da. Nichts wird repariert oder geändert.
 * - PDF: pdf.js (schon für die Erkennung im Bundle) zeichnet die Seiten untereinander auf <canvas> – nur Seiten in der
 *   Nähe des sichtbaren Bereichs, weiter entfernte geben ihren Speicher wieder frei. Kein <iframe>/<embed>: ob WKWebView
 *   eine PDF aus einer Blob-URL im Unterrahmen zeigt, hängt von macOS-Version und PDF-Plugin ab; pdf.js verhält sich auf
 *   jedem Mac gleich, braucht keine Lockerung der Sicherheitseinstellungen und läuft im Worker (die Oberfläche friert
 *   auch bei 50 MB nicht ein). Bildformate in Scans (JBIG2, JPEG 2000) über die mitgelieferten WebAssembly-Decoder.
 * - Bilder (JPG, PNG, HEIC, WebP, TIFF): Blob-URL in <img>, eingepasst; Klick oder +/− zoomt.
 * - E-Rechnung (XML): Kernangaben (lib/erechnung.ts), geparst mit DOMParser.
 * - Sonst: Hinweis „keine Vorschau“ und extern öffnen.
 * Mehrere Dateien: ‹ › bzw. ←/→ („1 von 3“). Esc schließt, Tab bleibt im Dialog, der Fokus geht zurück an den Auslöser.
 * Blob-URLs und das pdf.js-Dokument werden beim Wechseln und Schließen freigegeben. Logik: lib/dokumentvorschau.ts. */
import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  FileQuestionMark,
  FileX,
  FolderSearch,
  LoaderCircle,
  Maximize,
  TriangleAlert,
  X,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from 'lucide-react';
import { create } from 'zustand';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist/legacy/build/pdf.mjs';
import jbig2Wasm from 'pdfjs-dist/wasm/jbig2.wasm?url';
import openjpegWasm from 'pdfjs-dist/wasm/openjpeg.wasm?url';
import symbolSchrift from 'pdfjs-dist/standard_fonts/FoxitSymbol.pfb?url';
import dingbatsSchrift from 'pdfjs-dist/standard_fonts/FoxitDingbats.pfb?url';
import { dateiArt } from '../../lib/belege';
import { datumKurz } from '../../lib/buchungen';
import {
  VERAENDERT_TEXT,
  bildMime,
  blaettern,
  buchungHinweis,
  buchungTeile,
  dateiMeta,
  einpassen,
  fehltText,
  hatBuchung,
  istHeic,
  positionText,
  vorschauArt,
  vorschauName,
  zoomSchritt,
  zoomText,
  type Inhalt,
  type VorschauDatei,
} from '../../lib/dokumentvorschau';
import { eBetrag, eRechnungLesen, xmlText, type ERechnung } from '../../lib/erechnung';
import { pdfjsLaden } from '../../lib/erkennung/pdftext';
import { bearbeiten } from '../../lib/erfassen';
import { fehlerText } from '../../lib/fehler';
import { belegInhaltLesen, ladeBelegeZuBuchung, ladeVorschauDateien } from '../../lib/queries/belege';
import { useUi } from '../../store/ui';
import { DateiSymbol, belegAktion } from './BelegDateien';

/* ---------- Öffnen von überall ---------- */

interface Auftrag {
  ids: number[];
  index: number;
  /** aus der Erfassen-Schublade: kein „Zur Buchung …“ (die Buchung ist schon offen) */
  ausSchublade: boolean;
  /** bekommt beim Schließen den Fokus zurück */
  ausloeser: HTMLElement | null;
  n: number;
}

const useVorschau = create<{ auftrag: Auftrag | null }>(() => ({ auftrag: null }));
let zaehler = 0;

/** Vorschau für Belegdateien (belege.id) öffnen, bei mehreren mit Blättern. */
export function dokumentVorschau(
  ids: readonly number[],
  o: { index?: number; ausSchublade?: boolean; ausloeser?: HTMLElement | null } = {},
): void {
  if (!ids.length) return;
  const aktiv = typeof document !== 'undefined' && document.activeElement instanceof HTMLElement ? document.activeElement : null;
  useVorschau.setState({
    auftrag: {
      ids: [...ids],
      index: Math.min(Math.max(o.index ?? 0, 0), ids.length - 1),
      ausSchublade: Boolean(o.ausSchublade),
      ausloeser: o.ausloeser ?? aktiv,
      n: ++zaehler,
    },
  });
}

/** Alle Dateien einer Buchung in der Vorschau (Büroklammer). */
export async function dokumentVorschauZuBuchung(buchungId: number, ausloeser?: HTMLElement | null): Promise<void> {
  try {
    const liste = await ladeBelegeZuBuchung(buchungId);
    if (!liste.length) {
      useUi.getState().toast('An dieser Buchung hängt keine Datei (mehr).', 'info');
      return;
    }
    dokumentVorschau(
      liste.map((b) => b.id),
      { ausloeser },
    );
  } catch (e) {
    useUi.getState().showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
  }
}

/* ---------- pdf.js: WebAssembly-Decoder und Symbolschriften aus dem Bundle (kein Netz) ---------- */

const PDF_DATEIEN: Readonly<Record<string, string>> = {
  'jbig2.wasm': jbig2Wasm,
  'openjpeg.wasm': openjpegWasm,
  'FoxitSymbol.pfb': symbolSchrift,
  'FoxitDingbats.pfb': dingbatsSchrift,
};

/** Liefert pdf.js die Dateien, die es nachlädt (statt einer Basis-URL); alles andere fehlt bewusst (pdf.js weicht aus). */
class PdfDateien {
  async fetch({ filename }: { kind: string; filename: string }): Promise<Uint8Array> {
    const url = PDF_DATEIEN[filename];
    if (!url) throw new Error(`${filename} ist nicht eingebunden.`);
    const antwort = await fetch(url);
    if (!antwort.ok) throw new Error(`${filename} konnte nicht geladen werden.`);
    return new Uint8Array(await antwort.arrayBuffer());
  }
}

/** Größte Zeichenfläche je Seite in Pixeln (WebKit-Grenze für <canvas> mit Abstand) */
const MAX_PIXEL = 16_000_000;
/** „Einpassen“ bei PDFs: Seitenbreite, aber höchstens 150 % (sonst wirkt eine A4-Seite auf breiten Fenstern riesig) */
const PDF_EINPASSEN_MAX = 1.5;

const FOKUSSIERBAR = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

type Zoom = number | 'einpassen';

type Laden<T> = { status: 'laden' } | { status: 'ok'; wert: T } | { status: 'fehler'; text: string };

/* ---------- Dialog ---------- */

export function DokumentVorschau() {
  const auftrag = useVorschau((s) => s.auftrag);
  const [shown, setShown] = useState(false);
  const [index, setIndex] = useState(0);
  const [dateien, setDateien] = useState<Laden<VorschauDatei[]>>({ status: 'laden' });
  const [inhalt, setInhalt] = useState<Laden<Inhalt>>({ status: 'laden' });
  const [zoom, setZoom] = useState<Zoom>('einpassen');
  /** tatsächlicher Maßstab (eingepasst bzw. gewählt), meldet die Ansicht */
  const [massstab, setMassstab] = useState(1);
  const box = useRef<HTMLElement>(null);
  const schliessenKnopf = useRef<HTMLButtonElement>(null);
  const ausloeser = useRef<HTMLElement | null>(null);

  const liste = dateien.status === 'ok' ? dateien.wert : [];
  const datei: VorschauDatei | null = liste[index] ?? null;
  const anzahl = liste.length;
  const art = datei ? vorschauArt(vorschauName(datei), datei.mime) : 'keine';

  const schliessen = useCallback(() => {
    useVorschau.setState({ auftrag: null });
    setShown(false);
    const ziel = ausloeser.current;
    ausloeser.current = null;
    if (ziel?.isConnected) ziel.focus({ preventScroll: true });
  }, []);

  // neuer Auftrag: Dateien laden, einblenden, Fokus in den Dialog
  useEffect(() => {
    if (!auftrag) return;
    let aktiv = true;
    ausloeser.current = auftrag.ausloeser;
    setIndex(auftrag.index);
    setDateien({ status: 'laden' });
    setShown(false);
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        if (!aktiv) return;
        setShown(true);
        schliessenKnopf.current?.focus({ preventScroll: true });
      }),
    );
    ladeVorschauDateien(auftrag.ids).then(
      (wert) => {
        if (aktiv) setDateien(wert.length ? { status: 'ok', wert } : { status: 'fehler', text: 'Die Datei gibt es nicht (mehr).' });
      },
      (e: unknown) => {
        if (aktiv) setDateien({ status: 'fehler', text: fehlerText(e) });
      },
    );
    return () => {
      aktiv = false;
      cancelAnimationFrame(raf);
    };
  }, [auftrag]);

  // Inhalt der gezeigten Datei lesen (Rust); beim Blättern neu, veraltete Antworten fallen weg
  const dateiId = datei?.id ?? null;
  useEffect(() => {
    setZoom('einpassen');
    if (dateiId == null) return;
    let aktiv = true;
    setInhalt({ status: 'laden' });
    belegInhaltLesen(dateiId).then(
      (wert) => {
        if (aktiv) setInhalt({ status: 'ok', wert });
      },
      (e: unknown) => {
        if (aktiv) setInhalt({ status: 'fehler', text: fehlerText(e) });
      },
    );
    return () => {
      aktiv = false;
    };
  }, [dateiId, auftrag?.n]);

  // beim Schließen den Inhalt (bis 50 MB) loslassen
  useEffect(() => {
    if (!auftrag) setInhalt({ status: 'laden' });
  }, [auftrag]);

  const zoomen = useCallback(
    (richtung: -1 | 1 | 0) => {
      if (richtung === 0) setZoom('einpassen');
      else setZoom(zoomSchritt(massstab, richtung));
    },
    [massstab],
  );

  // Tastatur im Einfangmodus: Esc, ←/→, Tab-Falle, ⌘+/⌘−/⌘0; Kürzel der Seite bzw. Schublade dahinter sind gesperrt
  useEffect(() => {
    if (!auftrag) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        schliessen();
        return;
      }
      if (e.key === 'Tab') {
        e.stopPropagation();
        const el = box.current ? Array.from(box.current.querySelectorAll<HTMLElement>(FOKUSSIERBAR)) : [];
        if (!el.length) {
          e.preventDefault();
          return;
        }
        const erstes = el[0];
        const letztes = el[el.length - 1];
        const aktiv = document.activeElement;
        if (!box.current?.contains(aktiv) || (e.shiftKey && aktiv === erstes) || (!e.shiftKey && aktiv === letztes)) {
          e.preventDefault();
          (e.shiftKey ? letztes : erstes).focus();
        }
        return;
      }
      const meta = e.metaKey || e.ctrlKey;
      if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !meta && !e.altKey && anzahl > 1) {
        e.preventDefault();
        e.stopPropagation();
        setIndex((i) => blaettern(i, anzahl, e.key === 'ArrowLeft' ? -1 : 1));
        return;
      }
      if (meta) {
        e.stopPropagation(); // keine Kürzel der Seite/Schublade hinter dem Dialog
        if (art !== 'pdf' && art !== 'bild') return;
        if (e.key === '+' || e.key === '=') {
          e.preventDefault();
          zoomen(1);
        } else if (e.key === '-') {
          e.preventDefault();
          zoomen(-1);
        } else if (e.key === '0') {
          e.preventDefault();
          zoomen(0);
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [auftrag, schliessen, anzahl, art, zoomen]);

  if (!auftrag) return null;

  const name = datei ? vorschauName(datei) : 'Beleg';
  const fehlt = inhalt.status === 'ok' && inhalt.wert.status === 'fehlt';
  const teile = datei ? buchungTeile(datei) : null;
  const hinweis = datei ? buchungHinweis(datei) : null;
  const zurBuchung = datei && !auftrag.ausSchublade && hatBuchung(datei) ? datei : null;
  const zoomBar = inhalt.status === 'ok' && inhalt.wert.status !== 'fehlt' && (art === 'pdf' || art === 'bild');

  return createPortal(
    <div className={`overlay dv-overlay ${shown ? 'open' : ''}`}>
      <div className="drawer-backdrop" onClick={schliessen} />
      <aside ref={box} tabIndex={-1} className="drawer dv-dialog" role="dialog" aria-modal="true" aria-labelledby="dv-titel">
        <header className="drawer-head dv-kopf">
          <h2 id="dv-titel">
            <DateiSymbol art={datei ? dateiArt(name, datei.mime) : 'datei'} />
            <span>
              <span className="dv-name" title={name}>
                {name}
              </span>
              <small>{datei ? [dateiMeta(datei), 'unveränderbar'].join(' · ') : 'Wird geladen …'}</small>
            </span>
          </h2>
          {anzahl > 1 ? (
            <div className="dv-blaettern" role="group" aria-label="Dateien der Buchung">
              <button type="button" className="icon-btn sm" title="Vorherige Datei (←)" aria-label="Vorherige Datei" disabled={index <= 0} onClick={() => setIndex((i) => blaettern(i, anzahl, -1))}>
                <ChevronLeft />
              </button>
              <span className="dv-pos" aria-live="polite">
                {positionText(index, anzahl)}
              </span>
              <button
                type="button"
                className="icon-btn sm"
                title="Nächste Datei (→)"
                aria-label="Nächste Datei"
                disabled={index >= anzahl - 1}
                onClick={() => setIndex((i) => blaettern(i, anzahl, 1))}
              >
                <ChevronRight />
              </button>
            </div>
          ) : null}
          <button ref={schliessenKnopf} type="button" className="icon-btn" onClick={schliessen} title="Schließen (Esc)" aria-label="Schließen">
            <X />
          </button>
        </header>

        <div className="dv-leiste">
          <p className="dv-buchung">
            {teile ? (
              <>
                {teile.map((t, i) => (
                  <span key={i} className={i === 2 ? 'num' : undefined}>
                    {t}
                  </span>
                ))}
              </>
            ) : null}
            {hinweis ? <span className="dv-buchung-hinweis">{hinweis}</span> : null}
          </p>
          <div className="dv-aktionen">
            {zurBuchung ? (
              <button
                type="button"
                className="btn subtle"
                title="Vorschau schließen und die Buchung in der Erfassen-Schublade öffnen"
                onClick={() => {
                  const id = zurBuchung.buchung_id;
                  schliessen();
                  if (id != null) bearbeiten(id);
                }}
              >
                Zur Buchung {zurBuchung.buchung_nummer}
                <ArrowRight />
              </button>
            ) : null}
            <button
              type="button"
              className="btn ghost"
              disabled={!datei || fehlt}
              title="Mit dem Standardprogramm öffnen (z. B. Vorschau) – zum Drucken oder Durchsuchen"
              onClick={() => datei && belegAktion('oeffnen', datei.id)}
            >
              <ExternalLink />
              In Vorschau öffnen
            </button>
            <button type="button" className="btn ghost" disabled={!datei || fehlt} onClick={() => datei && belegAktion('zeigen', datei.id)}>
              <FolderSearch />
              Im Finder zeigen
            </button>
          </div>
        </div>

        <div className="dv-inhalt">
          {dateien.status === 'fehler' ? (
            <Meldung icon={FileX} titel="Die Datei lässt sich nicht zeigen." text={dateien.text} />
          ) : !datei || inhalt.status === 'laden' ? (
            <div className="dv-laden" role="status">
              <LoaderCircle className="ic spin" />
              Datei wird gelesen …
            </div>
          ) : inhalt.status === 'fehler' ? (
            <Meldung icon={FileX} titel="Die Datei lässt sich nicht lesen." text={inhalt.text} />
          ) : inhalt.wert.status === 'fehlt' ? (
            <FehltMeldung datei={datei} />
          ) : (
            <>
              {inhalt.wert.status === 'veraendert' ? (
                <div className="set-note warn dv-warnung" role="alert">
                  <TriangleAlert />
                  <span>{VERAENDERT_TEXT}</span>
                </div>
              ) : null}
              <Ansicht key={datei.id} datei={datei} daten={inhalt.wert.daten} zoom={zoom} setZoom={setZoom} onMassstab={setMassstab} />
            </>
          )}
          {zoomBar ? (
            <div className="dv-zoom" role="group" aria-label="Zoom">
              <button type="button" className="icon-btn sm" title="Verkleinern (⌘−)" aria-label="Verkleinern" onClick={() => zoomen(-1)}>
                <ZoomOut />
              </button>
              <span className="dv-zoom-wert num">{zoomText(massstab)}</span>
              <button type="button" className="icon-btn sm" title="Vergrößern (⌘+)" aria-label="Vergrößern" onClick={() => zoomen(1)}>
                <ZoomIn />
              </button>
              <button
                type="button"
                className={`icon-btn sm ${zoom === 'einpassen' ? 'active' : ''}`}
                title="Einpassen (⌘0)"
                aria-label="Einpassen"
                aria-pressed={zoom === 'einpassen'}
                onClick={() => zoomen(0)}
              >
                <Maximize />
              </button>
            </div>
          ) : null}
        </div>
      </aside>
    </div>,
    document.body,
  );
}

/* ---------- Inhalt je Art ---------- */

interface AnsichtProps {
  datei: VorschauDatei;
  daten: Uint8Array;
  zoom: Zoom;
  setZoom: (z: Zoom) => void;
  onMassstab: (m: number) => void;
}

function Ansicht(p: AnsichtProps) {
  const name = vorschauName(p.datei);
  const art = vorschauArt(name, p.datei.mime);
  if (art === 'pdf') return <PdfAnsicht {...p} />;
  if (art === 'bild') return <BildAnsicht {...p} />;
  if (art === 'xml') return <XmlAnsicht datei={p.datei} daten={p.daten} />;
  return (
    <Meldung icon={FileQuestionMark} titel="Für diese Datei gibt es keine Vorschau" text="Mit „In Vorschau öffnen“ zeigt das passende Programm sie an.">
      <ExternOeffnen id={p.datei.id} />
    </Meldung>
  );
}

function ExternOeffnen({ id }: { id: number }) {
  return (
    <button type="button" className="btn subtle" onClick={() => belegAktion('oeffnen', id)}>
      <ExternalLink />
      In Vorschau öffnen
    </button>
  );
}

function Meldung({ icon: Icon, titel, text, children }: { icon: LucideIcon; titel: string; text?: string; children?: ReactNode }) {
  return (
    <div className="empty dv-meldung">
      <Icon />
      <b>{titel}</b>
      {text ? <span>{text}</span> : null}
      {children}
    </div>
  );
}

function FehltMeldung({ datei }: { datei: VorschauDatei }) {
  const t = fehltText(datei);
  return (
    <div className="dv-meldung-box">
      <div className="set-note warn" role="alert">
        <TriangleAlert />
        <span>
          <b>{t.titel}</b> {t.fund}. {t.rat}
        </span>
      </div>
    </div>
  );
}

/** Platz im Inhaltsbereich (für „Einpassen“), folgt der Fenstergröße. */
function usePlatz(ref: RefObject<HTMLElement | null>): { breite: number; hoehe: number } {
  const [platz, setPlatz] = useState({ breite: 0, hoehe: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const messen = () => {
      const s = getComputedStyle(el);
      const px = parseFloat(s.paddingLeft) + parseFloat(s.paddingRight);
      const py = parseFloat(s.paddingTop) + parseFloat(s.paddingBottom);
      setPlatz({ breite: Math.max(0, el.clientWidth - px), hoehe: Math.max(0, el.clientHeight - py) });
    };
    messen();
    const ro = new ResizeObserver(messen);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return platz;
}

/* ---------- PDF (pdf.js auf Canvas) ---------- */

interface Seitengroesse {
  w: number;
  h: number;
}

function PdfAnsicht({ daten, zoom, onMassstab }: AnsichtProps) {
  const scroller = useRef<HTMLDivElement>(null);
  const [wurzel, setWurzel] = useState<HTMLDivElement | null>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [seiten, setSeiten] = useState<Seitengroesse[]>([]);
  const [fehler, setFehler] = useState<string | null>(null);
  const platz = usePlatz(scroller);

  useEffect(() => {
    let aktiv = true;
    let aufgabe: PDFDocumentLoadingTask | null = null;
    setDoc(null);
    setSeiten([]);
    setFehler(null);
    (async () => {
      const pdfjs = await pdfjsLaden();
      if (!aktiv) return;
      aufgabe = pdfjs.getDocument({
        // Kopie: pdf.js übergibt den Puffer an den Worker
        data: daten.slice(),
        BinaryDataFactory: PdfDateien,
        useWorkerFetch: false,
        stopAtErrors: false,
        enableXfa: false,
        verbosity: pdfjs.VerbosityLevel.ERRORS,
      });
      const d = await aufgabe.promise;
      if (!aktiv) return;
      setDoc(d);
      const g: Seitengroesse[] = [];
      for (let i = 1; i <= d.numPages; i++) {
        const vp = (await d.getPage(i)).getViewport({ scale: 1 });
        if (!aktiv) return;
        g.push({ w: vp.width, h: vp.height });
        if (i === 1 || i % 10 === 0 || i === d.numPages) setSeiten([...g]);
      }
    })().catch((e: unknown) => {
      if (!aktiv) return;
      const name = e instanceof Error ? e.name : '';
      setFehler(
        name === 'PasswordException'
          ? 'Das PDF ist passwortgeschützt – mit „In Vorschau öffnen“ lässt es sich mit Passwort ansehen.'
          : `Das PDF ließ sich nicht darstellen: ${fehlerText(e)}`,
      );
    });
    return () => {
      aktiv = false;
      void aufgabe?.destroy();
    };
  }, [daten]);

  const breiteste = seiten.reduce((m, s) => Math.max(m, s.w), 0);
  const massstab = zoom === 'einpassen' ? einpassen(platz.breite, breiteste, PDF_EINPASSEN_MAX) : zoom;
  useEffect(() => {
    if (breiteste > 0) onMassstab(massstab);
  }, [massstab, breiteste, onMassstab]);

  if (fehler) return <Meldung icon={FileX} titel="Keine Vorschau" text={fehler} />;
  return (
    <div
      ref={(el) => {
        scroller.current = el;
        setWurzel(el);
      }}
      className="dv-pdf"
      tabIndex={0}
      aria-label="Seiten des PDFs"
      aria-busy={!doc}
    >
      {!doc || !seiten.length ? (
        <div className="dv-laden" role="status">
          <LoaderCircle className="ic spin" />
          PDF wird geöffnet …
        </div>
      ) : (
        seiten.map((s, i) => (
          <PdfSeite key={i} doc={doc} nr={i + 1} anzahl={doc.numPages} groesse={s} massstab={massstab} wurzel={wurzel} />
        ))
      )}
    </div>
  );
}

function PdfSeite({
  doc,
  nr,
  anzahl,
  groesse,
  massstab,
  wurzel,
}: {
  doc: PDFDocumentProxy;
  nr: number;
  anzahl: number;
  groesse: Seitengroesse;
  massstab: number;
  wurzel: HTMLElement | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [nah, setNah] = useState(nr <= 2);

  // nur Seiten in der Nähe des sichtbaren Bereichs zeichnen
  useEffect(() => {
    const el = box.current;
    if (!el || !wurzel) return;
    const io = new IntersectionObserver((e) => setNah(e.some((x) => x.isIntersecting)), { root: wurzel, rootMargin: '1200px 0px' });
    io.observe(el);
    return () => io.disconnect();
  }, [wurzel]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const freigeben = () => {
      for (const c of Array.from(el.querySelectorAll('canvas'))) {
        c.width = 0;
        c.height = 0;
      }
      el.replaceChildren();
    };
    if (!nah) {
      freigeben();
      return;
    }
    let aktiv = true;
    let aufgabe: RenderTask | null = null;
    (async () => {
      const seite = await doc.getPage(nr);
      if (!aktiv) return;
      const dpr = window.devicePixelRatio || 1;
      let pixel = massstab * dpr;
      if (groesse.w * groesse.h * pixel * pixel > MAX_PIXEL) pixel = Math.sqrt(MAX_PIXEL / (groesse.w * groesse.h));
      const vp = seite.getViewport({ scale: pixel });
      // in eine neue Fläche zeichnen und erst danach tauschen (kein Aufblitzen beim Zoomen)
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      c.className = 'dv-canvas';
      aufgabe = seite.render({ canvas: c, viewport: vp });
      await aufgabe.promise;
      if (!aktiv) {
        c.width = 0;
        c.height = 0;
        return;
      }
      freigeben();
      el.appendChild(c);
    })().catch(() => {
      /* abgebrochen (Zoom, Blättern) bzw. Seite defekt – die leere Seite bleibt stehen */
    });
    return () => {
      aktiv = false;
      aufgabe?.cancel();
    };
  }, [doc, nr, nah, massstab, groesse]);

  // beim Verlassen Speicher freigeben
  useEffect(() => {
    const el = box.current;
    return () => {
      for (const c of Array.from(el?.querySelectorAll('canvas') ?? [])) {
        c.width = 0;
        c.height = 0;
      }
    };
  }, []);

  return (
    <div
      ref={box}
      className="dv-seite"
      role="img"
      aria-label={anzahl > 1 ? `Seite ${nr} von ${anzahl}` : 'Seite 1'}
      style={{ width: Math.round(groesse.w * massstab), height: Math.round(groesse.h * massstab) }}
    />
  );
}

/* ---------- Bilder ---------- */

function BildAnsicht({ datei, daten, zoom, setZoom, onMassstab }: AnsichtProps) {
  const name = vorschauName(datei);
  const mime = bildMime(name, datei.mime);
  const scroller = useRef<HTMLDivElement>(null);
  const platz = usePlatz(scroller);
  const [url, setUrl] = useState<string | null>(null);
  const [natur, setNatur] = useState<{ w: number; h: number } | null>(null);
  const [kaputt, setKaputt] = useState(false);

  // Blob-URL je Datei, beim Wechseln und Schließen freigeben
  useEffect(() => {
    const u = URL.createObjectURL(new Blob([daten.slice()], { type: mime }));
    setUrl(u);
    setNatur(null);
    setKaputt(false);
    return () => URL.revokeObjectURL(u);
  }, [daten, mime]);

  const fit = natur ? Math.min(einpassen(platz.breite, natur.w, 1), platz.hoehe > 0 ? platz.hoehe / natur.h : 1, 1) : 1;
  const massstab = zoom === 'einpassen' ? fit : zoom;
  useEffect(() => {
    if (natur) onMassstab(massstab);
  }, [massstab, natur, onMassstab]);

  if (kaputt) {
    return (
      <Meldung
        icon={FileX}
        titel={istHeic(name, datei.mime) ? 'Dieses HEIC-Foto kann Kladdy auf diesem Mac nicht anzeigen.' : 'Das Bild lässt sich nicht anzeigen.'}
        text="Mit „In Vorschau öffnen“ zeigt die Vorschau-App es an."
      >
        <ExternOeffnen id={datei.id} />
      </Meldung>
    );
  }

  const klick = (e: ReactMouseEvent) => {
    e.preventDefault();
    if (zoom === 'einpassen') setZoom(fit < 0.999 ? 1 : zoomSchritt(fit, 1));
    else setZoom('einpassen');
  };

  return (
    <div ref={scroller} className={`dv-bild ${zoom === 'einpassen' ? 'eingepasst' : 'gezoomt'}`} tabIndex={0} aria-label="Bild">
      {url ? (
        <img
          src={url}
          alt={name}
          draggable={false}
          onLoad={(e) => setNatur({ w: e.currentTarget.naturalWidth || 1, h: e.currentTarget.naturalHeight || 1 })}
          onError={() => setKaputt(true)}
          onClick={klick}
          title={zoom === 'einpassen' ? 'Klicken zum Vergrößern' : 'Klicken zum Einpassen'}
          className={natur ? undefined : 'dv-bild-laedt'}
          style={natur ? { width: Math.round(natur.w * massstab), height: Math.round(natur.h * massstab) } : undefined}
        />
      ) : null}
    </div>
  );
}

/* ---------- E-Rechnung (XML) ---------- */

type XmlErgebnis = { status: 'ok'; r: ERechnung } | { status: 'unbekannt' } | { status: 'kaputt' };

function xmlLesen(daten: Uint8Array): XmlErgebnis {
  const doc = new DOMParser().parseFromString(xmlText(daten), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) return { status: 'kaputt' };
  const r = eRechnungLesen(doc.documentElement);
  return r ? { status: 'ok', r } : { status: 'unbekannt' };
}

const MAX_POSITIONEN = 200;

function XmlAnsicht({ datei, daten }: { datei: VorschauDatei; daten: Uint8Array }) {
  const erg = useMemo(() => xmlLesen(daten), [daten]);
  if (erg.status !== 'ok') {
    return (
      <Meldung
        icon={FileQuestionMark}
        titel={erg.status === 'kaputt' ? 'Die XML-Datei ist nicht lesbar.' : 'Diese XML-Datei ist keine bekannte E-Rechnung.'}
        text="Kladdy liest XRechnung (UBL und CII) und ZUGFeRD/Factur-X. Mit „In Vorschau öffnen“ zeigt ein anderes Programm die Datei."
      >
        <ExternOeffnen id={datei.id} />
      </Meldung>
    );
  }
  const { r } = erg;
  const w = r.waehrung;
  const angaben: [string, string | null][] = [
    ['Absender', r.absender],
    ['Empfänger', r.empfaenger],
    ['Rechnungsnummer', r.nummer],
    ['Rechnungsdatum', r.datum ? datumKurz(r.datum) : null],
    ['Fällig am', r.faellig ? datumKurz(r.faellig) : null],
  ];
  const summen: [string, number | null, boolean?][] = [
    ['Netto', r.netto_cent],
    ['Umsatzsteuer', r.steuer_cent],
    ['Gesamt', r.gesamt_cent, true],
  ];
  if (r.zahlbetrag_cent != null) summen.push(['Zu zahlen', r.zahlbetrag_cent, true]);
  const pos = r.positionen.slice(0, MAX_POSITIONEN);
  return (
    <div className="dv-xml">
      <article className="card dv-xml-karte" aria-label="Kernangaben der E-Rechnung">
        <div className="dv-xml-kopf">
          <b>
            {r.art}
            {r.nummer ? ` ${r.nummer}` : ''}
          </b>
          <span className="badge">{r.format}</span>
        </div>
        <dl className="dv-xml-daten">
          {angaben
            .filter(([, v]) => v)
            .map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
        </dl>
        {pos.length ? (
          <table className="fin-table dv-xml-pos">
            <thead>
              <tr>
                <th className="l">Position</th>
                <th>Menge</th>
                <th>Betrag (netto)</th>
              </tr>
            </thead>
            <tbody>
              {pos.map((p, i) => (
                <tr key={i}>
                  <td className="l">{p.text}</td>
                  <td className="num">{[p.menge, p.einheit].filter(Boolean).join(' ') || '—'}</td>
                  <td className="num">{eBetrag(p.betrag_cent, w)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        {r.positionen.length > pos.length ? <p className="hint">… und {r.positionen.length - pos.length} weitere Positionen</p> : null}
        <dl className="dv-xml-summen">
          {summen
            .filter(([, v]) => v != null)
            .map(([k, v, stark]) => (
              <div key={k} className={stark ? 'stark' : undefined}>
                <dt>{k}</dt>
                <dd className="num">{eBetrag(v, w)}</dd>
              </div>
            ))}
        </dl>
        <p className="hint">
          Kurzübersicht der Kernangaben. Maßgeblich ist die XML-Datei selbst – vollständig mit „In Vorschau öffnen“ bzw. einem
          E-Rechnungs-Programm.
        </p>
      </article>
    </div>
  );
}

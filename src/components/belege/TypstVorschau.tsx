/* Live-Vorschau eines Belegs mit dem Typst-Satz (ANLEITUNG §7.8): dieselbe Engine und dieselben Vorlagen wie das PDF,
 * also genau das, was gedruckt wird. Ersetzt in Beleg-Maske und Erfassen-Schublade das HTML-Blatt (Blatt.tsx; die
 * Vorlagen-Seite zeigt bis Phase 2b weiter das HTML-Blatt).
 * - Rust setzt eine SVG je Seite (`beleg_vorschau`); gezeigt als <img> aus einer Blob-URL (kein HTML aus dem Satz im
 *   DOM, Skripte in SVG laufen in <img> nie).
 * - Eingaben werden ~150 ms gesammelt (Tippen setzt nicht bei jedem Zeichen neu); veraltete Antworten fallen weg.
 * - Schlägt der Satz fehl, bleibt die letzte gelungene Vorschau stehen, darunter die Meldung auf Deutsch.
 * - Logo-Bytes nur, wenn die Vorlage das Logo zeigt (logoBytes merkt sie sich je Name).
 * Farben nur über Tokens (styles/blatt.css), die Größe ist Geometrie (Inline-Stil wie in BlattVorschau). */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, ScanSearch, TriangleAlert } from 'lucide-react';
import { fehlerText } from '../../lib/fehler';
import { logoBytes } from '../../lib/queries/firmenlogo';
import { inTauri } from '../../lib/menu';
import { belegVorschauTypst } from '../../lib/typst/befehle';
import { belegDruck } from '../../lib/typst/druck';
import type { BelegVorlage } from '../../lib/vorlagen/abschnitte';
import type { BelegDokument } from '../../lib/vorlagen/dokument';
import { Drawer } from '../ui/Drawer';

/** Wartezeit nach der letzten Änderung, bevor neu gesetzt wird */
export const VORSCHAU_VERZUG_MS = 150;
/** Breite eines Blatts (A4 hoch und A5 quer sind beide 210 mm breit) in CSS-Pixeln bei 100 % */
const BLATT_BREITE_PX = (210 / 25.4) * 96;

interface Props {
  doc: BelegDokument;
  vorlage: BelegVorlage;
  /** Akzentfarbe der App ('#rrggbb'); gilt, wenn die Vorlage keine eigene hat */
  akzent: string;
  /** höchstens so groß wie 100 % × maxScale */
  maxScale?: number;
  className?: string;
}

/** Logo-Bytes (logoBytes merkt sie sich je Name); null = keins oder nicht lesbar (Vorschau dann ohne Logo). */
const logoLaden = (name: string | null | undefined): Promise<Uint8Array | null> => (name ? logoBytes(name).catch(() => null) : Promise.resolve(null));

interface Stand {
  /** Blob-URLs der Seiten (letzte gelungene Vorschau) */
  seiten: string[];
  fehler: string | null;
  laeuft: boolean;
}

export function TypstVorschau({ doc, vorlage, akzent, maxScale = 1.5, className = '' }: Props) {
  const [stand, setStand] = useState<Stand>({ seiten: [], fehler: null, laeuft: true });
  const auftrag = useRef(0);
  const seitenRef = useRef<string[]>([]);
  // Schlüssel der Eingaben: neu setzen nur, wenn sich am Beleg, an der Vorlage oder der Farbe etwas ändert
  const schluessel = useMemo(() => JSON.stringify([doc, vorlage, akzent]), [doc, vorlage, akzent]);
  const eingaben = useRef({ doc, vorlage, akzent });
  eingaben.current = { doc, vorlage, akzent };

  useEffect(() => {
    if (!inTauri()) {
      setStand({ seiten: [], fehler: 'Die Vorschau setzt die App selbst – im Browser gibt es sie nicht.', laeuft: false });
      return;
    }
    const nr = ++auftrag.current;
    setStand((s) => (s.laeuft ? s : { ...s, laeuft: true }));
    const t = window.setTimeout(async () => {
      const { doc: d, vorlage: v, akzent: a } = eingaben.current;
      try {
        const logo = v.gestaltung.logo ? await logoLaden(d.logo) : null;
        const svgs = await belegVorschauTypst(belegDruck(d, v, { akzent: a, logo }));
        if (nr !== auftrag.current) return;
        const urls = svgs.map((svg) => URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' })));
        for (const u of seitenRef.current) URL.revokeObjectURL(u);
        seitenRef.current = urls;
        setStand({ seiten: urls, fehler: null, laeuft: false });
      } catch (e) {
        if (nr !== auftrag.current) return;
        setStand((s) => ({ ...s, fehler: fehlerText(e), laeuft: false }));
      }
    }, VORSCHAU_VERZUG_MS);
    return () => window.clearTimeout(t);
  }, [schluessel]);

  // Blob-URLs beim Verlassen freigeben
  useEffect(
    () => () => {
      auftrag.current++;
      for (const u of seitenRef.current) URL.revokeObjectURL(u);
      seitenRef.current = [];
    },
    [],
  );

  const breite = Math.round(BLATT_BREITE_PX * maxScale);
  return (
    <div className={`sheet-desk tv-desk ${stand.laeuft ? 'is-laeuft' : ''} ${className}`.trim()} aria-busy={stand.laeuft}>
      {stand.seiten.length ? (
        <div className="tv-stage" style={{ maxWidth: breite }}>
          {stand.seiten.map((url, i) => (
            <img key={url} className="tv-seite" src={url} alt={stand.seiten.length > 1 ? `Seite ${i + 1} von ${stand.seiten.length}` : 'Vorschau des Belegs'} draggable={false} />
          ))}
        </div>
      ) : !stand.fehler ? (
        <div className="tv-leer" style={{ maxWidth: breite }}>
          Vorschau wird gesetzt …
        </div>
      ) : null}
      {stand.fehler ? (
        <p className="tv-fehler" role="status">
          <TriangleAlert />
          <span>
            {stand.seiten.length ? 'Die Vorschau zeigt den letzten gelungenen Stand. ' : ''}
            {stand.fehler}
          </span>
        </p>
      ) : null}
    </div>
  );
}

/** „Groß ansehen“: dieselbe Vorschau in Lesegröße in einem Dialog (wie BlattGross, nur lesen). */
export function TypstGross({ titel = 'Beleg in Lesegröße', kompakt = false, ...props }: Omit<Props, 'maxScale' | 'className'> & { titel?: string; kompakt?: boolean }) {
  const [offen, setOffen] = useState(false);
  return (
    <>
      <button
        type="button"
        className={kompakt ? 'btn ghost icon-only' : 'btn ghost'}
        title="Groß ansehen – das Blatt in Lesegröße, z. B. um Pflichtangaben und Fußzeile zu lesen"
        aria-label={kompakt ? 'Groß ansehen' : undefined}
        onClick={() => setOffen(true)}
      >
        <Maximize2 />
        {kompakt ? null : 'Groß ansehen'}
      </button>
      <Drawer open={offen} onClose={() => setOffen(false)} title={titel} icon={ScanSearch} width={900} className="blatt-gross">
        {offen ? <TypstVorschau {...props} maxScale={1.6} className="blatt-gross-desk" /> : null}
      </Drawer>
    </>
  );
}

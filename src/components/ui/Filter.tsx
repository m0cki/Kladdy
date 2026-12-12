/* „Filter“-Knopf mit Popover und entfernbaren Chips der aktiven Filter (§9.4, Entscheidung vom 12.12.2026).
 * Eine Komponente für Ein- & Ausgänge, Belege und Kunden: Knopf mit Bläschen (Anzahl aktiver Filter), Popover mit
 * Abschnitten (Haken-Liste mit Zählern, Auswahl-Chips, Schalter), Fuß „Zurücksetzen · Fertig“; Klick daneben oder Esc
 * schließt. Darunter in der Leiste „Gefiltert:“ mit je einem Chip zum Entfernen. Die Logik steht je Seite in lib/. */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Funnel, RotateCcw, X } from 'lucide-react';

const zahl = (n: number) => new Intl.NumberFormat('de-DE').format(n);

export function FilterKnopf({
  anzahl,
  onZuruecksetzen,
  children,
  titel = 'Weitere Filter',
}: {
  /** aktive Filter im Popover (Bläschen) */
  anzahl: number;
  onZuruecksetzen: () => void;
  children: ReactNode;
  titel?: string;
}) {
  const [auf, setAuf] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!auf) return;
    const klick = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setAuf(false);
    };
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAuf(false);
      }
    };
    document.addEventListener('mousedown', klick);
    window.addEventListener('keydown', taste, true);
    return () => {
      document.removeEventListener('mousedown', klick);
      window.removeEventListener('keydown', taste, true);
    };
  }, [auf]);

  return (
    <div className="flt" ref={box}>
      <button type="button" className={`btn subtle flt-btn ${anzahl ? 'on' : ''}`} aria-expanded={auf} aria-haspopup="dialog" onClick={() => setAuf((a) => !a)}>
        <Funnel />
        Filter
        {anzahl ? <span className="flt-badge">{zahl(anzahl)}</span> : null}
      </button>
      {auf ? (
        <div className="flt-pop" role="dialog" aria-label={titel}>
          {children}
          <div className="flt-foot">
            <button type="button" className="link" onClick={onZuruecksetzen}>
              <RotateCcw />
              Zurücksetzen
            </button>
            <button type="button" className="btn subtle" onClick={() => setAuf(false)}>
              Fertig
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

/** Abschnitt im Popover; ohne Titel nur die Trennlinie. */
export function FilterAbschnitt({ titel, children }: { titel?: string; children: ReactNode }) {
  return (
    <div className="flt-sec">
      {titel ? <h4>{titel}</h4> : null}
      {children}
    </div>
  );
}

/** Haken-Liste (Mehrfachauswahl) mit Zähler je Eintrag; Einträge ohne Treffer gedämpft. */
export function FilterHaken<T extends string | number>({
  optionen,
  gewaehlt,
  onUmschalten,
}: {
  /** `vor`: kleines Zeichen vor dem Text (z. B. Kategorie-Punkt) */
  optionen: readonly { value: T; label: string; vor?: ReactNode; anzahl: number }[];
  gewaehlt: readonly T[];
  onUmschalten: (value: T) => void;
}) {
  return (
    <div className="flt-liste">
      {optionen.map((o) => {
        const an = gewaehlt.includes(o.value);
        return (
          <label key={String(o.value)} className={`flt-check ${!o.anzahl && !an ? 'zero' : ''}`}>
            <input type="checkbox" checked={an} onChange={() => onUmschalten(o.value)} />
            {o.vor}
            <span>{o.label}</span>
            <small className="num">{zahl(o.anzahl)}</small>
          </label>
        );
      })}
    </div>
  );
}

/** Einfachauswahl als Chips (erster Eintrag meist „Alle“). */
export function FilterWahl<T extends string | number>({
  optionen,
  wert,
  onChange,
}: {
  optionen: readonly { value: T; label: ReactNode; titel?: string }[];
  wert: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="chips flt-chips">
      {optionen.map((o) => (
        <button key={String(o.value)} type="button" className={`chip ${wert === o.value ? 'on' : ''}`} title={o.titel} aria-pressed={wert === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Schalter-Zeile im Popover (z. B. „Stornierte anzeigen“), darunter klein ein Zähler oder Hinweis. */
export function FilterSchalter({ label, klein, an, onChange }: { label: string; klein?: ReactNode; an: boolean; onChange: (an: boolean) => void }) {
  return (
    <label className="toggle-row flt-schalter">
      <span>
        {label}
        {klein ? <small>{klein}</small> : null}
      </span>
      <span className="switch">
        <input type="checkbox" checked={an} onChange={(e) => onChange(e.target.checked)} />
        <span />
      </span>
    </label>
  );
}

export interface AktiverFilter {
  key: string;
  /** Inhalt des Chips (Icon + Text) */
  inhalt: ReactNode;
  weg: () => void;
}

/** Zeile „Gefiltert:“ mit entfernbaren Chips; ab zwei Chips „alle entfernen“. Nichts aktiv ⇒ nichts. */
export function AktiveFilter({ filter, onAlleEntfernen, className = '' }: { filter: readonly AktiverFilter[]; onAlleEntfernen: () => void; className?: string }) {
  if (!filter.length) return null;
  return (
    <div className={`flt-aktiv ${className}`}>
      <span className="flt-aktiv-l">Gefiltert:</span>
      {filter.map((f) => (
        <button key={f.key} type="button" className="chip on" title="Filter entfernen" onClick={f.weg}>
          {f.inhalt}
          <X />
        </button>
      ))}
      {filter.length > 1 ? (
        <button type="button" className="link" onClick={onAlleEntfernen}>
          alle entfernen
        </button>
      ) : null}
    </div>
  );
}

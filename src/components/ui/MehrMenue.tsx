/* „⋯“-Menü einer Zeile (Termine, Ein- & Ausgänge): Popover am <body>, am Knopf ausgerichtet (unten rechtsbündig, sonst
 * darüber). Einträge mit Text (fett) und optionaler Unterzeile, Trenner, gefährliche Einträge rot (neg), Infozeilen
 * (nicht wählbar, z. B. der Grund einer Sperre). Tastatur: der Knopf öffnet mit Enter/Leertaste, der erste Eintrag hat
 * den Fokus, Pfeile ↑/↓ (Pos1/Ende) wandern, Esc schließt und gibt den Fokus an den Knopf zurück, Tab schließt.
 * Schließt bei Klick daneben und wenn der Knopf aus dem Bild scrollt. Stil: .mehr-menue in components.css. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { Lock, type LucideIcon } from 'lucide-react';

export interface MehrPunkt<A extends string> {
  aktion: A;
  label: string;
  sub?: string;
  neg?: boolean;
  icon: LucideIcon;
}

export type MehrEintrag<A extends string> = MehrPunkt<A> | { trenner: true } | { info: string };

export function MehrMenue<A extends string>({
  anker,
  punkte,
  titel,
  onZu,
  onWahl,
}: {
  anker: HTMLElement;
  punkte: readonly MehrEintrag<A>[];
  titel: string;
  onZu: () => void;
  onWahl: (a: A) => void;
}) {
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);

  const platzieren = useCallback(() => {
    const b = anker.getBoundingClientRect();
    const p = pop.current;
    if (!p) return;
    if (!anker.isConnected || b.bottom < 0 || b.top > innerHeight) return onZu();
    const w = p.offsetWidth;
    const hoehe = p.offsetHeight;
    let top = b.bottom + 6;
    if (top + hoehe > innerHeight - 12) top = Math.max(12, b.top - hoehe - 6);
    const left = Math.round(Math.min(innerWidth - w - 12, Math.max(12, b.right - w)));
    const oben = Math.round(top);
    setPos((alt) => (alt && alt.left === left && alt.top === oben ? alt : { left, top: oben }));
  }, [anker, onZu]);

  useLayoutEffect(() => {
    platzieren();
  }, [platzieren]);

  useEffect(() => {
    pop.current?.querySelector<HTMLButtonElement>('.mm-i')?.focus({ preventScroll: true });
    const maus = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!pop.current?.contains(t) && !anker.contains(t)) onZu();
    };
    const taste = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onZu();
        anker.focus({ preventScroll: true });
      }
    };
    document.addEventListener('mousedown', maus);
    window.addEventListener('keydown', taste, true);
    window.addEventListener('scroll', platzieren, true);
    window.addEventListener('resize', platzieren);
    return () => {
      document.removeEventListener('mousedown', maus);
      window.removeEventListener('keydown', taste, true);
      window.removeEventListener('scroll', platzieren, true);
      window.removeEventListener('resize', platzieren);
    };
  }, [anker, onZu, platzieren]);

  const tasten = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const liste = [...(pop.current?.querySelectorAll<HTMLButtonElement>('.mm-i') ?? [])];
    if (!liste.length) return;
    const i = liste.indexOf(document.activeElement as HTMLButtonElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      liste[(i + (e.key === 'ArrowDown' ? 1 : liste.length - 1)) % liste.length].focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      liste[e.key === 'Home' ? 0 : liste.length - 1].focus();
    } else if (e.key === 'Tab') onZu();
  };

  return createPortal(
    <div
      ref={pop}
      className="mehr-menue"
      role="menu"
      aria-label={titel}
      style={pos ? { left: pos.left, top: pos.top } : { left: -9999, top: -9999 }}
      onKeyDown={tasten}
    >
      {punkte.map((p, i) => {
        if ('trenner' in p) return <div key={`sep-${i}`} className="mm-sep" role="separator" />;
        if ('info' in p)
          return (
            <div key={`info-${i}`} className="mm-info" role="note">
              <Lock />
              <span>{p.info}</span>
            </div>
          );
        const Icon = p.icon;
        return (
          <button key={p.aktion} type="button" role="menuitem" tabIndex={-1} className={`mm-i ${p.neg ? 'neg' : ''}`} onClick={() => onWahl(p.aktion)}>
            <Icon />
            <span>
              <b>{p.label}</b>
              {p.sub ? <small>{p.sub}</small> : null}
            </span>
          </button>
        );
      })}
    </div>,
    document.body,
  );
}

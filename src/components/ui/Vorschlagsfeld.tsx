/* Eingabefeld mit Vorschlagsliste (Combobox), z. B. „Beschreibung“ beim Erfassen und Positionstexte im Beleg
 * (Posten-Vorlagen, ANLEITUNG §6.4, Entscheidung vom 11.12.2026). Aussehen wie die Liste der Suche (.sd), Tasten:
 * ↑/↓ wählen, ↩ übernehmen, Esc schließt nur die Liste (die Schublade bleibt offen). Was in der Liste steht und was eine
 * Auswahl bewirkt, entscheidet der Aufrufer (lib/posten.ts → beschreibungsVorschlaege). */
import { useEffect, useId, useRef, useState, type InputHTMLAttributes, type KeyboardEvent } from 'react';
import { Bookmark, BookmarkPlus, History } from 'lucide-react';

export interface Vorschlag {
  /** eindeutig in der Liste */
  schluessel: string;
  /** posten = häufiger Eintrag (Tabelle posten, markiert „Häufig“), frueher = frühere Eingabe, merken = Aktion „als häufigen Eintrag merken“ */
  art: 'posten' | 'frueher' | 'merken';
  text: string;
  /** zweite Zeile, z. B. Kategorie · Geschäft */
  sub?: string;
  /** rechts, z. B. Betrag */
  rechts?: string;
}

type InputProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'onSelect' | 'list' | 'role'>;

interface Props extends InputProps {
  value: string;
  onChange: (wert: string) => void;
  vorschlaege: readonly Vorschlag[];
  /** Auswahl per Klick oder ↩ */
  onWahl: (v: Vorschlag) => void;
}

const ICON = { posten: Bookmark, frueher: History, merken: BookmarkPlus } as const;

export function Vorschlagsfeld({ value, onChange, vorschlaege, onWahl, onKeyDown, onFocus, onBlur, readOnly, disabled, id, ...rest }: Props) {
  const listeId = useId();
  const [offen, setOffen] = useState(false);
  const [aktiv, setAktiv] = useState(-1);
  const listeRef = useRef<HTMLDivElement>(null);
  const sichtbar = offen && !readOnly && !disabled && vorschlaege.length > 0;

  // andere Liste (andere Eingabe): nichts vorausgewählt, ↩ bleibt ↩
  const inhalt = vorschlaege.map((v) => v.schluessel).join('\n');
  useEffect(() => setAktiv(-1), [inhalt]);

  useEffect(() => {
    if (aktiv < 0) return;
    listeRef.current?.querySelector(`[data-i="${aktiv}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [aktiv]);

  const waehlen = (v: Vorschlag) => {
    setOffen(false);
    setAktiv(-1);
    onWahl(v);
  };

  const taste = (e: KeyboardEvent<HTMLInputElement>) => {
    onKeyDown?.(e);
    if (e.defaultPrevented || readOnly || disabled || e.nativeEvent.isComposing) return;
    const n = vorschlaege.length;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!n) return;
      e.preventDefault();
      if (!sichtbar) {
        setOffen(true);
        setAktiv(e.key === 'ArrowDown' ? 0 : n - 1);
        return;
      }
      setAktiv((a) => (e.key === 'ArrowDown' ? (a + 1) % n : a <= 0 ? n - 1 : a - 1));
    } else if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) {
      if (!sichtbar || aktiv < 0 || aktiv >= n) return;
      e.preventDefault();
      waehlen(vorschlaege[aktiv]);
    } else if (e.key === 'Escape' && sichtbar) {
      // nur die Liste schließen, nicht die Schublade
      e.preventDefault();
      e.stopPropagation();
      setOffen(false);
      setAktiv(-1);
    }
  };

  return (
    <div className={`vf ${sichtbar ? 'open' : ''}`}>
      <input
        {...rest}
        id={id}
        value={value}
        readOnly={readOnly}
        disabled={disabled}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={sichtbar}
        aria-controls={listeId}
        aria-activedescendant={sichtbar && aktiv >= 0 ? `${listeId}-${aktiv}` : undefined}
        autoComplete="off"
        onChange={(e) => {
          onChange(e.target.value);
          setOffen(true);
        }}
        onFocus={(e) => {
          onFocus?.(e);
          setOffen(true);
        }}
        onBlur={(e) => {
          onBlur?.(e);
          setOffen(false);
          setAktiv(-1);
        }}
        onClick={() => setOffen(true)}
        onKeyDown={taste}
      />
      {sichtbar ? (
        <div className="sd vf-liste" id={listeId} role="listbox" ref={listeRef} onMouseDown={(e) => e.preventDefault()}>
          {vorschlaege.map((v, i) => {
            const Ic = ICON[v.art];
            return (
              <div
                key={v.schluessel}
                id={`${listeId}-${i}`}
                data-i={i}
                role="option"
                aria-selected={i === aktiv}
                className={`sd-item vf-${v.art} ${i === aktiv ? 'active' : ''}`}
                onMouseMove={() => setAktiv(i)}
                onClick={() => waehlen(v)}
              >
                <Ic size={15} className="ic" aria-hidden />
                <span className="sd-main">
                  <span className="sd-name">{v.art === 'merken' ? `„${v.text}“ als häufigen Eintrag merken` : v.text}</span>
                  {v.sub ? <span className="sd-sub">{v.sub}</span> : null}
                </span>
                {v.art === 'posten' ? <span className="vf-marke">Häufig</span> : null}
                {v.rechts ? <span className="sd-right">{v.rechts}</span> : null}
              </div>
            );
          })}
          <div className="sd-foot" aria-hidden>
            <span>
              <kbd>↑</kbd> <kbd>↓</kbd> auswählen
            </span>
            <span>
              <kbd>↵</kbd> übernehmen
            </span>
            <span>
              <kbd>Esc</kbd> schließen
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
}

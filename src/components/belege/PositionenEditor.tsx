/* Positionen der Beleg-Maske (§6.6 „Positionen mit Ziehen zum Umsortieren“, Prototyp posEditorHTML): Beschreibung,
 * Menge × Einheit × Einzelpreis = Betrag je Zeile, darunter der Gesamtbetrag. Umsortieren über den Griff per Zeiger
 * (kein HTML5-Drag-and-drop: die Mac-App fängt Drops am Fenster für Belege ab) oder mit ↑/↓ auf dem Griff.
 * Bekannte Positionstexte übernehmen Einheit und Preis, solange noch keiner eingetragen ist. Mit `posten` schlägt die
 * Beschreibung zuerst die hinterlegten Posten vor (Vorschlagsfeld; ein Posten setzt den Text und, wenn er einen Betrag hat
 * und das Preisfeld leer ist, den Einzelpreis – Entscheidung vom 11.12.2026), danach die bisherigen Positionstexte.
 * Mit `ohneMenge` (Positionen einer Buchung ohne eigenen Beleg, lib/buchungspositionen.ts) nur Text und Betrag je Zeile. */
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { GripVertical, Plus, Trash2 } from 'lucide-react';
import type { BuchungTyp } from '../../lib/buchungen';
import { formatBetrag, parseBetrag } from '../../lib/money';
import { beschreibungsVorschlaege, positionUebernahme, type FruehereBeschreibung, type Posten } from '../../lib/posten';
import { EINHEITEN, leerePosition, parseMenge, preisEingabe, type PositionFormular } from '../../lib/rechnungen';
import { positionBetrag } from '../../lib/vorlagen/dokument';
import { Vorschlagsfeld, type Vorschlag } from '../ui/Vorschlagsfeld';

export interface PositionsVorschlag {
  beschreibung: string;
  einheit: string | null;
  einzelpreis_cent: number;
}

interface Props {
  positionen: PositionFormular[];
  onChange: (p: PositionFormular[]) => void;
  vorschlaege: readonly PositionsVorschlag[];
  /** gesperrt (ausgestellt) */
  nurLesen?: boolean;
  summe: number;
  /** Unterzeile der Summe, z. B. „umsatzsteuerfrei nach § 19 UStG“ */
  summeHinweis?: string;
  /** Posten-Vorlagen (alle Arten); ohne = nur die bisherigen Positionstexte als Liste des Browsers */
  posten?: readonly Posten[];
  /** welche Posten passen (Standard: Einnahmen; Eigenbeleg: Ausgaben) */
  postenTyp?: BuchungTyp;
  /** nur Text und Betrag je Zeile (Positionen einer Buchung): keine Menge, keine Einheit */
  ohneMenge?: boolean;
}

/** Betrag einer Zeile; leere Felder zählen 0, unlesbare ⇒ null („–“). */
const zeilenBetrag = (p: PositionFormular): number | null => {
  const menge = p.menge.trim() ? parseMenge(p.menge) : 0;
  const preis = p.preis.trim() ? parseBetrag(p.preis) : 0;
  if (menge === null || preis === null) return null;
  try {
    return positionBetrag({ menge, einzelpreis_cent: preis });
  } catch {
    return null;
  }
};

export function PositionenEditor({ positionen, onChange, vorschlaege, nurLesen = false, summe, summeHinweis, posten, postenTyp = 'einnahme', ohneMenge = false }: Props) {
  const liste = useRef<HTMLDivElement>(null);
  const [ziehen, setZiehen] = useState<{ von: number; nach: number } | null>(null);
  // bisherige Positionstexte kommen schon nach Häufigkeit sortiert
  const frueher = useMemo<FruehereBeschreibung[]>(
    () => vorschlaege.map((v, i) => ({ typ: postenTyp, text: v.beschreibung, anzahl: vorschlaege.length - i, zuletzt: '' })),
    [vorschlaege, postenTyp],
  );
  const mitPosten = posten !== undefined && !nurLesen;
  const textPlatzhalter = ohneMenge ? 'Wofür?' : 'Beschreibung der Leistung';
  const neueZeile = (einheit: string): PositionFormular => (ohneMenge ? leerePosition('') : leerePosition(einheit));

  const setzen = (i: number, teil: Partial<PositionFormular>) => onChange(positionen.map((p, j) => (j === i ? { ...p, ...teil } : p)));
  const verschieben = (von: number, nach: number) => {
    if (von === nach || nach < 0 || nach >= positionen.length) return;
    const neu = [...positionen];
    const [x] = neu.splice(von, 1);
    neu.splice(nach, 0, x);
    onChange(neu);
  };

  /* Ziehen am Griff: Zielzeile = die, über deren Mitte der Zeiger steht */
  const ziel = (y: number): number => {
    const zeilen = [...(liste.current?.querySelectorAll<HTMLElement>('.bl-pos') ?? [])];
    let nach = zeilen.length - 1;
    for (let i = 0; i < zeilen.length; i++) {
      const r = zeilen[i].getBoundingClientRect();
      if (y < r.top + r.height / 2) {
        nach = i;
        break;
      }
    }
    return nach;
  };
  const start = (e: PointerEvent<HTMLButtonElement>, i: number) => {
    if (nurLesen || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setZiehen({ von: i, nach: i });
  };
  const bewegen = (e: PointerEvent<HTMLButtonElement>) => {
    if (!ziehen) return;
    const nach = ziel(e.clientY);
    if (nach !== ziehen.nach) setZiehen({ ...ziehen, nach });
  };
  const ende = () => {
    if (ziehen) verschieben(ziehen.von, ziehen.nach);
    setZiehen(null);
  };
  const tasten = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    const j = i + (e.key === 'ArrowUp' ? -1 : 1);
    verschieben(i, j);
    requestAnimationFrame(() => liste.current?.querySelectorAll<HTMLButtonElement>('.bl-pos-grip')[j]?.focus());
  };

  /** Bekannter Positionstext: Einheit und Preis übernehmen, solange kein Preis eingetragen ist. */
  const bekannterText = (p: PositionFormular, text: string): Partial<PositionFormular> => {
    const v = p.preis.trim() ? undefined : vorschlaege.find((x) => x.beschreibung === text);
    return v ? { einheit: v.einheit ?? p.einheit, preis: preisEingabe(v.einzelpreis_cent) } : {};
  };
  const textGewaehlt = (i: number) => {
    const teil = bekannterText(positionen[i], positionen[i].beschreibung);
    if (Object.keys(teil).length) setzen(i, teil);
  };

  const listeFuer = (text: string): Vorschlag[] =>
    beschreibungsVorschlaege(text, postenTyp, posten ?? [], frueher).flatMap((v): Vorschlag[] => {
      if (v.art === 'posten') {
        const c = v.posten.betrag_cent;
        return [{ schluessel: `p${v.posten.id}`, art: 'posten', text: v.posten.text, rechts: c ? formatBetrag(c) : undefined }];
      }
      if (v.art === 'frueher') {
        const c = vorschlaege.find((x) => x.beschreibung === v.text)?.einzelpreis_cent;
        return [{ schluessel: `f${v.text}`, art: 'frueher', text: v.text, rechts: c ? formatBetrag(c) : undefined }];
      }
      return [];
    });
  const gewaehlt = (i: number, v: Vorschlag) => {
    const p = positionen[i];
    const po = v.art === 'posten' ? posten?.find((x) => `p${x.id}` === v.schluessel) : undefined;
    if (po) setzen(i, positionUebernahme(po, p.preis));
    else setzen(i, { beschreibung: v.text, ...bekannterText(p, v.text) });
  };

  /** Einzelpreis bzw. (ohne Menge) Betrag der Zeile */
  const preisFeld = (p: PositionFormular, i: number) => (
    <div className={`input-wrap ${ohneMenge ? 'bl-pos-betrag' : ''}`}>
      <input
        className={`input sm money ${p.preis.trim() && parseBetrag(p.preis) === null ? 'invalid' : ''}`}
        inputMode="decimal"
        value={p.preis}
        placeholder="0,00"
        aria-label={`Position ${i + 1}: ${ohneMenge ? 'Betrag' : 'Einzelpreis'}`}
        readOnly={nurLesen}
        onChange={(e) => setzen(i, { preis: e.target.value })}
        onBlur={(e) => {
          const c = parseBetrag(e.target.value);
          if (c !== null) setzen(i, { preis: preisEingabe(c) });
        }}
      />
      <span className="suffix">€</span>
    </div>
  );

  return (
    <div className={`bl-pos-ed ${ohneMenge ? 'einfach' : ''}`}>
      <div className="bl-pos-list" ref={liste}>
        {positionen.map((p, i) => {
          const betrag = zeilenBetrag(p);
          const klasse = ziehen?.von === i ? 'dragging' : ziehen && ziehen.nach === i && ziehen.von !== i ? (ziehen.von < i ? 'drop-after' : 'drop-before') : '';
          return (
            <div key={i} className={`bl-pos ${klasse}`}>
              <button
                type="button"
                className="bl-pos-grip"
                title="Ziehen zum Sortieren (oder ↑ / ↓)"
                aria-label={`Position ${i + 1} verschieben`}
                disabled={nurLesen}
                onPointerDown={(e) => start(e, i)}
                onPointerMove={bewegen}
                onPointerUp={ende}
                onPointerCancel={() => setZiehen(null)}
                onKeyDown={(e) => tasten(e, i)}
              >
                <span>{i + 1}</span>
                <GripVertical />
              </button>
              {mitPosten ? (
                <Vorschlagsfeld
                  className="input sm bl-pos-text"
                  value={p.beschreibung}
                  placeholder={textPlatzhalter}
                  aria-label={`Position ${i + 1}: Beschreibung`}
                  onChange={(v) => setzen(i, { beschreibung: v })}
                  onBlur={() => textGewaehlt(i)}
                  vorschlaege={listeFuer(p.beschreibung)}
                  onWahl={(v) => gewaehlt(i, v)}
                />
              ) : (
                <input
                  className="input sm bl-pos-text"
                  list="bl-postexte"
                  value={p.beschreibung}
                  placeholder={textPlatzhalter}
                  aria-label={`Position ${i + 1}: Beschreibung`}
                  readOnly={nurLesen}
                  onChange={(e) => setzen(i, { beschreibung: e.target.value })}
                  onBlur={() => textGewaehlt(i)}
                />
              )}
              {ohneMenge ? preisFeld(p, i) : null}
              <button
                type="button"
                className="icon-btn sm bl-pos-del"
                title="Position entfernen"
                aria-label={`Position ${i + 1} entfernen`}
                disabled={nurLesen}
                onClick={() => onChange(positionen.length > 1 ? positionen.filter((_, j) => j !== i) : [neueZeile(p.einheit)])}
              >
                <Trash2 />
              </button>
              {ohneMenge ? null : (
                <div className="bl-pos-line2">
                  <input
                    className={`input sm num ${p.menge.trim() && parseMenge(p.menge) === null ? 'invalid' : ''}`}
                    inputMode="decimal"
                    value={p.menge}
                    aria-label={`Position ${i + 1}: Menge`}
                    readOnly={nurLesen}
                    onChange={(e) => setzen(i, { menge: e.target.value })}
                  />
                  <input
                    className="input sm"
                    list="bl-einheiten"
                    value={p.einheit}
                    placeholder="Einheit"
                    aria-label={`Position ${i + 1}: Einheit`}
                    readOnly={nurLesen}
                    onChange={(e) => setzen(i, { einheit: e.target.value })}
                  />
                  <span className="bl-pos-op">×</span>
                  {preisFeld(p, i)}
                  <span className="bl-pos-op">=</span>
                  <b className="bl-pos-sum num">{betrag === null ? '–' : formatBetrag(betrag)}</b>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {nurLesen ? null : (
        <button
          type="button"
          className="btn ghost bl-pos-add"
          onClick={() => {
            onChange([...positionen, neueZeile(positionen[positionen.length - 1]?.einheit || 'Stk.')]);
            requestAnimationFrame(() => {
              const t = liste.current?.querySelectorAll<HTMLInputElement>('.bl-pos-text');
              t?.[t.length - 1]?.focus();
            });
          }}
        >
          <Plus />
          Position hinzufügen
        </button>
      )}
      <div className="bl-pos-total">
        <span>
          Gesamtbetrag
          {summeHinweis ? <small>{summeHinweis}</small> : null}
        </span>
        <b className="num">{formatBetrag(summe)}</b>
      </div>
      <datalist id="bl-einheiten">
        {EINHEITEN.map((x) => (
          <option key={x} value={x} />
        ))}
      </datalist>
      <datalist id="bl-postexte">
        {vorschlaege.map((v) => (
          <option key={v.beschreibung} value={v.beschreibung} />
        ))}
      </datalist>
    </div>
  );
}

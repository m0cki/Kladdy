/* Nummer eines Belegs vor dem Ausstellen (§6.6 „Eigene Nummer“): „Automatisch · RE-2026-007“ oder „Eigene Nummer“
 * (z. B. die vom Quittungsblock oder aus dem alten Programm). Dasselbe Feld in der Beleg-Maske und im Beleg-Kasten der
 * Erfassen-Schublade. Live-Rückmeldung aus lib/numbering.ts eigeneNummerPruefen (ungültig/schon vergeben in --neg,
 * „laufen danach ab … weiter“ bzw. „füllt eine Lücke“ neutral); verbindlich geprüft und vergeben wird beim Ausstellen
 * in Rust (nummern.rs eigene_uebernehmen). Gemerkt wird der Wunsch im Entwurf (entwurf_json.eigene_nummer). */
import type { EigeneNummerPruefung } from '../../lib/numbering';
import { Seg } from '../ui/Seg';

interface Props {
  /** Präfix für die IDs der Felder */
  id: string;
  /** eigene Nummer wie eingegeben; null = automatisch */
  wert: string | null;
  onChange: (wert: string | null) => void;
  /** nächste automatische Nummer (schon vergebene übersprungen), null = unbekannt */
  naechste: string | null;
  /** Rückmeldung zur eigenen Nummer (nur bei wert ≠ null) */
  pruefung: EigeneNummerPruefung | null;
  disabled?: boolean;
}

export function NummerFeld({ id, wert, onChange, naechste, pruefung, disabled }: Props) {
  const eigen = wert !== null;
  const hinweisId = `${id}-hint`;
  return (
    <div className="field full nr-feld">
      <span className="field-label" id={`${id}-label`}>
        Belegnummer
      </span>
      <Seg<'auto' | 'eigen'>
        className="full"
        ariaLabel="Belegnummer automatisch oder eigene"
        value={eigen ? 'eigen' : 'auto'}
        onChange={(v) => {
          if (disabled) return;
          onChange(v === 'eigen' ? (wert ?? '') : null);
        }}
        options={[
          {
            value: 'auto',
            title: 'Fortlaufend aus dem Nummernkreis, vergeben beim Ausstellen',
            label: naechste ? (
              <>
                Automatisch · <span className="mono">{naechste}</span>
              </>
            ) : (
              'Automatisch'
            ),
          },
          { value: 'eigen', title: 'Selbst eintragen, z. B. die Nummer vom Quittungsblock', label: 'Eigene Nummer' },
        ]}
      />
      {eigen ? (
        <>
          <input
            id={`${id}-eigen`}
            className={`input mono ${pruefung?.art === 'fehler' ? 'invalid' : ''}`}
            aria-labelledby={`${id}-label`}
            aria-invalid={pruefung?.art === 'fehler' ? true : undefined}
            aria-describedby={hinweisId}
            placeholder={naechste ? `z. B. ${naechste}` : 'z. B. 2026/0815'}
            autoComplete="off"
            spellCheck={false}
            maxLength={60}
            disabled={disabled}
            value={wert}
            onChange={(e) => onChange(e.target.value)}
          />
          {pruefung ? (
            <p className={`hint ${pruefung.art === 'fehler' ? 'neg' : ''}`} id={hinweisId} role={pruefung.art === 'fehler' ? 'alert' : undefined}>
              {pruefung.text}
            </p>
          ) : null}
        </>
      ) : (
        <p className="hint" id={hinweisId}>
          Fortlaufend, wird erst beim Ausstellen vergeben. Schon vergebene Nummern werden übersprungen.
        </p>
      )}
    </div>
  );
}

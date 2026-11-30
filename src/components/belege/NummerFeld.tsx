/* Nummer eines Belegs vor dem Ausstellen (§6.6 „Belegnummer“). Dasselbe Feld in der Beleg-Maske, im Beleg-Kasten
 * der Erfassen-Schublade und (ohne Automatik) im Storno-Dialog für den Stornobeleg (BelegDialog).
 * - Standard (Einstellung „Belegnummern automatisch vergeben“ aus): Nummer selbst eintragen, daneben der Vorschlag aus
 *   dem Nummernkreis („Vorschlag: RE-2026-007 übernehmen“, ein Klick füllt das Feld). Leer sperrt nicht: Hinweis
 *   (warn) „Ohne Belegnummer …“, der Beleg wird ohne Nummer ausgestellt (rechnungen.nummer '').
 * - Automatik an: „Automatisch · RE-2026-007“ oder „Eigene Nummer“ (z. B. die vom Quittungsblock).
 * Live-Rückmeldung aus lib/numbering.ts eigeneNummerPruefen: hart (--neg) nur Steuerzeichen und Länge; schon vorhandene
 * Nummer und unübliche Zeichen nur als Hinweis (warn). Verbindlich gesetzt wird beim Ausstellen in Rust (nummern.rs
 * eigene_uebernehmen). Gemerkt wird die Eingabe im Entwurf (entwurf_json.eigene_nummer). */
import { HINWEIS_EINDEUTIG, MAX_NUMMER, type EigeneNummerPruefung } from '../../lib/numbering';
import { Seg } from '../ui/Seg';

interface Props {
  /** Präfix für die IDs der Felder */
  id: string;
  /** eingetragene Nummer wie eingegeben; null = automatisch (nur mit `automatisch`) */
  wert: string | null;
  onChange: (wert: string | null) => void;
  /** nächste Nummer des Kreises (schon vergebene übersprungen): Vorschau bzw. Vorschlag; null = unbekannt */
  naechste: string | null;
  /** Rückmeldung zur eingetragenen Nummer */
  pruefung: EigeneNummerPruefung | null;
  /** Einstellung „Belegnummern automatisch vergeben“ */
  automatisch: boolean;
  disabled?: boolean;
  /** Beschriftung (Standard „Belegnummer“) */
  label?: string;
}

export function NummerFeld({ id, wert, onChange, naechste, pruefung, automatisch, disabled, label = 'Belegnummer' }: Props) {
  const eingeben = !automatisch || wert !== null;
  const text = wert ?? '';
  const hinweisId = `${id}-hint`;
  // leer: mit Automatik („Eigene Nummer“ gewählt) meldet es der Pflichtangaben-Check beim Ausstellen, ohne ist es nur
  // ein Hinweis (pruefung.art 'leer')
  const fehler = pruefung?.art === 'fehler' && text.trim() !== '';
  const doppelt = (pruefung?.hinweise ?? []).some((h) => h.startsWith('Diese Nummer gibt es schon'));
  const uebernehmen = !automatisch && naechste && text.trim() !== naechste;
  return (
    <div className="field full nr-feld">
      <span className="field-label" id={`${id}-label`}>
        {label}
      </span>
      {automatisch ? (
        <Seg<'auto' | 'eigen'>
          className="full"
          ariaLabel="Belegnummer automatisch oder eigene"
          value={wert !== null ? 'eigen' : 'auto'}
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
      ) : null}
      {eingeben ? (
        <>
          <input
            id={`${id}-eigen`}
            className={`input mono ${fehler ? 'invalid' : ''}`}
            aria-labelledby={`${id}-label`}
            aria-invalid={fehler ? true : undefined}
            aria-describedby={hinweisId}
            placeholder={naechste ? `z. B. ${naechste}` : 'z. B. 2026/0815'}
            autoComplete="off"
            spellCheck={false}
            maxLength={MAX_NUMMER}
            disabled={disabled}
            value={text}
            onChange={(e) => onChange(e.target.value)}
          />
          {uebernehmen ? (
            <div className="chips">
              <button
                type="button"
                className="chip"
                disabled={disabled}
                title="Nächste Nummer aus dem Nummernkreis eintragen (Einstellungen › Belegnummern & Nummernkreise)"
                onClick={() => onChange(naechste)}
              >
                Vorschlag: <span className="mono">{naechste}</span> übernehmen
              </button>
            </div>
          ) : null}
          <div id={hinweisId}>
            {fehler ? (
              <p className="hint neg" role="alert">
                {pruefung?.text}
              </p>
            ) : pruefung?.art === 'leer' ? (
              <p className="hint warn">{pruefung.text}</p>
            ) : pruefung?.text && text.trim() ? (
              <p className="hint">{pruefung.text}</p>
            ) : null}
            {!fehler
              ? (pruefung?.hinweise ?? []).map((h) => (
                  <p key={h} className="hint warn">
                    {h}
                  </p>
                ))
              : null}
            {doppelt && !fehler ? <p className="hint">{HINWEIS_EINDEUTIG}</p> : null}
          </div>
        </>
      ) : (
        <p className="hint" id={hinweisId}>
          Fortlaufend, wird erst beim Ausstellen vergeben. Schon vergebene Nummern werden übersprungen.
        </p>
      )}
    </div>
  );
}

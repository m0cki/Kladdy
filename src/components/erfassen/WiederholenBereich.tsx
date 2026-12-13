/* Erfassen-Schublade, Abschnitt „Wiederholen“ (ANLEITUNG §6.4, Entscheidung vom 13.12.2026): vorhandene Buchungen zu
 * wiederkehrenden Zahlungen machen, zuordnen und wieder lösen.
 * - frei und änderbar (neu bzw. bearbeiten, nicht festgeschrieben): Auswahl „nie · monatlich · vierteljährlich ·
 *   halbjährlich · jährlich“ (Speichern legt daraus eine Zahlung an) oder „Zu vorhandener zuordnen“ (aktive Zahlung
 *   derselben Art; liegt die Buchung im Fenster um die nächste Fälligkeit, rückt die weiter). Rust erledigt das in
 *   derselben Transaktion wie das Speichern (BuchungDaten.wiederholen).
 * - verknüpft: „Gehört zu …“ mit Link in die Einstellungen und „Verknüpfung lösen“ (sofort, eigener Command; die Zahlung
 *   und ihre Fälligkeit bleiben). Bei festgeschriebenen, stornierten Buchungen und Gegenbuchungen bleibt die Verknüpfung.
 * - festgeschrieben bzw. gesperrt und frei: nur „Als wiederkehrende Zahlung anlegen“ – öffnet das Formular in den
 *   Einstellungen vorbelegt (die Buchung selbst lässt sich nicht mehr ändern, auch nicht ihre Verknüpfung). */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Lock, Plus, Repeat, Unlink } from 'lucide-react';
import { datumKurz, type BuchungTyp, type BuchungZeile } from '../../lib/buchungen';
import { bereichPfad } from '../../lib/einstellungen-index';
import { erfassenFertig } from '../../lib/erfassen';
import { fehlerText } from '../../lib/fehler';
import { RHYTHMEN, type Rhythmus, type Wiederkehrend } from '../../lib/liquiditaet';
import { buchungWiederkehrendLoesen } from '../../lib/queries/liquiditaet';
import { rhythmusText, wiederholenHinweis, wkFormularAusBuchung, type WiederholenWahl, type WkVorschlag } from '../../lib/wiederkehrend';
import { useUi } from '../../store/ui';

const WERT_NIE = 'nie';
const wertAus = (w: WiederholenWahl): string => (w.art === 'neu' ? `neu:${w.rhythmus}` : w.art === 'zuordnen' ? `zu:${w.id}` : WERT_NIE);
function wahlAus(v: string): WiederholenWahl {
  if (v.startsWith('neu:')) return { art: 'neu', rhythmus: v.slice(4) as Rhythmus };
  if (v.startsWith('zu:')) return { art: 'zuordnen', id: Number(v.slice(3)) };
  return { art: 'nie' };
}

export function WiederholenBereich({
  typ,
  datum,
  zeile,
  gesperrt,
  zahlungen,
  wahl,
  onWahl,
  onGeloest,
}: {
  typ: BuchungTyp;
  /** Zahlungsdatum im Formular */
  datum: string;
  /** null = neue Buchung */
  zeile: BuchungZeile | null;
  /** nur lesen (festgeschrieben, Beleg, storniert …) */
  gesperrt: boolean;
  /** alle wiederkehrenden Zahlungen (auch pausierte, für „Gehört zu“) */
  zahlungen: readonly Wiederkehrend[];
  wahl: WiederholenWahl;
  onWahl: (w: WiederholenWahl) => void;
  /** nach „Verknüpfung lösen“: die Schublade setzt ihre Zeile auf frei (sie lädt sie nicht neu) */
  onGeloest: (buchungId: number) => void;
}) {
  const navigate = useNavigate();
  const [laeuft, setLaeuft] = useState(false);
  if (zeile && zeile.art !== 'zahlung') return null;

  const gegenbuchung = zeile?.storno_von_id != null;
  const bezugId = zeile?.wiederkehrend_id ?? null;

  /* ---------- verknüpft ---------- */
  if (zeile && bezugId != null) {
    const w = zahlungen.find((x) => x.id === bezugId);
    const name = w?.vorlage.name ?? zeile.wiederkehrend_name ?? 'gelöscht';
    const fest = zeile.festgeschrieben === 1;
    const bleibt = fest || zeile.storniert === 1 || gegenbuchung;
    const loesen = async () => {
      setLaeuft(true);
      try {
        await buchungWiederkehrendLoesen(zeile.id);
        onGeloest(zeile.id);
        useUi.getState().datenGeaendert();
        useUi.getState().showToast({ text: `${zeile.nummer} gehört nicht mehr zu „${name}“ (im Protokoll) – die Zahlung bleibt, wie sie ist`, icon: 'check' });
      } catch (e) {
        useUi.getState().showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
      } finally {
        setLaeuft(false);
      }
    };
    return (
      <section>
        <h3>Wiederholen</h3>
        <div className="bu-link bu-termin" role="note">
          <Repeat />
          <span>
            Gehört zu: <b>{name}</b>
            {w ? ` (${rhythmusText(w.rhythmus).toLowerCase()})` : ''}
            {w ? (w.aktiv ? ` · nächste Fälligkeit ${datumKurz(w.naechstes_datum)}` : ' · pausiert') : ''}
            <small>
              <Link to={bereichPfad('erfassen', 'wiederkehrend')} onClick={() => erfassenFertig()}>
                In den Einstellungen ansehen
              </Link>
            </small>
          </span>
        </div>
        {bleibt ? (
          <p className="hint">
            <Lock />
            {fest
              ? 'Festgeschrieben – die Verknüpfung lässt sich nicht mehr ändern.'
              : gegenbuchung
                ? 'Storno-Gegenbuchung – sie bleibt bei der Zahlung wie das Original.'
                : 'Storniert – die Verknüpfung bleibt.'}
          </p>
        ) : (
          <button type="button" className="link" disabled={laeuft} title="Die Buchung gehört dann zu keiner wiederkehrenden Zahlung mehr; Zahlung und Fälligkeit bleiben" onClick={() => void loesen()}>
            <Unlink />
            Verknüpfung lösen
          </button>
        )}
      </section>
    );
  }

  /* ---------- gesperrt und frei: nur ein neuer Vorschlag in den Einstellungen ---------- */
  if (gesperrt || gegenbuchung) {
    if (!zeile || gegenbuchung || zeile.storniert === 1) return null;
    const anlegen = () => {
      const vorschlag: WkVorschlag = { formular: wkFormularAusBuchung(zeile), basis: zeile.zahlungsdatum };
      erfassenFertig();
      navigate(bereichPfad('erfassen', 'wiederkehrend-neu'), { state: { wkVorschlag: vorschlag } });
    };
    return (
      <section>
        <h3>Wiederholen</h3>
        <button type="button" className="link" title="Öffnet das Formular in den Einstellungen mit den Angaben dieser Buchung" onClick={anlegen}>
          <Plus />
          Als wiederkehrende Zahlung anlegen
        </button>
        <p className="hint">
          {zeile.festgeschrieben === 1
            ? 'Festgeschrieben – diese Buchung bleibt ohne Verknüpfung. Die nächste Fälligkeit bitte im Formular prüfen.'
            : 'Diese Buchung lässt sich hier nicht mehr ändern. Zuordnen geht über Ein- & Ausgänge › Fällig › „Schon gebucht?“.'}
        </p>
      </section>
    );
  }

  /* ---------- frei und änderbar ---------- */
  const passende = zahlungen.filter((w) => w.aktiv && w.vorlage.typ === typ);
  const hinweis = wiederholenHinweis(wahl, datum, zahlungen);
  return (
    <section>
      <h3>Wiederholen</h3>
      <div className="field">
        <label className="sr-only" htmlFor="bf-wiederholen">
          Wiederholen
        </label>
        <select id="bf-wiederholen" className="select" value={wertAus(wahl)} onChange={(e) => onWahl(wahlAus(e.target.value))}>
          <option value={WERT_NIE}>nie</option>
          {RHYTHMEN.map((r) => (
            <option key={r.value} value={`neu:${r.value}`}>
              {r.label.toLowerCase()}
            </option>
          ))}
          {passende.length ? (
            <optgroup label="Zu vorhandener zuordnen">
              {passende.map((w) => (
                <option key={w.id} value={`zu:${w.id}`}>
                  {`${w.vorlage.name} · ${rhythmusText(w.rhythmus).toLowerCase()} · nächste ${datumKurz(w.naechstes_datum)}`}
                </option>
              ))}
            </optgroup>
          ) : null}
        </select>
      </div>
      {hinweis ? <p className="hint">{hinweis}</p> : null}
    </section>
  );
}

/* Hinweis „Neu in Kladdy“ nach einem Update (§3.2, Inhalte und Regeln in lib/neuigkeiten.ts). Angestoßen im AppShell,
 * sobald die Datenbank offen ist; solange die Sperrseite (DatenbankSperre) steht, bleibt er verborgen.
 * Mehrere übersprungene Versionen: ein Dialog, je Version eine Überschrift, neueste zuerst.
 * Standardfokus auf „Verstanden“, Esc = Verstanden, Tab bleibt im Dialog; Tastenkürzel dahinter sind gesperrt.
 * „Solche Hinweise nicht mehr anzeigen“ schaltet denselben Schalter wie Einstellungen › Updates aus.
 * Optik: dieselben Klassen wie die übrigen Dialoge (§9.4). */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles } from 'lucide-react';
import { useSperre } from '../../lib/datenpruefung';
import { useNeuigkeiten } from '../../lib/neuigkeiten';
import { useUi } from '../../store/ui';

const FOKUSSIERBAR = 'button:not([disabled]), [href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function NeuigkeitenDialog() {
  const offen = useNeuigkeiten((s) => s.offen);
  const schliessenStore = useNeuigkeiten((s) => s.schliessen);
  const setAn = useNeuigkeiten((s) => s.setAn);
  const gesperrt = useSperre((s) => s.sperre !== null);
  const sichtbar = offen !== null && !gesperrt;
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLElement>(null);
  const okKnopf = useRef<HTMLButtonElement>(null);

  const schliessen = useCallback(() => {
    setShown(false);
    schliessenStore();
  }, [schliessenStore]);

  const nichtMehr = () => {
    setAn(false);
    schliessen();
    useUi.getState().toast('Hinweise zu neuen Versionen sind aus. Wieder einschalten unter Einstellungen › Updates.', 'info');
  };

  // einblenden und „Verstanden“ fokussieren
  useEffect(() => {
    if (!sichtbar) return;
    setShown(false);
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setShown(true);
        okKnopf.current?.focus({ preventScroll: true });
      }),
    );
    return () => cancelAnimationFrame(raf);
  }, [sichtbar]);

  // Tastatur: im Einfangmodus (capture), damit Esc und Kürzel nicht die Seite dahinter erreichen
  useEffect(() => {
    if (!sichtbar) return;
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
      if (e.metaKey || e.ctrlKey) e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sichtbar, schliessen]);

  if (!sichtbar) return null;
  const mehrere = offen.eintraege.length > 1;

  return createPortal(
    <div className={`overlay neu-overlay ${shown ? 'open' : ''}`}>
      <div className="drawer-backdrop" onClick={schliessen} />
      <aside ref={box} tabIndex={-1} className="drawer neu-dialog" role="dialog" aria-modal="true" aria-labelledby="neu-titel">
        <header className="drawer-head">
          <h2 id="neu-titel">
            <Sparkles />
            <span>Neu in Kladdy {offen.version}</span>
          </h2>
        </header>
        <div className="drawer-body">
          {offen.eintraege.map((e) => (
            <section key={e.version}>
              {mehrere ? <h3>Version {e.version}</h3> : null}
              <p className="neu-titel">{e.titel}</p>
              {e.punkte.length === 1 ? (
                <p className="neu-text">{e.punkte[0]}</p>
              ) : e.punkte.length ? (
                <ul className="neu-liste">
                  {e.punkte.map((p, i) => (
                    <li key={i}>{p}</li>
                  ))}
                </ul>
              ) : null}
            </section>
          ))}
        </div>
        <footer className="drawer-foot">
          <button type="button" className="btn ghost" onClick={nichtMehr}>
            Solche Hinweise nicht mehr anzeigen
          </button>
          <span className="spacer" />
          <button ref={okKnopf} type="button" className="btn-primary" onClick={schliessen}>
            Verstanden
          </button>
        </footer>
      </aside>
    </div>,
    document.body,
  );
}

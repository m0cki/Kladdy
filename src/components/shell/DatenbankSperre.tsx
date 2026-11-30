/* Sperrseite, wenn die Datenbank nicht (oder nur auf ausdrücklichen Wunsch) geöffnet werden darf (ANLEITUNG §5
 * „Datensicherheit bei Migrationen und Updates“, lib/datenpruefung.ts):
 * - Daten aus einer neueren Kladdy-Version (Downgrade), abgebrochenes oder abweichendes Datenbank-Update,
 *   fehlgeschlagene Migration: Die Datei bleibt zu. Angebote: „Sicherung vom … wiederherstellen“ (falls vorhanden,
 *   vormerken + Neustart wie in Einstellungen › Daten) und „Neu starten“.
 * - Nach dem Update fehlen Daten oder die Datei ist beschädigt: zusätzlich „Trotzdem öffnen“.
 * Es wird nie etwas gelöscht. Liegt per Portal über allem (auch über Toasts); Esc schließt nicht. */
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { relaunch } from '@tauri-apps/plugin-process';
import { DatabaseBackup, RotateCw, TriangleAlert } from 'lucide-react';
import { fehlerText } from '../../lib/fehler';
import { sperreBeimStart, sperreZeigen, sperrTitel, useSperre, verlustText } from '../../lib/datenpruefung';
import { wiederherstellenVormerken, zeitpunktText } from '../../lib/sicherungen';

const neuStarten = () => void relaunch().catch((e: unknown) => console.error('Neustart fehlgeschlagen', e));

export function DatenbankSperre() {
  const sperre = useSperre((s) => s.sperre);
  const freigeben = useSperre((s) => s.freigeben);
  const [laeuft, setLaeuft] = useState(false);
  const [fehler, setFehler] = useState<string | null>(null);
  const [shown, setShown] = useState(false);
  const box = useRef<HTMLElement>(null);

  // beim Start: gesperrt, weil die Datei nicht zu dieser Version passt?
  useEffect(() => {
    void sperreBeimStart()
      .then((s) => {
        if (s) sperreZeigen(s);
      })
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    if (!sperre) return;
    setFehler(null);
    setLaeuft(false);
    const raf = requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        setShown(true);
        box.current?.focus({ preventScroll: true });
      }),
    );
    return () => cancelAnimationFrame(raf);
  }, [sperre]);

  // Keine Kürzel der App dahinter, Esc schließt nicht
  useEffect(() => {
    if (!sperre) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') e.preventDefault();
      if (e.key === 'Escape' || e.metaKey || e.ctrlKey) e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [sperre]);

  if (!sperre) return null;
  const sicherung = sperre.sicherung;

  const wiederherstellen = async () => {
    if (!sicherung || laeuft) return;
    setLaeuft(true);
    setFehler(null);
    try {
      await wiederherstellenVormerken(sicherung.name);
      await relaunch();
    } catch (e) {
      setLaeuft(false);
      setFehler(`Wiederherstellen ging nicht: ${fehlerText(e)}`);
    }
  };

  return createPortal(
    <div className={`overlay sperre-overlay ${shown ? 'open' : ''}`}>
      <div className="drawer-backdrop" />
      <aside ref={box} tabIndex={-1} className="drawer sperre-dialog" role="alertdialog" aria-modal="true" aria-labelledby="sperre-titel" aria-describedby="sperre-text">
        <header className="drawer-head">
          <h2 id="sperre-titel">
            <TriangleAlert />
            <span>
              {sperrTitel(sperre.art)}
              <small>Deine Daten wurden nicht verändert</small>
            </span>
          </h2>
        </header>
        <div className="drawer-body">
          <section>
            <p id="sperre-text">{sperre.text}</p>
            {sperre.verluste.length ? (
              <ul className="sperre-liste">
                {sperre.verluste.map((v) => (
                  <li key={v.tabelle} className="num">
                    {verlustText(v)}
                  </li>
                ))}
              </ul>
            ) : null}
            {sicherung ? (
              <p className="hint">Sicherung von vor dem Update: {zeitpunktText(sicherung.zeitpunkt)}</p>
            ) : null}
            {fehler ? (
              <p className="hint neg" role="alert">
                {fehler}
              </p>
            ) : null}
          </section>
        </div>
        <footer className="drawer-foot">
          {freigeben ? (
            <button type="button" className="btn ghost" disabled={laeuft} onClick={freigeben}>
              Trotzdem öffnen
            </button>
          ) : null}
          <span className="spacer" />
          <button type="button" className="btn subtle" disabled={laeuft} onClick={neuStarten}>
            <RotateCw />
            Neu starten
          </button>
          {sicherung ? (
            <button type="button" className="btn-primary" disabled={laeuft} onClick={() => void wiederherstellen()}>
              <DatabaseBackup />
              Sicherung vom {zeitpunktText(sicherung.zeitpunkt)} wiederherstellen
            </button>
          ) : null}
        </footer>
      </aside>
    </div>,
    document.body,
  );
}

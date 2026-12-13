/* Seitenleiste (§6.1): Marke = Startseite, genau fünf Menüpunkte. Eingeklappt nur Icons, Name als Tooltip.
 * Auf der Einstellungsseite wird sie zur Einstellungs-Navigation: „Zurück“ (zur gemerkten Seite, wie Esc / ⚙)
 * und die Bereiche der Einstellungen – gleiche Optik wie die Menüpunkte (Wunsch des Nutzers).
 * .sb-head ist Ziehfläche des Fensters; links darin sitzen die Ampel-Knöpfe (§3.1). */
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { BEREICHE, GRUPPEN, bereichPfad, isEinstellungen } from '../../lib/einstellungen-index';
import { datenbankVerfuegbar } from '../../lib/db';
import { NAV, START } from '../../lib/navigation';
import { } from '../../lib/queries/buchungen';
import { faelligeZahlungen } from '../../lib/liquiditaet';
import { ladeWiederkehrend } from '../../lib/queries/liquiditaet';
import { ladeUeberfaelligAnzahl } from '../../lib/queries/rechnungen';
import { ladeTerminZaehler } from '../../lib/queries/termine';
import { faelligZaehlerText } from '../../lib/wiederkehrend';
import { heute } from '../../lib/zeitraum';
import { useUi } from '../../store/ui';
import { Marke } from '../ui/Firmenlogo';

const isActive = (path: string, to: string) => path === to || path.startsWith(to + '/');

/** Hinweis an „Ein- & Ausgänge“ (§6.1, Entscheidung vom 13.12.2026): fällige wiederkehrende Zahlungen (stehen dort oben
 * bei „Fällig“). Buchungen ohne Datei zählen hier bewusst nicht – beim Arbeiten mit Papierquittungen sind sie normal
 * (Filter „ohne Beleg“ in der Liste bleibt). */
function useFaelligZaehler(): number {
  const stand = useUi((s) => s.datenStand);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!datenbankVerfuegbar()) return;
    let aktiv = true;
    ladeWiederkehrend()
      .then((l) => aktiv && setN(faelligeZahlungen(l, heute()).length))
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, [stand]);
  return n;
}

/** Roter Zähler an „Belege“: überfällige Rechnungen (§6.1). */
function useUeberfaellig(): number {
  const stand = useUi((s) => s.datenStand);
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!datenbankVerfuegbar()) return;
    let aktiv = true;
    ladeUeberfaelligAnzahl(heute())
      .then((x) => aktiv && setN(x))
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, [stand]);
  return n;
}

/** Zähler an „Termine“ (§6.1): heute; rot die nachzutragenden und die erledigten ohne Beleg. */
function useTermineZaehler(): { heute: number; offen: number } {
  const stand = useUi((s) => s.datenStand);
  const [n, setN] = useState({ heute: 0, offen: 0 });
  useEffect(() => {
    if (!datenbankVerfuegbar()) return;
    let aktiv = true;
    ladeTerminZaehler(heute())
      .then((x) => aktiv && setN(x))
      .catch(() => undefined);
    return () => {
      aktiv = false;
    };
  }, [stand]);
  return n;
}

function Hauptmenue({ pathname }: { pathname: string }) {
  const ueberfaellig = useUeberfaellig();
  const termine = useTermineZaehler();
  const faellig = useFaelligZaehler();
  return (
    <nav className="sb-scroll sb-swap" data-modus="haupt" aria-label="Hauptmenü">
      <div className="sb-section">
        <ul className="sb-list">
          {NAV.map(({ to, label, icon: Icon }) => {
            const active = isActive(pathname, to);
            return (
              <li key={to} className={`sb-item sb-nav ${active ? 'active' : ''}`}>
                <Link to={to} title={label} aria-current={active ? 'page' : undefined}>
                  <Icon />
                  <span className="sb-label">
                    {label}
                    {to === '/ein-ausgaenge' && faellig > 0 ? <small className="sb-hint warn">{faelligZaehlerText(faellig)}</small> : null}
                    {to === '/termine' && termine.offen > 0 ? (
                      <small className="sb-hint warn">{termine.offen === 1 ? '1 Termin nachtragen' : `${termine.offen} Termine nachtragen`}</small>
                    ) : null}
                    {to === '/belege' && ueberfaellig > 0 ? (
                      <small className="sb-hint alarm">{ueberfaellig === 1 ? '1 Rechnung überfällig' : `${ueberfaellig} Rechnungen überfällig`}</small>
                    ) : null}
                  </span>
                  {to === '/termine' && termine.offen === 0 && termine.heute > 0 ? (
                    <span className="sb-badge" title={`${termine.heute} heute`}>
                      {termine.heute}
                    </span>
                  ) : null}
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </nav>
  );
}

function EinstellungsMenue({ pathname }: { pathname: string }) {
  const zurueck = useUi((s) => s.zurueck);
  return (
    <nav className="sb-scroll sb-swap" data-modus="einstellungen" aria-label="Einstellungen">
      <div className="sb-section">
        <ul className="sb-list">
          <li className="sb-item sb-nav sb-back">
            <Link to={zurueck || START} title="Zurück (Esc)">
              <ArrowLeft />
              <span className="sb-label">Zurück</span>
            </Link>
          </li>
        </ul>
      </div>
      {/* flach mit Gruppen-Überschriften; noch nicht fertige Bereiche (phase) erscheinen erst, wenn es sie gibt */}
      {GRUPPEN.map((g) => (
        <div className="sb-section" key={g.id}>
          <div className="sb-title">{g.label}</div>
          <ul className="sb-list">
            {BEREICHE.filter((b) => b.gruppe === g.id && !b.phase).map(({ id, label, icon: Icon }) => {
              const to = bereichPfad(id);
              const active = isActive(pathname, to);
              return (
                <li key={id} className={`sb-item sb-nav ${active ? 'active' : ''}`}>
                  <Link to={to} title={label} aria-current={active ? 'page' : undefined}>
                    <Icon />
                    <span className="sb-label">{label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function Sidebar() {
  const { pathname } = useLocation();
  const einstellungen = isEinstellungen(pathname);
  return (
    <aside className="sidebar" id="sidebar">
      <div className="sb-head" data-tauri-drag-region="deep">
        <Link className="brand" to={START} title="Zu Ein- & Ausgänge" aria-label="Kladdy – Startseite">
          <Marke />
          <span className="brand-text">
            <b>Kladdy</b>
            <small>Kleingewerbe</small>
          </span>
        </Link>
      </div>
      {/* key: beim Wechsel neu einhängen, damit die Einblend-Animation läuft */}
      {einstellungen ? <EinstellungsMenue key="einstellungen" pathname={pathname} /> : <Hauptmenue key="haupt" pathname={pathname} />}
    </aside>
  );
}

/* Einstellungen › Updates (§6.10 „Über Kladdy“, §3.2): Versionsanzeige und Update-Prüfung in einer Karte, darunter die
 * Hinweise und die Lizenzen der mitgelieferten Teile anderer Projekte (lib/lizenzen.ts; Volltext je Lizenz aufklappbar,
 * erst dann geladen).
 * Schalter „Hinweise zu neuen Versionen anzeigen“ = Hinweis „Neu in Kladdy“ nach einem Update (lib/neuigkeiten.ts).
 * Auch über das macOS-Menü „Kladdy → Über Kladdy“. */
import { useEffect, useState } from 'react';
import { CircleCheck, Download, Info, LoaderCircle, Lock, RefreshCw, RotateCw } from 'lucide-react';
import { inTauri } from '../../lib/menu';
import { appVersion, checkForUpdate, installUpdate, neuStarten, useUpdates, versionsHinweis } from '../../lib/updates';
import { useNeuigkeiten } from '../../lib/neuigkeiten';
import { LIZENZEN, LIZENZ_TEXT_NAME, lizenzText, type LizenzTextId } from '../../lib/lizenzen';
import { Logo } from '../../components/ui/Logo';
import { Switch } from '../../components/ui/Switch';
import { SetCard } from './SetRow';

const fmtZeit = (iso: string) =>
  new Intl.DateTimeFormat('de-DE', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(iso));

export default function UpdatesUeber() {
  const [version, setVersion] = useState<string>('');
  const auto = useUpdates((s) => s.auto);
  const setAuto = useUpdates((s) => s.setAuto);
  const lastCheck = useUpdates((s) => s.lastCheck);
  const status = useUpdates((s) => s.status);
  const neu = useUpdates((s) => s.version);
  const entwickler = useUpdates((s) => s.entwickler);
  const aktuell = useUpdates((s) => s.aktuell);
  const neuigkeiten = useNeuigkeiten((s) => s.an);
  const setNeuigkeiten = useNeuigkeiten((s) => s.setAn);
  const nativ = inTauri();

  useEffect(() => {
    let aktiv = true;
    void appVersion().then((v) => aktiv && setVersion(v));
    return () => {
      aktiv = false;
    };
  }, []);

  const sucht = status === 'checking';
  const laedt = status === 'downloading' || status === 'restarting';
  const hinweis = versionsHinweis({ status, version: neu, entwickler, aktuell, nativ });

  return (
    <>
      <SetCard title="Updates" i={1}>
        <p className="set-version" data-setting="version">
          <Logo />
          <span>
            <b>Kladdy {version || '…'}</b>
            {hinweis ? (
              <span className={`badge ${hinweis.ton === 'neutral' ? '' : hinweis.ton}`} role="status">
                {hinweis.ton === 'pos' ? <CircleCheck /> : hinweis.ton === 'accent' ? <Download /> : null}
                {hinweis.text}
              </span>
            ) : null}
          </span>
        </p>
        <div className="toggle-row" data-setting="auto-updates">
          <span>
            Automatisch nach Updates suchen
            <small>Beim Start, höchstens einmal am Tag</small>
          </span>
          <Switch checked={auto} onChange={setAuto} label="Automatisch nach Updates suchen" />
        </div>
        <div className="toggle-row" data-setting="neuigkeiten">
          <span>
            Hinweise zu neuen Versionen anzeigen
            <small>Nach einem Update, nur bei wichtigen Neuerungen</small>
          </span>
          <Switch checked={neuigkeiten} onChange={setNeuigkeiten} label="Hinweise zu neuen Versionen anzeigen" />
        </div>
        <div className="set-row" data-setting="nach-updates-suchen">
          <div className="row wrap">
            <button type="button" className="btn subtle" disabled={sucht || laedt} onClick={() => void checkForUpdate({ manual: true })}>
              {sucht ? <LoaderCircle className="ic spin" /> : <RefreshCw />}
              {sucht ? 'Suche …' : 'Nach Updates suchen …'}
            </button>
            {status === 'available' && neu && !entwickler ? (
              <button type="button" className="btn-primary sm" onClick={() => void installUpdate()}>
                <Download />
                Version {neu} installieren
              </button>
            ) : null}
            {status === 'ready' ? (
              <button type="button" className="btn-primary sm" onClick={() => void neuStarten()}>
                <RotateCw />
                Jetzt neu starten
              </button>
            ) : null}
          </div>
          <p className="hint">
            {!nativ
              ? 'Die Update-Prüfung gibt es nur in der Mac-App.'
              : lastCheck
                ? `Zuletzt geprüft: ${fmtZeit(lastCheck)}`
                : 'Noch nie nach Updates gesucht.'}
          </p>
        </div>
      </SetCard>

      <SetCard title="Hinweise" i={2}>
        <div className="set-note" data-setting="haftung">
          <Info />
          <span>
            <b>Keine Steuerberatung.</b> Kladdy hilft dir, alles festzuhalten und auszuwerten. Berechnungen, Hinweise und
            Exporte sind ohne Gewähr – im Zweifel Steuerberatung oder Finanzamt fragen.
          </span>
        </div>
        <div className="set-note" data-setting="datenschutz">
          <Lock />
          <span>
            <b>Deine Daten bleiben auf diesem Mac.</b> Kein Konto, keine Cloud, kein Tracking. Ins Internet geht die App
            nur für die Update-Prüfung (eine Versionsdatei bei GitHub). PDFs entstehen ohne Internet.
          </span>
        </div>
      </SetCard>

      <SetCard title="Lizenzen" i={3}>
        <ul className="set-lizenzen" data-setting="lizenzen">
          {LIZENZEN.map((l) => (
            <li key={l.id}>
              <span className="set-lizenz-kopf">
                <b>
                  {l.name} {l.version}
                </b>
                <span>{l.lizenz}</span>
              </span>
              <small>
                {l.urheber} · {l.zweck}
              </small>
              <small className="set-lizenz-quelle">{l.quelle}</small>
              {l.texte.map((t) => (
                <LizenzVolltext key={t} id={t} />
              ))}
            </li>
          ))}
        </ul>
      </SetCard>
    </>
  );
}

/** Volltext einer Lizenz, geladen beim ersten Aufklappen */
function LizenzVolltext({ id }: { id: LizenzTextId }) {
  const [text, setText] = useState<string | null>(null);
  const [fehler, setFehler] = useState(false);
  const laden = () => {
    if (text !== null || fehler) return;
    lizenzText(id).then(setText, () => setFehler(true));
  };
  return (
    <details className="set-lizenz-text" onToggle={(e) => e.currentTarget.open && laden()}>
      <summary>{LIZENZ_TEXT_NAME[id]}</summary>
      {fehler ? <p className="hint warn">Der Lizenztext ließ sich nicht laden.</p> : <pre tabIndex={0}>{text ?? 'Lädt …'}</pre>}
    </details>
  );
}

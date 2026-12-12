/* Einstellungen › Datensicherung (§5 „Sicherung ins Ziel“, §6.10; Issue #60, Entscheidung vom 12.12.2026):
 * Sicherungsziel außerhalb des Macs (iCloud Drive, USB-Stick, externe Platte) wählen, ändern, entfernen; Stand der
 * letzten Sicherung ins Ziel oder der Fehler; „Jetzt sichern“ und „Ziel prüfen“ mit Fortschritt; Wiederherstellen aus
 * einem Sicherungsziel (auch auf einem leeren Mac). Die Arbeit macht Rust (lib/zielsicherung.ts). Die Sicherungen
 * auf diesem Mac stehen unter „Daten“. */
import { useCallback, useEffect, useState } from 'react';
import { open } from '@tauri-apps/plugin-dialog';
import { relaunch } from '@tauri-apps/plugin-process';
import {
  ArchiveRestore,
  CircleCheck,
  Cloud,
  FileSearch,
  FolderOpen,
  FolderSearch,
  HardDriveDownload,
  HardDriveUpload,
  LoaderCircle,
  TriangleAlert,
  X,
} from 'lucide-react';
import { inTauri } from '../../lib/menu';
import { ART_TEXT, anzahlText, groesseText, zeitpunktText, type Sicherung } from '../../lib/sicherungen';
import {
  PROBLEM_TEXT,
  ausZielWiederherstellen,
  ergebnisText,
  fortschrittAnteil,
  fortschrittText,
  holText,
  icloudVorschlag,
  laufText,
  problemeNachArt,
  pruefText,
  wannText,
  zielEinrichten,
  zielEntfernen,
  zielKopien,
  zielPruefen,
  zielSpeichern,
  zielStatus,
  zielZeigen,
  zielsicherungAusfuehren,
  type Fortschritt,
  type HolBericht,
  type Problem,
  type ZielKopien,
  type ZielStatus,
} from '../../lib/zielsicherung';
import { useUi } from '../../store/ui';
import { Ladeansicht, fehlerText, useLaden } from './Laden';
import { SetCard, SetRow } from './SetRow';

interface Stand {
  status: ZielStatus;
  /** `iCloud Drive/Kladdy-Sicherung`, wenn es iCloud Drive gibt */
  vorschlag: string | null;
}

const ladenStand = async (): Promise<Stand> => {
  const [status, vorschlag] = await Promise.all([zielStatus(), icloudVorschlag()]);
  return { status, vorschlag };
};

/** Gemeinsamer Schlüssel der Rückfragen auf dieser Seite. */
const FRAGE = 'datensicherung-frage';

function frageWeg(): void {
  const ui = useUi.getState();
  const t = ui.toasts.find((x) => x.key === FRAGE);
  if (t) ui.dismissToast(t.id);
}

/** So viele Dateien je Problemart anzeigen. */
const FUNDE_MAX = 20;

export default function Datensicherung() {
  const { zustand, neuLaden, erneut } = useLaden(ladenStand);
  if (zustand.status !== 'ok') return <Ladeansicht zustand={zustand} icon={HardDriveUpload} was="Die Datensicherung" erneut={erneut} />;
  return (
    <>
      <ZielKarte stand={zustand.daten} neuLaden={neuLaden} />
      <WiederherstellenKarte ziel={zustand.daten.status.ziel?.ordner ?? null} demo={zustand.daten.status.demo} />
    </>
  );
}

/* ---------- Sicherungsziel ---------- */

type Ergebnis = { art: 'ok' | 'warn'; text: string; probleme: Problem[] } | null;

function ZielKarte({ stand, neuLaden }: { stand: Stand; neuLaden: () => Promise<void> }) {
  const showToast = useUi((s) => s.showToast);
  const { status, vorschlag } = stand;
  const ziel = status.ziel;
  const nativ = inTauri();
  const [beschaeftigt, setBeschaeftigt] = useState<'waehlen' | 'sichern' | 'pruefen' | 'zeigen' | null>(null);
  const [ergebnis, setErgebnis] = useState<Ergebnis>(null);
  const [fortschritt, setFortschritt] = useState<Fortschritt | null>(status.laeuft);
  const laeuft = beschaeftigt === 'sichern' || beschaeftigt === 'pruefen' || !!status.laeuft;
  const gesperrt = !!beschaeftigt || !nativ || status.demo;

  // Fortschritt abfragen, solange etwas läuft (auch der automatische Lauf beim Start)
  useEffect(() => {
    if (!laeuft) {
      setFortschritt(null);
      return;
    }
    let aus = false;
    const id = window.setInterval(() => {
      void zielStatus()
        .then((s) => {
          if (aus) return;
          setFortschritt(s.laeuft);
          if (!s.laeuft && !beschaeftigt) void neuLaden();
        })
        .catch(() => undefined);
    }, 700);
    return () => {
      aus = true;
      window.clearInterval(id);
    };
  }, [laeuft, beschaeftigt, neuLaden]);

  const sichern = useCallback(
    async (anlass: 'manuell' | 'automatisch') => {
      setBeschaeftigt('sichern');
      setErgebnis(null);
      try {
        const l = await zielsicherungAusfuehren(anlass);
        if (l) setErgebnis({ art: l.probleme.length ? 'warn' : 'ok', text: ergebnisText(l), probleme: l.probleme });
      } catch (e) {
        setErgebnis({ art: 'warn', text: `Sichern ins Ziel ging nicht: ${fehlerText(e)}`, probleme: [] });
      } finally {
        setBeschaeftigt(null);
        await neuLaden();
      }
    },
    [neuLaden],
  );

  const einrichten = async (ordner: string) => {
    setBeschaeftigt('waehlen');
    setErgebnis(null);
    try {
      const info = await zielEinrichten(ordner);
      await zielSpeichern(info.ordner);
      await neuLaden();
      showToast({ text: `Sicherungsziel: ${info.ordner}` });
    } catch (e) {
      setBeschaeftigt(null);
      showToast({ text: `Dieses Ziel geht nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
      return;
    }
    setBeschaeftigt(null);
    // erste Sicherung gleich (kann bei vielen Belegdateien dauern, Fortschritt unten)
    void sichern('automatisch');
  };

  const waehlen = async () => {
    try {
      const r = await open({ title: 'Ordner für die Sicherung wählen', directory: true, multiple: false, defaultPath: ziel?.ordner });
      if (typeof r === 'string') await einrichten(r);
    } catch (e) {
      showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
    }
  };

  const entfernen = () =>
    showToast({
      key: FRAGE,
      text: 'Sicherungsziel entfernen? Kladdy sichert dann nur noch auf diesem Mac. Was schon im Ziel liegt, bleibt dort unverändert.',
      icon: 'warn',
      sticky: true,
      actions: [
        {
          label: 'Entfernen',
          run: () => {
            frageWeg();
            setErgebnis(null);
            void zielEntfernen()
              .then(() => neuLaden())
              .catch((e: unknown) => showToast({ text: fehlerText(e), icon: 'warn', sticky: true }));
          },
        },
        { label: 'Abbrechen', run: frageWeg },
      ],
    });

  const pruefen = async () => {
    setBeschaeftigt('pruefen');
    setErgebnis(null);
    try {
      const b = await zielPruefen();
      setErgebnis({ art: b.probleme.length ? 'warn' : 'ok', text: pruefText(b), probleme: b.probleme });
    } catch (e) {
      setErgebnis({ art: 'warn', text: `Prüfen ging nicht: ${fehlerText(e)}`, probleme: [] });
    } finally {
      setBeschaeftigt(null);
    }
  };

  const zeigen = async () => {
    setBeschaeftigt('zeigen');
    try {
      await zielZeigen();
    } catch (e) {
      showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
    } finally {
      setBeschaeftigt(null);
    }
  };

  const icloudAktiv = !!vorschlag && !!ziel && ziel.ordner === vorschlag;

  return (
    <SetCard title="Sicherungsziel" i={1}>
      <SetRow id="sicherungsziel" label="Ziel außerhalb dieses Macs" value={ziel ? (ziel.icloud ? 'iCloud Drive' : 'Ordner') : 'keins'}>
        {status.demo ? <p className="hint warn">Mit geladenen Demo-Daten wird nicht ins Sicherungsziel gesichert.</p> : null}
        {ziel ? (
          <p className="mono" title={ziel.ordner}>
            {ziel.ordner}
          </p>
        ) : (
          <p className="hint">
            Noch kein Ziel gewählt. Die Sicherungen liegen bisher nur auf diesem Mac – ist er defekt oder weg, sind sie es auch.
          </p>
        )}
        {ziel && !ziel.erreichbar ? (
          <div className="set-note warn" role="status">
            <TriangleAlert />
            <span>Das Ziel ist gerade nicht erreichbar (USB-Stick nicht eingesteckt, iCloud Drive aus?). Kladdy sichert, sobald es wieder da ist.</span>
          </div>
        ) : null}
        {ziel?.gleicher_datentraeger ? (
          <div className="set-note warn" role="status">
            <TriangleAlert />
            <span>
              Dieses Ziel liegt auf demselben Datenträger wie deine Daten. Fällt der Mac aus, sind beide weg. Besser iCloud Drive, einen
              USB-Stick oder eine externe Platte wählen.
            </span>
          </div>
        ) : null}
        <div className="row wrap">
          <button type="button" className="btn subtle" disabled={gesperrt} onClick={() => void waehlen()}>
            {beschaeftigt === 'waehlen' ? <LoaderCircle className="ic spin" /> : <FolderSearch />}
            {ziel ? 'Anderen Ordner wählen …' : 'Ordner wählen …'}
          </button>
          {vorschlag && !icloudAktiv ? (
            <button type="button" className="btn subtle" disabled={gesperrt} onClick={() => void einrichten(vorschlag)}>
              <Cloud />
              iCloud Drive verwenden
            </button>
          ) : null}
          {ziel ? (
            <>
              <button type="button" className="btn ghost" disabled={!!beschaeftigt || !nativ || !ziel.erreichbar} onClick={() => void zeigen()}>
                <FolderOpen />
                Im Finder zeigen
              </button>
              <button type="button" className="btn ghost" disabled={!!beschaeftigt || !nativ} onClick={entfernen}>
                <X />
                Entfernen
              </button>
            </>
          ) : null}
        </div>
        <p className="hint">
          Kladdy legt im Ziel den Ordner „Kladdy-Sicherung“ an und kopiert dorthin die Datenbank (geprüft, ältere Kopien rotierend wie
          auf diesem Mac) und jede Belegdatei und jedes Logo genau einmal. Nichts im Ziel wird überschrieben, Belegdateien werden dort
          nie gelöscht. Bei iCloud Drive empfiehlt sich der Erweiterte Datenschutz für iCloud (Ende-zu-Ende-Verschlüsselung).
        </p>
      </SetRow>
      {ziel ? (
        <SetRow id="zielsicherung" label="Sicherung ins Ziel">
          <StandAnzeige status={status} />
          {laeuft ? <FortschrittAnzeige f={fortschritt} pruefen={beschaeftigt === 'pruefen'} /> : null}
          <div className="row wrap">
            <button type="button" className="btn subtle" disabled={gesperrt || laeuft || !ziel.erreichbar} onClick={() => void sichern('manuell')}>
              {beschaeftigt === 'sichern' ? <LoaderCircle className="ic spin" /> : <HardDriveDownload />}
              {beschaeftigt === 'sichern' ? 'Sichere …' : 'Jetzt sichern'}
            </button>
            <button type="button" className="btn ghost" disabled={gesperrt || laeuft || !ziel.erreichbar} onClick={() => void pruefen()}>
              {beschaeftigt === 'pruefen' ? <LoaderCircle className="ic spin" /> : <FileSearch />}
              {beschaeftigt === 'pruefen' ? 'Prüfe …' : 'Ziel prüfen'}
            </button>
          </div>
          {ergebnis ? <ErgebnisAnzeige e={ergebnis} /> : null}
          <p className="hint">
            Automatisch einmal am Tag nach dem Start (im Hintergrund) und vor jedem Update. „Ziel prüfen“ liest jede Datei im Ziel und
            vergleicht sie mit ihrer Prüfsumme; Dateien, die nur in iCloud liegen, werden dafür geladen.
          </p>
        </SetRow>
      ) : null}
    </SetCard>
  );
}

function StandAnzeige({ status }: { status: ZielStatus }) {
  const erfolg = status.letzter_erfolg;
  const fehler = status.letzter_fehler;
  return (
    <>
      <p>
        {erfolg ? (
          <>
            Letzte Sicherung ins Ziel: <b>{laufText(erfolg)}</b>
          </>
        ) : (
          'Noch keine Sicherung in dieses Ziel.'
        )}
      </p>
      {fehler ? (
        <div className="set-note warn" role="alert">
          <TriangleAlert />
          <span>
            <b>Letzter Versuch {wannText(fehler.zeitpunkt)} ging nicht:</b> {fehler.text}
          </span>
        </div>
      ) : null}
      {erfolg && erfolg.probleme.length ? <ProblemListe probleme={erfolg.probleme} /> : null}
    </>
  );
}

function FortschrittAnzeige({ f, pruefen }: { f: Fortschritt | null; pruefen: boolean }) {
  const anteil = f ? fortschrittAnteil(f) : null;
  const text = f ? fortschrittText(f) : pruefen ? 'Dateien im Ziel werden geprüft …' : 'Sicherung ins Ziel läuft …';
  return (
    <div role="status" aria-live="polite">
      <p className="hint">{text}</p>
      <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={anteil === null ? undefined : Math.round(anteil * 100)}>
        <i style={{ width: `${Math.round((anteil ?? 0) * 100)}%` }} />
      </div>
    </div>
  );
}

function ErgebnisAnzeige({ e }: { e: NonNullable<Ergebnis> }) {
  return (
    <div className={`set-note ${e.art}`} role={e.art === 'ok' ? 'status' : 'alert'}>
      {e.art === 'ok' ? <CircleCheck /> : <TriangleAlert />}
      <span>
        {e.text}
        {e.probleme.length ? <ProblemListe probleme={e.probleme} /> : null}
      </span>
    </div>
  );
}

function ProblemListe({ probleme }: { probleme: Problem[] }) {
  return (
    <>
      {problemeNachArt(probleme).map((g) => (
        <span key={g.art}>
          <b>{PROBLEM_TEXT[g.art]}:</b>
          <ul className="sperre-liste">
            {g.pfade.slice(0, FUNDE_MAX).map((p) => (
              <li key={p} className="mono">
                {p}
              </li>
            ))}
            {g.pfade.length > FUNDE_MAX ? <li>… und {anzahlText(g.pfade.length - FUNDE_MAX)} weitere</li> : null}
          </ul>
        </span>
      ))}
    </>
  );
}

/* ---------- Wiederherstellen aus dem Ziel ---------- */

type Holen = { status: 'laeuft' } | { status: 'ok'; bericht: HolBericht } | null;

function WiederherstellenKarte({ ziel, demo }: { ziel: string | null; demo: boolean }) {
  const showToast = useUi((s) => s.showToast);
  const nativ = inTauri();
  const [liste, setListe] = useState<ZielKopien | null>(null);
  const [suche, setSuche] = useState(false);
  const [holen, setHolen] = useState<Holen>(null);
  const gesperrt = !nativ || demo || suche || holen?.status === 'laeuft';

  const oeffnen = async () => {
    setHolen(null);
    try {
      const r = await open({ title: 'Sicherungsziel wählen (Ordner „Kladdy-Sicherung“)', directory: true, multiple: false, defaultPath: ziel ?? undefined });
      if (typeof r !== 'string') return;
      setSuche(true);
      setListe(await zielKopien(r));
    } catch (e) {
      setListe(null);
      showToast({ text: `Wiederherstellen aus dem Ziel ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
    } finally {
      setSuche(false);
    }
  };

  const neuStarten = async () => {
    showToast({ key: FRAGE, text: 'Kladdy startet neu …', icon: 'warn', sticky: true, actions: [] });
    try {
      await relaunch();
    } catch {
      showToast({
        key: FRAGE,
        text: 'Neustart hat nicht geklappt. Kladdy beenden (⌘Q) und wieder öffnen – die Sicherung wird dann wiederhergestellt.',
        icon: 'warn',
        sticky: true,
        actions: [],
      });
    }
  };

  const wiederherstellen = async (ordner: string, s: Sicherung) => {
    frageWeg();
    setHolen({ status: 'laeuft' });
    try {
      const bericht = await ausZielWiederherstellen(ordner, s.name);
      setHolen({ status: 'ok', bericht });
    } catch (e) {
      setHolen(null);
      showToast({ text: `Wiederherstellen ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
    }
  };

  const fragen = (ordner: string, s: Sicherung) => {
    const ungespeichert = useUi.getState().ungespeichert ? ' Ungespeicherte Eingaben in der offenen Schublade gehen dabei verloren.' : '';
    showToast({
      key: FRAGE,
      text:
        `Sicherung vom ${zeitpunktText(s.zeitpunkt)} aus dem Ziel wiederherstellen? Kladdy holt die Kopie und fehlende Belegdateien ` +
        `auf diesen Mac und arbeitet nach dem Neustart mit diesem Stand. Der jetzige Stand wird vorher gesichert ` +
        `(${ART_TEXT['vor-wiederherstellung']}); vorhandene Belegdateien werden nie überschrieben.` +
        ungespeichert,
      icon: 'warn',
      sticky: true,
      actions: [
        { label: 'Holen und vormerken', run: () => void wiederherstellen(ordner, s) },
        { label: 'Abbrechen', run: frageWeg },
      ],
    });
  };

  const bericht = holen?.status === 'ok' ? holen.bericht : null;

  return (
    <SetCard title="Wiederherstellen" i={2}>
      <SetRow id="ziel-wiederherstellen" label="Aus Sicherungsziel wiederherstellen">
        <div className="row wrap">
          <button type="button" className="btn subtle" disabled={gesperrt || !!bericht} onClick={() => void oeffnen()}>
            {suche ? <LoaderCircle className="ic spin" /> : <ArchiveRestore />}
            Aus Sicherungsziel wiederherstellen …
          </button>
        </div>
        {holen?.status === 'laeuft' ? (
          <p className="hint" role="status">
            <LoaderCircle className="ic spin" /> Kopie und Belegdateien werden aus dem Ziel geholt und geprüft …
          </p>
        ) : null}
        {bericht ? (
          <div className={`set-note ${bericht.probleme.length ? 'warn' : 'ok'}`} role={bericht.probleme.length ? 'alert' : 'status'}>
            {bericht.probleme.length ? <TriangleAlert /> : <CircleCheck />}
            <span>
              {holText(bericht)}
              {bericht.probleme.length ? <ProblemListe probleme={bericht.probleme} /> : null}
              {' Die Sicherung wird beim nächsten Start eingesetzt; danach bietet Kladdy „Belegdateien prüfen“ an.'}
            </span>
          </div>
        ) : null}
        {bericht ? (
          <div className="row wrap">
            <button type="button" className="btn-primary sm" onClick={() => void neuStarten()}>
              <ArchiveRestore />
              Jetzt neu starten
            </button>
          </div>
        ) : null}
        {liste && !bericht ? (
          <>
            <p className="mono" title={liste.ordner}>
              {liste.ordner}
            </p>
            {liste.kopien.length === 0 ? (
              <p className="hint">In diesem Sicherungsziel liegt keine Kopie der Datenbank.</p>
            ) : (
              <div className="table-wrap sich-tabelle">
                <table className="fin-table">
                  <caption className="sr-only">Kopien im Sicherungsziel, neueste zuerst</caption>
                  <thead>
                    <tr>
                      <th className="l" scope="col">
                        Zeitpunkt
                      </th>
                      <th className="l" scope="col">
                        Anlass
                      </th>
                      <th scope="col">Größe</th>
                      <th scope="col">Buchungen</th>
                      <th scope="col">Belege</th>
                      <th scope="col">Kunden</th>
                      <th scope="col">
                        <span className="sr-only">Aktion</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {liste.kopien.map((s) => (
                      <tr key={s.name}>
                        <td className="l num" title={s.datei}>
                          {zeitpunktText(s.zeitpunkt)}
                        </td>
                        <td className="l wrap">{ART_TEXT[s.art]}</td>
                        <td className="num">{groesseText(s.groesse)}</td>
                        <td className="num">{anzahlText(s.buchungen)}</td>
                        <td className="num" title={s.belege === null ? undefined : `${anzahlText(s.belege)} abgelegte ${s.belege === 1 ? 'Belegdatei' : 'Belegdateien'}`}>
                          {anzahlText(s.rechnungen)}
                        </td>
                        <td className="num">{anzahlText(s.kunden)}</td>
                        <td className="row-act">
                          {s.fehler ? (
                            <span className="badge warn" title={s.fehler}>
                              nicht nutzbar
                            </span>
                          ) : (
                            <button type="button" className="btn ghost" disabled={gesperrt} onClick={() => fragen(liste.ordner, s)}>
                              <ArchiveRestore />
                              Wiederherstellen …
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        ) : null}
        <p className="hint">
          Auch auf einem neuen Mac: Kladdy installieren, hier den Ordner „Kladdy-Sicherung“ wählen (z. B. in iCloud Drive oder auf dem
          USB-Stick) und eine Kopie wählen. Kladdy holt sie samt fehlender Belegdateien und Logos, prüft jede Datei und setzt die Kopie
          beim Neustart ein – wie beim Wiederherstellen unter „Daten“. Kopien aus einer neueren Kladdy-Version lassen sich erst nach
          einem Update wiederherstellen.
        </p>
      </SetRow>
    </SetCard>
  );
}

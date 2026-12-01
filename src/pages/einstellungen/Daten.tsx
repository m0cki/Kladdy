/* Einstellungen › Daten (§5, §6.10, §3.1): Sicherungen, Belegdateien prüfen und (nur
 * Entwicklerversion) Demo-Daten.
 * - Sicherungen (§5, lib/sicherungen.ts): Liste aller Kopien in `sicherungen/` mit Zeitpunkt, Anlass, Größe und Inhalt,
 *   „Jetzt sichern“, „Im Finder zeigen“ und je Zeile „Wiederherstellen …“ (Warn-Toast, vormerken, Neustart; eingesetzt
 *   wird beim nächsten Start, nachdem der aktuelle Stand gesichert ist).
 * - Belegdateien prüfen (§5, lib/datenpruefung.ts): Gibt es jede abgelegte Belegdatei und jedes Logo noch, und passt
 *   die Prüfsumme? Nur lesend; Funde werden aufgelistet, nichts wird repariert oder gelöscht.
 * - Kein Tectonic mehr hier (Entscheidung vom 30.11.2026): es gehört zu Kladdy, PDFs prüft man in den Vorlagen.
 * - Demo-Daten: nur bei `import.meta.env.DEV` (lib/demo.ts). Laden und Entfernen fragen per Warn-Toast nach und laden
 *   danach die Oberfläche neu, weil die App dann eine andere Datenbankdatei öffnet. */
import { useState } from 'react';
import { relaunch } from '@tauri-apps/plugin-process';
import {
  Archive,
  ArchiveRestore,
  CircleCheck,
  Database,
  FileSearch,
  FlaskConical,
  FolderOpen,
  HardDriveDownload,
  LoaderCircle,
  Trash2,
  TriangleAlert,
} from 'lucide-react';
import { belegdateienPruefen, dateiBerichtText, fundText, type DateiBericht } from '../../lib/datenpruefung';
import { DEMO_MOEGLICH, demoEntfernen, demoLaden, neuStarten, useDemo } from '../../lib/demo';
import { inTauri } from '../../lib/menu';
import {
  ART_TEXT,
  anzahlText,
  groesseText,
  sicherungAnlegen,
  sicherungenAuflisten,
  sicherungenOrdnerZeigen,
  wiederherstellenVormerken,
  zeitpunktText,
  type Sicherung,
} from '../../lib/sicherungen';
import { useUi } from '../../store/ui';
import { Ladeansicht, fehlerText, useLaden } from './Laden';
import { SetCard, SetRow } from './SetRow';

export default function Daten() {
  return (
    <>
      <Sicherungen />
      {DEMO_MOEGLICH ? <DemoDaten /> : null}
    </>
  );
}

/* ---------- Sicherungen ---------- */

/** Gemeinsamer Schlüssel der Rückfragen auf dieser Seite (Wiederherstellen, Demo-Daten): immer nur eine offen. */
const FRAGE = 'daten-frage';

function frageWeg(): void {
  const ui = useUi.getState();
  const t = ui.toasts.find((x) => x.key === FRAGE);
  if (t) ui.dismissToast(t.id);
}

/** So viele Zeilen sind ohne „Alle zeigen“ sichtbar. */
const KURZ = 8;

function Sicherungen() {
  const { zustand, neuLaden, erneut } = useLaden(sicherungenAuflisten);
  if (zustand.status !== 'ok') return <Ladeansicht zustand={zustand} icon={Archive} was="Die Sicherungen" erneut={erneut} />;
  return <SicherungenKarte liste={zustand.daten} neuLaden={neuLaden} />;
}

function SicherungenKarte({ liste, neuLaden }: { liste: Sicherung[]; neuLaden: () => Promise<void> }) {
  const showToast = useUi((s) => s.showToast);
  const demo = useDemo((s) => s.aktiv);
  const [beschaeftigt, setBeschaeftigt] = useState<'sichern' | 'zeigen' | 'wiederherstellen' | null>(null);
  const [alle, setAlle] = useState(false);
  const nativ = inTauri();
  const gesperrt = !!beschaeftigt || !nativ || demo;
  const sichtbar = alle ? liste : liste.slice(0, KURZ);

  const sichern = async () => {
    setBeschaeftigt('sichern');
    try {
      const neu = await sicherungAnlegen('manuell');
      await neuLaden();
      showToast({ text: neu ? `Gesichert (${groesseText(neu.groesse)})` : 'Noch keine Daten zum Sichern' });
    } catch (e) {
      showToast({ text: `Sichern ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
    } finally {
      setBeschaeftigt(null);
    }
  };

  const zeigen = async () => {
    setBeschaeftigt('zeigen');
    try {
      await sicherungenOrdnerZeigen();
    } catch (e) {
      showToast({ text: fehlerText(e), icon: 'warn', sticky: true });
    } finally {
      setBeschaeftigt(null);
    }
  };

  const wiederherstellen = async (s: Sicherung) => {
    frageWeg();
    setBeschaeftigt('wiederherstellen');
    try {
      await wiederherstellenVormerken(s.name);
    } catch (e) {
      setBeschaeftigt(null);
      showToast({ text: `Wiederherstellen ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
      return;
    }
    showToast({ key: FRAGE, text: 'Kladdy startet neu …', icon: 'warn', sticky: true, actions: [] });
    try {
      await relaunch();
    } catch {
      setBeschaeftigt(null);
      showToast({
        key: FRAGE,
        text: 'Neustart hat nicht geklappt. Kladdy beenden (⌘Q) und wieder öffnen – die Sicherung wird dann wiederhergestellt.',
        icon: 'warn',
        sticky: true,
        actions: [],
      });
    }
  };

  const fragen = (s: Sicherung) => {
    const ungespeichert = useUi.getState().ungespeichert ? ' Ungespeicherte Eingaben in der offenen Schublade gehen dabei verloren.' : '';
    showToast({
      key: FRAGE,
      text:
        `Sicherung vom ${zeitpunktText(s.zeitpunkt)} wiederherstellen? Kladdy startet neu und arbeitet danach mit diesem Stand. ` +
        `Alles, was seitdem erfasst wurde, ist dann nicht mehr zu sehen – der jetzige Stand wird vorher gesichert (${ART_TEXT['vor-wiederherstellung']}).` +
        ungespeichert,
      icon: 'warn',
      sticky: true,
      actions: [
        { label: 'Wiederherstellen und neu starten', run: () => void wiederherstellen(s) },
        { label: 'Abbrechen', run: frageWeg },
      ],
    });
  };

  return (
    <SetCard title="Sicherungen" i={1}>
      <SetRow id="sicherungen" label="Sicherungen der Datenbank" value={liste.length === 1 ? '1 Kopie' : `${anzahlText(liste.length)} Kopien`}>
        <div className="row wrap">
          <button type="button" className="btn subtle" disabled={gesperrt} onClick={() => void sichern()}>
            {beschaeftigt === 'sichern' ? <LoaderCircle className="ic spin" /> : <HardDriveDownload />}
            {beschaeftigt === 'sichern' ? 'Sichere …' : 'Jetzt sichern'}
          </button>
          <button type="button" className="btn ghost" disabled={!!beschaeftigt || !nativ} onClick={() => void zeigen()}>
            <FolderOpen />
            Im Finder zeigen
          </button>
        </div>
        {demo ? <p className="hint warn">Mit geladenen Demo-Daten wird nicht gesichert und nicht wiederhergestellt.</p> : null}
        {liste.length === 0 ? (
          <p className="hint">Noch keine Sicherung vorhanden. Die erste entsteht beim nächsten Start oder über „Jetzt sichern“.</p>
        ) : (
          <div className="table-wrap sich-tabelle">
            <table className="fin-table">
              <caption className="sr-only">Sicherungen, neueste zuerst</caption>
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
                {sichtbar.map((s) => (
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
                        <button type="button" className="btn ghost" disabled={gesperrt} onClick={() => fragen(s)}>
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
        {liste.length > KURZ ? (
          <div className="row wrap">
            <button type="button" className="btn ghost" onClick={() => setAlle((a) => !a)} aria-expanded={alle}>
              {alle ? 'Nur die neuesten zeigen' : `Alle ${anzahlText(liste.length)} zeigen`}
            </button>
          </div>
        ) : null}
        <p className="hint">
          Kladdy sichert die Datenbank bei jedem Start (vom heutigen Tag alle, höchstens 10, für 10 Tage je Tag eine,
          für ein Jahr je Monat eine und für 10 Jahre je Jahr eine), vor jedem Update (davon die letzten 5) und vor jeder
          Umstellung der Datenbank. Die Kopien liegen auf diesem Mac neben der Datenbank; abgelegte Belegdateien und das
          Logo sind nicht enthalten. Kopiere den Ordner ab und zu auf einen USB-Stick oder eine externe Platte. Von Hand angelegte
          Sicherungen und solche von vor einer Umstellung der Datenbank werden nie automatisch gelöscht.
        </p>
      </SetRow>
      <Belegdateien />
    </SetCard>
  );
}

type DateiPruefung = { status: 'laeuft' } | { status: 'ok'; bericht: DateiBericht } | { status: 'fehler'; text: string };

/** Nur so viele Funde je Liste anzeigen. */
const FUNDE_MAX = 20;

function Belegdateien() {
  const demo = useDemo((s) => s.aktiv);
  const [pruefung, setPruefung] = useState<DateiPruefung | null>(null);
  const nativ = inTauri();

  const pruefen = async () => {
    setPruefung({ status: 'laeuft' });
    try {
      setPruefung({ status: 'ok', bericht: await belegdateienPruefen() });
    } catch (e) {
      setPruefung({ status: 'fehler', text: `Prüfen ging nicht: ${fehlerText(e)}` });
    }
  };

  const liste = (titel: string, funde: DateiBericht['fehlend']) =>
    funde.length ? (
      <span>
        <b>{titel}</b>
        <ul className="sperre-liste">
          {funde.slice(0, FUNDE_MAX).map((f) => (
            <li key={`${f.id}-${f.pfad}`} className="mono">
              {fundText(f)}
            </li>
          ))}
          {funde.length > FUNDE_MAX ? <li>… und {anzahlText(funde.length - FUNDE_MAX)} weitere</li> : null}
        </ul>
      </span>
    ) : null;

  const bericht = pruefung?.status === 'ok' ? pruefung.bericht : null;
  const allesGut = bericht !== null && !bericht.fehlend.length && !bericht.veraendert.length;

  return (
    <SetRow id="belegdateien" label="Belegdateien prüfen">
      <div className="row wrap">
        <button type="button" className="btn subtle" disabled={!nativ || pruefung?.status === 'laeuft'} onClick={() => void pruefen()}>
          {pruefung?.status === 'laeuft' ? <LoaderCircle className="ic spin" /> : <FileSearch />}
          {pruefung?.status === 'laeuft' ? 'Prüfe …' : 'Prüfen'}
        </button>
      </div>
      {bericht ? (
        <div className={`set-note ${allesGut ? 'ok' : 'warn'}`} role={allesGut ? 'status' : 'alert'}>
          {allesGut ? <CircleCheck /> : <TriangleAlert />}
          <span>
            {dateiBerichtText(bericht)}
            {liste('Fehlt:', bericht.fehlend)}
            {liste('Verändert:', bericht.veraendert)}
            {allesGut ? null : ' Kladdy ändert und löscht dabei nichts. Fehlende Dateien aus einer eigenen Kopie des Ordners zurücklegen.'}
          </span>
        </div>
      ) : pruefung?.status === 'fehler' ? (
        <div className="set-note warn" role="alert">
          <TriangleAlert />
          <span>{pruefung.text}</span>
        </div>
      ) : (
        <p className="hint">
          Liest jede abgelegte Belegdatei und das Logo und vergleicht sie mit der gespeicherten Prüfsumme. Nur lesend, es wird nichts verändert.
          {demo ? ' Geprüft wird die geöffnete Demo-Datenbank.' : ''}
        </p>
      )}
    </SetRow>
  );
}

/* ---------- Demo-Daten (nur Entwicklerversion) ---------- */

function DemoDaten() {
  const aktiv = useDemo((s) => s.aktiv);
  const showToast = useUi((s) => s.showToast);
  const [laeuft, setLaeuft] = useState(false);
  const nativ = inTauri();

  const ausfuehren = async (aktion: () => Promise<unknown>, was: string) => {
    frageWeg();
    setLaeuft(true);
    try {
      await aktion();
      neuStarten();
    } catch (e) {
      setLaeuft(false);
      showToast({ text: `${was} ging nicht: ${fehlerText(e)}`, icon: 'warn', sticky: true });
    }
  };

  const laden = () =>
    showToast({
      key: FRAGE,
      text: 'Demo-Daten laden? Kladdy wechselt auf eine eigene Demo-Datenbank und lädt neu. Deine Daten bleiben unverändert.',
      icon: 'warn',
      sticky: true,
      actions: [
        { label: 'Laden', run: () => void ausfuehren(demoLaden, 'Laden') },
        { label: 'Abbrechen', run: frageWeg },
      ],
    });

  const entfernen = () =>
    showToast({
      key: FRAGE,
      text: 'Demo-Daten entfernen? Die Demo-Datenbank und im Demo-Modus abgelegte Belege werden gelöscht, danach öffnet Kladdy wieder deine Daten.',
      icon: 'warn',
      sticky: true,
      actions: [
        { label: 'Entfernen', run: () => void ausfuehren(demoEntfernen, 'Entfernen') },
        { label: 'Abbrechen', run: frageWeg },
      ],
    });

  return (
    <SetCard title="Demo-Daten" i={2}>
      <SetRow id="demo-daten" label="Demo-Daten" value={aktiv ? 'aktiv' : 'aus'}>
        <div className={`set-note ${aktiv ? 'warn' : ''}`}>
          {aktiv ? <FlaskConical /> : <Database />}
          <span>
            {aktiv ? (
              <>
                <b>Demo-Daten sind geladen.</b> Alles, was du jetzt erfasst, landet in der Demo-Datenbank und verschwindet beim
                Entfernen. Deine eigenen Daten liegen unverändert daneben.
              </>
            ) : (
              <>
                <b>Nur in der Entwicklerversion.</b> Lädt ein erfundenes Kleingewerbe (Haus- & Gartenservice) mit rund 450
                Buchungen, 220 Kunden, Quittungen, Rechnungen und Terminen über die letzten 22 Monate. Es liegt in einer eigenen
                Datenbankdatei, deine Daten bleiben unberührt.
              </>
            )}
          </span>
        </div>
        <div className="row wrap">
          {aktiv ? (
            <button type="button" className="btn danger" disabled={laeuft || !nativ} onClick={entfernen}>
              {laeuft ? <LoaderCircle className="ic spin" /> : <Trash2 />}
              {laeuft ? 'Entferne …' : 'Demo-Daten entfernen'}
            </button>
          ) : (
            <button type="button" className="btn-primary sm" disabled={laeuft || !nativ} onClick={laden}>
              {laeuft ? <LoaderCircle className="ic spin" /> : <FlaskConical />}
              {laeuft ? 'Lade …' : 'Demo-Daten laden'}
            </button>
          )}
        </div>
        {!nativ ? <p className="hint">Nur in der Mac-App (npm run tauri dev).</p> : null}
      </SetRow>
    </SetCard>
  );
}

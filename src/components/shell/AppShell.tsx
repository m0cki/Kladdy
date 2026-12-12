/* App-Rahmen: Aurora, Seitenleiste, Kopfzeile, Inhalt, Schubladen, Toasts, beim Start Update-Prüfung
 * und Meldung, wenn die Sicherung vor einem Datenbank-Update fehlgeschlagen ist, eine Sicherung wiederhergestellt
 * wurde oder die automatische Sicherung beim Start nicht geklappt hat (lib/sicherungen.ts); danach im Hintergrund die
 * Sicherung ins Ziel außerhalb des Macs (lib/zielsicherung.ts). Passt die Datenbank nicht
 * zu dieser Version oder fehlen nach dem Update Daten, liegt die Sperrseite über allem (DatenbankSperre).
 * Nach einem Update mit wichtigen Neuerungen einmal der Hinweis „Neu in Kladdy“ (NeuigkeitenDialog, nie über der Sperrseite).
 * Nach dem Umstieg auf den neuen Vorlagen-Baukasten der Hinweis, die übernommenen Vorlagen anzusehen (bis „Verstanden“).
 * Datei-Drop aufs Fenster: lib/belegablage.ts (Overlay „Beleg hier ablegen“).
 * Globale Kürzel: In der Mac-App gehören ⌘N, ⌘O, ⇧⌘L und ⌘\ dem nativen Menü (Events über lib/menu.ts);
 * im Browser (npm run dev) übernimmt sie der Tastatur-Handler hier. ⌘K (Suche) ist immer Sache der Oberfläche. */
import { useEffect, useRef } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { relaunch } from '@tauri-apps/plugin-process';
import { watchBelegDrop } from '../../lib/belegablage';
import { datenbank, datenbankVerfuegbar, sicherungsFehler } from '../../lib/db';
import { demoStatusLaden } from '../../lib/demo';
import { runCommand } from '../../lib/commands';
import { watchFenster } from '../../lib/fenster';
import { inTauri, onMenu, type MenuId } from '../../lib/menu';
import { bereichPfad, isEinstellungen } from '../../lib/einstellungen-index';
import { startBericht, wenigerDatenText, wiederhergestelltText } from '../../lib/sicherungen';
import { autoCheckOnStart } from '../../lib/updates';
import { beimStart as zielsicherungBeimStart } from '../../lib/zielsicherung';
import { neuigkeitenBeimStart } from '../../lib/neuigkeiten';
import { ladeUmstiegHinweis, umstiegHinweisGesehen } from '../../lib/queries/vorlagen';
import { UMSTIEG_TEXT, UMSTIEG_TOAST } from '../../lib/vorlagen/editor';
import { eigenSchluessel } from '../../lib/vorlagen/eigene';
import { useUi } from '../../store/ui';
import { Toasts } from '../ui/Toasts';
import { Sidebar } from './Sidebar';
import { Topbar } from './Topbar';
import { ErfassenSchublade } from '../erfassen/ErfassenSchublade';
import { KundeSchublade } from '../kunden/KundeSchublade';
import { TerminSchublade } from '../termine/TerminSchublade';
import { BelegDropOverlay } from '../belege/BelegDropOverlay';
import { BelegDialog } from '../belege/BelegDialog';
import { DokumentVorschau } from '../belege/DokumentVorschau';
import { LoeschDialog } from '../buchungen/LoeschDialog';
import { DatenbankSperre } from './DatenbankSperre';
import { NeuigkeitenDialog } from './NeuigkeitenDialog';

export function AppShell() {
  const collapsed = useUi((s) => s.sidebarCollapsed);
  const closeDrawer = useUi((s) => s.closeDrawer);
  const setZurueck = useUi((s) => s.setZurueck);
  const searchRef = useRef<HTMLInputElement>(null);
  const { pathname, search } = useLocation();
  const navigate = useNavigate();
  // aktuelle navigate-Funktion für Menü-Events (Listener wird nur einmal angemeldet)
  const navRef = useRef(navigate);
  useEffect(() => {
    navRef.current = navigate;
  }, [navigate]);

  useEffect(() => onMenu((id) => runCommand(id, { navigate: (to) => navRef.current(to) })), []);
  useEffect(() => watchFenster(), []);
  // Datei aufs Fenster ziehen ⇒ Beleg ablegen (nur Mac-App)
  useEffect(() => watchBelegDrop(), []);
  // Update-Prüfung beim Start: höchstens einmal am Tag, nur wenn eingeschaltet (§3.2)
  useEffect(() => autoCheckOnStart(), []);
  // Hinweis „Neu in Kladdy“ nach einem Update (§3.2, lib/neuigkeiten.ts): erst wenn die Datenbank offen ist. Bleibt sie
  // gesperrt (DatenbankSperre), wird nichts gezeigt und nichts gemerkt – dann beim nächsten Start.
  useEffect(() => {
    if (datenbankVerfuegbar()) void datenbank().then(() => neuigkeitenBeimStart(), () => undefined);
  }, []);
  // Hinweis nach dem Umstieg auf den neuen Vorlagen-Baukasten (Typst, Phase 2b): solange eigene Vorlagen ohne neues
  // Modell da sind und er nicht weggeklickt ist (Einstellung 'vorlagen_umstieg_gesehen'; die Vorlagen-Seite zeigt ihn auch)
  useEffect(() => {
    if (!datenbankVerfuegbar()) return;
    void datenbank()
      .then(() => ladeUmstiegHinweis())
      .then((liste) => {
        const erste = liste[0];
        if (!erste) return;
        const ui = useUi.getState();
        const weg = () => {
          const t = useUi.getState().toasts.find((x) => x.key === UMSTIEG_TOAST);
          if (t) useUi.getState().dismissToast(t.id);
        };
        ui.showToast({
          key: UMSTIEG_TOAST,
          text: UMSTIEG_TEXT,
          icon: 'info',
          sticky: true,
          actions: [
            {
              label: 'Ansehen',
              run: () => {
                weg();
                navRef.current(`/belege/vorlagen?${new URLSearchParams({ art: erste.art, design: eigenSchluessel(erste.id) }).toString()}`);
              },
            },
            {
              label: 'Verstanden',
              run: () => {
                weg();
                void umstiegHinweisGesehen().catch(() => undefined);
              },
            },
          ],
        });
      })
      .catch(() => undefined);
  }, []);
  // Sicherung vor einem Datenbank-Update fehlgeschlagen? Die Datenbank bleibt dann zu (§5) – Toast bleibt stehen
  useEffect(() => {
    void sicherungsFehler()
      .then((text) => {
        if (!text) return;
        useUi.getState().showToast({
          key: 'sicherung',
          text,
          icon: 'warn',
          sticky: true,
          actions: [{ label: 'Neu starten', run: () => void relaunch().catch((e: unknown) => console.error('Neustart fehlgeschlagen', e)) }],
        });
      })
      .catch(() => undefined);
  }, []);
  // Was beim Start mit den Sicherungen passiert ist (einmal abholbar): Wiederherstellen erledigt oder fehlgeschlagen,
  // automatische Sicherung fehlgeschlagen, deutlich weniger Daten als in einer Sicherung der letzten 30 Tage.
  // Die App läuft in jedem Fall normal weiter.
  useEffect(() => {
    void startBericht()
      .then((b) => {
        const ui = useUi.getState();
        const ansehen = { label: 'Sicherungen ansehen', run: () => navRef.current(bereichPfad('daten', 'sicherungen')) };
        if (b.wiederhergestellt) {
          // nach dem Wiederherstellen (auch aus dem Sicherungsziel) nachsehen, ob alle Belegdateien da sind
          const pruefen = { label: 'Belegdateien prüfen', run: () => navRef.current(bereichPfad('daten', 'belegdateien')) };
          ui.showToast({ key: 'wiederhergestellt', text: wiederhergestelltText(b.wiederhergestellt), icon: 'check', sticky: true, actions: [pruefen] });
        }
        if (b.weniger_daten) {
          ui.showToast({ key: 'sicherung-weniger-daten', text: wenigerDatenText(b.weniger_daten), icon: 'warn', sticky: true, actions: [ansehen] });
        }
        b.fehler.forEach((text, i) => ui.showToast({ key: `sicherung-start-${i}`, text, icon: 'warn', sticky: true, actions: [ansehen] }));
      })
      .catch(() => undefined);
  }, []);
  // Datenbank gleich beim Start öffnen: Migrationen laufen, danach der Vergleich mit der Sicherung von vor dem Update
  // (lib/datenpruefung.ts). Fehler zeigen die Seiten selbst bzw. die Sperrseite (DatenbankSperre).
  useEffect(() => {
    if (datenbankVerfuegbar()) void datenbank().catch(() => undefined);
  }, []);
  // Sicherung ins Ziel außerhalb des Macs (lib/zielsicherung.ts): nach dem Öffnen der Datenbank (die lokale Sicherung
  // beim Start ist dann fertig) im Hintergrund, einmal am Tag; alle 30 Minuten wird nachgesehen, ob sie noch fehlt
  // (USB-Stick später eingesteckt). Nach 7 Tagen ohne Erfolg ein ruhiger Hinweis mit Weg in die Einstellungen.
  useEffect(() => {
    if (!datenbankVerfuegbar()) return;
    let abmelden: (() => void) | null = null;
    let aus = false;
    void datenbank().then(
      () => {
        if (aus) return;
        abmelden = zielsicherungBeimStart((text) =>
          useUi.getState().showToast({
            key: 'zielsicherung-warnung',
            text,
            icon: 'info',
            actions: [{ label: 'Datensicherung', run: () => navRef.current(bereichPfad('datensicherung', 'zielsicherung')) }],
          }),
        );
      },
      () => undefined,
    );
    return () => {
      aus = true;
      abmelden?.();
    };
  }, []);
  // Nur Entwicklerversion: Ist die Demo-Datenbank offen? (Hinweis in der Kopfzeile)
  useEffect(() => {
    if (import.meta.env.DEV) void demoStatusLaden().catch(() => undefined);
  }, []);

  // Rückweg aus den Einstellungen merken
  useEffect(() => {
    if (!isEinstellungen(pathname)) setZurueck(pathname + search);
  }, [pathname, search, setZurueck]);

  useEffect(() => {
    const native = inTauri();
    const onKey = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      const k = e.key.toLowerCase();
      if (k === 'k' && !e.shiftKey) {
        e.preventDefault();
        searchRef.current?.focus();
        searchRef.current?.select();
        return;
      }
      if (native) return; // sonst doppelt: das native Menü löst die Aktion bereits aus
      let id: MenuId | null = null;
      if (e.key === '\\') id = 'seitenleiste';
      else if (k === 'l' && e.shiftKey) id = 'hell-dunkel';
      else if (k === 'n' && !e.shiftKey) id = 'erfassen';
      else if (k === 'o' && !e.shiftKey) id = 'importieren';
      if (id) {
        e.preventDefault();
        runCommand(id, { navigate: (to) => navRef.current(to) });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Seitenwechsel: offene Schublade schließen (außer einer Erfassen-Schublade mit ungespeicherten Eingaben), nach oben scrollen
  useEffect(() => {
    const { drawer, ungespeichert } = useUi.getState();
    if (!(drawer === 'erfassen' && ungespeichert)) closeDrawer();
    window.scrollTo({ top: 0 });
  }, [pathname, closeDrawer]);

  return (
    <>
      <div className={`app ${collapsed ? 'sb-collapsed' : ''}`} id="app">
        <Sidebar />
        <div className="main">
          <Topbar ref={searchRef} />
          <main className="content" id="content">
            <Outlet />
          </main>
        </div>
      </div>
      <ErfassenSchublade />
      <KundeSchublade />
      <TerminSchublade />
      <BelegDialog />
      <LoeschDialog />
      <DokumentVorschau />
      <BelegDropOverlay />
      <NeuigkeitenDialog />
      <Toasts />
      <DatenbankSperre />
    </>
  );
}

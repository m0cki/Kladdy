/* Einstellungen › Ein- & Ausgänge (ANLEITUNG §6.10, Entscheidungen vom 13.12.2026): alles, was beim Erfassen von Ein- und
 * Ausgängen angeboten wird – die Kategorien (Kategorien.tsx), die häufigen Einträge (Posten.tsx, Tabelle posten) und die
 * wiederkehrenden Zahlungen (Wiederkehrend.tsx, Tabelle wiederkehrend; fällig in Ein- & Ausgänge › „Fällig“).
 * Vorher unter „Steuern“; dort bleibt nur die EÜR-Zuordnung pro Jahr. Der Bereich heißt wie der Menüpunkt, damit man
 * die Einstellungen dort sucht, wo man sie braucht. Speichern über lib/queries (jede Änderung ins Protokoll). */
import { ArrowLeftRight } from 'lucide-react';
import type { KundeKurz } from '../../lib/buchungen';
import type { Kategorie } from '../../lib/kategorien';
import type { Wiederkehrend } from '../../lib/liquiditaet';
import type { Posten } from '../../lib/posten';
import { ladeKundenKurz } from '../../lib/queries/buchungen';
import { ladeKategorien } from '../../lib/queries/kategorien';
import { ladeWiederkehrend, ladeWkVerweise, type WkVerweise } from '../../lib/queries/liquiditaet';
import { ladePosten } from '../../lib/queries/posten';
import { KategorienKarte } from './Kategorien';
import { Ladeansicht, useLaden } from './Laden';
import { PostenKarte } from './Posten';
import { WiederkehrendKarte } from './Wiederkehrend';

interface ErfassenDaten {
  /** alle, auch ausgeblendete */
  kategorien: Kategorie[];
  posten: Posten[];
  wiederkehrend: Wiederkehrend[];
  kunden: KundeKurz[];
  /** verknüpfte Buchungen je wiederkehrender Zahlung */
  verweise: Map<number, WkVerweise>;
}

const ladeErfassen = async (): Promise<ErfassenDaten> => {
  const [kategorien, posten, wiederkehrend, kunden, verweise] = await Promise.all([ladeKategorien(), ladePosten(), ladeWiederkehrend(), ladeKundenKurz(), ladeWkVerweise()]);
  return { kategorien, posten, wiederkehrend, kunden, verweise };
};

export default function EinAusgaenge() {
  const { zustand, neuLaden, erneut } = useLaden(ladeErfassen);
  if (zustand.status !== 'ok')
    return <Ladeansicht zustand={zustand} icon={ArrowLeftRight} was="Die Kategorien, häufigen Einträge und wiederkehrenden Zahlungen" erneut={erneut} />;
  const d = zustand.daten;
  return (
    <>
      <KategorienKarte kategorien={d.kategorien} neuLaden={neuLaden} i={1} />
      <PostenKarte posten={d.posten} kategorien={d.kategorien} neuLaden={neuLaden} i={2} />
      <WiederkehrendKarte wiederkehrend={d.wiederkehrend} verweise={d.verweise} kategorien={d.kategorien} kunden={d.kunden} neuLaden={neuLaden} i={3} />
    </>
  );
}

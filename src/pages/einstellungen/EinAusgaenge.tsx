/* Einstellungen › Ein- & Ausgänge (ANLEITUNG §6.10, Entscheidung vom 13.12.2026): alles, was beim Erfassen von Ein- und
 * Ausgängen angeboten wird – die Kategorien (Kategorien.tsx) und die häufigen Einträge (Posten.tsx, Tabelle posten).
 * Vorher unter „Steuern“; dort bleibt nur die EÜR-Zuordnung pro Jahr. Der Bereich heißt wie der Menüpunkt, damit man
 * die Einstellungen dort sucht, wo man sie braucht. Speichern über lib/queries (jede Änderung ins Protokoll). */
import { ArrowLeftRight } from 'lucide-react';
import type { Kategorie } from '../../lib/kategorien';
import type { Posten } from '../../lib/posten';
import { ladeKategorien } from '../../lib/queries/kategorien';
import { ladePosten } from '../../lib/queries/posten';
import { KategorienKarte } from './Kategorien';
import { Ladeansicht, useLaden } from './Laden';
import { PostenKarte } from './Posten';

interface ErfassenDaten {
  /** alle, auch ausgeblendete */
  kategorien: Kategorie[];
  posten: Posten[];
}

const ladeErfassen = async (): Promise<ErfassenDaten> => {
  const [kategorien, posten] = await Promise.all([ladeKategorien(), ladePosten()]);
  return { kategorien, posten };
};

export default function EinAusgaenge() {
  const { zustand, neuLaden, erneut } = useLaden(ladeErfassen);
  if (zustand.status !== 'ok') return <Ladeansicht zustand={zustand} icon={ArrowLeftRight} was="Die Kategorien und häufigen Einträge" erneut={erneut} />;
  return (
    <>
      <KategorienKarte kategorien={zustand.daten.kategorien} neuLaden={neuLaden} i={1} />
      <PostenKarte posten={zustand.daten.posten} kategorien={zustand.daten.kategorien} neuLaden={neuLaden} i={2} />
    </>
  );
}

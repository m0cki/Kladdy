/* Einstellungen › Ein- & Ausgänge: Karte „Häufige Einträge“ (ANLEITUNG §6.10, Entscheidungen vom 11. und 13.12.2026;
 * im Code und in der Datenbank weiter „Posten“, Tabelle posten). Hinterlegte Beschreibungen für
 * wiederkehrende Ausgaben und Einnahmen, damit gleiche Kosten und Leistungen immer gleich heißen. Je Posten: Text, optional
 * Kategorie, bei Ausgaben Geschäft und ein Standardbetrag. Die Erfassen-Schublade schlägt sie im Feld „Beschreibung“ zuerst
 * vor (Positionen eines Belegs: die Einnahmen). Reine Eingabehilfe – Buchungen verweisen nicht darauf, daher anlegen,
 * ändern, löschen und umsortieren jederzeit (alles im Protokoll). Prüfen in lib/posten.ts, Speichern in queries/posten.ts. */
import { Fragment, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2, X } from 'lucide-react';
import { typName, type BuchungTyp } from '../../lib/buchungen';
import type { Kategorie } from '../../lib/kategorien';
import { formatBetrag } from '../../lib/money';
import {
  LIEFERANT_MAX,
  TEXT_MAX,
  neuesPostenFormular,
  postenFormularAus,
  postenNachTyp,
  postenPruefen,
  type Posten,
  type PostenFeld,
  type PostenFormular,
} from '../../lib/posten';
import { postenAendern, postenAnlegen, postenLoeschen, postenVerschieben } from '../../lib/queries/posten';
import { useUi } from '../../store/ui';
import { Seg } from '../../components/ui/Seg';
import { fehlerText } from './Laden';
import { SetCard } from './SetRow';

const TYPEN = [
  { value: 'ausgabe', label: 'Ausgabe' },
  { value: 'einnahme', label: 'Einnahme' },
] as const;

const ART_MEHRZAHL: Readonly<Record<BuchungTyp, string>> = { einnahme: 'Einnahmen', ausgabe: 'Ausgaben' };

const datenGeaendert = () => useUi.getState().datenGeaendert();

interface FormZustand {
  /** null = neuer Posten */
  id: number | null;
  werte: PostenFormular;
}

export function PostenKarte({
  posten,
  kategorien,
  neuLaden,
  i,
}: {
  posten: readonly Posten[];
  /** alle Kategorien, auch ausgeblendete (für Namen); wählbar sind die sichtbaren */
  kategorien: readonly Kategorie[];
  neuLaden: () => Promise<void>;
  i: number;
}) {
  const toast = useUi((s) => s.toast);
  const [form, setForm] = useState<FormZustand | null>(null);
  const [fehler, setFehler] = useState<Partial<Record<PostenFeld, string>>>({});
  const [laeuft, setLaeuft] = useState(false);
  const katName = new Map(kategorien.map((k) => [k.id, k.name]));

  const oeffnen = (p: Posten | null, typ: BuchungTyp = 'ausgabe') => {
    setForm(p ? { id: p.id, werte: postenFormularAus(p) } : { id: null, werte: neuesPostenFormular(typ) });
    setFehler({});
    requestAnimationFrame(() => {
      document.getElementById('posten-form')?.scrollIntoView({ block: 'nearest' });
      document.getElementById('posten-text')?.focus({ preventScroll: true });
    });
  };

  const schliessen = () => {
    setForm(null);
    setFehler({});
  };

  const setze = (teil: Partial<PostenFormular>) => {
    setForm((f) => (f ? { ...f, werte: { ...f.werte, ...teil } } : f));
    setFehler({});
  };

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || laeuft) return;
    const bisher = form.id === null ? null : (posten.find((p) => p.id === form.id) ?? null);
    const r = postenPruefen(form.werte, posten, kategorien, bisher);
    if (!r.ok) {
      setFehler(r.fehler);
      return;
    }
    setLaeuft(true);
    try {
      if (form.id === null) {
        await postenAnlegen(form.werte);
        toast(`„${r.daten.text}“ angelegt – wird beim Erfassen vorgeschlagen`);
      } else {
        const geaendert = await postenAendern(form.id, form.werte);
        toast(geaendert ? `„${r.daten.text}“ gespeichert (im Protokoll)` : 'Nichts geändert', geaendert ? 'check' : 'info');
      }
      schliessen();
      datenGeaendert();
      await neuLaden();
    } catch (err) {
      toast(`Nicht gespeichert: ${fehlerText(err)}`, 'warn');
    } finally {
      setLaeuft(false);
    }
  };

  const loeschen = async (p: Posten) => {
    setLaeuft(true);
    try {
      await postenLoeschen(p.id);
      if (form?.id === p.id) schliessen();
      datenGeaendert();
      await neuLaden();
      useUi.getState().showToast({
        text: `„${p.text}“ gelöscht (im Protokoll) – vorhandene Einträge behalten ihre Beschreibung`,
        icon: 'check',
        actions: [
          {
            label: 'Rückgängig',
            run: () => {
              postenAnlegen(postenFormularAus(p)).then(
                () => {
                  datenGeaendert();
                  return neuLaden();
                },
                (err: unknown) => toast(`Nicht rückgängig gemacht: ${fehlerText(err)}`, 'warn'),
              );
            },
          },
        ],
      });
    } catch (err) {
      toast(`Nicht gelöscht: ${fehlerText(err)}`, 'warn');
    } finally {
      setLaeuft(false);
    }
  };

  const verschieben = async (p: Posten, richtung: -1 | 1) => {
    setLaeuft(true);
    try {
      if (await postenVerschieben(p.id, richtung)) {
        datenGeaendert();
        await neuLaden();
        requestAnimationFrame(() => document.querySelector<HTMLButtonElement>(`[data-posten="${p.id}"] .posten-${richtung < 0 ? 'hoch' : 'runter'}:not(:disabled)`)?.focus());
      }
    } catch (err) {
      toast(`Nicht verschoben: ${fehlerText(err)}`, 'warn');
    } finally {
      setLaeuft(false);
    }
  };

  const zeile = (p: Posten, j: number, n: number) => (
    <tr key={p.id} data-posten={p.id} className={form?.id === p.id ? 'kat-aktiv' : undefined}>
      <td className="l wrap">
        <span className="posten-text">
          <b>{p.text}</b>
          <small>{p.kategorie_id != null ? (katName.get(p.kategorie_id) ?? 'Kategorie gelöscht') : 'ohne Kategorie'}</small>
        </span>
      </td>
      <td className="l wrap">{p.typ === 'ausgabe' ? (p.lieferant ?? '—') : '—'}</td>
      <td className="num">{p.betrag_cent != null ? formatBetrag(p.betrag_cent) : '—'}</td>
      <td className="kat-akt">
        <button
          type="button"
          className="icon-btn sm posten-hoch"
          title="Nach oben"
          aria-label={`„${p.text}“ nach oben`}
          disabled={laeuft || j === 0}
          onClick={() => void verschieben(p, -1)}
        >
          <ArrowUp />
        </button>
        <button
          type="button"
          className="icon-btn sm posten-runter"
          title="Nach unten"
          aria-label={`„${p.text}“ nach unten`}
          disabled={laeuft || j === n - 1}
          onClick={() => void verschieben(p, 1)}
        >
          <ArrowDown />
        </button>
        <button type="button" className="icon-btn sm" title="Bearbeiten" aria-label={`„${p.text}“ bearbeiten`} onClick={() => oeffnen(p)}>
          <Pencil />
        </button>
        <button type="button" className="icon-btn sm" title="Löschen" aria-label={`„${p.text}“ löschen`} disabled={laeuft} onClick={() => void loeschen(p)}>
          <Trash2 />
        </button>
      </td>
    </tr>
  );

  return (
    <SetCard title="Häufige Einträge" i={i}>
      <div className="set-row" data-setting="posten">
        <div className="table-wrap">
          <table className="fin-table kat-table posten-table">
            <thead>
              <tr>
                <th className="l">Beschreibung</th>
                <th className="l">Geschäft</th>
                <th>Betrag</th>
                <th>
                  <span className="sr-only">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(['ausgabe', 'einnahme'] as const).map((typ) => {
                const liste = postenNachTyp(posten, typ);
                return (
                  <Fragment key={typ}>
                    <tr className="grp">
                      <td className="l" colSpan={4}>
                        {ART_MEHRZAHL[typ]}
                      </td>
                    </tr>
                    {liste.length ? (
                      liste.map((p, j) => zeile(p, j, liste.length))
                    ) : (
                      <tr>
                        <td className="l wrap muted" colSpan={4}>
                          Noch keine – hier anlegen oder beim Erfassen in der Beschreibung „als häufigen Eintrag merken“ wählen.
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="hint">
          Häufige Einträge sind gespeicherte Beschreibungen für Ausgaben und Einnahmen, die immer wieder vorkommen, z. B. „Diesel“
          oder „Heckenschnitt“. Beim Erfassen stehen sie im Feld „Beschreibung“ ganz oben und füllen Kategorie, Geschäft und Betrag
          vor, solange diese Felder noch frei sind. Sie buchen nichts automatisch. Ändern oder Löschen betrifft nur künftige
          Einträge.
        </p>
      </div>

      {form ? (
        <PostenForm
          form={form}
          kategorien={kategorien}
          fehler={fehler}
          laeuft={laeuft}
          setze={setze}
          schliessen={schliessen}
          absenden={(e) => void absenden(e)}
        />
      ) : (
        <div className="row wrap" data-setting="posten-neu">
          <button type="button" className="btn ghost" onClick={() => oeffnen(null, 'ausgabe')}>
            <Plus />
            Häufige Ausgabe
          </button>
          <button type="button" className="btn ghost" onClick={() => oeffnen(null, 'einnahme')}>
            <Plus />
            Häufige Einnahme
          </button>
        </div>
      )}
    </SetCard>
  );
}

interface FormProps {
  form: FormZustand;
  kategorien: readonly Kategorie[];
  fehler: Partial<Record<PostenFeld, string>>;
  laeuft: boolean;
  setze: (teil: Partial<PostenFormular>) => void;
  schliessen: () => void;
  absenden: (e: FormEvent) => void;
}

function PostenForm({ form, kategorien, fehler, laeuft, setze, schliessen, absenden }: FormProps) {
  const f = form.werte;
  const neu = form.id === null;
  const ausgabe = f.typ === 'ausgabe';
  // wählbar: sichtbare Kategorien der Art, dazu die bisherige (auch wenn inzwischen ausgeblendet)
  const wahl = kategorien.filter((k) => k.typ === f.typ && (!k.archiviert || String(k.id) === f.kategorieId));

  const meldung = (feld: PostenFeld) =>
    fehler[feld] ? (
      <p className="hint neg" id={`posten-${feld}-fehler`} role="alert">
        {fehler[feld]}
      </p>
    ) : null;
  const ungueltig = (feld: PostenFeld) => (fehler[feld] ? 'invalid' : '');

  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault(); // nicht die Einstellungen verlassen
      schliessen();
    }
  };

  return (
    <form id="posten-form" className="kat-form" noValidate autoComplete="off" onSubmit={absenden} onKeyDown={onKey}>
      <div className="kat-form-titel">
        <span>{neu ? (ausgabe ? 'Neue häufige Ausgabe' : 'Neue häufige Einnahme') : `„${f.text}“ bearbeiten`}</span>
        <button type="button" className="icon-btn sm" title="Schließen" aria-label="Formular schließen" onClick={schliessen}>
          <X />
        </button>
      </div>
      <div className="form-grid">
        <div className="field full">
          <span className="field-label">Art</span>
          {neu ? (
            <Seg
              options={TYPEN}
              value={f.typ}
              onChange={(typ) => setze({ typ, kategorieId: '', lieferant: typ === 'ausgabe' ? f.lieferant : '' })}
              ariaLabel="Art des Eintrags"
            />
          ) : (
            <p className="hint">{typName(f.typ)} – die Art lässt sich nach dem Anlegen nicht mehr ändern.</p>
          )}
        </div>
        <div className="field full">
          <label htmlFor="posten-text">Beschreibung</label>
          <input
            id="posten-text"
            className={`input ${ungueltig('text')}`}
            value={f.text}
            maxLength={TEXT_MAX}
            placeholder={ausgabe ? 'z. B. Diesel' : 'z. B. Heckenschnitt'}
            aria-invalid={fehler.text ? true : undefined}
            onChange={(e) => setze({ text: e.target.value })}
          />
          {meldung('text') ?? <p className="hint">Genau so steht es später in der Beschreibung bzw. auf dem Beleg.</p>}
        </div>
        <div className="field">
          <label htmlFor="posten-kategorie">Kategorie</label>
          <select
            id="posten-kategorie"
            className={`select ${ungueltig('kategorie')}`}
            value={f.kategorieId}
            aria-invalid={fehler.kategorie ? true : undefined}
            onChange={(e) => setze({ kategorieId: e.target.value })}
          >
            <option value="">keine (wie beim Erfassen gewählt)</option>
            {wahl.map((k) => (
              <option key={k.id} value={String(k.id)}>
                {`${k.name}${k.archiviert ? ' (ausgeblendet)' : ''}`}
              </option>
            ))}
          </select>
          {meldung('kategorie')}
        </div>
        <div className="field">
          <label htmlFor="posten-betrag">Betrag</label>
          <div className="input-wrap">
            <input
              id="posten-betrag"
              className={`input num ${ungueltig('betrag')}`}
              inputMode="decimal"
              value={f.betrag}
              placeholder="optional"
              aria-invalid={fehler.betrag ? true : undefined}
              onChange={(e) => setze({ betrag: e.target.value })}
            />
            <span className="suffix">€</span>
          </div>
          {meldung('betrag') ?? <p className="hint">Nur für feste Beträge, z. B. den Handyvertrag. Ein eingetragener Betrag bleibt.</p>}
        </div>
        {ausgabe ? (
          <div className="field full">
            <label htmlFor="posten-geschaeft">Geschäft</label>
            <input
              id="posten-geschaeft"
              className={`input ${ungueltig('lieferant')}`}
              value={f.lieferant}
              maxLength={LIEFERANT_MAX}
              placeholder="optional, z. B. Aral Tankstelle"
              aria-invalid={fehler.lieferant ? true : undefined}
              onChange={(e) => setze({ lieferant: e.target.value })}
            />
            {meldung('lieferant')}
          </div>
        ) : null}
      </div>
      <div className="row">
        <button type="submit" className="btn-primary sm" disabled={laeuft}>
          {neu ? <Plus /> : null}
          {neu ? 'Anlegen' : 'Speichern'}
        </button>
        <button type="button" className="btn ghost" onClick={schliessen}>
          Abbrechen
        </button>
      </div>
    </form>
  );
}

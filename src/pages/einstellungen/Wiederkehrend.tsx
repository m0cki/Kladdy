/* Einstellungen › Ein- & Ausgänge: Karte „Wiederkehrende Zahlungen“ (ANLEITUNG §6.10, Entscheidung vom 13.12.2026) – der
 * einzige Ort, an dem man sie anlegt, ändert, pausiert und löscht (vorher in der Liquidität, die sie jetzt nur liest).
 * Je Zahlung: Art, Beschreibung, Betrag, Kategorie, Geschäft (Ausgaben) bzw. Kunde per ID (Einnahmen), Zahlungsweg,
 * Rhythmus, nächste Fälligkeit. Fällige stehen in Ein- & Ausgänge › „Fällig“ (Buchen öffnet die Erfassen-Schublade,
 * gebucht wird nie automatisch). Je Zahlung die Zahl verknüpfter Buchungen; mit Buchungen statt Löschen „Pausieren“
 * (Buchungen ändert beides nie), ohne Buchungen Löschen mit „Rückgängig“. „Als wiederkehrende Zahlung anlegen“ aus der
 * Erfassen-Schublade (festgeschriebene Buchung) kommt als Router-State `wkVorschlag` und öffnet das Formular vorbelegt.
 * Schreiben über Rust (liquiditaet.rs, je eine Transaktion mit Protokoll), Prüfen in lib/wiederkehrend.ts. */
import { Fragment, useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Pause, Pencil, Play, Plus, Trash2, X } from 'lucide-react';
import { ZAHLUNGSWEGE, datumKurz, kundenLabel, typName, zahlungswegName, type BuchungTyp, type KundeKurz } from '../../lib/buchungen';
import type { Kategorie } from '../../lib/kategorien';
import { RHYTHMEN, type Rhythmus, type Wiederkehrend } from '../../lib/liquiditaet';
import { formatBetrag } from '../../lib/money';
import { wiederkehrendAendern, wiederkehrendAktiv, wiederkehrendAnlegen, wiederkehrendLoeschen, type WkVerweise } from '../../lib/queries/liquiditaet';
import {
  WK_TEXT_MAX,
  neuesWkFormular,
  rhythmusText,
  vorschlagRhythmus,
  wkDatenAus,
  wkFormularAus,
  wkPruefen,
  type WkFeld,
  type WkFormular,
  type WkVorschlag,
} from '../../lib/wiederkehrend';
import { heute as heuteIso } from '../../lib/zeitraum';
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
  /** null = neue Zahlung */
  id: number | null;
  werte: WkFormular;
  /** Vorschlag aus einer Buchung: deren Zahlungsdatum – beim Wechsel des Rhythmus wandert die Fälligkeit mit */
  basis: string | null;
}

const istVorschlag = (v: unknown): v is WkVorschlag =>
  !!v && typeof v === 'object' && 'formular' in v && 'basis' in v && typeof (v as WkVorschlag).basis === 'string';

/** Aktive zuerst, dann nach nächster Fälligkeit, dann Name. */
const sortiert = (l: readonly Wiederkehrend[], typ: BuchungTyp): Wiederkehrend[] =>
  l
    .filter((w) => w.vorlage.typ === typ)
    .sort((a, b) => Number(b.aktiv) - Number(a.aktiv) || a.naechstes_datum.localeCompare(b.naechstes_datum) || a.vorlage.name.localeCompare(b.vorlage.name, 'de'));

export function WiederkehrendKarte({
  wiederkehrend,
  verweise,
  kategorien,
  kunden,
  neuLaden,
  i,
}: {
  wiederkehrend: readonly Wiederkehrend[];
  /** verknüpfte Buchungen je Zahlung (fehlt = keine) */
  verweise: ReadonlyMap<number, WkVerweise>;
  /** alle Kategorien, auch ausgeblendete (für Namen); wählbar sind die sichtbaren */
  kategorien: readonly Kategorie[];
  kunden: readonly KundeKurz[];
  neuLaden: () => Promise<void>;
  i: number;
}) {
  const toast = useUi((s) => s.toast);
  const [form, setForm] = useState<FormZustand | null>(null);
  const [fehler, setFehler] = useState<Partial<Record<WkFeld, string>>>({});
  const [laeuft, setLaeuft] = useState(false);
  const h = heuteIso();
  const katName = new Map(kategorien.map((k) => [k.id, k.name]));
  const kundeById = new Map(kunden.map((k) => [k.id, k]));

  const oeffnen = (w: Wiederkehrend | null, typ: BuchungTyp = 'ausgabe', vorschlag?: WkVorschlag) => {
    setForm(
      vorschlag
        ? { id: null, werte: vorschlag.formular, basis: vorschlag.basis }
        : w
          ? { id: w.id, werte: wkFormularAus(w), basis: null }
          : { id: null, werte: neuesWkFormular(typ, h), basis: null },
    );
    setFehler({});
    requestAnimationFrame(() => {
      document.getElementById('wk-form')?.scrollIntoView({ block: 'nearest' });
      document.getElementById('wk-name')?.focus({ preventScroll: true });
    });
  };

  // „Als wiederkehrende Zahlung anlegen“ aus der Schublade: Formular vorbelegt öffnen, den State gleich verbrauchen
  const location = useLocation();
  const navigate = useNavigate();
  const vorschlag = (location.state as { wkVorschlag?: unknown } | null)?.wkVorschlag;
  useEffect(() => {
    if (!istVorschlag(vorschlag)) return;
    oeffnen(null, vorschlag.formular.typ, vorschlag);
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- nur bei neuem Vorschlag
  }, [vorschlag]);

  const schliessen = () => {
    setForm(null);
    setFehler({});
  };

  const setze = (teil: Partial<WkFormular>) => {
    setForm((f) => (f ? { ...f, werte: { ...f.werte, ...teil } } : f));
    setFehler({});
  };

  const absenden = async (e: FormEvent) => {
    e.preventDefault();
    if (!form || laeuft) return;
    // „aktiv“ schaltet nur der Schalter in der Liste – beim Speichern den aktuellen Stand nehmen
    const jetzt = form.id === null ? null : wiederkehrend.find((w) => w.id === form.id);
    const r = wkPruefen(jetzt ? { ...form.werte, aktiv: jetzt.aktiv } : form.werte, kategorien, kunden);
    if (!r.ok) {
      setFehler(r.fehler);
      return;
    }
    setLaeuft(true);
    try {
      if (form.id === null) {
        await wiederkehrendAnlegen(r.daten);
        const faellig = r.daten.naechstes_datum <= h ? ' – schon fällig, steht unter Ein- & Ausgänge' : '';
        toast(`„${r.daten.name}“ angelegt (im Protokoll)${faellig}`);
      } else {
        const geaendert = (await wiederkehrendAendern(form.id, r.daten)).geaendert;
        toast(geaendert ? `„${r.daten.name}“ gespeichert (im Protokoll)` : 'Nichts geändert', geaendert ? 'check' : 'info');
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

  const umschalten = async (w: Wiederkehrend) => {
    setLaeuft(true);
    try {
      await wiederkehrendAktiv(w.id, !w.aktiv);
      datenGeaendert();
      await neuLaden();
      toast(w.aktiv ? `„${w.vorlage.name}“ pausiert – wird nicht mehr fällig` : `„${w.vorlage.name}“ läuft wieder`);
    } catch (err) {
      toast(fehlerText(err), 'warn');
    } finally {
      setLaeuft(false);
    }
  };

  const loeschen = async (w: Wiederkehrend) => {
    setLaeuft(true);
    try {
      await wiederkehrendLoeschen(w.id);
      if (form?.id === w.id) schliessen();
      datenGeaendert();
      await neuLaden();
      useUi.getState().showToast({
        text: `„${w.vorlage.name}“ gelöscht (im Protokoll)`,
        icon: 'check',
        actions: [
          {
            label: 'Rückgängig',
            run: () => {
              wiederkehrendAnlegen(wkDatenAus(w)).then(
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
      // schon gebucht ⇒ Rust lehnt ab und rät zum Pausieren
      toast(`Nicht gelöscht: ${fehlerText(err)}`, 'warn');
    } finally {
      setLaeuft(false);
    }
  };

  const unterzeile = (w: Wiederkehrend): string => {
    const v = w.vorlage;
    const teile = [v.kategorie_id != null ? (katName.get(v.kategorie_id) ?? 'Kategorie gelöscht') : 'ohne Kategorie'];
    if (v.typ === 'ausgabe' && v.lieferant) teile.push(v.lieferant);
    if (v.typ === 'einnahme' && v.kunde_id != null) {
      const k = kundeById.get(v.kunde_id);
      teile.push(k ? kundenLabel(k) : 'Kunde nicht mehr da');
    }
    if (v.zahlungsart) teile.push(zahlungswegName(v.zahlungsart));
    return teile.join(' · ');
  };

  const zeile = (w: Wiederkehrend) => {
    const betrag = (w.vorlage.typ === 'einnahme' ? 1 : -1) * w.vorlage.betrag_cent;
    const faellig = w.aktiv && w.naechstes_datum <= h;
    const v = verweise.get(w.id);
    // mit Buchungen (auch nur einer Storno-Gegenbuchung) lässt Rust nicht löschen ⇒ „Pausieren“ statt Löschen
    const mitBuchungen = (v?.alle ?? 0) > 0;
    const anzahl = v?.gebucht ?? 0;
    return (
      <tr key={w.id} className={`${form?.id === w.id ? 'kat-aktiv' : ''} ${w.aktiv ? '' : 'wk-pause'}`}>
        <td className="l wrap">
          <span className="posten-text">
            <b>{w.vorlage.name}</b>
            <small>
              {unterzeile(w)}
              {anzahl ? ` · ${anzahl === 1 ? '1 Buchung' : `${anzahl} Buchungen`}` : ''}
            </small>
          </span>
        </td>
        <td className="l">{rhythmusText(w.rhythmus)}</td>
        <td className="l wk-faellig">
          {w.aktiv ? (
            <>
              <span className="num">{datumKurz(w.naechstes_datum)}</span>
              {faellig ? <small className="wk-jetzt">fällig</small> : null}
            </>
          ) : (
            <small>pausiert</small>
          )}
        </td>
        <td className="num">
          <span className={`bu-amt ${betrag > 0 ? 'ein' : 'aus'}`}>{formatBetrag(betrag, { vorzeichen: 'immer' })}</span>
        </td>
        <td className="kat-akt">
          {mitBuchungen ? (
            <button
              type="button"
              className="btn ghost sm wk-pause-btn"
              disabled={laeuft}
              title={w.aktiv ? 'Wird nicht mehr fällig; die Buchungen bleiben, wie sie sind' : 'Wird wieder fällig'}
              onClick={() => void umschalten(w)}
            >
              {w.aktiv ? <Pause /> : <Play />}
              {w.aktiv ? 'Pausieren' : 'Fortsetzen'}
            </button>
          ) : (
            <span className="switch wk-switch" title={w.aktiv ? 'Pausieren' : 'Fortsetzen'}>
              <input type="checkbox" checked={w.aktiv} disabled={laeuft} onChange={() => void umschalten(w)} aria-label={`„${w.vorlage.name}“ aktiv (wird fällig)`} />
              <span />
            </span>
          )}
          <button type="button" className="icon-btn sm" title="Bearbeiten" aria-label={`„${w.vorlage.name}“ bearbeiten`} onClick={() => oeffnen(w)}>
            <Pencil />
          </button>
          {mitBuchungen ? null : (
            <button type="button" className="icon-btn sm" title="Löschen" aria-label={`„${w.vorlage.name}“ löschen`} disabled={laeuft} onClick={() => void loeschen(w)}>
              <Trash2 />
            </button>
          )}
        </td>
      </tr>
    );
  };

  return (
    <SetCard title="Wiederkehrende Zahlungen" i={i}>
      <div className="set-row" data-setting="wiederkehrend">
        <div className="table-wrap">
          <table className="fin-table kat-table posten-table wk-table">
            <thead>
              <tr>
                <th className="l">Beschreibung</th>
                <th className="l">Rhythmus</th>
                <th className="l">Nächste Fälligkeit</th>
                <th>Betrag</th>
                <th>
                  <span className="sr-only">Aktionen</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {(['ausgabe', 'einnahme'] as const).map((typ) => {
                const liste = sortiert(wiederkehrend, typ);
                return (
                  <Fragment key={typ}>
                    <tr className="grp">
                      <td className="l" colSpan={5}>
                        {ART_MEHRZAHL[typ]}
                      </td>
                    </tr>
                    {liste.length ? (
                      liste.map(zeile)
                    ) : (
                      <tr>
                        <td className="l wrap muted" colSpan={5}>
                          {typ === 'ausgabe' ? 'Noch keine – z. B. Handyvertrag, Versicherung, Miete.' : 'Noch keine – z. B. ein Pflege- oder Winterdienst-Vertrag.'}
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
          Wiederkehrende Zahlungen trägst du einmal ein, z. B. den Handyvertrag monatlich oder die Versicherung jährlich. Sobald
          eine fällig ist, steht sie unter Ein- &amp; Ausgänge oben bei „Fällig“: „Buchen“ öffnet das Erfassen schon ausgefüllt
          (Betrag und Datum lassen sich für diesen Monat ändern), „Überspringen“ lässt den Termin aus. Gebucht wird nie
          automatisch. Eine schon erfasste Buchung lässt sich beim Bearbeiten unter „Wiederholen“ zu einer wiederkehrenden
          Zahlung machen oder einer zuordnen. Die Liquiditätsvorschau rechnet mit den aktiven Zahlungen. Pausierte werden
          nicht fällig; mit Buchungen lässt sich eine Zahlung nur pausieren, nicht löschen – die Buchungen bleiben immer,
          wie sie sind.
        </p>
      </div>

      {form ? (
        <WkForm form={form} kategorien={kategorien} kunden={kunden} fehler={fehler} laeuft={laeuft} setze={setze} schliessen={schliessen} absenden={(e) => void absenden(e)} />
      ) : (
        <div className="row wrap" data-setting="wiederkehrend-neu">
          <button type="button" className="btn ghost" onClick={() => oeffnen(null, 'ausgabe')}>
            <Plus />
            Wiederkehrende Ausgabe
          </button>
          <button type="button" className="btn ghost" onClick={() => oeffnen(null, 'einnahme')}>
            <Plus />
            Wiederkehrende Einnahme
          </button>
        </div>
      )}
    </SetCard>
  );
}

interface FormProps {
  form: FormZustand;
  kategorien: readonly Kategorie[];
  kunden: readonly KundeKurz[];
  fehler: Partial<Record<WkFeld, string>>;
  laeuft: boolean;
  setze: (teil: Partial<WkFormular>) => void;
  schliessen: () => void;
  absenden: (e: FormEvent) => void;
}

const ZAHLUNGSWEG_OPTIONEN = [{ value: '' as const, label: 'wie beim Erfassen' }, ...ZAHLUNGSWEGE.map((z) => ({ value: z.id, label: z.name }))];

function WkForm({ form, kategorien, kunden, fehler, laeuft, setze, schliessen, absenden }: FormProps) {
  const f = form.werte;
  const neu = form.id === null;
  const ausgabe = f.typ === 'ausgabe';
  // wählbar: sichtbare Kategorien der Art, dazu die bisherige (auch wenn inzwischen ausgeblendet)
  const wahl = kategorien.filter((k) => k.typ === f.typ && (!k.archiviert || String(k.id) === f.kategorieId));
  const kundenWahl = [...kunden].sort((a, b) => a.name.localeCompare(b.name, 'de'));

  const meldung = (feld: WkFeld) =>
    fehler[feld] ? (
      <p className="hint neg" id={`wk-${feld}-fehler`} role="alert">
        {fehler[feld]}
      </p>
    ) : null;
  const ungueltig = (feld: WkFeld) => (fehler[feld] ? 'invalid' : '');

  const onKey = (e: KeyboardEvent<HTMLFormElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault(); // nicht die Einstellungen verlassen
      schliessen();
    }
  };

  return (
    <form id="wk-form" className="kat-form" noValidate autoComplete="off" onSubmit={absenden} onKeyDown={onKey}>
      <div className="kat-form-titel">
        <span>{neu ? (ausgabe ? 'Neue wiederkehrende Ausgabe' : 'Neue wiederkehrende Einnahme') : `„${f.name}“ bearbeiten`}</span>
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
              onChange={(typ) => setze({ typ, kategorieId: '', lieferant: typ === 'ausgabe' ? f.lieferant : '', kundeId: '' })}
              ariaLabel="Art der Zahlung"
            />
          ) : (
            <p className="hint">{typName(f.typ)} – die Art lässt sich nach dem Anlegen nicht mehr ändern.</p>
          )}
        </div>
        <div className="field full">
          <label htmlFor="wk-name">Beschreibung</label>
          <input
            id="wk-name"
            className={`input ${ungueltig('name')}`}
            value={f.name}
            maxLength={WK_TEXT_MAX}
            placeholder={ausgabe ? 'z. B. Handyvertrag' : 'z. B. Winterdienst-Vertrag'}
            aria-invalid={fehler.name ? true : undefined}
            onChange={(e) => setze({ name: e.target.value })}
          />
          {meldung('name') ?? <p className="hint">So steht es später in der Beschreibung der Buchung.</p>}
        </div>
        <div className="field">
          <label htmlFor="wk-betrag">Betrag</label>
          <div className="input-wrap">
            <input
              id="wk-betrag"
              className={`input num ${ungueltig('betrag')}`}
              inputMode="decimal"
              value={f.betrag}
              placeholder="0,00"
              aria-invalid={fehler.betrag ? true : undefined}
              onChange={(e) => setze({ betrag: e.target.value })}
            />
            <span className="suffix">€</span>
          </div>
          {meldung('betrag')}
        </div>
        <div className="field">
          <label htmlFor="wk-kategorie">Kategorie</label>
          <select id="wk-kategorie" className={`select ${ungueltig('kategorie')}`} value={f.kategorieId} aria-invalid={fehler.kategorie ? true : undefined} onChange={(e) => setze({ kategorieId: e.target.value })}>
            <option value="">keine (beim Buchen wählen)</option>
            {wahl.map((k) => (
              <option key={k.id} value={String(k.id)}>
                {`${k.name}${k.archiviert ? ' (ausgeblendet)' : ''}`}
              </option>
            ))}
          </select>
          {meldung('kategorie')}
        </div>
        {ausgabe ? (
          <div className="field">
            <label htmlFor="wk-geschaeft">Geschäft</label>
            <input
              id="wk-geschaeft"
              className={`input ${ungueltig('lieferant')}`}
              value={f.lieferant}
              maxLength={WK_TEXT_MAX}
              placeholder="optional, z. B. Telekom"
              aria-invalid={fehler.lieferant ? true : undefined}
              onChange={(e) => setze({ lieferant: e.target.value })}
            />
            {meldung('lieferant')}
          </div>
        ) : (
          <div className="field">
            <label htmlFor="wk-kunde">Kunde</label>
            <select id="wk-kunde" className={`select ${ungueltig('kunde')}`} value={f.kundeId} aria-invalid={fehler.kunde ? true : undefined} onChange={(e) => setze({ kundeId: e.target.value })}>
              <option value="">kein Kunde (beim Buchen eintragen)</option>
              {kundenWahl.map((k) => (
                <option key={k.id} value={String(k.id)}>
                  {kundenLabel(k)}
                </option>
              ))}
            </select>
            {meldung('kunde')}
          </div>
        )}
        <div className="field">
          <label htmlFor="wk-zahlungsweg">Zahlungsweg</label>
          <select id="wk-zahlungsweg" className="select" value={f.zahlungsart} onChange={(e) => setze({ zahlungsart: e.target.value as WkFormular['zahlungsart'] })}>
            {ZAHLUNGSWEG_OPTIONEN.map((z) => (
              <option key={z.value} value={z.value}>
                {z.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="wk-rhythmus">Rhythmus</label>
          <select id="wk-rhythmus" className="select" value={f.rhythmus} onChange={(e) => setze(vorschlagRhythmus(f, form.basis, e.target.value as Rhythmus))}>
            {RHYTHMEN.map((r) => (
              <option key={r.value} value={r.value}>
                {r.label}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="wk-datum">Nächste Fälligkeit</label>
          <input
            id="wk-datum"
            type="date"
            className={`input ${ungueltig('datum')}`}
            value={f.datum}
            aria-invalid={fehler.datum ? true : undefined}
            onChange={(e) => setze({ datum: e.target.value })}
          />
          {meldung('datum') ?? (
            <p className="hint">
              {f.tag != null && f.datum === f.datumAlt && Number(f.datum.slice(8, 10)) !== f.tag
                ? `Sonst am ${f.tag}. – in kürzeren Monaten am Monatsende.`
                : 'Danach im gewählten Rhythmus am selben Tag (31. ⇒ Monatsende).'}
            </p>
          )}
        </div>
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

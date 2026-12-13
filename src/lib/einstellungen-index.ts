/* Bereiche der Einstellungsseite und Verzeichnis aller einzelnen Einstellungen (für die Suche, §6.10).
 * Jede Einstellung trägt im DOM `data-setting="<id>"`; die Suche springt dorthin und hebt sie kurz hervor.
 * Neue Felder hier eintragen – noch nicht gebaute Bereiche zeigen auf den Bereich selbst. */
import {
  ArrowLeftRight,
  Building2,
  Database,
  FileText,
  Hash,
  HardDriveDownload,
  RefreshCw,
  Landmark,
  Palette,
  type LucideIcon,
} from 'lucide-react';
import { KREIS_NAMEN, KREIS_REIHENFOLGE, NUMMER_NAMEN } from './numbering';
import { KENNWERTE } from './steuer-kennwerte';

export type BereichId =
  | 'darstellung'
  | 'firma'
  | 'erfassen'
  | 'belege'
  | 'steuern'
  | 'nummernkreise'
  | 'datensicherung'
  | 'daten'
  | 'updates';

export type BereichGruppe = 'buchhaltung' | 'app';

/** Gruppen der Seitenleiste, flach mit Überschrift (Entscheidung vom 30.11.2026: keine zweite Ebene, kein Extra-Klick). */
export const GRUPPEN: readonly { id: BereichGruppe; label: string }[] = [
  { id: 'buchhaltung', label: 'Buchhaltung' },
  { id: 'app', label: 'App' },
];

export interface Bereich {
  id: BereichId;
  label: string;
  icon: LucideIcon;
  /** noch nicht gebaut: kommt in dieser Phase */
  phase?: number;
  /** Gruppe in der Seitenleiste (Überschrift „Buchhaltung“ oder „App“) */
  gruppe: BereichGruppe;
  /** kurzer Hinweis für den Platzhalter */
  inhalt?: string;
}

export const EINSTELLUNGEN_PFAD = '/einstellungen';
/** Liegt der Pfad auf der Einstellungsseite? */
export const isEinstellungen = (path: string) => path === EINSTELLUNGEN_PFAD || path.startsWith(EINSTELLUNGEN_PFAD + '/');
export const bereichPfad = (id: BereichId, feld?: string) =>
  `${EINSTELLUNGEN_PFAD}/${id}${feld ? `?feld=${encodeURIComponent(feld)}` : ''}`;

export const BEREICHE: readonly Bereich[] = [
  { id: 'firma', label: 'Firma', icon: Building2, gruppe: 'buchhaltung' },
  /* Kategorien und häufige Einträge: Name wie der Menüpunkt, damit man sie dort sucht (Entscheidung vom 13.12.2026) */
  { id: 'erfassen', label: 'Ein- & Ausgänge', icon: ArrowLeftRight, gruppe: 'buchhaltung' },
  { id: 'belege', label: 'Belege', icon: FileText, gruppe: 'buchhaltung' },
  { id: 'steuern', label: 'Steuern', icon: Landmark, gruppe: 'buchhaltung' },
  { id: 'nummernkreise', label: 'Nummernkreise', icon: Hash, gruppe: 'buchhaltung' },
  { id: 'darstellung', label: 'Darstellung', icon: Palette, gruppe: 'app' },
  { id: 'datensicherung', label: 'Datensicherung', icon: HardDriveDownload, gruppe: 'app' },
  { id: 'daten', label: 'Daten', icon: Database, gruppe: 'app' },
  { id: 'updates', label: 'Updates', icon: RefreshCw, gruppe: 'app' },
];

export const isBereichId = (v: string | undefined): v is BereichId => BEREICHE.some((b) => b.id === v);
export const bereich = (id: BereichId): Bereich => BEREICHE.find((b) => b.id === id)!;

export interface EinstellungsEintrag {
  /** entspricht data-setting im DOM */
  id: string;
  label: string;
  bereich: BereichId;
  keywords?: readonly string[];
}

export const EINSTELLUNGEN: readonly EinstellungsEintrag[] = [
  /* Darstellung */
  { id: 'modus', label: 'Hell/Dunkel', bereich: 'darstellung', keywords: ['Modus', 'Hell', 'Dunkel', 'System', 'Dark Mode', 'Light Mode', 'Erscheinungsbild'] },
  { id: 'farbschema', label: 'Farbschema', bereich: 'darstellung', keywords: ['Theme', 'Farben', 'Petrol', 'Kladde', 'Pflaume', 'Bernstein', 'Graphit'] },
  { id: 'akzentfarbe', label: 'Eigene Akzentfarbe', bereich: 'darstellung', keywords: ['Akzent', 'Farbe', 'Accent', 'Firmenfarbe'] },
  { id: 'radius', label: 'Eckenrundung', bereich: 'darstellung', keywords: ['Radius', 'Ecken', 'abgerundet'] },
  { id: 'schriftgroesse', label: 'Schriftgröße', bereich: 'darstellung', keywords: ['Schrift', 'Text', 'Zoom', 'größer', 'kleiner'] },
  { id: 'dichte', label: 'Dichte', bereich: 'darstellung', keywords: ['Kompakt', 'Luftig', 'Abstände'] },
  { id: 'plusminus', label: 'Plus/Minus-Farben', bereich: 'darstellung', keywords: ['Farbenblind', 'Grün/Rot', 'Blau/Orange', 'Türkis/Pink', 'Einnahmen', 'Ausgaben'] },
  { id: 'zahlen', label: 'Monospace-Zahlen', bereich: 'darstellung', keywords: ['Zahlen', 'Monospace', 'Proportional', 'Ziffern', 'Schriftart'] },
  { id: 'animationen', label: 'Bewegung', bereich: 'darstellung', keywords: ['Animationen', 'reduziert', 'Effekte', 'Motion'] },
  { id: 'glas', label: 'Glas-Effekt', bereich: 'darstellung', keywords: ['Glas', 'Transparenz', 'Unschärfe', 'Blur'] },
  { id: 'darstellung-zuruecksetzen', label: 'Darstellung zurücksetzen', bereich: 'darstellung', keywords: ['Standard', 'Reset'] },
  /* Updates (mit Versionsanzeige, „Über Kladdy“) */
  { id: 'version', label: 'Version', bereich: 'updates', keywords: ['Über Kladdy', 'Versionsnummer', 'About'] },
  { id: 'auto-updates', label: 'Automatisch nach Updates suchen', bereich: 'updates', keywords: ['Update', 'Aktualisierung', 'automatisch'] },
  { id: 'neuigkeiten', label: 'Hinweise zu neuen Versionen anzeigen', bereich: 'updates', keywords: ['Neuigkeiten', 'Was ist neu', 'Neu in Kladdy', 'Hinweise', 'Neuerungen'] },
  { id: 'nach-updates-suchen', label: 'Nach Updates suchen …', bereich: 'updates', keywords: ['Update', 'Aktualisieren', 'neue Version'] },
  { id: 'haftung', label: 'Keine Steuerberatung', bereich: 'updates', keywords: ['Haftung', 'Gewähr', 'Hinweis'] },
  { id: 'datenschutz', label: 'Deine Daten bleiben auf diesem Mac', bereich: 'updates', keywords: ['Datenschutz', 'Tracking', 'Cloud', 'Privatsphäre'] },
  { id: 'lizenzen', label: 'Lizenzen', bereich: 'updates', keywords: ['Open Source', 'Typst', 'Schrift', 'TeX Gyre Heros', 'Urheber', 'Copyright'] },
  /* Firma (§6.10, Pflichtangaben §2.3) */
  { id: 'firma-pflichtangaben', label: 'Pflichtangaben für Belege', bereich: 'firma', keywords: ['§ 34a UStDV', 'Rechnung', 'Quittung', 'fehlt'] },
  { id: 'firma-name', label: 'Name des Gewerbes', bereich: 'firma', keywords: ['Firma', 'Firmenname', 'Absender', 'Unternehmen'] },
  { id: 'firma-inhaber', label: 'Inhaber/in', bereich: 'firma', keywords: ['Inhaber', 'Name', 'Unterschrift', 'Gruß'] },
  { id: 'firma-strasse', label: 'Anschrift', bereich: 'firma', keywords: ['Adresse', 'Straße', 'Hausnummer', 'PLZ', 'Ort'] },
  { id: 'firma-email', label: 'E-Mail', bereich: 'firma', keywords: ['Kontakt', 'Mail'] },
  { id: 'firma-telefon', label: 'Telefon', bereich: 'firma', keywords: ['Kontakt', 'Handy', 'Telefonnummer'] },
  { id: 'firma-web', label: 'Website', bereich: 'firma', keywords: ['Kontakt', 'Internet', 'Homepage', 'Web'] },
  { id: 'firma-steuernummer', label: 'Steuernummer', bereich: 'firma', keywords: ['St.-Nr.', 'Finanzamt'] },
  { id: 'firma-ust_idnr', label: 'USt-IdNr.', bereich: 'firma', keywords: ['Umsatzsteuer-Identifikationsnummer', 'Umsatzsteuer-ID', 'VAT'] },
  { id: 'firma-ku_id', label: 'KU-ID', bereich: 'firma', keywords: ['Kleinunternehmer-Identifikationsnummer', 'KU-IdNr'] },
  { id: 'firma-bank', label: 'Bankverbindung', bereich: 'firma', keywords: ['Bank', 'Konto', 'GiroCode', 'Überweisung'] },
  { id: 'firma-iban', label: 'IBAN', bereich: 'firma', keywords: ['Bankverbindung', 'Konto', 'GiroCode'] },
  { id: 'firma-bic', label: 'BIC', bereich: 'firma', keywords: ['Bankverbindung', 'SWIFT'] },
  { id: 'firma-paypal', label: 'PayPal-Adresse', bereich: 'firma', keywords: ['PayPal', 'Zahlung'] },
  { id: 'firmenlogo', label: 'Firmenlogo', bereich: 'firma', keywords: ['Logo', 'Bild'] },
  /* Ein- & Ausgänge (§6.10, Entscheidungen vom 13.12.2026): Kategorien, häufige Einträge (Tabelle posten) und
   * wiederkehrende Zahlungen (Tabelle wiederkehrend) */
  {
    id: 'kategorien',
    label: 'Kategorien',
    bereich: 'erfassen',
    keywords: ['Kategorie', 'umbenennen', 'bearbeiten', 'Stichworte', 'abziehbar', 'Wareneingangsbuch', 'Kleinunternehmer-Umsatz', 'EÜR-Bereich'],
  },
  { id: 'kategorie-neu', label: 'Kategorie hinzufügen', bereich: 'erfassen', keywords: ['neue Kategorie', 'anlegen'] },
  {
    id: 'kategorien-ausgeblendet',
    label: 'Ausgeblendete Kategorien',
    bereich: 'erfassen',
    keywords: ['archivieren', 'archiviert', 'einblenden', 'ausblenden', 'optional', 'AfA', 'Abschreibung', 'Bewirtung', 'Geschenke', 'Homeoffice'],
  },
  {
    id: 'posten',
    label: 'Häufige Einträge (Vorschläge für die Beschreibung)',
    bereich: 'erfassen',
    keywords: ['Posten', 'Vorlage', 'Beschreibung', 'häufig', 'merken', 'Textbaustein', 'Standardbetrag', 'Positionen', 'Vorschläge'],
  },
  {
    id: 'posten-neu',
    label: 'Häufigen Eintrag hinzufügen',
    bereich: 'erfassen',
    keywords: ['Häufige Ausgabe', 'Häufige Einnahme', 'neuer Posten', 'Posten', 'anlegen', 'Vorlage', 'Textbaustein'],
  },
  {
    id: 'wiederkehrend',
    label: 'Wiederkehrende Zahlungen',
    bereich: 'erfassen',
    keywords: ['Dauerauftrag', 'Abo', 'monatlich', 'vierteljährlich', 'halbjährlich', 'jährlich', 'wiederkehrend', 'Fixkosten', 'Vertrag', 'Lastschrift', 'fällig', 'pausieren', 'Liquidität', 'wiederholen', 'zuordnen'],
  },
  {
    id: 'wiederkehrend-neu',
    label: 'Wiederkehrende Zahlung hinzufügen',
    bereich: 'erfassen',
    keywords: ['Dauerauftrag', 'Abo', 'monatlich', 'vierteljährlich', 'halbjährlich', 'jährlich', 'wiederkehrend', 'Fixkosten', 'Vertrag', 'anlegen'],
  },
  /* Steuern (§2.6, §6.10) */
  { id: 'steuermodus', label: 'Kleinunternehmer / Regelbesteuerung', bereich: 'steuern', keywords: ['Steuern', 'KU', '§ 19', 'Umsatzsteuer', 'Regelmodus'] },
  { id: 'kennwerte', label: 'Steuer-Kennwerte pro Jahr', bereich: 'steuern', keywords: ['Kennwerte', 'Grenzen', 'Pauschalen', 'Parameter'] },
  { id: 'kennwerte-jahr', label: 'Steuer-Kennwerte: Jahr anlegen', bereich: 'steuern', keywords: ['neues Jahr', 'Kennwerte', 'kopieren'] },
  ...KENNWERTE.map((k) => ({ id: `kw-${k.schluessel}`, label: k.label, bereich: 'steuern' as const, keywords: ['Kennwert', ...(k.hinweis ? [k.hinweis] : [])] })),
  { id: 'euer-zuordnung', label: 'EÜR-Zuordnung pro Jahr', bereich: 'steuern', keywords: ['EÜR', 'Anlage EÜR', 'Zeile', 'Zeilennummer', 'ELSTER'] },
  { id: 'euer-jahr', label: 'EÜR-Zuordnung: Jahr anlegen', bereich: 'steuern', keywords: ['neues Jahr', 'EÜR', 'kopieren'] },
  /* Nummernkreise (§5, §6.10) */
  { id: 'nummernkreise', label: 'Nummernkreise', bereich: 'nummernkreise', keywords: ['Nummernkreise', 'Belegnummern', 'Muster', 'Nummer', 'Platzhalter', 'fortlaufend'] },
  {
    id: 'belegnummern-auto',
    label: 'Belegnummern automatisch vergeben',
    bereich: 'nummernkreise',
    keywords: ['Belegnummer', 'Rechnungsnummer', 'eigene Nummer', 'automatisch', 'Vorschlag', 'doppelt'],
  },
  ...KREIS_REIHENFOLGE.map((id) => ({
    id: `nk-${id}`,
    label: NUMMER_NAMEN[id],
    bereich: 'nummernkreise' as const,
    keywords: ['Nummernkreis', 'Muster', 'Nächste Nummer', KREIS_NAMEN[id]],
  })),
  /* Daten (§3.1, §5, §6.10); Demo-Daten nur in der Entwicklerversion (lib/demo.ts) */
  {
    id: 'sicherungen',
    label: 'Sicherungen',
    bereich: 'daten',
    keywords: ['Backup', 'Sicherung', 'Jetzt sichern', 'Wiederherstellen', 'Finder', 'Datenverlust', 'Update'],
  },
  {
    id: 'belegdateien',
    label: 'Belegdateien prüfen',
    bereich: 'daten',
    keywords: ['Belege', 'Dateien', 'Ablage', 'Prüfsumme', 'fehlen', 'Logo', 'Datenverlust'],
  },
  ...(import.meta.env.DEV
    ? [{ id: 'demo-daten', label: 'Demo-Daten', bereich: 'daten' as const, keywords: ['Beispieldaten', 'Testdaten', 'laden', 'entfernen'] }]
    : []),
  /* Belege (§6.10) */
  { id: 'beleg-bei-einnahmen', label: 'Beleg bei Einnahmen', bereich: 'belege', keywords: ['Quittung', 'Rechnung', 'Vorauswahl'] },
  { id: 'neue-einnahme', label: 'Neue Einnahme: Beleg ausstellen oder nur buchen', bereich: 'belege', keywords: ['Papierquittung', 'Quittungsblock', 'Blanko', 'nur buchen', 'ohne Beleg'] },
  { id: 'zahlungsziel', label: 'Zahlungsziel neuer Rechnungen', bereich: 'belege', keywords: ['Fälligkeit', 'fällig', 'Tage', 'Rechnung'] },
  { id: 'angebot-gueltig', label: 'Gültigkeit neuer Angebote', bereich: 'belege', keywords: ['Angebot', 'gültig bis', 'Tage'] },
  /* Datensicherung: Sicherungsziel außerhalb des Macs (§5, §6.10, Issue #60) */
  {
    id: 'sicherungsziel',
    label: 'Sicherungsziel',
    bereich: 'datensicherung',
    keywords: ['Backup', 'Sicherung', 'Datensicherung', 'USB-Stick', 'externe Platte', 'iCloud', 'iCloud Drive', 'Ordner', 'Ziel'],
  },
  {
    id: 'zielsicherung',
    label: 'Sicherung ins Ziel',
    bereich: 'datensicherung',
    keywords: ['Backup', 'Jetzt sichern', 'Ziel prüfen', 'Belegdateien', 'Letzte Sicherung', 'Fortschritt'],
  },
  {
    id: 'ziel-wiederherstellen',
    label: 'Aus Sicherungsziel wiederherstellen',
    bereich: 'datensicherung',
    keywords: ['Wiederherstellen', 'neuer Mac', 'Umzug', 'Backup', 'iCloud', 'USB-Stick'],
  },
];

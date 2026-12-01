/* Lizenzen der Teile anderer Projekte, die Kladdy mitliefert (ANLEITUNG §3.2 „Über Kladdy“ → „Lizenzen“, §7.7).
 * Gezeigt unter Einstellungen › Updates (Karte „Lizenzen“). Die Lizenztexte werden erst beim Aufklappen geladen
 * (eigene Chunks), damit sie den Start nicht verlangsamen.
 * - TeX Gyre Heros: die eingebettete Schrift des PDF-Satzes (src-tauri/schriften/), Texte von dort.
 * - Typst und typst-as-lib: der PDF-Satz im Prozess (src-tauri/Cargo.toml), Texte aus den Crates (src/lizenzen/).
 * Offen: eine vollständige, erzeugte Liste aller Bibliotheken (cargo about, npm-Lizenzen, NOTICE von typst-assets). */

export type LizenzTextId = 'gust' | 'lppl-1.3c' | 'apache-2.0' | 'mit-typst-as-lib';

export interface Lizenzeintrag {
  id: string;
  name: string;
  version: string;
  /** Urheber wie im Original angegeben */
  urheber: string;
  lizenz: string;
  quelle: string;
  /** wofür Kladdy es braucht */
  zweck: string;
  texte: readonly LizenzTextId[];
}

/** Crates des Typst-Projekts, alle in derselben Version (Cargo.lock) */
export const TYPST_CRATES = [
  'typst',
  'typst-assets',
  'typst-eval',
  'typst-html',
  'typst-layout',
  'typst-library',
  'typst-macros',
  'typst-pdf',
  'typst-realize',
  'typst-svg',
  'typst-syntax',
  'typst-timing',
  'typst-utils',
] as const;

export const LIZENZEN: readonly Lizenzeintrag[] = [
  {
    id: 'tex-gyre-heros',
    name: 'TeX Gyre Heros',
    version: '2.004',
    urheber: '© 2006, 2009 B. Jackowski und J. M. Nowacki (im Auftrag der TeX-Nutzergruppen)',
    lizenz: 'GUST Font License, unverändert',
    quelle: 'https://www.gust.org.pl/projects/e-foundry/tex-gyre/heros/qhv2.004otf.zip',
    zweck: 'Schrift der Belege im PDF',
    texte: ['gust', 'lppl-1.3c'],
  },
  {
    id: 'typst',
    name: 'Typst',
    version: '0.15.1',
    urheber: 'The Typst Project Developers',
    lizenz: 'Apache License 2.0',
    quelle: 'https://github.com/typst/typst',
    zweck: `PDF-Satz der Belege (${TYPST_CRATES.join(', ')})`,
    texte: ['apache-2.0'],
  },
  {
    id: 'typst-as-lib',
    name: 'typst-as-lib',
    version: '0.18.0',
    urheber: '© 2024 Reinhard Bronner',
    lizenz: 'MIT',
    quelle: 'https://github.com/Relacibo/typst-as-lib',
    zweck: 'Typst als Bibliothek einbinden',
    texte: ['mit-typst-as-lib'],
  },
];

export const LIZENZ_TEXT_NAME: Record<LizenzTextId, string> = {
  gust: 'GUST Font License',
  'lppl-1.3c': 'LaTeX Project Public License 1.3c',
  'apache-2.0': 'Apache License 2.0',
  'mit-typst-as-lib': 'MIT-Lizenz',
};

/** Volltext einer Lizenz (wird beim ersten Aufruf geladen). */
export async function lizenzText(id: LizenzTextId): Promise<string> {
  switch (id) {
    case 'gust':
      return (await import('../../src-tauri/schriften/GUST-FONT-LICENSE.txt?raw')).default;
    case 'lppl-1.3c':
      return (await import('../../src-tauri/schriften/LPPL-1.3c.txt?raw')).default;
    case 'apache-2.0':
      return (await import('../lizenzen/Apache-2.0.txt?raw')).default;
    case 'mit-typst-as-lib':
      return (await import('../lizenzen/MIT-typst-as-lib.txt?raw')).default;
  }
}

import { describe, expect, it } from 'vitest';
import lock from '../../src-tauri/Cargo.lock?raw';
import cargoToml from '../../src-tauri/Cargo.toml?raw';
import liesmich from '../../src-tauri/schriften/LIESMICH.txt?raw';
import { LIZENZEN, LIZENZ_TEXT_NAME, TYPST_CRATES, lizenzText, type LizenzTextId } from './lizenzen';

/** Pakete aus Cargo.lock: Name → Versionen */
function lockPakete(): Map<string, string[]> {
  const m = new Map<string, string[]>();
  for (const [, name, version] of lock.matchAll(/\[\[package\]\]\nname = "([^"]+)"\nversion = "([^"]+)"/g)) {
    m.set(name, [...(m.get(name) ?? []), version]);
  }
  return m;
}

describe('Lizenzen (Einstellungen › Updates)', () => {
  it('listet Schrift und Typst, kein Tectonic', () => {
    expect(LIZENZEN.map((l) => l.id)).toEqual(['tex-gyre-heros', 'typst', 'typst-as-lib']);
    expect(JSON.stringify(LIZENZEN).toLowerCase()).not.toContain('tectonic');
  });

  it('Typst-Crates und Versionen passen zu Cargo.lock', () => {
    const pakete = lockPakete();
    const imLock = [...pakete.keys()].filter((n) => n.startsWith('typst') && n !== 'typst-as-lib').sort();
    expect([...TYPST_CRATES].sort()).toEqual(imLock);
    const typst = LIZENZEN.find((l) => l.id === 'typst')!;
    for (const c of TYPST_CRATES) expect(pakete.get(c)).toEqual([typst.version]);
    expect(pakete.get('typst-as-lib')).toEqual([LIZENZEN.find((l) => l.id === 'typst-as-lib')!.version]);
    expect(cargoToml).toContain(`typst-as-lib = { version = "=0.18.0"`);
  });

  it('Schrift wie in src-tauri/schriften/LIESMICH.txt', () => {
    const heros = LIZENZEN.find((l) => l.id === 'tex-gyre-heros')!;
    expect(liesmich).toContain(`TeX Gyre Heros, Version ${heros.version}`);
    expect(liesmich).toContain(heros.quelle);
  });

  it('jeder Lizenztext lädt und ist der richtige', async () => {
    const erwartet: Record<LizenzTextId, string> = {
      gust: 'GUST Font License',
      'lppl-1.3c': 'LPPL Version 1.3c',
      'apache-2.0': 'Apache License',
      'mit-typst-as-lib': 'Copyright (c) 2024 Reinhard Bronner',
    };
    for (const id of Object.keys(LIZENZ_TEXT_NAME) as LizenzTextId[]) {
      const text = await lizenzText(id);
      expect(text.length).toBeGreaterThan(500);
      expect(text).toContain(erwartet[id]);
    }
    for (const l of LIZENZEN) expect(l.texte.length).toBeGreaterThan(0);
  });
});

/* PDF-Wege mit dem Typst-Satz (belegpdf.ts): Nachholen aus Schnappschuss Version 1 und 2, Entwurf in den Cache. */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const aufrufe = vi.hoisted(() => ({ pdf: [] as { druck: unknown; ablage: string | null }[], abgelegt: [] as number[], geoeffnet: [] as string[], logo: 0 }));
vi.mock('./typst/befehle', () => ({
  belegPdfTypst: vi.fn(async (druck: unknown, ablage: string | null = null) => {
    aufrufe.pdf.push({ druck, ablage });
    return new TextEncoder().encode('%PDF-1.7');
  }),
}));
vi.mock('./queries/rechnungen', () => ({ belegPdfAblegen: vi.fn(async (id: number) => (aufrufe.abgelegt.push(id), 99)) }));
vi.mock('./queries/belege', () => ({ belegOeffnen: vi.fn() }));
vi.mock('./latex/kompilieren', async (original) => ({
  ...(await original<typeof import('./latex/kompilieren')>()),
  belegLogo: vi.fn(async () => (aufrufe.logo++, new Uint8Array([1, 2, 3]))),
  pdfOeffnen: vi.fn(async (name: string) => void aufrufe.geoeffnet.push(name)),
}));

import { entwurfOeffnen, pdfErzeugenUndAblegen, schnappschussLesen } from './belegpdf';
import type { BelegDruck } from './typst/druck';
import { standardVorlageNeu } from './vorlagen/abschnitte';
import { BEISPIEL_FIRMA, testbeleg } from './vorlagen/beispiel';
import { standardVorlage } from './vorlagen/standard';

beforeEach(() => {
  aufrufe.pdf.length = 0;
  aufrufe.abgelegt.length = 0;
  aufrufe.geoeffnet.length = 0;
  aufrufe.logo = 0;
});

const LOGO = `logo-${'c3'.repeat(32)}.png`;
const dokument = () => ({ ...testbeleg('rechnung', BEISPIEL_FIRMA, 'klein', '2026-10-22'), nummer: 'RE-2026-014', logo: LOGO, akzent: '#0ea5e9' });
const letzter = () => aufrufe.pdf[aufrufe.pdf.length - 1].druck as BelegDruck;

describe('PDF nachholen mit Typst', () => {
  it('Version 1: übersetzte Vorlage, Farbe von damals, ohne Wasserzeichen, genau einmal abgelegt', async () => {
    const s = schnappschussLesen(JSON.stringify({ version: 1, dokument: dokument(), bausteine: standardVorlage('rechnung') }))!;
    const id = await pdfErzeugenUndAblegen(14, { ...s, dokument: { ...s.dokument, storniert: true } }, '#ff0000');
    expect(id).toBe(99);
    expect(aufrufe.abgelegt).toEqual([14]);
    const d = letzter();
    expect(d.design).toBe('klassisch');
    expect(d.storniert).toBe(false);
    expect(d.entwurf).toBe(false);
    expect(d.abschnitte.map((a) => a.typ)).toEqual(expect.arrayContaining(['positionen', 'summe', 'zahlung']));
    // Kopf mit Logo im alten Standard ⇒ Logo gedruckt
    expect(d.gestaltung.logo).toBe(true);
    expect(aufrufe.logo).toBe(1);
    expect(aufrufe.pdf[0].ablage).toBeNull();
  });

  it('Version 2 ohne Logo: Logo wird gar nicht erst gelesen', async () => {
    const vorlage = { ...standardVorlageNeu('rechnung'), gestaltung: { akzent: null, logo: false, fusszeile: '' } };
    const s = schnappschussLesen(JSON.stringify({ ...vorlage, version: 2, dokument: dokument() }))!;
    await pdfErzeugenUndAblegen(15, s, '#ff0000');
    expect(aufrufe.logo).toBe(0);
    expect(letzter().gestaltung.logo).toBe(false);
    expect(letzter().logo).toBeNull();
  });
});

describe('Entwurf ansehen', () => {
  it('in den Cache (Dateiname), dann öffnen; Wasserzeichen ENTWURF', async () => {
    await entwurfOeffnen({ ...dokument(), nummer: null }, standardVorlageNeu('rechnung'), '#5052c5');
    expect(aufrufe.pdf[0].ablage).toBe('Kladdy-Entwurf-Rechnung.pdf');
    expect(aufrufe.geoeffnet).toEqual(['Kladdy-Entwurf-Rechnung.pdf']);
    expect(letzter().entwurf).toBe(true);
    expect(aufrufe.abgelegt).toEqual([]);
  });
});

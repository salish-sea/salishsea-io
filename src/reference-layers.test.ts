import { describe, expect, it } from 'vitest';
import { DEFAULT_LAYERS, layersParam, parseLayersParam } from './reference-layers.ts';

describe('parseLayersParam', () => {
  it('reads an absent parameter as the default set', () => {
    expect(parseLayersParam(null)).toEqual(new Set(DEFAULT_LAYERS));
  });

  it('keeps habitat off by default', () => {
    expect(DEFAULT_LAYERS.has('habitat')).toBe(false);
    expect(DEFAULT_LAYERS.has('viewpoints')).toBe(true);
  });

  it('reads an empty parameter as every layer off', () => {
    expect(parseLayersParam('')).toEqual(new Set());
  });

  it('drops a name it does not know and keeps the rest', () => {
    expect(parseLayersParam('herring habitat')).toEqual(new Set(['habitat']));
  });

  it('reads a link from before haul-out sites were folded into habitat as habitat', () => {
    expect(parseLayersParam('viewpoints haulouts')).toEqual(new Set(['viewpoints', 'habitat']));
  });

  it('reads the + a URL spells a space with, and a typed comma', () => {
    expect(parseLayersParam(new URLSearchParams('l=viewpoints+habitat').get('l'))).toEqual(new Set(['viewpoints', 'habitat']));
    expect(parseLayersParam('viewpoints,habitat')).toEqual(new Set(['viewpoints', 'habitat']));
  });
});

describe('layersParam', () => {
  it('omits the parameter for the default set, in whatever order it was built', () => {
    expect(layersParam(new Set([...DEFAULT_LAYERS].reverse()))).toBeNull();
  });

  it('writes the visible layers in a fixed order', () => {
    expect(layersParam(new Set(['habitat', 'viewpoints']))).toBe('viewpoints habitat');
  });

  it('writes an empty value when every layer is off', () => {
    expect(layersParam(new Set())).toBe('');
  });

  it('reads as + in a URL, not an escaped comma', () => {
    const params = new URLSearchParams({l: layersParam(new Set(['viewpoints', 'habitat']))!});
    expect(params.toString()).toBe('l=viewpoints+habitat');
  });

  it('round-trips through the parser', () => {
    const visible = new Set(['hydrophones', 'habitat'] as const);
    expect(parseLayersParam(layersParam(visible))).toEqual(visible);
  });
});

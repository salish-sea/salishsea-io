// @vitest-environment jsdom
/** The review map's key. MapLibre is stood in for: jsdom can't draw. */

import { expect, test, vi } from 'vitest';

vi.mock('maplibre-gl', () => {
  class GPUInitializationError extends Error {}
  return {GPUInitializationError, Map: class { constructor() { throw new GPUInitializationError(); } },
    addProtocol: () => {}, setWorkerUrl: () => {}, AttributionControl: class {}, LngLatBounds: class {}, Marker: class {},
    NavigationControl: class {}};
});

test('the key says what the numbered circles are, drawn as on the map', async () => {
  await import('./review-map.ts');
  const map = document.createElement('review-map');
  document.body.append(map);
  await map.updateComplete;
  const entry = [...map.shadowRoot!.querySelectorAll('.legend li')].find(li => li.querySelector('.number'));
  expect(entry?.textContent?.trim().replace(/^1/, '')).toBe('the selected report’s other places, numbered as in its row');
});

test('the map’s marks take their colours from the scheme, on the basemap for it', async () => {
  const {reviewStyle} = await import('./review-map.ts');
  const paint = (scheme: 'light' | 'dark') =>
    reviewStyle(scheme).layers.find(l => l.id === 'review-points')!.paint as Record<string, unknown[]>;
  // Light, as it was before there was a dark one.
  expect(paint('light')['circle-color']!.at(-1)).toBe('#ffffff');
  expect(paint('light')['circle-stroke-color']).toContain('#000000');
  expect(paint('dark')['circle-color']!.at(-1)).toBe('#0b1117');
  expect(paint('dark')['circle-stroke-color']).toContain('#ffffff');
  const water = (scheme: 'light' | 'dark') => reviewStyle(scheme).layers.find(l => l.id === 'background')!.paint;
  expect(water('dark')).not.toEqual(water('light'));
});

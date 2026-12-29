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

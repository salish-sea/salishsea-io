// @vitest-environment jsdom
import { render } from 'lit';
import { expect, test } from 'vitest';
import type { Haulout, HauloutReport } from './catalog.ts';
import { renderHauloutReports } from './haulout-profile.ts';

const report = (id: string, ...photos: number[]) => ({
  haulout_id: 1, occurrence_id: id, observed_at: '2026-06-15T19:00:00Z', location: null, accuracy: null, distance_m: 10,
  taxon: null, species_name: 'harbor seal', url: `https://example.org/${id}`, attribution: null, observer: null, body: null,
  confirmation: 'confirmed', photos: photos.map(n => ({src: `https://example.org/${n}.jpg`, attribution: null})),
}) as HauloutReport;

test("a picture two reports carry is in the site's strip once, with the first of them (decision 156)", () => {
  const host = document.createElement('div');
  render(renderHauloutReports({radius_m: 200} as Haulout, [report('a', 1), report('b', 1), report('c', 2)], 2026), host);
  expect([...host.querySelectorAll('.strip a')].map(a => a.getAttribute('href'))).toEqual(
    ['https://example.org/a', 'https://example.org/c']);
});

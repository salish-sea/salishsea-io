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

test("the site's strip takes each report's first picture not already in it (decision 156)", () => {
  const host = document.createElement('div');
  const reports = [report('a', 1, 2), report('b', 1, 3), report('c', 3, 1), report('d', 4)];
  render(renderHauloutReports({radius_m: 200} as Haulout, reports, 2026), host);
  expect([...host.querySelectorAll('.strip a')].map(a => [a.getAttribute('href'), a.querySelector('img')!.getAttribute('src')])).toEqual([
    ['https://example.org/a', 'https://example.org/1.jpg'],
    ['https://example.org/b', 'https://example.org/3.jpg'],
    ['https://example.org/d', 'https://example.org/4.jpg'],
  ]);
});

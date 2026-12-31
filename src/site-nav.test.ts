import { readFileSync } from 'node:fs';
import { render } from '@lit-labs/ssr';
import { collectResultSync } from '@lit-labs/ssr/lib/render-result.js';
import { expect, test } from 'vitest';

import { renderSiteNav, siteNavStyles } from './site-nav.ts';

const about = readFileSync(new URL('../about.html', import.meta.url), 'utf8');
const terms = readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
const collapse = (s: string) => s.replace(/\s+/g, ' ').trim();

test('about.html carries, by hand, the nav the template renders for it, icons and its search and share buttons included', () => {
  const handWritten = about.match(/<nav class="site-nav"[^>]*>.*?<\/nav>/s)![0];
  const rendered = collectResultSync(render(renderSiteNav('about'))).replace(/<!--[^>]*-->/g, '');
  expect(handWritten).toBe(rendered);
  expect(rendered.match(/<a /g)).toHaveLength(3);
  expect(rendered).toMatch(/<\/a><site-search><\/site-search><share-button><\/share-button><\/nav>$/);
});

test('and its styles', () => {
  expect(collapse(about)).toContain(collapse(siteNavStyles.cssText));
});

test('terms.html carries the nav too, with no page marked as the one you are on (#739)', () => {
  const handWritten = terms.match(/<nav class="site-nav"[^>]*>.*?<\/nav>/s)![0];
  expect(handWritten).toBe(collectResultSync(render(renderSiteNav(null))).replace(/<!--[^>]*-->/g, ''));
  expect(collapse(terms)).toContain(collapse(siteNavStyles.cssText));
});

test('each link keeps its name when its label is hidden (GH #640)', () => {
  const rendered = collectResultSync(render(renderSiteNav('map'))).replace(/<!--[^>]*-->/g, '');
  expect(rendered).toContain('<a class="map-link" href="/" aria-current="page" aria-label="Map" title="Map">');
  expect(rendered).toContain('<span class="nav-label">Animals</span>');
});

test('dataset.html carries the nav too, with no page marked (decision 104)', () => {
  const dataset = readFileSync(new URL('../dataset.html', import.meta.url), 'utf8');
  const handWritten = dataset.match(/<nav class="site-nav"[^>]*>.*?<\/nav>/s)![0];
  expect(handWritten).toBe(collectResultSync(render(renderSiteNav(null))).replace(/<!--[^>]*-->/g, ''));
  expect(collapse(dataset)).toContain(collapse(siteNavStyles.cssText));
});

test('a group page under Animals marks Animals as the section it is in, not as the page', () => {
  const rendered = collectResultSync(render(renderSiteNav('animals', true))).replace(/<!--[^>]*-->/g, '');
  expect(rendered).toContain('<a class="animals-link" href="/animals" aria-current="true" aria-label="Animals" title="Animals">');
  expect(collectResultSync(render(renderSiteNav('animals'))).replace(/<!--[^>]*-->/g, ''))
    .toContain('<a class="animals-link" href="/animals" aria-current="page"');
});

test('the nav is a part named site-nav, so the page\'s stylesheet can name it for a transition between pages (salish-gnrf.3)', () => {
  expect(collectResultSync(render(renderSiteNav('animals')))).toMatch(/^(<!--[^>]*-->)?<nav class="site-nav" part="site-nav" /);
});

test('moving between pages is opted into only where the visitor allows motion, and the map\'s header is left out', () => {
  const site = readFileSync(new URL('./site.css', import.meta.url), 'utf8');
  const motion = site.slice(site.indexOf('@media (prefers-reduced-motion: no-preference)'));
  expect(site.indexOf('@view-transition')).toBeGreaterThan(site.indexOf('@media (prefers-reduced-motion: no-preference)'));
  expect(motion).toMatch(/@view-transition\s*\{\s*navigation: auto;/);
  expect(motion).toMatch(/nav\.site-nav,\s*:not\(salish-sea, review-page\)::part\(site-nav\)\s*\{\s*view-transition-name: site-nav;/);
});

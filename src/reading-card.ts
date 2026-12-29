/**
 * Further reading: a card for each article or news story elsewhere about a subject (GH #1025).
 * The list is checked in, data/reading.json, keyed by register entity, so any page about an
 * animal can show what has been written about it; the animals pages are the first.
 *
 * Each card is one link, its title, where it was published and when, and a line of our own
 * saying what it is about. No text or picture is copied from the page it links: a summary
 * in our words needs no one's permission, and a thumbnail waits until we may show one.
 * A template that renders anywhere; nothing here touches the window or the network.
 */

import { css, html, nothing } from 'lit';
import { Temporal } from 'temporal-polyfill/implementation';
import { formatDate } from './date-format.ts';
import { openInNewMark } from './icons.ts';

export interface ReadingItem {
  /** The register entities it is about: a species, an ecotype, a population, an individual. */
  subjects: string[];
  title: string;
  href: string;
  /** Who published it: "Encyclopedia of Puget Sound", a newspaper. */
  source: string;
  /** The day it was published, as YYYY-MM-DD, where the page says. */
  date?: string;
  /** What it is about, in a sentence of our own. */
  summary: string;
}

export interface Reading { items: ReadingItem[] }

/** What has been written about a subject, newest first; what has no date, last. */
export function readingAbout(reading: Reading, subject: string): ReadingItem[] {
  return reading.items
    .filter(i => i.subjects.includes(subject))
    .sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

export const readingStyles = css`
  .reading {
    margin-top: 1rem;
  }
  .reading h4 {
    font-size: var(--fs-body2);
    font-weight: 400;
    margin: 0 0 0.5rem;
  }
  .reading ul {
    display: grid;
    gap: 0.5rem;
    list-style: none;
    margin: 0;
    padding: 0;
  }
  a.reading-card {
    font-weight: inherit;
    border: 1px solid var(--color-border);
    border-radius: 8px;
    color: var(--color-text);
    display: block;
    padding: 0.5rem 0.75rem;
    text-decoration: none;
  }
  a.reading-card:hover {
    border-color: var(--color-primary);
    text-decoration: none;
  }
  /* The card is the link, so the mark that it leaves the site follows its title, not its last line. */
  a.reading-card[target="_blank"]::after {
    content: none;
  }
  a.reading-card .title {
    color: var(--color-primary);
    display: block;
    font-weight: 400;
  }
  a.reading-card:hover .title {
    text-decoration: underline;
  }
  a.reading-card .title::after {
    ${openInNewMark}
  }
  a.reading-card .source {
    color: var(--color-text-secondary);
    display: block;
    font-size: var(--fs-caption);
    font-weight: 400;
  }
  a.reading-card .summary {
    display: block;
    font-size: var(--fs-body2);
    margin-top: 0.25rem;
  }
`;

function published(date: string | undefined): string {
  return date ? ` · ${formatDate(Temporal.PlainDate.from(date), { month: 'long', year: 'numeric' })}` : '';
}

/** A subject's further reading, or nothing if nothing has been written about it. */
export function renderReading(items: readonly ReadingItem[]) {
  if (!items.length) return nothing;
  return html`<div class="reading">
    <h4>Further reading</h4>
    <ul>${items.map(i => html`<li><a class="reading-card" href=${i.href} target="_blank" rel="noopener noreferrer">
      <span class="title">${i.title}</span>
      <span class="source">${i.source}${published(i.date)}</span>
      <span class="summary">${i.summary}</span>
    </a></li>`)}</ul>
  </div>`;
}

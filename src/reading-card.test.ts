import { describe, expect, test } from 'vitest';
import { readingAbout, type ReadingItem } from './reading-card.ts';

const item = (title: string, subjects: string[], date?: string): ReadingItem =>
  ({ title, subjects, href: `https://example.org/${title}`, source: 'A journal', summary: 's', ...(date ? { date } : {}) });

describe('readingAbout', () => {
  test("a subject's items, newest first, and those without a date last", () => {
    const reading = { items: [
      item('undated', ['SSA:0000904']),
      item('old', ['SSA:0000904'], '2014-06-23'),
      item('other subject', ['SSA:0000901'], '2026-01-01'),
      item('new', ['SSA:0000901', 'SSA:0000904'], '2023-09-26'),
    ] };
    expect(readingAbout(reading, 'SSA:0000904').map(i => i.title)).toEqual(['new', 'old', 'undated']);
    expect(readingAbout(reading, 'SSA:0000002')).toEqual([]);
  });
});

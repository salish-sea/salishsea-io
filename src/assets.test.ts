// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from 'vitest';

// A browser draws nothing for an SVG it can't parse, and says nothing either: a comment holding
// a double hyphen ("--color-primary") made the hydrophones vanish from the map (salish-9hjz.7).
const dir = join(import.meta.dirname, 'assets');
const svgs = readdirSync(dir).filter(name => name.endsWith('.svg'));

test.each(svgs)('%s parses as XML', name => {
  const doc = new DOMParser().parseFromString(readFileSync(join(dir, name), 'utf8'), 'image/svg+xml');
  expect(doc.getElementsByTagName('parsererror')).toHaveLength(0);
  expect(doc.documentElement.localName).toBe('svg');
});

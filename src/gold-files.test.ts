/** The gold set's two files (scripts/read-path/fixtures/gold/README.md) load, and their labels are allowed values. */

import { describe, expect, test } from 'vitest';
import { KNOWN_BY, loadGold, loadHeard, loadKnownBy } from '../scripts/gold/gold.ts';
import { readFileSync } from 'node:fs';

const hydrophones = readFileSync(new URL('../data/reference/hydrophones.tsv', import.meta.url), 'utf8');
const slugs = new Set(hydrophones.trim().split('\n').slice(1).map(l => l.split('\t')[1]));

describe('the gold files', () => {
    test('both load, with row numbers unique across them', () => {
        expect(loadGold()).toHaveLength(202);
        expect(loadHeard()).toHaveLength(151);
        const rows = loadKnownBy().map(r => r.row);
        expect(rows).toHaveLength(353);
        expect(new Set(rows).size).toBe(353);
    });

    test('every known_by, hydrophones and own_position is an allowed value', () => {
        for (const r of loadKnownBy()) {
            expect(KNOWN_BY, `row ${r.row}`).toContain(r.known_by);
            expect(typeof r.own_position, `row ${r.row}`).toBe('boolean');
            for (const h of r.hydrophones) {
                expect(slugs.has(h) || (h.startsWith('other:') && h.length > 6), `row ${r.row}: ${h}`).toBe(true);
            }
        }
    });

    test('a hydrophone that is one of Orcasound\'s is written as its slug', () => {
        for (const r of loadKnownBy()) for (const h of r.hydrophones) {
            if (h.startsWith('other:')) expect(slugs.has(h.slice(6).toLowerCase().replace(/ /g, '-')), `row ${r.row}: ${h}`).toBe(false);
        }
    });

    test('an unclear row names no hydrophone and says why', () => {
        for (const r of loadHeard()) if (r.known_by === 'unclear') {
            expect(r.hydrophones, `row ${r.row}`).toEqual([]);
            expect(r.notes, `row ${r.row}`).toBeTruthy();
        }
    });
});

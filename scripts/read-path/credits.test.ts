import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { countCredits, nameKey, type Corrections } from './credits.ts';

const none: Corrections = {spellings: {}, notPeople: []};
const times = (name: string | null, n: number) => Array<string | null>(n).fill(name);

describe('countCredits', () => {
    it('lists the people at the threshold or above, alphabetically, and counts the rest', () => {
        expect(countCredits([...times('Zed', 3), ...times('Amy', 2), ...times('Bo', 1), null, '  '], none, 2))
            .toEqual({listed: ['Amy', 'Zed'], others: 1});
    });

    it('takes names that differ in letter case or spacing as one, written the usual way', () => {
        expect(countCredits([...times('Nikol Damato', 2), 'NIkol  Damato', ' Nikol Damato '], none, 4))
            .toEqual({listed: ['Nikol Damato'], others: 0});
    });

    it('adds another spelling to its person, shown as the correction says', () => {
        const corrections = {spellings: {'bart roulon': 'Bart Rulon'}, notPeople: []};
        expect(countCredits(['Bart Roulon', 'BART ROULON', 'Bart Rulon'], corrections, 3))
            .toEqual({listed: ['Bart Rulon'], others: 0});
        // even when no report spells it correctly
        expect(countCredits(times('Bart Roulon', 2), corrections, 2).listed).toEqual(['Bart Rulon']);
    });

    it('leaves out a credit that is not a person, from the list and from the rest', () => {
        const corrections = {spellings: {}, notPeople: ['WSF']};
        expect(countCredits([...times('wsf', 5), 'WSF', 'Ann'], corrections, 2)).toEqual({listed: [], others: 1});
    });
});

describe('data/credit-corrections.json', () => {
    const file = JSON.parse(readFileSync(new URL('../../data/credit-corrections.json', import.meta.url), 'utf8')) as Corrections;

    it('corrects each spelling once, to a name it does not correct again', () => {
        const from = Object.keys(file.spellings).map(nameKey);
        expect(new Set(from).size).toBe(from.length);
        for (const to of Object.values(file.spellings)) {
            expect(from).not.toContain(nameKey(to));
            expect(file.notPeople.map(nameKey)).not.toContain(nameKey(to));
        }
    });
});

import { readFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';

import { parseDetectionsPage } from './orcasound-detections.ts';

/**
 * Six detections orcasite's /changes returned on 2026-12-03, from 2026-12-02 and 03: two
 * listeners', two of OrcaHello's and two hidden ones as tombstones
 * (fixtures/orcasound-detection-changes.json).
 */
const raw = JSON.parse(readFileSync(path.join(import.meta.dirname, 'fixtures', 'orcasound-detection-changes.json'), 'utf8'));
const copy = () => JSON.parse(JSON.stringify(raw));

describe('parseDetectionsPage', () => {
    it('reads every detection and its feed', () => {
        const result = parseDetectionsPage(raw);
        if (!result.ok) throw new Error(result.error);
        expect(result.detections).toHaveLength(6);
        expect(result.next).toBeNull();
        expect(result.feeds).toHaveLength(3);
        expect(result.detections[0]!.updatedAt).toBe('2026-12-02T00:34:30.450581Z');
    });

    it("keeps a machine detection's idempotency key as OrcaHello's id, and a listener's as none", () => {
        const result = parseDetectionsPage(raw);
        if (!result.ok) throw new Error(result.error);
        expect(result.detections.filter(d => d.source === 'machine').map(d => d.orcahelloId))
            .toEqual(['d1c357d4-0e0e-456c-bddd-4608c9a37698', '1ce6a5e4-ffc8-40f1-97f8-e08d1acd08ba']);
        expect(result.detections.filter(d => d.source === 'human').map(d => d.orcahelloId)).toEqual([null, null]);
    });

    it('keeps every category and the visible flag, which the derivation reads', () => {
        const result = parseDetectionsPage(raw);
        if (!result.ok) throw new Error(result.error);
        expect(result.detections.map(d => [d.category, d.visible]))
            .toEqual([['whale', true], ['whale', true], ['whale', true], ['other', true], [null, false], [null, false]]);
    });

    it('keeps a hidden detection as its tombstone: where and when, and nothing of what it was', () => {
        const result = parseDetectionsPage(raw);
        if (!result.ok) throw new Error(result.error);
        expect(result.detections[4]).toEqual({
            id: 'det_0357p7pGRV3JtmGiCTPF5a', feedId: 'feed_02u8r4ELz2xkCjPTc4yLWE', timestamp: '2026-12-02T17:36:32.000000Z',
            updatedAt: '2026-12-03T06:24:52.346020Z', source: null, category: null, listenerCount: null, visible: false,
            orcahelloId: null, candidateId: null,
        });
    });

    it('fails the page on a visible detection that came without its source, rather than taking it for a tombstone', () => {
        const page = copy();
        delete page.data[0].attributes.source;
        expect(parseDetectionsPage(page).ok).toBe(false);
        const tombstone = copy();
        tombstone.data[4].attributes.visible = true;
        expect(parseDetectionsPage(tombstone).ok).toBe(false);
        // a hidden detection that has its source is a shown one, and a bad category fails it
        const hiddenBad = copy();
        Object.assign(hiddenBad.data[0].attributes, { visible: false, category: 'dolphin' });
        expect(parseDetectionsPage(hiddenBad).ok).toBe(false);
    });

    it('carries neither a description nor a source address, whatever the page says', () => {
        const withExtras = copy();
        withExtras.data[0].attributes.description = 'a listener wrote this';
        withExtras.data[0].attributes.source_ip = '192.0.2.1';
        const result = parseDetectionsPage(withExtras);
        if (!result.ok) throw new Error(result.error);
        expect(JSON.stringify(result.detections)).not.toMatch(/listener wrote|192\.0\.2\.1|description|source_ip/);
    });

    it('fails the whole page on a detection it cannot account for', () => {
        const noFeed = copy();
        noFeed.included = [];
        expect(parseDetectionsPage(noFeed)).toMatchObject({ ok: false, error: expect.stringMatching(/is not in included/) });
        const badCategory = copy();
        badCategory.data[0].attributes.category = 'dolphin';
        expect(parseDetectionsPage(badCategory).ok).toBe(false);
        const badId = copy();
        badId.data[0].id = 'bout_nope';
        expect(parseDetectionsPage(badId).ok).toBe(false);
        const noUpdatedAt = copy();
        delete noUpdatedAt.data[0].attributes.updated_at;
        expect(parseDetectionsPage(noUpdatedAt).ok).toBe(false);
        // a time that would not compare as text does as a time
        const shortUpdatedAt = copy();
        shortUpdatedAt.data[0].attributes.updated_at = '2026-12-02T00:34:30Z';
        expect(parseDetectionsPage(shortUpdatedAt).ok).toBe(false);
    });
});

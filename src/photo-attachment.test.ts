// @vitest-environment jsdom
import { describe, expect, test } from 'vitest';

import { readExif } from './photo-attachment.ts';

/** A 1×1 PNG with no metadata, as a screenshot tool might write it. */
const PNG = Uint8Array.from(atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC'), (c) => c.charCodeAt(0));

describe('readExif (salish-4ulc)', () => {
  test('a PNG with no metadata has no date or position', async () => {
    expect(await readExif(new File([PNG], 'shot.png', {type: 'image/png'}))).toEqual({coordinates: undefined, date: undefined, time: undefined});
  });

  test('a file that is not an image has none either, rather than throwing', async () => {
    expect(await readExif(new File(['hello'], 'notes.txt', {type: 'text/plain'}))).toEqual({coordinates: undefined, date: undefined, time: undefined});
  });
});

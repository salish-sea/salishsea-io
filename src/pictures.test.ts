import { expect, test } from 'vitest';
import { oncePerPicture } from './pictures.ts';

test('keeps the first of each address, and every photo without one', () => {
  const photos = [{n: 1, src: 'a'}, {n: 2, src: null}, {n: 3, src: ''}, {n: 4, src: 'a'}, {n: 5, src: null}, {n: 6, src: ''}, {n: 7, src: 'b'}];
  expect(oncePerPicture(photos, p => p.src).map(p => p.n)).toEqual([1, 2, 3, 5, 6, 7]);
});

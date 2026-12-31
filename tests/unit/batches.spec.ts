import { test, expect } from '@playwright/test';
import { batches } from '../../packages/jankless/src/batches.js';

test('batches: everything in order, and no group over the limit', () => {
  const images = ['aaaa', 'bbb', 'ccc', 'dddddd', 'e'];
  expect(batches(images, 7)).toEqual([
    { from: 0, images: ['aaaa', 'bbb'] },
    { from: 2, images: ['ccc'] },
    { from: 3, images: ['dddddd', 'e'] },
  ]);
});

test('batches: an image over the limit goes on its own', () => {
  expect(batches(['a', 'bbbbbbbbb', 'c'], 3).map((b) => b.images)).toEqual([['a'], ['bbbbbbbbb'], ['c']]);
});

test('batches: no images, no groups', () => {
  expect(batches([])).toEqual([]);
});

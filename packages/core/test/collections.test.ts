import { describe, expect, it } from 'vitest';
import { zip3 } from '../src/collections.js';
import { DecodeError } from '../src/errors.js';

describe('zip3', () => {
  it('pairs items by position', () => {
    expect(zip3([1, 2], ['a', 'b'], [true, false])).toEqual([
      [1, 'a', true],
      [2, 'b', false],
    ]);
  });

  it('accepts empty lists', () => {
    expect(zip3([], [], [])).toEqual([]);
  });

  it('refuses lists of different lengths in any position', () => {
    expect(() => zip3([1], [], [])).toThrow(DecodeError);
    expect(() => zip3([], [1], [])).toThrow(DecodeError);
    expect(() => zip3([1, 2], [1, 2], [1])).toThrow(/same length, got 2, 2 and 1/);
  });
});

import { describe, expect, it } from 'vitest';
import { formatAge, formatPrice } from '../src/format.js';

describe('formatPrice', () => {
  it('formats exact decimals without floats', () => {
    expect(formatPrice('25130000000000', 14)).toBe('0.2513');
    expect(formatPrice('4633999326850170008', 14)).toBe('46339.99326850170008');
    expect(formatPrice('100000000', 8)).toBe('1');
    expect(formatPrice('1', 8)).toBe('0.00000001');
    expect(formatPrice('0', 14)).toBe('0');
    expect(formatPrice('-150', 2)).toBe('-1.5');
    expect(formatPrice('42', 0)).toBe('42');
  });

  it('truncates to a maximum number of fraction digits', () => {
    expect(formatPrice('11959939728965', 14, 6)).toBe('0.119599');
    expect(formatPrice('100000000000000', 14, 6)).toBe('1');
  });

  it('handles values beyond double precision', () => {
    expect(formatPrice('170141183460469231731687303715884105727', 18)).toBe(
      '170141183460469231731.687303715884105727',
    );
  });
});

describe('formatAge', () => {
  it('formats seconds, minutes, hours and days', () => {
    expect(formatAge(0)).toBe('0s');
    expect(formatAge(59)).toBe('59s');
    expect(formatAge(125)).toBe('2m 5s');
    expect(formatAge(7200)).toBe('2h 0m');
    expect(formatAge(90061)).toBe('1d 1h');
    expect(formatAge(-5)).toBe('-5s');
  });
});

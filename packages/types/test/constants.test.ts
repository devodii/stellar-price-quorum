import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as constants from '../src/constants.js';

const rust = readFileSync(new URL('../../../crates/types/src/lib.rs', import.meta.url), 'utf8');

const rustConstants = [...rust.matchAll(/pub const (\w+): [^=]+ = (.+);/g)].map(
  ([, name, value]) => [name!, value!] as const,
);

describe('shared constants', () => {
  it('finds the Rust constants', () => expect(rustConstants.length).toBeGreaterThan(10));

  it.each(rustConstants)('%s is the same in TypeScript and Rust', (name, value) => {
    const ts: unknown = (constants as Record<string, unknown>)[name];
    if (value.includes('::')) return expect(ts).toBe('median');
    expect(ts).toBe(value.startsWith('"') ? JSON.parse(value) : Number(value));
  });
});

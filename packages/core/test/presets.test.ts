import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { renderPresets } from '../src/presets.js';
import { loadRegistry } from '../src/registry.js';

describe('presets', () => {
  it('matches the committed testkit presets byte for byte', () => {
    const path = fileURLToPath(new URL('../../../crates/testkit/presets.json', import.meta.url));
    expect(renderPresets(loadRegistry())).toBe(readFileSync(path, 'utf8'));
  });
});

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  FUTURE_TOLERANCE,
  MAX_SOURCES,
  zFeedsRegistry,
  zPolicy,
  zQuorumConfig,
  zRouterAssetConfig,
  zStatus,
  zVector,
} from '../src/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('generated schemas accept the committed data files', () => {
  it('the oracle registry', () => {
    expect(() => zFeedsRegistry.parse(parse(read('packages/core/registry/feeds.yaml')))).not.toThrow();
  });

  it('every vector in fixtures/vectors.json', () => {
    const vectors = JSON.parse(read('fixtures/vectors.json')) as unknown[];
    expect(vectors.length).toBeGreaterThanOrEqual(12);
    for (const v of vectors) expect(() => zVector.parse(v)).not.toThrow();
  });

  it('examples/quorum.yaml when present', () => {
    let text: string;
    try {
      text = read('examples/quorum.yaml');
    } catch {
      return;
    }
    expect(() => zQuorumConfig.parse(parse(text))).not.toThrow();
  });
});

describe('generated schemas reject bad input', () => {
  it('a registry without assets is rejected', () => {
    expect(() => zFeedsRegistry.parse({ version: 1, updated: 'x', oracles: {} })).toThrow();
  });

  it('enums match the contract names', () => {
    expect(zStatus.options).toEqual(['ok', 'stale', 'missing', 'non_positive', 'future', 'failed']);
    expect(zPolicy.options).toEqual(['median', 'first_healthy']);
  });

  it('router asset config enforces ranges', () => {
    const good = {
      sources: [{ oracle: 'C' + 'A'.repeat(55), asset: { other: 'XLM' }, decimals: 14 }],
      min_sources: 1,
      max_age: 300,
      max_deviation_bps: 100,
      policy: 'median',
    };
    expect(() => zRouterAssetConfig.parse(good)).not.toThrow();
    expect(() => zRouterAssetConfig.parse({ ...good, max_deviation_bps: 10001 })).toThrow();
    expect(() => zRouterAssetConfig.parse({ ...good, min_sources: 0 })).toThrow();
    expect(() => zRouterAssetConfig.parse({ ...good, sources: [] })).toThrow();
  });
});

describe('constants', () => {
  it('match the values the contracts are built with', () => {
    expect([MAX_SOURCES, FUTURE_TOLERANCE, DEFAULT_MAX_AGE, DEFAULT_MAX_DEVIATION_BPS]).toEqual([5, 60, 600, 100]);
  });
});

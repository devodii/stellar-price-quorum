import { DEFAULT_MAX_AGE, Flag, Network, Outcome, Policy, Status } from '@stellar-price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  assemble,
  check,
  collectFlags,
  defaultTarget,
  INFORMATIONAL_FLAGS,
  targetFromAsset,
  toRawReading,
  type CheckTarget,
} from '../src/check.js';
import { ConfigError } from '../src/errors.js';
import * as oracle from '../src/oracle.js';
import type { Sep40Reading } from '../src/oracle.js';
import { loadRegistry } from '../src/registry.js';
import * as rpc from '../src/rpc.js';
import { fakeContext, ORACLE } from './support.js';

const now = 10_000;
const key = { other: 'XLM' };

const target = (over: Partial<CheckTarget> = {}): CheckTarget => ({
  symbol: 'XLM',
  network: Network.MAINNET,
  outDecimals: 14,
  rules: { policy: Policy.MEDIAN, min_sources: 2, max_age: 600, max_deviation_bps: 100 },
  sources: ['a', 'b', 'c'].map((label) => ({ label, oracleId: label, address: ORACLE, key })),
  ...over,
});

const reading = (over: Partial<Sep40Reading> = {}): Sep40Reading => ({
  meta: { decimals: 14, resolution: 300, base: { other: 'USD' } },
  last: { price: '25130000000000', timestamp: now - 10 },
  priceFailed: false,
  errors: [],
  ...over,
});

const meta = (decimals: number, resolution = 300) => ({
  decimals,
  resolution,
  base: { other: 'USD' },
});

afterEach(() => vi.restoreAllMocks());

describe('toRawReading', () => {
  it('passes a price through with its decimals', () => {
    expect(toRawReading(reading())).toEqual({
      decimals: 14,
      price: '25130000000000',
      timestamp: now - 10,
    });
  });

  it('marks a trapped price call or unreadable metadata as broken', () => {
    expect(toRawReading(reading({ priceFailed: true, last: null }))).toMatchObject({
      state: 'broken',
    });
    expect(toRawReading(reading({ meta: null }))).toMatchObject({ state: 'broken' });
  });

  it('marks an oracle without a price as missing', () => {
    expect(toRawReading(reading({ last: null }))).toMatchObject({ state: 'missing', decimals: 14 });
  });
});

describe('assemble', () => {
  it('reports consensus and only informational flags when sources agree', () => {
    const result = assemble(
      target(),
      [
        reading(),
        reading({ meta: meta(8, 43200), last: { price: '25140000', timestamp: now - 10 } }),
        reading({ meta: meta(18), last: { price: '251200000000000000', timestamp: now - 10 } }),
      ],
      now,
    );
    expect(result.consensus).toEqual({ price: '25130000000000', timestamp: now - 10 });
    expect(result.flags.sort()).toEqual([Flag.DECIMALS_DIFFER, Flag.RESOLUTION_DIFFERS]);
    expect(result.flags.every((flag) => INFORMATIONAL_FLAGS.has(flag))).toBe(true);
    expect(result.healthy).toBe(3);
    expect(result.spread_bps).toBe('7');
    expect(result.outcome).toBe(Outcome.OK);
  });

  it('flags a stale source and still reaches consensus with two healthy', () => {
    const stale = reading({ last: { price: '25130000000000', timestamp: now - 7200 } });
    const result = assemble(target(), [reading(), reading(), stale], now);
    expect(result.consensus).not.toBeNull();
    expect(result.flags).toEqual([Flag.STALE]);
    expect(result.readings[2]).toMatchObject({ status: Status.STALE, age: 7200, price: '0' });
  });

  it('flags divergence and returns no consensus', () => {
    const high = reading({ last: { price: '26400000000000', timestamp: now - 10 } });
    const result = assemble(target(), [reading(), high, reading()], now);
    expect(result.consensus).toBeNull();
    expect(result.outcome).toBe(Outcome.DIVERGED);
    expect(result.flags).toContain(Flag.DIVERGED);
    expect(result.spread_bps).toBe('505');
  });

  it('flags failed, missing and insufficient readings', () => {
    const result = assemble(
      target(),
      [
        reading({ last: null, priceFailed: true, errors: ['lastprice: boom'] }),
        reading({ last: null }),
        reading(),
      ],
      now,
    );
    expect(result.readings.map((r) => r.status)).toEqual([
      Status.FAILED,
      Status.MISSING,
      Status.OK,
    ]);
    expect(result.flags.sort()).toEqual(
      [Flag.FAILED, Flag.INSUFFICIENT_SOURCES, Flag.MISSING].sort(),
    );
    expect(result.readings[0]?.errors).toEqual(['lastprice: boom']);
    expect(result.consensus).toBeNull();
  });

  it('flags non positive and future readings', () => {
    const zero = reading({ last: { price: '0', timestamp: now } });
    const future = reading({ last: { price: '1', timestamp: now + 500 } });
    const result = assemble(
      target({ rules: { ...target().rules, min_sources: 1 } }),
      [zero, future, reading()],
      now,
    );
    expect(result.readings.map((r) => r.status)).toEqual([
      Status.NON_POSITIVE,
      Status.FUTURE,
      Status.OK,
    ]);
  });

  it('notes a single configured source', () => {
    const single = target({
      rules: { ...target().rules, min_sources: 1 },
      sources: target().sources.slice(0, 1),
    });
    const result = assemble(single, [reading()], now);
    expect(result.flags).toEqual([Flag.SINGLE_SOURCE]);
    expect(result.consensus).not.toBeNull();
  });

  it('echoes the rules and the clock it judged with', () => {
    const result = assemble(target(), [reading(), reading(), reading()], now);
    expect(result).toMatchObject({
      asset: 'XLM',
      network: Network.MAINNET,
      now,
      outDecimals: 14,
      rules: target().rules,
    });
  });

  it('serialises to plain JSON', () => {
    const result = assemble(target(), [reading(), reading(), reading()], now);
    expect(() => JSON.stringify(result)).not.toThrow();
  });
});

describe('collectFlags', () => {
  it('ignores missing metadata when comparing decimals', () => {
    const readings = assemble(
      target(),
      [reading(), reading({ meta: null }), reading()],
      now,
    ).readings;
    expect(collectFlags(readings, Outcome.OK, 3)).not.toContain(Flag.DECIMALS_DIFFER);
  });
});

describe('targets', () => {
  const registry = loadRegistry();

  it('builds a default target from every USD oracle serving the asset', () => {
    const built = defaultTarget(registry, 'XLM', Network.MAINNET);
    expect(built.sources.map((s) => s.label)).toEqual(['reflector-cex', 'redstone']);
    expect(built.rules).toEqual({
      policy: Policy.MEDIAN,
      min_sources: 2,
      max_age: DEFAULT_MAX_AGE,
      max_deviation_bps: 100,
    });
    expect(built.outDecimals).toBe(14);
  });

  it('needs only one source when only one oracle serves the asset', () => {
    expect(defaultTarget(registry, 'BTC', Network.MAINNET).rules.min_sources).toBe(1);
  });

  it('refuses an asset no verified oracle serves', () => {
    expect(() => defaultTarget(registry, 'DOGE', Network.MAINNET)).toThrow(ConfigError);
  });

  it('builds a target from a resolved asset', () => {
    const asset = {
      symbol: 'XLM',
      routerKey: key,
      rules: target().rules,
      sources: target().sources,
    };
    expect(targetFromAsset(asset, Network.TESTNET, 8)).toEqual({
      ...target(),
      network: Network.TESTNET,
      outDecimals: 8,
    });
  });
});

describe('check', () => {
  it('reads every source at the ledger clock and evaluates them', async () => {
    vi.spyOn(rpc, 'latestLedgerTime').mockResolvedValue(now);
    const read = vi.spyOn(oracle, 'readSep40').mockResolvedValue(reading());
    const result = await check(target(), fakeContext({}));
    expect(read).toHaveBeenCalledTimes(3);
    expect(result.consensus?.price).toBe('25130000000000');
    expect(result.now).toBe(now);
  });
});

import { Status } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import { expectDiverged, expectHealthy, expectStale } from '../../src/commands/demo/steps.js';
import type { Observation } from '../../src/commands/demo/report.js';
import { ORACLE } from '../support.js';

const reading = (status: Status) => ({ oracle: ORACLE, status, price: '1', timestamp: 1 });
const priced = { price: '1', timestamp: 1 };

const observation = (over: Partial<Observation>): Observation => ({
  readings: [reading(Status.OK), reading(Status.OK), reading(Status.OK)],
  last: priced,
  value: { ok: true, value: '5' },
  ...over,
});

describe('expectations of each demo stage', () => {
  it('accepts three healthy sources with a price and rejects a missing price', () => {
    expect(() => expectHealthy(observation({}))).not.toThrow();
    expect(() => expectHealthy(observation({ last: null }))).toThrow(/healthy sources/);
    expect(() =>
      expectHealthy(observation({ value: { ok: false, error: 'PriceUnavailable' } })),
    ).toThrow();
  });

  it('accepts a stale first source that still yields a price', () => {
    const stale = observation({
      readings: [reading(Status.STALE), reading(Status.OK), reading(Status.OK)],
    });
    expect(() => expectStale(stale)).not.toThrow();
    expect(() => expectStale(observation({}))).toThrow(/stale/);
    expect(() =>
      expectStale({ ...stale, value: { ok: false, error: 'PriceUnavailable' } }),
    ).toThrow();
  });

  it('accepts a router that withholds the price and rejects one that still serves it', () => {
    const none = observation({ last: null, value: { ok: false, error: 'PriceUnavailable' } });
    expect(() => expectDiverged(none)).not.toThrow();
    expect(() => expectDiverged(observation({}))).toThrow(/return None/);
  });
});

import { Status } from '@price-quorum/types';
import { describe, expect, it } from 'vitest';
import {
  observationLines,
  priceBookLine,
  receiptLink,
  summaryLines,
  type Observation,
} from '../../src/commands/demo/report.js';
import { ORACLE } from '../support.js';

const reading = (status: Status, price: string) => ({
  oracle: ORACLE,
  status,
  price,
  timestamp: 99_950,
});

describe('receipts', () => {
  it('links contracts and transactions on the testnet explorer', () => {
    expect(receiptLink({ what: 'router', kind: 'contract', id: 'CABC' })).toBe(
      'https://stellar.expert/explorer/testnet/contract/CABC',
    );
    expect(receiptLink({ what: 'seed', kind: 'tx', id: 'abc' })).toBe(
      'https://stellar.expert/explorer/testnet/tx/abc',
    );
  });

  it('lines the summary up in columns', () => {
    const lines = summaryLines([{ what: 'router', kind: 'contract', id: 'CABC' }]);
    expect(lines[0]).toBe('  what    id    link');
    expect(lines[1]).toBe('  router  CABC  https://stellar.expert/explorer/testnet/contract/CABC');
  });
});

describe('observationLines', () => {
  const healthy: Observation = {
    readings: [reading(Status.OK, '11980677016756'), reading(Status.STALE, '0')],
    last: { price: '11977032508378', timestamp: 99_950 },
    value: { ok: true, value: '119770325' },
  };

  it('shows the sources, the router price and the consumer value', () => {
    expect(observationLines(healthy, ['mock-a', 'mock-b'], 14, 100_000)).toEqual([
      'source  status  price       age',
      'mock-a  ok      0.11980677  50s',
      'mock-b  stale   -           50s',
      'router lastprice: 0.11977032 USD',
      'consumer value of 100 XLM: 11.9770325 USD',
    ]);
  });

  it('shows the contract error when the router has no price', () => {
    const none: Observation = {
      ...healthy,
      last: null,
      value: { ok: false, error: 'PriceUnavailable' },
    };
    const lines = observationLines(none, ['a', 'b'], 14, 100_000);
    expect(lines.slice(-2)).toEqual([
      'router lastprice: None',
      'consumer value of 100 XLM: error PriceUnavailable',
    ]);
  });
});

describe('priceBookLine', () => {
  it('formats every price with the mock decimals', () => {
    expect(priceBookLine('mock-b', 8, { XLM: '11973388', USDC: '99986441' })).toBe(
      'mock-b  XLM 0.11973388  USDC 0.99986441',
    );
  });
});

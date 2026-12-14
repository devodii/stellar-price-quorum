import { Address, xdr } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SimulationError } from '@price-quorum/core';
import * as core from '@price-quorum/core';
import {
  consumerErrorName,
  findDivergedEvent,
  isDivergedEvent,
  readConsumerValue,
} from '../../src/commands/demo/chain.js';
import { ORACLE } from '../support.js';

afterEach(() => vi.restoreAllMocks());

const ctx = (getEvents: unknown) => ({ server: { getEvents } }) as unknown as core.RpcContext;

describe('consumerErrorName', () => {
  it('names the consumer contract errors', () => {
    expect(consumerErrorName('HostError: Error(Contract, #1)')).toBe('PriceUnavailable');
  });

  it('returns null for other errors and unknown codes', () => {
    expect(consumerErrorName('HostError: Error(Auth, InvalidAction)')).toBeNull();
    expect(consumerErrorName('Error(Contract, #99)')).toBeNull();
  });
});

describe('readConsumerValue', () => {
  const read = () => readConsumerValue({} as core.RpcContext, ORACLE, { other: 'XLM' }, 10n);

  it('returns the value the consumer computed', async () => {
    vi.spyOn(core, 'simulateRead').mockResolvedValue(119770325n);
    await expect(read()).resolves.toEqual({ ok: true, value: '119770325' });
  });

  it('turns PriceUnavailable into a result and rethrows anything else', async () => {
    const spy = vi
      .spyOn(core, 'simulateRead')
      .mockRejectedValue(new SimulationError('Error(Contract, #1)'));
    await expect(read()).resolves.toEqual({ ok: false, error: 'PriceUnavailable' });
    spy.mockRejectedValue(new SimulationError('Error(WasmVm, InvalidAction)'));
    await expect(read()).rejects.toThrow(SimulationError);
    spy.mockRejectedValue(new Error('network'));
    await expect(read()).rejects.toThrow('network');
  });
});

describe('diverged events', () => {
  const topic = (name: string) => xdr.ScVal.scvSymbol(name);

  it('recognises the router event by its first two topics', () => {
    expect(isDivergedEvent(['quorum', 'diverged', ['Other', 'XLM']])).toBe(true);
    expect(isDivergedEvent(['quorum', 'insuff'])).toBe(false);
    expect(isDivergedEvent([])).toBe(false);
  });

  it('finds the event among the router events of a ledger', async () => {
    const getEvents = vi.fn(async () => ({
      events: [{ topic: [topic('quorum'), topic('diverged'), new Address(ORACLE).toScVal()] }],
    }));
    await expect(findDivergedEvent(ctx(getEvents), ORACLE, 7)).resolves.toBe(true);
    expect(getEvents).toHaveBeenCalledWith(expect.objectContaining({ startLedger: 7 }));
  });

  it('reports no event when none match', async () => {
    const getEvents = vi.fn(async () => ({
      events: [{ topic: [topic('quorum'), topic('insuff')] }],
    }));
    await expect(findDivergedEvent(ctx(getEvents), ORACLE, 7)).resolves.toBe(false);
  });
});

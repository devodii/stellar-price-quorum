import { scValToNative } from '@stellar/stellar-sdk';
import {
  keyToScVal,
  scvI128,
  simulateRead,
  SimulationError,
  type ConcreteKey,
  type RpcContext,
} from '@stellar-price-quorum/core';
import { EVENT_DIVERGED, EVENT_NAMESPACE } from '@stellar-price-quorum/types';
import type { ConsumerValue } from './report.js';

const CONSUMER_ERRORS: Record<number, string> = { 1: 'PriceUnavailable' };
const CONTRACT_ERROR = /Error\(Contract, #(\d+)\)/;
const EVENT_PAGE_SIZE = 20;

export function consumerErrorName(message: string): string | null {
  const code = CONTRACT_ERROR.exec(message)?.[1];
  return code === undefined ? null : (CONSUMER_ERRORS[Number(code)] ?? null);
}

export async function readConsumerValue(
  ctx: RpcContext,
  consumer: string,
  key: ConcreteKey,
  amount: bigint,
): Promise<ConsumerValue> {
  try {
    const value = await simulateRead(ctx, consumer, 'value', [keyToScVal(key), scvI128(amount)]);
    return { ok: true, value: String(value) };
  } catch (error) {
    const name = error instanceof SimulationError ? consumerErrorName(error.message) : null;
    if (name === null) throw error;
    return { ok: false, error: name };
  }
}

export function isDivergedEvent(topics: unknown[]): boolean {
  return topics[0] === EVENT_NAMESPACE && topics[1] === EVENT_DIVERGED;
}

export async function findDivergedEvent(
  ctx: RpcContext,
  router: string,
  ledger: number,
): Promise<boolean> {
  const { events } = await ctx.server.getEvents({
    startLedger: ledger,
    filters: [{ type: 'contract', contractIds: [router] }],
    limit: EVENT_PAGE_SIZE,
  });
  return events.some((event) => isDivergedEvent(event.topic.map((topic) => scValToNative(topic))));
}

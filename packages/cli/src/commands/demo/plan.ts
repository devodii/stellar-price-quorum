import { normalize } from '@stellar-price-quorum/core';
import { SnapshotNetwork, type Int128String, type Snapshot } from '@stellar-price-quorum/types';
import { CliError } from '../../errors.js';

export const ASSETS = ['XLM', 'USDC'] as const;
export const OBSERVED_ASSET = 'XLM';
export const STALE_SECONDS = 7200;
export const SKEW_PERCENT = 5n;
export const CONSUMER_DECIMALS = 7;
export const CONSUMER_AMOUNT = 100n * 10n ** BigInt(CONSUMER_DECIMALS);

const FALLBACK_FEED = 'reflector';

export interface MockPlan {
  label: string;
  decimals: number;
  feed: string;
}

export const MOCKS: readonly MockPlan[] = [
  { label: 'mock-a', decimals: 14, feed: 'reflector' },
  { label: 'mock-b', decimals: 8, feed: 'redstone' },
  { label: 'mock-c', decimals: 18, feed: 'reflector' },
];

export type PriceBook = Record<string, Int128String>;

export function priceOf(book: PriceBook, symbol: string): Int128String {
  const price = book[symbol];
  if (price === undefined) throw new CliError(`no ${symbol} price was seeded`);
  return price;
}

export function seedPrices(snapshot: Snapshot, plan: MockPlan): PriceBook {
  const feed = snapshot.oracles[plan.feed] ?? snapshot.oracles[FALLBACK_FEED];
  if (!feed) throw new CliError(`the snapshot has no ${plan.feed} or ${FALLBACK_FEED} oracle`);
  const book: PriceBook = {};
  for (const symbol of ASSETS) {
    const record = feed.prices[symbol]?.at(-1);
    if (!record) throw new CliError(`the snapshot has no ${symbol} price for ${plan.feed}`);
    const scaled = normalize({ price: record.price, from: feed.decimals, to: plan.decimals }).price;
    if (scaled === null || BigInt(scaled) <= 0n) {
      throw new CliError(`cannot scale ${symbol} to ${plan.decimals} decimals`);
    }
    book[symbol] = scaled;
  }
  return book;
}

export function snapshotOrigin(snapshot: Snapshot): string {
  return snapshot.network === SnapshotNetwork.SAMPLE
    ? 'sample values, not captured prices'
    : `captured from ${snapshot.network} at ${snapshot.captured_at}`;
}

export function skewedPrice(price: Int128String, percent: bigint): Int128String {
  return ((BigInt(price) * (100n + percent)) / 100n).toString();
}

import { formatPrice } from '@stellar-price-quorum/core';
import type { PricePoint, SourceReading } from '@stellar-price-quorum/types';
import { statusRows, table } from '../../render.js';
import { CONSUMER_AMOUNT, CONSUMER_DECIMALS, OBSERVED_ASSET } from './plan.js';

const EXPLORER = 'https://stellar.expert/explorer/testnet';
const DISPLAY_DIGITS = 8;

export interface Receipt {
  what: string;
  kind: 'contract' | 'tx';
  id: string;
}

export type ConsumerValue = { ok: true; value: string } | { ok: false; error: string };

export interface Observation {
  readings: SourceReading[];
  last: PricePoint | null;
  value: ConsumerValue;
}

export function receiptLink(receipt: Receipt): string {
  return `${EXPLORER}/${receipt.kind}/${receipt.id}`;
}

export function summaryLines(receipts: Receipt[]): string[] {
  const rows = [['what', 'id', 'link'], ...receipts.map((r) => [r.what, r.id, receiptLink(r)])];
  return table(rows).map((line) => `  ${line}`);
}

export function observationLines(
  observation: Observation,
  labels: string[],
  routerDecimals: number,
  now: number,
): string[] {
  const { readings, last, value } = observation;
  const price = last ? `${formatPrice(last.price, routerDecimals, DISPLAY_DIGITS)} USD` : 'None';
  const valued = value.ok
    ? `${formatPrice(value.value, CONSUMER_DECIMALS)} USD`
    : `error ${value.error}`;
  return [
    ...table(statusRows(readings, labels, routerDecimals, now)),
    `router lastprice: ${price}`,
    `consumer value of ${CONSUMER_AMOUNT / 10n ** BigInt(CONSUMER_DECIMALS)} ${OBSERVED_ASSET}: ${valued}`,
  ];
}

export function priceBookLine(
  label: string,
  decimals: number,
  book: Record<string, string>,
): string {
  const prices = Object.entries(book).map(
    ([symbol, price]) => `${symbol} ${formatPrice(price, decimals, DISPLAY_DIGITS)}`,
  );
  return `${label}  ${prices.join('  ')}`;
}

import {
  Account,
  Contract,
  Keypair,
  Networks,
  rpc,
  scValToNative,
  TransactionBuilder,
  xdr,
} from '@stellar/stellar-sdk';
import type { Network } from './schema.js';

export const DEFAULT_RPC: Record<Network, string> = {
  testnet: 'https://soroban-testnet.stellar.org',
  mainnet: 'https://mainnet.sorobanrpc.com',
};

export const PASSPHRASE: Record<Network, string> = {
  testnet: Networks.TESTNET,
  mainnet: Networks.PUBLIC,
};

export const FRIENDBOT_URL = 'https://friendbot.stellar.org';

export interface RpcContext {
  server: rpc.Server;
  network: Network;
  url: string;
  passphrase: string;
  sourceAccount: string;
}

export class SimulationError extends Error {}
export class NetworkError extends Error {}

export interface RpcOptions {
  url?: string;
  sourceAccount?: string;
}

export function getServer(network: Network, options: RpcOptions = {}): RpcContext {
  const url = options.url ?? process.env['QUORUM_RPC_URL'] ?? DEFAULT_RPC[network];
  const sourceAccount =
    options.sourceAccount ?? process.env['QUORUM_SOURCE_ACCOUNT'] ?? Keypair.random().publicKey();
  return {
    server: new rpc.Server(url, { allowHttp: url.startsWith('http://') }),
    network,
    url,
    passphrase: PASSPHRASE[network],
    sourceAccount,
  };
}

export const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withRetry<T>(
  fn: () => Promise<T>,
  {
    attempts = 3,
    baseDelayMs = 500,
    isRetryable = (e: unknown) => !(e instanceof SimulationError),
  } = {},
): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (error) {
      last = error;
      if (!isRetryable(error) || i === attempts - 1) break;
      await sleep(baseDelayMs * 2 ** i);
    }
  }
  throw last;
}

export async function simulateRead(
  ctx: RpcContext,
  contractId: string,
  fn: string,
  args: xdr.ScVal[] = [],
): Promise<unknown> {
  const response = await withRetry(async () => {
    const account = new Account(ctx.sourceAccount, '0');
    const tx = new TransactionBuilder(account, { fee: '100', networkPassphrase: ctx.passphrase })
      .addOperation(new Contract(contractId).call(fn, ...args))
      .setTimeout(30)
      .build();
    try {
      return await ctx.server.simulateTransaction(tx);
    } catch (error) {
      throw new NetworkError(`${ctx.url}: ${(error as Error).message}`);
    }
  });
  if (rpc.Api.isSimulationError(response)) {
    throw new SimulationError(response.error);
  }
  if (!('result' in response) || !response.result) {
    throw new SimulationError(`${fn} returned no result`);
  }
  return scValToNative(response.result.retval);
}

export async function latestLedgerTime(ctx: RpcContext): Promise<bigint> {
  try {
    const response = await withRetry(async () => {
      const res = await fetch(ctx.url, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }),
      });
      if (!res.ok) throw new NetworkError(`${ctx.url}: HTTP ${res.status}`);
      return (await res.json()) as { result?: { latestLedgerCloseTime?: string } };
    });
    const closeTime = response.result?.latestLedgerCloseTime;
    if (closeTime && /^\d+$/.test(closeTime)) return BigInt(closeTime);
  } catch {
    return BigInt(Math.floor(Date.now() / 1000));
  }
  return BigInt(Math.floor(Date.now() / 1000));
}

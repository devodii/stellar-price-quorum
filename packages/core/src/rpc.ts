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
import { Network } from '@stellar-price-quorum/types';
import { z } from 'zod';
import { errorMessage, NetworkError, SimulationError } from './errors.js';

export const DEFAULT_RPC: Record<Network, string> = {
  [Network.TESTNET]: 'https://soroban-testnet.stellar.org',
  [Network.MAINNET]: 'https://mainnet.sorobanrpc.com',
};

const PASSPHRASE: Record<Network, string> = {
  [Network.TESTNET]: Networks.TESTNET,
  [Network.MAINNET]: Networks.PUBLIC,
};

const SIMULATION_FEE = '100';
const SIMULATION_TIMEOUT_SECONDS = 30;

export interface RpcContext {
  server: rpc.Server;
  network: Network;
  url: string;
  passphrase: string;
  sourceAccount: string;
}

export interface RpcOptions {
  url?: string;
  sourceAccount?: string;
}

export function getServer(network: Network, options: RpcOptions = {}): RpcContext {
  const url = options.url ?? (process.env['QUORUM_RPC_URL'] || DEFAULT_RPC[network]);
  const sourceAccount =
    options.sourceAccount ?? (process.env['QUORUM_SOURCE_ACCOUNT'] || Keypair.random().publicKey());
  return {
    server: new rpc.Server(url, { allowHttp: url.startsWith('http://') }),
    network,
    url,
    passphrase: PASSPHRASE[network],
    sourceAccount,
  };
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export interface RetryOptions {
  attempts?: number;
  baseDelayMs?: number;
  isRetryable?: (error: unknown) => boolean;
}

export async function withRetry<T>(
  fn: () => Promise<T>,
  {
    attempts = 3,
    baseDelayMs = 500,
    isRetryable = (error) => !(error instanceof SimulationError),
  }: RetryOptions = {},
): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn();
    } catch (error) {
      if (attempt >= attempts || !isRetryable(error)) throw error;
      await sleep(baseDelayMs * 2 ** (attempt - 1));
    }
  }
}

function simulationTransaction(ctx: RpcContext, contractId: string, fn: string, args: xdr.ScVal[]) {
  return new TransactionBuilder(new Account(ctx.sourceAccount, '0'), {
    fee: SIMULATION_FEE,
    networkPassphrase: ctx.passphrase,
  })
    .addOperation(new Contract(contractId).call(fn, ...args))
    .setTimeout(SIMULATION_TIMEOUT_SECONDS)
    .build();
}

export async function simulateRead(
  ctx: RpcContext,
  contractId: string,
  fn: string,
  args: xdr.ScVal[] = [],
): Promise<unknown> {
  const response = await withRetry(async () => {
    try {
      return await ctx.server.simulateTransaction(simulationTransaction(ctx, contractId, fn, args));
    } catch (error) {
      throw new NetworkError(`${ctx.url}: ${errorMessage(error)}`);
    }
  });
  if (rpc.Api.isSimulationError(response)) throw new SimulationError(response.error);
  if (!('result' in response) || !response.result) {
    throw new SimulationError(`${fn} returned no result`);
  }
  return scValToNative(response.result.retval);
}

const zHealth = z.object({
  result: z.object({ latestLedgerCloseTime: z.string().regex(/^\d+$/) }),
});

export async function latestLedgerTime(ctx: RpcContext): Promise<number> {
  const body = await withRetry(async () => {
    const response = await fetch(ctx.url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getHealth' }),
    });
    if (!response.ok) throw new NetworkError(`${ctx.url}: HTTP ${response.status}`);
    return response.json();
  });
  const health = zHealth.safeParse(body);
  if (!health.success) {
    throw new NetworkError(`${ctx.url}: getHealth did not report a ledger close time`);
  }
  return Number(health.data.result.latestLedgerCloseTime);
}

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Keypair, scValToNative, xdr } from '@stellar/stellar-sdk';
import {
  configureRouter,
  createContract,
  formatAge,
  formatPrice,
  fundWithFriendbot,
  invoke,
  keyToScVal,
  latestLedgerTime,
  mockConstructorArgs,
  parseSnapshot,
  readMeta,
  readRouterStatus,
  routerConstructorArgs,
  scvAddress,
  scvI128,
  scvU64,
  simulateRead,
  uploadWasm,
  FRIENDBOT_URL,
  SimulationError,
  WASM_FILES,
  type ResolvedAsset,
  type ResolvedKey,
  type RpcContext,
} from '@price-quorum/core';
import { normalize } from '@price-quorum/eval';
import {
  DEFAULT_BASE_SYMBOL,
  DEFAULT_DECIMALS,
  DEFAULT_MAX_AGE,
  DEFAULT_MAX_DEVIATION_BPS,
  DEFAULT_MIN_SOURCES,
  DEFAULT_RESOLUTION,
  EVENT_DIVERGED,
  EVENT_NAMESPACE,
  Network,
  Policy,
  SnapshotNetwork,
  Status,
} from '@price-quorum/types';
import { loadWasm } from '../artifacts.js';
import { CliError, EXIT_OK } from '../errors.js';
import { rpcFor, type GlobalOptions } from '../options.js';
import { table } from '../render.js';

const snapshotPath = fileURLToPath(new URL('../../../../fixtures/snapshot.json', import.meta.url));

const EXPLORER = 'https://stellar.expert/explorer/testnet';
const USD: ResolvedKey = { kind: 'other', symbol: DEFAULT_BASE_SYMBOL };
const MOCK_DECIMALS = [14, 8, 18] as const;
const MOCK_LABELS = ['mock-a', 'mock-b', 'mock-c'] as const;
const MOCK_FEEDS = ['reflector', 'redstone', 'reflector'] as const;
const ASSETS = ['XLM', 'USDC'] as const;
const PRICE_UNAVAILABLE = /Error\(Contract, #1\)/;

interface Mock {
  label: string;
  id: string;
  decimals: number;
  prices: Record<string, bigint>;
}

interface Record_ {
  what: string;
  kind: 'contract' | 'tx';
  id: string;
}

class StepFailure extends Error {
  constructor(
    readonly step: number,
    readonly label: string,
    readonly cause_: unknown,
    readonly where: string,
  ) {
    super(
      `step ${step} (${label}) failed: ${cause_ instanceof Error ? cause_.message : String(cause_)}`,
    );
  }
}

function xlmOrUsdKey(symbol: string): ResolvedKey {
  return { kind: 'other', symbol };
}

function tuple(asset: ResolvedKey, price: bigint, timestamp: bigint): xdr.ScVal {
  return xdr.ScVal.scvVec([keyToScVal(asset), scvI128(price), scvU64(timestamp)]);
}

async function readValue(
  ctx: RpcContext,
  consumer: string,
  symbol: string,
  amount: bigint,
): Promise<{ ok: true; value: bigint } | { ok: false; error: string }> {
  try {
    const value = await simulateRead(ctx, consumer, 'value', [
      keyToScVal(xlmOrUsdKey(symbol)),
      scvI128(amount),
    ]);
    return { ok: true, value: value as bigint };
  } catch (error) {
    if (error instanceof SimulationError && PRICE_UNAVAILABLE.test(error.message)) {
      return { ok: false, error: 'PriceUnavailable' };
    }
    throw error;
  }
}

export async function runDemo(g: GlobalOptions): Promise<number> {
  if (g.network && g.network !== Network.TESTNET) {
    throw new CliError('the demo only runs on testnet');
  }
  const ctx = rpcFor(Network.TESTNET, g);
  const records: Record_[] = [];
  let n = 0;

  async function step<T>(
    label: string,
    fn: (num: number) => Promise<T>,
    where = ctx.url,
  ): Promise<T> {
    n += 1;
    try {
      return await fn(n);
    } catch (error) {
      throw new StepFailure(n, label, error, where);
    }
  }

  try {
    const signer = Keypair.random();
    const admin = signer.publicKey();

    await step(
      'fund a throwaway account',
      async (num) => {
        await fundWithFriendbot(admin);
        console.log(
          `${num}. funded throwaway account ${admin} with friendbot (key stays in memory)`,
        );
      },
      FRIENDBOT_URL,
    );

    const mocks: Mock[] = [];
    const snapshot = parseSnapshot(readFileSync(snapshotPath, 'utf8'));
    await step('deploy three mock oracles', async (num) => {
      const upload = await uploadWasm(ctx, signer, loadWasm(WASM_FILES.mockOracle));
      records.push({ what: 'mock oracle wasm upload', kind: 'tx', id: upload.txHash });
      for (let i = 0; i < 3; i++) {
        const decimals = MOCK_DECIMALS[i]!;
        const created = await createContract(
          ctx,
          signer,
          upload.hash,
          mockConstructorArgs(admin, USD, decimals, DEFAULT_RESOLUTION),
        );
        mocks.push({ label: MOCK_LABELS[i]!, id: created.contractId, decimals, prices: {} });
        records.push({
          what: `${MOCK_LABELS[i]} contract (${decimals} decimals)`,
          kind: 'contract',
          id: created.contractId,
        });
        records.push({ what: `${MOCK_LABELS[i]} creation`, kind: 'tx', id: created.txHash });
      }
      console.log(
        `${num}. deployed ${mocks.map((m) => `${m.label} (${m.decimals} decimals) ${m.id}`).join(', ')}`,
      );
    });

    await step('seed the mocks from the snapshot', async (num) => {
      const now = await latestLedgerTime(ctx);
      const origin =
        snapshot.network === SnapshotNetwork.SAMPLE
          ? 'sample values, not captured prices'
          : `captured from ${snapshot.network} at ${snapshot.captured_at}`;
      for (let i = 0; i < 3; i++) {
        const mock = mocks[i]!;
        const feed = snapshot.oracles[MOCK_FEEDS[i]!] ?? snapshot.oracles['reflector'];
        if (!feed) throw new Error('fixtures/snapshot.json has no reflector oracle');
        const updates: xdr.ScVal[] = [];
        for (const symbol of ASSETS) {
          const record = feed.prices[symbol]?.at(-1);
          if (!record) throw new Error(`snapshot has no ${symbol} price for ${MOCK_FEEDS[i]}`);
          const scaledText = normalize({
            price: record.price,
            from: feed.decimals,
            to: mock.decimals,
          }).price;
          const scaled = scaledText === null ? 0n : BigInt(scaledText);
          if (scaled <= 0n) throw new Error(`cannot scale ${symbol} to ${mock.decimals} decimals`);
          mock.prices[symbol] = scaled;
          updates.push(tuple(xlmOrUsdKey(symbol), scaled, now));
        }
        const res = await invoke(ctx, signer, mock.id, 'set_prices', [xdr.ScVal.scvVec(updates)]);
        records.push({ what: `${mock.label} seeded`, kind: 'tx', id: res.hash });
      }
      console.log(`${num}. seeded ${ASSETS.join(' and ')} on all three mocks, ${origin}`);
      for (const mock of mocks) {
        console.log(
          `     ${mock.label}  ${ASSETS.map((s) => `${s} ${formatPrice(mock.prices[s]!, mock.decimals, 8)}`).join('  ')}`,
        );
      }
    });

    let routerId = '';
    await step('deploy and configure the router', async (num) => {
      const upload = await uploadWasm(ctx, signer, loadWasm(WASM_FILES.router));
      records.push({ what: 'router wasm upload', kind: 'tx', id: upload.txHash });
      const created = await createContract(
        ctx,
        signer,
        upload.hash,
        routerConstructorArgs(admin, {
          baseKey: USD,
          decimals: DEFAULT_DECIMALS,
          resolution: DEFAULT_RESOLUTION,
        }),
      );
      routerId = created.contractId;
      records.push({ what: 'router contract', kind: 'contract', id: routerId });
      records.push({ what: 'router creation', kind: 'tx', id: created.txHash });
      const assets: ResolvedAsset[] = ASSETS.map((symbol) => ({
        symbol,
        routerKey: xlmOrUsdKey(symbol),
        policy: Policy.MEDIAN,
        minSources: DEFAULT_MIN_SOURCES,
        maxAge: DEFAULT_MAX_AGE,
        maxDeviationBps: DEFAULT_MAX_DEVIATION_BPS,
        sources: mocks.map((m) => ({
          label: m.label,
          oracleId: null,
          address: m.id,
          key: xlmOrUsdKey(symbol),
        })),
      }));
      const configured = await configureRouter(
        ctx,
        signer,
        routerId,
        assets,
        async (address) => (await readMeta(ctx, address)).decimals,
      );
      for (const c of configured)
        records.push({ what: `router set_asset ${c.asset}`, kind: 'tx', id: c.txHash });
      console.log(
        `${num}. deployed router ${routerId}, ${ASSETS.join(' and ')} on three sources, ${Policy.MEDIAN}, min ${DEFAULT_MIN_SOURCES}, max age ${DEFAULT_MAX_AGE}s, max deviation ${DEFAULT_MAX_DEVIATION_BPS} bps`,
      );
    });

    let consumerId = '';
    await step('deploy the example consumer', async (num) => {
      const upload = await uploadWasm(ctx, signer, loadWasm(WASM_FILES.exampleConsumer));
      records.push({ what: 'consumer wasm upload', kind: 'tx', id: upload.txHash });
      const created = await createContract(ctx, signer, upload.hash, [
        scvAddress(admin),
        scvAddress(routerId),
      ]);
      consumerId = created.contractId;
      records.push({ what: 'consumer contract', kind: 'contract', id: consumerId });
      records.push({ what: 'consumer creation', kind: 'tx', id: created.txHash });
      console.log(`${num}. deployed example consumer ${consumerId} pointing at the router`);
    });

    const amount = 100n * 10n ** 7n;
    const show = async (headline: string) => {
      const readings = await readRouterStatus(ctx, routerId, xlmOrUsdKey('XLM'));
      const now = await latestLedgerTime(ctx);
      const rows = [['source', 'status', 'price (router decimals)', 'age']];
      readings.forEach((r, i) => {
        rows.push([
          mocks[i]!.label,
          r.status,
          r.status === Status.OK ? formatPrice(r.price, DEFAULT_DECIMALS, 8) : '-',
          r.timestamp === 0n ? '-' : formatAge(now - r.timestamp),
        ]);
      });
      const last = (await simulateRead(ctx, routerId, 'lastprice', [
        keyToScVal(xlmOrUsdKey('XLM')),
      ])) as { price: bigint; timestamp: bigint } | null;
      const result = await readValue(ctx, consumerId, 'XLM', amount);
      console.log(`${headline}`);
      for (const line of table(rows)) console.log(`     ${line}`);
      console.log(
        `     router lastprice: ${last ? `${formatPrice(last.price, DEFAULT_DECIMALS, 8)} USD` : 'None'}`,
      );
      console.log(
        `     consumer value of 100 XLM: ${result.ok ? `${formatPrice(result.value, 7)} USD` : `error ${result.error}`}`,
      );
      return { readings, last, result };
    };

    await step('read XLM through the consumer', async (num) => {
      const { result, last } = await show(
        `${num}. read XLM through the consumer with all three sources healthy`,
      );
      if (!result.ok || !last) throw new Error('expected a price with three healthy sources');
    });

    await step('make mock-a stale', async (num) => {
      const now = await latestLedgerTime(ctx);
      const res = await invoke(ctx, signer, mocks[0]!.id, 'set_latest_timestamp', [
        keyToScVal(xlmOrUsdKey('XLM')),
        scvU64(now - 7200n),
      ]);
      records.push({ what: 'mock-a set two hours stale', kind: 'tx', id: res.hash });
      const { readings, result } = await show(
        `${num}. mock-a XLM timestamp set two hours back, read again`,
      );
      if (readings[0]!.status !== Status.STALE || !result.ok) {
        throw new Error('expected mock-a Stale and a price from the other two sources');
      }
    });

    await step('skew mock-b by five percent', async (num) => {
      const now = await latestLedgerTime(ctx);
      const skewed = (mocks[1]!.prices['XLM']! * 105n) / 100n;
      const res = await invoke(ctx, signer, mocks[1]!.id, 'set_price', [
        keyToScVal(xlmOrUsdKey('XLM')),
        scvI128(skewed),
        scvU64(now),
      ]);
      records.push({ what: 'mock-b skewed +5%', kind: 'tx', id: res.hash });
      const { last, result } = await show(`${num}. mock-b XLM raised 5%, read again`);
      if (last !== null || result.ok || result.error !== 'PriceUnavailable') {
        throw new Error('expected the router to return None and the consumer PriceUnavailable');
      }
    });

    await step('report the divergence on chain', async (num) => {
      const res = await invoke(ctx, signer, routerId, 'report', [keyToScVal(xlmOrUsdKey('XLM'))]);
      records.push({ what: 'router report (diverged)', kind: 'tx', id: res.hash });
      const confirmed = await confirmDivergedEvent(ctx, routerId, res.ledger);
      console.log(
        `${num}. called report on the router, tx ${res.hash}, ${confirmed ? 'diverged event found on chain' : 'transaction confirmed, the diverged event could not be read back from the RPC'}`,
      );
    });

    console.log('\nsummary');
    const rows = [['what', 'id', 'link']];
    for (const r of records) {
      rows.push([r.what, r.id, `${EXPLORER}/${r.kind === 'contract' ? 'contract' : 'tx'}/${r.id}`]);
    }
    for (const line of table(rows)) console.log(`  ${line}`);
    return EXIT_OK;
  } catch (error) {
    if (error instanceof StepFailure) {
      console.error(`✗ ${error.message} [${error.where}]`);
      return 2;
    }
    throw error;
  }
}

async function confirmDivergedEvent(
  ctx: RpcContext,
  router: string,
  ledger: number,
): Promise<boolean> {
  try {
    const response = await ctx.server.getEvents({
      startLedger: ledger,
      filters: [{ type: 'contract', contractIds: [router] }],
      limit: 20,
    });
    return response.events.some((event) => {
      const topics = event.topic.map((t) => {
        try {
          return scValToNative(t);
        } catch {
          return null;
        }
      });
      return topics[0] === EVENT_NAMESPACE && topics[1] === EVENT_DIVERGED;
    });
  } catch {
    return false;
  }
}

import { readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import {
  configureRouter,
  createContract,
  fundWithFriendbot,
  readMeta,
  resolveConfig,
  routerConstructorArgs,
  uploadWasm,
  WASM_FILES,
} from '@price-quorum/core';
import { Network } from '@price-quorum/types';
import { parseDocument } from 'yaml';
import { loadWasm } from '../artifacts.js';
import { CliError, EXIT_OK } from '../errors.js';
import { loadContext, rpcFor, type GlobalOptions } from '../options.js';

export interface DeployOptions {
  yes?: boolean;
  fund?: boolean;
}

export function signerFromEnv(): Keypair {
  const secret = process.env['QUORUM_SECRET_KEY'];
  if (!secret)
    throw new CliError('QUORUM_SECRET_KEY is not set; export a funded account secret key');
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new CliError('QUORUM_SECRET_KEY is not a valid secret key');
  }
}

export function writeRouterAddress(configPath: string, address: string): void {
  const doc = parseDocument(readFileSync(configPath, 'utf8'));
  doc.set('router', address);
  writeFileSync(configPath, String(doc));
}

export async function runDeploy(options: DeployOptions, g: GlobalOptions): Promise<number> {
  const loaded = loadContext(g);
  const resolved = resolveConfigOrFail(loaded);
  const signer = signerFromEnv();
  const ctx = rpcFor(loaded.network, g);
  const wasm = loadWasm(WASM_FILES.router);

  console.log(`network      ${loaded.network}`);
  console.log(`deployer     ${signer.publicKey()}`);
  console.log(
    `router base  ${resolved.base.kind === 'other' ? resolved.base.symbol : resolved.base.address}, ${resolved.decimals} decimals`,
  );
  for (const a of resolved.assets) {
    console.log(
      `asset ${a.symbol}  ${a.policy}, ${a.sources.length} sources (${a.sources.map((s) => s.label).join(', ')}), min ${a.minSources}`,
    );
  }
  if (loaded.network === Network.MAINNET && !options.yes) {
    throw new CliError(
      'this deploys to mainnet and costs real XLM; review the summary above and pass --yes',
    );
  }

  try {
    await ctx.server.getAccount(signer.publicKey());
  } catch {
    if (loaded.network === Network.TESTNET && options.fund) {
      console.log('funding deployer with friendbot');
      await fundWithFriendbot(signer.publicKey());
    } else {
      const hint = loaded.network === Network.TESTNET ? 'fund it or pass --fund' : 'fund it first';
      throw new CliError(
        `account ${signer.publicKey()} does not exist on ${loaded.network}; ${hint}`,
      );
    }
  }

  const upload = await uploadWasm(ctx, signer, wasm);
  console.log(
    `1. uploaded router wasm ${upload.hash.toString('hex').slice(0, 16)}... tx ${upload.txHash}`,
  );
  const router = await createContract(
    ctx,
    signer,
    upload.hash,
    routerConstructorArgs(signer.publicKey(), {
      baseKey: resolved.base,
      decimals: resolved.decimals,
      resolution: resolved.resolution,
    }),
  );
  console.log(`2. created router ${router.contractId} tx ${router.txHash}`);

  const configured = await configureRouter(
    ctx,
    signer,
    router.contractId,
    resolved.assets,
    async (address) => {
      const meta = await readMeta(ctx, address);
      return meta.decimals;
    },
  );
  configured.forEach((c, i) => console.log(`${i + 3}. configured ${c.asset} tx ${c.txHash}`));

  writeRouterAddress(loaded.configPath, router.contractId);
  console.log(`router address written to ${loaded.configPath}`);
  if (g.json) console.log(JSON.stringify({ router: router.contractId, network: loaded.network }));
  return EXIT_OK;
}

function resolveConfigOrFail(loaded: ReturnType<typeof loadContext>) {
  if (!loaded.config) throw new CliError('quorum deploy needs a quorum.yaml');
  return resolveConfig({ ...loaded.config, network: loaded.network }, loaded.registry);
}

import { readFileSync, writeFileSync } from 'node:fs';
import { Keypair } from '@stellar/stellar-sdk';
import {
  configureRouter,
  createContract,
  feedConstructorArgs,
  fundWithFriendbot,
  keyLabel,
  uploadWasm,
  type ResolvedConfig,
  type RpcContext,
} from '@price-quorum/core';
import { Network } from '@price-quorum/types';
import { parseDocument } from 'yaml';
import { loadWasm, WASM_FILES } from '../artifacts.js';
import { CliError, EXIT_OK } from '../errors.js';
import { loadContext, requireResolved, rpcFor, type GlobalOptions } from '../options.js';

const SECRET_KEY_VARIABLE = 'QUORUM_SECRET_KEY';

export interface DeployOptions {
  yes?: boolean;
  fund?: boolean;
}

export function signerFromEnv(): Keypair {
  const secret = process.env[SECRET_KEY_VARIABLE];
  if (!secret)
    throw new CliError(`${SECRET_KEY_VARIABLE} is not set; export a funded account secret key`);
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new CliError(`${SECRET_KEY_VARIABLE} is not a valid secret key`);
  }
}

export function writeRouterAddress(configPath: string, address: string): void {
  const doc = parseDocument(readFileSync(configPath, 'utf8'));
  doc.set('router', address);
  writeFileSync(configPath, String(doc));
}

export function describeDeployment(resolved: ResolvedConfig, deployer: string): string[] {
  const assets = resolved.assets.map(({ symbol, rules, sources }) => {
    const labels = sources.map((source) => source.label).join(', ');
    return `asset ${symbol}  ${rules.policy}, ${sources.length} sources (${labels}), min ${rules.min_sources}`;
  });
  return [
    `network      ${resolved.network}`,
    `deployer     ${deployer}`,
    `router base  ${keyLabel(resolved.base)}, ${resolved.decimals} decimals`,
    ...assets,
  ];
}

async function ensureFunded(ctx: RpcContext, signer: Keypair, fund: boolean): Promise<void> {
  const deployer = signer.publicKey();
  try {
    await ctx.server.getAccount(deployer);
    return;
  } catch {
    const missing = `account ${deployer} was not found on ${ctx.network} via ${ctx.url}`;
    if (ctx.network !== Network.TESTNET) throw new CliError(`${missing}; fund it first`);
    if (!fund) throw new CliError(`${missing}; fund it or pass --fund`);
  }
  console.log('funding deployer with friendbot');
  await fundWithFriendbot(deployer);
}

export async function runDeploy(options: DeployOptions, global: GlobalOptions): Promise<number> {
  const loaded = loadContext(global);
  const resolved = requireResolved(loaded, 'deploy');
  const signer = signerFromEnv();
  const ctx = rpcFor(loaded.network, global);
  const wasm = loadWasm(WASM_FILES.router);

  console.log(describeDeployment(resolved, signer.publicKey()).join('\n'));
  if (loaded.network === Network.MAINNET && !options.yes) {
    throw new CliError(
      'this deploys to mainnet and costs real XLM; review the summary above and pass --yes',
    );
  }
  await ensureFunded(ctx, signer, options.fund === true);

  const upload = await uploadWasm(ctx, signer, wasm);
  console.log(
    `1. uploaded router wasm ${upload.hash.toString('hex').slice(0, 16)}... tx ${upload.txHash}`,
  );
  const router = await createContract(
    ctx,
    signer,
    upload.hash,
    feedConstructorArgs(signer.publicKey(), resolved.base, resolved.decimals, resolved.resolution),
  );
  console.log(`2. created router ${router.contractId} tx ${router.txHash}`);
  const configured = await configureRouter(ctx, signer, router.contractId, resolved.assets);
  configured.forEach(({ asset, txHash }, i) =>
    console.log(`${i + 3}. configured ${asset} tx ${txHash}`),
  );

  writeRouterAddress(loaded.configPath, router.contractId);
  console.log(`router address written to ${loaded.configPath}`);
  if (global.json)
    console.log(JSON.stringify({ router: router.contractId, network: loaded.network }));
  return EXIT_OK;
}

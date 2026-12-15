import type { Keypair } from '@stellar/stellar-sdk';
import { fundWithFriendbot, type RpcContext } from '@stellar-price-quorum/core';
import { Network } from '@stellar-price-quorum/types';
import { CliError } from './errors.js';

export async function ensureFunded(ctx: RpcContext, signer: Keypair, fund: boolean): Promise<void> {
  const deployer = signer.publicKey();
  try {
    await ctx.server.getAccount(deployer);
    return;
  } catch {
    const missing = `account ${deployer} was not found on ${ctx.network} via ${ctx.url}`;
    if (ctx.network !== Network.TESTNET) throw new CliError(`${missing}; fund it first`);
    if (!fund) throw new CliError(`${missing}; fund it or pass --fund`);
  }
  console.log('funding account with friendbot');
  await fundWithFriendbot(deployer);
}

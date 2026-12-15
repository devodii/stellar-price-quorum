import { Network } from '@stellar-price-quorum/types';
import type { RpcContext } from '../src/rpc.js';

export const ORACLE = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';
export const TOKEN = 'CAS3J7GYLGXMF6TDJBBYYSE3HQ6BBSMLNUQ34T6TZMYMW2EVH34XOWMA';
export const SOURCE_ACCOUNT = 'GBCMXTLV6AMIBQXVJWRKMWHI2XD3VSRKKA7LRT4EAUZ5FDKQKOGSYHU5';

export function fakeContext(server: object, network: Network = Network.TESTNET): RpcContext {
  return {
    server,
    network,
    url: 'http://localhost:8000',
    passphrase: 'Test SDF Network ; September 2015',
    sourceAccount: SOURCE_ACCOUNT,
  } as unknown as RpcContext;
}

export function corrupt(contractId: string): string {
  return `${contractId.slice(0, -1)}${contractId.endsWith('A') ? 'B' : 'A'}`;
}

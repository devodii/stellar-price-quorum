import { StrKey } from '@stellar/stellar-sdk';
import {
  zFeedsRegistry,
  zNetwork,
  zQuorumConfig,
  zSnapshot,
  zSymbolName,
  type AssetKey,
  type FeedsRegistry,
  type Network,
  type OracleEntry,
  type QuorumConfig,
  type Snapshot,
  type SourceSpec,
} from '@price-quorum/types';
import type { z } from 'zod';

export type {
  AssetKey as Key,
  FeedsRegistry as Registry,
  Network,
  OracleEntry,
  QuorumConfig,
  Snapshot,
  SourceSpec,
};

export const NETWORKS = zNetwork.options;

const CONTRACT_SHAPE = /^C[A-Z2-7]{55}$/;
const ORACLE_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

function checkContractIds(value: unknown, path: (string | number)[], ctx: z.RefinementCtx): void {
  if (typeof value === 'string') {
    if (CONTRACT_SHAPE.test(value) && !StrKey.isValidContract(value)) {
      ctx.addIssue({
        code: 'custom',
        path,
        message: 'is not a valid contract id (checksum mismatch)',
      });
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((v, i) => checkContractIds(v, [...path, i], ctx));
    return;
  }
  if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) checkContractIds(v, [...path, k], ctx);
  }
}

export const RegistrySchema = zFeedsRegistry.superRefine((reg, ctx) => {
  checkContractIds(reg, [], ctx);
  for (const id of Object.keys(reg.oracles)) {
    if (!ORACLE_ID.test(id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['oracles', id],
        message: 'oracle ids are lowercase and hyphenated',
      });
    }
  }
  for (const [sym, asset] of Object.entries(reg.assets)) {
    if (!zSymbolName.safeParse(sym).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['assets', sym],
        message: 'asset symbols are 1 to 32 letters, digits or underscores',
      });
    }
    for (const oracleId of Object.keys(asset.keys)) {
      if (!(oracleId in reg.oracles)) {
        ctx.addIssue({
          code: 'custom',
          path: ['assets', sym, 'keys', oracleId],
          message: `unknown oracle id "${oracleId}"; add it under oracles or remove this key`,
        });
      }
    }
  }
});

export const QuorumConfigSchema = zQuorumConfig.superRefine((config, ctx) => {
  checkContractIds(config, [], ctx);
  for (const symbol of Object.keys(config.assets)) {
    if (!zSymbolName.safeParse(symbol).success) {
      ctx.addIssue({
        code: 'custom',
        path: ['assets', symbol],
        message: 'asset symbols are 1 to 32 letters, digits or underscores',
      });
    }
  }
});

export const SnapshotSchema = zSnapshot.superRefine((snapshot, ctx) => {
  checkContractIds(snapshot, [], ctx);
});

export function formatZodError(error: z.ZodError, label: string): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `  ${path}: ${issue.message}`;
  });
  return `${label} is invalid:\n${lines.join('\n')}`;
}

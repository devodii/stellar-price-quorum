import { StrKey } from '@stellar/stellar-sdk';
import {
  zContractId,
  zFeedsRegistry,
  zQuorumConfig,
  zSnapshot,
  zSymbolName,
  type ContractId,
  type FeedsRegistry,
  type QuorumConfig,
  type Snapshot,
} from '@stellar-price-quorum/types';
import { parse as parseYaml } from 'yaml';
import type { z } from 'zod';
import { ConfigError } from './errors.js';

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
  } else if (Array.isArray(value)) {
    value.forEach((item, i) => checkContractIds(item, [...path, i], ctx));
  } else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) checkContractIds(item, [...path, key], ctx);
  }
}

function checkSymbols(symbols: string[], path: string, ctx: z.RefinementCtx): void {
  for (const symbol of symbols) {
    if (!zSymbolName.safeParse(symbol).success) {
      ctx.addIssue({
        code: 'custom',
        path: [path, symbol],
        message: 'asset symbols are 1 to 32 letters, digits or underscores',
      });
    }
  }
}

const RegistrySchema = zFeedsRegistry.superRefine((registry, ctx) => {
  checkContractIds(registry, [], ctx);
  checkSymbols(Object.keys(registry.assets), 'assets', ctx);
  for (const id of Object.keys(registry.oracles)) {
    if (!ORACLE_ID.test(id)) {
      ctx.addIssue({
        code: 'custom',
        path: ['oracles', id],
        message: 'oracle ids are lowercase and hyphenated',
      });
    }
  }
  for (const [symbol, asset] of Object.entries(registry.assets)) {
    for (const oracleId of Object.keys(asset.keys)) {
      if (oracleId in registry.oracles) continue;
      ctx.addIssue({
        code: 'custom',
        path: ['assets', symbol, 'keys', oracleId],
        message: `unknown oracle id "${oracleId}"; add it under oracles or remove this key`,
      });
    }
  }
});

const QuorumConfigSchema = zQuorumConfig.superRefine((config, ctx) => {
  checkContractIds(config, [], ctx);
  checkSymbols(Object.keys(config.assets), 'assets', ctx);
});

const zContractIdChecked = zContractId.superRefine((id, ctx) => checkContractIds(id, [], ctx));

const SnapshotSchema = zSnapshot.superRefine((snapshot, ctx) => {
  checkContractIds(snapshot, [], ctx);
});

function parseWith<T>(schema: z.ZodType<T>, data: unknown, label: string): T {
  const result = schema.safeParse(data);
  if (result.success) return result.data;
  const lines = result.error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `  ${path}: ${issue.message}`;
  });
  throw new ConfigError(`${label} is invalid:\n${lines.join('\n')}`);
}

export function parseRegistry(yamlText: string): FeedsRegistry {
  return parseWith(RegistrySchema, parseYaml(yamlText), 'registry');
}

export function parseQuorumConfig(yamlText: string): QuorumConfig {
  return parseWith(QuorumConfigSchema, parseYaml(yamlText), 'quorum.yaml');
}

export function parseSnapshot(jsonText: string): Snapshot {
  return parseWith(SnapshotSchema, JSON.parse(jsonText), 'snapshot');
}

export function validateSnapshot(snapshot: unknown): Snapshot {
  return parseWith(SnapshotSchema, snapshot, 'snapshot');
}

export function parseContractId(value: string, label: string): ContractId {
  return parseWith(zContractIdChecked, value, label);
}

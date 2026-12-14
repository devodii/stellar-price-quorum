import { StrKey } from '@stellar/stellar-sdk';
import { z } from 'zod';

export const NETWORKS = ['mainnet', 'testnet'] as const;
export type Network = (typeof NETWORKS)[number];

export const contractId = z
  .string()
  .refine((s) => StrKey.isValidContract(s), {
    message: 'must be a valid contract id starting with C',
  });

const symbolName = z
  .string()
  .regex(/^[A-Za-z0-9_]{1,32}$/, 'must be 1 to 32 characters of letters, digits or underscore');

const perNetwork = z
  .object({ mainnet: contractId.nullable(), testnet: contractId.nullable() })
  .strict();

export const KeySchema = z.union([
  z.object({ other: symbolName }).strict(),
  z.object({ stellar: contractId }).strict(),
  z.object({ stellar: perNetwork }).strict(),
]);
export type Key = z.infer<typeof KeySchema>;

export const OracleSchema = z
  .object({
    name: z.string().min(1),
    kind: z.literal('sep40'),
    base: KeySchema,
    decimals: z.number().int().min(0).max(38).nullable(),
    resolution: z.number().int().min(1).nullable(),
    source: z.string().url(),
    verified: z.boolean(),
    contracts: perNetwork,
  })
  .strict();
export type OracleEntry = z.infer<typeof OracleSchema>;

export const AssetSchema = z
  .object({
    name: z.string().min(1),
    stellar_contract: perNetwork,
    keys: z.record(z.string(), KeySchema),
  })
  .strict();
export type AssetEntry = z.infer<typeof AssetSchema>;

export const RegistrySchema = z
  .object({
    version: z.literal(1),
    updated: z.string(),
    oracles: z.record(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/), OracleSchema),
    assets: z.record(symbolName, AssetSchema),
  })
  .strict()
  .superRefine((reg, ctx) => {
    for (const [sym, asset] of Object.entries(reg.assets)) {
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
export type Registry = z.infer<typeof RegistrySchema>;

export const SourceSpecSchema = z
  .object({
    oracle: z.string().optional(),
    address: contractId.optional(),
    key: KeySchema.optional(),
  })
  .strict();
export type SourceSpec = z.infer<typeof SourceSpecSchema>;

export const PolicySchema = z.enum(['median', 'first_healthy']);

export const AssetConfigSchema = z
  .object({
    key: KeySchema,
    policy: PolicySchema.default('median'),
    min_sources: z.number().int().min(1).optional(),
    max_age: z.number().int().min(1).default(600),
    max_deviation_bps: z.number().int().min(1).max(10000).default(100),
    sources: z.array(SourceSpecSchema).min(1),
  })
  .strict();
export type AssetConfigInput = z.infer<typeof AssetConfigSchema>;

export const QuorumConfigSchema = z
  .object({
    version: z.literal(1),
    network: z.enum(NETWORKS),
    base: z.union([symbolName, KeySchema]).default('USD'),
    decimals: z.number().int().min(0).max(38).default(14),
    resolution: z.number().int().min(1).default(300),
    router: contractId.nullable().default(null),
    assets: z.record(symbolName, AssetConfigSchema),
  })
  .strict();
export type QuorumConfig = z.infer<typeof QuorumConfigSchema>;

const decimalString = z.string().regex(/^-?\d+$/, 'must be an integer written as a string');

export const SnapshotRecordSchema = z
  .object({ price: decimalString, timestamp: z.number().int().min(0) })
  .strict();

export const SnapshotOracleSchema = z
  .object({
    address: contractId,
    decimals: z.number().int().min(0).max(38),
    resolution: z.number().int().min(1),
    base: z.string().min(1),
    prices: z.record(symbolName, z.array(SnapshotRecordSchema).min(1)),
  })
  .strict();

export const SnapshotSchema = z
  .object({
    version: z.literal(1),
    network: z.enum(['mainnet', 'testnet', 'sample']),
    captured_at: z.number().int().min(0),
    oracles: z.record(z.string().min(1), SnapshotOracleSchema),
  })
  .strict();
export type Snapshot = z.infer<typeof SnapshotSchema>;

export function formatZodError(error: z.ZodError, label: string): string {
  const lines = error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '(root)';
    return `  ${path}: ${issue.message}`;
  });
  return `${label} is invalid:\n${lines.join('\n')}`;
}

import { Network } from '@price-quorum/types';
import { keyLabel, oracleBase } from './registry.js';
import type { Registry } from './schema.js';

export const PRESET_ORACLES: Record<string, string> = {
  reflector: 'reflector-cex',
  redstone: 'redstone',
};

export interface Preset {
  decimals: number;
  resolution: number;
  base: string;
  source: string;
}

export function buildPresets(registry: Registry): Record<string, Preset> {
  const out: Record<string, Preset> = {};
  for (const [name, oracleId] of Object.entries(PRESET_ORACLES)) {
    const oracle = registry.oracles[oracleId];
    if (!oracle || !oracle.verified || oracle.decimals === null || oracle.resolution === null)
      continue;
    const base = oracleBase(oracle, Network.MAINNET);
    if (!base || base.kind !== 'other') continue;
    out[name] = {
      decimals: oracle.decimals,
      resolution: oracle.resolution,
      base: keyLabel(base),
      source: oracle.source,
    };
  }
  return out;
}

export function renderPresets(registry: Registry): string {
  return `${JSON.stringify(buildPresets(registry), null, 2)}\n`;
}

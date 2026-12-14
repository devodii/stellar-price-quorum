import { Network, type FeedsRegistry } from '@price-quorum/types';
import { keyLabel } from './key.js';
import { oracleBase } from './registry.js';

const PRESET_ORACLES: Record<string, string> = {
  reflector: 'reflector-cex',
  redstone: 'redstone',
};

export interface Preset {
  decimals: number;
  resolution: number;
  base: string;
  source: string;
}

function presetFor(registry: FeedsRegistry, oracleId: string): Preset | null {
  const oracle = registry.oracles[oracleId];
  if (!oracle?.verified || oracle.decimals === null || oracle.resolution === null) return null;
  const base = oracleBase(oracle, Network.MAINNET);
  if (!base || !('other' in base)) return null;
  return {
    decimals: oracle.decimals,
    resolution: oracle.resolution,
    base: keyLabel(base),
    source: oracle.source,
  };
}

export function renderPresets(registry: FeedsRegistry): string {
  const presets: Record<string, Preset> = {};
  for (const [name, oracleId] of Object.entries(PRESET_ORACLES)) {
    const preset = presetFor(registry, oracleId);
    if (preset) presets[name] = preset;
  }
  return `${JSON.stringify(presets, null, 2)}\n`;
}

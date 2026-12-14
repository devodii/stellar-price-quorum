import {
  BPS_SCALE,
  MAX_SOURCES,
  RouterError,
  type AssetKey,
  type RouterAssetConfig,
} from '@price-quorum/types';

export function sameAssetKey(a: AssetKey, b: AssetKey): boolean {
  if ('other' in a && 'other' in b) return a.other === b.other;
  if ('stellar' in a && 'stellar' in b) {
    return (
      typeof a.stellar === 'string' && typeof b.stellar === 'string' && a.stellar === b.stellar
    );
  }
  return false;
}

export function validateConfig(config: RouterAssetConfig): RouterError | null {
  const count = config.sources.length;
  if (count === 0) return RouterError.INVALID_CONFIG;
  if (count > MAX_SOURCES) return RouterError.TOO_MANY_SOURCES;
  if (
    config.min_sources < 1 ||
    config.min_sources > count ||
    config.max_age === 0 ||
    config.max_deviation_bps < 1 ||
    config.max_deviation_bps > BPS_SCALE
  ) {
    return RouterError.INVALID_CONFIG;
  }
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const a = config.sources[i]!;
      const b = config.sources[j]!;
      if (a.oracle === b.oracle && sameAssetKey(a.asset, b.asset)) {
        return RouterError.DUPLICATE_SOURCE;
      }
    }
  }
  return null;
}

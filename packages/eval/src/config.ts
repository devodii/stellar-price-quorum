import {
  MAX_SOURCES,
  type AssetKey,
  type RouterAssetConfig,
  type RouterError,
} from '@price-quorum/types';

export const ROUTER_ERROR = {
  InvalidConfig: 1,
  TooManySources: 2,
  DuplicateSource: 3,
  BaseMismatch: 4,
  SourceUnreachable: 5,
  AssetNotConfigured: 6,
} as const satisfies Record<string, RouterError>;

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
  if (count === 0) return ROUTER_ERROR.InvalidConfig;
  if (count > MAX_SOURCES) return ROUTER_ERROR.TooManySources;
  if (
    config.min_sources < 1 ||
    config.min_sources > count ||
    config.max_age === 0 ||
    config.max_deviation_bps < 1 ||
    config.max_deviation_bps > 10_000
  ) {
    return ROUTER_ERROR.InvalidConfig;
  }
  for (let i = 0; i < count; i++) {
    for (let j = i + 1; j < count; j++) {
      const a = config.sources[i]!;
      const b = config.sources[j]!;
      if (a.oracle === b.oracle && sameAssetKey(a.asset, b.asset)) {
        return ROUTER_ERROR.DuplicateSource;
      }
    }
  }
  return null;
}

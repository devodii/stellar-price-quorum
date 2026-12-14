import { Policy } from './generated/types.gen.js';

export const MAX_SOURCES = 5;
export const FUTURE_TOLERANCE = 60;
export const DEFAULT_MAX_AGE = 600;
export const DEFAULT_MAX_DEVIATION_BPS = 100;
export const BPS_SCALE = 10000;
export const DEFAULT_POLICY: Policy = Policy.MEDIAN;
export const DEFAULT_MIN_SOURCES = 2;
export const DEFAULT_DECIMALS = 14;
export const DEFAULT_RESOLUTION = 300;
export const DEFAULT_BASE_SYMBOL = 'USD';
export const TTL_THRESHOLD = 120960;
export const TTL_EXTEND_TO = 518400;
export const MOCK_MAX_RECORDS = 32;
export const EVENT_NAMESPACE = 'quorum';
export const EVENT_DIVERGED = 'diverged';
export const EVENT_INSUFFICIENT = 'insuff';

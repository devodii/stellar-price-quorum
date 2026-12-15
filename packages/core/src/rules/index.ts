import type {
  EvaluateRequest,
  EvaluateResponse,
  NormalizeRequest,
  NormalizeResponse,
} from '@stellar-price-quorum/types';
import { aggregate } from './aggregate.js';
import { classify } from './classify.js';
import { normalize as scale } from './normalize.js';

export function evaluate(request: EvaluateRequest): EvaluateResponse {
  const now = BigInt(request.now);
  const maxAge = BigInt(request.max_age);
  const readings = request.sources.map((source) =>
    classify(
      {
        decimals: source.decimals,
        price: source.price === undefined ? null : BigInt(source.price),
        timestamp: BigInt(source.timestamp),
        ...(source.state === undefined ? {} : { state: source.state }),
      },
      request.out_decimals,
      now,
      maxAge,
    ),
  );
  const result = aggregate(
    {
      policy: request.policy,
      minSources: request.min_sources,
      maxDeviationBps: BigInt(request.max_deviation_bps),
    },
    readings,
  );
  return {
    readings: readings.map((r) => ({ status: r.status, price: String(r.price), timestamp: Number(r.timestamp) })),
    healthy: result.healthy,
    consensus: result.consensus && {
      price: String(result.consensus.price),
      timestamp: Number(result.consensus.timestamp),
    },
    outcome: result.outcome,
    spread_bps: result.spreadBps === null ? null : String(result.spreadBps),
  };
}

export function normalize(request: NormalizeRequest): NormalizeResponse {
  const price = scale(BigInt(request.price), request.from, request.to);
  return { price: price === null ? null : String(price) };
}

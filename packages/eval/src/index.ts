import {
  zEvaluateResponse,
  zNormalizeResponse,
  type EvaluateRequest,
  type EvaluateResponse,
  type NormalizeRequest,
  type NormalizeResponse,
} from '@price-quorum/types';
import { call } from './wasm.js';

export { LogicError } from './wasm.js';

export function evaluate(request: EvaluateRequest): EvaluateResponse {
  return call('quorum_evaluate', request, zEvaluateResponse);
}

export function normalize(request: NormalizeRequest): NormalizeResponse {
  return call('quorum_normalize', request, zNormalizeResponse);
}

import { readFileSync } from 'node:fs';
import { zErrorResponse } from '@price-quorum/types';
import type { z } from 'zod';

const WASM_PATH = new URL('../../../artifacts/quorum_eval.wasm', import.meta.url);

interface Exports {
  memory: WebAssembly.Memory;
  quorum_alloc(len: number): number;
  quorum_free(ptr: number, len: number): void;
  quorum_evaluate(ptr: number, len: number): bigint;
  quorum_normalize(ptr: number, len: number): bigint;
}

export type LogicFunction = 'quorum_evaluate' | 'quorum_normalize';

export class LogicError extends Error {}

let cached: Exports | undefined;

function logic(): Exports {
  if (!cached) {
    const module = new WebAssembly.Module(readFileSync(WASM_PATH));
    cached = new WebAssembly.Instance(module, {}).exports as unknown as Exports;
  }
  return cached;
}

export function call<Response>(
  name: LogicFunction,
  request: unknown,
  schema: z.ZodType<Response>,
): Response {
  const wasm = logic();
  const input = new TextEncoder().encode(JSON.stringify(request));
  const inputPtr = wasm.quorum_alloc(input.length);
  new Uint8Array(wasm.memory.buffer, inputPtr, input.length).set(input);
  const packed = wasm[name](inputPtr, input.length);
  wasm.quorum_free(inputPtr, input.length);
  const outputPtr = Number(packed >> 32n);
  const outputLen = Number(packed & 0xffff_ffffn);
  const text = new TextDecoder().decode(new Uint8Array(wasm.memory.buffer, outputPtr, outputLen));
  wasm.quorum_free(outputPtr, outputLen);
  const json: unknown = JSON.parse(text);
  const failure = zErrorResponse.safeParse(json);
  if (failure.success) throw new LogicError(failure.data.error);
  return schema.parse(json);
}

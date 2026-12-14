import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CliError } from './errors.js';

const dir = fileURLToPath(new URL('../../../artifacts/', import.meta.url));

export function parseChecksums(text: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const line of text.split('\n')) {
    const match = /^([0-9a-f]{64})\s+\*?(\S+)$/.exec(line.trim());
    if (match) map.set(match[2]!, match[1]!);
  }
  return map;
}

export function loadWasm(name: string, root: string = dir): Buffer {
  const path = `${root}${name}`;
  if (!existsSync(path)) {
    throw new CliError(`${path} is missing; run scripts/build-contracts.sh or restore artifacts/`);
  }
  const wasm = readFileSync(path);
  const sums = `${root}SHA256SUMS`;
  if (existsSync(sums)) {
    const expected = parseChecksums(readFileSync(sums, 'utf8')).get(name);
    const actual = createHash('sha256').update(wasm).digest('hex');
    if (expected && expected !== actual) {
      throw new CliError(
        `${name} does not match artifacts/SHA256SUMS; rebuild with scripts/build-contracts.sh`,
      );
    }
  }
  return wasm;
}

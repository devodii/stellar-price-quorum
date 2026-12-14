import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { CliError } from './errors.js';

export const WASM_FILES = {
  mockOracle: 'quorum_mock_oracle.wasm',
  router: 'quorum_router.wasm',
  exampleConsumer: 'quorum_example_consumer.wasm',
} as const;

const CHECKSUM_FILE = 'SHA256SUMS';
const CHECKSUM_LINE = /^(?<hash>[0-9a-f]{64})\s+\*?(?<name>\S+)$/;
const ARTIFACTS_DIR = fileURLToPath(new URL('../../../artifacts/', import.meta.url));

export function parseChecksums(text: string): Map<string, string> {
  const checksums = new Map<string, string>();
  for (const line of text.split('\n')) {
    const { hash, name } = CHECKSUM_LINE.exec(line.trim())?.groups ?? {};
    if (hash && name) checksums.set(name, hash);
  }
  return checksums;
}

function assertMatchesChecksum(name: string, wasm: Buffer, root: string): void {
  const sums = `${root}${CHECKSUM_FILE}`;
  if (!existsSync(sums)) return;
  const expected = parseChecksums(readFileSync(sums, 'utf8')).get(name);
  const actual = createHash('sha256').update(wasm).digest('hex');
  if (expected && expected !== actual) {
    throw new CliError(
      `${name} does not match artifacts/${CHECKSUM_FILE}; rebuild with scripts/build-contracts.sh`,
    );
  }
}

export function loadWasm(name: string, root: string = ARTIFACTS_DIR): Buffer {
  const path = `${root}${name}`;
  if (!existsSync(path)) {
    throw new CliError(`${path} is missing; run scripts/build-contracts.sh or restore artifacts/`);
  }
  const wasm = readFileSync(path);
  assertMatchesChecksum(name, wasm, root);
  return wasm;
}

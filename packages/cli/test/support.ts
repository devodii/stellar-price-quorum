import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const ORACLE = 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN';

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'quorum-'));
}

export function writeTemp(name: string, content: string): string {
  const path = join(tempDir(), name);
  writeFileSync(path, content);
  return path;
}

export const QUORUM_YAML = `version: 1
network: mainnet
# kept on rewrite
router: null
assets:
  XLM:
    key: { other: XLM }
    max_age: 900
    sources:
      - oracle: reflector-cex
      - oracle: redstone
`;

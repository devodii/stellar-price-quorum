import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadWasm, parseChecksums, WASM_FILES } from '../src/artifacts.js';
import { tempDir } from './support.js';

describe('parseChecksums', () => {
  it('parses sha256sum output in text and binary mode', () => {
    const hash = 'a'.repeat(64);
    const parsed = parseChecksums(`${hash}  x.wasm\n${hash} *y.wasm\nnot a checksum line\n`);
    expect([...parsed.keys()]).toEqual(['x.wasm', 'y.wasm']);
    expect(parsed.get('y.wasm')).toBe(hash);
  });
});

describe('loadWasm', () => {
  const bytes = Buffer.from([0, 97, 115, 109]);
  const sha = (data: Buffer) => createHash('sha256').update(data).digest('hex');

  it('loads a wasm whose checksum matches', () => {
    const dir = `${tempDir()}/`;
    writeFileSync(`${dir}a.wasm`, bytes);
    writeFileSync(`${dir}SHA256SUMS`, `${sha(bytes)}  a.wasm\n`);
    expect(loadWasm('a.wasm', dir)).toEqual(bytes);
  });

  it('rejects a wasm that does not match its checksum', () => {
    const dir = `${tempDir()}/`;
    writeFileSync(`${dir}a.wasm`, bytes);
    writeFileSync(`${dir}SHA256SUMS`, `${'0'.repeat(64)}  a.wasm\n`);
    expect(() => loadWasm('a.wasm', dir)).toThrow(/does not match/);
  });

  it('loads without a checksum file and reports a missing wasm', () => {
    const dir = `${tempDir()}/`;
    writeFileSync(`${dir}a.wasm`, bytes);
    expect(loadWasm('a.wasm', dir)).toEqual(bytes);
    expect(() => loadWasm('missing.wasm', dir)).toThrow(/is missing/);
  });

  it('verifies the committed artifacts against their checksums', () => {
    for (const name of Object.values(WASM_FILES))
      expect(loadWasm(name).length).toBeGreaterThan(1000);
  });
});

import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadWasm, parseChecksums } from '../src/artifacts.js';
import { writeRouterAddress } from '../src/commands/deploy.js';
import { CliError } from '../src/errors.js';
import { parseNetwork } from '../src/options.js';
import { table } from '../src/render.js';

describe('parseNetwork', () => {
  it('accepts the two networks and rejects others', () => {
    expect(parseNetwork('testnet')).toBe('testnet');
    expect(parseNetwork('mainnet')).toBe('mainnet');
    expect(parseNetwork(undefined)).toBeUndefined();
    expect(() => parseNetwork('futurenet')).toThrow(CliError);
  });
});

describe('table', () => {
  it('pads columns to the widest cell and trims the right edge', () => {
    expect(
      table([
        ['a', 'bbb'],
        ['cccc', 'd'],
      ]),
    ).toEqual(['a     bbb', 'cccc  d']);
  });
});

describe('artifacts', () => {
  it('parses sha256sum output', () => {
    const hash = 'a'.repeat(64);
    expect(parseChecksums(`${hash}  x.wasm\n${hash} *y.wasm\n`).get('y.wasm')).toBe(hash);
  });

  it('loads a wasm whose checksum matches and rejects one that does not', () => {
    const dir = `${mkdtempSync(join(tmpdir(), 'quorum-'))}/`;
    const bytes = Buffer.from([0, 97, 115, 109]);
    writeFileSync(`${dir}a.wasm`, bytes);
    writeFileSync(
      `${dir}SHA256SUMS`,
      `${createHash('sha256').update(bytes).digest('hex')}  a.wasm\n`,
    );
    expect(loadWasm('a.wasm', dir)).toEqual(bytes);
    writeFileSync(`${dir}SHA256SUMS`, `${'0'.repeat(64)}  a.wasm\n`);
    expect(() => loadWasm('a.wasm', dir)).toThrow(/SHA256SUMS/);
    expect(() => loadWasm('missing.wasm', dir)).toThrow(/missing/);
  });

  it('verifies the committed artifacts against their checksums', () => {
    for (const name of [
      'quorum_mock_oracle.wasm',
      'quorum_router.wasm',
      'quorum_example_consumer.wasm',
    ]) {
      expect(loadWasm(name).length).toBeGreaterThan(1000);
    }
  });
});

describe('writeRouterAddress', () => {
  it('sets the router and keeps the rest of the file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'quorum-'));
    const path = join(dir, 'quorum.yaml');
    writeFileSync(path, 'version: 1\n# keep me\nnetwork: testnet\nrouter: null\nassets: {}\n');
    writeRouterAddress(path, 'CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN');
    const text = readFileSync(path, 'utf8');
    expect(text).toContain('router: CAFJZQWSED6YAWZU3GWRTOCNPPCGBN32L7QV43XX5LZLFTK6JLN34DLN');
    expect(text).toContain('# keep me');
    expect(text).toContain('network: testnet');
  });
});

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { ConfigError } from '../src/errors.js';
import {
  parseQuorumConfig,
  parseRegistry,
  parseSnapshot,
  validateSnapshot,
} from '../src/schema.js';
import { corrupt, ORACLE, TOKEN } from './support.js';

const read = (relative: string) =>
  readFileSync(fileURLToPath(new URL(relative, import.meta.url)), 'utf8');

const configYaml = (assetLines: string) => `
version: 1
network: mainnet
assets:
  XLM:
    key: { other: XLM }
${assetLines}
    sources:
      - oracle: reflector-cex
`;

describe('parseRegistry', () => {
  it('accepts the committed registry', () => {
    expect(Object.keys(parseRegistry(read('../../../registry/feeds.yaml')).oracles)).toContain(
      'redstone',
    );
  });

  it('rejects a key that names an unknown oracle and says where', () => {
    const yaml = read('../../../registry/feeds.yaml').replace(
      'reflector-cex: { other: BTC }',
      'ghost: { other: BTC }',
    );
    expect(() => parseRegistry(yaml)).toThrow(
      /assets\.BTC\.keys\.ghost: unknown oracle id "ghost"/,
    );
  });

  it('rejects a contract id with a bad checksum', () => {
    const yaml = read('../../../registry/feeds.yaml').replace(ORACLE, corrupt(ORACLE));
    expect(() => parseRegistry(yaml)).toThrow(/checksum mismatch/);
  });

  it('rejects oracle ids that are not lowercase and hyphenated', () => {
    const yaml = read('../../../registry/feeds.yaml').replaceAll('redstone', 'RedStone');
    expect(() => parseRegistry(yaml)).toThrow(/lowercase and hyphenated/);
  });
});

describe('parseQuorumConfig', () => {
  it('accepts a minimal config', () => {
    expect(parseQuorumConfig(configYaml('')).assets['XLM']?.sources).toHaveLength(1);
  });

  it('names the field when a bound is violated', () => {
    expect(() => parseQuorumConfig(configYaml('    max_deviation_bps: 10001'))).toThrow(
      /assets\.XLM\.max_deviation_bps/,
    );
    expect(() => parseQuorumConfig(configYaml('    max_deviation_bps: 0'))).toThrow(ConfigError);
  });

  it('rejects a malformed contract id and a bad checksum', () => {
    const address = (id: string) =>
      `${configYaml('')}      - address: ${id}\n        key: { other: XLM }\n`;
    expect(() => parseQuorumConfig(address('CABC'))).toThrow(/assets\.XLM\.sources\.1\.address/);
    expect(() => parseQuorumConfig(address(corrupt(TOKEN)))).toThrow(/checksum mismatch/);
  });

  it('rejects asset symbols the chain cannot hold', () => {
    const yaml = configYaml('').replace('  XLM:', '  "BAD SYMBOL":');
    expect(() => parseQuorumConfig(yaml)).toThrow(/asset symbols/);
  });
});

describe('snapshots', () => {
  it('parses the committed snapshot', () => {
    expect(
      parseSnapshot(read('../../../fixtures/snapshot.json')).oracles['reflector']?.decimals,
    ).toBe(14);
  });

  it('rejects a snapshot with an unknown network', () => {
    const broken = JSON.parse(read('../../../fixtures/snapshot.json'));
    broken.network = 'devnet';
    expect(() => validateSnapshot(broken)).toThrow(/network/);
  });
});

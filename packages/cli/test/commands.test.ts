import { readFileSync } from 'node:fs';
import { resolveConfig } from '@price-quorum/core';
import { Keypair } from '@stellar/stellar-sdk';
import {
  Network,
  SnapshotNetwork,
  Status,
  type Snapshot,
  type SourceReading,
} from '@price-quorum/types';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildTargets } from '../src/commands/check.js';
import { describeDeployment, signerFromEnv, writeRouterAddress } from '../src/commands/deploy.js';
import { describeSnapshot } from '../src/commands/snapshot.js';
import { renderStatus, summarizeStatus } from '../src/commands/status.js';
import { CliError } from '../src/errors.js';
import { loadContext } from '../src/options.js';
import { ORACLE, QUORUM_YAML, writeTemp } from './support.js';

afterEach(() => vi.unstubAllEnvs());

const loadedConfig = (yaml = QUORUM_YAML) =>
  loadContext({ config: writeTemp('quorum.yaml', yaml), network: 'mainnet' });

describe('buildTargets', () => {
  it('uses the configured assets and their rules when a config exists', () => {
    const targets = buildTargets(loadedConfig(), []);
    expect(targets.map((t) => t.symbol)).toEqual(['XLM']);
    expect(targets[0]?.rules.max_age).toBe(900);
  });

  it('falls back to registry defaults for assets the config does not list', () => {
    const targets = buildTargets(loadedConfig(), ['XLM', 'USDC']);
    expect(targets[0]?.rules.max_age).toBe(900);
    expect(targets[1]?.rules.max_age).toBe(600);
    expect(targets[1]?.sources.map((s) => s.label)).toEqual(['reflector-cex', 'redstone']);
  });

  it('needs at least one asset without a config', () => {
    vi.stubEnv('QUORUM_NETWORK', '');
    const loaded = { ...loadedConfig(), config: null };
    expect(() => buildTargets(loaded, [])).toThrow(CliError);
    expect(buildTargets(loaded, ['BTC']).map((t) => t.symbol)).toEqual(['BTC']);
  });
});

describe('describeSnapshot', () => {
  const snapshot: Snapshot = {
    version: 1,
    network: SnapshotNetwork.MAINNET,
    captured_at: 1_000_200,
    oracles: {
      reflector: {
        address: ORACLE,
        decimals: 14,
        resolution: 300,
        base: 'USD',
        prices: {
          XLM: [{ price: '11980677016756', timestamp: 1_000_000 }],
          USDC: [
            { price: '100000000000000', timestamp: 999_700 },
            { price: '100071699309953', timestamp: 1_000_100 },
          ],
        },
      },
    },
  };

  it('lists the newest price of every oracle and asset with its age', () => {
    expect(describeSnapshot(snapshot)).toEqual([
      '  reflector XLM 0.11980677 (1 record, newest 3m 20s old)',
      '  reflector USDC 1.00071699 (2 records, newest 1m 40s old)',
    ]);
  });
});

describe('status', () => {
  const asset = resolveConfig(loadedConfig().config!, loadedConfig().registry).assets[0]!;
  const readings: SourceReading[] = [
    { oracle: ORACLE, status: Status.OK, price: '11980677016756', timestamp: 99_990 },
    { oracle: ORACLE, status: Status.STALE, price: '0', timestamp: 1 },
  ];

  it('counts healthy sources against the asset minimum', () => {
    expect(summarizeStatus(asset, readings)).toMatchObject({
      asset: 'XLM',
      healthy: 1,
      minSources: 2,
    });
  });

  it('renders the readings the router reports', () => {
    const text = renderStatus(
      summarizeStatus(asset, readings),
      Network.TESTNET,
      ORACLE,
      14,
      100_000,
    );
    expect(text.split('\n')).toEqual([
      `XLM on testnet  router ${ORACLE}`,
      '  source             status  price       age',
      '  CAFJZQWS...N34DLN  ok      0.11980677  10s',
      '  CAFJZQWS...N34DLN  stale   -           1d 3h',
      '  1 of 2 healthy, need 2',
    ]);
  });
});

describe('deploy helpers', () => {
  it('reads the signer from the environment and never echoes the secret', () => {
    const keypair = Keypair.random();
    vi.stubEnv('QUORUM_SECRET_KEY', keypair.secret());
    expect(signerFromEnv().publicKey()).toBe(keypair.publicKey());
    vi.stubEnv('QUORUM_SECRET_KEY', 'not a key');
    expect(() => signerFromEnv()).toThrow('QUORUM_SECRET_KEY is not a valid secret key');
    vi.stubEnv('QUORUM_SECRET_KEY', '');
    expect(() => signerFromEnv()).toThrow(/not set/);
  });

  it('writes the router address and keeps comments and fields', () => {
    const path = writeTemp('quorum.yaml', QUORUM_YAML);
    writeRouterAddress(path, ORACLE);
    const text = readFileSync(path, 'utf8');
    expect(text).toContain(`router: ${ORACLE}`);
    expect(text).toContain('# kept on rewrite');
    expect(text).toContain('max_age: 900');
  });

  it('summarises what is about to be deployed', () => {
    const loaded = loadedConfig();
    const resolved = resolveConfig(loaded.config!, loaded.registry);
    expect(describeDeployment(resolved, 'GDEPLOYER')).toEqual([
      'network      mainnet',
      'deployer     GDEPLOYER',
      'router base  USD, 14 decimals',
      'asset XLM  median, 2 sources (reflector-cex, redstone), min 2',
    ]);
  });
});

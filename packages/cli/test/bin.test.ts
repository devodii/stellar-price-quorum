import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { tempDir } from './support.js';

const tsx = fileURLToPath(new URL('../node_modules/.bin/tsx', import.meta.url));
const bin = fileURLToPath(new URL('../src/bin.ts', import.meta.url));

function quorum(...args: string[]) {
  const result = spawnSync(tsx, [bin, ...args], {
    cwd: tempDir(),
    encoding: 'utf8',
    env: { ...process.env, QUORUM_NETWORK: '' },
  });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

describe('quorum binary', () => {
  it('lists the commands', () => {
    const { status, stdout } = quorum('--help');
    expect(status).toBe(0);
    for (const command of ['check', 'snapshot', 'status', 'deploy', 'demo'])
      expect(stdout).toContain(command);
  });

  it('exits 2 with a usage message when check has nothing to check', () => {
    const { status, stderr } = quorum('check');
    expect(status).toBe(2);
    expect(stderr).toContain('name at least one asset');
  });

  it('exits 2 for an unknown network', () => {
    const { status, stderr } = quorum('check', 'XLM', '--network', 'futurenet');
    expect(status).toBe(2);
    expect(stderr).toContain('--network must be one of mainnet, testnet');
  });

  it('refuses to deploy without a quorum.yaml and without touching the network', () => {
    const { status, stderr } = quorum('deploy', '--network', 'testnet');
    expect(status).toBe(2);
    expect(stderr).toContain('quorum deploy needs a quorum.yaml');
  });

  it('refuses to run the demo on mainnet', () => {
    const { status, stderr } = quorum('demo', '--network', 'mainnet');
    expect(status).toBe(2);
    expect(stderr).toContain('the demo only runs on testnet');
  });
});

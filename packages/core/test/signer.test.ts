import { Keypair } from '@stellar/stellar-sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ConfigError } from '../src/errors.js';
import { signerFromEnv } from '../src/signer.js';

afterEach(() => vi.unstubAllEnvs());

describe('signerFromEnv', () => {
  it('builds the signer from QUORUM_SECRET_KEY', () => {
    const keypair = Keypair.random();
    vi.stubEnv('QUORUM_SECRET_KEY', keypair.secret());
    expect(signerFromEnv().publicKey()).toBe(keypair.publicKey());
  });

  it('asks for the variable when it is missing or empty', () => {
    vi.stubEnv('QUORUM_SECRET_KEY', '');
    expect(() => signerFromEnv()).toThrow(ConfigError);
    expect(() => signerFromEnv()).toThrow(/QUORUM_SECRET_KEY is not set/);
  });

  it('rejects an invalid key without echoing it', () => {
    vi.stubEnv('QUORUM_SECRET_KEY', 'SNOTAKEYATALL');
    expect(() => signerFromEnv()).toThrow('QUORUM_SECRET_KEY is not a valid secret key');
    expect(() => signerFromEnv()).not.toThrow(/SNOTAKEYATALL/);
  });
});

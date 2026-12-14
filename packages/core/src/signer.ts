import { Keypair } from '@stellar/stellar-sdk';
import { ConfigError } from './errors.js';

export const SECRET_KEY_VARIABLE = 'QUORUM_SECRET_KEY';

export function signerFromEnv(): Keypair {
  const secret = process.env[SECRET_KEY_VARIABLE];
  if (!secret)
    throw new ConfigError(`${SECRET_KEY_VARIABLE} is not set; export a funded account secret key`);
  try {
    return Keypair.fromSecret(secret);
  } catch {
    throw new ConfigError(`${SECRET_KEY_VARIABLE} is not a valid secret key`);
  }
}

import { describe, expect, it } from 'vitest';
import {
  ConfigError,
  DecodeError,
  DeployError,
  errorMessage,
  NetworkError,
  QuorumError,
  SimulationError,
} from '../src/errors.js';

describe('errors', () => {
  it('names each error after its class and keeps the base type', () => {
    for (const Type of [ConfigError, NetworkError, SimulationError, DeployError, DecodeError]) {
      const error = new Type('boom');
      expect(error.name).toBe(Type.name);
      expect(error).toBeInstanceOf(QuorumError);
      expect(error.message).toBe('boom');
    }
  });

  it('extracts a message from errors and other values', () => {
    expect(errorMessage(new Error('a'))).toBe('a');
    expect(errorMessage('b')).toBe('b');
    expect(errorMessage(7)).toBe('7');
  });
});

import { describe, expect, it } from 'vitest';
import { CliError, EXIT_ERROR, toCliError } from '../src/errors.js';

describe('toCliError', () => {
  it('keeps cli errors and their exit code', () => {
    const error = new CliError('bad', 1);
    expect(toCliError(error)).toBe(error);
    expect(error.code).toBe(1);
  });

  it('wraps other errors and values with the usage exit code', () => {
    expect(toCliError(new Error('boom'))).toMatchObject({ message: 'boom', code: EXIT_ERROR });
    expect(toCliError('text')).toMatchObject({ message: 'text', code: EXIT_ERROR });
  });
});

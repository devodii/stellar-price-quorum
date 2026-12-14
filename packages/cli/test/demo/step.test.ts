import { describe, expect, it } from 'vitest';
import { createStepRunner, DemoStepError } from '../../src/commands/demo/step.js';

describe('createStepRunner', () => {
  it('numbers steps and prints headlines and indented details', async () => {
    const printed: string[] = [];
    const step = createStepRunner('http://rpc', (line) => printed.push(line));
    await step('first', async (log) => log.headline('did a thing'));
    const result = await step('second', async (log) => {
      log.headline('did another');
      log.detail('with detail');
      return 42;
    });
    expect(result).toBe(42);
    expect(printed).toEqual(['1. did a thing', '2. did another', '     with detail']);
  });

  it('reports the step, its label and where it failed', async () => {
    const step = createStepRunner('http://rpc', () => undefined);
    await step('fine', async () => undefined);
    const failure = await step(
      'broken',
      async () => Promise.reject(new Error('boom')),
      'http://friendbot',
    ).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(DemoStepError);
    expect(failure).toMatchObject({
      step: 2,
      label: 'broken',
      where: 'http://friendbot',
      message: 'step 2 (broken) failed: boom',
    });
  });

  it('defaults the failure location to the rpc url', async () => {
    const step = createStepRunner('http://rpc', () => undefined);
    const failure = await step('broken', async () => Promise.reject(new Error('x'))).catch(
      (error: unknown) => error,
    );
    expect(failure).toMatchObject({ where: 'http://rpc' });
  });
});

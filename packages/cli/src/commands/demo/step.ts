import { errorMessage, QuorumError } from '@stellar-price-quorum/core';

export class DemoStepError extends QuorumError {
  constructor(
    readonly step: number,
    readonly label: string,
    readonly where: string,
    cause: unknown,
  ) {
    super(`step ${step} (${label}) failed: ${errorMessage(cause)}`);
  }
}

export interface StepLog {
  headline(text: string): void;
  detail(text: string): void;
}

export type StepRunner = <T>(
  label: string,
  run: (log: StepLog) => Promise<T>,
  where?: string,
) => Promise<T>;

const DETAIL_INDENT = '     ';

export function createStepRunner(
  defaultWhere: string,
  print: (line: string) => void = console.log,
): StepRunner {
  let step = 0;
  return async (label, run, where = defaultWhere) => {
    step += 1;
    const log: StepLog = {
      headline: (text) => print(`${step}. ${text}`),
      detail: (text) => print(`${DETAIL_INDENT}${text}`),
    };
    try {
      return await run(log);
    } catch (error) {
      throw new DemoStepError(step, label, where, error);
    }
  };
}

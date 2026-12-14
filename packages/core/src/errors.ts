export class QuorumError extends Error {
  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}

export class ConfigError extends QuorumError {}
export class NetworkError extends QuorumError {}
export class SimulationError extends QuorumError {}
export class DeployError extends QuorumError {}
export class DecodeError extends QuorumError {}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

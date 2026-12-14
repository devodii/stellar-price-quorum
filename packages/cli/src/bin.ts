#!/usr/bin/env tsx
import { Command } from 'commander';
import { toCliError } from './errors.js';
import type { GlobalOptions } from './options.js';
import { runCheck } from './commands/check.js';
import { runDemo } from './commands/demo/index.js';
import { runDeploy, type DeployOptions } from './commands/deploy.js';
import { runSnapshot, type SnapshotOptions } from './commands/snapshot.js';
import { runStatus } from './commands/status.js';

const program = new Command();

program
  .name('quorum')
  .description('Test against realistic oracles, then ship behind more than one')
  .option('--network <network>', 'testnet or mainnet')
  .option('--rpc <url>', 'Soroban RPC url, overrides QUORUM_RPC_URL')
  .option('--json', 'print machine readable output')
  .option('--config <path>', 'path to quorum.yaml, default ./quorum.yaml')
  .showHelpAfterError();

const globals = (command: Command): GlobalOptions => command.optsWithGlobals<GlobalOptions>();

async function run(action: () => Promise<number>): Promise<void> {
  try {
    process.exitCode = await action();
  } catch (error) {
    const failure = toCliError(error);
    console.error(`error: ${failure.message}`);
    process.exitCode = failure.code;
  }
}

program
  .command('check [assets...]')
  .description('compare an asset across oracles and report whether they agree')
  .action((assets: string[], _options, command: Command) =>
    run(() => runCheck(assets, globals(command))),
  );

program
  .command('snapshot <assets...>')
  .description('capture real prices into a fixture the testkit can load')
  .option('--out <path>', 'output file', 'fixtures/snapshot.json')
  .option('--records <n>', 'records per asset, 1 to 32', '1')
  .action((assets: string[], options: SnapshotOptions, command: Command) =>
    run(() => runSnapshot(assets, options, globals(command))),
  );

program
  .command('status [assets...]')
  .description('show how the deployed router sees each source')
  .action((assets: string[], _options, command: Command) =>
    run(() => runStatus(assets, globals(command))),
  );

program
  .command('deploy')
  .description('deploy a router for quorum.yaml, needs QUORUM_SECRET_KEY')
  .option('--yes', 'confirm a mainnet deployment')
  .option('--fund', 'fund the deployer with friendbot on testnet')
  .action((options: DeployOptions, command: Command) =>
    run(() => runDeploy(options, globals(command))),
  );

program
  .command('demo')
  .description('deploy mocks, a router and a consumer on testnet and walk through failures')
  .action((_options, command: Command) => run(() => runDemo(globals(command))));

await program.parseAsync(process.argv);

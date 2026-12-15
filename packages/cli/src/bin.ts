#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import { EXIT_ERROR, toCliError } from './errors.js';
import { DEFAULT_DECIMALS, DEFAULT_RESOLUTION } from '@stellar-price-quorum/types';
import type { GlobalOptions } from './options.js';
import { runCheck } from './commands/check.js';
import { runDemo } from './commands/demo/index.js';
import { runDeploy, type DeployOptions } from './commands/deploy.js';
import {
  runMockBreak,
  runMockDeploy,
  runMockDrop,
  runMockMirror,
  runMockSet,
  type MockDeployOptions,
  type MockSetOptions,
  type MockTargetOptions,
} from './commands/mock.js';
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
  .exitOverride()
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

const mock = program
  .command('mock')
  .description('manage a mock oracle on testnet, needs QUORUM_SECRET_KEY');

mock
  .command('deploy')
  .description('deploy a mock oracle with you as admin and USD as base')
  .option('--decimals <n>', 'price decimals', String(DEFAULT_DECIMALS))
  .option('--resolution <seconds>', 'seconds between updates', String(DEFAULT_RESOLUTION))
  .option('--fund', 'fund the account with friendbot first')
  .action((options: MockDeployOptions, command: Command) =>
    run(() => runMockDeploy(options, globals(command))),
  );

mock
  .command('set <asset> <price>')
  .description('write a price such as 0.2513, scaled to the mock decimals')
  .requiredOption('--mock <address>', 'mock oracle contract id')
  .option('--age <seconds>', 'make the record this many seconds old')
  .action((asset: string, price: string, options: MockSetOptions, command: Command) =>
    run(() => runMockSet(asset, price, options, globals(command))),
  );

mock
  .command('drop <asset>')
  .description('remove an asset so lastprice returns nothing')
  .requiredOption('--mock <address>', 'mock oracle contract id')
  .action((asset: string, options: MockTargetOptions, command: Command) =>
    run(() => runMockDrop(asset, options, globals(command))),
  );

mock
  .command('break [state]')
  .description('make every read trap (on, the default) or behave again (off)')
  .requiredOption('--mock <address>', 'mock oracle contract id')
  .action((state: string | undefined, options: MockTargetOptions, command: Command) =>
    run(() => runMockBreak(state, options, globals(command))),
  );

mock
  .command('mirror <assets...>')
  .description(
    'copy the last mainnet price from the first verified USD registry oracle (reflector-cex) into the mock, stamped with the testnet ledger time',
  )
  .requiredOption('--mock <address>', 'mock oracle contract id')
  .action((assets: string[], options: MockTargetOptions, command: Command) =>
    run(() => runMockMirror(assets, options, globals(command))),
  );

try {
  await program.parseAsync(process.argv);
} catch (error) {
  if (!(error instanceof CommanderError)) throw error;
  process.exitCode = error.exitCode === 0 ? 0 : EXIT_ERROR;
}

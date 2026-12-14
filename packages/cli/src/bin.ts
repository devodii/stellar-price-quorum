import { Command } from 'commander';
import { CliError, EXIT_ERROR } from './errors.js';
import { toCliError, type GlobalOptions } from './options.js';
import { runCheck } from './commands/check.js';
import { runDemo } from './commands/demo.js';
import { runDeploy } from './commands/deploy.js';
import { runSnapshot } from './commands/snapshot.js';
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

const globals = (cmd: Command): GlobalOptions => cmd.optsWithGlobals<GlobalOptions>();

async function run(fn: () => Promise<number>): Promise<void> {
  try {
    process.exitCode = await fn();
  } catch (error) {
    const err: CliError = toCliError(error);
    console.error(`error: ${err.message}`);
    process.exitCode = err.code ?? EXIT_ERROR;
  }
}

program
  .command('check [assets...]')
  .description('compare an asset across oracles and report whether they agree')
  .action((assets: string[], _opts, cmd: Command) => run(() => runCheck(assets, globals(cmd))));

program
  .command('snapshot <assets...>')
  .description('capture real prices into a fixture the testkit can load')
  .option('--out <path>', 'output file', 'fixtures/snapshot.json')
  .option('--records <n>', 'records per asset, 1 to 32', '1')
  .action((assets: string[], opts: { out: string; records: string }, cmd: Command) =>
    run(() => runSnapshot(assets, opts, globals(cmd))),
  );

program
  .command('status [assets...]')
  .description('show how the deployed router sees each source')
  .action((assets: string[], _opts, cmd: Command) => run(() => runStatus(assets, globals(cmd))));

program
  .command('deploy')
  .description('deploy a router for quorum.yaml, needs QUORUM_SECRET_KEY')
  .option('--yes', 'confirm a mainnet deployment')
  .option('--fund', 'fund the deployer with friendbot on testnet')
  .action((opts: { yes?: boolean; fund?: boolean }, cmd: Command) =>
    run(() => runDeploy(opts, globals(cmd))),
  );

program
  .command('demo')
  .description('deploy mocks, a router and a consumer on testnet and walk through failures')
  .action((_opts, cmd: Command) => run(() => runDemo(globals(cmd))));

await program.parseAsync(process.argv);

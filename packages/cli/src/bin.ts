#!/usr/bin/env node
import { cac } from 'cac';
import pc from 'picocolors';
import { runInit } from './commands/init.js';
import { runAdd } from './commands/add.js';
import { runList } from './commands/list.js';

const cli = cac('ccms');

cli
  .command('init', 'Create ccms.json + ccms.tokens.json in the current Astro project.')
  .option('--force', 'Overwrite existing files')
  .action(async (options: { force?: boolean }) => {
    try {
      await runInit({ force: !!options.force });
    } catch (err) {
      fail(err);
    }
  });

cli
  .command('add <element>', 'Install a registry element into the current project.')
  .option('--force', 'Overwrite existing files')
  .option('--dry-run', 'Show what would change without writing')
  .option('--skip-deps', 'Do not modify package.json')
  .action(
    async (
      element: string,
      options: { force?: boolean; dryRun?: boolean; skipDeps?: boolean },
    ) => {
      try {
        await runAdd(element, {
          force: !!options.force,
          dryRun: !!options.dryRun,
          skipDeps: !!options.skipDeps,
        });
      } catch (err) {
        fail(err);
      }
    },
  );

cli.command('list', 'List all available registry elements.').action(async () => {
  try {
    await runList();
  } catch (err) {
    fail(err);
  }
});

cli.help();
cli.version('0.0.1');

cli.parse();

function fail(err: unknown): never {
  const msg = err instanceof Error ? err.message : String(err);
  console.error(`\n${pc.red('error')} ${msg}`);
  process.exit(1);
}

/**
 * Application entrypoint for diskscope (both dev/tsx and Node.js SEA builds).
 */

import * as fs from 'node:fs/promises';
import { buildJsonReport } from './analysis/json.js';
import { formatHelpText, parseArgs } from './cli.js';
import { APP_NAME, APP_VERSION } from './constants.js';
import { scanDirectory } from './scanner/scanner.js';
import { TuiApp } from './tui/app.js';

async function main(): Promise<void> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    process.stderr.write(`${APP_NAME}: ${parsed.error}\nRun "${APP_NAME} --help" for usage.\n`);
    process.exitCode = 1;
    return;
  }

  const { options } = parsed;

  if (options.help) {
    process.stdout.write(`${formatHelpText()}\n`);
    return;
  }

  if (options.version) {
    process.stdout.write(`${APP_NAME} ${APP_VERSION}\n`);
    return;
  }

  const scanOptions = {
    rootPath: options.targetPath,
    followSymlinks: options.followSymlinks,
    crossFs: options.crossFs,
    concurrency: options.concurrency,
    maxDepth: options.maxDepth,
  };

  if (options.json) {
    const { root, progress } = await scanDirectory(scanOptions);
    const report = buildJsonReport(root, options.targetPath, progress, options.maxDepth);
    const serialized = `${JSON.stringify(report, null, 2)}\n`;
    if (options.outputPath !== null) {
      await fs.writeFile(options.outputPath, serialized, 'utf8');
      process.stdout.write(`Wrote JSON report to ${options.outputPath}\n`);
    } else {
      process.stdout.write(serialized);
    }
    return;
  }

  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    process.stderr.write(
      `${APP_NAME}: interactive TUI requires a TTY. Use --json for non-interactive output.\n`,
    );
    process.exitCode = 1;
    return;
  }

  const app = new TuiApp({
    scanOptions,
    sizeMode: options.sizeMode,
    byteUnit: options.byteUnit,
    viewMode: options.viewMode,
    ascii: options.ascii,
    noColor: options.noColor,
  });

  await app.run();
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message : String(err);
  process.stderr.write(`${APP_NAME}: fatal error: ${message}\n`);
  process.exitCode = 1;
});

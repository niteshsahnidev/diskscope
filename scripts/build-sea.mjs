#!/usr/bin/env node
/**
 * Builds a standalone Node.js Single Executable Application (SEA) for the current
 * host platform and architecture (Linux x64/arm64, macOS arm64/x64).
 *
 * Pipeline:
 * 1. Typecheck (`tsc --noEmit`)
 * 2. Bundle to a single minified CommonJS file via `esbuild` (`build/diskscope.sea.cjs`, no shebang)
 * 3. Generate SEA preparation blob (`node --experimental-sea-config sea-config.json`)
 * 4. Copy host `node` binary to `dist/diskscope-<platform>-<arch>`
 * 5. On macOS: remove original signature (`codesign --remove-signature`)
 * 6. Strip debug/symbol sections BEFORE injection when `strip` is available (~15.8 MiB saved on Linux)
 * 7. Inject blob with `postject` (adding `--macho-segment-name NODE_SEA` on macOS)
 * 8. On macOS: re-sign (`APPLE_SIGN_IDENTITY` or ad-hoc `-`)
 * 9. Mark executable and run a standalone `--version` smoke check
 */

import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath } from 'node:url';

const SEA_FUSE = 'NODE_SEA_FUSE_fce680ab2cc467b6e072b8b5df1996b2';
const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(SCRIPT_DIR, '..');
const BUILD_DIR = path.join(ROOT_DIR, 'build');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

function run(cmd, args, opts = {}) {
  console.log(`> ${cmd} ${args.join(' ')}`);
  execFileSync(cmd, args, {
    cwd: ROOT_DIR,
    stdio: 'inherit',
    ...opts,
  });
}

function hasCommand(cmd) {
  try {
    execFileSync('which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

function getPlatformTag() {
  const osName = process.platform;
  const arch = process.arch;
  if (osName !== 'linux' && osName !== 'darwin') {
    throw new Error(`Unsupported platform for this build script: ${osName} (${arch})`);
  }
  if (arch !== 'x64' && arch !== 'arm64') {
    throw new Error(`Unsupported architecture for this build script: ${osName} (${arch})`);
  }
  return `${osName}-${arch}`;
}

function main() {
  const tag = getPlatformTag();
  const isMac = process.platform === 'darwin';
  const outBinary = path.join(DIST_DIR, `diskscope-${tag}`);
  const seaBlob = path.join(BUILD_DIR, 'sea-prep.blob');
  const seaConfig = path.join(ROOT_DIR, 'sea-config.json');

  fs.mkdirSync(BUILD_DIR, { recursive: true });
  fs.mkdirSync(DIST_DIR, { recursive: true });

  console.log(`\nBuilding diskscope SEA for ${tag} using Node ${process.version}\n`);

  const npmBin = path.join(ROOT_DIR, 'node_modules', '.bin');
  const tscBin = path.join(npmBin, 'tsc');
  const esbuildBin = path.join(npmBin, 'esbuild');
  const postjectBin = path.join(npmBin, 'postject');

  run(tscBin, ['--noEmit']);
  run(esbuildBin, [
    'src/index.ts',
    '--bundle',
    '--platform=node',
    '--format=cjs',
    '--minify',
    '--target=node22',
    '--outfile=build/diskscope.sea.cjs',
  ]);

  run(process.execPath, ['--experimental-sea-config', seaConfig]);

  if (fs.existsSync(outBinary)) {
    fs.rmSync(outBinary, { force: true });
  }
  fs.copyFileSync(process.execPath, outBinary);
  fs.chmodSync(outBinary, 0o755);

  if (isMac) {
    run('codesign', ['--remove-signature', outBinary]);
  }

  // Strip debug/symbol tables BEFORE postject injection so NODE_SEA_BLOB is never touched.
  if (hasCommand('strip')) {
    const stripArgs = isMac ? ['-S', outBinary] : ['--strip-all', outBinary];
    try {
      run('strip', stripArgs);
    } catch {
      console.warn('Warning: strip failed; continuing with unstripped Node binary.');
    }
  } else {
    console.warn('Warning: `strip` not found; continuing with unstripped Node binary.');
  }

  const postjectArgs = [
    outBinary,
    'NODE_SEA_BLOB',
    seaBlob,
    '--sentinel-fuse',
    SEA_FUSE,
  ];
  if (isMac) {
    postjectArgs.push('--macho-segment-name', 'NODE_SEA');
  }
  run(postjectBin, postjectArgs);

  if (isMac) {
    const identity = process.env.APPLE_SIGN_IDENTITY || '-';
    run('codesign', ['--sign', identity, outBinary]);
    run('codesign', ['--verify', '--verbose', outBinary]);
  }

  fs.chmodSync(outBinary, 0o755);

  // Smoke-test the produced binary with minimal PATH to confirm it is standalone.
  console.log('\nRunning standalone smoke test...');
  const versionOut = execFileSync(outBinary, ['--version'], {
    env: { PATH: '/usr/bin:/bin' },
    encoding: 'utf8',
  }).trim();
  const stat = fs.statSync(outBinary);
  const sizeMb = (stat.size / (1024 * 1024)).toFixed(1);
  console.log(`OK: ${outBinary} (${sizeMb} MiB) -> "${versionOut}"`);
}

main();

import * as assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  findNodeByPath,
  hasError,
  isBrokenLink,
  isCycle,
  isDeduped,
  isDupRef,
  isHardlink,
  isHidden,
  isSymlink,
} from '../src/model/node.js';
import { rescanSubtree, scanDirectory } from '../src/scanner/scanner.js';
import { safeRealpath } from '../src/scanner/symlink.js';

const tempDirs: string[] = [];

function makeTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (!dir) continue;
    try {
      // Restore permissions on restricted test folders before removal.
      fs.chmodSync(dir, 0o700);
      const stack = [dir];
      while (stack.length > 0) {
        const cur = stack.pop();
        if (!cur) continue;
        for (const entry of fs.readdirSync(cur, { withFileTypes: true })) {
          const full = path.join(cur, entry.name);
          if (entry.isDirectory()) {
            try {
              fs.chmodSync(full, 0o700);
            } catch {
              // ignore
            }
            stack.push(full);
          }
        }
      }
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore cleanup failures
    }
  }
});

describe('scanner edge cases', () => {
  it('includes hidden files, hidden dirs, valid/broken symlinks, and hardlinks without double-counting', async () => {
    const root = makeTempDir('diskscope-basic-');
    fs.writeFileSync(path.join(root, '.env'), 'SECRET=1\n');
    const hiddenDir = path.join(root, '.cache');
    fs.mkdirSync(hiddenDir);
    fs.writeFileSync(path.join(hiddenDir, 'data.bin'), Buffer.alloc(4096, 1));

    const orig = path.join(root, 'orig.bin');
    fs.writeFileSync(orig, Buffer.alloc(16384, 7));
    const link = path.join(root, 'hard.bin');
    fs.linkSync(orig, link);

    fs.symlinkSync(orig, path.join(root, 'sym-file'));
    fs.symlinkSync(path.join(root, 'does-not-exist'), path.join(root, 'sym-broken'));

    const { root: tree } = await scanDirectory({
      rootPath: root,
      followSymlinks: false,
      crossFs: false,
      concurrency: 8,
      maxDepth: Infinity,
    });

    const children = new Map((tree.children ?? []).map((c) => [c.name, c]));
    assert.ok(children.has('.env'));
    assert.ok(isHidden(children.get('.env')!));
    assert.ok(children.has('.cache'));
    assert.ok(isHidden(children.get('.cache')!));

    const symFile = children.get('sym-file')!;
    assert.ok(isSymlink(symFile));
    assert.equal(isBrokenLink(symFile), false);

    const symBroken = children.get('sym-broken')!;
    assert.ok(isSymlink(symBroken));
    assert.ok(isBrokenLink(symBroken));

    const origNode = children.get('orig.bin')!;
    const hardNode = children.get('hard.bin')!;
    assert.ok(isHardlink(origNode));
    assert.ok(isHardlink(hardNode));
    assert.equal(isDeduped(origNode) !== isDeduped(hardNode), true);
  });

  it('prevents infinite loops on self-symlinks, mutual cycles, and diamond symlinks', async () => {
    const root = makeTempDir('diskscope-loops-');
    const dirA = path.join(root, 'a');
    const dirB = path.join(root, 'b');
    const shared = path.join(root, 'shared');
    fs.mkdirSync(dirA);
    fs.mkdirSync(dirB);
    fs.mkdirSync(shared);
    fs.writeFileSync(path.join(shared, 'payload.bin'), Buffer.alloc(8192, 3));

    // Self symlink inside a/
    fs.symlinkSync('.', path.join(dirA, 'self'));
    // Mutual cycle: a/to-b -> ../b, b/to-a -> ../a
    fs.symlinkSync('../b', path.join(dirA, 'to-b'));
    fs.symlinkSync('../a', path.join(dirB, 'to-a'));
    // Diamond reference: both a and b link to shared
    fs.symlinkSync('../shared', path.join(dirA, 'ref-shared-1'));
    fs.symlinkSync('../shared', path.join(dirB, 'ref-shared-2'));
    // Chained ELOOP symlink
    fs.symlinkSync('eloop-2', path.join(root, 'eloop-1'));
    fs.symlinkSync('eloop-1', path.join(root, 'eloop-2'));

    // 1. Default mode: symlinks are never descended into
    const defaultResult = await scanDirectory({
      rootPath: root,
      followSymlinks: false,
      crossFs: false,
      concurrency: 8,
      maxDepth: Infinity,
    });
    const eloopNode = (defaultResult.root.children ?? []).find((c) => c.name === 'eloop-1')!;
    assert.ok(isSymlink(eloopNode));
    assert.ok(isBrokenLink(eloopNode));
    assert.ok(isCycle(eloopNode));

    // 2. Follow mode: cycle and diamond guards prevent infinite/exponential traversal
    const followResult = await scanDirectory({
      rootPath: root,
      followSymlinks: true,
      crossFs: false,
      concurrency: 8,
      maxDepth: Infinity,
    });
    const aNode = (followResult.root.children ?? []).find((c) => c.name === 'a')!;
    const selfNode = (aNode.children ?? []).find((c) => c.name === 'self')!;
    assert.ok(isCycle(selfNode));

    // At least one reference to shared/ or mutual cycle must be marked IsDupRef or IsCycle.
    const allNodes = [followResult.root];
    let sawDupOrCycle = false;
    while (allNodes.length > 0) {
      const n = allNodes.pop()!;
      if (isDupRef(n) || isCycle(n)) sawDupOrCycle = true;
      for (const ch of n.children ?? []) allNodes.push(ch);
    }
    assert.ok(sawDupOrCycle);

    // 3. Canonical realpath jump resolves self-link cleanly without growing path
    const resolved = await safeRealpath(path.join(dirA, 'self'));
    assert.ok(resolved.path !== undefined);
    const targetNode = findNodeByPath(defaultResult.root, root, resolved.path);
    assert.equal(targetNode?.name, 'a');
  });

  it('reports sparse files with apparentBytes larger than diskBytes', async () => {
    const root = makeTempDir('diskscope-sparse-');
    const sparsePath = path.join(root, 'sparse.img');
    const fd = fs.openSync(sparsePath, 'w');
    fs.ftruncateSync(fd, 10 * 1024 * 1024);
    fs.closeSync(fd);

    const { root: tree } = await scanDirectory({
      rootPath: root,
      followSymlinks: false,
      crossFs: false,
      concurrency: 4,
      maxDepth: Infinity,
    });
    const sparseNode = (tree.children ?? []).find((c) => c.name === 'sparse.img')!;
    assert.equal(sparseNode.apparentBytes, 10 * 1024 * 1024);
    assert.ok(sparseNode.diskBytes < sparseNode.apparentBytes);
  });

  it('handles deeply nested directories iteratively without stack overflow', async () => {
    const root = makeTempDir('diskscope-deep-');
    let cur = root;
    const depth = 120;
    for (let i = 0; i < depth; i++) {
      cur = path.join(cur, `d${i}`);
      fs.mkdirSync(cur);
    }
    fs.writeFileSync(path.join(cur, 'bottom.txt'), 'hi');

    const { root: tree } = await scanDirectory({
      rootPath: root,
      followSymlinks: false,
      crossFs: false,
      concurrency: 4,
      maxDepth: Infinity,
    });
    assert.equal(tree.dirCount, depth);
    assert.equal(tree.fileCount, 1);
  });

  it('handles unreadable directories gracefully without crashing (when non-root)', async () => {
    if (typeof process.getuid === 'function' && process.getuid() === 0) {
      return; // root ignores chmod 0o000
    }
    const root = makeTempDir('diskscope-eacces-');
    const locked = path.join(root, 'locked');
    fs.mkdirSync(locked);
    fs.writeFileSync(path.join(locked, 'secret.txt'), 'hidden');
    fs.chmodSync(locked, 0o000);

    const { root: tree } = await scanDirectory({
      rootPath: root,
      followSymlinks: false,
      crossFs: false,
      concurrency: 4,
      maxDepth: Infinity,
    });
    const lockedNode = (tree.children ?? []).find((c) => c.name === 'locked')!;
    assert.ok(hasError(lockedNode));
    assert.equal(lockedNode.errorCode, 'EACCES');
    assert.ok(tree.errorCount >= 1);
  });

  it('keeps hardlink deduplication accurate after subtree rescan', async () => {
    const root = makeTempDir('diskscope-rescan-');
    const subA = path.join(root, 'subA');
    const subB = path.join(root, 'subB');
    fs.mkdirSync(subA);
    fs.mkdirSync(subB);

    const fileA = path.join(subA, 'shared.bin');
    fs.writeFileSync(fileA, Buffer.alloc(16384, 2));
    fs.linkSync(fileA, path.join(subB, 'shared.bin'));

    const opts = {
      rootPath: root,
      followSymlinks: false,
      crossFs: false,
      concurrency: 4,
      maxDepth: Infinity,
    };
    const { root: tree } = await scanDirectory(opts);
    const initialDisk = tree.diskBytes;

    // Add a new file in subB and rescan only subB
    fs.writeFileSync(path.join(subB, 'extra.bin'), Buffer.alloc(8192, 5));
    const subBNode = (tree.children ?? []).find((c) => c.name === 'subB')!;
    await rescanSubtree(tree, root, subBNode, opts);

    assert.ok(tree.diskBytes > initialDisk);
    assert.equal(tree.fileCount, 3);

    // Ensure exactly one copy of shared.bin is counted as non-deduped
    const allShared: boolean[] = [];
    const stack = [tree];
    while (stack.length > 0) {
      const n = stack.pop()!;
      if (n.name === 'shared.bin') allShared.push(isDeduped(n));
      for (const ch of n.children ?? []) stack.push(ch);
    }
    assert.equal(allShared.length, 2);
    assert.equal(allShared.filter((d) => !d).length, 1);
  });

  it('supports early cancellation via AbortController', async () => {
    const root = makeTempDir('diskscope-cancel-');
    for (let i = 0; i < 20; i++) {
      fs.writeFileSync(path.join(root, `f${i}.txt`), 'x');
    }
    const abort = new AbortController();
    abort.abort();

    const result = await scanDirectory(
      {
        rootPath: root,
        followSymlinks: false,
        crossFs: false,
        concurrency: 2,
        maxDepth: Infinity,
      },
      abort.signal,
    );
    assert.equal(result.progress.cancelled, true);
  });
});

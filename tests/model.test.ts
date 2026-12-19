import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { rededupTreeHardlinks } from '../src/model/hardlink.js';
import { createNode, findNodeByPath, getNodePath, isDeduped } from '../src/model/node.js';
import { getSortedChildren, rollupTreeSizes } from '../src/model/size.js';
import { EntryFlags } from '../src/model/types.js';

describe('model rollup & sorting', () => {
  it('rolls up disk, apparent, and item counts iteratively', () => {
    const root = createNode({ name: 'root', parent: null, flags: EntryFlags.IsDir, ownDiskBytes: 4096 });
    const sub = createNode({ name: 'sub', parent: root, flags: EntryFlags.IsDir, ownDiskBytes: 4096 });
    const f1 = createNode({
      name: 'a.bin',
      parent: sub,
      ownDiskBytes: 8192,
      ownApparentBytes: 10000,
    });
    const f2 = createNode({
      name: 'b.bin',
      parent: root,
      flags: EntryFlags.IsHardlink,
      ownDiskBytes: 4096,
      ownApparentBytes: 4096,
      devInoKey: '1:99',
      nlink: 2,
    });
    const f3 = createNode({
      name: 'c.bin',
      parent: sub,
      flags: EntryFlags.IsHardlink,
      ownDiskBytes: 4096,
      ownApparentBytes: 4096,
      devInoKey: '1:99',
      nlink: 2,
    });

    sub.children = [f1, f3];
    root.children = [sub, f2];

    rededupTreeHardlinks(root);
    rollupTreeSizes(root);

    // Deterministic DFS order: f1, f3 (first hardlink counted), f2 (deduped!)
    assert.equal(isDeduped(f3), false);
    assert.equal(isDeduped(f2), true);
    assert.equal(root.diskBytes, 4096 + 4096 + 8192 + 4096);
    assert.equal(root.apparentBytes, 10000 + 4096 + 4096);
    assert.equal(root.fileCount, 3);
    assert.equal(root.dirCount, 1);
  });

  it('sorts children by size, name, and items cleanly', () => {
    const root = createNode({ name: 'root', parent: null, flags: EntryFlags.IsDir });
    const small = createNode({ name: 'a.txt', parent: root, ownDiskBytes: 100 });
    const large = createNode({ name: 'z.bin', parent: root, ownDiskBytes: 5000 });
    root.children = [small, large];
    rollupTreeSizes(root);

    const bySizeDesc = getSortedChildren(root, 'size', 'desc', 'disk');
    assert.deepEqual(bySizeDesc.map((n) => n.name), ['z.bin', 'a.txt']);

    const byNameAsc = getSortedChildren(root, 'name', 'asc', 'disk');
    assert.deepEqual(byNameAsc.map((n) => n.name), ['a.txt', 'z.bin']);
  });

  it('reconstructs paths and locates canonical nodes inside root', () => {
    const root = createNode({ name: 'root', parent: null, flags: EntryFlags.IsDir });
    const sub = createNode({ name: 'dir', parent: root, flags: EntryFlags.IsDir });
    const leaf = createNode({ name: 'file.txt', parent: sub });
    sub.children = [leaf];
    root.children = [sub];

    assert.equal(getNodePath(leaf, '/tmp/root'), '/tmp/root/dir/file.txt');
    assert.equal(findNodeByPath(root, '/tmp/root', '/tmp/root/dir'), sub);
    assert.equal(findNodeByPath(root, '/tmp/root', '/tmp/root'), root);
    assert.equal(findNodeByPath(root, '/tmp/root', '/etc/passwd'), null);
  });
});

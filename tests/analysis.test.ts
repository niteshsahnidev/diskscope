import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildInspectorReport } from '../src/analysis/inspector.js';
import { buildJsonReport } from '../src/analysis/json.js';
import { createNode } from '../src/model/node.js';
import { rollupTreeSizes } from '../src/model/size.js';
import { EntryFlags } from '../src/model/types.js';

describe('analysis modules', () => {
  it('computes extension breakdown, dotfiles, and top largest files', () => {
    const root = createNode({ name: 'proj', parent: null, flags: EntryFlags.IsDir });
    const src = createNode({ name: 'src', parent: root, flags: EntryFlags.IsDir });
    const big = createNode({ name: 'bundle.js', parent: root, ownDiskBytes: 9000, ownApparentBytes: 9000 });
    const ts1 = createNode({ name: 'a.ts', parent: src, ownDiskBytes: 2000, ownApparentBytes: 2000 });
    const ts2 = createNode({ name: 'b.ts', parent: src, ownDiskBytes: 3000, ownApparentBytes: 3000 });
    const dot = createNode({ name: '.env', parent: root, flags: EntryFlags.IsHidden, ownDiskBytes: 512, ownApparentBytes: 120 });

    src.children = [ts1, ts2];
    root.children = [src, big, dot];
    rollupTreeSizes(root);

    const report = buildInspectorReport(root, '/tmp/proj', 'disk');
    assert.equal(report.hiddenCount, 1);
    assert.equal(report.maxDepth, 1);
    assert.equal(report.topExtensions[0]?.extension, '.js');
    assert.equal(report.topExtensions[1]?.extension, '.ts');
    assert.equal(report.topExtensions[1]?.fileCount, 2);
    assert.equal(report.topExtensions[2]?.extension, '[dotfile]');
    assert.equal(report.largestFiles[0]?.node.name, 'bundle.js');

    const json = buildJsonReport(root, '/tmp/proj', {
      scannedEntries: 5,
      scannedDirs: 2,
      totalDiskBytes: root.diskBytes,
      totalApparentBytes: root.apparentBytes,
      errorCount: 0,
      currentPath: '/tmp/proj',
      elapsedMs: 12,
      cancelled: false,
      done: true,
    });
    assert.equal(json.summary.fileCount, 4);
    assert.equal(json.tree.children?.length, 3);
  });
});

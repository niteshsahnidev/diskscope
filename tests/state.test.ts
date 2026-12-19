import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createNode } from '../src/model/node.js';
import { rollupTreeSizes } from '../src/model/size.js';
import { EntryFlags } from '../src/model/types.js';
import { buildVisibleRows } from '../src/tui/rows.js';
import {
  collapseAllDirs,
  createInitialState,
  cycleSort,
  jumpToCanonicalDir,
  navigateIntoDir,
  navigateUp,
  toggleExpandNode,
} from '../src/tui/state.js';

function makeSampleState() {
  const root = createNode({ name: 'root', parent: null, flags: EntryFlags.IsDir });
  const docs = createNode({ name: 'docs', parent: root, flags: EntryFlags.IsDir });
  const guide = createNode({ name: 'guide.md', parent: docs, ownDiskBytes: 2048, ownApparentBytes: 1500 });
  const symSelf = createNode({
    name: 'self',
    parent: docs,
    flags: EntryFlags.IsSymlink,
    linkTarget: '.',
  });
  const big = createNode({ name: 'video.mp4', parent: root, ownDiskBytes: 8192, ownApparentBytes: 8192 });

  docs.children = [guide, symSelf];
  root.children = [docs, big];
  rollupTreeSizes(root);

  return {
    root,
    docs,
    guide,
    symSelf,
    big,
    state: createInitialState({
      root,
      rootPath: '/tmp/root',
      sizeMode: 'disk',
      byteUnit: 'iec',
      viewMode: 'list',
      ascii: false,
      progress: {
        scannedEntries: 4,
        scannedDirs: 2,
        totalDiskBytes: root.diskBytes,
        totalApparentBytes: root.apparentBytes,
        errorCount: 0,
        currentPath: '/tmp/root',
        elapsedMs: 10,
        cancelled: false,
        done: true,
      },
      scanning: false,
    }),
  };
}

describe('tui state transitions', () => {
  it('supports drill-down navigation and remembers cursor name', () => {
    const { state, docs } = makeSampleState();
    navigateIntoDir(state, docs, 'docs');
    assert.equal(state.currentDir, docs);

    const restored = navigateUp(state);
    assert.equal(state.currentDir.name, 'root');
    assert.equal(restored, 'docs');
  });

  it('refuses to expand symlinks inline in tree mode', () => {
    const { state, docs, symSelf } = makeSampleState();
    state.viewMode = 'tree';

    assert.equal(toggleExpandNode(state, symSelf), false);
    assert.equal(toggleExpandNode(state, docs), true);

    const rowsExpanded = buildVisibleRows(state);
    assert.equal(rowsExpanded.length, 5);

    collapseAllDirs(state);
    const rowsCollapsed = buildVisibleRows(state);
    assert.equal(rowsCollapsed.length, 3);
  });

  it('tracks canonical symlink jumps on a return stack', () => {
    const { state, docs, root } = makeSampleState();
    navigateIntoDir(state, docs, 'docs');
    jumpToCanonicalDir(state, root, 'up');
    assert.equal(state.currentDir, root);

    const backName = navigateUp(state);
    assert.equal(state.currentDir, docs);
    assert.equal(backName, 'up');
  });

  it('cycles sort fields and reverses direction', () => {
    const { state } = makeSampleState();
    assert.equal(state.sortField, 'size');
    assert.equal(state.sortDirection, 'desc');

    cycleSort(state, false);
    assert.equal(state.sortField, 'name');
    assert.equal(state.sortDirection, 'asc');

    cycleSort(state, true);
    assert.equal(state.sortDirection, 'desc');
  });
});

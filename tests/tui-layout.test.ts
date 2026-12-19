import * as assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildInspectorReport } from '../src/analysis/inspector.js';
import { createNode } from '../src/model/node.js';
import { rollupTreeSizes } from '../src/model/size.js';
import { EntryFlags } from '../src/model/types.js';
import { createPalette } from '../src/tui/ansi.js';
import { renderFrame } from '../src/tui/layout.js';
import { buildVisibleRows } from '../src/tui/rows.js';
import { createInitialState } from '../src/tui/state.js';

describe('tui layout rendering', () => {
  it('renders list, tree, inspector, help, and narrow terminal safely without leaking raw ANSI from filenames', () => {
    const root = createNode({ name: 'root', parent: null, flags: EntryFlags.IsDir });
    const sub = createNode({ name: '.secret', parent: root, flags: EntryFlags.IsDir | EntryFlags.IsHidden });
    const evil = createNode({ name: 'evil\x1b[31mfile', parent: sub, ownDiskBytes: 4096, ownApparentBytes: 100 });
    const sym = createNode({ name: 'loop', parent: root, flags: EntryFlags.IsSymlink | EntryFlags.IsCycle, linkTarget: '.' });

    sub.children = [evil];
    root.children = [sub, sym];
    rollupTreeSizes(root);

    const state = createInitialState({
      root,
      rootPath: '/tmp/root',
      sizeMode: 'disk',
      byteUnit: 'iec',
      viewMode: 'list',
      ascii: false,
      progress: {
        scannedEntries: 3,
        scannedDirs: 2,
        totalDiskBytes: root.diskBytes,
        totalApparentBytes: root.apparentBytes,
        errorCount: 0,
        currentPath: '/tmp/root',
        elapsedMs: 42,
        cancelled: false,
        done: true,
      },
      scanning: false,
    });
    const palette = createPalette(false);

    // List frame
    const listLines = renderFrame(state, buildVisibleRows(state), { rows: 16, cols: 96 }, palette);
    assert.equal(listLines.length, 16);
    assert.ok(listLines.some((l) => l.includes('.secret/') && l.includes('[hidden]')));
    assert.ok(listLines.some((l) => l.includes('loop -> .') && l.includes('[cycle]')));

    // Tree frame with expanded hidden dir containing ANSI-injected filename
    state.viewMode = 'tree';
    state.expandedDirs.add(sub);
    const treeLines = renderFrame(state, buildVisibleRows(state), { rows: 16, cols: 96 }, palette);
    assert.ok(treeLines.some((l) => l.includes('├──') || l.includes('└──')));
    assert.equal(treeLines.some((l) => l.includes('\x1b[31m')), false);

    // Inspector overlay
    state.overlay = 'inspector';
    state.inspectorReport = buildInspectorReport(root, '/tmp/root', 'disk');
    const inspectorLines = renderFrame(state, buildVisibleRows(state), { rows: 16, cols: 96 }, palette);
    assert.ok(inspectorLines.some((l) => l.includes('Inspector')));
    assert.ok(inspectorLines.some((l) => l.includes('Top File Types')));

    // Help overlay
    state.overlay = 'help';
    const helpLines = renderFrame(state, buildVisibleRows(state), { rows: 16, cols: 96 }, palette);
    assert.ok(helpLines.some((l) => l.includes('Keyboard Shortcuts')));

    // Narrow terminal fallback
    const narrowLines = renderFrame(state, [], { rows: 8, cols: 30 }, palette);
    assert.ok(narrowLines[0]?.includes('Terminal too small'));
  });
});

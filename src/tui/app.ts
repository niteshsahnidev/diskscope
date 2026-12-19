/**
 * Main interactive TUI application orchestrating Scanner, Input, State, and Screen.
 * Guarantees clean terminal restoration on exit, Ctrl+C, SIGTERM, and errors.
 */

import * as path from 'node:path';
import { buildInspectorReport } from '../analysis/inspector.js';
import { findNodeByPath, getNodePath, isDir, isSymlink } from '../model/node.js';
import { rescanSubtree, scanDirectory } from '../scanner/scanner.js';
import { probeSymlink, safeRealpath } from '../scanner/symlink.js';
import type { ByteUnit, EntryNode, ScanOptions, SizeMode, ViewMode } from '../model/types.js';
import { EntryFlags } from '../model/types.js';
import { createPalette, shouldUseColor } from './ansi.js';
import { InputController } from './input.js';
import type { UiAction } from './keybindings.js';
import { getViewportHeight, renderFrame } from './layout.js';
import { buildVisibleRows, type VisibleRow } from './rows.js';
import { Screen } from './screen.js';
import {
  clampViewport,
  collapseAllDirs,
  createInitialState,
  cycleSort,
  jumpToCanonicalDir,
  navigateIntoDir,
  navigateUp,
  setToast,
  toggleExpandNode,
  type TuiState,
} from './state.js';

export interface AppOptions {
  scanOptions: ScanOptions;
  sizeMode: SizeMode;
  byteUnit: ByteUnit;
  viewMode: ViewMode;
  ascii: boolean;
  noColor: boolean;
}

export class TuiApp {
  private readonly screen = new Screen(process.stdout);
  private readonly input = new InputController(process.stdin);
  private readonly palette;
  private state: TuiState;
  private visibleRows: VisibleRow[] = [];
  private scanAbort: AbortController | null = null;
  private quitResolve: (() => void) | null = null;
  private disposed = false;

  constructor(private readonly options: AppOptions) {
    const rootPath = path.resolve(options.scanOptions.rootPath);
    const placeholderRoot: EntryNode = {
      name: path.basename(rootPath) || rootPath,
      parent: null,
      flags: EntryFlags.IsDir,
      diskBytes: 0,
      apparentBytes: 0,
      ownDiskBytes: 0,
      ownApparentBytes: 0,
      fileCount: 0,
      dirCount: 0,
      symlinkCount: 0,
      errorCount: 0,
      mtimeMs: 0,
      mode: 0,
      children: [],
    };

    this.palette = createPalette(shouldUseColor(options.noColor, process.stdout));
    this.state = createInitialState({
      root: placeholderRoot,
      rootPath,
      sizeMode: options.sizeMode,
      byteUnit: options.byteUnit,
      viewMode: options.viewMode,
      ascii: options.ascii,
      progress: {
        scannedEntries: 0,
        scannedDirs: 0,
        totalDiskBytes: 0,
        totalApparentBytes: 0,
        errorCount: 0,
        currentPath: rootPath,
        elapsedMs: 0,
        cancelled: false,
        done: false,
      },
      scanning: true,
    });
  }

  async run(): Promise<void> {
    const onSignal = (): void => {
      this.shutdown();
    };
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);

    try {
      this.screen.enter(() => this.redraw());
      this.input.start(
        () => this.state.searchActive,
        (action) => {
          void this.handleAction(action);
        },
      );

      this.redraw();
      void this.startInitialScan();

      await new Promise<void>((resolve) => {
        this.quitResolve = resolve;
      });
    } finally {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
      this.cleanup();
    }
  }

  private async startInitialScan(): Promise<void> {
    const abort = new AbortController();
    this.scanAbort = abort;
    this.state.scanning = true;

    try {
      const result = await scanDirectory(
        {
          ...this.options.scanOptions,
          rootPath: this.state.rootPath,
        },
        abort.signal,
        (progress) => {
          if (this.disposed) return;
          this.state.progress = progress;
          this.redraw();
        },
      );

      if (this.disposed) return;

      this.state.root = result.root;
      this.state.currentDir = result.root;
      this.state.expandedDirs.clear();
      this.state.expandedDirs.add(result.root);
      this.state.progress = result.progress;
      this.state.scanning = false;
      this.state.cursor = 0;
      this.state.scrollOffset = 0;
      this.redraw();
    } catch (err) {
      if (this.disposed) return;
      this.state.scanning = false;
      const msg = err instanceof Error ? err.message : String(err);
      setToast(this.state, `Scan failed: ${msg}`);
      this.redraw();
    } finally {
      if (this.scanAbort === abort) {
        this.scanAbort = null;
      }
    }
  }

  private async startRescanCurrent(): Promise<void> {
    if (this.state.scanning) {
      setToast(this.state, 'Scan already running — press Esc to cancel first.');
      this.redraw();
      return;
    }

    const abort = new AbortController();
    this.scanAbort = abort;
    this.state.scanning = true;
    const target = this.state.currentDir;
    setToast(this.state, `Rescanning ${target.name}/…`);
    this.redraw();

    try {
      const progress = await rescanSubtree(
        this.state.root,
        this.state.rootPath,
        target,
        this.options.scanOptions,
        abort.signal,
        (p) => {
          if (this.disposed) return;
          this.state.progress = p;
          this.redraw();
        },
      );

      if (this.disposed) return;
      this.state.progress = progress;
      this.state.scanning = false;
      setToast(this.state, `Rescan complete (${target.name}/).`);
      this.redraw();
    } catch (err) {
      if (this.disposed) return;
      this.state.scanning = false;
      const msg = err instanceof Error ? err.message : String(err);
      setToast(this.state, `Rescan failed: ${msg}`);
      this.redraw();
    } finally {
      if (this.scanAbort === abort) {
        this.scanAbort = null;
      }
    }
  }

  private async openInspector(): Promise<void> {
    const selected = this.visibleRows[this.state.cursor]?.node ?? this.state.currentDir;
    this.state.overlay = 'inspector';
    this.state.inspectorScroll = 0;
    this.state.inspectorReport = buildInspectorReport(
      selected,
      this.state.rootPath,
      this.state.sizeMode,
    );
    this.redraw();

    if (isSymlink(selected)) {
      const linkPath = getNodePath(selected, this.state.rootPath);
      const info = await probeSymlink(linkPath, selected.linkTarget);
      if (this.disposed || this.state.overlay !== 'inspector') return;
      if (this.state.inspectorReport?.node === selected) {
        this.state.inspectorReport = buildInspectorReport(
          selected,
          this.state.rootPath,
          this.state.sizeMode,
          info,
        );
        this.redraw();
      }
    }
  }

  private async handleEnter(): Promise<void> {
    const row = this.visibleRows[this.state.cursor];
    if (!row) return;
    const node = row.node;

    if (isSymlink(node)) {
      await this.handleSymlinkEnter(node);
      return;
    }

    if (isDir(node)) {
      if (this.state.viewMode === 'tree' && node === this.state.currentDir) {
        return;
      }
      navigateIntoDir(this.state, node, node.name);
      this.redraw();
    } else {
      await this.openInspector();
    }
  }

  private async handleSymlinkEnter(node: EntryNode): Promise<void> {
    const linkPath = getNodePath(node, this.state.rootPath);
    const resolved = await safeRealpath(linkPath);
    if (this.disposed) return;

    if (resolved.path === undefined) {
      setToast(this.state, `Cannot follow symlink (${resolved.errorCode ?? 'ENOENT'}).`);
      this.redraw();
      return;
    }

    const existing = findNodeByPath(this.state.root, this.state.rootPath, resolved.path);
    if (existing !== null && isDir(existing)) {
      if (existing === this.state.currentDir) {
        setToast(this.state, `Already at canonical target: ${resolved.path}`);
      } else {
        jumpToCanonicalDir(this.state, existing, node.name);
        setToast(this.state, `Jumped to canonical path: ${resolved.path}`);
      }
      this.redraw();
      return;
    }

    // Target is outside the scanned root (or is a file): open Inspector with details.
    await this.openInspector();
    setToast(this.state, `External target: ${resolved.path}`);
    this.redraw();
  }

  private restoreCursorByName(targetName: string | undefined): void {
    if (targetName === undefined) return;
    this.visibleRows = buildVisibleRows(this.state);
    const idx = this.visibleRows.findIndex((r) => r.node.name === targetName);
    if (idx >= 0) {
      this.state.cursor = idx;
    }
  }

  private async handleAction(action: UiAction): Promise<void> {
    if (this.disposed) return;

    if (this.state.overlay !== 'none') {
      switch (action.type) {
        case 'quit':
        case 'escape':
          this.state.overlay = 'none';
          this.redraw();
          return;
        case 'toggleInspector':
          this.state.overlay = this.state.overlay === 'inspector' ? 'none' : 'inspector';
          this.redraw();
          return;
        case 'toggleHelp':
          this.state.overlay = this.state.overlay === 'help' ? 'none' : 'help';
          this.redraw();
          return;
        case 'move':
          this.state.inspectorScroll = Math.max(0, this.state.inspectorScroll + action.delta);
          this.redraw();
          return;
        case 'page':
          this.state.inspectorScroll = Math.max(
            0,
            this.state.inspectorScroll + (action.direction === 'down' ? 10 : -10),
          );
          this.redraw();
          return;
        default:
          return;
      }
    }

    const viewportHeight = getViewportHeight(this.screen.getSize().rows);

    switch (action.type) {
      case 'quit':
        this.shutdown();
        return;
      case 'escape':
        if (this.state.searchActive) {
          this.state.searchActive = false;
          this.state.searchQuery = '';
        } else if (this.state.searchQuery.length > 0) {
          this.state.searchQuery = '';
        } else if (this.scanAbort !== null) {
          this.scanAbort.abort();
          setToast(this.state, 'Scan cancelled — showing partial results.');
        }
        this.redraw();
        return;
      case 'move':
        this.state.cursor += action.delta;
        this.redraw();
        return;
      case 'page': {
        const step = Math.max(1, Math.floor(viewportHeight * 0.8));
        this.state.cursor += action.direction === 'down' ? step : -step;
        this.redraw();
        return;
      }
      case 'jumpEdge':
        this.state.cursor = action.edge === 'top' ? 0 : Math.max(0, this.visibleRows.length - 1);
        this.redraw();
        return;
      case 'enter':
        await this.handleEnter();
        return;
      case 'back': {
        const restoreName = navigateUp(this.state);
        this.restoreCursorByName(restoreName);
        this.redraw();
        return;
      }
      case 'toggleView':
        this.state.viewMode = this.state.viewMode === 'list' ? 'tree' : 'list';
        this.state.cursor = 0;
        this.state.scrollOffset = 0;
        this.redraw();
        return;
      case 'toggleExpand': {
        if (this.state.viewMode !== 'tree') {
          await this.handleEnter();
          return;
        }
        const row = this.visibleRows[this.state.cursor];
        if (row && !toggleExpandNode(this.state, row.node) && isSymlink(row.node)) {
          setToast(this.state, 'Symlinks are never expanded inline (press Enter to inspect/jump).');
        }
        this.redraw();
        return;
      }
      case 'collapseAll':
        collapseAllDirs(this.state);
        this.state.cursor = 0;
        this.state.scrollOffset = 0;
        this.redraw();
        return;
      case 'cycleSort':
        cycleSort(this.state, action.reverse);
        this.redraw();
        return;
      case 'toggleSizeMode':
        this.state.sizeMode = this.state.sizeMode === 'disk' ? 'apparent' : 'disk';
        this.redraw();
        return;
      case 'toggleByteUnit':
        this.state.byteUnit = this.state.byteUnit === 'iec' ? 'si' : 'iec';
        this.redraw();
        return;
      case 'toggleHiddenBadges':
        this.state.showHiddenBadges = !this.state.showHiddenBadges;
        setToast(
          this.state,
          this.state.showHiddenBadges
            ? 'Hidden badges shown (hidden files are always included).'
            : 'Hidden badges muted (hidden files are still included).',
        );
        this.redraw();
        return;
      case 'toggleInspector':
        await this.openInspector();
        return;
      case 'toggleHelp':
        this.state.overlay = 'help';
        this.state.inspectorScroll = 0;
        this.redraw();
        return;
      case 'startSearch':
        this.state.searchActive = true;
        this.redraw();
        return;
      case 'searchChar':
        this.state.searchQuery += action.ch;
        this.state.cursor = 0;
        this.state.scrollOffset = 0;
        this.redraw();
        return;
      case 'searchBackspace':
        this.state.searchQuery = this.state.searchQuery.slice(0, -1);
        this.state.cursor = 0;
        this.state.scrollOffset = 0;
        this.redraw();
        return;
      case 'searchCommit':
        this.state.searchActive = false;
        this.redraw();
        return;
      case 'rescan':
        await this.startRescanCurrent();
        return;
    }
  }

  private redraw(): void {
    if (this.disposed) return;
    const size = this.screen.getSize();
    this.visibleRows = buildVisibleRows(this.state);
    clampViewport(this.state, this.visibleRows.length, getViewportHeight(size.rows));
    const lines = renderFrame(this.state, this.visibleRows, size, this.palette);
    this.screen.render(lines);
  }

  private shutdown(): void {
    if (this.disposed) return;
    this.cleanup();
    this.quitResolve?.();
    this.quitResolve = null;
  }

  private cleanup(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.scanAbort?.abort();
    this.scanAbort = null;
    this.input.dispose();
    this.screen.exit();
  }
}

/**
 * Pure frame composer turning TuiState + VisibleRow[] into terminal lines.
 * Separated from terminal I/O so layouts are cleanly testable without a TTY.
 */

import {
  APP_NAME,
  BAR_WIDTH_COMPACT,
  BAR_WIDTH_STANDARD,
  ITEMS_COL_WIDTH,
  MIN_TERMINAL_COLS,
  MIN_TERMINAL_ROWS,
  SIZE_COL_WIDTH,
} from '../constants.js';
import { getExtensionBytes } from '../analysis/inspector.js';
import {
  getNodePath,
  hasError,
  isBrokenLink,
  isCycle,
  isDeduped,
  isDir,
  isDupRef,
  isHardlink,
  isHidden,
  isMountPoint,
  isSpecial,
  isSymlink,
} from '../model/node.js';
import type { EntryNode, InspectorReport } from '../model/types.js';
import {
  formatBytes,
  formatCount,
  formatDuration,
  formatMode,
  formatPercent,
  formatTimestamp,
  renderBar,
} from '../util/format.js';
import {
  padLeftToWidth,
  padRightToWidth,
  sanitizeText,
  stringWidth,
  truncateMiddle,
  truncateToWidth,
} from '../util/text.js';
import type { Palette } from './ansi.js';
import type { VisibleRow } from './rows.js';
import type { TerminalSize } from './screen.js';
import { getActiveToast, type TuiState } from './state.js';

/** Builds concise status badges for special filesystem entries. */
function buildBadges(node: EntryNode, showHiddenBadges: boolean): string[] {
  const badges: string[] = [];
  if (isCycle(node)) badges.push('[cycle]');
  if (isDupRef(node)) badges.push('[dup-ref]');
  if (isBrokenLink(node)) badges.push('[broken]');
  else if (isSymlink(node)) badges.push('[symlink]');
  if (isMountPoint(node)) badges.push('[mount]');
  if (isSpecial(node)) badges.push('[special]');
  if (isHardlink(node)) {
    const label = isDeduped(node)
      ? `[hardlink x${node.nlink ?? 2} dedup]`
      : `[hardlink x${node.nlink ?? 2}]`;
    badges.push(label);
  }
  if (hasError(node)) {
    badges.push(`[${node.errorCode ?? 'ERR'}]`);
  } else if (isDir(node) && node.errorCount > 0) {
    badges.push(`[${node.errorCount} err]`);
  }
  if (showHiddenBadges && isHidden(node)) badges.push('[hidden]');
  return badges;
}

function buildDivider(cols: number, ascii: boolean, palette: Palette): string {
  const ch = ascii ? '-' : '─';
  return palette.dim(ch.repeat(Math.max(1, cols)));
}

function buildHeaderLine(state: TuiState, cols: number, palette: Palette): string {
  const modeBadge = state.sizeMode === 'disk' ? '[DISK]' : '[APPARENT]';
  const viewBadge = state.viewMode === 'tree' ? '[TREE]' : '[LIST]';
  const statusBadge = state.scanning
    ? `[SCAN ${formatCount(state.progress.scannedEntries)} · ${formatDuration(state.progress.elapsedMs)}]`
    : state.progress.cancelled
      ? `[PARTIAL ${formatDuration(state.progress.elapsedMs)}]`
      : `[DONE ${formatDuration(state.progress.elapsedMs)}]`;

  const leftTitle = ` ${APP_NAME}  `;
  const rightMeta = ` ${viewBadge} ${modeBadge} ${statusBadge} `;
  const pathBudget = Math.max(8, cols - stringWidth(leftTitle) - stringWidth(rightMeta));
  const currentPath = sanitizeText(getNodePath(state.currentDir, state.rootPath));
  const truncatedPath = truncateMiddle(currentPath, pathBudget);

  const raw = padRightToWidth(`${leftTitle}${truncatedPath}`, Math.max(0, cols - stringWidth(rightMeta))) + rightMeta;
  return palette.headerBg(truncateToWidth(raw, cols));
}

function buildColumnHeader(cols: number, barWidth: number, state: TuiState, palette: Palette): string {
  const arrow = state.sortDirection === 'desc' ? '↓' : '↑';
  const sizeLabel = state.sortField === 'size' ? `Size ${arrow}` : 'Size';
  const itemsLabel = state.sortField === 'items' ? `Items ${arrow}` : 'Items';
  const nameLabel = state.sortField === 'name' ? `Name ${arrow}` : state.sortField === 'mtime' ? `Name (mtime ${arrow})` : 'Name';

  const header =
    `  ${padLeftToWidth(sizeLabel, SIZE_COL_WIDTH)}  ` +
    `${padRightToWidth('Share', barWidth)}  ` +
    `${padLeftToWidth(itemsLabel, ITEMS_COL_WIDTH)}  ` +
    nameLabel;
  return palette.dim(truncateToWidth(header, cols));
}

function formatRowLine(
  row: VisibleRow,
  isSelected: boolean,
  cols: number,
  barWidth: number,
  state: TuiState,
  palette: Palette,
): string {
  const node = row.node;
  const cursorGlyph = isSelected ? (state.ascii ? '> ' : '▸ ') : '  ';
  const sizeText = padLeftToWidth(formatBytes(row.bytes, state.byteUnit), SIZE_COL_WIDTH);

  const barRaw = renderBar(row.share, barWidth, state.ascii);
  const barStyled = isSelected ? barRaw : `${palette.barFill(barRaw.replace(/[░-]+$/g, ''))}${palette.barEmpty(barRaw.match(/[░-]+$/)?.[0] ?? '')}`;

  const itemsText = padLeftToWidth(
    isDir(node) && !isSymlink(node) ? formatCount(row.items) : '',
    ITEMS_COL_WIDTH,
  );

  let expandGlyph = '';
  if (state.viewMode === 'tree' && isDir(node) && !isSymlink(node)) {
    expandGlyph = row.expanded
      ? (state.ascii ? 'v ' : '▾ ')
      : (state.ascii ? '> ' : '▸ ');
  }

  const cleanName = sanitizeText(node.name) + (isDir(node) && !isSymlink(node) ? '/' : '');
  const linkSuffix = isSymlink(node) && node.linkTarget !== undefined
    ? ` -> ${sanitizeText(node.linkTarget)}`
    : '';
  const badges = buildBadges(node, state.showHiddenBadges).join(' ');
  const badgeSuffix = badges.length > 0 ? `  ${badges}` : '';

  const fixedPrefixWidth = 2 + SIZE_COL_WIDTH + 2 + barWidth + 2 + ITEMS_COL_WIDTH + 2;
  const nameBudget = Math.max(8, cols - fixedPrefixWidth);
  const prefixWidth = stringWidth(row.prefix) + stringWidth(expandGlyph);
  const textBudget = Math.max(4, nameBudget - prefixWidth);

  const fullText = `${cleanName}${linkSuffix}`;
  const clippedBadges = badges.length > 0 && stringWidth(fullText) + stringWidth(badgeSuffix) > textBudget
    ? (textBudget > stringWidth(badgeSuffix) + 6 ? badgeSuffix : '')
    : badgeSuffix;
  const mainBudget = Math.max(3, textBudget - stringWidth(clippedBadges));
  const clippedMain = truncateToWidth(fullText, mainBudget);

  if (isSelected) {
    const plain =
      `${cursorGlyph}${sizeText}  ${barRaw}  ${itemsText}  ` +
      `${row.prefix}${expandGlyph}${clippedMain}${clippedBadges}`;
    return palette.selected(padRightToWidth(truncateToWidth(plain, cols), cols));
  }

  let styledName = clippedMain;
  if (hasError(node) || isBrokenLink(node) || isCycle(node)) {
    styledName = palette.danger(clippedMain);
  } else if (isSymlink(node)) {
    styledName = palette.symlink(clippedMain);
  } else if (isHidden(node)) {
    styledName = palette.hidden(clippedMain);
  } else if (isDir(node)) {
    styledName = palette.dir(clippedMain);
  }

  const styledBadges = clippedBadges.length > 0 ? palette.badge(clippedBadges) : '';
  const styledPrefix = row.prefix.length > 0 ? palette.treeGuide(row.prefix) : '';

  return (
    `${cursorGlyph}${sizeText}  ${barStyled}  ${palette.dim(itemsText)}  ` +
    `${styledPrefix}${expandGlyph}${styledName}${styledBadges}`
  );
}

function buildSummaryLine(
  state: TuiState,
  selected: VisibleRow | undefined,
  cols: number,
  palette: Palette,
): string {
  const toast = getActiveToast(state);
  if (toast !== null) {
    return palette.warn(truncateToWidth(` ${toast}`, cols));
  }

  if (state.scanning && state.progress.currentPath.length > 0) {
    const scanPath = sanitizeText(state.progress.currentPath);
    const label = ` Scanning: `;
    const summary = `${label}${truncateMiddle(scanPath, Math.max(10, cols - label.length - 1))}`;
    return palette.accent(summary);
  }

  if (!selected) {
    return palette.dim(' (empty folder)');
  }

  const node = selected.node;
  const name = truncateToWidth(sanitizeText(node.name), Math.max(10, Math.floor(cols * 0.3)));
  const disk = formatBytes(node.diskBytes, state.byteUnit);
  const apparent = formatBytes(node.apparentBytes, state.byteUnit);
  const share = formatPercent(selected.share);
  const counts = isDir(node) && !isSymlink(node)
    ? `  Files: ${formatCount(node.fileCount)}  Dirs: ${formatCount(node.dirCount)}`
    : '';
  const errors = node.errorCount > 0 ? `  Errors: ${node.errorCount}` : '';

  return truncateToWidth(
    ` ${palette.bold(name)}  |  Disk: ${disk}  Apparent: ${apparent}  Share: ${share}${counts}${errors}`,
    cols,
  );
}

function buildFooterLine(state: TuiState, cols: number, palette: Palette): string {
  if (state.searchActive) {
    const line = ` /${sanitizeText(state.searchQuery)}_   (Enter keep · Esc clear)`;
    return palette.accent(truncateToWidth(line, cols));
  }

  const filterBadge = state.searchQuery.length > 0
    ? ` [filter: ${truncateToWidth(sanitizeText(state.searchQuery), 16)}]`
    : '';
  const keys = state.overlay !== 'none'
    ? ' ↑↓ Scroll  Esc/q Close'
    : ' ↑↓/jk Move  →/Enter Open  ←/h Up  t Tree  Space Expand  i Info  s Sort  u Mode  / Find  ? Help  q Quit';
  return palette.dim(truncateToWidth(`${keys}${filterBadge}`, cols));
}

function buildInspectorLines(
  report: InspectorReport,
  state: TuiState,
  size: TerminalSize,
  palette: Palette,
): string[] {
  const lines: string[] = [];
  const { cols } = size;
  const innerWidth = Math.max(20, cols - 4);
  const rule = buildDivider(cols, state.ascii, palette);

  lines.push(palette.headerBg(padRightToWidth(` Inspector · ${truncateMiddle(sanitizeText(report.path), Math.max(10, cols - 14))}`, cols)));
  lines.push(rule);

  const node = report.node;
  const perms = formatMode(node.mode, isDir(node), isSymlink(node));
  const mtime = formatTimestamp(node.mtimeMs);
  const disk = formatBytes(report.diskBytes, state.byteUnit);
  const apparent = formatBytes(report.apparentBytes, state.byteUnit);

  lines.push(`  Type: ${isSymlink(node) ? 'Symlink' : isDir(node) ? 'Directory' : isSpecial(node) ? 'Special file' : 'Regular file'}   Permissions: ${perms}   Modified: ${mtime}`);
  lines.push(`  Disk usage: ${palette.bold(disk)}   Apparent size: ${palette.bold(apparent)}`);

  if (report.apparentBytes > report.diskBytes * 1.1 && report.diskBytes > 0) {
    lines.push(palette.accent('  Note: Apparent size exceeds disk usage (possible sparse file or compression).'));
  }

  if (isDir(node) && !isSymlink(node)) {
    lines.push(
      `  Files: ${report.fileCount.toLocaleString()}   Dirs: ${report.dirCount.toLocaleString()}   ` +
      `Symlinks: ${report.symlinkCount.toLocaleString()}   Hidden: ${report.hiddenCount.toLocaleString()}`,
    );
    lines.push(
      `  Hardlinks: ${report.hardlinkCount.toLocaleString()}   Max depth: ${report.maxDepth}   ` +
      `Errors: ${report.errorCount > 0 ? palette.danger(String(report.errorCount)) : '0'}`,
    );
  }

  if (node.errorCode !== undefined) {
    lines.push(palette.danger(`  Error: ${node.errorCode}`));
  }

  if (report.symlink !== undefined) {
    lines.push('');
    lines.push(palette.bold('  Symlink Target'));
    lines.push(`  Raw target: ${truncateToWidth(sanitizeText(report.symlink.target), innerWidth - 14)}`);
    if (report.symlink.broken) {
      lines.push(palette.danger(`  Status: Broken (${report.symlink.errorCode ?? 'ENOENT'})`));
    } else {
      lines.push(`  Resolved:   ${truncateMiddle(sanitizeText(report.symlink.resolvedPath ?? ''), innerWidth - 14)}`);
      if (report.symlink.targetDiskBytes !== undefined) {
        lines.push(
          `  Target:     ${report.symlink.targetIsDir ? 'Directory' : 'File'}  ` +
          `Disk: ${formatBytes(report.symlink.targetDiskBytes, state.byteUnit)}  ` +
          `Apparent: ${formatBytes(report.symlink.targetApparentBytes ?? 0, state.byteUnit)}`,
        );
      }
    }
  }

  if (report.topExtensions.length > 0) {
    lines.push('');
    lines.push(palette.bold('  Top File Types'));
    const maxExtBytes = Math.max(1, ...report.topExtensions.map((e) => getExtensionBytes(e, state.sizeMode)));
    const extBarWidth = Math.min(20, Math.max(8, Math.floor(innerWidth * 0.25)));
    for (const ext of report.topExtensions) {
      const b = getExtensionBytes(ext, state.sizeMode);
      const bar = renderBar(b / maxExtBytes, extBarWidth, state.ascii);
      lines.push(
        `  ${padRightToWidth(ext.extension, 12)}  ${padLeftToWidth(formatBytes(b, state.byteUnit), SIZE_COL_WIDTH)}  ` +
        `${palette.barFill(bar)}  ${palette.dim(`${formatCount(ext.fileCount)} files`)}`,
      );
    }
  }

  if (report.largestFiles.length > 0) {
    lines.push('');
    lines.push(palette.bold('  Largest Files'));
    const pathBudget = Math.max(12, innerWidth - SIZE_COL_WIDTH - 4);
    for (const item of report.largestFiles) {
      const b = state.sizeMode === 'disk' ? item.diskBytes : item.apparentBytes;
      lines.push(
        `  ${padLeftToWidth(formatBytes(b, state.byteUnit), SIZE_COL_WIDTH)}  ` +
        `${truncateMiddle(sanitizeText(item.path), pathBudget)}`,
      );
    }
  }

  return lines;
}

function buildHelpLines(cols: number, state: TuiState, palette: Palette): string[] {
  const rule = buildDivider(cols, state.ascii, palette);
  return [
    palette.headerBg(padRightToWidth(` ${APP_NAME} · Keyboard Shortcuts`, cols)),
    rule,
    `  ${palette.bold('Navigation')}`,
    '    ↑ / k, ↓ / j        Move selection up / down',
    '    PgUp / ^U, PgDn / ^D  Scroll half/full page',
    '    Home / g, End / G   Jump to first / last entry',
    '    → / l / Enter       Open directory (or jump to canonical symlink target)',
    '    ← / h / Backspace   Go back to parent directory (or jump origin)',
    '',
    `  ${palette.bold('Views & Analysis')}`,
    '    t                   Toggle List (drill-down) vs Tree view',
    '    Space / e           Expand / collapse directory in Tree view',
    '    c                   Collapse all expanded directories',
    '    i                   Open Deep Inspector (types, largest files, symlink info)',
    '    s / S               Cycle sort (size, name, items, mtime) / reverse order',
    '    u                   Toggle Disk usage (blocks×512) vs Apparent size',
    '    b                   Toggle IEC (GiB/MiB) vs SI (GB/MB) byte units',
    '    a                   Toggle emphasizing [hidden] badges (always counted)',
    '    /                   Live incremental filter in current view',
    '    r                   Rescan current directory subtree',
    '    Esc                 Cancel scan / close overlay / clear filter',
    '    ?                   Toggle this help screen',
    '    q / Ctrl+C          Quit cleanly (read-only tool)',
  ];
}

/** Computes the number of scrollable content rows available in the main view. */
export function getViewportHeight(rows: number): number {
  // Header (1) + divider (1) + column header (1) + divider (1) + summary (1) + footer (1) = 6
  return Math.max(1, rows - 6);
}

/** Composes the full terminal frame for the current state and dimensions. */
export function renderFrame(
  state: TuiState,
  visibleRows: readonly VisibleRow[],
  size: TerminalSize,
  palette: Palette,
): string[] {
  const { rows, cols } = size;

  if (cols < MIN_TERMINAL_COLS || rows < MIN_TERMINAL_ROWS) {
    return [
      palette.warn(`Terminal too small (${cols}x${rows}).`),
      `Resize to at least ${MIN_TERMINAL_COLS}x${MIN_TERMINAL_ROWS}.`,
      'Press q to quit.',
    ].slice(0, rows);
  }

  if (state.overlay === 'inspector' && state.inspectorReport !== null) {
    const content = buildInspectorLines(state.inspectorReport, state, size, palette);
    const bodyHeight = Math.max(1, rows - 2);
    const maxScroll = Math.max(0, content.length - 2 - bodyHeight);
    const scroll = Math.max(0, Math.min(state.inspectorScroll, maxScroll));
    const header = content.slice(0, 2);
    const body = content.slice(2 + scroll, 2 + scroll + bodyHeight);
    while (body.length < bodyHeight) body.push('');
    return [...header, ...body, buildFooterLine(state, cols, palette)].slice(0, rows);
  }

  if (state.overlay === 'help') {
    const content = buildHelpLines(cols, state, palette);
    const bodyHeight = Math.max(1, rows - 2);
    const maxScroll = Math.max(0, content.length - 2 - bodyHeight);
    const scroll = Math.max(0, Math.min(state.inspectorScroll, maxScroll));
    const header = content.slice(0, 2);
    const body = content.slice(2 + scroll, 2 + scroll + bodyHeight);
    while (body.length < bodyHeight) body.push('');
    return [...header, ...body, buildFooterLine(state, cols, palette)].slice(0, rows);
  }

  const barWidth = cols >= 90 ? BAR_WIDTH_STANDARD : BAR_WIDTH_COMPACT;
  const viewportHeight = getViewportHeight(rows);
  const divider = buildDivider(cols, state.ascii, palette);

  const frame: string[] = [
    buildHeaderLine(state, cols, palette),
    divider,
    buildColumnHeader(cols, barWidth, state, palette),
  ];

  const slice = visibleRows.slice(state.scrollOffset, state.scrollOffset + viewportHeight);
  for (let i = 0; i < slice.length; i++) {
    const row = slice[i];
    if (!row) continue;
    const isSelected = state.scrollOffset + i === state.cursor;
    frame.push(formatRowLine(row, isSelected, cols, barWidth, state, palette));
  }

  if (visibleRows.length === 0) {
    const emptyMsg = state.scanning
      ? '  Scanning directory…'
      : state.searchQuery.length > 0
        ? `  No entries matching "${sanitizeText(state.searchQuery)}"`
        : '  (empty directory)';
    frame.push(palette.dim(emptyMsg));
  }

  while (frame.length < 3 + viewportHeight) {
    frame.push('');
  }

  frame.push(divider);
  frame.push(buildSummaryLine(state, visibleRows[state.cursor], cols, palette));
  frame.push(buildFooterLine(state, cols, palette));

  return frame.slice(0, rows);
}

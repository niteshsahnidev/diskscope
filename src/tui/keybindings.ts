/**
 * Declarative keyboard action definitions and key-event translator.
 */

import type * as readline from 'node:readline';

export type UiAction =
  | { type: 'move'; delta: number }
  | { type: 'page'; direction: 'up' | 'down' }
  | { type: 'jumpEdge'; edge: 'top' | 'bottom' }
  | { type: 'enter' }
  | { type: 'back' }
  | { type: 'toggleView' }
  | { type: 'toggleExpand' }
  | { type: 'collapseAll' }
  | { type: 'cycleSort'; reverse: boolean }
  | { type: 'toggleSizeMode' }
  | { type: 'toggleByteUnit' }
  | { type: 'toggleInspector' }
  | { type: 'toggleHiddenBadges' }
  | { type: 'toggleHelp' }
  | { type: 'startSearch' }
  | { type: 'searchChar'; ch: string }
  | { type: 'searchBackspace' }
  | { type: 'searchCommit' }
  | { type: 'rescan' }
  | { type: 'escape' }
  | { type: 'quit' };

/**
 * Translates a Node readline keypress into a typed UiAction (or null if unbound).
 * When `searchActive` is true, printable characters edit the live filter query.
 */
export function mapKeyToAction(
  str: string | undefined,
  key: readline.Key | undefined,
  searchActive: boolean,
): UiAction | null {
  const name = key?.name;
  const ctrl = key?.ctrl === true;

  if (ctrl && name === 'c') return { type: 'quit' };

  if (searchActive) {
    if (name === 'escape') return { type: 'escape' };
    if (name === 'return' || name === 'enter') return { type: 'searchCommit' };
    if (name === 'backspace') return { type: 'searchBackspace' };
    if (name === 'up') return { type: 'move', delta: -1 };
    if (name === 'down') return { type: 'move', delta: 1 };
    if (ctrl && name === 'u') return { type: 'escape' };
    if (str && !ctrl && !key?.meta && str.length === 1 && str >= ' ') {
      return { type: 'searchChar', ch: str };
    }
    return null;
  }

  switch (name) {
    case 'up':
    case 'k':
      return { type: 'move', delta: -1 };
    case 'down':
    case 'j':
      return { type: 'move', delta: 1 };
    case 'pageup':
      return { type: 'page', direction: 'up' };
    case 'pagedown':
      return { type: 'page', direction: 'down' };
    case 'home':
      return { type: 'jumpEdge', edge: 'top' };
    case 'end':
      return { type: 'jumpEdge', edge: 'bottom' };
    case 'return':
    case 'enter':
    case 'right':
    case 'l':
      return { type: 'enter' };
    case 'left':
    case 'h':
    case 'backspace':
      return { type: 'back' };
    case 'space':
    case 'e':
      return { type: 'toggleExpand' };
    case 'escape':
      return { type: 'escape' };
    case 'q':
      return { type: 'quit' };
  }

  if (ctrl && name === 'u') return { type: 'page', direction: 'up' };
  if (ctrl && name === 'd') return { type: 'page', direction: 'down' };

  if (str === 'g') return { type: 'jumpEdge', edge: 'top' };
  if (str === 'G') return { type: 'jumpEdge', edge: 'bottom' };
  if (str === 't') return { type: 'toggleView' };
  if (str === 'c') return { type: 'collapseAll' };
  if (str === 's') return { type: 'cycleSort', reverse: false };
  if (str === 'S') return { type: 'cycleSort', reverse: true };
  if (str === 'u') return { type: 'toggleSizeMode' };
  if (str === 'b') return { type: 'toggleByteUnit' };
  if (str === 'i') return { type: 'toggleInspector' };
  if (str === 'a') return { type: 'toggleHiddenBadges' };
  if (str === 'r') return { type: 'rescan' };
  if (str === '/') return { type: 'startSearch' };
  if (str === '?') return { type: 'toggleHelp' };

  return null;
}

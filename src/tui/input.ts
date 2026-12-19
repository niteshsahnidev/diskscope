/**
 * Raw terminal keypress input adapter that safely restores TTY mode on exit.
 */

import * as readline from 'node:readline';
import { mapKeyToAction, type UiAction } from './keybindings.js';

export type ActionHandler = (action: UiAction) => void;

export class InputController {
  private listener: ((str: string | undefined, key: readline.Key | undefined) => void) | null = null;
  private wasRaw = false;

  constructor(private readonly stream: NodeJS.ReadStream = process.stdin) {}

  start(isSearchActive: () => boolean, onAction: ActionHandler): void {
    if (this.listener !== null) return;

    readline.emitKeypressEvents(this.stream);
    if (this.stream.isTTY) {
      this.wasRaw = this.stream.isRaw;
      this.stream.setRawMode(true);
    }
    this.stream.resume();

    this.listener = (str, key) => {
      const action = mapKeyToAction(str, key, isSearchActive());
      if (action !== null) {
        onAction(action);
      }
    };
    this.stream.on('keypress', this.listener);
  }

  dispose(): void {
    if (this.listener !== null) {
      this.stream.off('keypress', this.listener);
      this.listener = null;
    }
    if (this.stream.isTTY) {
      try {
        this.stream.setRawMode(this.wasRaw);
      } catch {
        // Stream may already be destroyed during abnormal termination.
      }
    }
    this.stream.pause();
  }
}

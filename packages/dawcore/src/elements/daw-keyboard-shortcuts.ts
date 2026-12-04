import { LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import {
  DEFAULT_PLAYBACK_SHORTCUTS,
  DEFAULT_SPLITTING_SHORTCUTS,
  DEFAULT_UNDO_SHORTCUTS,
  bindShortcuts,
  handleKeyboardEvent,
} from '@waveform-playlist/core';
import { editorNotDefinedYet, hostEditorOf, whenEditorDefined } from '../utils/host-editor';
import { registerCustomShortcutSource } from '../interactions/custom-shortcuts';
import type { KeyBinding, KeyboardShortcut } from '@waveform-playlist/core';
import type { DawEditorElement } from './daw-editor';

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PlaybackShortcutMap {
  playPause?: KeyBinding;
  stop?: KeyBinding;
  rewindToStart?: KeyBinding;
}

export interface SplittingShortcutMap {
  splitAtPlayhead?: KeyBinding;
}

export interface UndoShortcutMap {
  undo?: KeyBinding;
  redo?: KeyBinding;
}

/**
 * The bindings of a remapped undo or redo. One that names neither Ctrl nor
 * Meta is the key with either (Ctrl+key on Windows and Linux, Cmd+key on a
 * Mac), and with the action's own Shift when it names none; one that names
 * either is taken as written.
 */
function undoRemap(binding: KeyBinding, shiftKey: boolean): KeyBinding[] {
  if (binding.ctrlKey != null || binding.metaKey != null) return [binding];
  const shift = binding.shiftKey == null ? { shiftKey } : {};
  return [
    { ...binding, ctrlKey: true, ...shift },
    { ...binding, metaKey: true, ...shift },
  ];
}

// ---------------------------------------------------------------------------
// Element
// ---------------------------------------------------------------------------

/**
 * Render-less element that enables keyboard shortcuts for a parent <daw-editor>.
 * Place inside the editor element. Boolean attributes enable preset categories;
 * JS properties allow remapping and custom shortcuts.
 *
 * ```html
 * <daw-editor>
 *   <daw-keyboard-shortcuts playback splitting undo></daw-keyboard-shortcuts>
 * </daw-editor>
 * ```
 */
@customElement('daw-keyboard-shortcuts')
export class DawKeyboardShortcutsElement extends LitElement {
  // --- Preset attributes ---
  @property({ type: Boolean }) playback = false;
  @property({ type: Boolean }) splitting = false;
  @property({ type: Boolean }) undo = false;

  // --- JS properties for remapping ---
  // Accessors, not plain fields: assigning a remap after any keydown has
  // warmed _cachedShortcuts must invalidate it, or the documented remapping
  // API is silently ignored until an unrelated boolean attribute toggles.
  // (connectedCallback runs the standard upgrade-property dance so values
  // assigned BEFORE the element was defined don't shadow these accessors.)
  private _playbackShortcuts: PlaybackShortcutMap | null = null;
  get playbackShortcuts(): PlaybackShortcutMap | null {
    return this._playbackShortcuts;
  }
  set playbackShortcuts(value: PlaybackShortcutMap | null) {
    this._playbackShortcuts = value;
    this._cachedShortcuts = null;
  }

  private _splittingShortcuts: SplittingShortcutMap | null = null;
  get splittingShortcuts(): SplittingShortcutMap | null {
    return this._splittingShortcuts;
  }
  set splittingShortcuts(value: SplittingShortcutMap | null) {
    this._splittingShortcuts = value;
    this._cachedShortcuts = null;
  }

  private _undoShortcuts: UndoShortcutMap | null = null;
  get undoShortcuts(): UndoShortcutMap | null {
    return this._undoShortcuts;
  }
  set undoShortcuts(value: UndoShortcutMap | null) {
    this._undoShortcuts = value;
    this._cachedShortcuts = null;
  }

  /**
   * The page's own shortcuts. Matched before the presets and before the
   * annotation keys, so one on a built-in's key combination runs in its place.
   */
  private _customShortcuts: KeyboardShortcut[] = [];
  get customShortcuts(): KeyboardShortcut[] {
    return this._customShortcuts;
  }
  set customShortcuts(value: KeyboardShortcut[]) {
    this._customShortcuts = value;
    this._cachedShortcuts = null;
  }

  private _editor: DawEditorElement | null = null;
  private _cachedShortcuts: KeyboardShortcut[] | null = null;

  /** All active shortcuts (read-only, cached). */
  get shortcuts(): KeyboardShortcut[] {
    if (!this._cachedShortcuts) {
      this._cachedShortcuts = this._buildShortcuts();
    }
    return this._cachedShortcuts;
  }

  /** Invalidate cached shortcuts when Lit properties change. */
  override updated(): void {
    this._cachedShortcuts = null;
  }

  // --- Lifecycle ---

  /** The listeners of this connection, aborted in disconnectedCallback. */
  private _listeners: AbortController | null = null;

  override connectedCallback(): void {
    super.connectedCallback();
    // Upgrade-property dance: a remap assigned BEFORE this element was
    // defined created an own property that shadows the accessors above —
    // delete it and re-assign through the setter so cache invalidation works.
    for (const prop of [
      'playbackShortcuts',
      'splittingShortcuts',
      'undoShortcuts',
      'customShortcuts',
    ] as const) {
      if (Object.prototype.hasOwnProperty.call(this, prop)) {
        const value = this[prop];
        delete (this as Record<string, unknown>)[prop];
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (this as any)[prop] = value;
      }
    }
    this._listeners?.abort();
    this._listeners = new AbortController();
    const { signal } = this._listeners;
    this._linkEditor();
    if (!this._editor) {
      // Inside an editor that is not defined yet (#981): the presets wait
      // for it, as the track controls do.
      if (editorNotDefinedYet(this)) whenEditorDefined(signal, () => this._linkEditor());
      else
        console.warn(
          '[dawcore] <daw-keyboard-shortcuts> must be placed inside a <daw-editor>. ' +
            'Preset shortcuts (playback, splitting, undo) will be inactive; only customShortcuts will fire.'
        );
    }
    document.addEventListener('keydown', this._onKeyDown, { signal });
    // <daw-annotation-track> asks whether a custom shortcut takes a key.
    signal.addEventListener('abort', registerCustomShortcutSource(this));
  }

  /** The editor around this element, or null (none, or not defined yet); the presets follow it. */
  private _linkEditor(): void {
    this._editor = hostEditorOf<DawEditorElement>(this, 'togglePlayPause');
    this._cachedShortcuts = null;
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._listeners?.abort();
    this._listeners = null;
    this._editor = null;
  }

  // No shadow DOM — render-less element
  override createRenderRoot(): this {
    return this;
  }

  // --- Shortcut building ---

  private _buildShortcuts(): KeyboardShortcut[] {
    const editor = this._editor;
    if (!editor) return this.customShortcuts;

    // The page's own shortcuts first: the first match runs, so one on a
    // preset's key combination replaces it.
    const result: KeyboardShortcut[] = [...this.customShortcuts];

    // The presets are core's bindings, the same keys as React's
    // <KeyboardShortcuts>. A remapped action has the binding the page gave in
    // place of its defaults (undo and redo: `undoRemap`).
    if (this.playback) {
      const map = this.playbackShortcuts;
      result.push(
        ...bindShortcuts(
          {
            playPause: map?.playPause ? [map.playPause] : DEFAULT_PLAYBACK_SHORTCUTS.playPause,
            stop: map?.stop ? [map.stop] : DEFAULT_PLAYBACK_SHORTCUTS.stop,
            rewindToStart: map?.rewindToStart
              ? [map.rewindToStart]
              : DEFAULT_PLAYBACK_SHORTCUTS.rewindToStart,
          },
          {
            playPause: { action: () => editor.togglePlayPause(), description: 'Play/Pause' },
            stop: { action: () => editor.stop(), description: 'Stop' },
            rewindToStart: { action: () => editor.seekTo(0), description: 'Rewind to start' },
          }
        )
      );
    }

    if (this.splitting) {
      const remap = this.splittingShortcuts?.splitAtPlayhead;
      result.push(
        ...bindShortcuts(
          {
            splitAtPlayhead: remap ? [remap] : DEFAULT_SPLITTING_SHORTCUTS.splitAtPlayhead,
          },
          {
            splitAtPlayhead: {
              action: () => editor.splitAtPlayhead(),
              description: 'Split at playhead',
            },
          }
        )
      );
    }

    if (this.undo) {
      const map = this.undoShortcuts;
      result.push(
        ...bindShortcuts(
          {
            undo: map?.undo ? undoRemap(map.undo, false) : DEFAULT_UNDO_SHORTCUTS.undo,
            redo: map?.redo ? undoRemap(map.redo, true) : DEFAULT_UNDO_SHORTCUTS.redo,
          },
          {
            undo: { action: () => editor.undo(), description: 'Undo' },
            redo: { action: () => editor.redo(), description: 'Redo' },
          }
        )
      );
    }

    return result;
  }

  // --- Event handler ---

  private _onKeyDown = (e: KeyboardEvent) => {
    const shortcuts = this.shortcuts;
    if (shortcuts.length === 0) return;
    try {
      handleKeyboardEvent(e, shortcuts, true);
    } catch (err) {
      console.warn('[dawcore] Keyboard shortcut failed (key=' + e.key + '): ' + String(err));
      const target = this._editor ?? this;
      target.dispatchEvent(
        new CustomEvent('daw-error', {
          bubbles: true,
          composed: true,
          detail: { operation: 'keyboard-shortcut', key: e.key, error: err },
        })
      );
    }
  };
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-keyboard-shortcuts': DawKeyboardShortcutsElement;
  }
}

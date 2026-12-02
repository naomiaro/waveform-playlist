import { LitElement } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { handleKeyboardEvent } from '@waveform-playlist/core';
import { editorNotDefinedYet, hostEditorOf, whenEditorDefined } from '../utils/host-editor';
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

  /** Additional custom shortcuts. */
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

    const result: KeyboardShortcut[] = [];

    if (this.playback) {
      const map = this.playbackShortcuts;
      // Explicit ctrlKey/metaKey: false prevents Cmd+Space (Spotlight on Mac)
      // and Ctrl+0 etc. from triggering playback shortcuts.
      result.push(
        this._makeShortcut(
          map?.playPause ?? { key: ' ', ctrlKey: false, metaKey: false },
          () => editor.togglePlayPause(),
          'Play/Pause'
        ),
        this._makeShortcut(
          map?.stop ?? { key: 'Escape', ctrlKey: false, metaKey: false },
          () => editor.stop(),
          'Stop'
        ),
        this._makeShortcut(
          map?.rewindToStart ?? { key: '0', ctrlKey: false, metaKey: false },
          () => editor.seekTo(0),
          'Rewind to start'
        )
      );
    }

    if (this.splitting) {
      const map = this.splittingShortcuts;
      const binding = map?.splitAtPlayhead ?? {
        key: 's',
        ctrlKey: false,
        metaKey: false,
        altKey: false,
      };
      result.push(this._makeShortcut(binding, () => editor.splitAtPlayhead(), 'Split at playhead'));
    }

    if (this.undo) {
      const map = this.undoShortcuts;
      const undoBinding = map?.undo ?? { key: 'z' };
      const redoBinding = map?.redo ?? { key: 'z', shiftKey: true };

      // Undo: Ctrl+Z (Win/Linux) and Cmd+Z (Mac)
      // Use === undefined to distinguish "not specified" (auto-expand) from
      // "explicitly false" (user wants no modifier — respect their intent).
      if (undoBinding.ctrlKey === undefined && undoBinding.metaKey === undefined) {
        // Only set shiftKey: false when user didn't provide a value
        const undoShift = undoBinding.shiftKey === undefined ? { shiftKey: false } : {};
        result.push(
          this._makeShortcut(
            { ...undoBinding, ctrlKey: true, ...undoShift },
            () => editor.undo(),
            'Undo'
          ),
          this._makeShortcut(
            { ...undoBinding, metaKey: true, ...undoShift },
            () => editor.undo(),
            'Undo'
          )
        );
      } else {
        result.push(this._makeShortcut(undoBinding, () => editor.undo(), 'Undo'));
      }

      // Redo: Ctrl+Shift+Z (Win/Linux) and Cmd+Shift+Z (Mac)
      if (redoBinding.ctrlKey === undefined && redoBinding.metaKey === undefined) {
        const redoShift = redoBinding.shiftKey === undefined ? { shiftKey: true } : {};
        result.push(
          this._makeShortcut(
            { ...redoBinding, ctrlKey: true, ...redoShift },
            () => editor.redo(),
            'Redo'
          ),
          this._makeShortcut(
            { ...redoBinding, metaKey: true, ...redoShift },
            () => editor.redo(),
            'Redo'
          )
        );
      } else {
        result.push(this._makeShortcut(redoBinding, () => editor.redo(), 'Redo'));
      }
    }

    result.push(...this.customShortcuts);
    return result;
  }

  private _makeShortcut(
    binding: KeyBinding,
    action: () => void,
    description: string
  ): KeyboardShortcut {
    return {
      key: binding.key,
      ...(binding.ctrlKey !== undefined && { ctrlKey: binding.ctrlKey }),
      ...(binding.shiftKey !== undefined && { shiftKey: binding.shiftKey }),
      ...(binding.metaKey !== undefined && { metaKey: binding.metaKey }),
      ...(binding.altKey !== undefined && { altKey: binding.altKey }),
      action,
      description,
    };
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

import { useCallback, useLayoutEffect, useRef } from 'react';
import {
  usePlaybackControls,
  useIsPlaying,
  useShortcutsEditor,
  usePlaybackPhaseContext,
} from '../contexts/providerContexts';
import { usePlayFromSelectionOrCursor } from './usePlayFromSelectionOrCursor';
import {
  DEFAULT_PLAYBACK_SHORTCUTS,
  bindShortcuts,
  matchesKeyBinding,
  registerShortcutsFirst,
  remapBindings,
} from '@waveform-playlist/core';
import type { KeyboardShortcut, PlaybackShortcutMap } from '@waveform-playlist/core';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';

export interface UsePlaybackShortcutsOptions {
  /**
   * Enable the shortcuts. Defaults to true.
   */
  enabled?: boolean;
  /**
   * Additional shortcuts to include alongside the default playback shortcuts.
   * One on the same key combination as a default runs in its place.
   */
  additionalShortcuts?: KeyboardShortcut[];
  /**
   * Other keys for the default actions: one binding per action
   * (`{ playPause: { key: 'p' } }`). A remapped action has that binding in
   * place of its default key; the others keep theirs.
   */
  playbackShortcuts?: PlaybackShortcutMap | null;
  /**
   * Override default shortcuts. If provided, only these shortcuts will be used.
   */
  shortcuts?: KeyboardShortcut[];
}

export interface UsePlaybackShortcutsReturn {
  /** Rewind to the beginning (time = 0) */
  rewindToStart: () => void;
  /** Toggle play/pause */
  togglePlayPause: () => void;
  /** Stop playback and return to start position */
  stopPlayback: () => void;
  /** The list of active keyboard shortcuts */
  shortcuts: KeyboardShortcut[];
}

/**
 * Hook that provides common playback keyboard shortcuts for the playlist,
 * under `WebAudioProvider` or `MediaElementProvider`.
 *
 * Default shortcuts (core's `DEFAULT_PLAYBACK_SHORTCUTS`), each the key alone:
 * with Ctrl, Cmd or Alt held the key is left to the browser.
 * - `Space` - Toggle play/pause
 * - `Escape` - Stop playback
 * - `0` - Rewind to start (seek to time 0)
 *
 * While a take runs, `Space` and `Escape` end and save it, and `0` does nothing: the playhead cannot be moved.
 *
 * @example
 * ```tsx
 * // Basic usage - enables default shortcuts
 * usePlaybackShortcuts();
 *
 * // With additional custom shortcuts
 * usePlaybackShortcuts({
 *   additionalShortcuts: [
 *     { key: 's', action: splitClipAtPlayhead, description: 'Split clip' },
 *   ],
 * });
 *
 * // Completely override shortcuts
 * usePlaybackShortcuts({
 *   shortcuts: [
 *     { key: 'Home', action: rewindToStart, description: 'Go to start' },
 *   ],
 * });
 * ```
 */
export const usePlaybackShortcuts = (
  options: UsePlaybackShortcutsOptions = {}
): UsePlaybackShortcutsReturn => {
  const {
    enabled = true,
    additionalShortcuts = [],
    playbackShortcuts,
    shortcuts: overrideShortcuts,
  } = options;

  // The same keys under either provider (#723); they act on the whole window.
  const { isPlaying, isStarting } = useIsPlaying();
  const { isTakeRunning } = usePlaybackPhaseContext();
  const { seekTo, pause, stop } = usePlaybackControls();
  // Space starts playback exactly as the Play button does.
  const playFromSelectionOrCursor = usePlayFromSelectionOrCursor();

  /**
   * Toggle between play and pause; a play that waits to start is cancelled
   * (#1341), and a running take is ended and saved (#1294).
   */
  const togglePlayPause = useCallback(() => {
    if (isTakeRunning) {
      stop();
    } else if (isPlaying || isStarting) {
      pause();
    } else {
      playFromSelectionOrCursor().catch((err) => {
        console.warn('[waveform-playlist] Playback failed to start: ' + String(err));
      });
    }
  }, [isTakeRunning, isPlaying, isStarting, playFromSelectionOrCursor, pause, stop]);

  /**
   * Stop playback and return to start position.
   */
  const stopPlayback = useCallback(() => {
    stop();
  }, [stop]);

  /**
   * Rewind to the beginning of the timeline.
   * If playing, playback goes on from the beginning.
   */
  const rewindToStart = useCallback(() => {
    seekTo(0);
  }, [seekTo]);

  // The default playback shortcuts: core's bindings, the same keys as
  // <daw-keyboard-shortcuts playback>.
  const playbackBindings = remapBindings(DEFAULT_PLAYBACK_SHORTCUTS, playbackShortcuts);
  const defaultShortcuts = bindShortcuts(playbackBindings, {
    playPause: { action: togglePlayPause, description: 'Play/Pause' },
    stop: { action: stopPlayback, description: 'Stop' },
    rewindToStart: { action: rewindToStart, description: 'Rewind to start' },
  });

  // Override shortcuts if provided. Otherwise the additional ones come first:
  // the first match runs, so an additional shortcut on a default's own
  // combination replaces it.
  const activeShortcuts = overrideShortcuts ?? [...additionalShortcuts, ...defaultShortcuts];

  // Register the keyboard shortcuts
  useKeyboardShortcuts({
    shortcuts: activeShortcuts,
    enabled,
  });

  // A focused annotation lane or list of this provider asks before it acts on
  // a key (#723; not one of another provider, #1170):
  // the app's own shortcuts go first, and so does Stop while playing, starting or recording, as
  // with <KeyboardShortcuts> (which calls this hook with `enabled: false` and
  // registers its own check). Read through a ref written in a layout effect,
  // so a key pressed right after a commit sees that render.
  const takesFirstRef = useRef<(event: KeyboardEvent) => boolean>(() => false);
  useLayoutEffect(() => {
    takesFirstRef.current = (event) =>
      overrideShortcuts
        ? overrideShortcuts.some((shortcut) => matchesKeyBinding(event, shortcut))
        : additionalShortcuts.some((shortcut) => matchesKeyBinding(event, shortcut)) ||
          ((isPlaying || isStarting || isTakeRunning) &&
            playbackBindings.stop.some((binding) => matchesKeyBinding(event, binding)));
  });
  const editor = useShortcutsEditor();
  useLayoutEffect(() => {
    if (!enabled) return;
    return registerShortcutsFirst(editor, (event) => takesFirstRef.current(event));
  }, [enabled, editor]);

  return {
    rewindToStart,
    togglePlayPause,
    stopPlayback,
    shortcuts: activeShortcuts,
  };
};

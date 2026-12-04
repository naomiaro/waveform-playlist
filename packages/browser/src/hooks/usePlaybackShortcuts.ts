import { useCallback } from 'react';
import {
  usePlaybackControls,
  useIsPlaying,
  useWebAudioProviderOnly,
} from '../contexts/providerContexts';
import { usePlayFromSelectionOrCursor } from './usePlayFromSelectionOrCursor';
import { DEFAULT_PLAYBACK_SHORTCUTS, bindShortcuts, remapBindings } from '@waveform-playlist/core';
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
 * Hook that provides common playback keyboard shortcuts for the playlist.
 *
 * Default shortcuts (core's `DEFAULT_PLAYBACK_SHORTCUTS`), each the key alone:
 * with Ctrl, Cmd or Alt held the key is left to the browser.
 * - `Space` - Toggle play/pause
 * - `Escape` - Stop playback
 * - `0` - Rewind to start (seek to time 0)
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

  // The keys act on the whole window, so this hook is not for a page that may
  // hold several single-track players (maintainer's decision, #688).
  useWebAudioProviderOnly('usePlaybackShortcuts');
  const { isPlaying } = useIsPlaying();
  const { seekTo, pause, stop } = usePlaybackControls();
  // Space starts playback exactly as the Play button does.
  const playFromSelectionOrCursor = usePlayFromSelectionOrCursor();

  /**
   * Toggle between play and pause.
   */
  const togglePlayPause = useCallback(() => {
    if (isPlaying) {
      pause();
    } else {
      playFromSelectionOrCursor().catch((err) => {
        console.warn('[waveform-playlist] Playback failed to start: ' + String(err));
      });
    }
  }, [isPlaying, playFromSelectionOrCursor, pause]);

  /**
   * Stop playback and return to start position.
   */
  const stopPlayback = useCallback(() => {
    stop();
  }, [stop]);

  /**
   * Rewind to the beginning of the timeline.
   * If playing, stops and restarts playback from the beginning.
   */
  const rewindToStart = useCallback(() => {
    seekTo(0);
  }, [seekTo]);

  // The default playback shortcuts: core's bindings, the same keys as
  // <daw-keyboard-shortcuts playback>.
  const defaultShortcuts = bindShortcuts(
    remapBindings(DEFAULT_PLAYBACK_SHORTCUTS, playbackShortcuts),
    {
      playPause: { action: togglePlayPause, description: 'Play/Pause' },
      stop: { action: stopPlayback, description: 'Stop' },
      rewindToStart: { action: rewindToStart, description: 'Rewind to start' },
    }
  );

  // Override shortcuts if provided. Otherwise the additional ones come first:
  // the first match runs, so an additional shortcut on a default's own
  // combination replaces it.
  const activeShortcuts = overrideShortcuts ?? [...additionalShortcuts, ...defaultShortcuts];

  // Register the keyboard shortcuts
  useKeyboardShortcuts({
    shortcuts: activeShortcuts,
    enabled,
  });

  return {
    rewindToStart,
    togglePlayPause,
    stopPlayback,
    shortcuts: activeShortcuts,
  };
};

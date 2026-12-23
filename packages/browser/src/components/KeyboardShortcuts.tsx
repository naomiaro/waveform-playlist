import React, { useCallback, useLayoutEffect, useRef } from 'react';
import {
  DEFAULT_PLAYBACK_SHORTCUTS,
  DEFAULT_SPLITTING_SHORTCUTS,
  bindShortcuts,
  matchesKeyBinding,
  registerShortcutsFirst,
  remapBindings,
  remapUndoBindings,
} from '@waveform-playlist/core';
import type {
  KeyboardShortcut,
  PlaybackShortcutMap,
  SplittingShortcutMap,
  UndoShortcutMap,
} from '@waveform-playlist/core';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';
import { useClipSplitting } from '../hooks/useClipSplitting';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import {
  useIsPlaying,
  useEditorControlsOptional,
  usePlaybackPhaseContext,
  useShortcutsEditor,
} from '../contexts/providerContexts';

export interface KeyboardShortcutsProps {
  /** Enable default playback shortcuts (Space, Escape, 0). Defaults to false. */
  playback?: boolean;
  /**
   * Enable clip splitting shortcut ('s' key). Defaults to false. Under
   * `MediaElementProvider`, which has no clips to split, it does nothing.
   */
  clipSplitting?: boolean;
  /**
   * Enable undo/redo shortcuts (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z). Defaults to
   * false. Under `MediaElementProvider`, which has no edit history, it does
   * nothing.
   */
  undo?: boolean;
  /**
   * The app's own shortcuts. They are matched before the built-in ones, so one
   * on a built-in's key combination runs in its place, the annotation keys of
   * a focused lane or list of the same provider included.
   */
  additionalShortcuts?: KeyboardShortcut[];
  /**
   * Other keys for the built-in actions, one binding per action. A remapped
   * action has that binding in place of its default keys; the others keep
   * theirs. `{ playPause: { key: 'p' } }`.
   */
  playbackShortcuts?: PlaybackShortcutMap | null;
  /** `{ splitAtPlayhead: { key: 'x' } }`. */
  splittingShortcuts?: SplittingShortcutMap | null;
  /**
   * `{ undo: { key: 'u' } }`. A binding that names neither Ctrl nor Cmd runs
   * with either, and with the action's own Shift (redo: held) unless it names
   * one.
   */
  undoShortcuts?: UndoShortcutMap | null;
}

const NO_SHORTCUTS: KeyboardShortcut[] = [];

interface EditingActions {
  splitClipAtPlayhead: () => void;
  undo: () => void;
  redo: () => void;
}

/**
 * The multitrack editor's actions for the splitting and undo keys, rendered
 * only under `WebAudioProvider` (its hooks throw under the other provider).
 * It writes them into the parent's ref; the keys call through the ref.
 */
const EditingActionsSource: React.FC<{
  actionsRef: React.RefObject<EditingActions | null>;
  undo: () => void;
  redo: () => void;
}> = ({ actionsRef, undo, redo }) => {
  const { splitClipAtPlayhead } = useClipSplitting();
  useLayoutEffect(() => {
    actionsRef.current = { splitClipAtPlayhead, undo, redo };
  });
  useLayoutEffect(
    () => () => {
      actionsRef.current = null;
    },
    [actionsRef]
  );
  return null;
};

/**
 * Self-closing component that sets up keyboard shortcuts for the playlist,
 * under either provider. The annotation keys are not here: they belong to the
 * annotation lane and list, and act while one of them has focus.
 *
 * @example
 * ```tsx
 * <WebAudioProvider arrangement={arrangement} {...}>
 *   <KeyboardShortcuts playback clipSplitting />
 *   <Waveform />
 * </WebAudioProvider>
 * ```
 */
export const KeyboardShortcuts: React.FC<KeyboardShortcutsProps> = ({
  playback = false,
  clipSplitting = false,
  undo: undoEnabled = false,
  additionalShortcuts = NO_SHORTCUTS,
  playbackShortcuts,
  splittingShortcuts,
  undoShortcuts,
}) => {
  const editorControls = useEditorControlsOptional();
  const editingActionsRef = useRef<EditingActions | null>(null);

  const { isPlaying, isStarting } = useIsPlaying();
  const { isTakeRunning } = usePlaybackPhaseContext();
  const { togglePlayPause, stopPlayback, rewindToStart } = usePlaybackShortcuts({
    enabled: false,
  });

  const splitAtPlayhead = useCallback(() => {
    editingActionsRef.current?.splitClipAtPlayhead();
  }, []);
  const undo = useCallback(() => editingActionsRef.current?.undo(), []);
  const redo = useCallback(() => editingActionsRef.current?.redo(), []);

  // One list, so a key press runs one action: the first match. The order is
  // <daw-editor>'s: the app's shortcuts, Stop while playing or recording, then playback,
  // splitting and undo, with core's bindings.
  const playbackBindings = remapBindings(DEFAULT_PLAYBACK_SHORTCUTS, playbackShortcuts);
  const stop = { action: stopPlayback, description: 'Stop' };
  const shortcuts: KeyboardShortcut[] = [
    ...additionalShortcuts,
    ...(playback
      ? bindShortcuts(playbackBindings, {
          playPause: { action: togglePlayPause, description: 'Play/Pause' },
          stop,
          rewindToStart: { action: rewindToStart, description: 'Rewind to start' },
        })
      : []),
    ...(clipSplitting && editorControls
      ? bindShortcuts(remapBindings(DEFAULT_SPLITTING_SHORTCUTS, splittingShortcuts), {
          splitAtPlayhead: { action: splitAtPlayhead, description: 'Split clip at playhead' },
        })
      : []),
    ...(undoEnabled && editorControls
      ? bindShortcuts(remapUndoBindings(undoShortcuts), {
          undo: { action: undo, description: 'Undo' },
          redo: { action: redo, description: 'Redo' },
        })
      : []),
  ];
  useKeyboardShortcuts({ shortcuts });

  // A focused annotation lane or list of this provider (not of another one,
  // #1170) asks before it acts on a key: the app's shortcuts go first, and so
  // does Stop while playing (maintainer) or starting, or during a take (#1294). The first
  // Escape of a playing editor stops it and keeps the selection, the next one,
  // stopped, deselects. As in <daw-editor>.
  const takesFirstRef = useRef<(event: KeyboardEvent) => boolean>(() => false);
  useLayoutEffect(() => {
    takesFirstRef.current = (event) =>
      additionalShortcuts.some((shortcut) => matchesKeyBinding(event, shortcut)) ||
      (playback &&
        (isPlaying || isStarting || isTakeRunning) &&
        playbackBindings.stop.some((binding) => matchesKeyBinding(event, binding)));
  });
  const editor = useShortcutsEditor();
  useLayoutEffect(
    () => registerShortcutsFirst(editor, (event) => takesFirstRef.current(event)),
    [editor]
  );

  if (!editorControls) return null;
  return (
    <EditingActionsSource
      actionsRef={editingActionsRef}
      undo={editorControls.undo}
      redo={editorControls.redo}
    />
  );
};

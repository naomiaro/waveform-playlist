import React, { useCallback, useMemo } from 'react';
import {
  DEFAULT_PLAYBACK_SHORTCUTS,
  DEFAULT_SPLITTING_SHORTCUTS,
  bindShortcuts,
  remapBindings,
  remapUndoBindings,
} from '@waveform-playlist/core';
import type {
  AnnotationShortcutMap,
  KeyboardShortcut,
  PlaybackShortcutMap,
  SplittingShortcutMap,
  UndoShortcutMap,
} from '@waveform-playlist/core';
import { usePlaybackShortcuts } from '../hooks/usePlaybackShortcuts';
import { useClipSplitting } from '../hooks/useClipSplitting';
import { useAnnotationKeyboardControls } from '../hooks/useAnnotationKeyboardControls';
import { useKeyboardShortcuts } from '../hooks/useKeyboardShortcuts';
import {
  useActiveAnnotation,
  useIsPlaying,
  useAnnotationOptions,
  usePlaybackControls,
  useEditorControls,
} from '../contexts/providerContexts';

export interface KeyboardShortcutsProps {
  /** Enable default playback shortcuts (Space, Escape, 0). Defaults to false. */
  playback?: boolean;
  /** Enable clip splitting shortcut ('s' key). Defaults to false. */
  clipSplitting?: boolean;
  /** Enable annotation keyboard controls (arrow nav, boundary editing). Defaults to false. */
  annotations?: boolean;
  /** Enable undo/redo shortcuts (Cmd/Ctrl+Z, Cmd/Ctrl+Shift+Z). Defaults to false. */
  undo?: boolean;
  /**
   * The app's own shortcuts. They are matched before the built-in ones, so one
   * on a built-in's key combination runs in its place, the annotation keys
   * included.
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
  /** `{ moveStartEarlier: { key: ',' } }`. */
  annotationShortcuts?: AnnotationShortcutMap | null;
}

const NO_SHORTCUTS: KeyboardShortcut[] = [];

/**
 * Self-closing component that sets up keyboard shortcuts for the playlist.
 * Must be rendered inside a WebAudioProvider.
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
  annotations = false,
  undo: undoEnabled = false,
  additionalShortcuts = NO_SHORTCUTS,
  playbackShortcuts,
  splittingShortcuts,
  undoShortcuts,
  annotationShortcuts,
}) => {
  const { linkEndpoints, continuousPlay } = useAnnotationOptions();
  const { activeAnnotationId } = useActiveAnnotation();
  const { annotationStore, setActiveAnnotationId, getScrollContainers, playAnnotation } =
    usePlaybackControls();
  // TEMPORARY (#803 task 4 replaces it): the first view, in the old option's shape.
  const scrollContainerRef = useMemo(
    () => ({
      get current() {
        return (getScrollContainers()[0] as HTMLDivElement | undefined) ?? null;
      },
    }),
    [getScrollContainers]
  );
  const { undo, redo } = useEditorControls();

  const { splitClipAtPlayhead } = useClipSplitting();

  const { isPlaying } = useIsPlaying();
  const { togglePlayPause, stopPlayback, rewindToStart } = usePlaybackShortcuts({
    enabled: false,
  });

  // Enter plays the selected annotation the way a click on it does
  // (`playAnnotation`): with continuous play off the play ends with that
  // annotation and the cursor returns to its start.
  const playSelectedAnnotation = useCallback(() => {
    const selected = annotationStore
      ?.getAnnotations()
      .find((annotation) => annotation.id === activeAnnotationId);
    if (selected) playAnnotation(selected);
  }, [annotationStore, activeAnnotationId, playAnnotation]);

  // The annotation keys that apply now (not installed by the hook: they go
  // into the one list below).
  const { shortcuts: annotationKeys } = useAnnotationKeyboardControls({
    store: annotationStore,
    activeAnnotationId,
    onActiveAnnotationChange: setActiveAnnotationId,
    // The multitrack timeline has no end (#851).
    duration: Infinity,
    linkEndpoints,
    continuousPlay,
    scrollContainerRef,
    onPlay: playSelectedAnnotation,
    enabled: false,
    shortcuts: annotationShortcuts,
  });

  // One list, so a key press runs one action: the first match. The order is
  // <daw-editor>'s: the app's shortcuts, an annotation key that applies, then
  // playback, splitting and undo, with core's bindings.
  //
  // Stop goes before the annotation keys while playing (maintainer): the
  // first Escape of a playing editor stops it and keeps the selection, the
  // next one, stopped, deselects. As in <daw-editor>.
  const playbackBindings = remapBindings(DEFAULT_PLAYBACK_SHORTCUTS, playbackShortcuts);
  const stop = { action: stopPlayback, description: 'Stop' };
  const shortcuts: KeyboardShortcut[] = [
    ...additionalShortcuts,
    ...(playback && isPlaying ? bindShortcuts(playbackBindings, { stop }) : []),
    ...(annotations ? annotationKeys : []),
    ...(playback
      ? bindShortcuts(playbackBindings, {
          playPause: { action: togglePlayPause, description: 'Play/Pause' },
          stop,
          rewindToStart: { action: rewindToStart, description: 'Rewind to start' },
        })
      : []),
    ...(clipSplitting
      ? bindShortcuts(remapBindings(DEFAULT_SPLITTING_SHORTCUTS, splittingShortcuts), {
          splitAtPlayhead: { action: splitClipAtPlayhead, description: 'Split clip at playhead' },
        })
      : []),
    ...(undoEnabled
      ? bindShortcuts(remapUndoBindings(undoShortcuts), {
          undo: { action: undo, description: 'Undo' },
          redo: { action: redo, description: 'Redo' },
        })
      : []),
  ];
  useKeyboardShortcuts({ shortcuts });

  return null;
};

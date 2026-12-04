import React from 'react';
import {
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
import {
  useActiveAnnotation,
  useTimeline,
  useAnnotations,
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
  const { duration } = useTimeline();
  const { annotations: annotationList } = useAnnotations();
  const { linkEndpoints, continuousPlay } = useAnnotationOptions();
  const { activeAnnotationId } = useActiveAnnotation();
  const { annotationStore, setActiveAnnotationId, scrollContainerRef, play } =
    usePlaybackControls();
  const { undo, redo } = useEditorControls();

  const { splitClipAtPlayhead } = useClipSplitting();

  // The app's shortcuts first: the first match runs, so one on a built-in's
  // own combination replaces it. Then the enabled features, with core's
  // bindings (the same keys as <daw-keyboard-shortcuts>).
  const allAdditional: KeyboardShortcut[] = [
    ...additionalShortcuts,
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

  // Playback shortcuts (or just additional if playback is off)
  usePlaybackShortcuts({
    enabled: playback || allAdditional.length > 0,
    ...(playback
      ? { additionalShortcuts: allAdditional, playbackShortcuts }
      : { shortcuts: allAdditional }),
  });

  // Annotation keyboard controls
  useAnnotationKeyboardControls({
    store: annotationStore,
    activeAnnotationId,
    onActiveAnnotationChange: setActiveAnnotationId,
    duration,
    linkEndpoints,
    continuousPlay,
    scrollContainerRef,
    onPlay: play,
    enabled: annotations && annotationList.length > 0,
    reservedBindings: additionalShortcuts,
    shortcuts: annotationShortcuts,
  });

  return null;
};

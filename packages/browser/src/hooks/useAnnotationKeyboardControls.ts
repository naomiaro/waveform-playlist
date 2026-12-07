import { useCallback, useLayoutEffect, useMemo, useRef, useSyncExternalStore } from 'react';
import {
  DEFAULT_ANNOTATION_SHORTCUTS,
  changedTickBasedAnnotation,
  annotationProblemMessage,
  bindShortcuts,
  keyBindingOf,
  remapBindings,
  updateAnnotationsIfValid,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationShortcutMap,
  AnnotationStore,
  KeyBinding,
  KeyboardShortcut,
} from '@waveform-playlist/core';
import { useAudioSettingsOptional, useZoomOptional } from '../contexts/providerContexts';
import { useKeyboardShortcuts } from './useKeyboardShortcuts';
import { moveAnnotationEnd, moveAnnotationStart } from '../utils/annotationBoundaryKeys';
import { warnTickBased } from '../utils/annotationTickBased';

const TIME_DELTA = 0.01; // 10ms adjustment per keypress

interface UseAnnotationKeyboardControlsOptions {
  /**
   * The owner of the annotations (`usePlaybackControls().annotationStore`).
   * The keys read the store, and each boundary key changes the active
   * annotation, found by id, in the store's list as it is when the key is
   * pressed (#867). Without a store there is nothing to move or select.
   */
  store: AnnotationStore | undefined;
  activeAnnotationId: string | null;
  /** Callback to set the active annotation ID for selection */
  onActiveAnnotationChange?: (id: string | null) => void;
  /** How far an end may be moved, in seconds; `Infinity` for no end but the
   *  last time below 2^22 s, the limit of an annotation's times
   *  (`<KeyboardShortcuts annotations>` passes it: the multitrack timeline has
   *  no end, #851). */
  duration: number;
  linkEndpoints: boolean;
  /** Whether continuous play is enabled (affects playback duration) */
  continuousPlay?: boolean;
  /**
   * Whether the hook listens for the keys. Default true. The `shortcuts` it
   * returns are built either way, for a list of your own.
   */
  enabled?: boolean;
  /**
   * Key combinations the app's own shortcuts use. An annotation key leaves a
   * key press that matches one of them alone (it does nothing and does not
   * prevent the default), so the app's shortcut runs in its place.
   */
  reservedBindings?: readonly KeyBinding[];
  /**
   * Other keys for the annotation actions, one binding per action
   * (`{ moveStartEarlier: { key: ',' } }`). A remapped action has that binding
   * in place of its default keys; the others keep theirs.
   */
  shortcuts?: AnnotationShortcutMap | null;
  /**
   * Optional: the scrolling elements of the views (the provider's
   * `usePlaybackControls().getScrollContainers`). A navigation key (Arrow
   * keys, Home, End), or a call of the returned `selectPrevious`,
   * `selectNext`, `selectFirst` or `selectLast`, scrolls the annotation it
   * selects into view in each view it is not fully in, as does a call of the
   * returned `scrollToAnnotation`; nothing else scrolls (#824). `null`
   * entries are skipped. Called when it scrolls; the latest function given is
   * the one called, so an inline one rebuilds nothing.
   */
  getScrollContainers?: () => readonly (HTMLElement | null)[];
  /** Optional: callback to start playback at a time with optional duration */
  onPlay?: (startTime: number, duration?: number) => void;
  /**
   * Samples per pixel, for the scroll position. Defaults to the zoom of the
   * provider above (either provider); pass it when the hook is used outside
   * one.
   */
  samplesPerPixel?: number;
  /** Sample rate, for the scroll position. Defaults to the provider's. */
  sampleRate?: number;
}

/**
 * Hook for keyboard-based annotation navigation and boundary editing
 *
 * Navigation Shortcuts:
 * - ArrowUp / ArrowLeft = Select previous annotation
 * - ArrowDown / ArrowRight = Select next annotation
 * - Home = Select first annotation
 * - End = Select last annotation
 * - Escape = Deselect annotation
 * - Enter = Play selected annotation
 *
 * Boundary Editing Shortcuts (requires active annotation):
 * - [ = Move start boundary earlier (left)
 * - ] = Move start boundary later (right)
 * - Shift+[ = Move end boundary earlier (left)
 * - Shift+] = Move end boundary later (right)
 *
 * Respects linkEndpoints and continuousPlay settings.
 *
 * With `getScrollContainers`, a navigation key (or a call of a returned
 * `select…` function) centres the annotation it selects, as far as the scroll
 * range allows, in each view where that annotation is not fully in view. A change
 * of the active annotation from elsewhere (playback, a click), a boundary
 * key, a store change or a zoom does not scroll (#824).
 *
 * @example
 * ```tsx
 * const { annotationStore, setActiveAnnotationId } = usePlaybackControls();
 * useAnnotationKeyboardControls({
 *   store: annotationStore,
 *   activeAnnotationId,
 *   onActiveAnnotationChange: setActiveAnnotationId,
 *   duration,
 *   linkEndpoints,
 * });
 * ```
 */
const NO_ANNOTATIONS: readonly AnnotationData[] = Object.freeze([]);
const NO_BINDINGS: readonly KeyBinding[] = [];
const leaveAlone = () => {};
const noSubscription = () => () => {};
const noAnnotations = () => NO_ANNOTATIONS;

/**
 * A boundary key's write: refused with a warning when the list it would make
 * breaks a rule of the store (#960), as the drag and the annotation controls
 * are, instead of a throw out of the key handler.
 */
function writeOrWarn(
  store: AnnotationStore | undefined,
  fn: (current: readonly AnnotationData[]) => readonly AnnotationData[]
): void {
  if (!store) return;
  const refused = { tickBased: null as string | null };
  const problem = updateAnnotationsIfValid(store, (current) => {
    const next = fn(current);
    // A tick-based annotation is not edited here (its seconds follow its ticks).
    const tickBased = changedTickBasedAnnotation(current, next);
    if (tickBased === null) return next;
    refused.tickBased = tickBased;
    return current;
  });
  if (refused.tickBased !== null) {
    warnTickBased(refused.tickBased);
    return;
  }
  if (!problem) return;
  console.warn(
    '[waveform-playlist] ' + annotationProblemMessage(problem) + ' The change is refused.'
  );
}

export function useAnnotationKeyboardControls({
  store,
  activeAnnotationId,
  onActiveAnnotationChange,
  duration,
  linkEndpoints,
  continuousPlay = false,
  enabled = true,
  reservedBindings = NO_BINDINGS,
  shortcuts: shortcutMap,
  getScrollContainers,
  onPlay,
  samplesPerPixel: samplesPerPixelProp,
  sampleRate: sampleRateProp,
}: UseAnnotationKeyboardControlsOptions) {
  // Called on every render, with a stand-in when there is no store.
  // Wrapped, so a store whose methods use `this` keeps working.
  const source = useMemo(
    () =>
      store
        ? {
            subscribe: (listener: () => void) => store.subscribe(listener),
            getSnapshot: () => store.getAnnotations(),
          }
        : { subscribe: noSubscription, getSnapshot: noAnnotations },
    [store]
  );
  const stored = useSyncExternalStore(source.subscribe, source.getSnapshot, source.getSnapshot);
  const annotations = stored;

  // The scroll position needs samplesPerPixel/sampleRate. Prefer explicit
  // options; otherwise read them from the provider's contexts (either
  // provider renders them). The optional readers
  // return null instead of throwing, so this hook is safe outside a provider.
  const audioSettings = useAudioSettingsOptional();
  const zoom = useZoomOptional();
  const samplesPerPixel = samplesPerPixelProp ?? zoom?.samplesPerPixel;
  const sampleRate = sampleRateProp ?? audioSettings?.sampleRate;

  const activeIndex = useMemo(() => {
    if (!activeAnnotationId) return -1;
    return annotations.findIndex((a) => a.id === activeAnnotationId);
  }, [annotations, activeAnnotationId]);

  // Read when a key scrolls: a layout effect, so a key pressed right after a
  // commit sees this render's function.
  const getScrollContainersRef = useRef(getScrollContainers);
  useLayoutEffect(() => {
    getScrollContainersRef.current = getScrollContainers;
  });

  // Scroll each view to show a specific annotation
  const scrollToAnnotation = useCallback(
    (annotationId: string) => {
      const containers = getScrollContainersRef.current?.();
      if (!containers || !samplesPerPixel || !sampleRate) return;

      const annotation = annotations.find((a) => a.id === annotationId);
      if (!annotation) return;

      const startPixel = (annotation.start * sampleRate) / samplesPerPixel;
      const endPixel = (annotation.end * sampleRate) / samplesPerPixel;
      const annotationCenter = (startPixel + endPixel) / 2;

      for (const container of containers) {
        if (!container) continue;
        const width = container.clientWidth;
        const visibleStart = container.scrollLeft;
        // Not fully visible in this view: centre it there.
        if (startPixel < visibleStart || endPixel > visibleStart + width) {
          container.scrollTo({
            left: Math.max(0, annotationCenter - width / 2),
            behavior: 'smooth',
          });
        }
      }
    },
    [annotations, samplesPerPixel, sampleRate]
  );

  const moveStartBoundary = useCallback(
    (delta: number) => {
      writeOrWarn(store, (current) => {
        const index = current.findIndex((a) => a.id === activeAnnotationId);
        return index < 0 ? current : moveAnnotationStart(current, index, delta, { linkEndpoints });
      });
    },
    [store, activeAnnotationId, linkEndpoints]
  );

  const moveEndBoundary = useCallback(
    (delta: number) => {
      writeOrWarn(store, (current) => {
        const index = current.findIndex((a) => a.id === activeAnnotationId);
        return index < 0
          ? current
          : moveAnnotationEnd(current, index, delta, { linkEndpoints, duration });
      });
    },
    [store, activeAnnotationId, duration, linkEndpoints]
  );

  // Navigation: select an annotation and scroll it into view. The scroll is
  // made here, by the key, and not by an effect on `activeAnnotationId`,
  // which also changes during playback and on a click (#824).
  const select = useCallback(
    (id: string) => {
      onActiveAnnotationChange?.(id);
      scrollToAnnotation(id);
    },
    [onActiveAnnotationChange, scrollToAnnotation]
  );

  const selectPrevious = useCallback(() => {
    if (!onActiveAnnotationChange || annotations.length === 0) return;

    if (activeIndex <= 0) {
      // If no selection or at first, select last annotation
      select(annotations[annotations.length - 1].id);
    } else {
      select(annotations[activeIndex - 1].id);
    }
  }, [annotations, activeIndex, onActiveAnnotationChange, select]);

  const selectNext = useCallback(() => {
    if (!onActiveAnnotationChange || annotations.length === 0) return;

    if (activeIndex < 0 || activeIndex >= annotations.length - 1) {
      // If no selection or at last, select first annotation
      select(annotations[0].id);
    } else {
      select(annotations[activeIndex + 1].id);
    }
  }, [annotations, activeIndex, onActiveAnnotationChange, select]);

  const selectFirst = useCallback(() => {
    if (!onActiveAnnotationChange || annotations.length === 0) return;
    select(annotations[0].id);
  }, [annotations, onActiveAnnotationChange, select]);

  const selectLast = useCallback(() => {
    if (!onActiveAnnotationChange || annotations.length === 0) return;
    select(annotations[annotations.length - 1].id);
  }, [annotations, onActiveAnnotationChange, select]);

  const clearSelection = useCallback(() => {
    if (!onActiveAnnotationChange) return;
    onActiveAnnotationChange(null);
  }, [onActiveAnnotationChange]);

  // Play the currently selected annotation
  const playActiveAnnotation = useCallback(() => {
    if (activeIndex < 0 || !onPlay) return;

    const annotation = annotations[activeIndex];
    // If continuous play is off, play just this annotation's duration
    const playDuration = !continuousPlay ? annotation.end - annotation.start : undefined;
    onPlay(annotation.start, playDuration);
  }, [annotations, activeIndex, continuousPlay, onPlay]);

  // The keys are core's `DEFAULT_ANNOTATION_SHORTCUTS`, the same as
  // <daw-annotation-track keyboard-controls>, with the app's remap applied.

  // The app's combinations go first in the list, bound to nothing: the first
  // match runs, so a key press of the app's reaches no annotation key and
  // keeps its default.
  const reserved = useMemo(
    (): KeyboardShortcut[] =>
      reservedBindings.map((binding) => ({
        ...keyBindingOf(binding),
        action: leaveAlone,
        preventDefault: false,
      })),
    [reservedBindings]
  );

  const bindings = useMemo(
    () => remapBindings(DEFAULT_ANNOTATION_SHORTCUTS, shortcutMap),
    [shortcutMap]
  );

  // One list, in the order of core's actions, holding only the keys that
  // apply now: the selection keys with annotations to select, Escape, Enter
  // and the boundary keys with one selected. (Close to <daw-annotation-track>,
  // which also takes the selection keys of an empty track and needs
  // `editable` for the boundary keys.) A key that does not apply is not in the list, so it reaches
  // whatever is matched next (Escape with nothing selected: Stop).
  const canSelect = annotations.length > 0 && !!onActiveAnnotationChange;
  const hasSelection = activeIndex >= 0;
  const shortcuts = useMemo(
    (): KeyboardShortcut[] =>
      bindShortcuts(bindings, {
        ...(canSelect && {
          selectPrevious: { action: selectPrevious, description: 'Select previous annotation' },
          selectNext: { action: selectNext, description: 'Select next annotation' },
          selectFirst: { action: selectFirst, description: 'Select first annotation' },
          selectLast: { action: selectLast, description: 'Select last annotation' },
        }),
        ...(canSelect &&
          hasSelection && {
            clearSelection: { action: clearSelection, description: 'Deselect annotation' },
          }),
        ...(hasSelection && {
          moveStartEarlier: {
            action: () => moveStartBoundary(-TIME_DELTA),
            description: 'Move annotation start earlier',
          },
          moveStartLater: {
            action: () => moveStartBoundary(TIME_DELTA),
            description: 'Move annotation start later',
          },
          moveEndEarlier: {
            action: () => moveEndBoundary(-TIME_DELTA),
            description: 'Move annotation end earlier',
          },
          moveEndLater: {
            action: () => moveEndBoundary(TIME_DELTA),
            description: 'Move annotation end later',
          },
          playActive: { action: playActiveAnnotation, description: 'Play selected annotation' },
        }),
      }),
    [
      bindings,
      canSelect,
      hasSelection,
      selectPrevious,
      selectNext,
      selectFirst,
      selectLast,
      clearSelection,
      moveStartBoundary,
      moveEndBoundary,
      playActiveAnnotation,
    ]
  );

  // One listener: a key press runs one annotation action.
  const installed = useMemo(() => [...reserved, ...shortcuts], [reserved, shortcuts]);
  useKeyboardShortcuts({ shortcuts: installed, enabled });

  return {
    moveStartBoundary,
    moveEndBoundary,
    selectPrevious,
    selectNext,
    selectFirst,
    selectLast,
    clearSelection,
    scrollToAnnotation,
    playActiveAnnotation,
    shortcuts,
  };
}

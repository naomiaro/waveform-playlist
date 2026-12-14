import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import type React from 'react';
import {
  DEFAULT_ANNOTATION_SHORTCUTS,
  annotationFocusAfterChange,
  annotationIdAfterChange,
  annotationIndexAfter,
  annotationWidgetAction,
  changedTickBasedAnnotation,
  annotationProblemMessage,
  bindShortcuts,
  matchesKeyBinding,
  remapBindings,
  takenBeforeAnnotationKeys,
  updateAnnotationsIfValid,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationShortcutAction,
  AnnotationShortcutMap,
  AnnotationStore,
  KeyBinding,
  KeyboardShortcut,
} from '@waveform-playlist/core';
import {
  useAnnotationTabStopOptional,
  useAudioSettingsOptional,
  useZoomOptional,
} from '../contexts/providerContexts';
import { moveAnnotationEnd, moveAnnotationStart } from '../utils/annotationBoundaryKeys';
import { warnTickBased } from '../utils/annotationTickBased';

const TIME_DELTA = 0.01; // 10ms adjustment per keypress

/** The annotation id of the widget item that holds `target`, or null. */
function itemIdOf(target: EventTarget | null, widget: HTMLElement): string | null {
  if (!(target instanceof Element)) return null;
  const item = target.closest<HTMLElement>('[data-annotation-id]');
  return item && widget.contains(item) ? (item.dataset.annotationId ?? null) : null;
}

/** Focuses the widget's item for `id`; the hook scrolls the views itself. */
function focusItem(widget: HTMLElement, id: string): void {
  for (const item of widget.querySelectorAll<HTMLElement>('[data-annotation-id]')) {
    if (item.dataset.annotationId === id) {
      item.focus({ preventScroll: true });
      return;
    }
  }
}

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
   *  last time below 2^22 s, the limit of an annotation's times. The
   *  library's lane and list pass the edge drag's limit: the end of the audio
   *  under `MediaElementProvider`, `Infinity` under `WebAudioProvider` (the
   *  multitrack timeline has no end, #851). */
  duration: number;
  linkEndpoints: boolean;
  /** Whether the boundary keys (`[ ] { }`) move the selected annotation's edges. Default false. */
  editable?: boolean;
  /**
   * Key combinations the app's own shortcuts use. An annotation key leaves a
   * key press that matches one of them alone (it does nothing and does not
   * prevent the default), so the app's shortcut runs in its place. The
   * shortcuts of a mounted `<KeyboardShortcuts>` (its `additionalShortcuts`,
   * and Stop while playing) go first without being listed here.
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
  /**
   * Plays an annotation: Enter, and the returned `playActiveAnnotation`.
   * Pass `playAnnotation` from `usePlaybackControls()` (either provider),
   * which selects and plays it as a click on it does, with the provider's
   * continuous play. Without it, Enter selects the annotation.
   */
  onPlay?: (annotation: AnnotationData) => void;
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
 * The keys of an annotation widget (#723): a lane or a list of annotations
 * that takes focus. The hook installs no listener: give the returned
 * `onKeyDown` and `onFocus` to the widget's element (with `onFocus`, focus
 * moves to the next annotation, else the previous, when the focused one is
 * removed, and stays on a renamed one whose old id is gone), and `tabIndex={0}` to the item whose
 * annotation id is the returned `tabStopId` (`-1` to the others), with the
 * id in its `data-annotation-id` attribute. A key moves the selection, and
 * focus moves to the item it selects. The library's lane
 * (`<WaveformAnnotationBoxes>`) and list (`<AnnotationList>`) use it.
 *
 * Navigation Shortcuts:
 * - ArrowUp / ArrowLeft = Select previous annotation
 * - ArrowDown / ArrowRight = Select next annotation
 * - Home = Select first annotation
 * - End = Select last annotation
 * - Escape = Deselect annotation
 * - Enter = Play the annotation at the Tab stop (and select it)
 *
 * Boundary Editing Shortcuts (require `editable` and a selected annotation):
 * - [ = Move start boundary earlier (left)
 * - ] = Move start boundary later (right)
 * - Shift+[ = Move end boundary earlier (left)
 * - Shift+] = Move end boundary later (right)
 *
 * Respects linkEndpoints.
 *
 * With `getScrollContainers`, a navigation key (or a call of a returned
 * `select…` function) centres the annotation it selects, as far as the scroll
 * range allows, in each view where that annotation is not fully in view. A change
 * of the active annotation from elsewhere (playback, a click), a boundary
 * key, a store change or a zoom does not scroll (#824).
 *
 * @example
 * ```tsx
 * const { annotationStore, setActiveAnnotationId, playAnnotation } = usePlaybackControls();
 * const { onKeyDown, onFocus, tabStopId } = useAnnotationKeyboardControls({
 *   store: annotationStore,
 *   activeAnnotationId,
 *   onActiveAnnotationChange: setActiveAnnotationId,
 *   duration,
 *   linkEndpoints,
 *   onPlay: playAnnotation,
 * });
 * <div role="listbox" aria-label="Annotations" onKeyDown={onKeyDown} onFocus={onFocus}>
 *   {annotations.map((a) => (
 *     <div key={a.id} role="option" data-annotation-id={a.id}
 *       aria-selected={a.id === activeAnnotationId}
 *       tabIndex={a.id === tabStopId ? 0 : -1}>{a.lines.join(' ')}</div>
 *   ))}
 * </div>
 * ```
 */
const NO_ANNOTATIONS: readonly AnnotationData[] = Object.freeze([]);
const NO_BINDINGS: readonly KeyBinding[] = [];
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
  editable = false,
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

  // Play the selected annotation.
  const playActiveAnnotation = useCallback(() => {
    if (activeIndex < 0 || !onPlay) return;
    onPlay(annotations[activeIndex]);
  }, [annotations, activeIndex, onPlay]);

  // The keys are core's `DEFAULT_ANNOTATION_SHORTCUTS`, the same as
  // <daw-annotation-track>, with the app's remap applied.

  const bindings = useMemo(
    () => remapBindings(DEFAULT_ANNOTATION_SHORTCUTS, shortcutMap),
    [shortcutMap]
  );

  // The actions for the selection, in the order of core's actions, holding
  // only those that apply now: the selection keys with annotations to select,
  // Escape and Enter with one selected, and the boundary keys with one
  // selected when `editable` (the widgets' rule). The list describes the
  // keys; the widgets handle them through `onKeyDown`, where Enter plays the
  // focused annotation rather than the selected one.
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
        ...(hasSelection &&
          editable && {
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
          }),
        ...(hasSelection && {
          playActive: { action: playActiveAnnotation, description: 'Play selected annotation' },
        }),
      }),
    [
      bindings,
      canSelect,
      hasSelection,
      editable,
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

  // The Tab stop: the selected annotation, else the one selected last (still
  // in the list: Escape keeps focus where it was), else the first. Derived
  // during render; the last selected id follows the prop during render.
  // Under a provider the provider owns it (one place for every widget, as
  // dawcore's track); outside one, this hook keeps its own.
  const tabStopOwner = useAnnotationTabStopOptional();
  const [ownLastSelectedId, setOwnLastSelectedId] = useState<string | null>(activeAnnotationId);
  if (activeAnnotationId !== null && activeAnnotationId !== ownLastSelectedId) {
    setOwnLastSelectedId(activeAnnotationId);
  }
  const lastSelectedId = tabStopOwner ? tabStopOwner.lastId : ownLastSelectedId;
  const tabStopIndex = useMemo(() => {
    if (activeIndex >= 0) return activeIndex;
    const last =
      lastSelectedId === null ? -1 : annotations.findIndex((a) => a.id === lastSelectedId);
    if (last >= 0) return last;
    return annotations.length > 0 ? 0 : -1;
  }, [annotations, activeIndex, lastSelectedId]);
  const tabStopId = tabStopIndex >= 0 ? annotations[tabStopIndex].id : null;

  // A navigation key asks for focus on the item it selects, in the widget it
  // was pressed in; the focus is given after the commit that draws the item
  // as the Tab stop, or at once when the item already is the Tab stop (no
  // commit changes `tabStopId` then, and a request left waiting would pull
  // focus back here when a later selection lands on that id). Nothing else
  // moves focus (a click focuses by itself).
  const focusRequestRef = useRef<{ widget: HTMLElement; id: string } | null>(null);
  useLayoutEffect(() => {
    const request = focusRequestRef.current;
    if (!request || request.id !== tabStopId) return;
    focusRequestRef.current = null;
    focusItem(request.widget, request.id);
  }, [tabStopId]);

  const runWidgetAction = useCallback(
    (
      action: AnnotationShortcutAction,
      widget: HTMLElement | null,
      index: number,
      selected: boolean
    ) => {
      const next = annotationIndexAfter(action, annotations.length, index, selected);
      if (next !== null) {
        if (!onActiveAnnotationChange) return;
        const id = annotations[next].id;
        if (widget && id === tabStopId) {
          focusRequestRef.current = null;
          focusItem(widget, id);
        } else {
          focusRequestRef.current = widget ? { widget, id } : null;
        }
        select(id);
        return;
      }
      switch (action) {
        case 'clearSelection':
          clearSelection();
          return;
        case 'moveStartEarlier':
          moveStartBoundary(-TIME_DELTA);
          return;
        case 'moveStartLater':
          moveStartBoundary(TIME_DELTA);
          return;
        case 'moveEndEarlier':
          moveEndBoundary(-TIME_DELTA);
          return;
        case 'moveEndLater':
          moveEndBoundary(TIME_DELTA);
          return;
        case 'playActive': {
          // `onPlay` selects it (the provider's `playAnnotation` does);
          // without one, Enter only selects it.
          const annotation = annotations[index];
          if (onPlay) onPlay(annotation);
          else onActiveAnnotationChange?.(annotation.id);
          return;
        }
      }
    },
    [
      annotations,
      tabStopId,
      onActiveAnnotationChange,
      onPlay,
      select,
      clearSelection,
      moveStartBoundary,
      moveEndBoundary,
    ]
  );

  // The widget's key handler. The app's shortcuts (`reservedBindings`, a
  // mounted <KeyboardShortcuts>'s own) and Stop while playing go first; an
  // Escape that cancelled a drag does nothing else.
  const handleKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement> | KeyboardEvent) => {
      const native = 'nativeEvent' in event ? event.nativeEvent : event;
      if (native.key === 'Escape' && native.defaultPrevented) return;
      if (takenBeforeAnnotationKeys(native)) return;
      if (reservedBindings.some((binding) => matchesKeyBinding(native, binding))) return;
      // The key acts from the item it was pressed on, as in dawcore: that is
      // the Tab stop, except for a box focused by a press on its edge handle.
      const widget = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
      const pressedId = widget ? itemIdOf(native.target, widget) : null;
      const pressedIndex =
        pressedId === null ? -1 : annotations.findIndex((a) => a.id === pressedId);
      const index = pressedIndex >= 0 ? pressedIndex : tabStopIndex;
      const selected = index >= 0 && index === activeIndex;
      const action = annotationWidgetAction(native, bindings, {
        count: annotations.length,
        index,
        selected,
        editable,
      });
      if (action === null) return;
      if (action !== 'playActive' && action !== 'clearSelection' && !onActiveAnnotationChange) {
        // Nothing to select with: leave the key alone.
        if (annotationIndexAfter(action, annotations.length, index, selected) !== null) return;
      }
      event.preventDefault();
      event.stopPropagation();
      runWidgetAction(action, widget, index, selected);
    },
    [
      reservedBindings,
      bindings,
      annotations,
      tabStopIndex,
      activeIndex,
      editable,
      onActiveAnnotationChange,
      runWidgetAction,
    ]
  );

  // Handed out with one identity: it reads the latest handler, written in a
  // layout effect so a key pressed right after a commit sees that render. A
  // selection change then gives the widget no new prop.
  // Focus after a change of the annotations (#723, maintainer): an id still
  // listed keeps focus (a swap included, #1172); a renamed annotation whose
  // old id is gone keeps focus under its new id; when the focused one is removed,
  // focus moves to the next still there, else the previous (core's
  // `annotationFocusAfterChange`), and that one becomes the Tab stop memory
  // (the Tab stop while nothing is selected). The
  // store tells its listeners before React draws the change, while focus is
  // still on the old item: only focus inside this widget counts, so focus
  // elsewhere on the page is never taken. The focus itself is given after the
  // commit that draws the target. `onFocus` tells the hook which element is
  // its widget.
  const widgetRef = useRef<HTMLElement | null>(null);
  const onFocus = useCallback((event: React.FocusEvent<HTMLElement>) => {
    widgetRef.current = event.currentTarget;
  }, []);
  const drawnIdsRef = useRef<readonly string[]>([]);
  const lastSelectedIdRef = useRef(lastSelectedId);
  const setTabStopMemory = tabStopOwner ? tabStopOwner.setLastId : setOwnLastSelectedId;
  const setTabStopMemoryRef = useRef(setTabStopMemory);
  const ownsMemoryRef = useRef(tabStopOwner === null);
  const changeFocusRef = useRef<{ widget: HTMLElement; id: string } | null>(null);
  // The store changes since the last commit (one batch, before React draws):
  // the item focused when the batch began, under its id now, the order drawn
  // then with every rename of the batch applied, and the Tab stop memory
  // then. Ids held (focus, the memory) follow a rename only when they are
  // gone (core's `annotationIdAfterChange`); the order follows every rename,
  // to find a removed item's neighbours. Each change decides again from
  // this; the commit ends the batch.
  const batchRef = useRef<{
    widget: HTMLElement;
    /** The id focused when the batch began, as drawn. */
    drawnFocusedId: string;
    /** That id after the batch's renames, by core's rule. */
    focusedId: string;
    order: readonly string[];
    /** The ids after the batch's last change: where a held focused id that
     *  `order` lost (another id renamed onto its place) finds its neighbours. */
    lastAfter: readonly string[];
    memory: string | null;
    /** The memory when the batch began, in the drawn ids. */
    startMemory: string | null;
    /** A change of the batch moved the memory (a removal). */
    memoryMoved: boolean;
  } | null>(null);
  const drawnAnnotationsRef = useRef<readonly AnnotationData[]>(annotations);
  useLayoutEffect(() => {
    drawnIdsRef.current = annotations.map((a) => a.id);
    drawnAnnotationsRef.current = annotations;
    lastSelectedIdRef.current = lastSelectedId;
    setTabStopMemoryRef.current = setTabStopMemory;
    ownsMemoryRef.current = tabStopOwner === null;
    batchRef.current = null;
    const request = changeFocusRef.current;
    if (!request) return;
    changeFocusRef.current = null;
    focusItem(request.widget, request.id);
  });
  useLayoutEffect(() => {
    if (!store) return;
    return store.subscribe((change) => {
      // Outside a provider this hook owns the memory: it follows a rename
      // whose old id is gone (core's `annotationIdAfterChange`), wherever
      // focus is (the provider does the same for its own).
      const renamed = change?.renamed;
      const after = store.getAnnotations().map((a) => a.id);
      if (ownsMemoryRef.current && renamed && renamed.size > 0) {
        setOwnLastSelectedId((last) =>
          last === null ? null : (annotationIdAfterChange(last, after, renamed) ?? last)
        );
      }
      // The store holds what is drawn: the batch, taken as one change, changed
      // nothing, and React draws nothing. Nothing moves: the memory is what it
      // was when the batch began, and the batch ends here.
      if (store.getAnnotations() === drawnAnnotationsRef.current) {
        const ended = batchRef.current;
        batchRef.current = null;
        changeFocusRef.current = null;
        if (ended) setTabStopMemoryRef.current(ended.startMemory);
        return;
      }
      let batch = batchRef.current;
      if (!batch) {
        const widget = widgetRef.current;
        const active = widget?.ownerDocument.activeElement ?? null;
        const focusedId = widget && active ? itemIdOf(active, widget) : null;
        if (!widget || focusedId === null || !drawnIdsRef.current.includes(focusedId)) return;
        batch = {
          widget,
          drawnFocusedId: focusedId,
          focusedId,
          order: drawnIdsRef.current,
          lastAfter: drawnIdsRef.current,
          memory: lastSelectedIdRef.current,
          startMemory: lastSelectedIdRef.current,
          memoryMoved: false,
        };
      }
      if (renamed && renamed.size > 0) {
        const held = (id: string) => annotationIdAfterChange(id, after, renamed) ?? id;
        batch = {
          ...batch,
          focusedId: held(batch.focusedId),
          order: batch.order.map((id) => renamed.get(id) ?? id),
          memory: batch.memory === null ? null : held(batch.memory),
        };
      }
      const focusedNow = batch.focusedId;
      // A held id another id was renamed onto in `order` (an insert by index
      // keys) finds its neighbours in the ids after the change before this one.
      const before = batch.order.includes(focusedNow) ? batch.order : batch.lastAfter;
      const moved = annotationFocusAfterChange(focusedNow, before, after);
      // Removed: its neighbour takes focus and the Tab stop memory. Renamed
      // (and still there): it keeps focus under the new id. Otherwise nothing
      // moves, and the memory is what it was when the batch began.
      const renamedTo =
        !moved && after.includes(focusedNow) && focusedNow !== batch.drawnFocusedId
          ? focusedNow
          : null;
      const targetId = moved ? moved.id : renamedTo;
      // The memory is written only when a removal moves it, or to put it back
      // after one, always as an id from after this change: a provider's own
      // rename of its memory skips a change a widget has written for (its
      // listener may run before or after this one), and the hook's own
      // memory (no provider) has had the renames applied at the top.
      if (moved) {
        setTabStopMemoryRef.current(moved.id);
        batch = { ...batch, memoryMoved: true };
      } else if (batch.memoryMoved) {
        setTabStopMemoryRef.current(batch.memory);
        batch = { ...batch, memoryMoved: false };
      }
      changeFocusRef.current = targetId === null ? null : { widget: batch.widget, id: targetId };
      batchRef.current = { ...batch, lastAfter: after };
    });
  }, [store]);

  const handleKeyDownRef = useRef(handleKeyDown);
  useLayoutEffect(() => {
    handleKeyDownRef.current = handleKeyDown;
  });
  const onKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLElement> | KeyboardEvent) => handleKeyDownRef.current(event),
    []
  );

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
    onKeyDown,
    onFocus,
    tabStopId,
  };
}

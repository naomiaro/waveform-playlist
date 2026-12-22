import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import {
  annotationIdAfterChange,
  annotationPlayEnd,
  createAnnotationLookup,
  createValueSource,
} from '@waveform-playlist/core';
import type {
  AnnotationData,
  AnnotationLookup,
  AnnotationPlayEnd,
  AnnotationShortcutMap,
  AnnotationStore,
} from '@waveform-playlist/core';
import type { AnnotationPreviewHandle } from '../hooks/useAnnotationDragHandlers';
import type {
  ActiveAnnotationContextValue,
  AnnotationOptionsContextValue,
  AnnotationTabStopContextValue,
  AnnotationsContextValue,
} from '../contexts/providerContexts';

/**
 * The `annotationList` prop of both providers: the three annotation options.
 * The annotations themselves are the `annotationStore` prop's (#867). The
 * provider holds the three options as state (`useAnnotationOptions()`, and the three setters of
 * `usePlaybackControls()`), and that state follows the prop: when the value
 * of a field changes, the option takes it. Between two changes of the prop a
 * setter (or one of the checkboxes) changes the option; the prop is not told.
 */
export interface AnnotationListProp {
  /** Whether annotations can be edited (text, ids, edges). Default: false. */
  editable?: boolean;
  /** Whether a dragged edge takes the edge it touches along. Default: false. */
  linkEndpoints?: boolean;
  /** Whether playback runs on past the end of an annotation. Default: false. */
  isContinuousPlay?: boolean;
  /**
   * Other keys for the annotation actions of the lane and the list, one
   * binding per action (`{ moveStartEarlier: { key: ',' } }`). A remapped
   * action has that binding in place of its default keys; the others keep
   * theirs. Read by both widgets (`useAnnotationOptions().shortcuts`).
   */
  shortcuts?: AnnotationShortcutMap | null;
}

export interface UseAnnotationStateOptions {
  /** The owner of the annotations (#867); without it there are none. */
  annotationStore: AnnotationStore | undefined;
  annotationList: AnnotationListProp | undefined;
}

export interface AnnotationState {
  /** The store's annotations; `[]` without a store. */
  annotations: readonly AnnotationData[];
  /**
   * The current annotations, for the animation loop, so an annotation edit
   * does not restart it. Reads the store at the moment of the call. Stable.
   */
  getAnnotations: () => readonly AnnotationData[];
  /** Cached per-frame lookups. */
  annotationLookup: AnnotationLookup<AnnotationData>;
  /** Created once: the annotations as an edge drag in progress would leave them. */
  annotationPreview: AnnotationPreviewHandle;
  /** The selection: written by the user and the app, never by playback. */
  setActiveAnnotationId: (id: string | null) => void;
  /**
   * The annotation the playhead is in. The animation loop writes it while
   * playing, `usePausedAnnotationMark` while paused, and it is `null` when
   * playback stops.
   */
  playingAnnotationIdRef: React.RefObject<string | null>;
  setPlayingAnnotationId: (id: string | null) => void;
  /**
   * The id of the annotation the running play ends with, or `null`: set by
   * the provider's `playAnnotation` with continuous play off, cleared by
   * whatever replaces or ends that play. Not the selection.
   */
  playEndsWithAnnotationRef: React.RefObject<string | null>;
  /**
   * True while a play of an annotation is paused: set by the provider's
   * `pause` (a second pause leaves it), cleared by its next play and by whatever moves the cursor
   * (a seek, a cursor move, a Stop). An open-ended play from the cursor
   * while it is set carries on as the annotation's play (maintainer, #1080).
   */
  annotationPlayPausedRef: React.RefObject<boolean>;
  /**
   * Playback stopped (not paused): nothing is playing and no play is left
   * to end with an annotation. The selection is not touched. Stable.
   */
  annotationPlaybackStopped: () => void;
  /**
   * Where the running play of an annotation ends now (core's
   * `annotationPlayEnd`, `<daw-editor>`'s rule too, #1295), read from the
   * store at the moment of the call; `null` when the play is not one of an
   * annotation. `heldEnd` is the end the play has. Stable.
   */
  playedAnnotationEnd: (heldEnd: number, position: number) => AnnotationPlayEnd | null;
  /** `{ activeAnnotationId, playingAnnotationId }`, memoized: the public value. */
  activeAnnotationValue: ActiveAnnotationContextValue;
  /** The widgets' Tab stop memory (internal context), memoized. */
  annotationTabStopValue: AnnotationTabStopContextValue;
  continuousPlay: boolean;
  continuousPlayRef: React.RefObject<boolean>;
  setContinuousPlay: (enabled: boolean) => void;
  setAnnotationsEditable: (enabled: boolean) => void;
  setLinkEndpoints: (enabled: boolean) => void;
  /** `{ annotations }`, memoized: the public annotations value. */
  annotationsValue: AnnotationsContextValue;
  /** The three options, memoized: the public options value. */
  annotationOptionsValue: AnnotationOptionsContextValue;
}

/**
 * A boolean option held as state that follows a prop (#686): it starts from
 * the prop (false when absent), a setter changes it, and when the prop's
 * value changes the option takes the new value. The comparison is made during
 * render against the last prop value seen, kept as state: no effect, so a
 * StrictMode remount or a revealed `<Activity>` does not put an unchanged
 * prop back over a value the user chose. The setter keeps its identity.
 */
function useFollowedOption(prop: boolean | undefined): [boolean, (value: boolean) => void] {
  // A field that is left out says false: leaving it out and writing `false`
  // are the same value, not a change.
  const wanted = prop ?? false;
  const [value, setValue] = useState(wanted);
  const [seen, setSeen] = useState(wanted);
  if (seen !== wanted) {
    setSeen(wanted);
    setValue(wanted);
    return [wanted, setValue];
  }
  return [value, setValue];
}

/**
 * The selection as asked for. `seq` tells one call of the setter from the
 * next (a rename keeps it). A request not yet rendered keeps the one before
 * it in `previous`: an id the store does not hold at render is ignored, as
 * if the call had not been made, as `<daw-annotation-track>` ignores it. A
 * rendered request has no `previous`; `refused` is the id a render ignored.
 */
interface SelectionRequest {
  readonly id: string | null;
  readonly seq: number;
  readonly previous?: SelectionRequest;
  readonly refused?: string;
}
const NO_REQUEST: SelectionRequest = { id: null, seq: 0 };

/** The first id along the chain that the store holds, or `null`; a rendered request ends the chain. */
function resolveRequest(request: SelectionRequest, holds: (id: string) => boolean): string | null {
  for (let r: SelectionRequest | undefined = request; r; r = r.previous) {
    if (r.id === null || holds(r.id)) return r.id;
  }
  return null;
}

/**
 * The request with the store's renames applied along its chain by core's rule
 * (`annotationIdAfterChange`: an id still listed after the change is kept, a
 * swap included); the same object when none applies.
 */
function renameRequest(
  request: SelectionRequest,
  after: readonly string[],
  renamed: ReadonlyMap<string, string>
): SelectionRequest {
  const id =
    request.id === null
      ? null
      : (annotationIdAfterChange(request.id, after, renamed) ?? request.id);
  const previous = request.previous && renameRequest(request.previous, after, renamed);
  if (id === request.id && previous === request.previous) return request;
  return { ...request, id, previous };
}

/**
 * The annotation state of a provider. The two setters that the animation loop
 * depends on (the playing annotation, continuous play) write their ref first
 * and the state second, so a running loop reads the new value on its next
 * frame, before React has rendered. Every function and the preview keep their
 * identity.
 */
const NO_ANNOTATIONS: readonly AnnotationData[] = Object.freeze([]);
const noSubscription = () => () => {};
const noAnnotations = () => NO_ANNOTATIONS;

export function useAnnotationState({
  annotationStore,
  annotationList,
}: UseAnnotationStateOptions): AnnotationState {
  // Called on every render, with a stand-in when there is no store. The
  // store validates what it holds (numeric start/end, unique ids).
  // Wrapped, so a store whose methods use `this` keeps working.
  const source = useMemo(
    () =>
      annotationStore
        ? {
            subscribe: (listener: () => void) => annotationStore.subscribe(listener),
            getSnapshot: () => annotationStore.getAnnotations(),
          }
        : { subscribe: noSubscription, getSnapshot: noAnnotations },
    [annotationStore]
  );
  const annotations = useSyncExternalStore(
    source.subscribe,
    source.getSnapshot,
    source.getSnapshot
  );

  // The animation loop reads the store at each frame, through the latest prop.
  const storeRef = useRef(annotationStore);
  storeRef.current = annotationStore;
  const getAnnotations = useCallback(
    () => (storeRef.current ? storeRef.current.getAnnotations() : NO_ANNOTATIONS),
    []
  );
  const [annotationLookup] = useState(() => createAnnotationLookup<AnnotationData>());

  // Two values with one owner each (#1080). The selection is the user's.
  // The playing annotation is playback's: a projection of the playhead and
  // the store that nothing reads back as input.
  //
  // The selection: the id asked for, by the user or the app. It is published
  // only while the store holds it (#1083). One that leaves the store
  // (removed, another store) is cleared during render, so no commit shows it
  // and an annotation added later with that id is not selected. An id asked
  // for that the store does not hold is ignored, as if the call had not been
  // made, as `<daw-annotation-track>` ignores it. Judged at render, not at the call,
  // so a select made in the same batch as the change that adds the id (a new
  // store, a child effect before the parent's `store.set`) is taken.
  const [request, setRequest] = useState<SelectionRequest>(NO_REQUEST);
  const activeAnnotationId = resolveRequest(request, (id) => annotations.some((a) => a.id === id));
  if (request.previous !== undefined || request.id !== activeAnnotationId) {
    // Settle the request to what this render publishes. Functional and by
    // identity: it replaces only the request it saw, so an update queued in
    // another lane (a rename's, below, made in a transition) is kept. The
    // sequence number stays, so the warning below can tell an ignored id
    // from a request that has not been rendered yet.
    const refused = request.id !== activeAnnotationId ? (request.id ?? undefined) : undefined;
    setRequest((r) =>
      r === request ? { id: activeAnnotationId, seq: r.seq, ...(refused && { refused }) } : r
    );
  }

  // The annotation the running or paused play ends with (see AnnotationState).
  const playEndsWithAnnotationRef = useRef<string | null>(null);
  const annotationPlayPausedRef = useRef(false);

  // The store state the Tab stop memory was last written for (a widget's
  // write is an id from after that change).
  const memoryWrittenForRef = useRef<readonly AnnotationData[] | null>(null);
  // A rename the store reports moves the selection with the annotation when
  // its id is gone (core's `annotationIdAfterChange`, both editors' rule: an
  // id still listed keeps the selection, as in a swap). A layout effect, so the subscription to a new store is made before any
  // passive effect of the tree runs (a child's effect that renames in it).
  // A child's LAYOUT effect runs before this one: a rename it makes in a
  // store given in the same commit is not seen (the store keeps no history
  // to catch up from), and the selection is cleared as for a removal.
  useLayoutEffect(() => {
    if (!annotationStore) return;
    return annotationStore.subscribe((change) => {
      // A widget's write counts for one notification only: the record is read
      // once, here, and cleared, so an older array a store hands back later
      // (an undo stack) does not match it. A write made after this listener
      // (a widget that subscribed later) is read at the next notification.
      const writtenForThis = memoryWrittenForRef.current === annotationStore.getAnnotations();
      memoryWrittenForRef.current = null;
      const renamed = change?.renamed;
      if (!renamed || renamed.size === 0) return;
      const after = annotationStore.getAnnotations().map((a) => a.id);
      setRequest((r) => renameRequest(r, after, renamed));
      // So does the annotation being played, whose end the play follows.
      const played = playEndsWithAnnotationRef.current;
      if (played !== null) {
        playEndsWithAnnotationRef.current =
          annotationIdAfterChange(played, after, renamed) ?? played;
      }
      // The widgets' Tab stop memory follows its annotation too, unless a
      // widget's listener has already written it for this change (an id
      // from after the change). Listener order depends on when each
      // subscribed: written first, it is kept here; written after, the
      // plain write lands after this update and wins.
      if (writtenForThis) return;
      setLastTabStopId((last) =>
        last === null ? null : (annotationIdAfterChange(last, after, renamed) ?? last)
      );
    });
  }, [annotationStore]);

  // An id that was asked for and ignored at render warns, once, from an
  // effect. The effect judges only the commit that holds the latest request
  // asked: a child's effect runs before this one in the same flush, and its
  // request is rendered in the next commit. The refs are written only by the
  // setter and this effect.
  const seqRef = useRef(0);
  const askedRef = useRef<number | null>(null);
  const setActiveAnnotationId = useCallback((id: string | null) => {
    const seq = ++seqRef.current;
    askedRef.current = id === null ? null : seq;
    // `null` is always taken, so it needs no fallback (and no settling render).
    setRequest((r) => (id === null ? { id, seq } : { id, seq, previous: r }));
  }, []);
  useEffect(() => {
    if (askedRef.current === null || askedRef.current !== request.seq) return;
    askedRef.current = null;
    if (request.refused === undefined) return;
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          `[waveform-playlist] setActiveAnnotationId: no annotation "${request.refused}" in the store; the request is ignored`
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  });
  const [playingAnnotationId, setPlayingAnnotationIdState] = useState<string | null>(null);
  const playingAnnotationIdRef = useRef<string | null>(null);
  const setPlayingAnnotationId = useCallback((value: string | null) => {
    if (playingAnnotationIdRef.current === value) return;
    playingAnnotationIdRef.current = value;
    setPlayingAnnotationIdState(value);
  }, []);
  const annotationPlaybackStopped = useCallback(() => {
    playEndsWithAnnotationRef.current = null;
    annotationPlayPausedRef.current = false;
    setPlayingAnnotationId(null);
  }, [setPlayingAnnotationId]);
  const playedAnnotationEnd = useCallback(
    (heldEnd: number, position: number) => {
      const id = playEndsWithAnnotationRef.current;
      if (id === null) return null;
      const annotation = annotationLookup.byId(getAnnotations(), id);
      return annotationPlayEnd({ annotation, heldEnd, position });
    },
    [annotationLookup, getAnnotations]
  );
  const activeAnnotationValue = useMemo(
    () => ({ activeAnnotationId, playingAnnotationId }),
    [activeAnnotationId, playingAnnotationId]
  );

  // The annotation selected last: the widgets' Tab stop when none is
  // selected (the roving-tabindex rule). Follows the selection during render;
  // a widget sets it where focus went after the focused annotation was removed.
  const [lastTabStopId, setLastTabStopId] = useState<string | null>(activeAnnotationId);
  if (activeAnnotationId !== null && activeAnnotationId !== lastTabStopId) {
    setLastTabStopId(activeAnnotationId);
  }
  const setLastId = useCallback(
    (id: string | null) => {
      memoryWrittenForRef.current = annotationStore?.getAnnotations() ?? null;
      setLastTabStopId(id);
    },
    [annotationStore]
  );
  const annotationTabStopValue = useMemo(
    () => ({ lastId: lastTabStopId, setLastId }),
    [lastTabStopId, setLastId]
  );

  const [continuousPlay, setContinuousPlayState] = useFollowedOption(
    annotationList?.isContinuousPlay
  );
  // Written during render as well as by the setter, so that a value taken
  // from the prop reaches the animation loop too. The setter writes it first:
  // a running loop reads the new value on its next frame, before React has
  // rendered.
  const continuousPlayRef = useRef<boolean>(continuousPlay);
  continuousPlayRef.current = continuousPlay;
  const setContinuousPlay = useCallback(
    (value: boolean) => {
      continuousPlayRef.current = value;
      setContinuousPlayState(value);
    },
    [setContinuousPlayState]
  );

  const [editable, setAnnotationsEditable] = useFollowedOption(annotationList?.editable);
  const [linkEndpoints, setLinkEndpoints] = useFollowedOption(annotationList?.linkEndpoints);

  // The remap is the prop's, compared by its content: an app writes it inline,
  // and a new object with the same bindings changes nothing.
  const shortcutsKey = JSON.stringify(annotationList?.shortcuts ?? null);
  // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the content
  const shortcuts = useMemo(() => annotationList?.shortcuts ?? null, [shortcutsKey]);

  const annotationsValue = useMemo(() => ({ annotations }), [annotations]);
  const annotationOptionsValue = useMemo(
    () => ({ editable, linkEndpoints, continuousPlay, shortcuts }),
    [editable, linkEndpoints, continuousPlay, shortcuts]
  );

  const [annotationPreview] = useState<AnnotationPreviewHandle>(() =>
    createValueSource<AnnotationData[] | null>(null)
  );

  return {
    annotations,
    getAnnotations,
    annotationLookup,
    annotationPreview,
    setActiveAnnotationId,
    playingAnnotationIdRef,
    setPlayingAnnotationId,
    playEndsWithAnnotationRef,
    annotationPlayPausedRef,
    annotationPlaybackStopped,
    playedAnnotationEnd,
    activeAnnotationValue,
    annotationTabStopValue,
    continuousPlay,
    continuousPlayRef,
    setContinuousPlay,
    setAnnotationsEditable,
    setLinkEndpoints,
    annotationsValue,
    annotationOptionsValue,
  };
}

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import { createAnnotationLookup, createValueSource } from '@waveform-playlist/core';
import type { AnnotationData, AnnotationLookup, AnnotationStore } from '@waveform-playlist/core';
import type { AnnotationPreviewHandle } from '../hooks/useAnnotationDragHandlers';
import type {
  ActiveAnnotationContextValue,
  AnnotationOptionsContextValue,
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
   * The annotation the playhead is in, for the animation loop, which is the
   * only writer of it: the setter while playing, `null` when playback stops.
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
  /** `{ activeAnnotationId, playingAnnotationId }`, memoized: the public value. */
  activeAnnotationValue: ActiveAnnotationContextValue;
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
 * The annotation state of a provider. The two setters that the animation loop
 * depends on (the playing annotation, continuous play) write their ref first
 * and the state second, so a running loop reads the new value on its next
 * frame, before React has rendered. Every function and the preview keep their
 * identity.
 */
/**
 * What `setActiveAnnotationId` asked for. `seq` tells one call from the next
 * (a rename keeps it); `refused` is the id a render found the store without.
 */
interface SelectionRequest {
  readonly id: string | null;
  readonly seq: number;
  readonly refused?: string;
}
const NO_REQUEST: SelectionRequest = { id: null, seq: 0 };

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
  // The selection: the id asked for, by the user or the app. It is published only while the
  // store holds it (#1083): one that left the store (removed, another store)
  // or that never was in it is cleared during render, so no commit shows it
  // and an annotation added later with that id is not selected. Judged at
  // render, not at the call, so a select made in the same batch as the change
  // that adds the id (a new store, a child effect before the parent's
  // `store.set`) is taken.
  const [request, setRequest] = useState<SelectionRequest>(NO_REQUEST);
  const requestedId = request.id;
  const requestedHeld = requestedId !== null && annotations.some((a) => a.id === requestedId);
  if (requestedId !== null && !requestedHeld) {
    // Functional and by identity: it replaces only the request it saw, so an
    // update queued in another lane (a rename's, below, made in a transition)
    // is kept. The sequence number stays, so the warning below can tell this
    // refusal from a request that has not been rendered yet.
    setRequest((r) => (r === request ? { id: null, seq: r.seq, refused: requestedId } : r));
  }
  const activeAnnotationId = requestedHeld ? requestedId : null;

  // A rename the store reports moves the selection with the annotation. A
  // layout effect, so the subscription to a new store is made before any
  // passive effect of the tree runs (a child's effect that renames in it).
  useLayoutEffect(() => {
    if (!annotationStore) return;
    return annotationStore.subscribe((change) => {
      const renamed = change?.renamed;
      if (!renamed || renamed.size === 0) return;
      setRequest((r) => {
        const to = r.id !== null ? renamed.get(r.id) : undefined;
        return to === undefined ? r : { id: to, seq: r.seq };
      });
    });
  }, [annotationStore]);

  // An id that was asked for and refused at render warns, once, from an
  // effect. The effect judges only the commit that holds the latest request
  // asked: a child's effect runs before this one in the same flush, and its
  // request is rendered in the next commit. The refs are written only by the
  // setter and this effect.
  const seqRef = useRef(0);
  const askedRef = useRef<number | null>(null);
  const setActiveAnnotationId = useCallback((id: string | null) => {
    const seq = ++seqRef.current;
    askedRef.current = id === null ? null : seq;
    setRequest({ id, seq });
  }, []);
  useEffect(() => {
    if (askedRef.current === null || askedRef.current !== request.seq) return;
    askedRef.current = null;
    if (request.refused === undefined) return;
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          `[waveform-playlist] setActiveAnnotationId: no annotation "${request.refused}" in the store; nothing is selected`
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
  const playEndsWithAnnotationRef = useRef<string | null>(null);
  const annotationPlayPausedRef = useRef(false);
  const annotationPlaybackStopped = useCallback(() => {
    playEndsWithAnnotationRef.current = null;
    annotationPlayPausedRef.current = false;
    setPlayingAnnotationId(null);
  }, [setPlayingAnnotationId]);
  const activeAnnotationValue = useMemo(
    () => ({ activeAnnotationId, playingAnnotationId }),
    [activeAnnotationId, playingAnnotationId]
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

  const annotationsValue = useMemo(() => ({ annotations }), [annotations]);
  const annotationOptionsValue = useMemo(
    () => ({ editable, linkEndpoints, continuousPlay }),
    [editable, linkEndpoints, continuousPlay]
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
    activeAnnotationValue,
    continuousPlay,
    continuousPlayRef,
    setContinuousPlay,
    setAnnotationsEditable,
    setLinkEndpoints,
    annotationsValue,
    annotationOptionsValue,
  };
}

/**
 * useEngineLifetime
 *
 * The engine of `WebAudioProvider` around an arrangement (#812). The
 * arrangement owns the tracks, the mix, the undo history and the loading, and
 * outlives every engine: this hook builds an engine on it on mount and when
 * `createAdapter` changes identity or `zoomLevels` changes content (QG), disposes
 * it in every cleanup, and gives the arrangement the context it decodes with.
 * A track edit builds nothing: the engine follows the arrangement (#798).
 *
 * It also owns what a play waiting for an engine needs (#675, the six rules of
 * `notes/playback-and-engine.md`, "Engine Rebuilds vs Playback"):
 * `pendingResumeRef`, `engineBuildInFlightRef` and `engineEpoch`. The
 * provider's `play`, `pause`, `stop` and resume effect read and write them.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  attachDecodeContext,
  EditorEngine,
  type Arrangement,
  type PlayoutAdapter,
} from '@waveform-playlist/engine';
import { DEFAULT_SAMPLE_RATE } from '@waveform-playlist/core';
import type { CreateAdapter } from '../playout/createAdapter';
import { docsUrl } from '../utils/docsUrl';

/** A play that must start once the engine being built is assigned. */
export interface PendingResume {
  position: number;
  /** Set for duration-limited playback. */
  endTime?: number;
}

export interface UseEngineLifetimeOptions {
  arrangement: Arrangement;
  /** Makes the adapter of each engine. A new identity builds a new engine. */
  createAdapter: CreateAdapter;
  /**
   * The provider's props object: new when the app renders the provider, the
   * same when the provider renders from its own state. The development
   * warning about a `createAdapter` that is new on every render counts only
   * the app's renders.
   */
  props: object;
  /** The provider's `sampleRate` prop: the rate until the first adapter exists. */
  sampleRateProp?: number;
  /** Compared by content: an inline array with the same levels builds nothing. */
  zoomLevels?: readonly number[];
  samplesPerPixelRef: React.RefObject<number>;
  /** Where a bounded play stops: carried into the resume of a play a rebuild interrupts. */
  playbackEndTimeRef: React.RefObject<number | null>;
  /** Give a new engine the provider's selection, loop, volume and selected track. */
  seedEngine: (engine: EditorEngine) => void;
  /** Subscribe to a new engine (`stop`). */
  onEngine: (engine: EditorEngine) => void;
  stopAnimationFrameLoop: () => void;
  /** The latest committed `onError` (QG). */
  onErrorRef: React.RefObject<((error: Error) => void) | undefined>;
  /**
   * A build that is still current failed: no engine is coming until a later
   * build. Called before `onError`.
   */
  onBuildFailure?: () => void;
}

export interface EngineLifetime {
  engineRef: React.RefObject<EditorEngine | null>;
  adapterRef: React.RefObject<PlayoutAdapter | null>;
  /** Bumped each time a freshly built engine is assigned. */
  engineEpoch: number;
  /** Ask for another run of what follows `engineEpoch` (a play handed to an engine already assigned). */
  bumpEngineEpoch: () => void;
  /** True while an assigned engine is current: false from the start of each
   *  build until its engine is assigned, and after a cleanup disposed it. */
  isEngineAttached: boolean;
  /** True from the start of a build until its engine is assigned, it fails or it is superseded. */
  engineBuildInFlightRef: React.RefObject<boolean>;
  /** The play waiting for the engine being built (#675). */
  pendingResumeRef: React.RefObject<PendingResume | null>;
  /** Whether the current engine's `init()` has run; false for each new engine. */
  audioInitializedRef: React.RefObject<boolean>;
  /** The `sampleRate` prop or 48000 until the first adapter exists, then the adapter's. */
  sampleRate: number;
  /** True from mount with the `sampleRate` prop, else from the first adapter on. */
  isSampleRateKnown: boolean;
}

interface Deferred<T> {
  promise: Promise<T>;
  resolve(value: T): void;
}

function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** What one run of the build effect needs; `latest` is read when the build reaches it. */
interface BuildContext {
  arrangement: Arrangement;
  createAdapter: CreateAdapter;
  zoomLevels: readonly number[] | undefined;
  latest: React.RefObject<UseEngineLifetimeOptions>;
  engineRef: React.RefObject<EditorEngine | null>;
  adapterRef: React.RefObject<PlayoutAdapter | null>;
  engineBuildInFlightRef: React.RefObject<boolean>;
  pendingResumeRef: React.RefObject<PendingResume | null>;
  audioInitializedRef: React.RefObject<boolean>;
  /** Called with a new engine's adapter once the engine is assigned. */
  onAssigned: (adapter: PlayoutAdapter) => void;
  setSampleRate: (rate: number) => void;
  /** The arrangement the assigned engine plays, or `null` while none is assigned. */
  setAttachedTo: (arrangement: Arrangement | null) => void;
  bumpEngineEpoch: () => void;
}

interface BuildRun {
  cancelled: boolean;
}

async function buildEngine(ctx: BuildContext, run: BuildRun): Promise<void> {
  let engine: EditorEngine | null = null;
  try {
    // A new adapter needs its AudioContext resumed on the first play.
    ctx.audioInitializedRef.current = false;
    // Called inside an async function: a factory that throws at once rejects,
    // and the rejection lands after the current tick, when a run that
    // StrictMode or a quick prop change superseded is already cancelled (a
    // cancelled run reports nothing).
    const adapter = await (async () => {
      if (typeof ctx.createAdapter !== 'function') throw new TypeError(MISSING_CREATE_ADAPTER);
      return ctx.createAdapter();
    })();
    if (run.cancelled) {
      // Superseded: the next run owns engineBuildInFlightRef now.
      adapter.dispose();
      return;
    }
    ctx.setSampleRate(adapter.audioContext.sampleRate);
    ctx.adapterRef.current = adapter;
    engine = new EditorEngine({
      adapter,
      arrangement: ctx.arrangement,
      // The provider attaches the decode context itself, once per mount.
      attachDecodeContext: false,
      samplesPerPixel: ctx.latest.current.samplesPerPixelRef.current,
      zoomLevels: ctx.zoomLevels && [...ctx.zoomLevels],
    });
    const latest = ctx.latest.current;
    latest.seedEngine(engine);
    latest.onEngine(engine);
    ctx.engineRef.current = engine;
    ctx.engineBuildInFlightRef.current = false;
    ctx.onAssigned(adapter);
    ctx.setAttachedTo(ctx.arrangement);
    // Starts any play queued for this engine (the provider's resume effect).
    ctx.bumpEngineEpoch();
  } catch (error) {
    reportBuildFailure(ctx, run, engine, error);
  }
}

/** A build that failed: nothing it made stays reachable, and no queued play waits for it. */
function reportBuildFailure(
  ctx: BuildContext,
  run: BuildRun,
  engine: EditorEngine | null,
  error: unknown
): void {
  if (ctx.engineRef.current === null) {
    // Made but never assigned: the cleanup cannot reach it. Disposing the
    // engine disposes its adapter and lets go of the arrangement.
    const leftover = engine ?? ctx.adapterRef.current;
    try {
      leftover?.dispose();
    } catch (disposeErr) {
      console.warn(
        '[waveform-playlist] adapter dispose after load failure threw: ' + String(disposeErr)
      );
    }
    ctx.adapterRef.current = null;
  }
  // A build that was superseded or unmounted says nothing, neither to the
  // console nor to `onError`: the build that replaced it speaks for itself
  // (maintainer, C1 = b; on `main` `onError` was called for it too).
  if (run.cancelled) return;
  const onError = ctx.latest.current.onErrorRef.current;
  // No engine is coming: a queued play would otherwise wait forever and fire
  // on some later, unrelated rebuild.
  ctx.engineBuildInFlightRef.current = false;
  ctx.pendingResumeRef.current = null;
  ctx.latest.current.onBuildFailure?.();
  // An error, not a warning: the playlist cannot be played until a later
  // build succeeds.
  // Our own messages carry the prefix already: print it once.
  const reason = (error instanceof Error ? error.message : String(error)).replace(
    /^\[waveform-playlist\] /,
    ''
  );
  console.error(
    '[waveform-playlist] The playlist could not be built and stays in its loading ' +
      'state (it cannot be played). Reason: ' +
      reason +
      (onError ? '' : ' Pass `onError` to WebAudioProvider to show this in your app.')
  );
  onError?.(error instanceof Error ? error : new Error(String(error)));
}

/** The provider's rate: the prop or 48000 until an adapter says otherwise (B1b). */
function useKnownSampleRate(sampleRateProp: number | undefined) {
  const [sampleRate, setSampleRateState] = useState(() => sampleRateProp ?? DEFAULT_SAMPLE_RATE);
  const [isSampleRateKnown, setIsSampleRateKnown] = useState(() => sampleRateProp !== undefined);
  const setSampleRate = useCallback((rate: number) => {
    setSampleRateState(rate);
    setIsSampleRateKnown(true);
  }, []);
  return { sampleRate, isSampleRateKnown, setSampleRate };
}

/**
 * The decode context: attached once per mount (and again after an
 * <Activity> reveal), detached in the cleanup, which aborts the loads in
 * flight. The getter gives the current adapter's context; while there is no
 * adapter it waits for the next engine's (`onAssigned`). It never rejects.
 */
function useDecodeContext(
  arrangement: Arrangement,
  adapterRef: React.RefObject<PlayoutAdapter | null>
): (adapter: PlayoutAdapter) => void {
  const arrivalRef = useRef<Deferred<BaseAudioContext> | null>(null);
  const getDecodeContext = useCallback(async (): Promise<BaseAudioContext> => {
    const adapter = adapterRef.current;
    if (adapter) return adapter.audioContext;
    arrivalRef.current ??= deferred<BaseAudioContext>();
    return arrivalRef.current.promise;
  }, [adapterRef]);
  useEffect(
    () => attachDecodeContext(arrangement, getDecodeContext),
    [arrangement, getDecodeContext]
  );
  return useCallback((adapter: PlayoutAdapter) => {
    const arrival = arrivalRef.current;
    arrivalRef.current = null;
    arrival?.resolve(adapter.audioContext);
  }, []);
}

/**
 * Dispose the current engine ahead of a rebuild, leaving nothing reachable
 * through engineRef or adapterRef. If the engine is PLAYING at this moment,
 * queue a resume for its replacement. The engine is asked directly, not
 * React's `isPlaying`, which is only as fresh as the last render (#675).
 */
function useDisposeKeepingPlayback(
  refs: Pick<BuildContext, 'engineRef' | 'adapterRef' | 'pendingResumeRef' | 'latest'>
): () => void {
  const { engineRef, adapterRef, pendingResumeRef, latest } = refs;
  return useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    if (engine.getState().isPlaying && !pendingResumeRef.current) {
      pendingResumeRef.current = {
        position: engine.getCurrentTime(),
        endTime: latest.current.playbackEndTimeRef.current ?? undefined,
      };
    }
    // Let go of both before disposing: the adapter goes with the engine, and
    // nothing may reach either (the clock and the decode context read
    // adapterRef, #811), not even code the disposal itself runs (the
    // adapter's onPlaybackEnded(null) and dispose()).
    engineRef.current = null;
    adapterRef.current = null;
    // The engine attempts every step of its teardown (the adapter's disposal
    // included) and throws the first error at the end. This runs in an effect
    // cleanup, where a throw would take the editor down: it is warned, as
    // `<daw-editor>` does, and the next build goes ahead (#1023).
    try {
      engine.dispose();
    } catch (error) {
      console.warn('[waveform-playlist] Error disposing the engine: ' + String(error));
    }
  }, [engineRef, adapterRef, pendingResumeRef, latest]);
}

// Built when thrown: a page without `createAdapter` (plain JavaScript, or
// code written for the provider's old default engine) is told what to pass.
const MISSING_CREATE_ADAPTER =
  '[waveform-playlist] WebAudioProvider needs a `createAdapter` prop: it loads no engine of ' +
  'its own. For the Tone.js engine pass `useToneAdapter()` from ' +
  '`@waveform-playlist/browser/tone-adapter`. See ' +
  docsUrl('react/upgrading');

/** The app's renders in a row with a new `createAdapter` before the development warning. */
const CHURN_RENDERS = 3;

/**
 * Says once, in development, that `createAdapter` was new on several of the
 * app's renders in a row: each new function builds a new engine, so an inline
 * arrow rebuilds on every render of the provider's parent. A commit of the
 * provider's own (a build that finishes, a zoom) has the same props object
 * and is not counted: each rebuild commits the provider again.
 */
function useAdapterChurnWarning(createAdapter: CreateAdapter, props: object): void {
  const previousRef = useRef(createAdapter);
  const propsRef = useRef(props);
  const runRef = useRef(0);
  const warnedRef = useRef(false);
  useEffect(() => {
    if (props === propsRef.current) return;
    propsRef.current = props;
    runRef.current = createAdapter === previousRef.current ? 0 : runRef.current + 1;
    previousRef.current = createAdapter;
    if (runRef.current < CHURN_RENDERS || warnedRef.current) return;
    warnedRef.current = true;
    try {
      if (process.env.NODE_ENV !== 'production') {
        console.warn(
          '[waveform-playlist] WebAudioProvider was given a new `createAdapter` function on ' +
            CHURN_RENDERS +
            ' renders in a row, and each one builds a new engine. Keep the function stable: ' +
            'wrap it in `useCallback`, or use `useToneAdapter` from ' +
            '`@waveform-playlist/browser/tone-adapter`. With `useToneAdapter`, an `effects` ' +
            'function that is new on each render does the same: keep it stable.'
        );
      }
    } catch {
      // No `process` (no bundler): a production page.
    }
  });
}

export function useEngineLifetime(options: UseEngineLifetimeOptions): EngineLifetime {
  const { arrangement, createAdapter, zoomLevels, sampleRateProp, props } = options;
  useAdapterChurnWarning(createAdapter, props);
  // Callbacks and build-time inputs, as of the latest committed render.
  const latest = useRef(options);
  useLayoutEffect(() => {
    latest.current = options;
  });
  // An inline array (zoomLevels={[256, 512]}) is new on every render; only
  // its content is a reason to rebuild.
  const stableZoomLevels = useMemo(
    () => zoomLevels,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [zoomLevels?.join(',')]
  );

  const engineRef = useRef<EditorEngine | null>(null);
  const adapterRef = useRef<PlayoutAdapter | null>(null);
  const engineBuildInFlightRef = useRef(false);
  const pendingResumeRef = useRef<PendingResume | null>(null);
  const audioInitializedRef = useRef(false);
  const [engineEpoch, setEngineEpoch] = useState(0);
  const [attachedTo, setAttachedTo] = useState<Arrangement | null>(null);
  const bumpEngineEpoch = useCallback(() => setEngineEpoch((epoch) => epoch + 1), []);
  const { sampleRate, isSampleRateKnown, setSampleRate } = useKnownSampleRate(sampleRateProp);
  const onAssigned = useDecodeContext(arrangement, adapterRef);
  const disposeEngineKeepingPlayback = useDisposeKeepingPlayback({
    engineRef,
    adapterRef,
    pendingResumeRef,
    latest,
  });

  useEffect(() => {
    const run: BuildRun = { cancelled: false };
    engineBuildInFlightRef.current = true;
    setAttachedTo(null);
    const ctx: BuildContext = {
      arrangement,
      createAdapter,
      zoomLevels: stableZoomLevels,
      latest,
      engineRef,
      adapterRef,
      engineBuildInFlightRef,
      pendingResumeRef,
      audioInitializedRef,
      onAssigned,
      setSampleRate,
      setAttachedTo,
      bumpEngineEpoch,
    };
    void buildEngine(ctx, run);
    return () => {
      run.cancelled = true;
      engineBuildInFlightRef.current = false;
      latest.current.stopAnimationFrameLoop();
      // Never leave a disposed engine reachable (#675).
      disposeEngineKeepingPlayback();
    };
  }, [
    arrangement,
    createAdapter,
    stableZoomLevels,
    onAssigned,
    setSampleRate,
    bumpEngineEpoch,
    disposeEngineKeepingPlayback,
  ]);

  return {
    engineRef,
    adapterRef,
    engineEpoch,
    bumpEngineEpoch,
    // The state goes to null only when a build starts, so it is still set
    // after a cleanup disposed the engine without a new build yet (an
    // <Activity> hide): a render then must not see an engine. The ref is
    // non-null only between an assignment (followed by the state's set) and
    // the dispose that nulls it, which every dispose does; a render can read
    // a null that is newer than the state, never a stale non-null. Clearing
    // the state in the cleanup instead left published tracks stale after a
    // reveal in the final review's random probe (#812).
    // An engine built on the arrangement of this render: after a change of
    // the `arrangement` prop the render before the new build's effect has
    // the old engine still assigned, and must not count it (#1203).
    isEngineAttached: attachedTo === arrangement && engineRef.current !== null,
    engineBuildInFlightRef,
    pendingResumeRef,
    audioInitializedRef,
    sampleRate,
    isSampleRateKnown,
  };
}

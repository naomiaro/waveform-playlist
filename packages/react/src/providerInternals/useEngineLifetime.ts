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
 * A play that waits for an engine asks `nextEngine()` (#675,
 * `notes/playback-and-engine.md`, "Engine Rebuilds vs Playback").
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  attachDecodeContext,
  EditorEngine,
  type Arrangement,
  type PlayoutAdapter,
} from '@waveform-playlist/engine';
import { assumedSampleRate } from '@waveform-playlist/core';
import type { Timebase } from '@waveform-playlist/core';
import type { CreateAdapter } from '../playout/createAdapter';
import type { PlayoutAdapterSource } from '../contexts/providerContexts';
import { docsUrl } from '../utils/docsUrl';
import { deferred, type Deferred } from '../utils/deferred';
import { useArrangementTracks } from '../hooks/useArrangementTracks';
import { useAdapterSource } from './useAdapterSource';
import { useNextPlayer } from './useNextPlayer';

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
  /** What places the clips of an audio track without a `timebase`. */
  audioTimebase: Timebase;
  /** Give a new engine the provider's selection, loop, volume and selected track. */
  seedEngine: (engine: EditorEngine) => void;
  /** Subscribe to a new engine (`stop`). */
  onEngine: (engine: EditorEngine) => void;
  /**
   * The current engine is about to be disposed. It can still be read, and
   * `nextEngine()` waits for the one after it.
   */
  onEngineLeaves: () => void;
  /** The latest committed `onError` (QG). */
  onErrorRef: React.RefObject<((error: Error) => void) | undefined>;
  /**
   * A build that is still current failed: no engine is coming until a later
   * build. Called before `onError`.
   */
  onBuildFailure: () => void;
}

export interface EngineLifetime {
  engineRef: React.RefObject<EditorEngine | null>;
  adapterRef: React.RefObject<PlayoutAdapter | null>;
  /**
   * The engine in place, or the next one assigned while there is none or this
   * one leaves. Rejects when the last build failed: none is coming then.
   */
  nextEngine: () => Promise<EditorEngine>;
  /** The adapter for a reader that can wait for the engine being built. Never changes. */
  adapterSource: PlayoutAdapterSource;
  /** True while an assigned engine is current: false from the start of each
   *  build until its engine is assigned, and after a cleanup disposed it. */
  isEngineAttached: boolean;
  /** The `sampleRate` prop, or core's `assumedSampleRate` of the tracks, until the
   *  first adapter exists, then the adapter's. */
  sampleRate: number;
  /** True from mount with the `sampleRate` prop, else from the first adapter on. */
  isSampleRateKnown: boolean;
}

/** What one run of the build effect needs; `latest` is read when the build reaches it. */
interface BuildContext {
  arrangement: Arrangement;
  createAdapter: CreateAdapter;
  zoomLevels: readonly number[] | undefined;
  latest: React.RefObject<UseEngineLifetimeOptions>;
  engineRef: React.RefObject<EditorEngine | null>;
  adapterRef: React.RefObject<PlayoutAdapter | null>;
  /** The engine is assigned, with its adapter. */
  onAssigned: (engine: EditorEngine, adapter: PlayoutAdapter) => void;
  /** No engine is coming. */
  onFailed: () => void;
  setSampleRate: (rate: number) => void;
  setIsEngineAttached: (attached: boolean) => void;
}

interface BuildRun {
  cancelled: boolean;
}

async function buildEngine(ctx: BuildContext, run: BuildRun): Promise<void> {
  let engine: EditorEngine | null = null;
  try {
    // Called inside an async function: a factory that throws at once rejects,
    // and the rejection lands after the current tick, when a run that
    // StrictMode or a quick prop change superseded is already cancelled (a
    // cancelled run reports nothing).
    const adapter = await (async () => {
      if (typeof ctx.createAdapter !== 'function') throw new TypeError(MISSING_CREATE_ADAPTER);
      return ctx.createAdapter();
    })();
    if (run.cancelled) {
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
      audioTimebase: ctx.latest.current.audioTimebase,
      zoomLevels: ctx.zoomLevels && [...ctx.zoomLevels],
    });
    const latest = ctx.latest.current;
    latest.seedEngine(engine);
    latest.onEngine(engine);
    ctx.engineRef.current = engine;
    ctx.setIsEngineAttached(true);
    ctx.onAssigned(engine, adapter);
  } catch (error) {
    reportBuildFailure(ctx, run, engine, error);
  }
}

/** A build that failed: nothing it made stays reachable, and no play waits for it. */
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
  ctx.onFailed();
  ctx.latest.current.onBuildFailure();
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

/**
 * The provider's rate: the prop's until an adapter says otherwise (B1b). Without
 * either it is assumed from the tracks at each render, and not stored.
 */
function useKnownSampleRate(arrangement: Arrangement, sampleRateProp: number | undefined) {
  const [known, setSampleRate] = useState(sampleRateProp);
  const tracks = useArrangementTracks(arrangement);
  return {
    sampleRate: known ?? assumedSampleRate(tracks),
    isSampleRateKnown: known !== undefined,
    setSampleRate,
  };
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

// Built when thrown: a page without `createAdapter` (plain JavaScript, or
// code written for the provider's old default engine) is told what to pass.
const MISSING_CREATE_ADAPTER =
  '[waveform-playlist] WebAudioProvider needs a `createAdapter` prop: it loads no engine of ' +
  'its own. For the Tone.js engine pass `useToneAdapter()` from ' +
  '`@dawcore/react/tone-adapter`. See ' +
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
            '`@dawcore/react/tone-adapter`. With `useToneAdapter`, an `effects` ' +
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
  const { audioTimebase } = options;
  useLayoutEffect(() => {
    engineRef.current?.setAudioTimebase(audioTimebase);
  }, [audioTimebase]);
  const adapterRef = useRef<PlayoutAdapter | null>(null);
  const [isEngineAttached, setIsEngineAttached] = useState(false);
  const { sampleRate, isSampleRateKnown, setSampleRate } = useKnownSampleRate(
    arrangement,
    sampleRateProp
  );
  const onDecodeContext = useDecodeContext(arrangement, adapterRef);
  const waiting = useNextPlayer(engineRef);
  const adapters = useAdapterSource(adapterRef);

  // Leaves nothing reachable through `engineRef` or `adapterRef`.
  const disposeEngine = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    waiting.leaves(true);
    adapters.leaves();
    try {
      latest.current.onEngineLeaves();
    } finally {
      waiting.leaves(false);
      // Let go of both before disposing: the adapter goes with the engine, and
      // nothing may reach either (the clock and the decode context read
      // adapterRef, #811), not even code the disposal itself runs (the
      // adapter's onPlaybackEnded(null) and dispose()).
      engineRef.current = null;
      adapterRef.current = null;
    }
    // The engine attempts every step of its teardown (the adapter's disposal
    // included) and throws the first error at the end. This runs in an effect
    // cleanup, where a throw would take the editor down: it is warned, as
    // `<daw-editor>` does, and the next build goes ahead (#1023).
    try {
      engine.dispose();
    } catch (error) {
      console.warn('[waveform-playlist] Error disposing the engine: ' + String(error));
    }
  }, [waiting, adapters]);

  useEffect(() => {
    const run: BuildRun = { cancelled: false };
    waiting.isExpected();
    adapters.isExpected();
    setIsEngineAttached(false);
    const ctx: BuildContext = {
      arrangement,
      createAdapter,
      zoomLevels: stableZoomLevels,
      latest,
      engineRef,
      adapterRef,
      onAssigned: (engine, adapter) => {
        onDecodeContext(adapter);
        waiting.arrived(engine);
        adapters.settled();
      },
      onFailed: () => {
        waiting.failed();
        adapters.settled();
      },
      setSampleRate,
      setIsEngineAttached,
    };
    void buildEngine(ctx, run);
    return () => {
      run.cancelled = true;
      // After a failed build another may be coming, if this is no unmount.
      waiting.isExpected();
      adapters.isExpected();
      // Never leave a disposed engine reachable (#675).
      disposeEngine();
    };
  }, [
    arrangement,
    createAdapter,
    stableZoomLevels,
    onDecodeContext,
    waiting,
    adapters,
    setSampleRate,
    disposeEngine,
  ]);

  // Unmounted or hidden (after the cleanup above): a wait for the adapter ends.
  useEffect(() => () => adapters.left(), [adapters]);

  return {
    engineRef,
    adapterRef,
    nextEngine: waiting.next,
    adapterSource: adapters.source,
    // The state goes false only when a build starts, so it is still true
    // after a cleanup disposed the engine without a new build yet (an
    // <Activity> hide): a render then must not see an engine. The ref is
    // non-null only between an assignment (followed by the state's true) and
    // the dispose that nulls it, which every dispose does; a render can read
    // a null that is newer than the state, never a stale non-null. Clearing
    // the state in the cleanup instead left published tracks stale after a
    // reveal in the final review's random probe (#812).
    isEngineAttached: isEngineAttached && engineRef.current !== null,
    sampleRate,
    isSampleRateKnown,
  };
}

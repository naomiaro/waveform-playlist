// @vitest-environment jsdom
//
// The engine's lifetime around an arrangement (#812): the arrangement owns the
// tracks, the mix, the history and the loading; the provider builds an engine
// on it, disposes it, builds another, and gives the arrangement the context it
// decodes with. What a play waiting for an engine needs (#675) is kept here.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const recorded = vi.hoisted(() => ({
  built: [] as Array<{ options: Record<string, unknown>; disposed: boolean }>,
}));

vi.mock('@waveform-playlist/engine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@waveform-playlist/engine')>();
  // The real engine, with what it was built with and whether it was disposed.
  class RecordedEngine extends actual.EditorEngine {
    private readonly _record: { options: Record<string, unknown>; disposed: boolean };
    constructor(options: ConstructorParameters<typeof actual.EditorEngine>[0]) {
      super(options);
      this._record = { options: { ...options }, disposed: false };
      recorded.built.push(this._record);
    }
    dispose() {
      this._record.disposed = true;
      super.dispose();
    }
  }
  return { ...actual, EditorEngine: RecordedEngine };
});

import { render, act, cleanup } from '@testing-library/react';
import React, { StrictMode } from 'react';
import { attachDecodeContext, createArrangement } from '@waveform-playlist/engine';
import type { Arrangement, EditorEngine } from '@waveform-playlist/engine';
import {
  adapterFactory,
  clip,
  fakeBuffer,
  fakeLoads,
  flush,
  loading,
  track,
  useLifetimeForTest,
  type LifetimeHarness,
  type LifetimeProps,
} from './helpers/engineHarness';

let harness: LifetimeHarness;
/** The value of each render, in order. */
let renders: LifetimeHarness['lifetime'][];

const Probe: React.FC<LifetimeProps> = (props) => {
  harness = useLifetimeForTest(props);
  renders.push(harness.lifetime);
  return null;
};

const live = () => recorded.built.filter((entry) => !entry.disposed);
const contextWarnings = () =>
  vi
    .mocked(console.warn)
    .mock.calls.filter((args) => /one (audio context|engine) at a time/.test(String(args[0])));

/**
 * Attaching from outside warns while the hook still has a context attached.
 * It takes the context away again, the hook's with it: call it last.
 */
function stillAttached(arrangement: Arrangement): boolean {
  const before = contextWarnings().length;
  const detach = attachDecodeContext(arrangement, async () => ({}) as BaseAudioContext);
  detach();
  return contextWarnings().length > before;
}

beforeEach(() => {
  recorded.built = [];
  renders = [];
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useEngineLifetime', () => {
  it('one engine on mount, built with `attachDecodeContext: false` on the given arrangement', async () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    const factory = adapterFactory();
    const calls: string[] = [];
    const seen = { engineRefDuringCallbacks: [] as unknown[] };
    render(
      <Probe
        arrangement={arrangement}
        createAdapter={factory.createAdapter}
        seedEngine={() => {
          calls.push('seed');
          seen.engineRefDuringCallbacks.push(harness.lifetime.engineRef.current);
        }}
        onEngine={() => calls.push('onEngine')}
      />
    );
    await act(flush);

    expect(recorded.built).toHaveLength(1);
    const { options } = recorded.built[0];
    expect(options.arrangement).toBe(arrangement);
    expect(options.attachDecodeContext).toBe(false);
    expect(options.adapter).toBe(factory.adapters[0]);
    expect(options.samplesPerPixel).toBe(1024);
    // The engine sent the arrangement's tracks itself, in its constructor.
    expect(factory.adapters[0].setTracksCalls).toBe(1);

    const { lifetime } = harness;
    expect(lifetime.engineRef.current).not.toBeNull();
    expect(lifetime.adapterRef.current).toBe(factory.adapters[0]);
    expect(await lifetime.nextEngine()).toBe(lifetime.engineRef.current);
    expect(lifetime.isEngineAttached).toBe(true);
    // Seeded and subscribed before it is assigned.
    expect(calls).toEqual(['seed', 'onEngine']);
    expect(seen.engineRefDuringCallbacks).toEqual([null]);
  });

  it('new callbacks, a new `onError` and an inline `zoomLevels` with the same content build nothing', async () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    const factory = adapterFactory();
    const props = (): LifetimeProps => ({
      arrangement,
      // The same function on every render: a new one would build an engine.
      createAdapter: factory.createAdapter,
      onError: () => {},
      seedEngine: () => {},
      onEngine: () => {},
      zoomLevels: [512, 1024, 2048],
    });
    const view = render(<Probe {...props()} />);
    await act(flush);
    view.rerender(<Probe {...props()} />);
    view.rerender(<Probe {...props()} />);
    await act(flush);
    expect(recorded.built).toHaveLength(1);
    expect(factory.adapters).toHaveLength(1);
    expect(factory.adapters[0].disposeCalls).toBe(0);
  });

  it('a new `createAdapter` function disposes and builds once, and the arrangement’s tracks, mix and history are the same objects afterwards', async () => {
    const arrangement = createArrangement({
      tracks: [track('A', [clip('a1', 0)]), track('B', [clip('b1', 0)])],
    });
    const factory = adapterFactory();
    // Another function on the same factory: a new `createAdapter` rebuilds.
    const adapterB = () => factory.createAdapter();
    const onEngineLeaves = vi.fn(() => {
      // It can still be read, and is not the one a play waits for.
      expect(harness.lifetime.engineRef.current).not.toBeNull();
    });
    const view = render(
      <Probe
        arrangement={arrangement}
        createAdapter={factory.createAdapter}
        onEngineLeaves={onEngineLeaves}
      />
    );
    await act(flush);
    arrangement.moveClip('a1', 1000 / 48000);
    arrangement.setTrackVolume('B', 0.25);
    const tracks = arrangement.getTracks();
    const mixer = arrangement.getMixer();
    expect(arrangement.canUndo).toBe(true);

    view.rerender(
      <Probe arrangement={arrangement} createAdapter={adapterB} onEngineLeaves={onEngineLeaves} />
    );
    await act(flush);

    expect(onEngineLeaves).toHaveBeenCalledTimes(1);
    expect(onEngineLeaves.mock.results[0].type).toBe('return');
    expect(factory.adapters).toHaveLength(2);
    expect(factory.adapters[0].disposeCalls).toBe(1);
    expect(factory.adapters[1].disposeCalls).toBe(0);
    expect(recorded.built).toHaveLength(2);
    expect(live()).toHaveLength(1);
    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.getMixer()).toBe(mixer);
    expect(arrangement.canUndo).toBe(true);
    // Rule (#843): the volume change is an undo step of its own, so the
    // first undo takes it back and the second the move; before, one undo
    // took back the move.
    arrangement.undo();
    expect(arrangement.getMixer().get('B')?.volume).toBe(1);
    arrangement.undo();
    expect(arrangement.getTracks()[0].clips[0]).toMatchObject({ start: 0 });
    expect(contextWarnings()).toEqual([]);
  });

  it('`addTrack`, `removeTrack` and `setTracks([])` on the arrangement build nothing (#798)', async () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    const factory = adapterFactory();
    render(<Probe arrangement={arrangement} createAdapter={factory.createAdapter} />);
    await act(flush);

    await act(async () => {
      arrangement.addTrack(track('B', [clip('b1', 0)]));
      arrangement.addTrack(track('C', [loading('L')]));
      arrangement.removeTrack('A');
      arrangement.setTracks([]);
      await flush();
    });
    expect(recorded.built).toHaveLength(1);
    expect(factory.adapters).toHaveLength(1);
    expect(factory.adapters[0].disposeCalls).toBe(0);
  });

  it('a rebuild with other zoom levels builds the new engine with them', async () => {
    const arrangement = createArrangement();
    const factory = adapterFactory();
    const view = render(
      <Probe
        arrangement={arrangement}
        createAdapter={factory.createAdapter}
        zoomLevels={[512, 1024, 2048]}
      />
    );
    await act(flush);
    expect(recorded.built[0].options.zoomLevels).toEqual([512, 1024, 2048]);

    view.rerender(
      <Probe
        arrangement={arrangement}
        createAdapter={factory.createAdapter}
        zoomLevels={[1024, 2048]}
      />
    );
    await act(flush);
    expect(recorded.built).toHaveLength(2);
    expect(recorded.built[1].options.zoomLevels).toEqual([1024, 2048]);
  });

  it('nothing is fetched until the first adapter exists; a load started between two engines waits and then decodes with the new adapter’s context', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('A', [loading('LA')])],
      loadSource: loads.loadSource,
    });
    const factory = adapterFactory();
    // Another function on the same factory: a new `createAdapter` rebuilds.
    const adapterB = () => factory.createAdapter();
    const first = factory.holdNext();
    const view = render(<Probe arrangement={arrangement} createAdapter={factory.createAdapter} />);
    await act(flush);
    expect(loads.calls).toEqual([]);
    expect(arrangement.sources.getSnapshot().pendingCount).toBe(1);

    await act(async () => {
      first.open();
      await flush();
    });
    expect(loads.calls.map((call) => call.src)).toEqual(['/LA.opus']);
    expect(loads.calls[0].audioContext).toBe(factory.adapters[0].audioContext);

    // A rebuild that is held open; a file is added while there is no engine.
    const second = factory.holdNext();
    view.rerender(<Probe arrangement={arrangement} createAdapter={adapterB} />);
    await act(async () => {
      arrangement.addTrack(track('B', [loading('LB')]));
      await flush();
    });
    expect(harness.lifetime.engineRef.current).toBeNull();
    expect(loads.of('/LB.opus')).toEqual([]);
    // The load that was running goes on: the decode context is the host's.
    expect(loads.calls[0].signal.aborted).toBe(false);

    await act(async () => {
      second.open();
      await flush();
    });
    expect(loads.of('/LB.opus')).toHaveLength(1);
    expect(loads.of('/LB.opus')[0].audioContext).toBe(factory.adapters[1].audioContext);
  });

  it('a failed adapter build leaves sources pending, calls `onError` once and a later successful build loads them', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('A', [loading('LA')])],
      loadSource: loads.loadSource,
    });
    const factory = adapterFactory();
    // Another function on the same factory: a new `createAdapter` rebuilds.
    const adapterB = () => factory.createAdapter();
    factory.failNext(new Error('no adapter today'));
    const onError = vi.fn();
    const view = render(
      <Probe arrangement={arrangement} createAdapter={factory.createAdapter} onError={onError} />
    );
    await act(flush);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatchObject({ message: 'no adapter today' });
    expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
    expect(harness.lifetime.engineRef.current).toBeNull();
    expect(harness.lifetime.isEngineAttached).toBe(false);
    await expect(harness.lifetime.nextEngine()).rejects.toThrow('There is no player');
    expect(loads.calls).toEqual([]);
    expect(arrangement.sources.getSnapshot()).toMatchObject({ pendingCount: 1, failedCount: 0 });

    view.rerender(<Probe arrangement={arrangement} createAdapter={adapterB} onError={onError} />);
    await act(flush);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(loads.calls).toHaveLength(1);
    expect(loads.calls[0].audioContext).toBe(factory.adapters[0].audioContext);
    await act(async () => {
      loads.calls[0].resolve(fakeBuffer(2));
      await flush();
    });
    expect(arrangement.sources.getSnapshot()).toMatchObject({ pendingCount: 0, failedCount: 0 });
  });

  it('an engine that cannot be built disposes what it made and reports once; the next build is clean', async () => {
    const arrangement = createArrangement({ tracks: [track('A', [clip('a1', 0)])] });
    const factory = adapterFactory();
    // Another function on the same factory: a new `createAdapter` rebuilds.
    const adapterB = () => factory.createAdapter();
    const onError = vi.fn();
    let failSeed = true;
    const seedEngine = () => {
      if (failSeed) {
        failSeed = false;
        throw new Error('seed failed');
      }
    };
    const view = render(
      <Probe
        arrangement={arrangement}
        createAdapter={factory.createAdapter}
        seedEngine={seedEngine}
        onError={onError}
      />
    );
    await act(flush);
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError.mock.calls[0][0]).toMatchObject({ message: 'seed failed' });
    // The engine was made but never assigned: disposed, with its adapter.
    expect(recorded.built).toHaveLength(1);
    expect(live()).toHaveLength(0);
    expect(factory.adapters[0].disposeCalls).toBe(1);
    expect(harness.lifetime.adapterRef.current).toBeNull();

    // samplesPerPixel 1024 is not among these levels: the constructor throws.
    view.rerender(
      <Probe
        arrangement={arrangement}
        createAdapter={adapterB}
        seedEngine={seedEngine}
        onError={onError}
        zoomLevels={[256, 512]}
      />
    );
    await act(flush);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(factory.adapters[1].disposeCalls).toBe(1);
    expect(harness.lifetime.adapterRef.current).toBeNull();

    view.rerender(
      <Probe
        arrangement={arrangement}
        createAdapter={adapterB}
        seedEngine={seedEngine}
        onError={onError}
        zoomLevels={[512, 1024]}
      />
    );
    await act(flush);
    expect(onError).toHaveBeenCalledTimes(2);
    expect(live()).toHaveLength(1);
    expect(harness.lifetime.isEngineAttached).toBe(true);
    expect(contextWarnings()).toEqual([]);
  });

  describe('the adapter for the WAV export (#759)', () => {
    /** Asks for the adapter; `given` is what came, once it has. */
    const ask = () => {
      const given: unknown[] = [];
      void harness.lifetime.adapterSource.next().then((adapter) => given.push(adapter));
      return given;
    };

    it('is the one in place, and the one of the engine that is being built', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory();
      const adapterB = () => factory.createAdapter();
      const first = factory.holdNext();
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      );
      const { adapterSource } = harness.lifetime;
      const waits = [ask(), ask()];
      await act(flush);
      expect(waits).toEqual([[], []]);
      first.open();
      await act(flush);
      for (const given of waits) expect(given).toEqual([factory.adapters[0]]);

      const second = factory.holdNext();
      view.rerender(<Probe arrangement={arrangement} createAdapter={adapterB} />);
      const rebuilt = ask();
      await act(flush);
      expect(rebuilt).toEqual([]);
      second.open();
      await act(flush);
      expect(rebuilt).toEqual([factory.adapters[1]]);
      expect(harness.lifetime.adapterSource).toBe(adapterSource);
    });

    it('is null when the build fails, at once after that, and when the editor leaves', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory();
      const adapterB = () => factory.createAdapter();
      const gate = factory.holdNext();
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      );
      const waiting = ask();
      gate.fail(new Error('no engine'));
      await act(flush);
      expect(waiting).toEqual([null]);
      const after = ask();
      await act(flush);
      expect(after).toEqual([null]);

      factory.holdNext();
      view.rerender(<Probe arrangement={arrangement} createAdapter={adapterB} />);
      const left = ask();
      await act(flush);
      expect(left).toEqual([]);
      view.unmount();
      await act(flush);
      expect(left).toEqual([null]);
    });

    describe('asked for in an effect of a component below the provider', () => {
      // Its effects run before those of the provider, which build the engine.
      const given: unknown[] = [];
      const Asks: React.FC = () => {
        React.useEffect(() => {
          void harness.lifetime.adapterSource.next().then((adapter) => given.push(adapter));
        });
        return null;
      };
      const Editor = (props: LifetimeProps) => (
        <>
          <Asks />
          <Probe {...props} />
        </>
      );
      beforeEach(() => {
        given.length = 0;
      });

      it.each([
        ['', React.Fragment, 1],
        [' of StrictMode, which runs every effect twice', StrictMode, 2],
      ])('on mount%s', async (_name, Mode, asks) => {
        const factory = adapterFactory();
        const arrangement = createArrangement();
        render(
          <Mode>
            <Editor arrangement={arrangement} createAdapter={factory.createAdapter} />
          </Mode>
        );
        await act(flush);
        const adapter = harness.lifetime.adapterRef.current;
        expect(adapter).not.toBeNull();
        expect(new Set(given)).toEqual(new Set([adapter]));
        expect(given.length).toBeGreaterThanOrEqual(asks);
      });

      it.each([
        ['an engine', undefined],
        ['a build that failed', new Error('no engine')],
      ])('when `createAdapter` changes after %s', async (_name, failure) => {
        const factory = adapterFactory();
        const arrangement = createArrangement();
        if (failure) factory.failNext(failure);
        const view = render(
          <Editor arrangement={arrangement} createAdapter={factory.createAdapter} />
        );
        await act(flush);
        given.length = 0;
        const adapterB = () => factory.createAdapter();
        view.rerender(<Editor arrangement={arrangement} createAdapter={adapterB} />);
        await act(flush);
        const latest = factory.adapters[factory.adapters.length - 1];
        expect(harness.lifetime.adapterRef.current).toBe(latest);
        expect(new Set(given)).toEqual(new Set([latest]));
      });
    });
  });

  it('`nextEngine()` waits for the engine after the one that leaves', async () => {
    const arrangement = createArrangement();
    const factory = adapterFactory();
    // Another function on the same factory: a new `createAdapter` rebuilds.
    const adapterB = () => factory.createAdapter();
    const arrived: EditorEngine[] = [];
    const onEngineLeaves = () => {
      void harness.lifetime.nextEngine().then((engine) => arrived.push(engine));
    };
    const props = { arrangement, onEngineLeaves };
    const view = render(<Probe {...props} createAdapter={factory.createAdapter} />);
    await act(flush);
    const first = harness.lifetime.engineRef.current;

    const held = factory.holdNext();
    view.rerender(<Probe {...props} createAdapter={adapterB} />);
    await act(flush);
    expect(harness.lifetime.engineRef.current).toBeNull();
    expect(harness.lifetime.adapterRef.current).toBeNull();
    expect(harness.lifetime.isEngineAttached).toBe(false);
    expect(arrived).toEqual([]);

    await act(async () => {
      held.open();
      await flush();
    });
    expect(harness.lifetime.isEngineAttached).toBe(true);
    expect(arrived).toHaveLength(1);
    expect(arrived[0]).toBe(harness.lifetime.engineRef.current);
    expect(arrived[0]).not.toBe(first);
  });

  it('a failed build drops who waited, and a later `nextEngine()` rejects until another build', async () => {
    const arrangement = createArrangement();
    const factory = adapterFactory();
    const onBuildFailure = vi.fn();
    const props = { arrangement, onBuildFailure };
    const held = factory.holdNext();
    const view = render(<Probe {...props} createAdapter={factory.createAdapter} />);
    const settled = vi.fn();
    harness.lifetime.nextEngine().then(settled, settled);

    await act(async () => {
      held.fail(new Error('import failed'));
      await flush();
    });
    expect(onBuildFailure).toHaveBeenCalledTimes(1);
    expect(settled).not.toHaveBeenCalled();
    await expect(harness.lifetime.nextEngine()).rejects.toThrow('There is no player');

    view.rerender(<Probe {...props} createAdapter={() => factory.createAdapter()} />);
    const next = harness.lifetime.nextEngine();
    await act(flush);
    expect(await next).toBe(harness.lifetime.engineRef.current);
    // Nor did the wait that was dropped take the later engine.
    expect(settled).not.toHaveBeenCalled();
  });

  describe('a failed build is reported only while it is current (C1)', () => {
    it('StrictMode: a createAdapter that throws calls onError once', async () => {
      const arrangement = createArrangement();
      const onError = vi.fn();
      const createAdapter = (): never => {
        throw new Error('no adapter, ever');
      };
      render(
        <StrictMode>
          <Probe arrangement={arrangement} createAdapter={createAdapter} onError={onError} />
        </StrictMode>
      );
      await act(flush);
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0]).toMatchObject({ message: 'no adapter, ever' });
      expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
      expect(harness.lifetime.isEngineAttached).toBe(false);
    });

    it('a build that fails after unmount calls nothing', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory();
      const held = factory.holdNext();
      const onError = vi.fn();
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} onError={onError} />
      );
      await act(flush);
      view.unmount();
      await act(async () => {
        held.fail(new Error('import failed after unmount'));
        await flush();
      });
      expect(onError).not.toHaveBeenCalled();
      expect(vi.mocked(console.error)).not.toHaveBeenCalled();
    });

    it('a failed build that a newer build superseded is silent; the newer build\u2019s own failure is reported', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory();
      // Another function on the same factory: a new `createAdapter` rebuilds.
      const adapterB = () => factory.createAdapter();
      const onError = vi.fn();
      const onBuildFailure = vi.fn();
      const first = factory.holdNext();
      const view = render(
        <Probe
          arrangement={arrangement}
          createAdapter={factory.createAdapter}
          onError={onError}
          onBuildFailure={onBuildFailure}
        />
      );
      await act(flush);
      const second = factory.holdNext();
      view.rerender(
        <Probe
          arrangement={arrangement}
          createAdapter={adapterB}
          onError={onError}
          onBuildFailure={onBuildFailure}
        />
      );
      await act(flush);
      expect(factory.adapters).toHaveLength(2);

      await act(async () => {
        first.fail(new Error('superseded'));
        await flush();
      });
      expect(onError).not.toHaveBeenCalled();
      expect(vi.mocked(console.error)).not.toHaveBeenCalled();
      // The newer build is still waiting for its adapter.
      expect(onBuildFailure).not.toHaveBeenCalled();

      await act(async () => {
        second.fail(new Error('current'));
        await flush();
      });
      expect(onError).toHaveBeenCalledTimes(1);
      expect(onError.mock.calls[0][0]).toMatchObject({ message: 'current' });
      expect(vi.mocked(console.error)).toHaveBeenCalledTimes(1);
      expect(onBuildFailure).toHaveBeenCalledTimes(1);
    });
  });

  describe('unmount disposes the engine and detaches the context on every path', () => {
    it('after a build', async () => {
      const loads = fakeLoads();
      const arrangement = createArrangement({
        tracks: [track('A', [loading('LA')])],
        loadSource: loads.loadSource,
      });
      const factory = adapterFactory();
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      );
      await act(flush);
      expect(loads.calls).toHaveLength(1);
      expect(loads.calls[0].signal.aborted).toBe(false);

      view.unmount();
      expect(factory.adapters[0].disposeCalls).toBe(1);
      expect(live()).toHaveLength(0);
      expect(loads.calls[0].signal.aborted).toBe(true);
      expect(stillAttached(arrangement)).toBe(false);
    });

    it('while the build is in flight', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory();
      const held = factory.holdNext();
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      );
      await act(flush);
      view.unmount();
      expect(stillAttached(arrangement)).toBe(false);

      await act(async () => {
        held.open();
        await flush();
      });
      // The adapter that arrived after the unmount is disposed; no engine is built.
      expect(factory.adapters[0].disposeCalls).toBe(1);
      expect(recorded.built).toHaveLength(0);
    });

    it('after a failed build', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory();
      factory.failNext(new Error('no adapter'));
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      );
      await act(flush);
      expect(harness.lifetime.engineRef.current).toBeNull();
      view.unmount();
      expect(stillAttached(arrangement)).toBe(false);
    });
  });

  it('StrictMode: one live engine, one attached context, no “one audio context at a time” warning', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('A', [loading('LA')])],
      loadSource: loads.loadSource,
    });
    const factory = adapterFactory();
    const view = render(
      <StrictMode>
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      </StrictMode>
    );
    await act(flush);
    expect(live()).toHaveLength(1);
    expect(contextWarnings()).toEqual([]);
    // Every adapter but the live engine's was disposed.
    const undisposed = factory.adapters.filter((adapter) => adapter.disposeCalls === 0);
    expect(undisposed).toEqual([harness.lifetime.adapterRef.current]);
    expect(loads.calls.filter((call) => !call.signal.aborted)).toHaveLength(1);
    // The first run was cancelled before its adapter arrived: one engine built.
    expect(recorded.built).toHaveLength(1);

    view.unmount();
    expect(live()).toHaveLength(0);
    expect(stillAttached(arrangement)).toBe(false);
  });

  it('an <Activity> hide aborts loads in flight and the reveal starts them again; the history survives', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('A', [clip('a1', 0), loading('LA', { start: 3 })])],
      loadSource: loads.loadSource,
    });
    const factory = adapterFactory();
    const ui = (mode: 'visible' | 'hidden') => (
      <React.Activity mode={mode}>
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      </React.Activity>
    );
    const view = render(ui('visible'));
    await act(flush);
    expect(loads.calls).toHaveLength(1);
    arrangement.moveClip('a1', 1000 / 48000);
    const tracks = arrangement.getTracks();

    view.rerender(ui('hidden'));
    await act(flush);
    expect(loads.calls[0].signal.aborted).toBe(true);
    expect(live()).toHaveLength(0);

    view.rerender(ui('visible'));
    await act(flush);
    expect(live()).toHaveLength(1);
    expect(loads.of('/LA.opus')).toHaveLength(2);
    expect(loads.calls[1].signal.aborted).toBe(false);
    expect(loads.calls[1].audioContext).toBe(factory.adapters[1].audioContext);
    expect(arrangement.getTracks()).toBe(tracks);
    expect(arrangement.canUndo).toBe(true);
    expect(contextWarnings()).toEqual([]);
  });

  describe('the sample rate', () => {
    it('is a provisional 48000 until the first adapter exists, then the adapter’s', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory(44100);
      const held = factory.holdNext();
      render(<Probe arrangement={arrangement} createAdapter={factory.createAdapter} />);
      await act(flush);
      expect(harness.lifetime.sampleRate).toBe(48000);
      expect(harness.lifetime.isSampleRateKnown).toBe(false);

      await act(async () => {
        held.open();
        await flush();
      });
      expect(harness.lifetime.sampleRate).toBe(44100);
      expect(harness.lifetime.isSampleRateKnown).toBe(true);
    });

    it('with the `sampleRate` prop the rate is known from the first render', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory(44100);
      render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} sampleRate={44100} />
      );
      expect(renders[0].sampleRate).toBe(44100);
      expect(renders[0].isSampleRateKnown).toBe(true);
      await act(flush);
      expect(harness.lifetime.isSampleRateKnown).toBe(true);
    });

    it('stays known after a failed build', async () => {
      const arrangement = createArrangement();
      const factory = adapterFactory(44100);
      // Another function on the same factory: a new `createAdapter` rebuilds.
      const adapterB = () => factory.createAdapter();
      const view = render(
        <Probe arrangement={arrangement} createAdapter={factory.createAdapter} />
      );
      await act(flush);
      factory.failNext(new Error('no adapter'));
      view.rerender(<Probe arrangement={arrangement} createAdapter={adapterB} />);
      await act(flush);
      expect(harness.lifetime.engineRef.current).toBeNull();
      expect(harness.lifetime.isSampleRateKnown).toBe(true);
      expect(harness.lifetime.sampleRate).toBe(44100);
    });
  });
});

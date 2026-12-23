/**
 * The arrangement's first ready (#1203): `canPlay`, announced on `sources`,
 * and `holdFirstReady()`. Both editors read it for Play and for recording.
 */
import { describe, it, expect } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ArrangementTrack, ClipSource, LoadingClip } from '@waveform-playlist/core';
import { attachDecodeContext, createArrangement, takeRefusal } from '../index';
import type { Arrangement, LoadSource } from '../index';
import { ARRANGEMENT_ATTACH_TIME_BASE } from '../arrangement/attach';
import { ArrangementImpl } from '../arrangement/Arrangement';
import type { ArrangementTimeBase } from '../arrangement/attach';

const RATE = 48000;
const buffer = (seconds = 4): AudioBuffer =>
  ({
    sampleRate: RATE,
    length: seconds * RATE,
    duration: seconds,
    numberOfChannels: 1,
  }) as AudioBuffer;
const loading = (id: string, src: ClipSource): LoadingClip => ({ id, src, start: 0, duration: 1 });
const track = (id: string, clips: ArrangementTrack['clips'] = []): ArrangementTrack => ({
  ...createTrack({ name: id, clips: [] }),
  id,
  clips,
});
const timeBase: ArrangementTimeBase = {
  ppqn: 960,
  secondsToTicks: (s) => s * 1920,
  ticksToSeconds: (t) => t / 1920,
};
/** What an engine does when it is built on the arrangement. */
function attachEngine(arrangement: Arrangement): () => void {
  const attach = (arrangement as unknown as Record<symbol, (t: ArrangementTimeBase) => () => void>)[
    ARRANGEMENT_ATTACH_TIME_BASE
  ];
  return attach.call(arrangement, timeBase);
}
function fakeLoads() {
  const pending = new Map<ClipSource, (b: AudioBuffer) => void>();
  const loadSource: LoadSource = (src) =>
    new Promise<AudioBuffer>((resolve) => {
      pending.set(src, resolve);
    });
  return { loadSource, resolve: (src: ClipSource) => pending.get(src)?.(buffer()) };
}
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const context = { name: 'ctx' } as unknown as BaseAudioContext;

describe('Arrangement canPlay: the first ready (#1203)', () => {
  it('is false without an engine, also with nothing to load', async () => {
    const arrangement = createArrangement({ tracks: [track('A')] });
    await flush();
    expect(arrangement.canPlay).toBe(false);
    expect(arrangement.sources.getSnapshot().canPlay).toBe(false);
  });

  it('turns true once an engine is attached and nothing is pending, announced on sources', async () => {
    const arrangement = createArrangement({ tracks: [track('A')] });
    const seen: boolean[] = [];
    arrangement.sources.subscribe(() => seen.push(arrangement.sources.getSnapshot().canPlay));
    attachEngine(arrangement);
    expect(arrangement.canPlay).toBe(false);
    await flush();
    expect(arrangement.canPlay).toBe(true);
    expect(seen).toEqual([true]);
  });

  it('waits for a pending source, then stays true while a later one loads', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({
      tracks: [track('A', [loading('L1', 'a.opus')])],
      loadSource: loads.loadSource,
    });
    attachEngine(arrangement);
    attachDecodeContext(arrangement, async () => context);
    await flush();
    expect(arrangement.canPlay).toBe(false);
    loads.resolve('a.opus');
    await flush();
    expect(arrangement.canPlay).toBe(true);
    arrangement.addTrack(track('B', [loading('L2', 'b.opus')]));
    await flush();
    expect(arrangement.sources.getSnapshot().isLoading).toBe(true);
    expect(arrangement.canPlay).toBe(true);
  });

  it('counts tracks added in the same task as the attach', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({ loadSource: loads.loadSource });
    attachEngine(arrangement);
    arrangement.addTrack(track('A', [loading('L1', 'a.opus')]));
    attachDecodeContext(arrangement, async () => context);
    await flush();
    expect(arrangement.canPlay).toBe(false);
  });

  it('stays true after the engine is detached and another attached', async () => {
    const arrangement = createArrangement();
    const detach = attachEngine(arrangement);
    await flush();
    detach();
    expect(arrangement.canPlay).toBe(true);
  });

  it('an arrangement built with a time base counts as attached', async () => {
    const arrangement = new ArrangementImpl({ timeBase });
    expect(arrangement.canPlay).toBe(false);
    await flush();
    expect(arrangement.canPlay).toBe(true);
  });

  it('is not reached while the engine that attached has been detached', async () => {
    const arrangement = createArrangement();
    const detach = attachEngine(arrangement);
    detach();
    await flush();
    expect(arrangement.canPlay).toBe(false);
  });
});

describe('Arrangement holdFirstReady (#1203)', () => {
  it('keeps the first ready back until every hold is released', async () => {
    const arrangement = createArrangement();
    const releaseA = arrangement.holdFirstReady();
    const releaseB = arrangement.holdFirstReady();
    attachEngine(arrangement);
    await flush();
    expect(arrangement.canPlay).toBe(false);
    releaseA();
    releaseA(); // a second call does nothing
    await flush();
    expect(arrangement.canPlay).toBe(false);
    releaseB();
    await flush();
    expect(arrangement.canPlay).toBe(true);
  });

  it('a hold taken after an attach in the same task still counts', async () => {
    const arrangement = createArrangement();
    attachEngine(arrangement);
    const release = arrangement.holdFirstReady();
    await flush();
    expect(arrangement.canPlay).toBe(false);
    arrangement.addTrack(track('A'));
    release();
    await flush();
    expect(arrangement.canPlay).toBe(true);
  });

  it('does nothing after the first ready', async () => {
    const arrangement = createArrangement();
    attachEngine(arrangement);
    await flush();
    arrangement.holdFirstReady();
    await flush();
    expect(arrangement.canPlay).toBe(true);
  });
});

describe('takeRefusal: whether a take may start (#812, #1203)', () => {
  it('no track is the first reason, before the first ready too', () => {
    const NO_TRACK = 'Cannot start recording: no track selected. Select or create a track first.';
    expect(takeRefusal(createArrangement(), null)?.message).toBe(NO_TRACK);
    expect(takeRefusal(createArrangement(), '')?.message).toBe(NO_TRACK);
  });

  it('refuses before the first ready, then accepts an audio track', async () => {
    const arrangement = createArrangement({ tracks: [track('A')] });
    expect(takeRefusal(arrangement, 'A')?.message).toBe(
      'Cannot start recording: the playlist is not ready yet. Start the take once it is ' +
        '(`canPlay`: `useIsPlaying().canPlay`, or `daw-ready` on `<daw-editor>`).'
    );
    attachEngine(arrangement);
    await flush();
    expect(takeRefusal(arrangement, 'A')).toBeNull();
  });

  it('refuses a track that is not there and a track still loading, after the first ready', async () => {
    const loads = fakeLoads();
    const arrangement = createArrangement({ loadSource: loads.loadSource });
    attachEngine(arrangement);
    await flush();
    arrangement.addTrack(track('V', [loading('L1', 'v.opus')]));
    expect(takeRefusal(arrangement, 'nope')?.message).toContain('is not in the arrangement');
    expect(takeRefusal(arrangement, 'V')?.message).toContain(
      'holds a clip whose audio is still loading'
    );
  });
});

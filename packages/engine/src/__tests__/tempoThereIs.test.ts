// `setTempo()` with the bpm the engine is at does nothing only while the
// clips and the loop are where the adapter plays them: the app may have
// changed the adapter's tempos itself (`transport.clearTempos()`).
import { describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { createArrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import { mapAdapter } from './helpers/mapAdapter';

const single = (bpm: number) => ({ tempos: [{ tick: 0, bpm }], meters: [] });

/** An engine at `bpm`, a clip on beat `beat` and a loop on beats 2 to 4. */
function engineAt(bpm: number, beat = 8, isTimed = true) {
  const adapter = mapAdapter(single(bpm));
  const { ticksToSeconds } = adapter;
  const arrangement = createArrangement();
  const setTime = (time: ReturnType<typeof single>) => (adapter.musicalTime = time);
  const inner = adapter;
  const given = isTimed
    ? adapter
    : new Proxy(inner, {
        get: (o, key) => (key === 'musicalTime' ? undefined : Reflect.get(o, key)),
      });
  const engine = new EditorEngine({ adapter: given, arrangement });
  const start = ticksToSeconds(beat * 960);
  const clip = { ...createClipFromSeconds({ start, duration: 1, sourceDuration: 9 }), id: 'c' };
  arrangement.setTracks([{ ...createTrack({ name: 't', clips: [clip] }), id: 't' }]);
  engine.setLoopRegion(ticksToSeconds(1920), ticksToSeconds(3840));
  const drawn = () => {
    const c = arrangement.getTracks()[0].clips[0] as { start: number; startTick: number };
    return { drawn: c.start, heard: ticksToSeconds(c.startTick) };
  };
  return { adapter, arrangement, engine, setTime, drawn };
}

describe.each([true, false])('setTempo() with the bpm there is (musicalTime: %s)', (isTimed) => {
  it('moves the clips and the loop after the adapter lost its other tempos', () => {
    const { adapter, engine, setTime, drawn } = engineAt(100, 8, isTimed);
    engine.setTempo(60, 960);
    expect(drawn().drawn).toBeCloseTo(7.6, 8);
    setTime(single(100)); // transport.clearTempos()
    engine.setTempo(100);
    expect(drawn().drawn).toBeCloseTo(4.8, 8);
    expect(drawn().heard).toBeCloseTo(4.8, 8);
    expect(engine.getState().loopStart).toBeCloseTo(1.2, 8);
    expect(engine.getState().loopEnd).toBeCloseTo(2.4, 8);
    expect(adapter.musicalTime.tempos).toHaveLength(1);
  });

  it('sets it when the adapter has another one, set on it by the app', () => {
    const { adapter, engine, setTime, drawn } = engineAt(80, 8, isTimed);
    setTime(single(90));
    engine.setTempo(80);
    expect(adapter.musicalTime.tempos).toEqual(single(80).tempos);
    expect(drawn().heard).toBeCloseTo(drawn().drawn, 8);
  });

  it('is refused by several tempos, also when it is the first of them', () => {
    const { adapter, engine } = engineAt(100, 8, isTimed);
    engine.setTempo(60, 960);
    adapter.log.length = 0;
    const setTempo = vi.spyOn(adapter, 'setTempo');
    engine.setTempo(100);
    expect(setTempo).toHaveBeenCalledWith(100, undefined);
    expect(setTempo).toHaveReturnedWith(false);
    expect(adapter.musicalTime.tempos).toHaveLength(2);
  });

  it('moves a clip that was placed while the adapter had another tempo', () => {
    const { arrangement, engine, setTime, drawn } = engineAt(100, 8, isTimed);
    setTime(single(50));
    arrangement.moveClip('c', 0.6);
    setTime(single(100));
    engine.setTempo(100);
    expect(drawn().drawn).toBeCloseTo(drawn().heard, 8);
  });

  it('moves a loop that was set while the adapter had another tempo', () => {
    const { engine, setTime } = engineAt(100, 8, isTimed);
    setTime(single(50));
    engine.setLoopRegion(2.4, 4.8);
    setTime(single(100));
    engine.setTempo(100);
    expect(engine.getState().loopStart).toBeCloseTo(1.2, 8);
    expect(engine.getState().loopEnd).toBeCloseTo(2.4, 8);
  });

  it('changes nothing and says nothing when everything is there', () => {
    const { adapter, engine } = engineAt(100, 8, isTimed);
    engine.setTempo(60);
    engine.setTempo(100);
    adapter.log.length = 0;
    const heard = vi.fn();
    engine.on('statechange', heard);
    engine.setTempo(100);
    expect(adapter.log).toEqual([]);
    expect(heard).not.toHaveBeenCalled();
  });
});

it('the tempo at the start is read again after one is set at a tick', () => {
  const { engine, setTime } = engineAt(80);
  setTime(single(90));
  engine.setTempo(60, 960);
  expect(engine.getState().bpm).toBe(90);
});

describe('several tempos that end where one would', () => {
  // 100 bpm, but for beats 4 to 16: from there on every beat is where 100 bpm puts it.
  const CANCELLING = [100, 50, 200, 100].map((bpm, i) => ({ tick: [0, 4, 8, 16][i] * 960, bpm }));

  it('are not taken for that one: they refuse it, and it moves the clips when they are gone', () => {
    const { adapter, engine, setTime, drawn } = engineAt(100, 12);
    CANCELLING.slice(1).forEach(({ tick, bpm }) => engine.setTempo(bpm, tick));
    expect(drawn().drawn).toBeCloseTo(8.4, 8);
    adapter.log.length = 0;
    engine.setTempo(100);
    expect(adapter.log).toEqual(['tempo 100']);
    expect(adapter.musicalTime.tempos).toEqual(CANCELLING);
    setTime(single(100));
    engine.setTempo(100);
    expect(drawn().drawn).toBeCloseTo(7.2, 8);
  });

  it('are one tempo when each entry has it', () => {
    const { adapter, engine, setTime } = engineAt(100);
    setTime({ tempos: [0, 960].map((tick) => ({ tick, bpm: 100 })), meters: [] });
    adapter.log.length = 0;
    engine.setTempo(100);
    expect(adapter.log).toEqual([]);
  });

  it('are found far into the timeline by an adapter that only converts', () => {
    const { adapter, engine } = engineAt(100, 8, false);
    engine.setTempo(99, 2 ** 22 * 960);
    adapter.log.length = 0;
    engine.setTempo(100);
    expect(adapter.log).toEqual(['tempo 100']);
  });
});

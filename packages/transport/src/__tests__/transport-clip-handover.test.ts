import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clipHandoverTime,
  createClipFromSeconds,
  createTrack,
  type AudioClip,
  type ClipTrack,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import { NativePlayoutAdapter } from '../adapter';
import { TrackNode } from '../audio/track-node';
import type { Transport } from '../transport';
import { heardAt, mockContext, RATE, setUp, trackWithClip } from './helpers/playing';

// How far ahead a play starts is the subject of start-lead.test.ts: here it starts now.
vi.mock('../core/start-lead', () => ({ startLead: () => 0 }));

/**
 * An edit of a track that plays (#841), over a clock that goes on during the
 * edit, as the audio thread's does. At 120 bpm a tick is 25 samples, and the
 * position is 0.4 of a tick past a whole one.
 */
const NOW = 0.4002;
const FROM = 3;
/** Where the song's 0 is heard. */
const ZERO = -FROM;
const STEP = 128 / RATE / 3;

const buffer = { duration: 20, length: 20 * RATE, sampleRate: RATE, numberOfChannels: 1 };
/** A clip that plays the audio of its own place, moved by `shift`. Its beat is its exact place. */
const clip = (start: number, duration: number, shift = 0): AudioClip =>
  ({
    id: 'clip-' + start,
    start,
    startBeat: start * 2,
    offset: start + shift,
    duration,
    sourceDuration: 20,
    gain: 1,
    audioBuffer: buffer,
  }) as unknown as AudioClip;
const track = (...clips: AudioClip[]): ClipTrack => ({ ...trackWithClip(0, 1), clips });

function playing(...clips: AudioClip[]) {
  const page = setUp(0);
  page.transport.setTracks([track(...clips)]);
  page.transport.play(FROM);
  const goTo = (time: number) => {
    page.advanceTo(Math.floor(time / 0.025) * 0.025);
    page.hold(time - Math.floor(time / 0.025) * 0.025);
  };
  const edit = (...next: AudioClip[]) => page.transport.updateTrack('track', track(...next));
  return { ...page, goTo, edit };
}

/** One sound at every moment from `from` on for `length`, each at its place in the audio. */
function expectGapless(
  played: Parameters<typeof heardAt>[0],
  from: number,
  length: number,
  shiftAt: (time: number) => number = () => 0
) {
  for (let time = from + 1e-5; time < from + length; time += STEP) {
    const heard = heardAt(played, time);
    expect(heard, `at ${time} s`).toHaveLength(1);
    expect(heard[0]).toBeCloseTo(time - ZERO + shiftAt(time), 5);
  }
}

describe('Transport: an edit of a track that plays', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('starts nothing again of a clip that is heard the same', () => {
    const { played, goTo, creep, edit, advanceTo } = playing(clip(2, 6), clip(9.1, 1));
    goTo(NOW);
    creep();
    edit(clip(0.5, 1), clip(2, 6), clip(8.5, 0.5), clip(9.1, 1));
    expect(played).toHaveLength(1);
    expectGapless(played, NOW, 0.2);
    advanceTo(6.5);
    expect(played.map(({ start }) => start)).toEqual([
      0,
      expect.closeTo(5.5, 2),
      expect.closeTo(6.1, 2),
    ]);
  });

  it('a clip that is moved takes over from itself with no gap, and on time', () => {
    const { played, goTo, creep, edit } = playing(clip(2, 6));
    goTo(NOW);
    creep();
    edit(clip(2.5, 6, -0.5));
    const [before, after] = played;
    expect(played).toHaveLength(2);
    expect(after.start).toBeCloseTo(before.end, 9);
    expect(after.start).toBeGreaterThan(NOW + 0.02);
    expectGapless(played, NOW, 0.1, (time) => (time < after.start ? 0 : -0.5));
  });

  it('both halves of a split at a place that is about to be heard', () => {
    const { played, goTo, creep, edit } = playing(clip(2, 6));
    goTo(NOW);
    const at = NOW + FROM + 0.015;
    creep();
    edit(clip(2, at - 2), clip(at, 8 - at));
    expectGapless(played, NOW, 0.1);
  });

  it('a clip that is trimmed and at once put back', () => {
    const { played, goTo, creep, edit } = playing(clip(2, 6));
    goTo(NOW);
    creep();
    edit(clip(2, 5));
    edit(clip(2, 6));
    expectGapless(played, NOW, 0.1);
  });

  it.each([
    ['still to be heard after the handover', 0.4502],
    ['heard before the handover', 0.4902],
  ])('with the wrap of a loop %s: both passes', (_, now) => {
    const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(now);
    expect(played).toHaveLength(2);
    creep();
    edit(clip(2, 5));
    expectGapless(played, now, 0.2, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
  });

  // One of these times has the wrap between the reading of the clock and the start.
  it.each(Array.from({ length: 20 }, (_, i) => 0.48 + i / 1000))(
    'with the wrap of a loop heard while the edit runs, from %d s',
    (now) => {
      const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
      transport.setLoopSeconds(true, 2.5, 3.5);
      goTo(now);
      creep();
      edit(clip(2, 5));
      expectGapless(played, now, 0.2, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
    }
  );

  it('with the wrap of a loop still to be heard, a clip that is heard the same plays on', () => {
    const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4502);
    creep();
    edit(clip(0.5, 1), clip(2, 6));
    expect(played).toHaveLength(2);
    expectGapless(played, 0.4502, 0.2, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
  });

  it('with a loop shorter than the lookahead: every pass that is scheduled', () => {
    const { transport, played, goTo, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 3, 3.075);
    goTo(0.0102);
    edit(clip(2, 5));
    expect(played.length).toBeGreaterThan(5);
    expectGapless(played, 0.0102, 0.15, (time) => -Math.floor((time + 1e-9) / 0.075) * 0.075);
  });

  it('with the wrap of a loop still to be heard, a clip that is dropped before it', () => {
    const { transport, played, goTo, edit } = playing(clip(15, 1));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4502);
    edit(clip(15, 1), clip(3.48, 1));
    expect(played).toHaveLength(1);
    expect(played[0]).toMatchObject({ start: expect.closeTo(0.48, 5), offset: 3.48 });
    expect(played[0].end).toBeCloseTo(0.5, 6);
  });

  it('when the timer is held up over the wrap of a loop', () => {
    const { transport, played, goTo, hold, edit } = playing(clip(2, 6));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.1002);
    hold(0.6);
    edit(clip(2, 5));
    expectGapless(played, 0.7002, 0.1, () => -1);
  });

  it('just before the wrap of a loop: a trim, then another clip is deleted, leave no gap', () => {
    const { transport, played, goTo, hold, edit } = playing(clip(2, 6), clip(15, 1));
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4);
    hold(0.095);
    edit(clip(2, 5), clip(15, 1));
    edit(clip(2, 5));
    expectGapless(played, 0.495, 0.1, (time) => (time < 0.5 ? 0 : -1));
  });

  it('two clips that are the same: each plays once', () => {
    const { played, goTo, edit } = playing(clip(2, 6), { ...clip(2, 6), id: 'twin' });
    goTo(NOW);
    edit(clip(2, 6), { ...clip(2, 6), id: 'twin' });
    expect(played).toHaveLength(2);
    edit(clip(2, 6));
    expect(played).toHaveLength(2);
    expect(heardAt(played, NOW + 0.05)).toHaveLength(1);
  });

  it('a clip that is dropped just ahead of the position plays from its start', () => {
    const { played, goTo, edit } = playing(clip(15, 1));
    goTo(NOW);
    const at = NOW + FROM + 0.015;
    edit(clip(15, 1), clip(at, 1));
    expect(played).toHaveLength(1);
    expect(played[0].offset).toBe(at);
    expect(played[0].start).toBeCloseTo(NOW + 0.015, 6);
  });

  it('a pause silences a clip that is on its way out', () => {
    const { transport, played, goTo, edit } = playing(clip(2, 6));
    goTo(NOW);
    edit(clip(2, 5));
    transport.pause();
    expect(heardAt(played, NOW + 0.001)).toEqual([]);
  });

  it('a clip added in the wait for the bar that ends a count-in is at its place, from the handover', () => {
    const { context, transport, played, goTo, edit } = playing(clip(15, 1));
    transport.stop();
    transport.setCountIn(true);
    transport.setCountInMode('always');
    const click = buffer as unknown as AudioBuffer;
    transport.setMetronomeClickSounds(click, click);
    played.length = 0;
    transport.play(FROM);
    // A bar of clicks; the timeline is scheduled one timer tick before its end.
    goTo(1.9752);
    expect(transport.isCountingIn()).toBe(true);
    const handover = clipHandoverTime(context as unknown as AudioContext);
    edit(clip(15, 1), clip(2, 6));
    const song = played.filter(({ offset }) => offset !== undefined);
    expect(song).toHaveLength(1);
    expect(song[0].start).toBeCloseTo(handover, 9);
    expect(song[0].offset).toBeCloseTo(FROM + handover - 2, 9);
  });

  it('a clip dropped ahead plays once when an end is put before it and taken away', () => {
    const { transport, played, goTo, edit, advanceTo } = playing(clip(15, 1));
    goTo(NOW);
    edit(clip(15, 1), clip(3.55, 1));
    expect(played).toHaveLength(1);
    transport.setPlayEnd(3.5);
    transport.setPlayEnd(undefined);
    advanceTo(0.6);
    expect(heardAt(played, 0.6)).toEqual([expect.closeTo(3.6, 5)]);
  });

  it('a bounded play ends where it was to', () => {
    const { transport, played, goTo, creep, edit } = playing(clip(2, 6));
    transport.stop();
    played.length = 0;
    transport.play(FROM, 3.6);
    goTo(NOW);
    creep();
    edit(clip(2, 5));
    expect(played).toHaveLength(2);
    expect(played[1].end).toBeCloseTo(0.6, 6);
  });

  describe('two edits, with a wrap scheduled between them', () => {
    it('leave a clip that is a new object each time in every pass', () => {
      const { transport, played, advanceTo, edit } = playing(clip(2, 6));
      transport.setLoopSeconds(true, 2.5, 3.5);
      advanceTo(0.2);
      edit(clip(2, 6), clip(15, 1));
      advanceTo(0.4);
      expect(played).toHaveLength(2);
      edit(clip(2, 6), clip(15, 1), clip(17, 1));
      expect(played).toHaveLength(2);
      expectGapless(played, 0.4, 0.3, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
    });

    it('through the engine and the adapter: a clip renamed, then another moved', () => {
      const { context, played } = mockContext();
      const audioBuffer = buffer as unknown as AudioBuffer;
      const at = (start: number, duration: number) =>
        createClipFromSeconds({ audioBuffer, start, offset: start, duration });
      const list = createTrack({ name: 'A', kind: 'audio', clips: [at(2, 6), at(15, 1)] });
      const arrangement = createArrangement({ tracks: [list] });
      const adapter = new NativePlayoutAdapter(context as unknown as AudioContext);
      const engine = new EditorEngine({ adapter, arrangement });
      const [first, second] = list.clips;
      const advanceBy = (ticks: number) => {
        for (let tick = 0; tick < ticks; tick++) {
          context.currentTime += 0.025;
          vi.advanceTimersByTime(25);
        }
      };
      engine.setLoopRegion(2.5, 3.5);
      engine.setLoopEnabled(true);
      engine.play(3);
      advanceBy(4);
      arrangement.updateTrack(list.id, (now) => ({
        ...now,
        clips: now.clips.map((c) => (c.id === first.id ? { ...c, name: 'renamed' } : c)),
      }));
      advanceBy(4);
      engine.moveClip(second.id, 0.5);
      advanceBy(8);
      engine.moveClip(second.id, 0.5);
      expectGapless(played, 0.4, 0.3, (time) => (time < 0.5 - 1e-9 ? 0 : -1));
      engine.dispose();
    });
  });

  describe('a clip that is scheduled and has not begun', () => {
    it('is not heard once it is taken off the track', () => {
      const { played, goTo, edit } = playing(clip(3.405, 1), clip(15, 1));
      goTo(NOW);
      expect(played).toHaveLength(1);
      edit(clip(15, 1));
      for (let time = NOW; time < 0.6; time += STEP) expect(heardAt(played, time)).toEqual([]);
    });

    it('is heard from its start where it is moved to', () => {
      const { played, goTo, edit } = playing(clip(3.405, 1), clip(15, 1));
      goTo(NOW);
      edit(clip(3.41, 1), clip(15, 1));
      expect(heardAt(played, 0.4075)).toEqual([]);
      expect(played[1].start).toBeCloseTo(0.41, 5);
      expect(played[1].offset).toBe(3.41);
    });

    it('and that begins mid-clip at the wrap of a loop, after a silence', () => {
      // The clip ends before the loop does: nothing is heard until the wrap.
      const { transport, played, goTo, edit } = playing(clip(2, 1.2));
      transport.setLoopSeconds(true, 2.5, 3.5);
      goTo(0.4902);
      edit(clip(2, 1.1));
      // As it was up to the handover, and as it is from there.
      const [, before, after] = played;
      expect(before.start).toBeCloseTo(0.5, 6);
      expect(before.end).toBe(after.start);
      for (let time = 0.5 + 1e-5; time < 0.6; time += STEP) {
        expect(heardAt(played, time)).toEqual([expect.closeTo(2 + time, 5)]);
      }
    });
  });

  it('a clip deleted just before a wrap into it is heard after it until the handover, and no longer', () => {
    // The one spans the loop's start, the other its end.
    const [deleted, kept] = [clip(2, 1), clip(3.1, 6)];
    const { context, transport, played, goTo, edit } = playing(deleted, kept);
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4902);
    const handover = clipHandoverTime(context as unknown as AudioContext);
    expect(handover - 0.4902).toBeLessThan(0.0351);
    edit(kept);
    for (let time = 0.5 + 1e-5; time < 0.6; time += STEP) {
      expect(heardAt(played, time)).toHaveLength(time < handover ? 1 : 0);
    }
  });

  it('a deleted clip that begins where another one ends is not heard', () => {
    const { played, goTo, edit } = playing(clip(2, 1.405), clip(3.405, 1), clip(15, 1));
    goTo(0.3952);
    expect(played).toHaveLength(2);
    edit(clip(15, 1));
    expect(heardAt(played, 0.404)).toHaveLength(1);
    for (let time = 0.4051; time < 0.45; time += STEP) expect(heardAt(played, time)).toEqual([]);
  });

  it.each([4, 12, 15, 18])('edits %i ms apart leave no gap between them', (apart) => {
    const { played, goTo, hold, edit } = playing(clip(2, 6));
    goTo(NOW);
    for (let i = 0; i < 40; i++) {
      edit(clip(2, i % 2 ? 6 : 5));
      hold(apart / 1000);
    }
    expectGapless(played, NOW, 0.04 * apart + 0.1);
  });

  it('a clip that begins just before a wrap is heard up to it, whatever leaves the next pass', () => {
    const [kept, spansTheStart] = [clip(3, 3, 5), clip(2, 1)];
    const { transport, played, goTo, edit } = playing(kept, spansTheStart);
    transport.setLoopSeconds(true, 2.5, 3.5);
    goTo(0.4902);
    const before = played.length;
    edit(kept, clip(3.495, 1));
    expect(played).toHaveLength(before + 1);
    expect(played[before]).toMatchObject({ offset: 3.495 });
    expect(played[before].start).toBeCloseTo(0.495, 5);
    expect(played[before].end).toBeCloseTo(0.5, 6);
  });

  it('a clip that begins where the one it replaces ends of itself is heard from its start', () => {
    const { played, goTo, edit } = playing(clip(2, 1.41), clip(15, 1));
    goTo(NOW);
    edit(clip(3.41, 1), clip(15, 1));
    expect(played).toHaveLength(2);
    expect(played[1].offset).toBeCloseTo(3.41, 5);
    expect(played[1].start).toBeCloseTo(0.41, 5);
  });

  it('a clip that begins exactly at the position loses nothing', () => {
    const { played, goTo, edit } = playing(clip(15, 1));
    goTo(0.4);
    edit(clip(3.4, 1), clip(15, 1));
    expect(played[0].offset).toBe(3.4);
    expect(played[0].start).toBeCloseTo(0.4, 6);
  });

  it('is handed over further ahead on a context with large buffers', () => {
    const { context, played, goTo, edit } = playing(clip(2, 6));
    Object.assign(context, { baseLatency: 0.1 });
    goTo(NOW);
    edit(clip(2, 5));
    expect(played[1].start).toBeCloseTo(NOW + 0.12, 4);
    expectGapless(played, NOW, 0.2);
  });

  it('a clip with no beat of its own that is found at another tick is started again', () => {
    const { played, goTo, edit } = playing(clip(2, 6));
    goTo(NOW);
    // The same seconds, on a beat half a tick away and more.
    edit({ ...clip(2, 6), startBeat: 4 + 0.75 / 960 } as AudioClip);
    expect(played).toHaveLength(2);
  });

  describe('a track that is added', () => {
    const added = (...clips: AudioClip[]) => ({ ...track(...clips), id: 'added' });

    it('is played once when the timer was held up: a clip that began meanwhile', () => {
      const { transport, played, hold, stall, advanceTo } = playing(clip(15, 1));
      advanceTo(0.2);
      hold(0.5);
      transport.addTrack(added(clip(3.6, 1)));
      expect(played).toHaveLength(1);
      expect(played[0].start).toBeCloseTo(0.735, 4);
      stall(0.025);
      expect(played).toHaveLength(1);
    });

    it('is silent while nothing plays', () => {
      const { transport, played, advanceTo } = playing(clip(15, 1));
      advanceTo(0.2);
      transport.pause();
      transport.addTrack(added(clip(2, 6)));
      expect(played).toEqual([]);
    });
  });

  it('the only clip of a track that is moved to another, by two updates: no gap', () => {
    const { transport, played, goTo, hold } = playing(clip(2, 6));
    transport.addTrack({ ...track(), id: 'empty' });
    goTo(NOW);
    transport.updateTrack('track', track());
    // The audio thread renders on between the two.
    hold(256 / RATE);
    transport.updateTrack('empty', { ...track(clip(2, 6)), id: 'empty' });
    expect(played).toHaveLength(2);
    expect(played[1].start).toBeCloseTo(played[0].end, 9);
    expectGapless(played, NOW, 0.1);
  });

  describe('a track that is removed', () => {
    const added = (...clips: AudioClip[]) => ({ ...track(...clips), id: 'to' });
    const move = () => {
      const all = playing(clip(2, 6), clip(1, 7));
      const { transport, played, goTo } = all;
      transport.addTrack(added());
      goTo(NOW);
      transport.updateTrack('track', track(clip(1, 7)));
      transport.updateTrack('to', added(clip(2, 6)));
      transport.removeTrack('track');
      const [moved, removed, after] = played;
      return { ...all, moved, removed, after };
    };

    it('right after its clip has moved to another: all that sounds plays until that one takes over', () => {
      const { transport, goTo, moved, removed, after } = move();
      const other = { ...added(clip(15, 1)), id: 'other' };
      transport.addTrack(other);
      expect(moved.isConnected()).toBe(true);
      expect(moved.end).toBeGreaterThan(NOW + 0.02);
      expect(after.start).toBeCloseTo(moved.end, 9);
      expect(removed.end).toBeCloseTo(moved.end, 9);
      goTo(0.45);
      const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
      moved.onended?.();
      after.onended?.();
      const early = disposed.mock.calls.length;
      removed.onended?.();
      const ids = disposed.mock.contexts.map((node) => (node as TrackNode).id);
      disposed.mockRestore();
      expect(early).toBe(0);
      expect(ids).toEqual(['track']);
      expect(moved.isConnected()).toBe(false);
    });

    it.each<[string, (transport: Transport) => void]>([
      [
        'its clip copied to a track without one, then removed',
        (transport) => {
          transport.updateTrack('to', added(clip(2, 6)));
          transport.removeTrack('track');
        },
      ],
      [
        'removed, then a track with its clip added',
        (transport) => {
          transport.removeTrack('track');
          transport.addTrack({ ...added(clip(2, 6)), id: 'copy' });
        },
      ],
      [
        'a track with its clip added, then removed',
        (transport) => {
          transport.addTrack({ ...added(clip(2, 6)), id: 'copy' });
          transport.removeTrack('track');
        },
      ],
      [
        'removed and added again',
        (transport) => {
          transport.removeTrack('track');
          transport.addTrack(track(clip(2, 6)));
        },
      ],
    ])('and replaced, %s: no gap', (_, replace) => {
      const { transport, played, goTo } = playing(clip(2, 6));
      transport.addTrack(added());
      goTo(NOW);
      replace(transport);
      expect(played).toHaveLength(2);
      const [before, after] = played;
      expect(before.isConnected()).toBe(true);
      expect(after.start).toBeCloseTo(before.end, 9);
      expectGapless(played, NOW, 0.1);
      // The one that is gone is disposed when it is silent, and only that.
      goTo(0.45);
      const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
      before.onended?.();
      const times = disposed.mock.calls.length;
      disposed.mockRestore();
      expect(times).toBe(1);
      expect(after.isConnected()).toBe(true);
    });

    it.each(['the old one goes first', 'the new one comes first'])(
      'and replaced just before the wrap of a loop, %s: neither a gap nor both at once',
      (order) => {
        const { transport, played, goTo, hold } = playing(clip(2, 6));
        transport.setLoopSeconds(true, 2.5, 3.5);
        goTo(0.4);
        hold(0.095);
        const calls = [
          () => transport.removeTrack('track'),
          () => transport.addTrack(added(clip(2, 6))),
        ];
        if (order.includes('new')) calls.reverse();
        calls.forEach((call) => call());
        expectGapless(played, 0.495, 0.1, (time) => (time < 0.5 ? 0 : -1));
      }
    );

    it.each([5e-5, 0, -1e-9])('and replaced %s s before the wrap of a loop: no gap', (before) => {
      const { transport, played, goTo, hold } = playing(clip(2, 6));
      transport.setLoopSeconds(true, 2.5, 3.5);
      goTo(0.4);
      hold(0.1 - before);
      transport.removeTrack('track');
      transport.addTrack(added(clip(2, 6)));
      expectGapless(played, 0.5001, 0.1, () => -1);
    });

    it('and replaced when the timer was held up over the wrap of a loop: no gap from then on', () => {
      const { transport, played, goTo, hold } = playing(clip(2, 6));
      transport.setLoopSeconds(true, 2.5, 3.5);
      goTo(0.2);
      hold(0.35);
      transport.removeTrack('track');
      transport.addTrack(added(clip(2, 6)));
      expectGapless(played, 0.55, 0.1, () => -1);
    });

    it('and added again: a clip that is about to begin is heard from its start', () => {
      const clips = [clip(2, 6), clip(NOW + 3.01, 1, 10)];
      const { transport, played, goTo } = playing(...clips);
      goTo(NOW);
      transport.removeTrack('track');
      transport.addTrack(track(...clips));
      const last = played[played.length - 1];
      expect(last.start).toBeCloseTo(NOW + 0.01, 4);
      expect(last.end).toBeCloseTo(last.start + 1, 6);
    });

    it('and a pause before the others take over: silent, and its nodes go', () => {
      const { transport, played, goTo } = playing(clip(2, 6));
      goTo(NOW);
      const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
      transport.removeTrack('track');
      const early = disposed.mock.calls.length;
      transport.pause();
      const times = disposed.mock.calls.length;
      disposed.mockRestore();
      expect(early).toBe(0);
      expect(times).toBe(1);
      expect(played[0].end).toBeCloseTo(NOW, 9);
    });

    it('in a count-in: nothing of the others is heard early', () => {
      const { transport, played, goTo } = playing(clip(2, 6));
      transport.stop();
      transport.addTrack(added(clip(0.5, 1, 10)));
      transport.setCountIn(true);
      transport.setCountInMode('always');
      const click = buffer as unknown as AudioBuffer;
      transport.setMetronomeClickSounds(click, click);
      transport.play(0);
      // The clock counts from 0 in the count-in, past where the clip begins.
      goTo(1);
      expect(transport.isCountingIn()).toBe(true);
      const ofTheOther = () => played.filter(({ offset }) => offset >= 10);
      transport.removeTrack('track');
      expect(ofTheOther()).toHaveLength(0);
    });

    it('is as loud as it was, whatever it was given with', () => {
      const { transport, goTo } = playing(clip(2, 6));
      transport.setTrackVolume('track', 0.1);
      transport.setTrackMute('track', true);
      goTo(NOW);
      const told = (['setVolume', 'setPan', 'setMute'] as const).map((name) =>
        vi.spyOn(TrackNode.prototype, name)
      );
      transport.removeTrack('track');
      const calls = told.flatMap((spy) => spy.mock.calls);
      told.forEach((spy) => spy.mockRestore());
      expect(calls).toEqual([]);
    });

    it('is gone at once when nothing plays, and one of its id later stays', () => {
      const { transport, goTo } = playing(clip(2, 6));
      goTo(NOW);
      transport.pause();
      const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
      transport.removeTrack('track');
      const atOnce = disposed.mock.calls.length;
      transport.addTrack(track(clip(2, 6)));
      transport.play();
      transport.pause();
      const later = disposed.mock.calls.length;
      disposed.mockRestore();
      expect([atOnce, later]).toEqual([1, 1]);
    });

    it.each([
      ['with effects', false],
      ['with effects that were disconnected before', true],
    ])('%s: is silent at once, a clip on its way out included', (_, isDisconnected) => {
      const { transport, played, context, goTo, edit } = playing(clip(2, 6), clip(1, 7));
      const chain = context.createGain();
      const node = chain as unknown as AudioNode;
      transport.connectTrackEffects('track', node, node);
      goTo(NOW);
      edit(clip(2, 6));
      if (isDisconnected) transport.disconnectTrackEffects('track');
      const wasHeard: boolean[] = [];
      const dispose = vi.spyOn(TrackNode.prototype, 'dispose').mockImplementationOnce(() => {
        wasHeard.push(...played.map((sound) => sound.end > NOW + 1e-9));
      });
      transport.removeTrack('track');
      const times = dispose.mock.calls.length;
      dispose.mockRestore();
      expect(times).toBe(1);
      expect(wasHeard).toEqual([false, false]);
      transport.addTrack(track(clip(2, 6)));
      expect(played[2].isConnected()).toBe(true);
    });

    it.each<[string, (all: ReturnType<typeof move>) => void]>([
      ['a pause', ({ transport }) => transport.pause()],
      ['a stop', ({ transport }) => transport.stop()],
      ['a seek', ({ transport }) => transport.seek(10)],
      ['the end of the transport', ({ transport }) => transport.dispose()],
    ])('%s silences it at once', (_, silence) => {
      const all = move();
      const disposed = vi.spyOn(TrackNode.prototype, 'dispose');
      silence(all);
      // A source that was stopped ends, too.
      all.moved.onended?.();
      const ids = disposed.mock.contexts.map((node) => (node as TrackNode).id);
      disposed.mockRestore();
      expect(all.moved.end).toBeCloseTo(NOW, 9);
      expect(all.removed.end).toBeCloseTo(NOW, 9);
      expect(ids.filter((id) => id === 'track')).toHaveLength(1);
    });
  });

  describe('beside another track', () => {
    const other = () => ({ ...track(clip(1, 7, 10)), id: 'other' });
    const sounds = (played: Parameters<typeof heardAt>[0], time: number) =>
      heardAt(played, time).sort((a, b) => a - b);

    it('leaves the other one alone', () => {
      const { transport, played, goTo, creep } = playing(clip(2, 6));
      transport.stop();
      transport.setTracks([track(clip(2, 6)), other()]);
      played.length = 0;
      transport.play(FROM);
      goTo(NOW);
      const [, second] = played;
      creep();
      transport.updateTrack('track', track(clip(2, 5)));
      expect(played).toHaveLength(3);
      expect(second.end).toBeCloseTo(second.start + 5, 6);
    });

    it.each([
      ['with no loop', undefined],
      ['with the wrap of a loop still to be heard', 0.5],
    ])('a track that is added is on time and touches no other, %s', (_, wrap) => {
      const { transport, played, goTo, creep } = playing(clip(2, 6));
      if (wrap) transport.setLoopSeconds(true, 2.5, 3.5);
      goTo(0.4502);
      const before = played.map((sound) => ({ ...sound }));
      creep();
      transport.addTrack(other());
      expect(played.slice(0, before.length)).toEqual(before);
      const [added] = played.slice(before.length);
      expect(added.start).toBeGreaterThan(0.4502 + 0.02);
      for (let time = added.start + 1e-4; time < 0.7; time += STEP) {
        const place = time - ZERO - (wrap && time > wrap - 1e-9 ? 1 : 0);
        expect(sounds(played, time)).toEqual([
          expect.closeTo(place, 5),
          expect.closeTo(place + 10, 5),
        ]);
      }
    });
  });
});

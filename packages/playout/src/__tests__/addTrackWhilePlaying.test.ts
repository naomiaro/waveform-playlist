import type { FakeAudioNode } from './helpers/realTone';
import './helpers/realTone';
import { describe, expect, it, vi } from 'vitest';
import { createToneAdapter, type ToneAdapter } from '../TonePlayoutAdapter';
import { ToneTrack, type TrackEffectsFunction } from '../ToneTrack';
import { newPage } from './helpers/song';

/** Real Tone.js at its own 120 bpm. */
const trackAt = (id: string, start: number) => ({
  id,
  name: id,
  kind: 'audio' as const,
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
  clips: [
    {
      id: id + '-clip',
      name: '',
      start,
      duration: 6,
      offset: start,
      sourceDuration: 60,
      gain: 1,
      audioBuffer: { duration: 60, numberOfChannels: 1, sampleRate: 48000 } as AudioBuffer,
    },
  ],
});

it('a track that is added during a play is heard from the position, as with the native transport', async () => {
  const page = await newPage();
  const adapter = createToneAdapter();
  await adapter.init();
  adapter.setTracks([trackAt('there', 0)]);
  adapter.play(3);
  page.advance(0.4);
  const [there] = page.raw.sources;
  const placeOf = ({ when, startedAt, offset }: typeof there) => offset - Math.max(when, startedAt);

  adapter.addTrack!(trackAt('added', 2));
  expect(page.raw.sources).toHaveLength(2);
  expect(placeOf(page.raw.sources[1])).toBeCloseTo(placeOf(there), 9);

  // One that is still to come is left to its event, and plays once.
  adapter.addTrack!(trackAt('later', 4));
  expect(page.raw.sources).toHaveLength(2);
  page.advance(1);
  expect(page.raw.sources).toHaveLength(3);
  expect(placeOf(page.raw.sources[2])).toBeCloseTo(placeOf(there), 9);

  adapter.stop();
  adapter.addTrack!(trackAt('stopped', 0));
  expect(page.raw.sources).toHaveLength(3);
});

describe('a track while the song plays', () => {
  const setUp = async (...tracks: ReturnType<typeof trackAt>[]) => {
    const page = await newPage();
    const adapter = createToneAdapter();
    await adapter.init();
    adapter.setTracks(tracks);
    return { page, adapter, sources: page.raw.sources };
  };
  const emptied = (track: ReturnType<typeof trackAt>) => ({ ...track, clips: [] });

  it.each(['the one it leaves first', 'the one it goes to first'])(
    'the only clip of one is moved to an empty one, told of %s: no gap',
    async (order) => {
      const from = trackAt('from', 2);
      const to = { ...emptied(trackAt('to', 0)), clips: from.clips };
      const { page, adapter, sources } = await setUp(from, emptied(to));
      adapter.play(3);
      page.advance(0.4);
      const updates = [emptied(from), to];
      if (order.includes('goes to')) updates.reverse();
      updates.forEach((track) => {
        adapter.updateTrack!(track.id, track);
        // The audio thread renders on between the two.
        page.raw.currentTime += 256 / 48000;
      });
      expect(sources).toHaveLength(2);
      const [before, after] = sources;
      expect(before.stop).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(after.when).toBe(before.stop);
      expect(after.offset - after.when).toBeCloseTo(before.offset - before.when, 9);
      // And back, as an undo does.
      page.advance(0.1);
      adapter.updateTrack!('to', emptied(to));
      adapter.updateTrack!('from', from);
      expect(sources).toHaveLength(3);
      expect(sources[2].when).toBe(after.stop);
    }
  );

  describe('that is removed', () => {
    const [from, stays, later] = [trackAt('from', 2), trackAt('stays', 1), trackAt('later', 3.41)];
    const to = { ...trackAt('to', 0), clips: from.clips };
    const isHeard = (node: unknown, seen = new Set<unknown>()): boolean => {
      const { outputs, context } = node as (typeof FakeAudioNode)['prototype'];
      if (node === context.destination) return true;
      seen.add(node);
      return [...outputs].some((next) => !seen.has(next) && isHeard(next, seen));
    };
    const move = async () => {
      const left = [...stays.clips, ...later.clips];
      const all = await setUp({ ...from, clips: [...from.clips, ...left] }, emptied(to));
      const { page, adapter, sources } = all;
      adapter.play(3);
      page.advance(0.4);
      adapter.updateTrack!('from', { ...from, clips: left });
      adapter.updateTrack!('to', to);
      adapter.removeTrack!('from');
      adapter.addTrack!(trackAt('other', 20));
      const [moved, removed, after] = sources;
      return { ...all, moved, removed, after };
    };

    it('right after its clip has moved to another: all that sounds plays until that one takes over', async () => {
      const { page, adapter, sources, moved, removed, after } = await move();
      expect(moved.stop).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(after.when).toBe(moved.stop);
      expect(isHeard(moved.gain)).toBe(true);
      expect(removed.stop).toBe(moved.stop);
      // A clip of it that was still to come is not started.
      page.advance(0.015);
      expect(sources).toHaveLength(3);
      const outputs = [...moved.gain.outputs] as (typeof moved.gain)[];
      page.advance(0.05);
      moved.onended();
      expect(isHeard(removed.gain)).toBe(true);
      removed.onended();
      expect(isHeard(moved.gain)).toBe(false);
      // The nodes of the track are gone, too.
      expect(outputs.map((node) => isHeard(node))).toEqual([false]);
      expect(isHeard(after.gain)).toBe(true);
      const stopped = vi.spyOn(ToneTrack.prototype, 'stopAllSources');
      adapter.pause();
      const ids = stopped.mock.contexts.map((track) => (track as ToneTrack).id);
      stopped.mockRestore();
      expect(ids).not.toContain('from');
    });

    it('two clips that moved: the first one to end does not silence the other', async () => {
      const both = { ...from, clips: [...from.clips, ...stays.clips] };
      const { page, adapter, sources } = await setUp(both);
      adapter.play(3);
      page.advance(0.4);
      adapter.updateTrack!('from', emptied(from));
      adapter.removeTrack!('from');
      const [first, second] = sources;
      first.onended();
      expect(second.stop).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(isHeard(second.gain)).toBe(true);
    });

    const copy = { ...trackAt('copy', 0), clips: from.clips };
    it.each<[string, (adapter: ToneAdapter) => void]>([
      [
        'its clip copied to a track without one, then removed',
        (adapter) => {
          adapter.updateTrack!('to', to);
          adapter.removeTrack!('from');
        },
      ],
      [
        'removed, then a track with its clip added',
        (adapter) => {
          adapter.removeTrack!('from');
          adapter.addTrack!(copy);
        },
      ],
      [
        'a track with its clip added, then removed',
        (adapter) => {
          adapter.addTrack!(copy);
          adapter.removeTrack!('from');
        },
      ],
      [
        'removed and added again',
        (adapter) => {
          adapter.removeTrack!('from');
          adapter.addTrack!(from);
        },
      ],
    ])('and replaced, %s: no gap', async (_, replace) => {
      const { page, adapter, sources } = await setUp(from, emptied(to));
      adapter.play(3);
      page.advance(0.4);
      replace(adapter);
      expect(sources).toHaveLength(2);
      const [before, after] = sources;
      expect(before.stop).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(isHeard(before.gain)).toBe(true);
      expect(after.when).toBe(before.stop);
      expect(after.offset - after.when).toBeCloseTo(before.offset - before.when, 9);
      // The one that is gone takes nothing of the other with it.
      page.advance(0.05);
      before.onended();
      expect(isHeard(before.gain)).toBe(false);
      expect(isHeard(after.gain)).toBe(true);
    });

    it('is as loud as it was, whatever it was given with', async () => {
      const { page, adapter } = await setUp(from, stays);
      adapter.setTrackVolume('from', 0.1);
      adapter.setTrackMute('from', true);
      adapter.play(3);
      page.advance(0.4);
      const told = (['setVolume', 'setPan', 'setMute'] as const).map((name) =>
        vi.spyOn(ToneTrack.prototype, name)
      );
      adapter.removeTrack!('from');
      const ids = told.flatMap((spy) => spy.mock.contexts.map((track) => (track as ToneTrack).id));
      told.forEach((spy) => spy.mockRestore());
      expect(ids).not.toContain('from');
    });

    it('is gone at once when nothing of it sounds', async () => {
      const { adapter } = await setUp(from);
      const dispose = vi.spyOn(ToneTrack.prototype, 'dispose');
      adapter.removeTrack!('from');
      const times = dispose.mock.calls.length;
      dispose.mockRestore();
      expect(times).toBe(1);
    });

    it.each(['the old one goes first', 'the new one comes first'])(
      'and replaced just before the wrap of a loop, %s: neither a gap nor both at once',
      async (order) => {
        const { page, adapter, sources } = await setUp(from);
        adapter.setLoop(true, 2.5, 3.5);
        adapter.play(3);
        const wrap = page.raw.currentTime + 0.1 + 0.5;
        // The wrap is due, and not made yet.
        page.advance(0.45);
        page.raw.currentTime = wrap - 0.005;
        const calls = [() => adapter.removeTrack!('from'), () => adapter.addTrack!(copy)];
        if (order.includes('new')) calls.reverse();
        calls.forEach((call) => call());
        const heardAt = (time: number) =>
          sources
            .filter(({ when, stop, gain }) => when <= time && time < stop && gain.outputs.size > 0)
            .map(({ when, offset }) => offset + time - when);
        for (let time = wrap - 0.004; time < wrap + 0.1; time += 0.0011) {
          const place = time < wrap ? 3.5 + time - wrap : 2.5 + time - wrap;
          expect(heardAt(time)).toEqual([expect.closeTo(place, 6)]);
        }
      }
    );

    it.each<[string, TrackEffectsFunction]>([
      ['effects', (input, fader) => void input.connect(fader)],
      ['an effects function that connects nothing yet', () => {}],
    ])('with %s: is silent at once, before its cleanup runs', async (_, connect) => {
      const page = await newPage();
      const stops: number[][] = [];
      const { sources } = page.raw;
      const adapter = createToneAdapter({
        trackEffects: (id) => (input, fader, isOffline) => {
          connect(input, fader, isOffline);
          return () => void (id === 'from' && stops.push(sources.map(({ stop }) => stop)));
        },
      });
      await adapter.init();
      adapter.setTracks([{ ...from, clips: [...from.clips, ...stays.clips] }, emptied(to)]);
      adapter.play(3);
      page.advance(0.4);
      // One clip is on its way out.
      adapter.updateTrack!('from', from);
      adapter.removeTrack!('from');
      const now = page.raw.currentTime;
      expect(stops).toEqual([[now, now]]);
      adapter.addTrack!(from);
      expect(sources).toHaveLength(3);
      expect(sources[2].stop).toBe(Infinity);
    });

    it.each<[string, (all: Awaited<ReturnType<typeof move>>) => void]>([
      ['a pause', ({ adapter }) => adapter.pause()],
      ['a stop', ({ adapter }) => adapter.stop()],
      ['another play', ({ adapter }) => adapter.play(20)],
      ['a seek', ({ adapter }) => adapter.seek(20)],
      ['the end of the adapter', ({ adapter }) => adapter.dispose()],
    ])('%s silences it at once', async (_, silence) => {
      const all = await move();
      const [input] = [...all.moved.gain.outputs];
      silence(all);
      expect(all.moved.stop).toBe(all.page.raw.currentTime);
      expect(all.removed.stop).toBe(all.page.raw.currentTime);
      expect(isHeard(input)).toBe(false);
    });

    it.each([
      ['a wrap', undefined],
      ['the end of a bounded play', 3.5],
    ])('%s before the handover ends it', async (_, end) => {
      const { page, adapter, sources } = await setUp(from, emptied(to));
      // Large buffers: the handover is further ahead than the Transport schedules.
      Object.assign(page.raw, { baseLatency: 0.1 });
      if (!end) adapter.setLoop(true, 2.5, 3.5);
      adapter.play(3, end);
      const over = page.raw.currentTime + 0.1 + 0.5;
      page.advance(over - 0.11 - page.raw.currentTime);
      adapter.updateTrack!('from', emptied(from));
      adapter.removeTrack!('from');
      expect(sources[0].stop).toBeGreaterThan(over + 0.005);
      page.advance(0.05);
      expect(sources[0].stop).toBeCloseTo(over, 9);
    });
  });

  it('that is added joins at a time ahead, and once when a wrap is due that is not made yet', async () => {
    const { page, adapter, sources } = await setUp(trackAt('there', 2));
    adapter.setLoop(true, 2.5, 3.5);
    adapter.play(3);
    const wrap = page.raw.currentTime + 0.1 + 0.5;
    page.advance(0.45);
    page.raw.currentTime = wrap - 0.05;
    adapter.addTrack!(trackAt('added', 2));
    // Two passes of each.
    expect(sources).toHaveLength(4);
    const [, , first, second] = sources;
    expect(first.when).toBeGreaterThan(page.raw.currentTime + 0.02);
    expect(first.offset).toBeCloseTo(3.5 + first.when - wrap, 9);
    expect(first.stop).toBeCloseTo(wrap, 9);
    expect(second.when).toBeCloseTo(wrap, 9);
    expect(second.offset).toBeCloseTo(2.5, 9);
  });

  it('that is given anew with all the others sounds once in each pass', async () => {
    const { page, adapter, sources } = await setUp(trackAt('there', 2));
    adapter.setLoop(true, 2.5, 3.5);
    adapter.play(3);
    const wrap = page.raw.currentTime + 0.1 + 0.5;
    page.advance(0.45);
    page.raw.currentTime = wrap - 0.05;
    adapter.setTracks([trackAt('there', 2)]);
    const after = sources.filter(({ when, stop }) => when > wrap - 1e-6 && stop > when);
    expect(after).toHaveLength(1);
  });

  describe('that is given anew with all the others', () => {
    const list = () => [trackAt('a', 2), trackAt('b', 1), trackAt('c', 0)];
    /** A play from 3 s that has run for 0.4 s, and the sources of its first tracks. */
    const playing = async (...tracks: ReturnType<typeof trackAt>[]) => {
      const all = await setUp(...tracks);
      all.adapter.play(3);
      all.page.advance(0.4);
      return { ...all, before: [...all.sources] };
    };
    const placeOf = ({ when, offset }: { when: number; offset: number }) => offset - when;

    it('takes over from the one it was at one time ahead, the same for all', async () => {
      const { page, adapter, sources, before } = await playing(...list());
      adapter.setTracks(list());
      const after = sources.slice(3);
      expect(after).toHaveLength(3);
      const [{ when: handover }] = after;
      expect(handover).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(after.map(({ when }) => when)).toEqual([handover, handover, handover]);
      expect(before.map(({ stop }) => stop)).toEqual([handover, handover, handover]);
      after.forEach((source, i) => expect(placeOf(source)).toBeCloseTo(placeOf(before[i]), 9));
    });

    it('sounds on while the others are built, however long that takes', async () => {
      const page = await newPage();
      const adapter = createToneAdapter({
        trackEffects: (id) => {
          if (id === 'slow') page.raw.currentTime += 0.05;
          return undefined;
        },
      });
      await adapter.init();
      adapter.setTracks([...list(), trackAt('slow', 1)]);
      adapter.play(3);
      page.advance(0.4);
      adapter.setTracks([...list(), trackAt('slow', 1)]);
      const { sources } = page.raw;
      const [before, after] = [sources.slice(0, 4), sources.slice(4)];
      expect(after).toHaveLength(4);
      after.forEach(({ when, startedAt }, i) => {
        expect(when).toBeGreaterThan(startedAt + 0.009);
        expect(before[i].stop).toBe(when);
      });
    });

    it('each is exchanged without a gap when the exchange itself takes long', async () => {
      const { page, adapter, sources, before } = await playing(...list());
      const replaceClips = ToneTrack.prototype.replaceClips;
      const slow = vi.spyOn(ToneTrack.prototype, 'replaceClips').mockImplementation(function (
        this: ToneTrack,
        ...args
      ) {
        replaceClips.apply(this, args);
        if (args[0].length > 0) page.raw.currentTime += 0.03;
      });
      adapter.setTracks(list());
      slow.mockRestore();
      sources.slice(3).forEach(({ when, startedAt }, i) => {
        expect(when).toBeGreaterThan(startedAt + 0.009);
        expect(before[i].stop).toBe(when);
      });
    });

    it('has one handover with the one it was, also when the time moves on between the two', async () => {
      const { page, adapter, sources, before } = await playing(...list());
      const replaceClips = ToneTrack.prototype.replaceClips;
      // The old one's clips go, and 12 of the 20 ms are over before the new one's come.
      const slow = vi.spyOn(ToneTrack.prototype, 'replaceClips').mockImplementation(function (
        this: ToneTrack,
        ...args
      ) {
        replaceClips.apply(this, args);
        if (args[0].length === 0) page.raw.currentTime += 0.012;
      });
      adapter.setTracks(list());
      slow.mockRestore();
      sources.slice(3).forEach(({ when }, i) => expect(before[i].stop).toBe(when));
      // And an edit after it has a time of its own again.
      page.advance(0.1);
      adapter.updateTrack!('a', trackAt('a', 2.1));
      expect(sources[6].when).toBeGreaterThan(page.raw.currentTime + 0.009);
    });

    it('is heard to the handover when it is not in the list, and never after', async () => {
      const { page, adapter, sources, before } = await playing(...list(), trackAt('later', 3.41));
      const [a] = list();
      adapter.setTracks([{ ...a, clips: [...a.clips, ...trackAt('b', 1).clips] }]);
      const after = sources.slice(3);
      expect(after).toHaveLength(2);
      expect(after[0].when).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(before.map(({ stop }) => stop)).toEqual(Array(3).fill(after[0].when));
      page.advance(0.3);
      expect(sources).toHaveLength(5);
    });

    it('goes on from one that was removed just before', async () => {
      const { adapter, sources, before } = await playing(...list());
      adapter.removeTrack!('a');
      adapter.setTracks(list());
      expect(before.map(({ stop }) => stop)).toEqual(sources.slice(3).map(({ when }) => when));
    });

    it('is taken apart once, also when nothing of it sounds', async () => {
      const { adapter } = await playing(trackAt('a', 20));
      const dispose = vi.spyOn(ToneTrack.prototype, 'dispose');
      adapter.setTracks([trackAt('a', 20)]);
      const times = dispose.mock.calls.length;
      dispose.mockRestore();
      expect(times).toBe(1);
    });

    it('leaves what it was silent at a pause just after', async () => {
      const { page, adapter, sources } = await playing(...list());
      adapter.setTracks(list());
      adapter.pause();
      sources.forEach(({ stop }) => expect(stop).toBe(page.raw.currentTime));
    });

    it('sounds with its effects only: the old one is silent, and cleaned up, before it is built', async () => {
      const page = await newPage();
      const { sources } = page.raw;
      const calls: string[] = [];
      const adapter = createToneAdapter({
        trackEffects: () => (input, fader) => {
          calls.push('built');
          input.connect(fader);
          return () =>
            void calls.push(`gone, ${sources.filter((s) => s.stop === Infinity).length}`);
        },
      });
      await adapter.init();
      adapter.setTracks([trackAt('a', 2)]);
      adapter.play(3);
      page.advance(0.4);
      adapter.setTracks([trackAt('a', 2)]);
      expect(calls).toEqual(['built', 'gone, 0', 'built']);
      expect(sources[1].when).toBeGreaterThan(page.raw.currentTime + 0.009);
    });

    it('is let go when another cannot be built: nothing of the old list sounds on', async () => {
      const page = await newPage();
      let isBroken = false;
      const adapter = createToneAdapter({
        trackEffects: (id) => {
          if (isBroken && id === 'b') throw new Error('no effects');
          return undefined;
        },
      });
      await adapter.init();
      adapter.setTracks(list());
      adapter.play(3);
      page.advance(0.4);
      isBroken = true;
      expect(() => adapter.setTracks(list())).toThrow('no effects');
      page.raw.sources.forEach(({ stop }) => expect(stop).toBeLessThan(page.raw.currentTime + 0.1));
    });

    it('sounds no more than once at any time around a wrap', async () => {
      const { page, adapter, sources } = await setUp(trackAt('a', 2));
      adapter.setLoop(true, 2.5, 3.5);
      adapter.play(3);
      const wrap = page.raw.currentTime + 0.1 + 0.5;
      page.advance(0.45);
      page.raw.currentTime = wrap - 0.005;
      adapter.setTracks([trackAt('a', 2)]);
      for (let time = wrap - 0.004; time < wrap + 0.1; time += 0.0011) {
        const sounding = sources.filter(({ when, stop }) => when <= time && time < stop);
        const place = (time < wrap ? 3.5 : 2.5) + time - wrap;
        expect(sounding.map(({ when, offset }) => offset + time - when)).toEqual([
          expect.closeTo(place, 6),
        ]);
      }
    });
  });
});

import type { FakeAudioNode } from './helpers/realTone';
import './helpers/realTone';
import { describe, expect, it, vi } from 'vitest';
import { createToneAdapter } from '../TonePlayoutAdapter';
import { ToneTrack } from '../ToneTrack';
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

  describe('that is removed right after its clip has moved to another', () => {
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

    it('the clip sounds until the other track takes over, what was left stops at once', async () => {
      const { page, adapter, sources, moved, removed, after } = await move();
      expect(moved.stop).toBeGreaterThan(page.raw.currentTime + 0.009);
      expect(after.when).toBe(moved.stop);
      expect(isHeard(moved.gain)).toBe(true);
      expect(removed.stop).toBe(page.raw.currentTime);
      // Nor is a clip of it started that was still to come.
      page.advance(0.015);
      expect(sources).toHaveLength(3);
      const outputs = [...moved.gain.outputs] as (typeof moved.gain)[];
      page.advance(0.05);
      moved.onended();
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

    it.each([
      ['with a clip that plays', from],
      ['with none', emptied(from)],
    ])('a track %s that no clip has left is gone at once', async (_, track) => {
      const { page, adapter } = await setUp(from);
      const dispose = vi.spyOn(ToneTrack.prototype, 'dispose');
      adapter.play(3);
      page.advance(0.4);
      adapter.updateTrack!('from', from);
      if (track.clips.length === 0) {
        adapter.updateTrack!('from', track);
        page.advance(0.1);
        page.raw.sources.forEach((source) => source.onended());
      }
      adapter.removeTrack!('from');
      expect(dispose).toHaveBeenCalledTimes(1);
      dispose.mockRestore();
    });

    it.each<[string, (all: Awaited<ReturnType<typeof move>>) => void]>([
      ['a pause', ({ adapter }) => adapter.pause()],
      ['a stop', ({ adapter }) => adapter.stop()],
      ['another play', ({ adapter }) => adapter.play(20)],
      ['the end of the adapter', ({ adapter }) => adapter.dispose()],
      ['a track of the same id', ({ adapter }) => adapter.addTrack!(from)],
    ])('%s silences it at once', async (_, silence) => {
      const all = await move();
      const [input] = [...all.moved.gain.outputs];
      silence(all);
      expect(all.moved.stop).toBe(all.page.raw.currentTime);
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
});

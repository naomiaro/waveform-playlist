import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { AudioClip, ClipTrack, MidiClip, TrackClip } from '@waveform-playlist/core';
import { prepareExportMidi, warnMidiLeftOut } from '../exportMidi';
import type { MidiRender, MidiRenderWindow } from '../types';

const NOTE = { midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.9 };

const clip = (fields: Partial<AudioClip> = {}) =>
  ({
    id: 'c',
    start: 1,
    duration: 2,
    offset: 0,
    sourceDuration: 2,
    gain: 1,
    ...fields,
  }) satisfies AudioClip;

const midiClip = (fields: Partial<MidiClip> = {}) =>
  ({
    id: 'c',
    start: 1,
    duration: 2,
    offset: 0,
    sourceDuration: 2,
    midiNotes: [NOTE],
    ...fields,
  }) satisfies MidiClip;

const track = (id: string, kind: 'midi' | 'audio', clips: TrackClip[]) =>
  ({
    id,
    name: id,
    kind,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) satisfies ClipTrack;

const midi = (id: string, fields: Partial<MidiClip> = {}) => track(id, 'midi', [midiClip(fields)]);

const render = (endTime: number): MidiRender => ({ endTime, render: vi.fn() });

afterEach(() => vi.restoreAllMocks());

describe('prepareExportMidi (#759)', () => {
  it('asks once for each MIDI track, and ends with the last note of them all', () => {
    const renders = { A: render(4), B: render(7), C: null };
    const prepareMidiRender = vi.fn((t: { id: string }) => renders[t.id as keyof typeof renders]);
    const tracks = [midi('A'), track('audio', 'audio', [clip()]), midi('B'), midi('C')];
    const prepared = prepareExportMidi(tracks, { prepareMidiRender });
    expect(prepareMidiRender.mock.calls.map(([t]) => t.id)).toEqual(['A', 'B', 'C']);
    expect([...prepared.endTimes]).toEqual([
      ['A', 4],
      ['B', 7],
    ]);
    expect(prepared.endTime).toBe(7);
    expect(prepared.refusal).toBeNull();
  });

  it('ends with the longest of them, wherever it is', () => {
    const ends: Record<string, number> = { A: 9, B: 7 };
    const adapter = { prepareMidiRender: ({ id }: { id: string }) => render(ends[id]) };
    expect(prepareExportMidi([midi('A'), midi('B')], adapter).endTime).toBe(9);
  });

  it.each([
    [NaN, 'NaN'],
    [Infinity, 'Infinity'],
    [-1, '-1'],
    [undefined, 'undefined'],
    ['2', 'the string "2"'],
  ])('refuses an end that is not a time: %s', (endTime, shown) => {
    const adapter = { prepareMidiRender: () => render(endTime as number) };
    const prepare = () => prepareExportMidi([midi('A')], adapter);
    expect(prepare).toThrow('prepareMidiRender()');
    expect(prepare).toThrow('"A"');
    expect(prepare).toThrow(shown);
  });

  it('calls it on the adapter', () => {
    const adapter = {
      end: 3,
      prepareMidiRender() {
        return render(this.end);
      },
    };
    expect(prepareExportMidi([midi('A')], adapter).endTime).toBe(3);
  });

  it.each([
    ['no adapter', null, 'there is no playout adapter'],
    ['an adapter without the method', {}, 'has no prepareMidiRender()'],
  ])('%s: renders nothing and says why', (_name, adapter, reason) => {
    const prepared = prepareExportMidi([midi('A')], adapter);
    expect(prepared.endTimes.size).toBe(0);
    expect(prepared.endTime).toBe(0);
    expect(prepared.refusal).toContain(reason);
  });
});

describe('warnMidiLeftOut (#759)', () => {
  const warningsFor = (tracks: ClipTrack[], adapter: object, startTime = 0, duration = 10) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    warnMidiLeftOut(prepareExportMidi(tracks, adapter), tracks, { startTime, duration });
    return warn.mock.calls.map(([message]) => String(message));
  };

  it('names each track with notes once, however many clips it has', () => {
    const two = track('A', 'midi', [midiClip(), midiClip()]);
    const warnings = warningsFor([two, midi('B')], {});
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('"A"');
    expect(warnings[1]).toContain('"B"');
  });

  it('says nothing when nothing is missing', () => {
    expect(warningsFor([midi('A')], { prepareMidiRender: () => null })).toEqual([]);
    expect(warningsFor([midi('A', { midiNotes: [] })], {})).toEqual([]);
    expect(warningsFor([track('A', 'audio', [clip()])], {})).toEqual([]);
    // The clip is heard from 1 to 3 s.
    expect(warningsFor([midi('A')], {}, 3, 1)).toEqual([]);
    expect(warningsFor([midi('A')], {}, 0, 1)).toEqual([]);
    expect(warningsFor([midi('A')], {}, 2.9, 1)).toHaveLength(1);
  });
});

describe('mix (#759)', () => {
  const RATE = 1000;

  class FakeAudioBuffer {
    readonly length: number;
    readonly numberOfChannels: number;
    readonly sampleRate: number;
    private readonly channels: Float32Array[];
    constructor(
      readonly options: { length: number; numberOfChannels: number; sampleRate: number }
    ) {
      this.length = options.length;
      this.numberOfChannels = options.numberOfChannels;
      this.sampleRate = options.sampleRate;
      this.channels = Array.from(
        { length: options.numberOfChannels },
        () => new Float32Array(options.length)
      );
    }
    getChannelData(channel: number) {
      return this.channels[channel];
    }
  }
  /** Each channel at a level of its own. */
  const sound = (length: number, ...levels: number[]) => {
    const buffer = new FakeAudioBuffer({
      length,
      numberOfChannels: levels.length,
      sampleRate: RATE,
    });
    levels.forEach((level, channel) => buffer.getChannelData(channel).fill(level));
    return buffer as unknown as AudioBuffer;
  };
  /** What an adapter renders for each track, in this order; `log` has what happened. */
  const prepared = (tracks: Record<string, { endTime?: number; levels?: number[] }>) => {
    const log: string[] = [];
    const windows: MidiRenderWindow[] = [];
    const adapter = {
      prepareMidiRender: ({ id }: { id: string }): MidiRender => ({
        endTime: tracks[id].endTime ?? 4,
        render: async (window) => {
          log.push('render ' + id);
          windows.push(window);
          return sound(Math.round(window.duration * RATE), ...(tracks[id].levels ?? [1]));
        },
      }),
    };
    return {
      ...prepareExportMidi(
        Object.keys(tracks).map((id) => midi(id)),
        adapter
      ),
      log,
      windows,
    };
  };
  const track = (id: string, fields: { volume?: number; pan?: number } = {}) => ({
    id,
    volume: 1,
    pan: 0,
    ...fields,
  });
  const window = { startTime: 0, duration: 4, sampleRate: RATE };
  /** Both sides of the mix at a frame. */
  const at = (mix: AudioBuffer | null, frame: number) =>
    [0, 1].map((channel) => mix!.getChannelData(channel)[frame]);
  const near = (...values: number[]) => values.map((value) => expect.closeTo(value, 6));

  beforeEach(() => vi.stubGlobal('AudioBuffer', FakeAudioBuffer));
  afterEach(() => vi.unstubAllGlobals());

  it.each([
    ['all of it, when notes sound to its end', 0, 3, 3],
    ['no further than the last note', 0, 600, 4],
    ['no further than the last note, from a start later on', 3, 600, 1],
    ['the sample the last note ends in', 0.0005, 600, 4],
  ])(
    'asks for the part of the window with notes: %s',
    async (_name, startTime, duration, asked) => {
      const { mix, windows } = prepared({ A: {} });
      await mix([track('A')], { ...window, startTime, duration }, 5000);
      expect(windows).toEqual([{ ...window, startTime, duration: asked }]);
    }
  );

  it('renders on the object the adapter gave', async () => {
    const own = {
      endTime: 1,
      level: 0.5,
      async render() {
        return sound(10, this.level);
      },
    };
    const { mix } = prepareExportMidi([midi('A')], { prepareMidiRender: () => own });
    expect(at(await mix([track('A', { pan: -1 })], window, 10), 0)).toEqual(near(0.5, 0));
  });

  it('adds the tracks with their volume and the mono pan law, without a limit at 1', async () => {
    const { mix } = prepared({ mono: { levels: [1] }, stereo: { levels: [1, -0.5], endTime: 2 } });
    const mixed = await mix(
      [track('mono', { volume: 2, pan: -0.5 }), track('stereo', { volume: 3 })],
      window,
      6000
    );
    const [left, right] = [Math.cos(Math.PI / 8), Math.sin(Math.PI / 8)];
    expect(at(mixed, 0)).toEqual(near(2 * left + 3 * Math.SQRT1_2, 2 * right - 1.5 * Math.SQRT1_2));
    // The second ends at 2 s, the first at 4 s.
    expect(at(mixed, 2000)).toEqual(near(2 * left, 2 * right));
    expect(at(mixed, 4000)).toEqual([0, 0]);
    expect(mixed).toMatchObject({ length: 6000, numberOfChannels: 2 });
    expect((mixed as unknown as FakeAudioBuffer).options.sampleRate).toBe(RATE);
  });

  it('is done with a track before it renders the next', async () => {
    const { mix, log } = prepared({ A: {}, B: {}, C: {} });
    const effects = (id: string) => async (notes: AudioBuffer | null) => {
      log.push('effects ' + id);
      await Promise.resolve();
      log.push('done ' + id);
      return notes!;
    };
    const tracks = ['A', 'B', 'C'].map((id) => ({ ...track(id), applyEffects: effects(id) }));
    await mix(tracks, window, 4000);
    expect(log).toEqual(
      ['A', 'B', 'C'].flatMap((id) => ['render ' + id, 'effects ' + id, 'done ' + id])
    );
  });

  it('puts the notes through the effects first, and adds their tail', async () => {
    const { mix } = prepared({ A: { endTime: 1, levels: [0.25] } });
    const applyEffects = vi.fn(async (notes: AudioBuffer | null) => {
      expect(notes!.length).toBe(1000);
      return sound(6000, 0.5, 1);
    });
    const mixed = await mix([{ ...track('A', { volume: 0.5 }), applyEffects }], window, 6000);
    expect(applyEffects).toHaveBeenCalledTimes(1);
    expect(at(mixed, 5999)).toEqual(near(0.25 * Math.SQRT1_2, 0.5 * Math.SQRT1_2));
  });

  it('does not render a window after the notes; the effects still run, on nothing', async () => {
    const { mix, log } = prepared({ A: { endTime: 4 } });
    const later = { ...window, startTime: 4 };
    expect(await mix([track('A')], later, 4000)).toBeNull();
    const applyEffects = vi.fn(async () => sound(4000, 1));
    expect(at(await mix([{ ...track('A'), applyEffects }], later, 4000), 0)).toEqual(
      near(Math.SQRT1_2, Math.SQRT1_2)
    );
    expect(applyEffects.mock.calls).toEqual([[null]]);
    expect(log).toEqual([]);
  });

  it('is null without a track that has notes, and leaves out one that is not asked for', async () => {
    const { mix, log } = prepared({ A: {}, B: {} });
    expect(await mix([], window, 4000)).toBeNull();
    expect(await mix([track('unknown')], window, 4000)).toBeNull();
    await mix([track('B')], window, 4000);
    expect(log).toEqual(['render B']);
  });

  it('adds a long file in pieces, between which the page can run', async () => {
    const { mix } = prepared({ A: { endTime: 5000 } });
    const frames = 4_500_000;
    const messages = vi.spyOn(MessagePort.prototype, 'postMessage');
    const mixed = await mix([track('A')], { ...window, duration: 5000 }, frames);
    // Three pieces for each side.
    expect(messages).toHaveBeenCalledTimes(6);
    const samples = mixed!.getChannelData(1);
    for (const frame of [0, 1_999_999, 2_000_000, 3_999_999, 4_000_000, frames - 1]) {
      expect(samples[frame]).toBeCloseTo(Math.SQRT1_2, 6);
    }
  });

  it('goes on after a track that is over before the window', async () => {
    const { mix } = prepared({ A: {}, B: { endTime: 1 } });
    const mixed = await mix([track('A'), track('B')], { ...window, startTime: 2 }, 1000);
    expect(at(mixed, 0)).toEqual(near(Math.SQRT1_2, Math.SQRT1_2));
  });

  it.each([
    ['at another rate', { sampleRate: 500 }, 'sampleRate 500', '1000'],
    ['that is nothing', undefined, 'undefined', '1000'],
    ['that is null', null, 'null', '1000'],
  ])('refuses audio %s, with the track', async (_name, given, shown, asked) => {
    const render = async () => given as unknown as AudioBuffer;
    const adapter = { prepareMidiRender: () => ({ endTime: 4, render }) };
    const { mix } = prepareExportMidi([midi('A')], adapter);
    const mixed = mix([track('A')], window, 4000);
    await expect(mixed).rejects.toThrow('"A"');
    await expect(mixed).rejects.toThrow(shown);
    await expect(mixed).rejects.toThrow(asked);
  });

  it('keeps to its length when an adapter renders more', async () => {
    const { mix } = prepared({ A: {} });
    expect((await mix([track('A')], window, 100))!.length).toBe(100);
  });

  it('a render or an effect that fails ends it, before the next track', async () => {
    const { mix, log } = prepared({ A: {}, B: {} });
    const applyEffects = async () => {
      throw new Error('no effect');
    };
    const mixing = mix([{ ...track('A'), applyEffects }, track('B')], window, 4000);
    await expect(mixing).rejects.toThrow('no effect');
    expect(log).toEqual(['render A']);
  });
});

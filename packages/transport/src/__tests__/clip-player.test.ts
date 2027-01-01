import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ClipPlayer } from '../audio/clip-player';
import { DEFAULT_FADE_TYPE } from '@waveform-playlist/core';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { TrackNode } from '../audio/track-node';
import { TempoMap } from '@waveform-playlist/core';
import type { Tick } from '../types';

// At 120 BPM, 960 PPQN, 48kHz:
// 0.5s = 960 ticks  = 24000 samples
// 1.0s = 1920 ticks = 48000 samples
// 1.2s = 2304 ticks = 57600 samples
// 0.2s =  384 ticks =  9600 samples
// 0.7s = 1344 ticks = 33600 samples
// 2.0s = 3840 ticks = 96000 samples

/** The cases count in samples at 48 kHz; a clip holds seconds. */
interface ClipCase extends Partial<AudioClip> {
  startSample?: number;
  durationSamples?: number;
  offsetSamples?: number;
}

function makeClip(overrides: ClipCase = {}): AudioClip {
  const { startSample = 0, durationSamples = 48000, offsetSamples = 0, ...rest } = overrides;
  return {
    id: 'clip-1',
    start: startSample / 48000,
    duration: durationSamples / 48000,
    offset: offsetSamples / 48000,
    sourceDuration: 2,
    gain: 1,
    audioBuffer: {
      duration: 2,
      length: 96000,
      sampleRate: 48000,
      numberOfChannels: 2,
      getChannelData: vi.fn(),
      copyFromChannel: vi.fn(),
      copyToChannel: vi.fn(),
    } as unknown as AudioBuffer,
    ...rest,
  };
}

function makeTrack(clips: AudioClip[], overrides: Partial<ClipTrack> = {}): ClipTrack {
  return {
    id: 'track-1',
    kind: 'audio',
    name: 'Track 1',
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
    ...overrides,
  };
}

function createMockSource() {
  return {
    buffer: null as AudioBuffer | null,
    connect: vi.fn(),
    disconnect: vi.fn(),
    start: vi.fn(),
    stop: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  };
}

function createMockGainNode() {
  return {
    gain: {
      value: 1,
      linearRampToValueAtTime: vi.fn(),
      exponentialRampToValueAtTime: vi.fn(),
      setValueCurveAtTime: vi.fn(),
      setValueAtTime: vi.fn(),
      cancelScheduledValues: vi.fn(),
    },
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function createMockAudioContext(sampleRate = 48000) {
  return {
    sampleRate,
    currentTime: 0,
    createBufferSource: vi.fn(() => createMockSource()),
    createGain: vi.fn(() => createMockGainNode()),
  } as unknown as AudioContext;
}

function createMockTrackNode(id: string): TrackNode {
  const inputNode = createMockGainNode();
  return {
    id,
    input: inputNode,
  } as unknown as TrackNode;
}

describe('ClipPlayer', () => {
  let ctx: AudioContext;
  let tempoMap: TempoMap;

  beforeEach(() => {
    ctx = createMockAudioContext();
    // 120 BPM, 960 PPQN
    tempoMap = new TempoMap(960, 120);
  });

  it('generate returns events for clips overlapping the time window', () => {
    const clip = makeClip({ startSample: 0, durationSamples: 48000 }); // 0-1s
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Window [0, 960 ticks) = [0, 0.5s)
    const events = player.generate(0 as Tick, 960 as Tick);
    expect(events.length).toBe(1);
    expect(events[0].tick).toBe(0);
    expect(events[0].duration).toBe(1);
  });

  it('generate skips clips with a duration of 0', () => {
    const clip = makeClip({ durationSamples: 0 });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    const events = player.generate(0 as Tick, 1920 as Tick);
    expect(events.length).toBe(0);
  });

  it('generate skips clips with no audioBuffer (peaks-first)', () => {
    const clip = makeClip({ audioBuffer: undefined });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    const events = player.generate(0 as Tick, 1920 as Tick);
    expect(events.length).toBe(0);
  });

  it("a MIDI clip's buffer is never played (#1096)", () => {
    // Only plain JavaScript can hand the transport such a clip.
    const clip = { ...makeClip({ durationSamples: 96000 }), midiNotes: [] };
    const track = makeTrack([clip as unknown as AudioClip], { kind: 'midi' });
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', createMockTrackNode('track-1')]]));

    expect(player.generate(0 as Tick, 1920 as Tick)).toEqual([]);
    player.onPositionJump(960 as Tick);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();
  });

  it('generate returns [] for empty tracks', () => {
    const track = makeTrack([]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    const events = player.generate(0 as Tick, 1920 as Tick);
    expect(events.length).toBe(0);
  });

  it('consume calls source.start with correct arguments (seconds)', () => {
    const clip = makeClip({ startSample: 0, durationSamples: 48000, offsetSamples: 0 });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Window [0, 384 ticks) = [0, 0.2s)
    const events = player.generate(0 as Tick, 384 as Tick);
    expect(events.length).toBe(1);

    player.consume(events[0]);
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    expect(source.start).toHaveBeenCalledTimes(1);
    // start(when, offset, duration) — all in seconds
    const [when, offset, duration] = source.start.mock.calls[0];
    expect(when).toBeCloseTo(0);
    expect(offset).toBeCloseTo(0); // offsetSamples=0 → 0s
    expect(duration).toBeCloseTo(1); // durationSamples=48000 → 1s at 48kHz
  });

  it('silence stops all active sources', () => {
    const clip = makeClip();
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Window [0, 384 ticks) = [0, 0.2s)
    const events = player.generate(0 as Tick, 384 as Tick);
    player.consume(events[0]);

    player.silence();
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    expect(source.stop).toHaveBeenCalledTimes(1);
  });

  it('onPositionJump stops active sources and reschedules mid-clip', () => {
    // Clip spans 0-2s, jump to tick 960 (0.5s)
    const clip = makeClip({
      startSample: 0,
      durationSamples: 96000, // 2s
      offsetSamples: 0,
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // First consume an event
    const events = player.generate(0 as Tick, 384 as Tick);
    player.consume(events[0]);

    // Jump to mid-clip (tick 960 = 0.5s)
    player.onPositionJump(960 as Tick);
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    expect(source.stop).toHaveBeenCalledTimes(1);

    // A new source should be created for mid-clip playback
    expect((ctx.createBufferSource as any).mock.results.length).toBeGreaterThan(1);
  });

  it('a clip that is late starts as far in, its fade with it, and one that is over not at all', () => {
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    const clip = makeClip({ fadeIn: { duration: 0.5, type: 'linear' } });
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('t')]]));
    const [event] = player.generate(0 as Tick, 384 as Tick);
    const now = (seconds: number) => ((ctx as { currentTime: number }).currentTime = seconds);

    now(0.25);
    player.consume(event);
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    expect(source.start.mock.calls[0].slice(0, 2)).toEqual([0.25, event.offset + 0.25]);
    const { gain } = (ctx.createGain as any).mock.results[0].value;
    expect(gain.setValueAtTime).toHaveBeenCalledWith(0.5, 0.25); // half way up

    now(event.duration + 0.1);
    player.consume(event);
    expect(ctx.createBufferSource).toHaveBeenCalledTimes(1);
  });

  it('starts anew from a position, and setTracks() stops a track that is gone', () => {
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    const other = { ...makeTrack([makeClip({ id: 'other' })]), id: 'track-2' };
    const nodes = new Map([
      ['track-1', createMockTrackNode('a')],
      ['track-2', createMockTrackNode('b')],
    ]);
    player.setTracks([makeTrack([makeClip()]), other], nodes);
    for (const event of player.generate(0 as Tick, 384 as Tick)) player.consume(event);
    const sources = () => (ctx.createBufferSource as any).mock.results.map((r: any) => r.value);
    expect(sources()).toHaveLength(2);

    player.startFrom(0 as Tick, 384 as Tick);
    expect(sources()).toHaveLength(4);
    expect(sources()[0].stop).toHaveBeenCalled();
    expect(sources()[1].stop).toHaveBeenCalled();

    player.setTracks([makeTrack([makeClip()])], nodes);
    expect(sources()[2].stop).not.toHaveBeenCalled();
    expect(sources()[3].stop).toHaveBeenCalled();
  });

  describe('what a jump stops', () => {
    function playing(count = 1) {
      let shift = 0;
      const player = new ClipPlayer(ctx, tempoMap, (t) => t + shift);
      const clips = Array.from({ length: count }, (_, i) => makeClip({ id: 'clip-' + i }));
      player.setTracks([makeTrack(clips)], new Map([['track-1', createMockTrackNode('t')]]));
      for (const event of player.generate(0 as Tick, 384 as Tick)) player.consume(event);
      const sources = (ctx.createBufferSource as any).mock.results.map((r: any) => r.value);
      const jumpAt = (audioTime: number) => {
        shift = audioTime - 5; // to 5 s, where there is no clip
        player.onPositionJump(9600 as Tick);
      };
      return { player, sources, jumpAt };
    }

    it('stops at the earliest time it was told', () => {
      const { sources, jumpAt } = playing();
      jumpAt(0.5);
      jumpAt(0.7);
      expect(sources[0].stop.mock.calls).toEqual([[0.5]]);
      jumpAt(0.3);
      expect(sources[0].stop.mock.calls).toEqual([[0.5], [expect.closeTo(0.3, 9)]]);
    });

    it('stops now for a time before the context began', () => {
      const { sources, jumpAt } = playing();
      jumpAt(-1);
      expect(sources[0].stop.mock.calls).toEqual([[0]]);
    });

    it('warns of a source that refuses, and stops the others', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const { sources, jumpAt } = playing(2);
      sources[0].stop.mockImplementation(() => {
        throw new Error('refused');
      });
      jumpAt(0.5);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(sources[1].stop.mock.calls).toEqual([[0.5]]);
      warn.mockRestore();
    });

    it('does not count a source that the browser would not start', () => {
      const player = new ClipPlayer(ctx, tempoMap, (t) => t);
      player.setTracks([makeTrack([makeClip()])], new Map([['track-1', createMockTrackNode('t')]]));
      const source = createMockSource();
      source.start.mockImplementation(() => {
        throw new RangeError('refused');
      });
      (ctx.createBufferSource as any).mockReturnValueOnce(source);
      expect(() => player.consume(player.generate(0 as Tick, 384 as Tick)[0])).toThrow('refused');
      player.onPositionJump(9600 as Tick);
      expect(source.stop).not.toHaveBeenCalled();
    });
  });

  it('does not generate events for clips that end before the window', () => {
    const clip = makeClip({
      startSample: 0,
      durationSamples: 24000, // 0.5s clip
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Window [1920, 2304) ticks = [1.0s, 1.2s) — after clip ends at 0.5s
    const events = player.generate(1920 as Tick, 2304 as Tick);
    expect(events.length).toBe(0);
  });

  it('a jump to the end of a clip starts nothing; a jump just before it starts the rest', () => {
    // 0.1 + 0.2 is not 0.3 in doubles: the end is compared on the clip-time grid.
    const clip = { ...makeClip(), start: 0.1, duration: 0.2, startBeat: undefined };
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    player.onPositionJump(tempoMap.secondsToTicks(0.3) as Tick);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();

    player.onPositionJump(tempoMap.secondsToTicks(0.25) as Tick);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    const [, offset, duration] = source.start.mock.calls[0];
    expect(offset).toBeCloseTo(0.15, 9);
    expect(duration).toBeCloseTo(0.05, 9);
  });

  it('a clip whose tick is before the jump and whose start is just after it plays from its beginning', () => {
    // The tick is the authority for "has started"; `start` is its cache and can lag a rounding.
    const clip = { ...makeClip(), start: 0.5 + 1e-7, duration: 1, startBeat: 959 / 960 };
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    player.onPositionJump(960 as Tick); // 0.5s
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    const [, offset, duration] = source.start.mock.calls[0];
    expect(offset).toBe(0);
    expect(duration).toBe(1);
  });

  it('an event carries the clip times in seconds', () => {
    const clip = { ...makeClip(), start: 1 / 3, duration: 2 / 3, offset: 0.125 };
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    const [event] = player.generate(0 as Tick, 1920 as Tick);
    expect(event).toMatchObject({ start: 1 / 3, duration: 2 / 3, offset: 0.125 });
  });

  it('does not re-generate for clips already playing (start before window)', () => {
    const clip = makeClip({
      startSample: 0,
      durationSamples: 96000, // 2s clip starting at 0
      offsetSamples: 0,
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Window [960, 1344) ticks = [0.5s, 0.7s) — clip started at 0, already scheduled
    const events = player.generate(960 as Tick, 1344 as Tick);
    expect(events.length).toBe(0);
  });

  it('onPositionJump does not schedule clips starting exactly at the jump position', () => {
    // Clip starts at 0.5s (24000 samples), jump to exactly 0.5s (tick 960)
    // onPositionJump uses strict < so clips starting AT the position are
    // left for generate() — prevents double-scheduling.
    const clip = makeClip({
      startSample: 24000,
      durationSamples: 48000, // 1s clip
      offsetSamples: 0,
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Jump to exactly where the clip starts (tick 960 = sample 24000)
    player.onPositionJump(960 as Tick);
    // No source should be created — the clip starts AT the position, not before
    expect((ctx.createBufferSource as any).mock.results.length).toBe(0);
  });

  // --- Tick-based scheduling ---

  it('generate uses startBeat for matching when present', () => {
    // Clip at tick 960 (0.5s)
    const clip = makeClip({ startSample: 24000, startBeat: 1, durationSamples: 48000 });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Window [0, 480) — before clip, should not match
    expect(player.generate(0 as Tick, 480 as Tick)).toHaveLength(0);

    // Window [480, 1440) — clip at tick 960 should match
    const events = player.generate(480 as Tick, 1440 as Tick);
    expect(events).toHaveLength(1);
    expect(events[0].tick).toBe(960);
  });

  it('generate takes the tick of a clip without a startBeat from its start', () => {
    // 0.5 s at 120 bpm and 960 ppqn is tick 960.
    const clip = { ...makeClip({ startSample: 24000 }), startBeat: undefined };
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    expect(player.generate(0 as Tick, 960 as Tick)).toHaveLength(0);
    const events = player.generate(960 as Tick, 1920 as Tick);
    expect(events).toHaveLength(1);
    expect(events[0].tick).toBe(960);
  });

  it('generate uses startBeat directly for event.tick', () => {
    const clip = makeClip({ startSample: 24000, startBeat: 1, durationSamples: 48000 });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    const events = player.generate(0 as Tick, 1920 as Tick);
    // event.tick should come from clip.startBeat, not derived from samples
    expect(events[0].tick).toBe(960);
  });

  it('a clip between two ticks is found at the nearest whole one, as a loop end there is', () => {
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    const idsFrom = (startBeat: number, from: number, to: number) => {
      const clip = makeClip({ start: startBeat / 2, startBeat });
      player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));
      return player.generate(from as Tick, to as Tick).map(({ tick }) => tick);
    };
    // 960.6: a loop that ends where it begins ends at 961, and does not hold it.
    expect(idsFrom(960.6 / 960, 0, 961)).toEqual([]);
    expect(idsFrom(960.6 / 960, 961, 1200)[0]).toBeCloseTo(960.6, 2);
    expect(idsFrom(960.4 / 960, 0, 960)).toEqual([]);
    expect(idsFrom(960.4 / 960, 960, 1200)).toHaveLength(1);
  });

  it('a clip between two ticks is dropped by the tick `generate` finds it at', () => {
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    const startBeat = 960.6 / 960;
    const clip = makeClip({ start: startBeat / 2, startBeat });
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));
    player.generate(0 as Tick, 1200 as Tick).forEach((event) => player.consume(event));
    const source = vi.mocked(ctx.createBufferSource).mock.results[0].value;
    player.dropFrom(962 as Tick);
    expect(source.stop).not.toHaveBeenCalled();
    // The cursor back at its start: it is found again from there, so it must not play on.
    player.dropFrom(961 as Tick);
    expect(source.stop).toHaveBeenCalled();
    expect(player.generate(961 as Tick, 1200 as Tick)).toHaveLength(1);
  });

  it('a jump to the tick a clip begins at leaves the clip to `generate`', () => {
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    const startBeat = 960.6 / 960;
    const clip = makeClip({ start: startBeat / 2, startBeat });
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));
    player.onPositionJump(961 as Tick);
    expect(ctx.createBufferSource).not.toHaveBeenCalled();
    player.onPositionJump(962 as Tick);
    expect(ctx.createBufferSource).toHaveBeenCalledTimes(1);
  });

  it('onPositionJump detects mid-clip using startBeat', () => {
    const clip = makeClip({
      startSample: 0,
      startBeat: 0,
      durationSamples: 96000, // 2s
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Jump to tick 960 — clip starts at tick 0, should create mid-clip source
    player.onPositionJump(960 as Tick);
    expect((ctx.createBufferSource as any).mock.results.length).toBe(1);
  });

  it('onPositionJump skips clips starting at or after jump tick', () => {
    const clip = makeClip({
      startSample: 24000,
      startBeat: 1,
      durationSamples: 48000,
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // Jump to tick 960 — clip starts AT this tick, should not create mid-clip
    player.onPositionJump(960 as Tick);
    expect((ctx.createBufferSource as any).mock.results.length).toBe(0);
  });

  it('mid-clip playback is handled by onPositionJump, not generate', () => {
    const clip = makeClip({
      startSample: 0,
      durationSamples: 96000, // 2s
      offsetSamples: 0,
    });
    const track = makeTrack([clip]);
    const trackNode = createMockTrackNode('track-1');
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([track], new Map([['track-1', trackNode]]));

    // onPositionJump at tick 960 = 0.5s
    player.onPositionJump(960 as Tick);
    // A source should be created for mid-clip playback
    expect((ctx.createBufferSource as any).mock.results.length).toBe(1);
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    const [_when, offset, duration] = source.start.mock.calls[0];
    // offset = 0.5s into clip (offsetSamples=0, then 0.5s into clip)
    expect(offset).toBeCloseTo(0.5);
    // duration = remaining 1.5s of 2s clip
    expect(duration).toBeCloseTo(1.5);
  });
});

// ---------------------------------------------------------------------------
// A clip's times are seconds, so the buffer's rate and the timeline's rate
// never meet: a 48 kHz buffer on a 44.1 kHz timeline starts and lasts what
// the clip says. (With sample counts, a 48 kHz Opus on a 44.1 kHz timeline
// once started trimmed clips ~8.8% too deep.)
// ---------------------------------------------------------------------------
describe('ClipPlayer sample-rate domains', () => {
  function make441Setup() {
    const ctx = createMockAudioContext(44100);
    const tempoMap = new TempoMap(960, 120);
    return { ctx, tempoMap };
  }

  function make48kBufferClip(overrides: ClipCase = {}): AudioClip {
    return makeClip({
      audioBuffer: {
        duration: 2,
        length: 96000,
        sampleRate: 48000,
        numberOfChannels: 2,
        getChannelData: vi.fn(),
        copyFromChannel: vi.fn(),
        copyToChannel: vi.fn(),
      } as unknown as AudioBuffer,
      ...overrides,
    });
  }

  it('consume starts a 48 kHz buffer on a 44.1 kHz timeline at the clip offset and for its duration', () => {
    const { ctx, tempoMap } = make441Setup();
    // 1s trim offset and 1s duration, played on a 44.1 kHz timeline.
    const clip = make48kBufferClip({
      startSample: 0,
      offsetSamples: 48000,
      durationSamples: 48000,
    });
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    const events = player.generate(0 as Tick, 960 as Tick);
    expect(events.length).toBe(1);
    player.consume(events[0]);

    const source = (ctx.createBufferSource as any).mock.results[0].value;
    const [, offset, duration] = source.start.mock.calls[0];
    expect(offset).toBeCloseTo(1.0, 9);
    expect(duration).toBeCloseTo(1.0, 9);
  });

  it('onPositionJump on a 44.1 kHz timeline starts a 48 kHz buffer at the elapsed seconds', () => {
    const { ctx, tempoMap } = make441Setup();
    // Clip at timeline 0, 2s of 48 kHz audio (96000 buffer samples).
    const clip = make48kBufferClip({
      startSample: 0,
      offsetSamples: 0,
      durationSamples: 96000,
    });
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    // Jump to 1.0s = 1920 ticks at 120 BPM.
    player.onPositionJump(1920 as Tick);

    const source = (ctx.createBufferSource as any).mock.results[0].value;
    const [, offset, duration] = source.start.mock.calls[0];
    // 1s into the clip, and 1s remains of the 2s clip.
    expect(offset).toBeCloseTo(1.0, 4);
    expect(duration).toBeCloseTo(1.0, 4);
  });

  it('treats Fade.duration as seconds, matching the Tone adapter convention', () => {
    const ctx = createMockAudioContext();
    const tempoMap = new TempoMap(960, 120);
    const clip = makeClip({
      startSample: 0,
      durationSamples: 48000,
      fadeIn: { duration: 0.25, type: 'linear' },
      fadeOut: { duration: 0.25, type: 'linear' },
    });
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    const events = player.generate(0 as Tick, 960 as Tick);
    player.consume(events[0]);

    const gainNode = (ctx.createGain as any).mock.results[0].value;
    // Fade-in ramps from 0 at `when` to gain at `when + 0.25` SECONDS.
    // The old code read 0.25 as samples: 0.25/48000 ≈ 5.2 microseconds.
    const rampCalls = gainNode.gain.linearRampToValueAtTime.mock.calls;
    expect(rampCalls.length).toBeGreaterThan(0);
    expect(rampCalls[0][1]).toBeCloseTo(0.25, 9);
  });
});

// ---------------------------------------------------------------------------
// #1049: a fade has a curve type, and it belongs to the clip. The native
// player ramped every fade linearly, dropped the fade-in on a start
// mid-clip, and moved the fade-out to wherever a loop end cut the source.
// ---------------------------------------------------------------------------
describe('ClipPlayer fades', () => {
  function setup(clip: AudioClip) {
    const ctx = createMockAudioContext();
    const tempoMap = new TempoMap(960, 120);
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gainParam = () => (ctx.createGain as any).mock.results[0].value.gain;
    return { player, gainParam };
  }

  it('plays an sCurve fade-in and a logarithmic fade-out as those curves', () => {
    const { player, gainParam } = setup(
      makeClip({
        durationSamples: 96000, // 2s
        gain: 0.5,
        fadeIn: { duration: 0.5, type: 'sCurve' },
        fadeOut: { duration: 0.25, type: 'logarithmic' },
      })
    );
    player.consume(player.generate(0 as Tick, 960 as Tick)[0]);

    const gain = gainParam();
    expect(gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    const [fadeIn, fadeOut] = gain.setValueCurveAtTime.mock.calls;
    expect(fadeIn[1]).toBe(0);
    expect(fadeIn[2]).toBeCloseTo(0.5, 9);
    // A quarter of the way through an sCurve: about 0.146 of the gain, where a line is 0.25.
    const inCurve: Float32Array = fadeIn[0];
    expect(inCurve[Math.floor(inCurve.length / 4)]).toBeCloseTo(0.5 * 0.1464, 3);
    expect(fadeOut[1]).toBeCloseTo(1.75, 9);
    expect(fadeOut[2]).toBeCloseTo(0.25, 9);
    // A quarter of the way through a logarithmic fade-out the gain is still about 0.89.
    const outCurve: Float32Array = fadeOut[0];
    expect(outCurve[Math.floor(outCurve.length / 4)]).toBeCloseTo(0.5 * 0.891, 2);
  });

  it('plays an exponential fade with an exponential ramp', () => {
    const { player, gainParam } = setup(
      makeClip({ fadeIn: { duration: 0.5, type: 'exponential' } })
    );
    player.consume(player.generate(0 as Tick, 960 as Tick)[0]);

    const gain = gainParam();
    expect(gain.linearRampToValueAtTime).not.toHaveBeenCalled();
    expect(gain.exponentialRampToValueAtTime).toHaveBeenCalledWith(1, 0.5);
  });

  it('a start inside the fade-in continues the fade instead of jumping to full gain', () => {
    const { player, gainParam } = setup(
      makeClip({ durationSamples: 96000, gain: 0.8, fadeIn: { duration: 1, type: 'linear' } })
    );
    // 0.25s = 480 ticks at 120 BPM: a quarter of the way through the fade-in.
    player.onPositionJump(480 as Tick);

    const gain = gainParam();
    const [value, time] = gain.setValueAtTime.mock.calls[0];
    expect(value).toBeCloseTo(0.2, 6);
    expect(time).toBeCloseTo(0.25, 9);
    const [rampTo, rampEnd] = gain.linearRampToValueAtTime.mock.calls[0];
    expect(rampTo).toBe(0.8);
    expect(rampEnd).toBeCloseTo(1, 9);
  });

  it('an untyped fade plays the default curve (DEFAULT_FADE_TYPE), also from a start inside it', () => {
    const calls = (fadeIn: AudioClip['fadeIn']) => {
      const { player, gainParam } = setup(
        makeClip({ durationSamples: 96000, gain: 0.8, fadeIn, fadeOut: { duration: 0.5 } })
      );
      player.onPositionJump(480 as Tick);
      return gainParam().setValueCurveAtTime.mock.calls;
    };
    const untyped = calls({ duration: 1 });
    expect(untyped.length).toBe(2);
    expect(untyped).toEqual(calls({ duration: 1, type: DEFAULT_FADE_TYPE }));
  });

  it('a start mid-clip keeps the fade-out at the end of the clip', () => {
    const { player, gainParam } = setup(
      makeClip({
        durationSamples: 96000,
        fadeIn: { duration: 0.5, type: 'linear' },
        fadeOut: { duration: 0.5, type: 'linear' },
      })
    );
    player.onPositionJump(1920 as Tick); // 1s into the 2s clip

    const gain = gainParam();
    expect(gain.setValueAtTime.mock.calls).toEqual([
      [1, 1],
      [1, 1.5],
    ]);
    expect(gain.linearRampToValueAtTime.mock.calls).toEqual([[0, 2]]);
  });

  // Fade lengths and the elapsed part are TIMELINE samples; the clip's
  // lengths are BUFFER samples. Only two different rates can tell them apart.
  describe('a 48 kHz buffer on a 44.1 kHz timeline', () => {
    function setup441(clip: ClipCase) {
      const ctx = createMockAudioContext(44100);
      const tempoMap = new TempoMap(960, 120);
      const player = new ClipPlayer(ctx, tempoMap, (t) => t);
      const full = makeClip({
        startSample: 0,
        durationSamples: 96000, // 2s of 48 kHz audio
        ...clip,
      });
      player.setTracks([makeTrack([full])], new Map([['track-1', createMockTrackNode('t')]]));
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const gainParam = () => (ctx.createGain as any).mock.results[0].value.gain;
      return { player, gainParam };
    }

    it('a jump into an sCurve fade-in plays the rest of that curve, in seconds', () => {
      const { player, gainParam } = setup441({ fadeIn: { duration: 1, type: 'sCurve' } });
      player.onPositionJump(480 as Tick); // 0.25s

      const gain = gainParam();
      expect(gain.linearRampToValueAtTime).not.toHaveBeenCalled();
      const [curve, time, duration] = gain.setValueCurveAtTime.mock.calls[0];
      expect(time).toBeCloseTo(0.25, 9);
      expect(duration).toBeCloseTo(0.75, 4);
      expect(curve[0]).toBeCloseTo(0.1464, 3);
    });

    it('a jump before a logarithmic fade-out keeps it at the end of the 2s clip', () => {
      const { player, gainParam } = setup441({ fadeOut: { duration: 0.5, type: 'logarithmic' } });
      player.onPositionJump(960 as Tick); // 0.5s

      const [curve, time, duration] = gainParam().setValueCurveAtTime.mock.calls[0];
      expect(time).toBeCloseTo(1.5, 4);
      expect(duration).toBeCloseTo(0.5, 9);
      expect(curve[0]).toBeCloseTo(1, 3);
    });

    it('from the clip start: fades in seconds, the fade-out at the end of the 2s clip', () => {
      const { player, gainParam } = setup441({
        fadeIn: { duration: 0.5, type: 'linear' },
        fadeOut: { duration: 0.5, type: 'linear' },
      });
      player.consume(player.generate(0 as Tick, 960 as Tick)[0]);

      const gain = gainParam();
      expect(gain.linearRampToValueAtTime.mock.calls[0][1]).toBeCloseTo(0.5, 9);
      expect(gain.linearRampToValueAtTime.mock.calls[1][1]).toBeCloseTo(2, 9);
    });
  });

  it('an event with an elapsed part and no clip length: the clip is the elapsed part plus the source', () => {
    const clip = makeClip({ durationSamples: 96000 });
    const { player, gainParam } = setup(clip);
    player.consume({
      trackId: 'track-1',
      clipId: clip.id,
      audioBuffer: clip.audioBuffer as AudioBuffer,
      tick: 1920 as Tick, // 1s
      start: 1,
      offset: 1,
      duration: 1, // 1s remains
      gain: 1,
      fadeInDuration: 0,
      fadeOutDuration: 0.5,
      fadeOutType: 'linear',
      clipElapsed: 1,
    });

    // A 2s clip: the fade-out runs from 1.5s to 2s of it, 0.5s after this start.
    expect(gainParam().linearRampToValueAtTime.mock.calls).toEqual([[0, 2]]);
    expect(gainParam().setValueAtTime.mock.calls).toContainEqual([1, 1.5]);
  });

  it('a start already past begins the envelope at the current time, where the source starts', () => {
    const clip = makeClip({ durationSamples: 96000, fadeIn: { duration: 1, type: 'sCurve' } });
    const ctx = createMockAudioContext();
    (ctx as { currentTime: number }).currentTime = 0.2502;
    const tempoMap = new TempoMap(960, 120);
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));
    player.onPositionJump(480 as Tick); // 0.25s, 0.2 ms ago

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const gain = (ctx.createGain as any).mock.results[0].value.gain;
    expect(gain.setValueCurveAtTime.mock.calls[0][1]).toBe(0.2502);
  });

  it('a fade the browser refuses does not stop the clip: it plays at its gain, with a warning', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const clip = makeClip({ gain: 0.7, fadeIn: { duration: 0.5, type: 'sCurve' } });
    const ctx = createMockAudioContext();
    const gainNode = createMockGainNode();
    gainNode.gain.setValueCurveAtTime.mockImplementation(() => {
      throw new DOMException('overlaps', 'NotSupportedError');
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (ctx.createGain as any).mockReturnValue(gainNode);
    const tempoMap = new TempoMap(960, 120);
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    expect(() => player.consume(player.generate(0 as Tick, 960 as Tick)[0])).not.toThrow();

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const source = (ctx.createBufferSource as any).mock.results[0].value;
    expect(source.start).toHaveBeenCalled();
    // Tried twice, the param cleared before each try and after the last.
    expect(gainNode.gain.setValueCurveAtTime).toHaveBeenCalledTimes(2);
    expect(gainNode.gain.cancelScheduledValues.mock.calls).toEqual([[0], [0], [0]]);
    expect(gainNode.gain.value).toBe(0.7);
    expect(warn.mock.calls[0][0]).toMatch(/could not schedule the fades of clipId "clip-1"/);
    warn.mockRestore();
  });

  it('a fade refused once is scheduled again from a clean param, with the current time read again', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const clip = makeClip({ durationSamples: 96000, fadeIn: { duration: 0.5, type: 'sCurve' } });
    const ctx = createMockAudioContext();
    (ctx as { currentTime: number }).currentTime = 0.001;
    const gainNode = createMockGainNode();
    gainNode.gain.setValueCurveAtTime.mockImplementationOnce(() => {
      // The context's clock has moved on by the time the browser refuses.
      (ctx as { currentTime: number }).currentTime = 0.004;
      throw new DOMException('overlaps', 'NotSupportedError');
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (ctx.createGain as any).mockReturnValue(gainNode);
    const tempoMap = new TempoMap(960, 120);
    const player = new ClipPlayer(ctx, tempoMap, (t) => t);
    player.setTracks([makeTrack([clip])], new Map([['track-1', createMockTrackNode('track-1')]]));

    player.consume(player.generate(0 as Tick, 960 as Tick)[0]);

    const curveTimes = gainNode.gain.setValueCurveAtTime.mock.calls.map((call) => call[1]);
    expect(curveTimes).toEqual([0.001, 0.004]);
    // Cleared before each of the two tries.
    expect(gainNode.gain.cancelScheduledValues.mock.calls).toEqual([[0], [0]]);
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});

import { describe, it, expect, vi, beforeEach, afterEach, type Mock } from 'vitest';
import { Transport } from '../transport';
import { DEFAULT_TIMER_INTERVAL_MS } from '../core/timer';
import type { ClipTrack, AudioClip } from '@waveform-playlist/core';
import type { Tick, Sample, SchedulerListenerError } from '../types';

// How far ahead a play starts is the subject of start-lead.test.ts: here it starts now.
vi.mock('../core/start-lead', () => ({ startLead: () => 0 }));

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
  // A ramp is over at once: `value` is where it ends.
  const gain = {
    value: 1,
    linearRampToValueAtTime: vi.fn((value: number) => {
      gain.value = value;
    }),
    setValueAtTime: vi.fn(),
    cancelScheduledValues: vi.fn(),
  };
  return {
    gain,
    connect: vi.fn(),
    disconnect: vi.fn(),
  };
}

function mockAudioContext(currentTime = 0): AudioContext {
  return {
    sampleRate: 48000,
    currentTime,
    state: 'running',
    destination: { connect: vi.fn(), disconnect: vi.fn() },
    createGain: vi.fn(() => createMockGainNode()),
    createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createBufferSource: vi.fn(() => createMockSource()),
    resume: vi.fn(() => Promise.resolve()),
  } as unknown as AudioContext;
}

function makeClip(overrides: Partial<AudioClip> = {}): AudioClip {
  return {
    id: 'clip-1',
    start: 0,
    duration: 1,
    offset: 0,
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
    ...overrides,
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

describe('Transport', () => {
  // No Worker in Node → the Timer takes its setTimeout fallback; fake timers
  // drive it. One advance of DEFAULT_TIMER_INTERVAL_MS = one scheduler tick.
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('makes the default click for a frequency that cannot be played, with a warning, and is built', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const ctx = mockAudioContext();
    for (const bad of [0, -1, NaN, Infinity]) {
      expect(
        () => new Transport(ctx, { accentFrequency: bad, normalFrequency: bad })
      ).not.toThrow();
    }
    const messages = warn.mock.calls.map((call) => String(call[0]));
    expect(
      messages.filter((m) =>
        /^\[waveform-playlist\] Transport: options\.accentFrequency must be a finite number above 0 \(Hz\), got .* — 1000 Hz is used$/.test(
          m
        )
      )
    ).toHaveLength(4);
    expect(
      messages.filter((m) => /Transport: options\.normalFrequency .* — 800 Hz is used$/.test(m))
    ).toHaveLength(4);
    // null and undefined are not given: the defaults, no warning.
    warn.mockClear();
    new Transport(ctx, { accentFrequency: null as never, normalFrequency: undefined });
    expect(warn.mock.calls.filter((call) => /Frequency/.test(String(call[0])))).toHaveLength(0);
    warn.mockRestore();
  });

  it('refuses a tempo or a meter option that breaks the rules, with its own message', () => {
    const ctx = mockAudioContext();
    expect(() => new Transport(ctx, { tempo: NaN })).toThrow(
      /^\[waveform-playlist\] Transport: options.tempo: bpm must be a number from 1 to 1000/
    );
    expect(() => new Transport(ctx, { denominator: 6 })).toThrow(
      /^\[waveform-playlist\] Transport: denominator must be a power of 2/
    );
    expect(() => new Transport(ctx, { numerator: 1.5 })).toThrow(
      /^\[waveform-playlist\] Transport: numerator must be a whole number/
    );
    for (const ppqn of [0, 2 ** 53]) {
      expect(() => new Transport(ctx, { ppqn })).toThrow(
        /^\[waveform-playlist\] Transport: ppqn must be a whole number from 1 to 2\^53 - 1/
      );
    }
    // The ppqn is named before another bad option.
    expect(() => new Transport(ctx, { ppqn: 0, tempo: 0 })).toThrow(
      /^\[waveform-playlist\] Transport: ppqn must be/
    );
    expect(() => new Transport(ctx, { ppqn: 4, denominator: 32 })).toThrow(
      /^\[waveform-playlist\] Transport: a beat at ppqn 4/
    );
  });

  it('starts in stopped state', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    expect(transport.isPlaying()).toBe(false);
    expect(transport.getCurrentTime()).toBe(0);
  });

  it('play starts the transport', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.play();
    expect(transport.isPlaying()).toBe(true);
  });

  it('pause preserves position', () => {
    const ctx = mockAudioContext(10);
    const transport = new Transport(ctx);
    transport.play();
    (ctx as any).currentTime = 12;
    transport.pause();
    expect(transport.isPlaying()).toBe(false);
    expect(transport.getCurrentTime()).toBeCloseTo(2);
  });

  it('play after pause re-schedules mid-clip sources', () => {
    const ctx = mockAudioContext(10);
    const transport = new Transport(ctx);
    const clip = makeClip({
      start: 0,
      duration: 2, // 2s clip
    });
    const track = makeTrack([clip]);
    transport.setTracks([track]);

    transport.play();
    (ctx as any).currentTime = 11; // 1s into playback
    transport.pause();
    // After pause, all sources are silenced

    (ctx as any).currentTime = 12;
    transport.play(); // resume

    // Should have created a mid-clip source via onPositionJump
    // (clip started at 0, current time is 1s, so mid-clip at offset 1s)
    const sourceCount = (ctx.createBufferSource as any).mock.results.length;
    expect(sourceCount).toBeGreaterThanOrEqual(1);
  });

  it('stop resets position to 0', () => {
    const ctx = mockAudioContext(10);
    const transport = new Transport(ctx);
    transport.play();
    (ctx as any).currentTime = 12;
    transport.stop();
    expect(transport.isPlaying()).toBe(false);
    expect(transport.getCurrentTime()).toBe(0);
  });

  it('seek during playback updates position', () => {
    const ctx = mockAudioContext(10);
    const transport = new Transport(ctx);
    transport.play();
    transport.seek(5);
    (ctx as any).currentTime = 12;
    expect(transport.getCurrentTime()).toBeCloseTo(7); // 5 + 2
  });

  it('seek while stopped sets position', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.seek(3);
    expect(transport.getCurrentTime()).toBe(3);
  });

  it('setTracks creates track nodes', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const track = makeTrack([makeClip()]);
    transport.setTracks([track]);
    // Should create gain + panner + gain (mute) per track + 1 master gain
    // 2 gains per track + 1 master = 3
    expect((ctx.createGain as any).mock.calls.length).toBeGreaterThanOrEqual(3);
  });

  it('setTrackVolume updates volume', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const track = makeTrack([makeClip()]);
    transport.setTracks([track]);
    // Should not throw
    transport.setTrackVolume('track-1', 0.5);
  });

  it('setTrackMute mutes track', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const track = makeTrack([makeClip()]);
    transport.setTracks([track]);
    transport.setTrackMute('track-1', true);
  });

  it('solo logic mutes non-soloed tracks', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const track1 = makeTrack([makeClip()], { id: 'track-1' });
    const track2 = makeTrack([makeClip({ id: 'clip-2' })], {
      id: 'track-2',
      name: 'Track 2',
    });
    transport.setTracks([track1, track2]);
    transport.setTrackSolo('track-1', true);
    // track-2 should be effectively muted (solo active, track-2 not soloed)
  });

  it('setLoopSeconds configures loop region', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setLoopSeconds(true, 1, 3);
    // Should not throw
  });

  it('setMasterVolume updates master gain', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setMasterVolume(0.5);
  });

  it('events: on/off for play/pause/stop', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onPlay = vi.fn();
    const onPause = vi.fn();
    const onStop = vi.fn();

    transport.on('play', onPlay);
    transport.on('pause', onPause);
    transport.on('stop', onStop);

    transport.play();
    expect(onPlay).toHaveBeenCalledTimes(1);

    transport.pause();
    expect(onPause).toHaveBeenCalledTimes(1);

    transport.play();
    transport.stop();
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it('off removes listener', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onPlay = vi.fn();
    transport.on('play', onPlay);
    transport.off('play', onPlay);
    transport.play();
    expect(onPlay).not.toHaveBeenCalled();
  });

  it("'ended' fires only when a bounded play reaches its end, right before 'stop'", () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const order: string[] = [];
    transport.on('ended', () => order.push('ended'));
    transport.on('stop', () => order.push('stop'));
    transport.play(0, 1);
    (ctx as any).currentTime = 1.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    // 'stop' first, so an 'ended' handler sees a stopped transport and may
    // restart it (loop-on-end); the engine's hook is deferred anyway.
    expect(order).toEqual(['stop', 'ended']);
    // Consumer stop: no 'ended'
    transport.play(0, 10);
    transport.stop();
    expect(order).toEqual(['stop', 'ended', 'stop']);
  });

  it("an 'ended' handler can restart playback (loop-on-end)", () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    let restarts = 0;
    transport.on('ended', () => {
      if (restarts++ === 0) transport.play(0, 1);
    });
    transport.play(0, 1);
    (ctx as any).currentTime = 1.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(restarts).toBe(1);
    expect(transport.isPlaying()).toBe(true);
    transport.stop();
  });

  it("'ended' never fires during a count-in and the bound survives the transition", () => {
    const ctx = mockAudioContext(10);
    const transport = new Transport(ctx);
    const click = {
      duration: 0.04,
      length: 1920,
      sampleRate: 48000,
      numberOfChannels: 1,
    } as AudioBuffer;
    transport.setMetronomeClickSounds(click, click);
    transport.setCountIn(true);
    transport.setCountInMode('always');
    const order: string[] = [];
    for (const name of ['ended', 'countInEnd', 'play', 'stop'] as const) {
      transport.on(name, () => order.push(name));
    }
    transport.play(0, 1); // the count-in bar (2 s) is longer than the 1 s bound
    (ctx as any).currentTime = 12.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(order).toEqual(['countInEnd', 'play']);
    (ctx as any).currentTime = 14; // 1.5 s into playback: past the 1 s bound
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(order).toEqual(['countInEnd', 'play', 'stop', 'ended']);
  });

  it('with a loop enabled, an endTime beyond loopEnd never ends and one inside it does', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const ended = vi.fn();
    transport.on('ended', ended);
    transport.setLoop(true, 0 as Tick, 1920 as Tick); // [0, 1 s)
    transport.play(0, 5);
    (ctx as any).currentTime = 2.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(ended).not.toHaveBeenCalled();
    expect(transport.isPlaying()).toBe(true);
    transport.stop();
    transport.play(0, 0.5); // the clock re-anchors at currentTime 2.5
    (ctx as any).currentTime = 3.1; // 0.6 s later: past the 0.5 s bound inside the loop
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  describe("'tick' event", () => {
    it('fires once per scheduler tick while playing, with the transport position', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      const onTick = vi.fn();
      transport.on('tick', onTick);
      transport.play(0);
      expect(onTick).not.toHaveBeenCalled();
      (ctx as any).currentTime = 0.5;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(onTick).toHaveBeenCalledTimes(1);
      expect(onTick).toHaveBeenCalledWith({ seconds: 0.5 });
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(onTick).toHaveBeenCalledTimes(2);
      transport.stop();
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS * 4);
      expect(onTick).toHaveBeenCalledTimes(2);
    });

    it('reports the position after a loop wrap as getCurrentTime() does', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      const seen: number[] = [];
      transport.on('tick', ({ seconds }) => seen.push(seconds));
      transport.setLoop(true, 0 as Tick, 1920 as Tick); // [0, 1 s) at 120 bpm
      transport.play(0);
      (ctx as any).currentTime = 0.9; // the 200 ms lookahead crosses loopEnd → wrap
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(seen.length).toBe(2);
      // The clock sits behind loopStart right after the wrap; the event must
      // not leak that.
      expect(seen[1]).toBe(transport.getCurrentTime());
      expect(seen[1]).toBeGreaterThanOrEqual(0);
      transport.stop();
    });

    it('does not fire during a count-in, and not on the tick that ends bounded playback', () => {
      const ctx = mockAudioContext(10);
      const transport = new Transport(ctx);
      const click = {
        duration: 0.04,
        length: 1920,
        sampleRate: 48000,
        numberOfChannels: 1,
      } as AudioBuffer;
      transport.setMetronomeClickSounds(click, click);
      transport.setCountIn(true);
      transport.setCountInMode('always');
      const order: string[] = [];
      for (const name of ['tick', 'countInEnd', 'ended'] as const) {
        transport.on(name, () => order.push(name));
      }
      transport.play(0, 1);
      (ctx as any).currentTime = 11; // mid count-in (the bar is 2 s)
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(order).toEqual([]);
      (ctx as any).currentTime = 12.5; // count-in over → playback
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(order).toEqual(['countInEnd']);
      (ctx as any).currentTime = 12.75;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(order).toEqual(['countInEnd', 'tick']);
      (ctx as any).currentTime = 14; // past the 1 s bound
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(order).toEqual(['countInEnd', 'tick', 'ended']);
    });
  });

  // A wrap is scheduled up to the lookahead before it is heard (#1286, #1326).
  describe('the position with a loop ahead of the playhead', () => {
    const LOOP_START = 3840 as Tick; // 2 s at 120 bpm
    const LOOP_END = 7680 as Tick; // 4 s

    it('is the real position for a play that started before the loop', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      const seen: number[] = [];
      transport.on('tick', ({ seconds }) => seen.push(seconds));
      transport.setLoop(true, LOOP_START, LOOP_END);
      transport.play(0.5);
      (ctx as any).currentTime = 0.5;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);

      expect(transport.getCurrentTime()).toBeCloseTo(1, 6);
      expect(transport.getCurrentFrame()).toBe(48000);
      expect(seen).toEqual([transport.getCurrentTime()]);
      transport.stop();
    });

    it('is in the pass that is heard until the wrap is, and moves with a seek back', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      transport.setLoop(true, LOOP_START, LOOP_END);
      transport.play(3.5);
      (ctx as any).currentTime = 0.4; // the lookahead crosses 4 s
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(transport.getCurrentTime()).toBeCloseTo(3.9, 6);
      expect(transport.getCurrentFrame()).toBe(187200);
      (ctx as any).currentTime = 0.55; // the wrap was heard at 0.5
      expect(transport.getCurrentTime()).toBeCloseTo(2.05, 6);
      expect(transport.getCurrentFrame()).toBe(98400);

      transport.seek(0.5);
      expect(transport.getCurrentTime()).toBeCloseTo(0.5, 6);
      transport.stop();
    });

    /** Pauses 0.1 s before the audible loop end, after the lookahead wrapped. */
    function pausedRightAfterWrap() {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      transport.setLoop(true, LOOP_START, LOOP_END);
      transport.play(3.5);
      (ctx as any).currentTime = 0.4; // the lookahead crosses 4 s
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      transport.pause();
      expect(transport.getCurrentTime()).toBeCloseTo(3.9, 6);
      return { ctx, transport };
    }

    it('is where play() resumes after a pause right after a wrap (#1321)', () => {
      const { ctx, transport } = pausedRightAfterWrap();
      const onPositionJump = vi.spyOn((transport as any)._clipPlayer, 'onPositionJump');

      (ctx as any).currentTime = 5; // the length of the pause does not matter
      transport.play();
      // The rest of the pass plays, and then the loop from its start.
      expect(onPositionJump.mock.calls).toEqual([[7488], [LOOP_START]]);

      (ctx as any).currentTime = 5.05;
      expect(transport.getCurrentTime()).toBeCloseTo(3.95, 6);
      (ctx as any).currentTime = 5.15;
      expect(transport.getCurrentTime()).toBeCloseTo(2.05, 6);
      transport.stop();
    });

    it('is where a count-in started from that pause leads to (#1321)', () => {
      const { ctx, transport } = pausedRightAfterWrap();
      const click = {
        duration: 0.04,
        length: 1920,
        sampleRate: 48000,
        numberOfChannels: 1,
      } as AudioBuffer;
      transport.setMetronomeClickSounds(click, click);
      transport.setCountIn(true);
      transport.setCountInMode('always');
      const onPositionJump = vi.spyOn((transport as any)._clipPlayer, 'onPositionJump');

      transport.play();
      expect(transport.isCountingIn()).toBe(true);
      expect(transport.getCurrentTime()).toBeCloseTo(3.9, 6);
      (ctx as any).currentTime = 2.5; // past the 2 s bar
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);

      expect(transport.isCountingIn()).toBe(false);
      expect(onPositionJump.mock.calls).toEqual([[7488], [LOOP_START]]);
      transport.stop();
    });

    it('is still behind the loop for a play that is paused before it reaches the loop', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      transport.setLoop(true, LOOP_START, LOOP_END);
      transport.play(0.5);
      (ctx as any).currentTime = 0.5;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      transport.pause();
      transport.play();
      expect(transport.getCurrentTime()).toBeCloseTo(1, 6);
      transport.stop();
    });

    it('is the real position when a loop that has wrapped is moved ahead', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      transport.setLoop(true, 0 as Tick, 1920 as Tick); // [0, 1 s)
      transport.play(0.9);
      (ctx as any).currentTime = 0.05; // the lookahead crosses 1 s
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(transport.getCurrentTime()).toBeCloseTo(0.95, 6);
      (ctx as any).currentTime = 0.6; // 0.5 s into the second pass
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);

      transport.setLoop(true, LOOP_START, LOOP_END);
      expect(transport.getCurrentTime()).toBeCloseTo(0.5, 6);
      transport.stop();
    });

    it('is kept by a context re-base during a play that started before the loop', () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      const seen: number[] = [];
      transport.on('discontinuity', ({ seconds }) => seen.push(seconds));
      transport.setLoop(true, LOOP_START, LOOP_END);
      transport.play(0.5);
      (ctx as any).currentTime = 0.5;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      (ctx as any).currentTime = 0.3; // the context clock goes backwards
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);

      expect(seen).toHaveLength(1);
      expect(seen[0]).toBeCloseTo(1, 6);
      transport.stop();
    });
  });

  it('a tick that keeps throwing stops the transport instead of flooding the console', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const onStop = vi.fn();
    transport.on('stop', onStop);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    transport.play();
    Object.defineProperty(ctx, 'currentTime', {
      get() {
        throw new Error('context gone');
      },
    });
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS * 10);
    expect(transport.isPlaying()).toBe(false);
    expect(onStop).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.length).toBeLessThanOrEqual(3);
    expect(warn.mock.calls.some((c) => String(c[0]).includes('context gone'))).toBe(true);
    warn.mockRestore();
  });

  it('play() and seek() after dispose() are warned no-ops', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const onPlay = vi.fn();
    transport.on('play', onPlay);
    transport.dispose();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    transport.play();
    transport.seek(1);
    expect(transport.isPlaying()).toBe(false);
    expect(onPlay).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('disposed'));
    warn.mockRestore();
  });

  it('seek emits a seek event with the target position', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onSeek = vi.fn();
    transport.on('seek', onSeek);

    transport.seek(3.5);

    expect(onSeek).toHaveBeenCalledTimes(1);
    expect(onSeek).toHaveBeenCalledWith({ seconds: 3.5 });
  });

  it('dispose cleans up', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const track = makeTrack([makeClip()]);
    transport.setTracks([track]);
    transport.dispose();
    expect(transport.isPlaying()).toBe(false);
  });

  it('setTempo updates tempo', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setTempo(140);
    expect(transport.getTempo()).toBe(140);
  });

  it('setTempo with atTick schedules tempo change', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setTempo(140, 3840 as Tick); // 140 BPM at bar 2
    expect(transport.getTempo(0 as Tick)).toBe(120); // default
    expect(transport.getTempo(3840 as Tick)).toBe(140);
  });

  describe('setTempo multi-entry guard (#407)', () => {
    afterEach(() => {
      vi.restoreAllMocks();
    });

    it('refuses a defaulted setTempo when the tempo map has multiple entries', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTempo(100, 0 as Tick);
      transport.setTempo(140, 960 as Tick);
      warnSpy.mockClear(); // isolate the assertion from any warns emitted during setup

      const applied = transport.setTempo(120); // defaulted atTick — "display BPM" style call

      expect(applied).toBe(false);
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('Pass an explicit atTick'));
      expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('120'));
      expect(transport.getTempo(0 as Tick)).toBe(100);
    });

    it('accepts a defaulted setTempo again after clearTempos returns the map to one entry', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTempo(140, 960 as Tick); // multi-entry: guard active
      transport.clearTempos();
      warnSpy.mockClear(); // isolate the assertion from any warns emitted during setup

      const applied = transport.setTempo(100);

      expect(applied).toBe(true);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(transport.getTempo()).toBe(100);
    });

    it('does not emit tempochange when the guard refuses', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTempo(140, 960 as Tick);
      const listener = vi.fn();
      transport.on('tempochange', listener);

      transport.setTempo(120);

      expect(listener).not.toHaveBeenCalled();
    });

    it('applies an explicit atTick 0 write on a multi-entry map', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTempo(100, 0 as Tick);
      transport.setTempo(140, 960 as Tick);
      warnSpy.mockClear(); // isolate the assertion from any warns emitted during setup

      const applied = transport.setTempo(120, 0 as Tick); // explicit — escape hatch

      expect(applied).toBe(true);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(transport.getTempo(0 as Tick)).toBe(120);
    });

    it('applies a defaulted setTempo on a single-entry map', () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      warnSpy.mockClear(); // isolate the assertion from any warns emitted during setup

      const applied = transport.setTempo(120);

      expect(applied).toBe(true);
      expect(warnSpy).not.toHaveBeenCalled();
      expect(transport.getTempo()).toBe(120);
    });
  });

  it('setMeter changes time signature', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setMeter(7, 8);
    const meter = transport.getMeter();
    expect(meter.numerator).toBe(7);
    expect(meter.denominator).toBe(8);
  });

  it('setMeter at tick fires meterchange event', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.setMeter(3, 4, 3840 as Tick);
    expect(onMeter).toHaveBeenCalledTimes(1);
  });

  it('barToTick delegates to MeterMap', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    expect(transport.barToTick(1)).toBe(0);
    expect(transport.barToTick(2)).toBe(3840); // 4/4 default
  });

  it('removeMeter fires meterchange event', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setMeter(7, 8, 3840 as Tick);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.removeMeter(3840 as Tick);
    expect(onMeter).toHaveBeenCalledTimes(1);
  });

  it('constructor accepts numerator/denominator options', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx, { numerator: 6, denominator: 8 });
    expect(transport.getMeter().numerator).toBe(6);
    expect(transport.getMeter().denominator).toBe(8);
  });

  it('clearMeters fires meterchange and resets state', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setMeter(7, 8, 3840 as Tick);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.clearMeters();
    expect(onMeter).toHaveBeenCalledTimes(1);
    expect(transport.getMeter().numerator).toBe(4);
  });

  it('clearTempos fires tempochange', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setTempo(140, 3840 as Tick);
    const onTempo = vi.fn();
    transport.on('tempochange', onTempo);
    transport.clearTempos();
    expect(onTempo).toHaveBeenCalledTimes(1);
    expect(transport.getTempo()).toBe(120);
  });

  it('tickToBar delegates to MeterMap', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    expect(transport.tickToBar(0 as Tick)).toBe(1);
    expect(transport.tickToBar(3840 as Tick)).toBe(2);
  });

  it('timeToTickExact returns fractional ticks while timeToTick rounds (#636)', () => {
    const transport = new Transport(mockAudioContext()); // 120 BPM × 960 PPQN = 1920 ticks/s
    expect(transport.timeToTickExact(0.0005)).toBeCloseTo(0.96, 10);
    expect(transport.timeToTick(0.0005)).toBe(1);
  });

  it('tickToTime accepts the fractional position timeToTickExact returns', () => {
    const transport = new Transport(mockAudioContext());
    const exact = transport.timeToTickExact(0.0005); // 0.96 ticks
    expect(transport.tickToTime(exact)).toBeCloseTo(0.0005, 12);
  });

  it('quantizeTick snaps on the transport meter map (#636)', () => {
    const transport = new Transport(mockAudioContext());
    transport.setMeter(7, 8); // bar = 3360 ticks at 960 PPQN
    expect(transport.quantizeTick(3200, { ticks: 960 }, { mode: 'next' })).toBe(3360);
    expect(transport.quantizeTick(400, { note: 8 })).toBe(480);
    expect(transport.quantizeTick(400, { ticks: 480 }, { strength: 0.5 })).toBe(440);
    // The LIVE meter map, not a snapshot: a later meter change is seen.
    transport.setMeter(3, 4, 3360 as Tick);
    expect(transport.quantizeTick(3400, 'bar', { mode: 'next' })).toBe(3360 + 2880);
  });

  it('tempoMap exposes the current immutable map; earlier references keep their tempo (#636)', () => {
    const transport = new Transport(mockAudioContext());
    const before = transport.tempoMap;
    transport.setTempo(240);
    expect(transport.tempoMap).not.toBe(before);
    expect(before.getTempo()).toBe(120);
    expect(transport.tempoMap.getTempo()).toBe(240);
    // Everything that converts time follows the swap
    expect(transport.timeToTick(1)).toBe(3840);
    expect(transport.tickToTime(3840 as Tick)).toBeCloseTo(1, 10);
  });

  it('setTempo during bounded playback recomputes the play-end bound in the new map', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    // Clip at tick 5000: beyond the 2 s end at 120 BPM (3840 ticks) but inside
    // it at 240 BPM (7680 ticks). After the tempo change it must be scheduled.
    transport.setTracks([makeTrack([makeClip({ startBeat: 5000 / 960, start: 2.5 })])]);
    transport.play(0, 2);
    transport.setTempo(240);
    (ctx as any).currentTime = 1.2; // window [1.2, 1.4 s) = ticks [4608, 5376) at 240 BPM
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect((ctx.createBufferSource as Mock).mock.results.length).toBe(1);
    // The clip player converts with the swapped map too: tick 5000 at 240 BPM
    // is 1.302 s, not the 2.604 s the 120 BPM map would give (clock started at
    // audio time 0, so audio time equals transport time here).
    const source = (ctx.createBufferSource as Mock).mock.results[0].value;
    expect(source.start.mock.calls[0][0]).toBeCloseTo(5000 / 3840, 6);
    transport.stop();
  });

  it.each(['removeTempo', 'clearTempos'] as const)(
    '%s during bounded playback re-anchors the scheduler and recomputes the play end',
    (method) => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx, { tempo: 240 });
      // At 240 BPM then 60 BPM from tick 960: tick 5000 sits at 0.25 s + 4.21 s,
      // outside play(0, 2). Dropping the 60 BPM entry puts it at 1.302 s.
      transport.setTempo(60, 960 as Tick);
      transport.setTracks([makeTrack([makeClip({ startBeat: 5000 / 960, start: 2.5 })])]);
      transport.play(0, 2);
      if (method === 'removeTempo') transport.removeTempo(960 as Tick);
      else transport.clearTempos();
      expect(transport.timeToTick(1)).toBe(3840);
      (ctx as any).currentTime = 1.2;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      const create = ctx.createBufferSource as Mock;
      expect(create.mock.results.length).toBe(1);
      expect(create.mock.results[0].value.start.mock.calls[0][0]).toBeCloseTo(5000 / 3840, 6);
      (ctx as any).currentTime = 1.25;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      expect(create.mock.results.length).toBe(1); // re-anchored cursor: no regeneration
      transport.stop();
    }
  );

  it('the loop-start clamp follows a tempo swap', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.setLoop(true, 3840 as Tick, 7680 as Tick); // starts at 2 s at 120 BPM
    transport.setTempo(240); // now 1 s
    transport.play(1.5);
    expect(transport.getCurrentTime()).toBeCloseTo(1.5, 10); // not clamped to the stale 2 s
    transport.stop();
  });

  it('a rejected setTempo leaves the map and listeners untouched', () => {
    const transport = new Transport(mockAudioContext());
    const before = transport.tempoMap;
    const onChange = vi.fn();
    transport.on('tempochange', onChange);
    expect(() => transport.setTempo(0)).toThrow(/bpm/);
    expect(() => transport.setTempo(90, -1 as Tick)).toThrow(/tick/);
    expect(transport.tempoMap).toBe(before);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('a seek from a discontinuity listener near the loop end is kept', () => {
    const ctx = mockAudioContext(0);
    const clock = ctx as unknown as { currentTime: number };
    const transport = new Transport(ctx);
    transport.setLoopSeconds(true, 4, 6);
    transport.on('discontinuity', () => transport.seek(4.5));
    transport.play(4);
    clock.currentTime = 1.7;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    clock.currentTime = 1.9; // read between two ticks: past the lookahead's reach of 6 s
    expect(transport.getCurrentTime()).toBeCloseTo(5.9, 6);
    clock.currentTime = 1;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(transport.getCurrentTime()).toBeCloseTo(4.5, 6);
    transport.stop();
  });

  it('a backward re-based context reading re-creates scheduled sources and emits discontinuity', () => {
    // Sources already armed through the old anchor's toAudioTime() are in
    // the wrong time base after a re-base; holding the position is not
    // enough — they must be re-created from the held position.
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.setTracks([makeTrack([makeClip({ startBeat: 0, start: 0 })])]);
    const onDiscontinuity = vi.fn();
    transport.on('discontinuity', onDiscontinuity);
    transport.play();
    (ctx as any).currentTime = 0.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    const create = ctx.createBufferSource as Mock;
    const before = create.mock.results.length;
    expect(before).toBeGreaterThan(0);
    const firstSource = create.mock.results[0].value;
    (ctx as any).currentTime = 0.2; // re-based backwards by 0.3 s
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(transport.getCurrentTime()).toBeCloseTo(0.5, 6); // held
    expect(firstSource.stop).toHaveBeenCalled();
    expect(create.mock.results.length).toBeGreaterThan(before); // re-created
    expect(onDiscontinuity).toHaveBeenCalledTimes(1);
    expect(onDiscontinuity.mock.calls[0][0].seconds).toBeCloseTo(0.5, 6);
    expect(onDiscontinuity.mock.calls[0][0].shiftSeconds).toBeCloseTo(0.3, 6);
    expect(transport.rebaseCount).toBe(1);
    expect(transport.isPlaying()).toBe(true);
    transport.stop();
  });

  it('a re-base seen by a UI reader before a stop is not replayed on the next play', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.setTracks([makeTrack([makeClip({ startBeat: 0, start: 0 })])]);
    const onDiscontinuity = vi.fn();
    transport.on('discontinuity', onDiscontinuity);
    transport.play();
    (ctx as any).currentTime = 0.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.2;
    transport.getCurrentTime(); // the rAF reader absorbs it; no tick runs before the stop
    transport.stop();
    expect(onDiscontinuity).not.toHaveBeenCalled();
    const create = ctx.createBufferSource as Mock;
    const afterPlay = create.mock.results.length;
    transport.play();
    (ctx as any).currentTime = 0.21;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.25;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(onDiscontinuity).not.toHaveBeenCalled();
    // A replayed resync would have silenced the sources this run created.
    const thisRun = create.mock.results.slice(afterPlay);
    expect(thisRun).toHaveLength(1);
    for (const r of thisRun) expect(r.value.stop).not.toHaveBeenCalled();
    transport.stop();
  });

  it('a backward reading while paused re-anchors silently on resume', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const onDiscontinuity = vi.fn();
    transport.on('discontinuity', onDiscontinuity);
    transport.play();
    (ctx as any).currentTime = 1;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    transport.pause();
    (ctx as any).currentTime = 0.25; // the context clock moved back while nothing was playing
    transport.play();
    (ctx as any).currentTime = 0.75;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(onDiscontinuity).not.toHaveBeenCalled();
    expect(transport.rebaseCount).toBe(0);
    expect(transport.getCurrentTime()).toBeCloseTo(1.5, 6);
    transport.stop();
  });

  it('a re-base absorbed inside seek() while playing is not resynced a second time', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.setTracks([makeTrack([makeClip({ startBeat: 0, start: 0 })])]);
    const onDiscontinuity = vi.fn();
    transport.on('discontinuity', onDiscontinuity);
    transport.play();
    (ctx as any).currentTime = 0.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.2;
    transport.seek(0.75); // seek re-creates everything itself
    const create = ctx.createBufferSource as Mock;
    const afterSeek = create.mock.results.length;
    (ctx as any).currentTime = 0.21;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(onDiscontinuity).not.toHaveBeenCalled();
    expect(create.mock.results.length).toBe(afterSeek);
    transport.stop();
  });

  it('a resync before a wrap is heard re-creates the end of the pass, not pre-loop content', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.setTracks([makeTrack([makeClip({ startBeat: 0, start: 0, duration: 10 })])]);
    transport.setLoop(true, 1920 as Tick, 3840 as Tick); // [1 s, 2 s)
    const onDiscontinuity = vi.fn();
    transport.on('discontinuity', onDiscontinuity);
    transport.play(1);
    (ctx as any).currentTime = 0.85; // transport 1.85: the lookahead crosses loopEnd → wrap
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(transport.getCurrentTime()).toBeCloseTo(1.85, 6); // the clock sits at 0.85
    (ctx as any).currentTime = 0.55; // re-based backwards by 0.3 s
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(onDiscontinuity).toHaveBeenCalledTimes(1);
    expect(onDiscontinuity.mock.calls[0][0].seconds).toBeCloseTo(1.85, 6);
    expect(transport.isPlaying()).toBe(true);
    (ctx as any).currentTime = 1.6; // keeps looping afterwards
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(transport.getCurrentTime()).toBeGreaterThanOrEqual(1);
    expect(transport.getCurrentTime()).toBeLessThan(2);
    transport.stop();
  });

  it('a resync keeps a bounded play bound', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const ended = vi.fn();
    transport.on('ended', ended);
    transport.play(0, 1);
    (ctx as any).currentTime = 0.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.2; // held at 0.5
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.65; // 0.95 held-time: not yet
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(ended).not.toHaveBeenCalled();
    (ctx as any).currentTime = 0.75; // 1.05: past the bound
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(ended).toHaveBeenCalledTimes(1);
  });

  it('a re-base during a count-in drops the stale clicks, keeps counting in, and reports the transport position', () => {
    const ctx = mockAudioContext(10);
    const transport = new Transport(ctx);
    const click = {
      duration: 0.04,
      length: 1920,
      sampleRate: 48000,
      numberOfChannels: 1,
    } as AudioBuffer;
    transport.setMetronomeClickSounds(click, click);
    transport.setCountIn(true);
    transport.setCountInMode('always');
    const onDiscontinuity = vi.fn();
    transport.on('discontinuity', onDiscontinuity);
    const silence = vi.spyOn((transport as any)._countInPlayer, 'silence');
    transport.play(0.031);
    (ctx as any).currentTime = 10.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    silence.mockClear();
    (ctx as any).currentTime = 10.2;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(silence).toHaveBeenCalledTimes(1); // clicks armed in the old time base are dropped
    expect(transport.isCountingIn()).toBe(true);
    expect(onDiscontinuity).toHaveBeenCalledTimes(1);
    expect(onDiscontinuity.mock.calls[0][0].seconds).toBe(0.031); // getCurrentTime()'s hold, not the count-in clock
    expect(transport.getCurrentFrame()).toBe(1488); // the count-in hold in frames (0.031 × 48000)
    transport.stop();
  });

  it('getCurrentFrame mirrors the loop-start clamp with a non-frame-aligned loop start', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx, { tempo: 97 }); // 1 tick = 30.928 frames
    transport.setLoop(true, 1 as Tick, 2000 as Tick);
    const rate = 48000;
    transport.seek(0); // before loopStart: both views clamp
    expect(transport.getCurrentFrame()).toBe(Math.round(transport.getCurrentTime() * rate));
    transport.seek(transport.tickToTime(1 as Tick));
    expect(transport.getCurrentFrame()).toBe(Math.round(transport.getCurrentTime() * rate));
    transport.seek(transport.tickToTime(1000 as Tick));
    expect(transport.getCurrentFrame()).toBe(Math.round(transport.getCurrentTime() * rate));
  });

  it('a discontinuity with no subscriber is warned once per transport', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    transport.play();
    (ctx as any).currentTime = 0.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.2;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.4;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    (ctx as any).currentTime = 0.1;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    const mine = warn.mock.calls.filter((c) => String(c[0]).includes('discontinuity'));
    expect(mine).toHaveLength(1);
    expect(String(mine[0][0])).toMatch(/0\.3/); // the shift is in the message
    expect(transport.rebaseCount).toBe(2);
    warn.mockRestore();
    transport.stop();
  });

  it('seek(NaN) throws before touching playback', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.setTracks([makeTrack([makeClip({ startBeat: 0, start: 0 })])]);
    transport.play();
    (ctx as any).currentTime = 0.1;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS); // the first window arms the clip at tick 0
    const create = ctx.createBufferSource as Mock;
    expect(create.mock.results.length).toBe(1);
    expect(() => transport.seek(NaN)).toThrow(/finite/);
    expect(transport.isPlaying()).toBe(true);
    expect(create.mock.results[0].value.stop).not.toHaveBeenCalled(); // not silenced
    expect(transport.getCurrentTime()).toBeCloseTo(0.1, 6); // position untouched
    (ctx as any).currentTime = 0.5;
    vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
    expect(transport.getCurrentTime()).toBeCloseTo(0.5, 6); // the timer is still running
    expect(() => transport.play(Infinity)).toThrow(/finite/);
    transport.stop();
  });

  it('getCurrentSample is the timeline-rate view of getCurrentFrame', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx, { sampleRate: 44100 });
    transport.seek(1);
    expect(transport.getCurrentFrame()).toBe(48000);
    expect(transport.getCurrentSample()).toBe(44100);
  });

  it('rejects an AudioContext without a sampleRate, naming the context (not the option)', () => {
    expect(() => new Transport({ currentTime: 0 } as unknown as AudioContext)).toThrow(
      /AudioContext.*sampleRate/
    );
    // The option only sets the SampleTimeline's rate; it cannot stand in for the context's.
    expect(
      () => new Transport({ currentTime: 0 } as unknown as AudioContext, { sampleRate: 48000 })
    ).toThrow(/AudioContext.*sampleRate/);
    expect(() => new Transport(mockAudioContext(), { sampleRate: 0 })).toThrow(
      /options\.sampleRate/
    );
  });

  it('getCurrentFrame mirrors getCurrentTime in context frames (#636)', () => {
    const ctx = mockAudioContext(0);
    const transport = new Transport(ctx);
    transport.play();
    (ctx as any).currentTime = 0.5;
    expect(transport.getCurrentFrame()).toBe(24000);
    expect(transport.getCurrentTime()).toBe(0.5);
    transport.stop();
  });

  it('timeToTick and tickToTime round-trip', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const tick = 3840 as Tick;
    const time = transport.tickToTime(tick);
    expect(transport.timeToTick(time)).toBe(tick);
  });

  it('addTrack adds a single track', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setTracks([]);
    const track = makeTrack([makeClip()]);
    transport.addTrack(track);
    // Should not throw
  });

  describe("pan law: the track's own, else from its clips (#669, #684)", () => {
    // Real core pan stage on the mock context: a centred MONO-law stage holds
    // two gains at cos(π/4); a centred STEREO-law stage holds none.
    function monoLawGains(ctx: AudioContext): number {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (ctx.createGain as any).mock.results.filter(
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (r: any) => Math.abs(r.value.gain.value - Math.SQRT1_2) < 1e-9
      ).length;
    }
    const monoBuffer = { numberOfChannels: 1 } as unknown as AudioBuffer;

    it('setTracks: a mono track gets the mono law, a stereo track the stereo law', () => {
      const monoCtx = mockAudioContext();
      new Transport(monoCtx).setTracks([makeTrack([makeClip({ audioBuffer: monoBuffer })])]);
      expect(monoLawGains(monoCtx)).toBe(2);

      const stereoCtx = mockAudioContext();
      new Transport(stereoCtx).setTracks([makeTrack([makeClip()])]);
      expect(monoLawGains(stereoCtx)).toBe(0);
    });

    it('addTrack: a track that carries no law takes it from its clips', () => {
      const stereoCtx = mockAudioContext();
      const stereoTransport = new Transport(stereoCtx);
      stereoTransport.setTracks([]);
      stereoTransport.addTrack(makeTrack([makeClip()]));
      expect(monoLawGains(stereoCtx)).toBe(0);

      const monoCtx = mockAudioContext();
      const monoTransport = new Transport(monoCtx);
      monoTransport.setTracks([]);
      monoTransport.addTrack(makeTrack([makeClip({ audioBuffer: monoBuffer })]));
      expect(monoLawGains(monoCtx)).toBe(2);
    });

    it('updateTrack: a track that carries no law follows its clips, as without an arrangement', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      const monoClip = makeClip({ audioBuffer: monoBuffer });
      transport.setTracks([makeTrack([monoClip])]);
      expect(monoLawGains(ctx)).toBe(2);

      transport.updateTrack('track-1', makeTrack([monoClip, makeClip({ id: 'clip-2' })]));
      expect(monoLawGains(ctx)).toBe(0);

      transport.updateTrack('track-1', makeTrack([monoClip]));
      expect(monoLawGains(ctx)).toBe(2);
    });

    it("setTracks and addTrack: the track's own law wins over its clips", () => {
      const monoCtx = mockAudioContext();
      new Transport(monoCtx).setTracks([makeTrack([makeClip()], { panLaw: 'mono' })]);
      expect(monoLawGains(monoCtx)).toBe(2);

      const stereoCtx = mockAudioContext();
      const transport = new Transport(stereoCtx);
      transport.setTracks([]);
      transport.addTrack(makeTrack([makeClip({ audioBuffer: monoBuffer })], { panLaw: 'stereo' }));
      expect(monoLawGains(stereoCtx)).toBe(0);
    });

    it('updateTrack: a stereo clip joining a track with the mono law does not switch it', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      const monoClip = makeClip({ audioBuffer: monoBuffer });
      transport.setTracks([makeTrack([monoClip], { panLaw: 'mono' })]);

      transport.updateTrack(
        'track-1',
        makeTrack([monoClip, makeClip({ id: 'clip-2' })], { panLaw: 'mono' })
      );

      expect(monoLawGains(ctx)).toBe(2);
    });

    it('setTrackPanLaw switches the law without touching the clips', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTracks([makeTrack([makeClip({ audioBuffer: monoBuffer })])]);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const clipPlayerUpdate = vi.spyOn((transport as any)._clipPlayer, 'updateTrack');
      expect(monoLawGains(ctx)).toBe(2);

      transport.setTrackPanLaw('track-1', 'stereo');
      expect(monoLawGains(ctx)).toBe(0);

      // 'auto': from the clips again (mono).
      transport.setTrackPanLaw('track-1', 'auto');
      expect(monoLawGains(ctx)).toBe(2);
      expect(clipPlayerUpdate).not.toHaveBeenCalled();
    });

    it('the transport stores no law: a later update takes it from the track it is given', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      const monoClip = makeClip({ audioBuffer: monoBuffer });
      transport.setTracks([makeTrack([monoClip])]);
      transport.setTrackPanLaw('track-1', 'stereo');
      expect(monoLawGains(ctx)).toBe(0);

      // No law on the track: from its clips again, whatever setTrackPanLaw said.
      transport.updateTrack('track-1', makeTrack([monoClip]));
      expect(monoLawGains(ctx)).toBe(2);

      // An engine sends the law with the track, so there it is kept.
      transport.updateTrack('track-1', makeTrack([monoClip], { panLaw: 'stereo' }));
      expect(monoLawGains(ctx)).toBe(0);
    });

    it('setTrackPanLaw for an id it does not hold warns and does not throw', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const transport = new Transport(mockAudioContext());
      transport.setTracks([]);

      expect(() => transport.setTrackPanLaw('nope', 'stereo')).not.toThrow();

      expect(warn).toHaveBeenCalledWith(
        '[waveform-playlist] setTrackPanLaw: unknown trackId "nope"'
      );
      warn.mockRestore();
    });

    it("a track sent with 'auto' takes the law from its clips", () => {
      const ctx = mockAudioContext();
      new Transport(ctx).setTracks([makeTrack([makeClip()], { panLaw: 'auto' })]);
      expect(monoLawGains(ctx)).toBe(0);
    });
  });

  it('removeTrack removes a track', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const track = makeTrack([makeClip()]);
    transport.setTracks([track]);
    transport.removeTrack('track-1');
  });

  it('tempochange event includes bpm and atTick payload', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onTempo = vi.fn();
    transport.on('tempochange', onTempo);
    transport.setTempo(140, 3840 as Tick);
    expect(onTempo).toHaveBeenCalledWith({ bpm: 140, atTick: 3840 });
  });

  it('tempochange at tick 0 uses default tick', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onTempo = vi.fn();
    transport.on('tempochange', onTempo);
    transport.setTempo(140);
    expect(onTempo).toHaveBeenCalledWith({ bpm: 140, atTick: 0 });
  });

  it('meterchange event includes numerator, denominator, and atTick payload', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.setMeter(3, 4, 3840 as Tick);
    expect(onMeter).toHaveBeenCalledWith({
      numerator: 3,
      denominator: 4,
      atTick: 3840,
    });
  });

  it('meterchange at tick 0 uses default tick', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.setMeter(6, 8);
    expect(onMeter).toHaveBeenCalledWith({
      numerator: 6,
      denominator: 8,
      atTick: 0,
    });
  });

  it('clearTempos emits tempochange with default BPM', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setTempo(140, 3840 as Tick);
    const onTempo = vi.fn();
    transport.on('tempochange', onTempo);
    transport.clearTempos();
    expect(onTempo).toHaveBeenCalledWith({ bpm: 120, atTick: 0 });
  });

  it('clearMeters emits meterchange with default meter', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setMeter(7, 8, 3840 as Tick);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.clearMeters();
    expect(onMeter).toHaveBeenCalledWith({
      numerator: 4,
      denominator: 4,
      atTick: 0,
    });
  });

  it('removeMeter emits meterchange with meter at removed tick', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    transport.setMeter(7, 8, 3840 as Tick);
    const onMeter = vi.fn();
    transport.on('meterchange', onMeter);
    transport.removeMeter(3840 as Tick);
    // After removal, meter at 3840 falls back to default 4/4
    expect(onMeter).toHaveBeenCalledWith({
      numerator: 4,
      denominator: 4,
      atTick: 3840,
    });
  });

  it('existing () => void listeners still work after payload addition', () => {
    const ctx = mockAudioContext();
    const transport = new Transport(ctx);
    const noArgListener = vi.fn();
    transport.on('tempochange', noArgListener as any);
    transport.setTempo(140);
    // Should not throw — extra args are ignored
    expect(noArgListener).toHaveBeenCalledTimes(1);
  });

  describe('master effects hook (#416)', () => {
    function getMasterGain(ctx: AudioContext) {
      // MasterNode creates the first GainNode during Transport construction.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return (ctx.createGain as any).mock.results[0].value;
    }

    function createMockChainInput() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { connect: vi.fn(), disconnect: vi.fn() } as any;
    }

    it('connectMasterOutput inserts the chain between master gain and destination', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      const chainInput = createMockChainInput();

      transport.connectMasterOutput(chainInput);

      const masterGain = getMasterGain(ctx);
      expect(masterGain.disconnect).toHaveBeenCalledWith(ctx.destination);
      expect(masterGain.connect).toHaveBeenCalledWith(chainInput);
    });

    it('disconnectMasterOutput restores direct routing to destination', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      const chainInput = createMockChainInput();

      transport.connectMasterOutput(chainInput);
      transport.disconnectMasterOutput();

      const masterGain = getMasterGain(ctx);
      expect(masterGain.disconnect).toHaveBeenCalledWith(chainInput);
      const lastConnect = masterGain.connect.mock.calls.at(-1)[0];
      expect(lastConnect).toBe(ctx.destination);
    });

    it('connectMasterOutput twice replaces the chain without double-connections', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      const firstChain = createMockChainInput();
      const secondChain = createMockChainInput();

      transport.connectMasterOutput(firstChain);
      transport.connectMasterOutput(secondChain);

      const masterGain = getMasterGain(ctx);
      expect(masterGain.disconnect).toHaveBeenCalledWith(firstChain);
      expect(masterGain.connect.mock.calls.map((c: unknown[]) => c[0])).toEqual([
        ctx.destination,
        firstChain,
        secondChain,
      ]);
    });

    it('dispose while master chain connected does not throw', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.connectMasterOutput(createMockChainInput());

      expect(() => transport.dispose()).not.toThrow();
    });
  });

  describe('track effects hook (#660)', () => {
    function createMockNode() {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return { connect: vi.fn(), disconnect: vi.fn() } as any;
    }

    it('connectTrackEffects takes the chain input AND output — the transport wires the return', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTracks([makeTrack([], { id: 't1' })]);
      const input = createMockNode();
      const output = createMockNode();

      transport.connectTrackEffects('t1', input, output);

      // The chain output is returned INTO the track (pre-fader), never left
      // for the caller to route to the master bus.
      expect(output.connect).toHaveBeenCalledTimes(1);
      const returnTarget = output.connect.mock.calls[0][0];
      expect(returnTarget).not.toBe(transport.masterOutputNode);
      // …and specifically into the FADER: the node the track volume drives.
      // (A post-fader return would land on a node the volume does not move.)
      transport.setTrackVolume('t1', 0.37);
      expect(returnTarget.gain.value).toBe(0.37);
    });

    it('disconnectTrackEffects releases the return edge', () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTracks([makeTrack([], { id: 't1' })]);
      const input = createMockNode();
      const output = createMockNode();
      transport.connectTrackEffects('t1', input, output);
      const returnTarget = output.connect.mock.calls[0][0];

      transport.disconnectTrackEffects('t1');

      expect(output.disconnect).toHaveBeenCalledWith(returnTarget);
    });

    it('warns and does nothing for an unknown track', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      try {
        const transport = new Transport(mockAudioContext());
        const input = createMockNode();
        const output = createMockNode();

        transport.connectTrackEffects('nope', input, output);
        transport.disconnectTrackEffects('nope');

        expect(input.connect).not.toHaveBeenCalled();
        expect(output.connect).not.toHaveBeenCalled();
        const hookWarnings = warn.mock.calls.filter((c) => String(c[0]).includes('TrackEffects'));
        expect(hookWarnings).toHaveLength(2);
      } finally {
        warn.mockRestore();
      }
    });

    it('the pre-#660 connectTrackOutput hook is gone (it meant post-fader)', () => {
      const transport = new Transport(mockAudioContext());
      expect('connectTrackOutput' in transport).toBe(false);
      expect('disconnectTrackOutput' in transport).toBe(false);
    });
  });

  describe('error surfacing (#636)', () => {
    it('setLoop throws on start >= end and leaves loop state untouched', () => {
      const transport = new Transport(mockAudioContext());
      const onLoop = vi.fn();
      transport.on('loop', onLoop);
      expect(() => transport.setLoop(true, 960 as Tick, 480 as Tick)).toThrow(/must be less than/);
      expect(() => transport.setLoop(true, 960 as Tick, 960 as Tick)).toThrow(/must be less than/);
      expect(onLoop).not.toHaveBeenCalled();
    });

    it('setLoop throws on non-finite ticks before touching any state', () => {
      const transport = new Transport(mockAudioContext());
      const onLoop = vi.fn();
      transport.on('loop', onLoop);
      expect(() => transport.setLoop(true, NaN as Tick, 960 as Tick)).toThrow(/non-finite/);
      expect(() => transport.setLoop(true, 0 as Tick, Infinity as Tick)).toThrow(/non-finite/);
      expect(onLoop).not.toHaveBeenCalled();
    });

    it('setLoopSeconds and setLoopSamples reject invalid ranges the same way', () => {
      const transport = new Transport(mockAudioContext());
      expect(() => transport.setLoopSeconds(true, 3, 1)).toThrow(/must be less than/);
      expect(() => transport.setLoopSeconds(true, NaN, 1)).toThrow(/non-finite/);
      expect(() => transport.setLoopSamples(true, 96000 as Sample, 48000 as Sample)).toThrow(
        /must be less than/
      );
      expect(() => transport.setLoopSamples(true, NaN as Sample, 48000 as Sample)).toThrow(
        /non-finite/
      );
    });

    it('a sample range shorter than one tick throws before touching any state', () => {
      // 48 kHz at 120 BPM / 960 PPQN: one tick is 25 samples. 100 and 110 both
      // round to tick 4, so the sample-unit check passes but the loop is empty.
      const transport = new Transport(mockAudioContext());
      const onLoop = vi.fn();
      transport.on('loop', onLoop);
      expect(() => transport.setLoopSamples(true, 100 as Sample, 110 as Sample)).toThrow(
        /shorter than one tick/
      );
      expect(onLoop).not.toHaveBeenCalled();
      // The clip player must not have been given the half-applied loop either:
      // a following valid loop works and is the first 'loop' event seen.
      transport.setLoopSamples(true, 0 as Sample, 48000 as Sample);
      expect(onLoop).toHaveBeenCalledTimes(1);
    });

    it('a seconds range shorter than one tick throws naming the caller unit', () => {
      const transport = new Transport(mockAudioContext());
      expect(() => transport.setLoopSeconds(true, 1, 1.0001)).toThrow(
        /setLoopSeconds: range \(1, 1\.0001 second\) is shorter than one tick/
      );
    });

    it('setLoop rejects fractional ticks rather than rounding into an empty loop', () => {
      const transport = new Transport(mockAudioContext());
      expect(() => transport.setLoop(true, 960.6 as Tick, 961.4 as Tick)).toThrow(/integer/);
    });

    it('disabling the loop never throws, whatever the range', () => {
      const transport = new Transport(mockAudioContext());
      expect(() => transport.setLoop(false, 960 as Tick, 480 as Tick)).not.toThrow();
      expect(() => transport.setLoopSeconds(false, 0, 0)).not.toThrow();
    });

    it('a listener failure during scheduling is emitted as an error event, not warned', async () => {
      const ctx = mockAudioContext();
      const failure = new Error('createBufferSource exploded');
      const transport = new Transport(ctx);
      transport.setTracks([makeTrack([makeClip()])]);
      const onError = vi.fn();
      transport.on('error', onError);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      (ctx.createBufferSource as Mock).mockImplementation(() => {
        throw failure;
      });

      transport.play();
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      // Delivered on a microtask, after the scheduler window completes, so a
      // handler that calls stop()/setTracks() cannot re-enter the iteration.
      expect(onError).not.toHaveBeenCalled();
      await Promise.resolve();
      transport.stop();

      expect(onError).toHaveBeenCalledTimes(1);
      const event = onError.mock.calls[0][0] as SchedulerListenerError;
      expect(event.phase).toBe('consume');
      expect(event.error).toBe(failure);
      expect(event.phase === 'consume' && event.event.tick).toBe(0);
      expect(typeof event.listener.consume).toBe('function');
      expect(warn).not.toHaveBeenCalled();
      warn.mockRestore();
    });

    it('an error handler that stops the transport does not let the rest of the window play', async () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      // Two clips at tick 0 on two tracks: the first source creation throws,
      // the handler stops the transport, and the second clip must NOT be
      // scheduled afterwards.
      transport.setTracks([
        makeTrack([makeClip({ id: 'a' })], { id: 't1' }),
        makeTrack([makeClip({ id: 'b' })], { id: 't2' }),
      ]);
      transport.on('error', () => transport.stop());
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const create = ctx.createBufferSource as Mock;
      create.mockImplementationOnce(() => {
        throw new Error('first source exploded');
      });

      transport.play();
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      await Promise.resolve();

      expect(transport.isPlaying()).toBe(false);
      // One failed attempt, one successful source for clip b — created BEFORE
      // the handler ran (same window) and silenced by stop(); no source may be
      // created after the stop.
      const createdAfterStop = create.mock.results.length;
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS * 2);
      expect(create.mock.results.length).toBe(createdAfterStop);
      warn.mockRestore();
    });

    it('a failure whose subscriber is gone by delivery time still reaches console.warn', async () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTracks([makeTrack([makeClip()])]);
      const onError = vi.fn();
      transport.on('error', onError);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      (ctx.createBufferSource as Mock).mockImplementation(() => {
        throw new Error('createBufferSource exploded');
      });
      transport.play();
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      transport.dispose(); // clears every listener before the microtask runs
      await Promise.resolve();
      expect(onError).not.toHaveBeenCalled();
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('createBufferSource exploded'));
      warn.mockRestore();
    });

    function fakeClick(): AudioBuffer {
      return {
        duration: 0.04,
        length: 1920,
        sampleRate: 48000,
        numberOfChannels: 1,
      } as AudioBuffer;
    }

    it('without a subscriber a persistently failing metronome warns once, not once per beat', async () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      transport.setMetronomeClickSounds(fakeClick(), fakeClick());
      transport.setMetronomeEnabled(true);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      (ctx.createBufferSource as Mock).mockImplementation(() => {
        throw new Error('no clicks today');
      });
      transport.play();
      for (const t of [0, 0.5, 1.0]) {
        (ctx as any).currentTime = t;
        vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      }
      transport.stop();
      await Promise.resolve(); // console fallback is decided at delivery time
      expect(warn).toHaveBeenCalledTimes(1);
      expect(warn.mock.calls[0][0]).toContain('no clicks today');
      warn.mockRestore();
    });

    it('with a subscriber every failing beat is delivered — dedupe only applies to the console', async () => {
      const ctx = mockAudioContext(0);
      const transport = new Transport(ctx);
      transport.setMetronomeClickSounds(fakeClick(), fakeClick());
      transport.setMetronomeEnabled(true);
      const onError = vi.fn();
      transport.on('error', onError);
      (ctx.createBufferSource as Mock).mockImplementation(() => {
        throw new Error('no clicks today');
      });
      transport.play();
      for (const t of [0, 0.5, 1.0]) {
        (ctx as any).currentTime = t;
        vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      }
      await Promise.resolve();
      transport.stop();
      expect(onError).toHaveBeenCalledTimes(3);
    });

    it('without an error listener a scheduling failure still reaches console.warn', async () => {
      const ctx = mockAudioContext();
      const transport = new Transport(ctx);
      transport.setTracks([makeTrack([makeClip()])]);
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      (ctx.createBufferSource as Mock).mockImplementation(() => {
        throw new Error('createBufferSource exploded');
      });

      transport.play();
      vi.advanceTimersByTime(DEFAULT_TIMER_INTERVAL_MS);
      transport.stop();
      await Promise.resolve();

      expect(warn).toHaveBeenCalledWith(expect.stringContaining('createBufferSource exploded'));
      warn.mockRestore();
    });
  });
});

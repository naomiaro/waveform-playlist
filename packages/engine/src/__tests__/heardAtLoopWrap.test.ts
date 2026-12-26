// What is heard at a loop's wrap. The adapter here is one on Tone.js: its
// position runs `lookAhead` ahead of the sound and goes back to the loop's start
// that much before the end of the pass is heard. The expected values come from
// the sound itself: `sound()` is the same play without the look-ahead.
import { describe, it, expect, vi } from 'vitest';
import { EditorEngine } from '../EditorEngine';
import type { PlayoutAdapter } from '../types';

interface Options {
  lookAhead?: number;
  outputLatency?: number;
  /** Seconds by which the adapter makes each wrap late, running past the end meanwhile. */
  late?: number;
}

function setup({ lookAhead = 0.1, outputLatency, late = 0 }: Options = {}) {
  const context = { sampleRate: 48000, currentTime: 100, outputLatency };
  let loop = { enabled: false, start: 0, end: 0 };
  let playing = false;
  let position = 0; // where the adapter is, wraps made
  let pending = 0;
  const history: { time: number; position: number }[] = [];
  const setPosition = (to: number) => {
    position = to;
    pending = 0;
  };
  const adapter = {
    audioContext: context as unknown as AudioContext,
    ppqn: 960,
    lookAhead,
    init: vi.fn().mockResolvedValue(undefined),
    setTracks: vi.fn(),
    play: (from: number) => {
      playing = true;
      setPosition(from);
    },
    pause: () => (playing = false),
    stop: () => (playing = false),
    seek: setPosition,
    setPlayEnd: vi.fn(),
    getCurrentTime: () => position + pending,
    isPlaying: () => playing,
    setMasterVolume: vi.fn(),
    setTrackVolume: vi.fn(),
    setTrackMute: vi.fn(),
    setTrackSolo: vi.fn(),
    setTrackPan: vi.fn(),
    setLoop: (enabled: boolean, start: number, end: number) => (loop = { enabled, start, end }),
    dispose: vi.fn(),
  };
  const engine = new EditorEngine({ adapter: adapter as unknown as PlayoutAdapter });
  const delay = lookAhead + (outputLatency ?? 0);

  /** The clock runs on, in steps of a millisecond, with nobody reading. */
  const run = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds * 1000); i++) {
      context.currentTime += 0.001;
      const ahead = position + pending + 0.001;
      if (loop.enabled && position < loop.end - 1e-9 && ahead >= loop.end + late - 1e-9) {
        setPosition(loop.start + (ahead - loop.end));
      } else pending += 0.001;
      const exact = position + pending;
      const wrapDue = loop.enabled && position < loop.end - 1e-9 && exact >= loop.end - 1e-9;
      history.push({
        time: context.currentTime,
        position: wrapDue ? loop.start + (exact - loop.end) : exact,
      });
    }
  };
  /** What the adapter scheduled for the sound that is heard now. */
  const sound = () => {
    const at = context.currentTime - delay;
    return history.reduce((a, b) => (Math.abs(b.time - at) < Math.abs(a.time - at) ? b : a))
      .position;
  };
  const loopOver = (start: number, end: number) => {
    engine.setLoopRegion(start, end);
    engine.setLoopEnabled(true);
  };
  return { engine, adapter, context, run, sound, loopOver, setPosition };
}

describe('getAudibleTime() at a loop wrap', () => {
  it.each([
    ['from the start of the loop', 2, {}],
    ['from inside it', 2.3, {}],
    ['from in front of it', 1.5, {}],
    ['from just before its end', 2.55, {}],
    ['with an output latency too', 2.3, { outputLatency: 0.03 }],
    ['with the wrap made late', 2.3, { late: 0.05 }],
    ['with an output latency alone', 1.5, { lookAhead: 0, outputLatency: 0.03 }],
  ] as const)('is the sound, frame by frame, %s', (_, from, options) => {
    const { engine, run, sound, loopOver } = setup(options);
    loopOver(2, 2.6);
    engine.play(from);
    // Until the delay has passed nothing is heard, and the start is drawn.
    for (let t = 0; t < 0.09 && !('outputLatency' in options); t += 0.01) {
      run(0.01);
      expect(engine.getAudibleTime()).toBeCloseTo(from, 6);
    }
    run(0.2);
    for (let frame = 0; frame < 200; frame++) {
      run(0.016);
      const drawn = engine.getAudibleTime();
      // At the wrap itself the last and the first moment of the loop are one.
      const off = Math.abs(drawn - sound());
      expect(Math.min(off, Math.abs(off - 0.6))).toBeLessThan(0.002);
      expect(drawn).toBeLessThanOrEqual(2.6);
      if (frame > 50) expect(drawn).toBeGreaterThanOrEqual(2);
    }
  });

  it('a play from in front of the loop is drawn there until it gets in', () => {
    const { engine, run, loopOver } = setup();
    loopOver(2, 2.6);
    engine.play(1.8);
    run(0.25); // the adapter is at 2.05
    expect(engine.getAudibleTime()).toBeCloseTo(1.95, 6);
  });

  it('with no delay it is the position of the adapter', () => {
    const { engine, adapter, run, loopOver } = setup({ lookAhead: 0 });
    loopOver(2, 2.6);
    engine.play(1.5);
    for (let frame = 0; frame < 200; frame++) {
      run(0.016);
      expect(engine.getAudibleTime()).toBe(adapter.getCurrentTime());
    }
  });

  it('is not held at the start of the play again in a later pass', () => {
    const { engine, run, loopOver } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    run(0.25);
    engine.getAudibleTime();
    run(0.4); // the adapter is at 2.35 in the second pass
    expect(engine.getAudibleTime()).toBeCloseTo(2.25, 6);
  });

  it.each([0.06, 0.03])('a loop of %s s, shorter than the look-ahead', (length) => {
    const { engine, run, sound, loopOver } = setup();
    loopOver(2, 2 + length);
    engine.play(1.95);
    run(0.12);
    for (let frame = 0; frame < 100; frame++) {
      run(0.016);
      const off = Math.abs(engine.getAudibleTime() - sound());
      expect(Math.min(off, Math.abs(off - length))).toBeLessThan(0.002);
    }
  });

  it.each([0.65, 1.23, 7.27, 60.05])(
    'nobody read it for %s s (a page in the background)',
    (seconds) => {
      const { engine, run, sound, loopOver } = setup();
      loopOver(2, 2.6);
      engine.play(2.3);
      run(seconds);
      expect(engine.getAudibleTime()).toBeCloseTo(sound(), 2);
      run(0.03);
      expect(engine.getAudibleTime()).toBeCloseTo(sound(), 2);
    }
  );

  it('a page blocked while the adapter runs far past the end: the pass still ends there', () => {
    // Tone's position runs on while its timer is held up, then goes back.
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    setPosition(2.94);
    context.currentTime += 0.64;
    engine.getAudibleTime();
    setPosition(2.356);
    context.currentTime += 0.016;
    expect(engine.getAudibleTime()).toBeCloseTo(2.256, 6);
    // And with a wrap that is still to be heard.
    setPosition(3.24);
    context.currentTime += 0.884;
    engine.getAudibleTime();
    setPosition(2.05);
    context.currentTime += 0.01;
    expect(engine.getAudibleTime()).toBeCloseTo(2.55, 6);
  });

  it.each([
    ['a play from in front of a short loop', 1.5, 0.53],
    ['the same, some passes later', 1.5, 1.21],
    ['a play from inside it', 2.01, 0.35],
  ])('%s, and nobody read it since', (_, from, seconds) => {
    const { engine, run, sound, loopOver } = setup();
    loopOver(2, 2.03);
    engine.play(from);
    run(seconds);
    const drawn = engine.getAudibleTime();
    expect(drawn).toBeCloseTo(sound(), 6);
    for (let i = 0; i < 20; i++) {
      run(0.007);
      const off = Math.abs(engine.getAudibleTime() - sound());
      expect(Math.min(off, Math.abs(off - 0.03))).toBeLessThan(0.002);
    }
  });

  it('a loop moved ahead of a play that runs, and nobody read it since', () => {
    const { engine, run, sound, loopOver } = setup();
    loopOver(1, 1.4);
    engine.play(1.2);
    run(0.1);
    engine.setLoopRegion(2, 2.03);
    run(0.75); // 2.05 without the wrap; the sound is still in front of the loop
    expect(sound()).toBeCloseTo(1.95, 6);
    expect(engine.getAudibleTime()).toBeCloseTo(1.95, 6);
  });

  describe('just after a wrap, the end of the loop still heard', () => {
    const wrapped = (read = true) => {
      const made = setup();
      made.loopOver(2, 2.6);
      made.engine.play(2.3);
      made.run(0.25);
      made.engine.getAudibleTime();
      made.run(0.09); // the adapter is at 2.04, the sound at 2.54
      if (read) expect(made.engine.getAudibleTime()).toBeCloseTo(2.54, 6);
      return made;
    };

    it.each([true, false])('the loop is switched off (read before: %s)', (read) => {
      const { engine, run } = wrapped(read);
      engine.setLoopEnabled(false);
      expect(engine.getAudibleTime()).toBeCloseTo(2.54, 6);
      run(0.05);
      expect(engine.getAudibleTime()).toBeCloseTo(2.59, 6);
      run(0.02);
      expect(engine.getAudibleTime()).toBeCloseTo(2.01, 6);
      run(0.7);
      expect(engine.getAudibleTime()).toBeCloseTo(2.71, 6);
    });

    it.each([true, false])('the loop is moved or shortened (read before: %s)', (read) => {
      const { engine, run } = wrapped(read);
      engine.setLoopRegion(1, 2.2);
      expect(engine.getAudibleTime()).toBeCloseTo(2.54, 6);
      run(0.07); // 2.11 for the adapter
      expect(engine.getAudibleTime()).toBeCloseTo(2.01, 6);
      run(0.12); // wrapped from 2.2 to 1.03
      expect(engine.getAudibleTime()).toBeCloseTo(2.13, 6);
      run(0.1);
      expect(engine.getAudibleTime()).toBeCloseTo(1.03, 6);
    });

    it('a seek is where the sound goes on, with nothing left of the wrap', () => {
      const { engine, run } = wrapped();
      engine.seek(2.2);
      expect(engine.getAudibleTime()).toBe(2.2);
      run(0.05);
      expect(engine.getAudibleTime()).toBe(2.2);
      run(0.1);
      expect(engine.getAudibleTime()).toBeCloseTo(2.25, 6);
    });

    it('a seek to just before the end of the loop waits there for the sound', () => {
      const { engine, run } = wrapped();
      engine.seek(2.58);
      run(0.01);
      expect(engine.getAudibleTime()).toBe(2.58);
      run(0.08); // the adapter has wrapped; the sound has not begun
      expect(engine.getAudibleTime()).toBeCloseTo(2.58, 6);
    });

    it('a new play does not take the last position for a wrap', () => {
      const { engine, run } = wrapped();
      engine.play(2.1);
      run(0.12);
      expect(engine.getAudibleTime()).toBeCloseTo(2.12, 6);
    });

    it('a stop goes to where the play began, a pause to where Play goes on', () => {
      const stopped = wrapped().engine;
      stopped.stop();
      expect(stopped.getAudibleTime()).toBe(2.3);
      const paused = wrapped();
      paused.engine.pause();
      expect(paused.engine.getAudibleTime()).toBeCloseTo(2.04, 6);
      paused.engine.play();
      paused.run(0.15);
      expect(paused.engine.getAudibleTime()).toBeCloseTo(2.09, 6);
    });

    it('an end given to the play leaves it', () => {
      const { engine, run } = wrapped();
      engine.setPlayEnd(2.5);
      expect(engine.getAudibleTime()).toBeCloseTo(2.54, 6);
      run(0.07);
      expect(engine.getAudibleTime()).toBeCloseTo(2.01, 6);
    });
  });

  it.each([
    ['the engine', true],
    ["the adapter's own transport", false],
  ])('a loop kept in ticks, after a tempo change on %s: it goes back there', (_, told) => {
    // The adapter loops 1 to 1.3 where the engine still has 2 to 2.6.
    const { engine, context, loopOver, setPosition } = setup({ lookAhead: 0, outputLatency: 0.03 });
    loopOver(2, 2.6);
    engine.play(1.1);
    if (told) engine.setTempo(240);
    setPosition(1.29);
    context.currentTime += 0.19;
    expect(engine.getAudibleTime()).toBeCloseTo(1.26, 6);
    setPosition(1.006);
    context.currentTime += 0.016;
    const drawn = engine.getAudibleTime();
    expect(drawn).toBeGreaterThan(1.26);
    expect(drawn).toBeLessThan(1.31);
    setPosition(1.046);
    context.currentTime += 0.04;
    const next = engine.getAudibleTime();
    expect(next).toBeGreaterThan(1);
    expect(next).toBeLessThan(1.03);
  });

  it('a loop that a slower tempo has moved to later: it goes back where the adapter does', () => {
    // The adapter loops 2.2 to 2.86 where the engine still has 2 to 2.6.
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    engine.setTempo(110);
    setPosition(2.85);
    context.currentTime += 0.55;
    engine.getAudibleTime();
    setPosition(2.206);
    context.currentTime += 0.016;
    expect(engine.getAudibleTime()).toBeGreaterThan(2.7);
    setPosition(2.3);
    context.currentTime += 0.094;
    expect(engine.getAudibleTime()).toBeGreaterThan(2.19);
    setPosition(2.31);
    context.currentTime += 0.01;
    expect(engine.getAudibleTime()).toBeCloseTo(2.21, 6);
  });

  it('a faster tempo that puts the adapter past the loop: the pass is heard to where it went back', () => {
    // The loop is 1.714 to 2.229 now. Tone.js goes back from 2.41, and 2.31 is heard.
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.1);
    setPosition(2.4);
    context.currentTime += 0.3;
    engine.setTempo(140);
    expect(engine.getAudibleTime()).toBeCloseTo(2.3, 6);
    setPosition(1.7243);
    context.currentTime += 0.02;
    expect(engine.getAudibleTime()).toBeCloseTo(2.32, 3);
    setPosition(1.7743);
    context.currentTime += 0.05;
    expect(engine.getAudibleTime()).toBeCloseTo(2.37, 3);
    setPosition(1.8343);
    context.currentTime += 0.06;
    expect(engine.getAudibleTime()).toBeCloseTo(1.7343, 3);
    // The next pass is a whole one, and ends at the loop's end.
    setPosition(2.2);
    context.currentTime += 0.3657;
    engine.getAudibleTime();
    setPosition(1.735);
    context.currentTime += 0.05;
    expect(engine.getAudibleTime()).toBeCloseTo((2.6 * 120) / 140 - 0.0793, 3);
  });

  it('the native transport goes on inside the moved loop at once: the pass is heard to there', () => {
    const { engine, adapter, context, loopOver, setPosition } = setup({
      lookAhead: 0,
      outputLatency: 0.03,
    });
    loopOver(2, 2.6);
    engine.play(2.1);
    setPosition(2.4);
    context.currentTime += 0.3;
    // It moves its loop and its position inside setMusicalTime().
    Object.assign(adapter, { setMusicalTime: () => setPosition(1.8857) });
    engine.setTempo(140);
    expect(engine.getAudibleTime()).toBeCloseTo(2.37, 3);
    setPosition(1.9257);
    context.currentTime += 0.04;
    expect(engine.getAudibleTime()).toBeCloseTo(1.8957, 3);
  });

  it('a loop moved behind its old end by a tempo the engine was not told of', () => {
    // The adapter loops 3 to 3.6 where the engine still has 2 to 2.6.
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    setPosition(3.59);
    context.currentTime += 1.29;
    engine.getAudibleTime();
    setPosition(3.01);
    context.currentTime += 0.02;
    expect(engine.getAudibleTime()).toBeCloseTo(3.51, 1);
  });

  it('a loop set again after a tempo change is known again', () => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    engine.setTempo(110);
    engine.setLoopRegion(2, 2.5);
    setPosition(2.85);
    context.currentTime += 0.55;
    engine.getAudibleTime();
    setPosition(2.05);
    context.currentTime += 0.01;
    expect(engine.getAudibleTime()).toBeCloseTo(2.45, 6);
  });

  it.each([false, true])(
    'a wrap made late, still to be heard: the pass ends at the loop (a tempo change next: %s)',
    (tempo) => {
      const { engine, context, loopOver, setPosition } = setup();
      loopOver(2, 2.6);
      engine.play(2.3);
      setPosition(2.75);
      context.currentTime += 0.45;
      engine.getAudibleTime();
      setPosition(2.05);
      context.currentTime += 0.01;
      // The wrap is there when the tempo changes, so it was one of the loop before.
      if (tempo) engine.setTempo(110);
      expect(engine.getAudibleTime()).toBeCloseTo(2.55, 6);
    }
  );

  it.each([
    [
      'the loop was given inside it',
      (engine: EditorEngine) => {
        engine.play(2.3);
        engine.setLoopRegion(2, 2.6);
      },
    ],
    [
      'a seek came from past the loop',
      (engine: EditorEngine) => {
        engine.setLoopRegion(2, 2.6);
        engine.play(4);
        engine.seek(2.3);
      },
    ],
  ])('a wrap made late, where %s: the pass ends at the loop', (_, begin) => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(1, 5);
    begin(engine);
    setPosition(2.75);
    context.currentTime += 0.45;
    engine.getAudibleTime();
    setPosition(2.05);
    context.currentTime += 0.01;
    expect(engine.getAudibleTime()).toBeCloseTo(2.55, 6);
  });

  it('clocks read a block apart do not take it past the end of the loop', () => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    setPosition(2.595);
    context.currentTime += 0.29;
    engine.getAudibleTime();
    setPosition(2.001);
    context.currentTime += 0.016;
    engine.getAudibleTime();
    setPosition(2.099);
    context.currentTime += 0.098;
    expect(engine.getAudibleTime()).toBeLessThanOrEqual(2.6);
  });

  it('a position held for a while (a count-in) is no wrap', () => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(2.3);
    context.currentTime += 0.9;
    expect(engine.getAudibleTime()).toBe(2.3);
    setPosition(2.35);
    context.currentTime += 0.05;
    expect(engine.getAudibleTime()).toBe(2.3);
  });

  it('a short loop read a little behind the clock has not come round', () => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.06);
    engine.play(1);
    setPosition(1.4);
    context.currentTime += 0.4;
    engine.getAudibleTime();
    setPosition(1.41);
    context.currentTime += 0.045;
    expect(engine.getAudibleTime()).toBeCloseTo(1.31, 6);
  });

  it('a region with no length is no loop', () => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(3, 3);
    engine.play(2);
    setPosition(1);
    context.currentTime += 0.5;
    expect(engine.getAudibleTime()).toBeCloseTo(0.9, 6);
  });

  it('a play past the loop does not loop: a position that goes back is no wrap', () => {
    const { engine, context, loopOver, setPosition } = setup();
    loopOver(2, 2.6);
    engine.play(5);
    setPosition(2.05);
    context.currentTime += 0.5;
    expect(engine.getAudibleTime()).toBeCloseTo(1.95, 6);
  });

  describe('a loop set while the last of it is still heard', () => {
    /** The adapter is past the end, at 2.63, and wraps at 2.65; 2.53 is heard. */
    const atTheEnd = (looping = true) => {
      const made = setup({ late: 0.05 });
      made.engine.setLoopRegion(2, 2.6);
      made.engine.setLoopEnabled(looping);
      made.engine.play(2.2);
      made.run(0.43);
      expect(made.engine.getAudibleTime()).toBeCloseTo(2.53, 6);
      return { ...made, setLoop: vi.spyOn(made.adapter, 'setLoop') };
    };

    it('goes on looping when its start is moved', () => {
      const { engine, setLoop } = atTheEnd();
      engine.setLoopRegion(1.9, 2.6);
      expect(setLoop).toHaveBeenLastCalledWith(true, 1.9, 2.6);
    });

    it('loops when it is switched on', () => {
      const { engine, setLoop } = atTheEnd(false);
      engine.setLoopEnabled(true);
      expect(setLoop).toHaveBeenLastCalledWith(true, 2, 2.6);
    });

    it('loops when the end of the play is taken away', () => {
      const { engine, setLoop } = atTheEnd();
      engine.setPlayEnd(4);
      expect(setLoop).toHaveBeenLastCalledWith(false, 2, 2.6);
      engine.setPlayEnd();
      expect(setLoop).toHaveBeenLastCalledWith(true, 2, 2.6);
    });

    it('stays off when it was off and the end of the play is taken away', () => {
      const { engine, setLoop } = atTheEnd(false);
      engine.setPlayEnd(4);
      engine.setPlayEnd();
      expect(setLoop.mock.calls.some(([enabled]) => enabled)).toBe(false);
    });

    it('does not loop when its end is moved behind what is heard', () => {
      const { engine, setLoop } = atTheEnd();
      engine.setLoopRegion(2, 2.52);
      expect(setLoop).toHaveBeenLastCalledWith(false, 2, 2.52);
    });
  });

  it('an adapter without an audio context plays and loops', () => {
    const { engine, adapter, loopOver, setPosition } = setup();
    Object.assign(adapter, { audioContext: undefined });
    loopOver(2, 2.6);
    engine.play(2);
    setPosition(2.5);
    expect(engine.getAudibleTime()).toBeCloseTo(2.4, 6);
  });

  it('a position that goes back with no loop on is no wrap', () => {
    const { engine, context, setPosition } = setup();
    engine.play(5);
    setPosition(6);
    context.currentTime += 1;
    engine.getAudibleTime();
    setPosition(2);
    expect(engine.getAudibleTime()).toBeCloseTo(1.9, 6);
  });
});

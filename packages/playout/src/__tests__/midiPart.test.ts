import { describe, it, expect, vi, beforeEach } from 'vitest';

// The notes of a clip on the Transport (#759): where each is placed, and that
// a note Tone emits twice at one time plays once.
const parts = vi.hoisted(
  () => [] as Array<{ fire: (time: number, event: unknown) => void; events: { time: number }[] }>
);
const newTransport = vi.hoisted(() => () => ({
  state: 'started',
  toTicks: (seconds: number) => seconds * 384,
}));
const current = vi.hoisted(
  () => ({ transport: undefined as never }) as { transport: ReturnType<typeof newTransport> }
);
vi.mock('tone', () => ({
  getTransport: () => current.transport,
  Part: vi.fn().mockImplementation(function (
    fire: (time: number, event: unknown) => void,
    events: { time: number }[]
  ) {
    parts.push({ fire, events });
    return { start: vi.fn() };
  }),
}));

import { scheduleClipNotes } from '../midiPart';

const note = (time: number, duration = 0.5, midi = 60) => ({
  midi,
  name: 'C4',
  time,
  duration,
  velocity: 0.9,
});

beforeEach(() => {
  parts.length = 0;
  current.transport = newTransport();
});

describe('scheduleClipNotes', () => {
  it('places each note from the start of the clip, cut to the window', () => {
    const notes = [note(0), note(0.75), note(1.5), note(2.5)];
    scheduleClipNotes({ notes, startTime: 0, offset: 1, duration: 1 }, 10, vi.fn());
    expect(parts[0].events).toEqual([
      { time: 10, note: 'C4', midi: 60, duration: 0.25, velocity: 0.9, channel: undefined },
      { time: 10.5, note: 'C4', midi: 60, duration: 0.5, velocity: 0.9, channel: undefined },
    ]);
  });

  it('plays a note once when its tick is emitted twice at one time', () => {
    const play = vi.fn();
    scheduleClipNotes({ notes: [note(1)], startTime: 0, offset: 0, duration: 2 }, 0, play);
    const { fire, events } = parts[0];
    fire(1, events[0]);
    fire(1 + 1e-9, events[0]);
    expect(play).toHaveBeenCalledTimes(1);
    expect(play.mock.lastCall?.[1]).toBe(1);
  });

  it('plays nothing once the Transport is paused or stopped, whose late ticks still fire', () => {
    const play = vi.fn();
    scheduleClipNotes({ notes: [note(1)], startTime: 0, offset: 0, duration: 2 }, 0, play);
    const { fire, events } = parts[0];
    for (const state of ['paused', 'stopped']) {
      current.transport.state = state;
      fire(1, events[0]);
    }
    expect(play).not.toHaveBeenCalled();
    current.transport.state = 'started';
    fire(1, events[0]);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('asks the Transport it is on: an offline render has its own', () => {
    const play = vi.fn();
    scheduleClipNotes({ notes: [note(1)], startTime: 0, offset: 0, duration: 2 }, 0, play);
    // The page's own is current again while the render runs.
    current.transport = { ...current.transport, state: 'stopped' };
    parts[0].fire(1, parts[0].events[0]);
    expect(play).toHaveBeenCalledTimes(1);
  });

  it('plays it again when a loop comes back to it', () => {
    const play = vi.fn();
    scheduleClipNotes({ notes: [note(1)], startTime: 0, offset: 0, duration: 2 }, 0, play);
    const { fire, events } = parts[0];
    fire(1, events[0]);
    fire(1.05, events[0]);
    expect(play.mock.calls.map(([, time]) => time)).toEqual([1, 1.05]);
  });

  it('plays two equal notes at one time, both', () => {
    const play = vi.fn();
    const notes = [note(1), note(1)];
    scheduleClipNotes({ notes, startTime: 0, offset: 0, duration: 2 }, 0, play);
    parts[0].events.forEach((event) => parts[0].fire(1, event));
    expect(play).toHaveBeenCalledTimes(2);
  });
});

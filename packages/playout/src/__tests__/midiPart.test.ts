import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getTransport, setContext, version } from 'tone';
import { scheduleClipNotes } from '../midiPart';
import { songTempo } from '../songTempo';
import { newPage, type Page } from './helpers/song';

/** The notes of a clip on the Transport (#759). Real Tone.js at its own 120 bpm. */
const note = (time: number, duration = 0.5, midi = 60) => ({
  midi,
  name: 'C4',
  time,
  duration,
  velocity: 0.9,
});

let page: Page;
beforeEach(async () => {
  page = await newPage();
});

const player = { onPass: () => {}, onStop: () => {}, onEnd: () => {} };
/** A play of the song, and the context time its 0 is heard at. */
function play(from = 0, loop: { start: number; end: number } | null = null): number {
  const time = page.transport.now();
  songTempo().start(player, { ...player, time, seconds: from, loop });
  return time - from;
}

describe('scheduleClipNotes', () => {
  it('places each note from the start of the clip, cut to the window', () => {
    const heard = vi.fn();
    const notes = [note(0), note(0.75), note(1.5), note(2.5)];
    scheduleClipNotes({ notes, startTime: 0, offset: 1, duration: 1 }, 2, heard);
    const start = play(1);
    page.advance(4);
    const played = { note: 'C4', midi: 60, velocity: 0.9 };
    expect(heard.mock.calls).toEqual([
      [expect.objectContaining({ ...played, duration: 0.25 }), expect.closeTo(start + 2, 9)],
      [expect.objectContaining({ ...played, duration: 0.5 }), expect.closeTo(start + 2.5, 9)],
    ]);
  });

  it('a note between two ticks is on time, not on the nearest tick', () => {
    const heard = vi.fn();
    scheduleClipNotes({ notes: [note(1.00123)], startTime: 0, offset: 0, duration: 2 }, 0, heard);
    const start = play();
    page.advance(2);
    expect(heard).toHaveBeenCalledTimes(1);
    expect(heard).toHaveBeenCalledWith(expect.anything(), expect.closeTo(start + 1.00123, 9));
  });

  // Tone 15.1 calls the events of a tick on the edge of an update in both updates.
  it('plays a note once when its tick is emitted twice at one time', () => {
    const heard = vi.fn();
    const twice = vi.fn();
    scheduleClipNotes({ notes: [note(1)], startTime: 0, offset: 0, duration: 2 }, 0, heard);
    page.transport.schedule(twice, 1);
    const start = play();
    page.raw.currentTime = start + 1 - 0.1 + 1e-12;
    page.context.emit('tick');
    page.advance(0.2);
    expect(twice).toHaveBeenCalledTimes(version.startsWith('15.1.') ? 2 : 1);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('is on the Transport it was made on: an offline render has its own', () => {
    const heard = vi.fn();
    scheduleClipNotes({ notes: [note(1)], startTime: 0, offset: 0, duration: 2 }, 0, heard);
    const { transport } = page;
    play();
    const other = new (page.context.constructor as typeof import('tone').Context)({
      context: new (page.raw.constructor as new () => never)(),
      clockSource: 'offline',
    });
    setContext(other);
    expect(getTransport()).not.toBe(transport);
    page.advance(2);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('plays it again when a loop comes back to it, two equal ones both', () => {
    const heard = vi.fn();
    const notes = [note(1), note(1)];
    scheduleClipNotes({ notes, startTime: 0, offset: 0, duration: 2 }, 0, heard);
    const start = play(0.9, { start: 0.9, end: 1.1 });
    page.advance(0.55);
    expect(heard.mock.calls.map(([, time]) => Number((time - start).toFixed(6)))).toEqual([
      1, 1, 1.2, 1.2, 1.4, 1.4,
    ]);
  });

  it('is off the Transport once it is disposed', () => {
    const heard = vi.fn();
    const notes = [note(1)];
    const made = scheduleClipNotes({ notes, startTime: 0, offset: 0, duration: 2 }, 0, heard);
    play();
    made.dispose();
    page.advance(2);
    expect(heard).not.toHaveBeenCalled();
  });
});

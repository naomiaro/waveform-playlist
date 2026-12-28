import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAnnotationStore } from '../annotations/store';
import { resetOldTicksWarnings, warnOfOldTicks } from '../oldTicks';
import { createClipFromSeconds } from '../types';
import { createMidiClip } from '../midiClip';

describe('a time in ticks that is left over', () => {
  let warn: ReturnType<typeof vi.spyOn>;
  beforeEach(() => {
    resetOldTicksWarnings();
    warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });
  afterEach(() => warn.mockRestore());

  it('warns once for each kind of item, and names the new field', () => {
    warnOfOldTicks({ startTick: 0 }, 'clip');
    warnOfOldTicks({ durationTicks: 5 }, 'clip');
    warnOfOldTicks({ endTick: 960 }, 'annotation');
    expect(warn).toHaveBeenCalledTimes(2);
    expect(warn.mock.calls[0][0]).toMatch(/startTick of a clip is not read.*Give startBeat/);
    expect(warn.mock.calls[1][0]).toMatch(/endTick of an annotation is not read.*Give endBeat/);
  });

  it('says nothing for an item without one, or with an empty one', () => {
    warnOfOldTicks({ start: 1, startBeat: 2, startTick: undefined, endTick: null }, 'clip');
    expect(warn).not.toHaveBeenCalled();
  });

  it('an annotation and a clip load at their seconds', () => {
    const old = { id: 'a', start: 1, end: 2, lines: [], startTick: 0, endTick: 960 };
    expect(createAnnotationStore([old]).getAnnotations()[0]).toMatchObject({ start: 1, end: 2 });
    const clip = createClipFromSeconds({ start: 3, sourceDuration: 1, startTick: 7 } as never);
    expect([clip.start, clip.startBeat]).toEqual([3, undefined]);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('a MIDI clip too', () => {
    createMidiClip({ midiNotes: [], start: 1, offsetTicks: 5 } as never);
    expect(warn).toHaveBeenCalledTimes(1);
  });
});

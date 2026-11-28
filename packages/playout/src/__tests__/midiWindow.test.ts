import { describe, it, expect } from 'vitest';
import { noteInWindow } from '../midiWindow';

// A window from 1 s to 2 s into the notes: the right half of a clip split at 1 s.
const window = { offset: 1, duration: 1 };

describe('noteInWindow (#838)', () => {
  it('a note inside the window keeps its length; start is counted from the window start', () => {
    expect(noteInWindow({ time: 1.25, duration: 0.5 }, window)).toEqual({
      start: 0.25,
      duration: 0.5,
    });
  });

  it('a note that starts before the window starts at the window start, for the part inside', () => {
    expect(noteInWindow({ time: 0.75, duration: 0.5 }, window)).toEqual({
      start: 0,
      duration: 0.25,
    });
  });

  it('a note that ends after the window is cut at its end', () => {
    expect(noteInWindow({ time: 1.75, duration: 1 }, window)).toEqual({
      start: 0.75,
      duration: 0.25,
    });
  });

  it('a note longer than the window on both sides sounds for the whole window', () => {
    expect(noteInWindow({ time: 0.5, duration: 3 }, window)).toEqual({ start: 0, duration: 1 });
  });

  it('a note wholly before or after the window, or ending exactly at its start, is not inside', () => {
    expect(noteInWindow({ time: 0.25, duration: 0.5 }, window)).toBeNull();
    expect(noteInWindow({ time: 2.5, duration: 0.5 }, window)).toBeNull();
    expect(noteInWindow({ time: 0.5, duration: 0.5 }, window)).toBeNull();
    expect(noteInWindow({ time: 2, duration: 0.5 }, window)).toBeNull();
  });
});

import { describe, it, expect } from 'vitest';
import { noteInWindow } from '../midiWindow';

// The clip is a second long; a note's start counts from the clip's.
describe('noteInWindow (#838)', () => {
  it('a note inside the clip is as it is', () => {
    expect(noteInWindow({ start: 0.25, duration: 0.5 }, 1)).toEqual({ start: 0.25, duration: 0.5 });
  });

  it('a note that starts before the clip starts with it, for the part inside', () => {
    expect(noteInWindow({ start: -0.25, duration: 0.5 }, 1)).toEqual({ start: 0, duration: 0.25 });
  });

  it('a note that ends after the clip is cut at its end', () => {
    expect(noteInWindow({ start: 0.75, duration: 1 }, 1)).toEqual({ start: 0.75, duration: 0.25 });
  });

  it('a note longer than the clip on both sides sounds for the whole clip', () => {
    expect(noteInWindow({ start: -0.5, duration: 3 }, 1)).toEqual({ start: 0, duration: 1 });
  });

  it('a note wholly before or after the clip, or that only touches it, is not inside', () => {
    expect(noteInWindow({ start: -0.75, duration: 0.5 }, 1)).toBeNull();
    expect(noteInWindow({ start: 1.5, duration: 0.5 }, 1)).toBeNull();
    expect(noteInWindow({ start: -0.5, duration: 0.5 }, 1)).toBeNull();
    expect(noteInWindow({ start: 1, duration: 0.5 }, 1)).toBeNull();
  });

  it('a note that is inside by a rounding error is not', () => {
    expect(noteInWindow({ start: -0.5, duration: 0.5 + 1e-12 }, 1)).toBeNull();
    expect(noteInWindow({ start: 1 - 1e-9, duration: 0.5 }, 1)).toBeNull();
  });
});

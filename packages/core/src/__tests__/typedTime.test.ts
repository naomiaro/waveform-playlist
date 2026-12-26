import { describe, it, expect } from 'vitest';
import { readTypedTime } from '../clips/typedTime';

describe('readTypedTime', () => {
  it('is the time that was typed', () => {
    expect(readTypedTime('1:02.5', 4)).toEqual({ kind: 'time', seconds: 62.5 });
  });

  it('is nothing for the text the field shows, and for the time it has', () => {
    expect(readTypedTime('0:04.123', 4.12345)).toEqual({ kind: 'same' });
    expect(readTypedTime('4.12345', 4.12345)).toEqual({ kind: 'same' });
  });

  it('is exactly the time that was typed, also where the field shows the same', () => {
    expect(readTypedTime('4.123', 4.12345)).toEqual({ kind: 'time', seconds: 4.123 });
  });

  it('is unreadable for text that is no time', () => {
    expect(readTypedTime('soon', 4)).toEqual({ kind: 'unreadable' });
    expect(readTypedTime('', 4)).toEqual({ kind: 'unreadable' });
  });
});

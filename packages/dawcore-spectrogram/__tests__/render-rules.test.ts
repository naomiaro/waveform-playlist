import { describe, it, expect } from 'vitest';
import {
  clipErrorAction,
  clipAudioChanges,
  drawHoldsUpScreen,
  SpectrogramAbortError,
} from '../src';

// The rules both editors' spectrograms follow (#1003): the orchestrator
// (`<daw-editor>`) and the React `Spectrogramprovider` call these.
describe('clipErrorAction', () => {
  it('a pass that is no longer current ends, whatever the error', () => {
    expect(clipErrorAction(new SpectrogramAbortError(), false)).toBe('end-pass');
    expect(clipErrorAction(new Error('worker error'), false)).toBe('end-pass');
  });

  it('an abort in the current pass skips the clip only', () => {
    expect(clipErrorAction(new SpectrogramAbortError(), true)).toBe('next-clip');
  });

  it('any other error in the current pass is reported', () => {
    expect(clipErrorAction(new Error('worker error'), true)).toBe('report');
    expect(clipErrorAction('a string', true)).toBe('report');
  });
});

describe('clipAudioChanges', () => {
  const a = { name: 'a' };
  const b = { name: 'b' };

  it('a clip not seen before with audio is added', () => {
    expect(clipAudioChanges(new Map(), new Map([['c1', a]]))).toEqual({
      added: ['c1'],
      replaced: [],
      dropped: [],
      removed: [],
    });
  });

  it('a clip whose audio is another buffer is replaced', () => {
    expect(clipAudioChanges(new Map([['c1', a]]), new Map([['c1', b]]))).toEqual({
      added: [],
      replaced: ['c1'],
      dropped: [],
      removed: [],
    });
  });

  it('a clip whose audio arrives after it was seen without audio is replaced', () => {
    expect(clipAudioChanges(new Map([['c1', null]]), new Map([['c1', a]]))).toEqual({
      added: [],
      replaced: ['c1'],
      dropped: [],
      removed: [],
    });
  });

  it('a clip seen with audio that is gone is removed; one seen without audio is not', () => {
    const previous = new Map<string, typeof a | null>([
      ['gone', a],
      ['bare-gone', null],
    ]);
    expect(clipAudioChanges(previous, new Map())).toEqual({
      added: [],
      replaced: [],
      dropped: [],
      removed: ['gone'],
    });
  });

  it('a clip seen with audio that now has none is dropped', () => {
    expect(clipAudioChanges(new Map([['c1', a]]), new Map([['c1', null]]))).toEqual({
      added: [],
      replaced: [],
      dropped: ['c1'],
      removed: [],
    });
  });

  it('the same audio and a clip without audio are no change; a gone clip is removed', () => {
    const previous = new Map<string, typeof a | null>([
      ['same', a],
      ['bare', null],
      ['gone', b],
    ]);
    const current = new Map<string, typeof a | null>([
      ['same', a],
      ['bare', null],
      ['new-bare', null],
    ]);
    expect(clipAudioChanges(previous, current)).toEqual({
      added: [],
      replaced: [],
      dropped: [],
      removed: ['gone'],
    });
  });
});

describe('drawHoldsUpScreen', () => {
  it.each([
    // on screen, beyond the buffer, another waits on screen → stop
    [true, false, false, false],
    [true, false, true, false],
    [true, true, false, true],
    [true, true, true, true],
    [false, false, false, false],
    [false, true, false, false],
    [false, false, true, true],
    [false, true, true, true],
  ])('on screen %s, beyond the buffer %s, another waits %s: %s', (...given) => {
    const [isOnScreen, isBeyondBuffer, isScreenWaiting, isStopped] = given;
    expect(drawHoldsUpScreen({ isOnScreen, isBeyondBuffer, isScreenWaiting })).toBe(isStopped);
  });
});

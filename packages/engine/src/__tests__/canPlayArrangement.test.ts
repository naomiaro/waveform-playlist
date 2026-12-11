import { describe, expect, it } from 'vitest';
import { canPlayArrangement } from '../arrangement';

describe('canPlayArrangement: the first ready rule of both editors', () => {
  it('is false before an engine is attached, whatever has loaded', () => {
    expect(
      canPlayArrangement({ hasBeenReady: false, engineAttached: false, pendingSources: 0 })
    ).toBe(false);
  });

  it('is false while a source is pending, with an engine', () => {
    expect(
      canPlayArrangement({ hasBeenReady: false, engineAttached: true, pendingSources: 1 })
    ).toBe(false);
  });

  it('is true with an engine and nothing pending: the first ready', () => {
    expect(
      canPlayArrangement({ hasBeenReady: false, engineAttached: true, pendingSources: 0 })
    ).toBe(true);
  });

  it('stays true after the first ready, through a rebuild and a later load', () => {
    expect(
      canPlayArrangement({ hasBeenReady: true, engineAttached: false, pendingSources: 3 })
    ).toBe(true);
  });
});

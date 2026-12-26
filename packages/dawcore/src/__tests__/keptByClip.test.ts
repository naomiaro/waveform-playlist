import { describe, expect, it, vi } from 'vitest';
import { KeptByClip } from '../workers/keptByClip';

describe('KeptByClip', () => {
  const clip = { id: 'c' };

  it('makes a value once for a clip and a key', () => {
    const kept = new KeptByClip<object>();
    const make = vi.fn(() => ({}));
    const first = kept.get(clip, [1, 2], make);
    expect(kept.get(clip, [1, 2], make)).toBe(first);
    expect(make).toHaveBeenCalledTimes(1);
    expect(kept.get(clip, [1, 3], make)).not.toBe(first);
    expect(make).toHaveBeenCalledTimes(2);
  });

  it('makes it again for the clip after an edit, and keeps only that one', () => {
    const kept = new KeptByClip<object>();
    const first = kept.get(clip, [], () => ({}));
    expect(kept.get({ ...clip }, [], () => ({}))).not.toBe(first);
    expect(kept.size).toBe(1);
    expect(kept.get(clip, [], () => ({}))).not.toBe(first);
  });

  it('keeps nothing of times that are no clip', () => {
    const kept = new KeptByClip<object>();
    const first = kept.get(clip, [], () => ({}));
    kept.get({}, [], () => ({}));
    expect(kept.size).toBe(1);
    expect(kept.get(clip, [], () => ({}))).toBe(first);
  });

  it('drops the clips that are gone', () => {
    const kept = new KeptByClip<object>();
    kept.get(clip, [], () => ({}));
    kept.get({ id: 'd' }, [], () => ({}));
    kept.keepOnly(new Set(['d']));
    expect(kept.size).toBe(1);
    const make = vi.fn(() => ({}));
    kept.get({ id: 'c' }, [], make);
    expect(make).toHaveBeenCalled();
  });
});

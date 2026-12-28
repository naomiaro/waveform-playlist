// @vitest-environment jsdom
import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { createArrangement } from '@waveform-playlist/engine';
import { useMusicalTime } from '../hooks/useMusicalTime';
import * as webAudio from '../web-audio';
import { makeClip, makeTrack } from './trimPreviewFixtures';

const at = (bpm: number) => ({ ppqn: 960, tempos: [{ tick: 0, bpm }], meters: [] });

describe('useMusicalTime', () => {
  it('gives the tempo of an arrangement with no tracks, and follows it', () => {
    const arrangement = createArrangement();
    const { result } = renderHook(() => useMusicalTime(arrangement));
    expect(result.current).toBe(arrangement.musicalTime);
    act(() => arrangement.setMusicalTime(at(90), { undoable: true }));
    expect(result.current.tempos).toMatchObject([{ tick: 0, bpm: 90 }]);
    act(() => arrangement.undo());
    expect(result.current.tempos).toEqual([]);
  });

  it('does not render for an edit of the tracks', () => {
    const arrangement = createArrangement();
    let renders = 0;
    renderHook(() => {
      renders++;
      return useMusicalTime(arrangement);
    });
    act(() => arrangement.addTrack(makeTrack('t', [makeClip('a', 0, 1)])));
    expect(arrangement.getTracks()).toHaveLength(1);
    expect(renders).toBe(1);
  });

  it('follows another arrangement', () => {
    const [first, second] = [createArrangement(), createArrangement()];
    second.setMusicalTime(at(70));
    const { result, rerender } = renderHook((arrangement) => useMusicalTime(arrangement), {
      initialProps: first,
    });
    rerender(second);
    expect(result.current).toBe(second.musicalTime);
    act(() => second.setMusicalTime(at(80)));
    expect(result.current.tempos[0].bpm).toBe(80);
  });

  it('is exported', () => {
    expect(webAudio.useMusicalTime).toBe(useMusicalTime);
  });
});

// @vitest-environment jsdom
import './jsdom-polyfills';
import { describe, it, expect, vi } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import type { EditorEngine } from '@waveform-playlist/engine';
import { useMasterVolume } from '../hooks/useMasterVolume';

describe('useMasterVolume numeric validation (#985)', () => {
  it.each([
    ['NaN', NaN, TypeError],
    ['Infinity', Infinity, TypeError],
    ['-Infinity', -Infinity, TypeError],
    ['string', '0.5' as unknown as number, TypeError],
    ['negative', -0.25, RangeError],
  ] as const)(
    'rejects %s before updating state, ref or engine',
    (_label, badVolume, ErrorClass) => {
      const setMasterVolumeSpy = vi.fn();
      const engineRef = {
        current: { setMasterVolume: setMasterVolumeSpy } as unknown as EditorEngine,
      };
      const { result } = renderHook(() => useMasterVolume({ engineRef, initialVolume: 0.8 }));

      expect(() => {
        act(() => {
          result.current.setMasterVolume(badVolume);
        });
      }).toThrow(ErrorClass);

      expect(result.current.masterVolume).toBe(0.8);
      expect(result.current.masterVolumeRef.current).toBe(0.8);
      expect(setMasterVolumeSpy).not.toHaveBeenCalled();
    }
  );

  it('normalizes -0 to 0 and forwards valid volume to the engine', () => {
    const setMasterVolumeSpy = vi.fn();
    const engineRef = {
      current: { setMasterVolume: setMasterVolumeSpy } as unknown as EditorEngine,
    };
    const { result } = renderHook(() => useMasterVolume({ engineRef }));

    act(() => {
      result.current.setMasterVolume(-0);
    });

    expect(Object.is(result.current.masterVolume, 0)).toBe(true);
    expect(Object.is(result.current.masterVolumeRef.current, 0)).toBe(true);
    expect(Object.is(setMasterVolumeSpy.mock.calls[0]?.[0], 0)).toBe(true);
  });
});

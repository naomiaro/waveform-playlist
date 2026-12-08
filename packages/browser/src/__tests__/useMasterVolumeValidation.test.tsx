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

  it('names a numeric string as a string, not as the number it holds (#1156)', () => {
    const engineRef = { current: null };
    const { result } = renderHook(() => useMasterVolume({ engineRef, initialVolume: 0.8 }));
    expect(() => result.current.setMasterVolume('0.5' as unknown as number)).toThrow(
      'volume must be a finite number >= 0, got the string "0.5"'
    );
  });

  it('forwards a valid volume to the ref, the state and the engine', () => {
    const setMasterVolumeSpy = vi.fn();
    const engineRef = {
      current: { setMasterVolume: setMasterVolumeSpy } as unknown as EditorEngine,
    };
    const { result } = renderHook(() => useMasterVolume({ engineRef }));

    act(() => {
      result.current.setMasterVolume(0);
    });

    expect(result.current.masterVolume).toBe(0);
    expect(result.current.masterVolumeRef.current).toBe(0);
    expect(setMasterVolumeSpy).toHaveBeenLastCalledWith(0);
  });
});

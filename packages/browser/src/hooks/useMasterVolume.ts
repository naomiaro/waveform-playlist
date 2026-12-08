import { useState, useCallback, useRef, type RefObject } from 'react';
import type { EditorEngine } from '@waveform-playlist/engine';
import { shownValue } from '@waveform-playlist/core';

export interface UseMasterVolumeProps {
  engineRef: RefObject<EditorEngine | null>;
  initialVolume?: number; // linear gain, 0 or more (as a Web Audio GainNode)
}

export interface MasterVolumeControls {
  masterVolume: number;
  setMasterVolume: (volume: number) => void;
  /** Ref holding the current masterVolume for seeding a fresh engine. */
  masterVolumeRef: React.RefObject<number>;
}

/**
 * The master volume. This hook owns it (#826): the setter writes it here,
 * engine or not, and hands it to the engine there is, which gives it to its
 * adapter. The provider gives each new engine the value from the ref.
 * Nothing is read back from an engine.
 */
export function useMasterVolume({
  engineRef,
  initialVolume = 1.0,
}: UseMasterVolumeProps): MasterVolumeControls {
  const [masterVolume, setMasterVolumeState] = useState(initialVolume);

  // The value outside render: what a new engine is given.
  const masterVolumeRef = useRef(initialVolume);

  const setMasterVolume = useCallback(
    (volume: number) => {
      // Number.isFinite does not convert: a string or null is refused too.
      if (!Number.isFinite(volume)) {
        throw new TypeError(
          `[waveform-playlist] setMasterVolume: volume must be a finite number >= 0, got ${shownValue(volume)}`
        );
      }
      if (volume < 0) {
        throw new RangeError(
          `[waveform-playlist] setMasterVolume: volume must be >= 0, got ${shownValue(volume)}`
        );
      }
      masterVolumeRef.current = volume;
      setMasterVolumeState(volume);
      engineRef.current?.setMasterVolume(volume);
    },
    [engineRef]
  );

  return {
    masterVolume,
    setMasterVolume,
    masterVolumeRef,
  };
}

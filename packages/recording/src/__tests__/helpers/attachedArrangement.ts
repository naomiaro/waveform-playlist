/**
 * An arrangement an engine has been attached to, as under `WebAudioProvider`:
 * its first ready (`canPlay`, #1203) comes in a microtask once nothing is
 * pending, and a take is refused before it. The time base goes in through
 * the arrangement's versioned attach key, as an `EditorEngine` does.
 */
import {
  createArrangement,
  type Arrangement,
  type attachPlayback,
} from '@waveform-playlist/engine';

const TIME_BASE_KEY = Symbol.for('@waveform-playlist/engine/arrangement/time-base/v11');

export function attachedArrangement(
  options?: Parameters<typeof createArrangement>[0],
  /** How the engine plays it. */
  playback?: Parameters<typeof attachPlayback>[1]
): Arrangement {
  const arrangement = createArrangement(options);
  const attach = (arrangement as unknown as Record<symbol, (timeBase: unknown) => () => void>)[
    TIME_BASE_KEY
  ];
  attach.call(arrangement, {
    ppqn: 960,
    secondsToTicks: (seconds: number) => seconds * 1920,
    ticksToSeconds: (tick: number) => tick / 1920,
    playback,
  });
  return arrangement;
}

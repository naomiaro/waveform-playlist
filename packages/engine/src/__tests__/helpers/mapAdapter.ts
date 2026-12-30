// An adapter that is told the tempos and time signatures, as the native transport's.
import { vi } from 'vitest';
import { tempoOf, type MusicalTime } from '@waveform-playlist/core';
import type { Arrangement } from '../../arrangement';
import { BeatsEngine as EditorEngine } from './beatsEngine';
import type { PlayoutAdapter } from '../../types';

export const single = (bpm: number): MusicalTime => ({ tempos: [{ beat: 0, bpm }], meters: [] });

export interface MapAdapter extends PlayoutAdapter {
  setMusicalTime(time: MusicalTime | null): void;
  /** What it plays: the lists it was told last. */
  readonly time: MusicalTime;
  /** Where it plays a beat. */
  beatToSeconds(beat: number): number;
  /** What reached it, in order: `time`, `let go`, `tracks <n>`. */
  readonly log: string[];
}

export function mapAdapter(): MapAdapter {
  const log: string[] = [];
  let time: MusicalTime = { tempos: [], meters: [] };
  return {
    audioContext: { sampleRate: 48000, currentTime: 0 } as unknown as AudioContext,
    log,
    init: () => Promise.resolve(),
    setTracks: (tracks) => void log.push(`tracks ${tracks.length}`),
    play: () => undefined,
    pause: () => undefined,
    stop: () => undefined,
    seek: () => undefined,
    getCurrentTime: () => 0,
    isPlaying: () => false,
    setMasterVolume: () => undefined,
    setTrackVolume: () => undefined,
    setTrackMute: () => undefined,
    setTrackSolo: () => undefined,
    setTrackPan: () => undefined,
    setLoop: () => undefined,
    dispose: vi.fn(),
    setMusicalTime: (next) => {
      log.push(next ? 'time' : 'let go');
      if (next) time = next;
    },
    get time() {
      return time;
    },
    beatToSeconds: (beat) => tempoOf(time).beatToSeconds(beat),
  };
}

/** `adapter`, but it throws when it is told `bpm`. */
export function throwsAt(bpm: number, adapter = mapAdapter()): MapAdapter {
  const { setMusicalTime } = adapter;
  adapter.setMusicalTime = (time) => {
    if (time?.tempos[0]?.bpm === bpm) throw new Error('no tempo');
    setMusicalTime(time);
  };
  return adapter;
}

/** An engine on `arrangement`, which is at `bpm` by then. */
export function playAt(arrangement: Arrangement, bpm: number): EditorEngine {
  arrangement.setMusicalTime(single(bpm));
  return new EditorEngine({ adapter: mapAdapter(), arrangement });
}

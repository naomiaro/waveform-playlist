// An adapter with a tempo map and `musicalTime`, as the native transport's:
// jumps only (a gradual change is played as a jump, and handed on as it is).
import { vi } from 'vitest';
import type { MusicalTime, TempoChange } from '@waveform-playlist/core';
import type { PlayoutAdapter } from '../../types';

const DEFAULT_TEMPO: TempoChange = { tick: 0, bpm: 120 };

export interface MapAdapter extends PlayoutAdapter {
  musicalTime: MusicalTime;
  setTempo: (bpm: number, atTick?: number) => boolean;
  ticksToSeconds: (tick: number) => number;
  /** What reached it, in order. */
  log: string[];
}

/** `own`: what the app set on it before the engine got it. */
export function mapAdapter(own: Partial<MusicalTime> = {}, ppqn = 960): MapAdapter {
  const log: string[] = [];
  let time: MusicalTime = { tempos: [], meters: [], ...own };
  const map = () => (time.tempos.length > 0 ? time.tempos : [DEFAULT_TEMPO]);
  const at = (tempos: readonly TempoChange[], tick: number) =>
    tempos.reduce((seconds, { tick: from, bpm }, i) => {
      const to = Math.min(tick, tempos[i + 1]?.tick ?? Infinity);
      return seconds + (Math.max(0, to - from) * 60) / (bpm * ppqn);
    }, 0);
  const ticksToSeconds = (tick: number) => at(map(), tick);
  const secondsToTicksExact = (seconds: number) => {
    const from =
      [...map()].reverse().find(({ tick }) => ticksToSeconds(tick) <= seconds) ?? map()[0];
    return from.tick + ((seconds - ticksToSeconds(from.tick)) * from.bpm * ppqn) / 60;
  };
  const adapter = {
    audioContext: { sampleRate: 48000, currentTime: 0 } as unknown as AudioContext,
    ppqn,
    log,
    init: () => Promise.resolve(),
    setTracks: (tracks: readonly unknown[]) => log.push(`tracks ${tracks.length}`),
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
    get musicalTime() {
      return time;
    },
    set musicalTime(next: MusicalTime) {
      log.push('musicalTime');
      time = next;
    },
    setTempo: (bpm: number, atTick?: number) => {
      log.push(`tempo ${bpm}`);
      if (atTick === undefined && time.tempos.length > 1) return false;
      const tick = atTick ?? 0;
      const rest = map().filter((tempo) => tempo.tick !== tick);
      const tempos = [...rest, { tick, bpm }].sort((a, b) => a.tick - b.tick);
      time = { ...time, tempos };
      return true;
    },
    ticksToSeconds,
    secondsToTicks: (seconds: number) => Math.round(secondsToTicksExact(seconds)),
    secondsToTicksExact,
  };
  return adapter as unknown as MapAdapter;
}

import { tempoOf } from '@waveform-playlist/core';
import type { SnapTempo } from '@waveform-playlist/core';

/** One tempo from the start, in 4/4: what the edit functions take as the song's. */
export const steadyTempo = (bpm = 120, ppqn = 960): SnapTempo =>
  tempoOf({ ppqn, tempos: [{ tick: 0, bpm }], meters: [] }, ppqn);

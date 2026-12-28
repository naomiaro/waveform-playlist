import { tempoOf } from '@waveform-playlist/core';
import type { SongTempo } from '@waveform-playlist/core';

/** One tempo from the start, in 4/4: what the edit functions take as the song's. */
export const steadyTempo = (bpm = 120): SongTempo => tempoOf({ tempos: [{ beat: 0, bpm }] });

/** The tempo of an arrangement that was given none: 120 bpm, a beat is half a second. */
import type { MusicalTime } from '@waveform-playlist/core';
import { songTempoOf } from '@waveform-playlist/engine';

export const MUSICAL_TIME: MusicalTime = { ppqn: 960, tempos: [], meters: [] };
export const TEMPO = songTempoOf({ musicalTime: MUSICAL_TIME });

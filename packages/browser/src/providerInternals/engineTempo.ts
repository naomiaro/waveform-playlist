import { tempoOf, type SnapTempo } from '@waveform-playlist/core';
import type { Arrangement, EditorEngine } from '@waveform-playlist/engine';

/** The tempo of the arrangement `engine` plays, in the ticks of that engine. */
export const engineTempo = (engine: EditorEngine, arrangement: Arrangement): SnapTempo =>
  tempoOf(arrangement.musicalTime, engine.getState().ppqn);

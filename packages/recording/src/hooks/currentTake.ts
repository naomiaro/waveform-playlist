/**
 * The take `useIntegratedRecording` is recording, one object from the call to
 * `startRecording()` until it is saved or dropped: what the capture needs to
 * save it, and the `RecordingTake` the arrangement holds (#1294).
 */
import { createValueSource } from '@waveform-playlist/core';
import type { RecordingTake, TakePhase } from '@waveform-playlist/engine';

export interface CurrentTake {
  /** The take lands here whatever is selected when it stops. */
  readonly trackId: string;
  /** As given to `startRecording()`. */
  readonly clipName: string | null;
  /** Where on the timeline it began, in seconds; set when the capture is due. */
  startTime: number;
  /** A pause made while it was starting: it starts paused. */
  pauseWanted: boolean;
  /** The one end of the take: a second stop returns it. */
  ended: Promise<void> | null;
  /** Takes it out of the arrangement. */
  remove: () => void;
  readonly take: RecordingTake;
  readonly publishPhase: (phase: TakePhase) => void;
}

/** What the capture does when the arrangement's take is told to. */
export interface TakeActions {
  pause(current: CurrentTake): void;
  resume(current: CurrentTake): void;
  stop(current: CurrentTake): Promise<void>;
}

export function createCurrentTake(
  trackId: string,
  clipName: string | null,
  actions: TakeActions
): CurrentTake {
  const { source: phase, publish: publishPhase } = createValueSource<TakePhase>('starting');
  const current: CurrentTake = {
    trackId,
    clipName,
    startTime: 0,
    pauseWanted: false,
    ended: null,
    remove: () => {},
    publishPhase,
    take: {
      trackId,
      phase,
      pause: () => actions.pause(current),
      resume: () => actions.resume(current),
      stop: () => actions.stop(current),
    },
  };
  return current;
}

export const phaseOf = (current: CurrentTake): TakePhase => current.take.phase.getSnapshot();

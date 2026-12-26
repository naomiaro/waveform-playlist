/**
 * The take `useIntegratedRecording` is recording, one object from the call to
 * `startRecording()` until it is saved or dropped: what the capture needs to
 * save it, and the `RecordingTake` the arrangement holds (#1294).
 */
import type { TrackId } from '@waveform-playlist/core';
import { createValueSource } from '@waveform-playlist/core';
import type { Arrangement, RecordingTake, TakePhase } from '@waveform-playlist/engine';

export interface CurrentTake {
  /** The take is saved here, whatever arrangement the hook is given since. */
  readonly arrangement: Arrangement;
  /** The take lands here whatever is selected when it stops. */
  readonly trackId: TrackId;
  /** The track's name as the take started: for a report once the track is gone. */
  readonly trackName: string;
  /** As given to `startRecording()`. */
  readonly clipName: string | null;
  /** Where on the timeline it began, in seconds: the place the preview is
   *  drawn at (`recordingStartSample`); set when the capture begins. */
  start: number;
  /** When its first sample was captured, from the worklet's messages. */
  captureStart: ReturnType<RecordingTake['captureStart']>;
  /** The one end of the take: a second stop returns it. */
  ended: Promise<void> | null;
  /** Takes it out of the arrangement. */
  remove: () => void;
  readonly take: RecordingTake;
  readonly publishPhase: (phase: TakePhase) => void;
}

export function createCurrentTake(
  {
    arrangement,
    trackId,
    trackName,
    clipName,
  }: Pick<CurrentTake, 'arrangement' | 'trackId' | 'trackName' | 'clipName'>,
  stop: (current: CurrentTake) => Promise<void>
): CurrentTake {
  const { source: phase, publish: publishPhase } = createValueSource<TakePhase>('starting');
  const current: CurrentTake = {
    arrangement,
    trackId,
    trackName,
    clipName,
    start: 0,
    captureStart: null,
    ended: null,
    remove: () => {},
    publishPhase,
    take: {
      trackId,
      phase,
      captureStart: () => current.captureStart,
      stop: () => stop(current),
    },
  };
  return current;
}

export const phaseOf = (current: CurrentTake): TakePhase => current.take.phase.getSnapshot();

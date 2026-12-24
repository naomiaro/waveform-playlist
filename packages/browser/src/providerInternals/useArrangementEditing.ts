/**
 * useArrangementEditing
 *
 * The editor actions of `WebAudioProvider` that change the
 * arrangement (#812): the mixer setters, `reorderTrack`, `undo` and `redo`.
 * Each asks the arrangement, which owns the tracks,
 * the mix and the history, and works whether an engine is attached or not;
 * the engine follows the arrangement. The mixer setters pass the
 * arrangement's `MixerChangeOptions` on (#843: each call is an undo step, a
 * gesture id makes many calls one). Every function keeps its identity for
 * the life of the provider (the arrangement does not change within a mount).
 * Each call but `reorderTrack` (it reaches no adapter) goes through engine's
 * `callPastAdapter`: a change the playout
 * adapter threw on stands and the call returns (the provider reports the error
 * from the engine's `adaptererror`); a refusal is thrown.
 * Also the value of `RecordingTrackContext`: which track a take is recording
 * onto, read from the arrangement's `recordingTrackIds`.
 */
import { useCallback, useMemo, useSyncExternalStore } from 'react';
import type { DecidedPanLaw, TrackId } from '@waveform-playlist/core';
import { callPastAdapter } from '@waveform-playlist/engine';
import type { Arrangement, MixerChangeOptions } from '@waveform-playlist/engine';
import type { DragGuard } from './dragGuard';
import { warnOnce } from '../components/partWarnings';
import type { RecordingTrackContextValue } from '../contexts/providerContexts';

type MixerSetter =
  | 'setTrackMute'
  | 'setTrackSolo'
  | 'setTrackVolume'
  | 'setTrackPan'
  | 'setTrackPanLaw';

/** A call with anything but a string id is a call from before #687: ignored, once said. */
function isTrackId(setter: MixerSetter, trackId: unknown): trackId is string {
  if (typeof trackId === 'string') return true;
  try {
    if (process.env.NODE_ENV !== 'production') {
      warnOnce(
        `${setter}() takes a track id since the track controls became parts: ` +
          `${setter}(tracks[index].id, value). A call with anything but a string is ignored.`
      );
    }
  } catch {
    // No `process` (no bundler): a production page.
  }
  return false;
}

export interface ArrangementEditing {
  setTrackMute: (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => void;
  setTrackSolo: (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => void;
  setTrackVolume: (trackId: TrackId, volume: number, options?: MixerChangeOptions) => void;
  setTrackPan: (trackId: TrackId, pan: number, options?: MixerChangeOptions) => void;
  setTrackPanLaw: (trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions) => void;
  reorderTrack: (trackId: TrackId, toIndex: number) => void;
  undo: () => void;
  redo: () => void;
  /** The value of `RecordingTrackContext`; a new object only when the take's track changes. */
  recordingTrack: RecordingTrackContextValue;
}

/** The first recording track of the arrangement, or null: React records onto one at a time. */
const readRecordingTrackId = (arrangement: Arrangement): string | null => {
  for (const id of arrangement.recordingTrackIds) return id;
  return null;
};

/** The value of `RecordingTrackContext`: the arrangement owns it, nothing here keeps a copy. */
function useRecordingTrackValue(arrangement: Arrangement): RecordingTrackContextValue {
  const subscribe = useCallback(
    (listener: () => void) => arrangement.subscribe(listener),
    [arrangement]
  );
  const getRecordingTrackId = useCallback(() => readRecordingTrackId(arrangement), [arrangement]);
  const recordingTrackId = useSyncExternalStore(
    subscribe,
    getRecordingTrackId,
    getRecordingTrackId
  );
  return useMemo(() => ({ recordingTrackId }), [recordingTrackId]);
}

export function useArrangementEditing(
  arrangement: Arrangement,
  dragGuard: DragGuard
): ArrangementEditing {
  const setTrackMute = useCallback(
    (trackId: TrackId, muted: boolean, options?: MixerChangeOptions) => {
      if (isTrackId('setTrackMute', trackId))
        callPastAdapter(arrangement, () => arrangement.setTrackMute(trackId, muted, options));
    },
    [arrangement]
  );
  const setTrackSolo = useCallback(
    (trackId: TrackId, soloed: boolean, options?: MixerChangeOptions) => {
      if (isTrackId('setTrackSolo', trackId))
        callPastAdapter(arrangement, () => arrangement.setTrackSolo(trackId, soloed, options));
    },
    [arrangement]
  );
  const setTrackVolume = useCallback(
    (trackId: TrackId, volume: number, options?: MixerChangeOptions) => {
      if (isTrackId('setTrackVolume', trackId))
        callPastAdapter(arrangement, () => arrangement.setTrackVolume(trackId, volume, options));
    },
    [arrangement]
  );
  const setTrackPan = useCallback(
    (trackId: TrackId, pan: number, options?: MixerChangeOptions) => {
      if (isTrackId('setTrackPan', trackId))
        callPastAdapter(arrangement, () => arrangement.setTrackPan(trackId, pan, options));
    },
    [arrangement]
  );
  const setTrackPanLaw = useCallback(
    (trackId: TrackId, panLaw: DecidedPanLaw, options?: MixerChangeOptions) => {
      if (isTrackId('setTrackPanLaw', trackId)) {
        callPastAdapter(arrangement, () => arrangement.setTrackPanLaw(trackId, panLaw, options));
      }
    },
    [arrangement]
  );
  const reorderTrack = useCallback(
    (trackId: TrackId, toIndex: number) => arrangement.reorderTrack(trackId, toIndex),
    [arrangement]
  );
  // Undo and redo do nothing while a clip or track drag is in progress (#848).
  const undo = useCallback(() => {
    if (!dragGuard.active) callPastAdapter(arrangement, () => arrangement.undo());
  }, [arrangement, dragGuard]);
  const redo = useCallback(() => {
    if (!dragGuard.active) callPastAdapter(arrangement, () => arrangement.redo());
  }, [arrangement, dragGuard]);
  const recordingTrack = useRecordingTrackValue(arrangement);
  return {
    setTrackMute,
    setTrackSolo,
    setTrackVolume,
    setTrackPan,
    setTrackPanLaw,
    reorderTrack,
    undo,
    redo,
    recordingTrack,
  };
}

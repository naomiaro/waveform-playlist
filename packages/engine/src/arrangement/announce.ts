/**
 * What an arrangement has to say to a screen reader (#1114, #482), the same in
 * both editors: its edits, its loads and its takes, handed to the editor's
 * announcer. Read from the arrangement and never from a button, so that an
 * edit of the app's own is said too, and one that is no undo step is not.
 */
import {
  clipDurationUnits,
  clipTimeSeconds,
  clipTimeUnits,
  isLoadingClip,
  shownClipName,
  shownTrackName,
} from '@waveform-playlist/core';
import type {
  Announcer,
  ArrangementTrack,
  AudioClip,
  ClipAnnouncement,
  ClipSource,
  LoadingClip,
  TrackId,
} from '@waveform-playlist/core';
import { attachFailures } from './attach';
import type { RecordingTake } from './takes';
import type { Arrangement, ArrangementChangeInfo, ArrangementEdit } from './types';

const clipEnd = (clip: AudioClip | LoadingClip): number => {
  const start = clip.start ?? 0;
  // The length of a clip whose audio is on its way is known when it says it.
  if (isLoadingClip(clip)) return start + (clip.duration ?? 0);
  return clipTimeSeconds(clipTimeUnits(start) + clipDurationUnits(clip));
};

/** Says the edits: the ones made, and the one an undo took back or a redo made again. */
function followEdits(
  arrangement: Arrangement,
  announcer: Announcer,
  isOfTake: (edit: ArrangementEdit) => boolean
): () => void {
  /** The edits not said yet, by topic: one that is undone before that is not said any more. */
  let unsaid: ReadonlyMap<string, ArrangementEdit> = new Map();
  const without = (topic: string) => new Map([...unsaid].filter(([held]) => held !== topic));
  const topicOf = ({ track, clip }: ArrangementEdit) =>
    clip ? `clip ${clip.id}` : `track ${track?.id}`;
  const trackName = (track: ArrangementTrack | undefined) =>
    track ? shownTrackName(track.name, announcer.untitledTrack()) : '';
  const clipName = ({ clip, track }: ArrangementEdit) =>
    clip ? shownClipName(clip.name, track?.name, announcer.untitledTrack()) : '';

  const ofClip = (edit: ArrangementEdit): ClipAnnouncement => ({
    clip: clipName(edit),
    track: trackName(edit.track),
    start: edit.clip?.start ?? 0,
    end: edit.clip ? clipEnd(edit.clip) : 0,
    count: edit.count,
  });

  const sayMade = (edit: ArrangementEdit) => {
    const { kind, track, count } = edit;
    const topic = topicOf(edit);
    const unlessUndone =
      <T>(facts: () => T) =>
      () => {
        if (unsaid.get(topic) !== edit) return null;
        unsaid = without(topic);
        return facts();
      };
    const say: Announcer['say'] = (name, facts) => {
      unsaid = new Map([...unsaid, [topic, edit]]);
      announcer.say(name, facts, topic);
    };
    const clipFacts = unlessUndone(() => ofClip(edit));
    const trackFacts = unlessUndone(() => ({ track: trackName(track), count }));
    switch (kind) {
      case 'clipAdd':
        return say('clipAdded', clipFacts);
      case 'clipRemove':
        return say('clipRemoved', clipFacts);
      case 'clipMove':
        return say('clipMoved', clipFacts);
      case 'clipTrim':
        return say('clipTrimmed', clipFacts);
      case 'clipSplit':
        return say('clipSplit', clipFacts);
      case 'trackAdd':
        return say('trackAdded', trackFacts);
      case 'trackRemove':
        return say('trackRemoved', trackFacts);
      case 'trackMove': {
        const place = arrangement.getTracks().findIndex((held) => held.id === track?.id);
        const trackCount = arrangement.getTracks().length;
        return say(
          'trackMoved',
          unlessUndone(() => ({ track: trackName(track), position: place + 1, trackCount }))
        );
      }
      // The control that made it says it: a slider, a toggle, a text field.
      default:
        return undefined;
    }
  };

  // An arrangement of an older copy of this package tells its subscribers less, or nothing.
  return arrangement.subscribe((change?: ArrangementChangeInfo) => {
    const edit = change?.edit;
    if (!edit) return;
    if (edit.step === 'made') {
      if (!isOfTake(edit)) sayMade(edit);
      return;
    }
    const topic = topicOf(edit);
    if (unsaid.get(topic)?.kind === edit.kind) unsaid = without(topic);
    announcer.say(
      edit.step,
      () => ({
        edit: edit.kind,
        track: trackName(edit.track),
        clip: clipName(edit),
        count: edit.count,
      }),
      'undo'
    );
  });
}

/** Says once that everything has loaded, and which files could not be. */
function followLoads(arrangement: Arrangement, announcer: Announcer): () => void {
  /** The tracks that were seen loading since it was last said that they had loaded. */
  let loading: ReadonlySet<TrackId> = new Set();
  /** The failures not said yet, and those known: what failed before is not news. */
  let unsaid: ReadonlyMap<ClipSource, string> = new Map();
  const failedNow = () =>
    new Set(
      [...arrangement.sources.getSnapshot().sources]
        .filter(([, state]) => state.status === 'failed')
        .map(([src]) => src)
    );
  let known: ReadonlySet<ClipSource> = failedNow();

  const nameOf = (src: ClipSource): string | undefined => {
    for (const track of arrangement.getTracks()) {
      const clip = track.clips.find((held) => isLoadingClip(held) && held.src === src);
      if (clip) return shownClipName(clip.name, track.name, announcer.untitledTrack());
    }
    return undefined;
  };

  const isWaiting = (track: ArrangementTrack) => {
    const { sources } = arrangement.sources.getSnapshot();
    return track.clips.some(
      (clip) => isLoadingClip(clip) && sources.get(clip.src)?.status !== 'failed'
    );
  };

  const loadedTracks = () => {
    if (arrangement.sources.getSnapshot().isLoading) return null;
    const tracks = arrangement
      .getTracks()
      .filter((track) => loading.has(track.id) && !track.clips.some(isLoadingClip))
      .map((track) => shownTrackName(track.name, announcer.untitledTrack()));
    loading = new Set();
    return tracks.length > 0 ? { tracks } : null;
  };

  const failedNames = () => {
    const names = [...unsaid.values()];
    unsaid = new Map();
    return names.length > 0 ? { names } : null;
  };

  const look = () => {
    const { isLoading, canPlay, sources } = arrangement.sources.getSnapshot();
    const waiting = arrangement.getTracks().filter(isWaiting);
    if (waiting.length > 0) loading = new Set([...loading, ...waiting.map(({ id }) => id)]);
    if (!isLoading && canPlay && loading.size > 0) {
      announcer.say('tracksLoaded', loadedTracks);
    }

    const failed = failedNow();
    const fresh = [...failed].filter((src) => !known.has(src));
    known = failed;
    // Asked for again before it was said. One that is gone was still not loaded.
    const kept = [...unsaid].filter(([src]) => {
      const status = sources.get(src)?.status;
      return status !== 'pending' && status !== 'loaded';
    });
    const named = fresh.flatMap((src) => {
      const name = nameOf(src);
      return name === undefined ? [] : [[src, name] as const];
    });
    unsaid = new Map([...kept, ...named]);
    if (named.length > 0) announcer.say('loadFailed', failedNames);
  };

  look();
  const unsubscribe = [arrangement.sources.subscribe(look), arrangement.subscribe(look)];
  return () => unsubscribe.forEach((stop) => stop());
}

/**
 * How long a take that is over is waited for: a take is on its track only once
 * its peaks are made, and until then nothing says whether it was saved.
 */
export const TAKE_SAVE_WAIT = 3000;

interface FollowedTake {
  readonly take: RecordingTake;
  /** Lets the announcer speak again. */
  readonly release: () => void;
  readonly hasRecorded: boolean;
  /** The clip it was saved as. */
  readonly saved: AudioClip | null;
  /** Runs once it is over and not saved yet. */
  readonly waiting: ReturnType<typeof setTimeout> | null;
}

/** Keeps the editor quiet while a take records, and says what it recorded. */
function followTakes(arrangement: Arrangement, announcer: Announcer) {
  let followed: readonly FollowedTake[] = [];

  const nameOf = (id: TrackId) =>
    shownTrackName(
      arrangement.getTracks().find((track) => track.id === id)?.name,
      announcer.untitledTrack()
    );

  const letGo = (held: FollowedTake) => {
    if (held.waiting !== null) clearTimeout(held.waiting);
    followed = followed.filter((other) => other.take !== held.take);
    held.release();
  };

  const sayStopped = ({ take, saved }: FollowedTake) => {
    const track = nameOf(take.trackId);
    const duration = saved ? clipTimeSeconds(clipDurationUnits(saved)) : null;
    announcer.say('recordingStopped', () => ({ track, duration }));
  };

  const finish = (held: FollowedTake) => {
    sayStopped(held);
    letGo(held);
  };

  const isRecording = (take: RecordingTake) => take.phase.getSnapshot() === 'recording';

  /** `take` as it is now, with what is said of the change. */
  const lookAt = (held: FollowedTake) => {
    const { take } = held;
    if (arrangement.takes.includes(take)) {
      if (held.hasRecorded || !isRecording(take)) return;
      followed = followed.map((other) => (other === held ? { ...held, hasRecorded: true } : other));
      announcer.say('recordingStarted', () =>
        arrangement.takes.includes(take) ? { track: nameOf(take.trackId) } : null
      );
      return;
    }
    // Its start was cancelled or failed.
    if (!held.hasRecorded) return letGo(held);
    // One that has captured is over when its track plays again.
    if (held.waiting !== null || arrangement.recordingTrackIds.has(take.trackId)) return;
    if (held.saved) return finish(held);
    const waiting = setTimeout(() => {
      const now = followed.find((other) => other.take === take);
      if (now) finish(now);
    }, TAKE_SAVE_WAIT);
    followed = followed.map((other) => (other === held ? { ...held, waiting } : other));
  };

  const follow = (take: RecordingTake) => {
    if (followed.some((held) => held.take === take)) return;
    // Held from the press on: what is said then would be heard by the microphone.
    const release = announcer.hold();
    followed = [
      ...followed,
      { take, release, hasRecorded: isRecording(take), saved: null, waiting: null },
    ];
  };

  arrangement.takes.forEach(follow);
  const unsubscribe = arrangement.subscribe((change?: ArrangementChangeInfo) => {
    if (change?.type !== 'recording') return;
    followed.forEach(lookAt);
    arrangement.takes.forEach((take) => {
      const isNew = !followed.some((held) => held.take === take);
      if (!isNew) return;
      follow(take);
      // A capture that adds its take when it already records.
      if (isRecording(take))
        announcer.say('recordingStarted', () => ({ track: nameOf(take.trackId) }));
    });
  });

  return {
    /** Whether `edit` saves a take: the end of the take says it, not the edit. */
    isOfTake({ kind, track, clip }: ArrangementEdit): boolean {
      if (kind !== 'clipAdd' || !clip || isLoadingClip(clip)) return false;
      const ofTrack = followed.filter(
        ({ take, hasRecorded, saved }) => hasRecorded && !saved && take.trackId === track?.id
      );
      const held = ofTrack.find(({ waiting }) => waiting !== null) ?? ofTrack[0];
      if (!held) return false;
      const withClip: FollowedTake = { ...held, saved: clip };
      followed = followed.map((other) => (other === held ? withClip : other));
      if (held.waiting !== null) finish(withClip);
      return true;
    },
    /** A take that is waited for may be the one that failed: that is said instead. */
    failed: () => followed.filter(({ waiting }) => waiting !== null).forEach(letGo),
    stop: () => {
      unsubscribe();
      followed.forEach(letGo);
    },
  };
}

/**
 * Have an editor's announcer say what happens to its arrangement: the edits
 * that are undo steps, the loads and the takes. Returns the function that ends
 * it. What is so when it begins is not said, and an engine that is built again
 * changes nothing here: the arrangement stays.
 */
export function announceArrangement(arrangement: Arrangement, announcer: Announcer): () => void {
  const takes = followTakes(arrangement, announcer);
  const stops = [
    takes.stop,
    followEdits(arrangement, announcer, takes.isOfTake),
    followLoads(arrangement, announcer),
    attachFailures(arrangement, (failure) => {
      if (failure.what === 'recording') {
        const { error } = failure;
        takes.failed();
        announcer.say('recordingFailed', () => ({ error }));
      } else {
        const { name } = failure;
        announcer.say('loadFailed', () => ({ names: [name] }), `file ${name}`);
      }
    }),
  ];
  return () => stops.forEach((stop) => stop());
}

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
  AnnouncementName,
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

/** How many undos and redos are said that came too quickly to be said each. */
const STEPS_SAID = 2;

/** Says the edits: the ones made, and the one an undo took back or a redo made again. */
function followEdits(
  arrangement: Arrangement,
  announcer: Announcer,
  isOfTake: (edit: ArrangementEdit) => boolean
): () => void {
  /** The edits not said yet, by topic: one that is undone before that is not said any more. */
  let unsaid: ReadonlyMap<string, ArrangementEdit> = new Map();
  /** What the last undos and redos were of, the newest last. */
  let steps: readonly { readonly of: string; readonly topic: string }[] = [];
  let stepCount = 0;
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
    const { kind, track, trackIds = [], count } = edit;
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
        // One whose audio could not be loaded may be gone by now.
        return say('clipAdded', () => {
          const facts = clipFacts();
          const held = arrangement.getTracks().find(({ id }) => id === track?.id);
          return held?.clips.some(({ id }) => id === edit.clip?.id) ? facts : null;
        });
      case 'clipRemove':
        return say('clipRemoved', clipFacts);
      case 'clipMove':
        return say('clipMoved', clipFacts);
      case 'clipTrim':
        return say('clipTrimmed', clipFacts);
      case 'clipSplit':
        return say('clipSplit', clipFacts);
      case 'trackAdd':
        return say('trackAdded', () => {
          const facts = trackFacts();
          const held = arrangement.getTracks().filter(({ id }) => trackIds.includes(id));
          return facts && held.length > 0
            ? { track: trackName(held[0]), count: held.length }
            : null;
        });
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

  /** An undo of what a waiting one was of takes its place; of more than two, the last two are said. */
  const sayStep = (edit: ArrangementEdit, step: 'undone' | 'redone') => {
    const of = `${edit.kind} ${topicOf(edit)}`;
    const same = steps.find((waiting) => waiting.of === of);
    const oldest = steps.length === STEPS_SAID ? steps[0] : undefined;
    const topic = (same ?? oldest)?.topic ?? `step ${++stepCount}`;
    steps = [...steps.filter((waiting) => waiting.topic !== topic), { of, topic }];
    announcer.say(
      step,
      () => ({
        edit: edit.kind,
        track: trackName(edit.track),
        clip: clipName(edit),
        count: edit.count,
      }),
      topic
    );
  };

  // An arrangement of an older copy of this package tells its subscribers less, or nothing.
  return arrangement.subscribe((change?: ArrangementChangeInfo) => {
    const edit = change?.edit;
    if (!edit) return;
    if (edit.step === 'made') {
      if (!isOfTake(edit)) sayMade(edit);
    } else {
      const topic = topicOf(edit);
      if (unsaid.get(topic)?.kind === edit.kind) unsaid = without(topic);
      sayStep(edit, edit.step);
    }
  });
}

/** Says once that everything has loaded, and which files could not be. */
function followLoads(arrangement: Arrangement, announcer: Announcer) {
  /** The tracks that were seen loading since it was last said that they had loaded. */
  let loading: ReadonlySet<TrackId> = new Set();
  /** The names of the failures not said yet, by source, or one of its own for a refused file. */
  let unsaid: ReadonlyMap<unknown, readonly string[]> = new Map();
  const failedNow = () =>
    new Set(
      [...arrangement.sources.getSnapshot().sources]
        .filter(([, state]) => state.status === 'failed')
        .map(([src]) => src)
    );
  /** A file can be on several tracks. */
  const namesOf = (src: ClipSource): string[] => [
    ...new Set(
      arrangement
        .getTracks()
        .flatMap((track) =>
          track.clips
            .filter((held) => isLoadingClip(held) && held.src === src)
            .map((clip) => shownClipName(clip.name, track.name, announcer.untitledTrack()))
        )
    ),
  ];

  /** What failed on a track before, or was said, is not news. */
  let known: ReadonlySet<ClipSource> = new Set(
    [...failedNow()].filter((src) => namesOf(src).length > 0)
  );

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
    const names = [...unsaid.values()].flat();
    unsaid = new Map();
    return names.length > 0 ? { names } : null;
  };

  const sayFailed = () => announcer.say('loadFailed', failedNames, 'loads');

  const look = () => {
    const { isLoading, canPlay, sources } = arrangement.sources.getSnapshot();
    const waiting = arrangement.getTracks().filter(isWaiting);
    if (waiting.length > 0) loading = new Set([...loading, ...waiting.map(({ id }) => id)]);
    if (!isLoading && canPlay && loading.size > 0) {
      announcer.say('tracksLoaded', loadedTracks);
    }

    const failed = failedNow();
    const fresh = [...failed].filter((src) => !known.has(src));
    // Asked for again before it was said. One that is gone was still not loaded.
    const kept = [...unsaid].filter(([src]) => {
      const status = sources.get(src as ClipSource)?.status;
      return status !== 'pending' && status !== 'loaded';
    });
    const named = fresh.flatMap((src) => {
      const names = namesOf(src);
      return names.length === 0 ? [] : [[src, names] as const];
    });
    // A failure no track waited for is news when an undo or a redo brings one back.
    known = new Set([...[...failed].filter((src) => known.has(src)), ...named.map(([src]) => src)]);
    unsaid = new Map([...kept, ...named]);
    if (named.length > 0) sayFailed();
  };

  look();
  let { tracksVersion } = arrangement;
  const unsubscribe = [
    arrangement.sources.subscribe(look),
    arrangement.subscribe(() => {
      // The mix, on every frame of a slider's drag.
      if (arrangement.tracksVersion === tracksVersion) return;
      ({ tracksVersion } = arrangement);
      look();
    }),
  ];
  return {
    /** A file that was refused before it became a track. */
    refused(name: string): void {
      unsaid = new Map([...unsaid, [{}, [name]]]);
      sayFailed();
    },
    stop: () => unsubscribe.forEach((stop) => stop()),
  };
}

/**
 * How long a take that was stopped is waited for: a take is on its track only once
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
  /** Runs from its stop until it is said. */
  readonly waiting: ReturnType<typeof setTimeout> | null;
}

/** Keeps the editor quiet while a take records, and says what it recorded. */
function followTakes(arrangement: Arrangement, announcer: Announcer) {
  let followed: readonly FollowedTake[] = [];
  let saidCount = 0;
  /** An edit does not say which take it saves: the oldest of its track is said. */
  const saidAsSaved = new WeakSet<RecordingTake>();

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
    announcer.say('recordingStopped', () => ({ track, duration }), `take ${++saidCount}`);
  };

  const finish = (held: FollowedTake) => {
    sayStopped(held);
    if (held.saved) saidAsSaved.add(held.take);
    letGo(held);
  };

  const isRecording = (take: RecordingTake) => take.phase.getSnapshot() === 'recording';
  /** One that has captured is over when its track plays again. */
  const isOver = (take: RecordingTake) => !arrangement.recordingTrackIds.has(take.trackId);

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
    if (held.saved && isOver(take)) return finish(held);
    if (held.waiting !== null) return;
    // From the stop: it keeps its track until its clip is in, which can take long.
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
      const held = followed.find(
        ({ take, hasRecorded, saved }) => hasRecorded && !saved && take.trackId === track?.id
      );
      if (!held) return false;
      const withClip: FollowedTake = { ...held, saved: clip };
      followed = followed.map((other) => (other === held ? withClip : other));
      if (held.waiting !== null && isOver(held.take)) finish(withClip);
      return true;
    },
    /** That `lost` failed is said, and not also that it stopped. */
    failed(lost: RecordingTake | undefined) {
      if (!lost) return;
      // The clip counted as this take's was the next one's on its track.
      const isOther = saidAsSaved.delete(lost);
      const held = followed.find(({ take, waiting }) =>
        isOther ? waiting !== null && take.trackId === lost.trackId : take === lost
      );
      if (held) letGo(held);
    },
    stop: () => {
      unsubscribe();
      followed.forEach(letGo);
    },
  };
}

/**
 * Still said when another arrangement is played by then: it is about what the
 * user did or lost just before. A take that the change itself ends is saved
 * without a word, as a play it ends is: nobody pressed Stop.
 */
const SAID_AFTER_THE_END: ReadonlySet<AnnouncementName> = new Set<AnnouncementName>([
  'recordingStopped',
  'recordingFailed',
  'microphoneFailed',
]);

/**
 * Have an editor's announcer say what happens to its arrangement: the edits
 * that are undo steps, the loads and the takes. Returns the function that ends
 * it: what waits to be said then is not, but for how a recording ended. What
 * is so when it begins is not said, and an engine that is built again
 * changes nothing here: the arrangement stays.
 */
export function announceArrangement(arrangement: Arrangement, editor: Announcer): () => void {
  let isOver = false;
  const announcer: Announcer = {
    ...editor,
    say: (name, facts, topic) =>
      editor.say(name, () => (isOver && !SAID_AFTER_THE_END.has(name) ? null : facts()), topic),
  };
  const takes = followTakes(arrangement, announcer);
  const loads = followLoads(arrangement, announcer);
  const stops = [
    takes.stop,
    loads.stop,
    followEdits(arrangement, announcer, takes.isOfTake),
    attachFailures(arrangement, (failure) => {
      if (failure.what === 'file') return loads.refused(failure.name);
      const { error } = failure;
      if (failure.what === 'microphone') {
        return announcer.say('microphoneFailed', () => ({ error }));
      }
      takes.failed(failure.take);
      announcer.say('recordingFailed', () => ({ error }));
    }),
  ];
  return () => {
    isOver = true;
    stops.forEach((stop) => stop());
  };
}

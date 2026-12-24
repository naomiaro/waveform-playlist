/**
 * How a track the page (or an editor method) declared becomes a track of the
 * editor's arrangement (#848): each audio clip a `LoadingClip` that the
 * arrangement loads, each MIDI clip a loaded clip with its times in seconds
 * as declared, a clip of the wrong kind or one that overlaps another refused.
 * Pure functions; the editor
 * calls the arrangement.
 */
import {
  clipSourceEndUnits,
  clipTimeSeconds,
  createClipFromSeconds,
  createTrack,
  DEFAULT_FADE_TYPE,
  isDecidedPanLaw,
  isPositiveFinite,
  createClipId,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  AudioClip,
  ClipSource,
  Fade,
  FadeType,
  LoadingClip,
  MidiNoteData,
  TrackKind,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import { findAddedClipOverlap } from '@waveform-playlist/engine';
import type { TrackMixerValues } from '@waveform-playlist/engine';
import type { DeclaredClipDescriptor, StoredTrackDescriptor } from '../types';
import { isDomClip } from '../types';
import { requestedFade, warnTypeWaits, type FadeSide } from './clip-fades';

/**
 * Keep only notes with finite, in-range fields; warn for each one dropped.
 * Prevents NaN reaching the timeline.
 */
export function validMidiNotes(notes: readonly MidiNoteData[]): MidiNoteData[] {
  return notes.filter((n) => {
    const ok =
      Number.isFinite(n.time) &&
      n.time >= 0 &&
      isPositiveFinite(n.duration) &&
      Number.isInteger(n.midi) &&
      n.midi >= 0 &&
      n.midi <= 127 &&
      Number.isFinite(n.velocity) &&
      n.velocity >= 0 &&
      n.velocity <= 1;
    if (!ok) {
      console.warn('[dawcore] dropping malformed MIDI note: ' + JSON.stringify(n));
    }
    return ok;
  });
}

/** What a clip descriptor loads: its `File` (a dropped file) or its `src` URL; '' for none. */
export function clipSourceOf(clipDesc: DeclaredClipDescriptor): ClipSource | '' {
  return (!isDomClip(clipDesc) && clipDesc.file) || clipDesc.src;
}

/**
 * A clip descriptor is MIDI when it has nothing to load. Includes placeholder
 * MIDI clips (no notes, no duration yet: a 1 s span; notes arrive through a
 * clip update). Warns when a clip has both a source and notes: it is audio,
 * and the notes are ignored.
 */
export function isMidiDescriptor(clipDesc: DeclaredClipDescriptor): boolean {
  if (clipSourceOf(clipDesc)) {
    if (clipDesc.midiNotes != null) {
      console.warn(
        '[dawcore] clip "' +
          (clipDesc.name || (isDomClip(clipDesc) ? clipDesc.clipId : '?')) +
          '" has both src and midiNotes — treating as audio (notes will be ignored)'
      );
    }
    return false;
  }
  return true;
}

/**
 * The error for a clip whose kind is not its track's (#756), or null. A clip
 * with nothing to load is a MIDI clip (see isMidiDescriptor).
 */
export function clipKindError(
  trackName: string,
  kind: TrackKind,
  clipIsMidi: boolean,
  clipLabel: string
): Error | null {
  if (clipIsMidi === (kind === 'midi')) return null;
  return new Error(
    clipIsMidi
      ? 'clip "' +
        clipLabel +
        '" is a MIDI clip (no src) on audio track "' +
        trackName +
        '". A track holds one kind of clip: set kind="midi" on the <daw-track>' +
        " (or kind: 'midi' in addTrack) for a track of MIDI clips."
      : 'clip "' +
        clipLabel +
        '" is an audio clip on MIDI track "' +
        trackName +
        '". A track holds one kind of clip: put the clip on an audio track.'
  );
}

/**
 * The length of a MIDI clip's source, in seconds. It spans the notes and at
 * least 1 s, so a clip with no notes yet still has a place for later notes,
 * and it covers the clip's window up to its end in the source, counted from
 * the parts as the edits count it (core's `clipSourceEndUnits`, #1064), so a
 * clip may run past its last note (#1093). `window` is null for a clip with
 * no duration yet. The one rule for a clip that enters and one that changes.
 */
export function midiSourceSeconds(
  notes: readonly MidiNoteData[],
  window: { start: number; offset: number; duration: number } | null
): number {
  const noteSpanSeconds = notes.reduce((max, n) => Math.max(max, n.time + n.duration), 0);
  const windowEnd = window ? clipTimeSeconds(clipSourceEndUnits(window)) : 0;
  return Math.max(noteSpanSeconds, windowEnd, 1);
}

/**
 * A descriptor's declared fades as the core `Fade`s the arrangement holds
 * (#489): no fade for a length of 0. A type declared where that fade has no
 * length: a `<daw-clip>`'s type attribute waits for one (a warning says so;
 * the element keeps it), a config's is refused with a warning.
 */
export function declaredFades(clipDesc: DeclaredClipDescriptor & { clipId?: ClipId }): {
  fadeIn: Fade | undefined;
  fadeOut: Fade | undefined;
} {
  const clip = clipDesc.name || clipDesc.clipId || '';
  const fade = (side: FadeSide, length: number, type: FadeType | null) => {
    if (!(length > 0) && type != null && type !== DEFAULT_FADE_TYPE && clipDesc.kind === 'dom') {
      warnTypeWaits(side, type, clip);
      return undefined;
    }
    return requestedFade(undefined, length, type, side, clip);
  };
  return {
    fadeIn: fade('fadeIn', clipDesc.fadeIn, clipDesc.fadeInType),
    fadeOut: fade('fadeOut', clipDesc.fadeOut, clipDesc.fadeOutType),
  };
}

/**
 * A MIDI clip from its descriptor, its times in seconds as declared, its
 * source as long as `midiSourceSeconds` says. Without a declared duration it
 * plays the rest of that span after its offset; core's factory throws a
 * `RangeError` for an offset at or past the span's end, or for a time at the
 * clip-time limit.
 */
export function buildMidiClip(clipDesc: DeclaredClipDescriptor): AudioClip {
  const notes = validMidiNotes(clipDesc.midiNotes ?? []);
  const sourceDuration = midiSourceSeconds(notes, clipDesc.duration > 0 ? clipDesc : null);
  const clip = createClipFromSeconds({
    start: clipDesc.start,
    // No declared duration: the rest of the notes' span after the offset (core's default).
    duration: clipDesc.duration > 0 ? clipDesc.duration : undefined,
    offset: clipDesc.offset,
    sourceDuration,
    gain: clipDesc.gain,
    name: clipDesc.name,
    ...declaredFades(clipDesc),
    midiNotes: notes,
    midiChannel: clipDesc.midiChannel ?? undefined,
    midiProgram: clipDesc.midiProgram ?? undefined,
  });
  return clipDesc.clipId ? { ...clip, id: clipDesc.clipId } : clip;
}

/**
 * The loading clip of an audio clip descriptor (its `clipId` must be set):
 * the source, the times in seconds, the gain and the declared fades (#489).
 * A duration of 0 means the rest of the source after the offset.
 */
export function buildLoadingClip(
  clipDesc: DeclaredClipDescriptor & { clipId: ClipId }
): LoadingClip {
  const { fadeIn, fadeOut } = declaredFades(clipDesc);
  return {
    id: clipDesc.clipId,
    src: clipSourceOf(clipDesc) as ClipSource,
    start: clipDesc.start,
    offset: clipDesc.offset,
    gain: clipDesc.gain,
    ...(clipDesc.duration > 0 && { duration: clipDesc.duration }),
    ...(clipDesc.name && { name: clipDesc.name }),
    ...(fadeIn && { fadeIn }),
    ...(fadeOut && { fadeOut }),
  };
}

/** A clip descriptor with an id: a drop descriptor without one gets a new id. */
export function withClipId(
  clipDesc: DeclaredClipDescriptor
): DeclaredClipDescriptor & { clipId: ClipId } {
  if (clipDesc.clipId) return clipDesc as DeclaredClipDescriptor & { clipId: ClipId };
  return { ...clipDesc, clipId: createClipId() };
}

/**
 * The error for `clip` among `clips` of one track when it would overlap one
 * of them (#859: clips on a track do not overlap; the arrangement's rule for
 * an edit, `findAddedClipOverlap`), or null. `before` is the track's clips
 * until now, for a clip that is on it already: an overlap a tempo change made
 * is not the edit's (#1343).
 */
export function clipOverlapError(
  trackName: string,
  clips: readonly (AudioClip | LoadingClip)[],
  clip: AudioClip | LoadingClip,
  clipLabel: string,
  before: readonly (AudioClip | LoadingClip)[] = clips
): Error | null {
  const overlap = findAddedClipOverlap([...clips, clip], before);
  if (!overlap) return null;
  const other = overlap.first === clip.id ? overlap.second : overlap.first;
  return new Error(
    'clip "' +
      clipLabel +
      '" overlaps clip "' +
      other +
      '" on track "' +
      trackName +
      '". Clips on a track cannot overlap: give it a start after the other ends.'
  );
}

/** A MIDI clip is one with notes (core's `clipKind`); a loading clip is audio. */
function isMidiClip(clip: AudioClip | LoadingClip): boolean {
  return 'midiNotes' in clip && clip.midiNotes != null;
}

/** A clip of the descriptor that was refused: for its kind, for an overlap, or for its times. */
export interface RefusedClip {
  clipId: ClipId;
  error: Error;
}

export interface BuiltTrack {
  track: ArrangementTrack;
  /** The descriptor with an id on every clip (the same object when none was missing). */
  descriptor: StoredTrackDescriptor;
  refused: RefusedClip[];
}

/**
 * The arrangement track for a declared track: `trackId`, its name, kind and
 * the mix it enters with; a loading clip per audio clip and a loaded clip per
 * MIDI clip. A clip of the wrong kind, or one that overlaps an earlier clip
 * of the descriptor (#859), is left out and listed in `refused` (the
 * arrangement throws for a track that holds both kinds or overlapping clips).
 */
export function buildArrangementTrack(
  trackId: TrackId,
  descriptor: StoredTrackDescriptor,
  mix: TrackMixerValues,
  /**
   * The clip another track holds under this id, when the page moved its
   * `<daw-clip>` here: the editor takes that clip over as it is, so the
   * overlap check compares where it IS, not where its element declares it.
   */
  heldOf: (clipId: ClipId) => AudioClip | LoadingClip | undefined = () => undefined
): BuiltTrack {
  const clips: (AudioClip | LoadingClip)[] = [];
  // Where each accepted clip will be: the held clip for one taken over.
  const placed: (AudioClip | LoadingClip)[] = [];
  const refused: RefusedClip[] = [];
  let changed = false;
  const descClips = descriptor.clips.map((clipDesc) => {
    const identified = withClipId(clipDesc);
    if (identified !== clipDesc) changed = true;
    const isMidi = isMidiDescriptor(identified);
    const source = clipSourceOf(identified);
    const sourceName =
      typeof source === 'string' ? source : source instanceof File ? source.name : '';
    const label = identified.name || sourceName || identified.clipId;
    const kindError = clipKindError(descriptor.name || 'Untitled', descriptor.kind, isMidi, label);
    if (kindError) {
      refused.push({ clipId: identified.clipId, error: kindError });
      return identified;
    }
    let clip: AudioClip | LoadingClip;
    try {
      clip = isMidi ? buildMidiClip(identified) : buildLoadingClip(identified);
    } catch (error) {
      // A MIDI clip the factory refuses (a time at the limit, an offset past its notes).
      refused.push({ clipId: identified.clipId, error: error as Error });
      return identified;
    }
    const held = heldOf(identified.clipId);
    if (held && isMidiClip(held) !== (descriptor.kind === 'midi')) {
      // Held by another track and of the other kind: the editor refuses to
      // take it over (`daw-clip-error` there), so it is nowhere on this track.
      clips.push(clip);
      return identified;
    }
    const where = held ?? clip;
    const overlapError = clipOverlapError(descriptor.name || 'Untitled', placed, where, label);
    if (overlapError) {
      refused.push({ clipId: identified.clipId, error: overlapError });
    } else {
      clips.push(clip);
      placed.push(where);
    }
    return identified;
  });
  const { panLaw, ...fields } = mix;
  const base = {
    ...createTrack({ name: descriptor.name, kind: descriptor.kind, clips: [], ...fields }),
    // The law the track enters with (#684); 'auto' is the arrangement's default.
    ...(isDecidedPanLaw(panLaw) && { panLaw }),
  };
  const track: ArrangementTrack = { ...base, id: trackId, clips };
  return { track, descriptor: changed ? { ...descriptor, clips: descClips } : descriptor, refused };
}

/**
 * Where a `<daw-track>` enters among the arrangement's tracks: after the
 * arrangement track of the nearest `<daw-track>` before it (in document
 * order) that has entered; first when there is none.
 */
export function entryIndex(
  trackEls: readonly { trackId: TrackId }[],
  trackId: TrackId,
  arrangementIds: readonly TrackId[]
): number {
  const at = trackEls.findIndex((el) => el.trackId === trackId);
  for (let i = at - 1; i >= 0; i--) {
    const position = arrangementIds.indexOf(trackEls[i].trackId);
    if (position !== -1) return position + 1;
  }
  return 0;
}

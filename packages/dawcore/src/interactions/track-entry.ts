/**
 * How a track the page (or an editor method) declared becomes a track of the
 * editor's arrangement (#848): each audio clip a `LoadingClip` that the
 * arrangement loads, each MIDI clip one with its times in seconds as declared
 * (a `LoadingMidiClip` when it names a file),
 * a clip of the wrong kind or one that overlaps another refused.
 * Pure functions; the editor
 * calls the arrangement.
 */
import {
  clipKind,
  createMidiClip,
  createTrack,
  DEFAULT_FADE_TYPE,
  isDecidedPanLaw,
  isMidiClip,
  createClipId,
  sourceLabel,
} from '@waveform-playlist/core';
import type {
  NewTrack,
  ClipSource,
  Fade,
  FadeType,
  LoadingClip,
  LoadingMidiClip,
  NewMidiClip,
  SongTempo,
  TrackClip,
  TrackKind,
  ClipId,
  TrackId,
} from '@waveform-playlist/core';
import { findAddedClipOverlap, midiClipAt } from '@waveform-playlist/engine';
import type { TrackMixerValues } from '@waveform-playlist/engine';
import type {
  AudioClipConfig,
  ClipConfig,
  DeclaredAudioClipDescriptor,
  DeclaredClipDescriptor,
  DeclaredMidiClipDescriptor,
  MidiClipConfig,
  RefusedClip,
  StoredTrackDescriptor,
} from '../types';
import { isDomClip } from '../types';
import { declaredTimebase } from '../utils/declared-timebase';
import { requestedFade, warnTypeWaits, type FadeSide } from './clip-fades';

/** What an audio clip's descriptor loads: its `File` (a dropped file) or its `src` URL; '' for none. */
export function clipSourceOf(clipDesc: DeclaredAudioClipDescriptor): ClipSource | '' {
  return (!isDomClip(clipDesc) && clipDesc.file) || clipDesc.src;
}

/** Whether the clip of a descriptor is loaded from a file: every audio clip, and a MIDI clip with a `src`. */
export function loadsFile(clipDesc: DeclaredClipDescriptor): boolean {
  return !isMidiDescriptor(clipDesc) || !!clipDesc.src;
}

/** Whether a descriptor is a MIDI clip's: one with notes, an empty list too, as for a clip. */
export function isMidiDescriptor(
  clipDesc: DeclaredClipDescriptor
): clipDesc is DeclaredMidiClipDescriptor {
  return clipDesc.midiNotes != null;
}

/** How a clip is named in a message: its name, else its source (with no query string), else its id. */
function clipLabel(clipDesc: DeclaredClipDescriptor): string {
  const source = isMidiDescriptor(clipDesc) ? clipDesc.src : clipSourceOf(clipDesc);
  return clipDesc.name || (source && sourceLabel(source)) || clipDesc.clipId || '';
}

type CommonField = 'start' | 'duration' | 'offset' | 'name' | 'src';
type AudioOnlyField = Exclude<keyof AudioClipConfig, CommonField>;
type MidiOnlyField = Exclude<keyof MidiClipConfig, CommonField>;

/** The config fields one kind of clip takes and the other does not. */
const FIELDS_OF_KIND: Record<TrackKind, readonly (AudioOnlyField & MidiOnlyField)[]> = {
  audio: ['peaksSrc', 'gain', 'fadeIn', 'fadeOut', 'fadeInType', 'fadeOutType'],
  midi: ['midiNotes', 'midiTrack', 'midiChannel', 'midiProgram'],
};

/**
 * The error for a config with a field that a clip of `kind` does not take, or
 * null. `null` is a field that is not given. The types refuse such a config;
 * this is for plain JavaScript, and for a track whose kind the page's types
 * do not know.
 */
export function wrongFieldError(config: Partial<ClipConfig>, kind: TrackKind): Error | null {
  const other = kind === 'midi' ? 'audio' : 'midi';
  const wrong = FIELDS_OF_KIND[other].filter((field) => config[field] != null);
  if (wrong.length === 0) return null;
  return new Error(
    wrong.join(', ') +
      (wrong.length > 1 ? ' are fields' : ' is a field') +
      (kind === 'midi'
        ? ' of an audio clip, and the clip is on a MIDI track'
        : " of a MIDI clip, and the clip is on an audio track (a track of MIDI clips has kind: 'midi')")
  );
}

/** The error for a clip whose kind is not its track's (#756), or null. */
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
        '" is a MIDI clip on audio track "' +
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
 * The error for a declared clip its track cannot take, or null: one of the
 * other kind, or an audio clip that names nothing to load.
 */
export function clipRefusal(
  trackName: string,
  kind: TrackKind,
  clipDesc: DeclaredClipDescriptor
): Error | null {
  const isMidi = isMidiDescriptor(clipDesc);
  const kindError = clipKindError(trackName, kind, isMidi, clipLabel(clipDesc));
  if (kindError || isMidi || clipSourceOf(clipDesc)) return kindError;
  return new Error(
    'clip "' +
      clipLabel(clipDesc) +
      '" on track "' +
      trackName +
      '" has no src: there is no audio to load.'
  );
}

/**
 * A descriptor's declared fades as the core `Fade`s the arrangement holds
 * (#489): no fade for a length of 0. A type declared where that fade has no
 * length: a `<daw-audio-clip>`'s type attribute waits for one (a warning says so;
 * the element keeps it), a config's is refused with a warning.
 */
export function declaredFades(clipDesc: DeclaredAudioClipDescriptor): {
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
 * A MIDI clip from its descriptor, its times in seconds as declared. Without
 * a declared duration it ends where its last note does, at the tempo of the
 * song it enters. Core's factory throws a `RangeError` for a time at the
 * clip-time limit. One that names a file is a loading clip.
 */
export function buildMidiClip(clipDesc: DeclaredMidiClipDescriptor): NewMidiClip | LoadingMidiClip {
  if (clipDesc.src) return buildLoadingMidiClip(clipDesc, clipDesc.src);
  const clip = createMidiClip({
    midiNotes: clipDesc.midiNotes,
    start: clipDesc.start,
    duration: clipDesc.duration > 0 ? clipDesc.duration : undefined,
    offset: clipDesc.offset,
    name: clipDesc.name,
    midiChannel: clipDesc.midiChannel ?? undefined,
    midiProgram: clipDesc.midiProgram ?? undefined,
  });
  return clipDesc.clipId ? { ...clip, id: clipDesc.clipId } : clip;
}

/** The loading clip of a MIDI clip that names a file; its notes and length are not known yet. */
function buildLoadingMidiClip(clipDesc: DeclaredMidiClipDescriptor, src: string): LoadingMidiClip {
  const { midiTrack, midiChannel, midiProgram, duration, name } = clipDesc;
  return {
    kind: 'midi',
    id: clipDesc.clipId ?? createClipId(),
    src,
    start: clipDesc.start,
    offset: clipDesc.offset,
    ...(duration > 0 && { duration }),
    ...(name && { name }),
    ...(midiTrack != null && { midiTrack }),
    ...(midiChannel != null && { midiChannel }),
    ...(midiProgram != null && { midiProgram }),
  };
}

/**
 * The loading clip of an audio clip descriptor (its `clipId` must be set):
 * the source, the times in seconds, the gain and the declared fades (#489).
 * A duration of 0 means the rest of the source after the offset.
 */
export function buildLoadingClip(
  clipDesc: DeclaredAudioClipDescriptor & { clipId: ClipId }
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
  clips: readonly (TrackClip | LoadingClip)[],
  clip: TrackClip | LoadingClip,
  clipLabel: string,
  before: readonly (TrackClip | LoadingClip)[] = clips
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

export interface BuiltTrack {
  track: NewTrack;
  /** The descriptor with an id on every clip (the same object when none was missing). */
  descriptor: StoredTrackDescriptor;
  refused: RefusedClip[];
}

/**
 * The arrangement track for a declared track: `trackId`, its name, kind and
 * the mix it enters with; a loading clip per clip that names a file, and one
 * that needs no loading per MIDI clip with notes. A clip of the wrong kind, or one that overlaps an earlier clip
 * of the descriptor (#859), is left out and listed in `refused` (the
 * arrangement throws for a track that holds both kinds or overlapping clips).
 */
export function buildArrangementTrack(
  trackId: TrackId,
  descriptor: StoredTrackDescriptor,
  mix: TrackMixerValues,
  /** The song's: how long a MIDI clip is depends on it. */
  tempo: SongTempo,
  /**
   * The clip another track holds under this id, when the page moved its
   * element here: the editor takes that clip over as it is, so the
   * overlap check compares where it IS, not where its element declares it.
   */
  heldOf: (clipId: ClipId) => TrackClip | LoadingClip | undefined = () => undefined
): BuiltTrack {
  const clips: (TrackClip | LoadingClip | NewMidiClip)[] = [];
  // Where each accepted clip will be: the held clip for one taken over.
  const placed: (TrackClip | LoadingClip)[] = [];
  const refused: RefusedClip[] = [...(descriptor.refusedClips ?? [])];
  let changed = false;
  const descClips = descriptor.clips.map((clipDesc) => {
    const identified = withClipId(clipDesc);
    if (identified !== clipDesc) changed = true;
    const refusal = clipRefusal(descriptor.name || 'Untitled', descriptor.kind, identified);
    if (refusal) {
      refused.push({ clipId: identified.clipId, error: refusal });
      return identified;
    }
    let clip: LoadingClip | NewMidiClip;
    try {
      clip = isMidiDescriptor(identified)
        ? buildMidiClip(identified)
        : buildLoadingClip(identified);
    } catch (error) {
      // A MIDI clip the factory refuses (a time at the limit).
      refused.push({ clipId: identified.clipId, error: error as Error });
      return identified;
    }
    const held = heldOf(identified.clipId);
    if (held && clipKind(held) !== descriptor.kind) {
      // Held by another track and of the other kind: the editor refuses to
      // take it over (`daw-clip-error` there), so it is nowhere on this track.
      clips.push(clip);
      return identified;
    }
    const where = held ?? (isMidiClip(clip) ? midiClipAt(clip, tempo) : clip);
    const overlapError = clipOverlapError(
      descriptor.name || 'Untitled',
      placed,
      where,
      clipLabel(identified)
    );
    if (overlapError) {
      refused.push({ clipId: identified.clipId, error: overlapError });
    } else {
      clips.push(clip);
      placed.push(where);
    }
    return identified;
  });
  const { panLaw, ...fields } = mix;
  const timebase = declaredTimebase(descriptor.timebase, '<daw-track>', descriptor.kind);
  const { renderMode, spectrogramConfig, spectrogramColorMap } = descriptor;
  const base = {
    ...createTrack({ name: descriptor.name, kind: descriptor.kind, clips: [], ...fields }),
    // The law the track enters with (#684); 'auto' is the arrangement's default.
    ...(isDecidedPanLaw(panLaw) && { panLaw }),
    ...(timebase && { timebase }),
    ...(renderMode !== 'waveform' && { renderMode }),
    ...(spectrogramConfig && { spectrogramConfig }),
    ...(spectrogramColorMap && { spectrogramColorMap }),
  };
  const track: NewTrack = { ...base, id: trackId, clips };
  return { track, descriptor: changed ? { ...descriptor, clips: descClips } : descriptor, refused };
}

/**
 * Where a track that an element declares enters among the arrangement's: after
 * the nearest one before it in `declared` (document order) that has entered;
 * first when there is none.
 */
export function entryIndex(
  declared: readonly TrackId[],
  trackId: TrackId,
  arrangementIds: readonly TrackId[]
): number {
  const at = declared.indexOf(trackId);
  for (let i = at - 1; i >= 0; i--) {
    const position = arrangementIds.indexOf(declared[i]);
    if (position !== -1) return position + 1;
  }
  return 0;
}

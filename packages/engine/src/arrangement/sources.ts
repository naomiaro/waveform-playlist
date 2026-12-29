/**
 * What an arrangement's clips name, audio and MIDI files: which sources are
 * wanted, the loaders that fetch them (one for each kind), and the switch of a
 * loading clip to a loaded one.
 *
 * Wanted is every source a loading clip names in any state the arrangement
 * holds (the current tracks, each undo and redo state, an open transaction's
 * base), so an undo never starts a fetch again and a failed source stays
 * failed until `retry`. A loaded clip that carries both its `src` and its
 * `audioBuffer` gives the loader that buffer, and nothing is fetched for it.
 *
 * Nothing here holds tracks. The arrangement hands in its states to declare
 * what is wanted and to have the loaded sources applied; `value` is derived
 * from the loader and from what those passes found.
 */

import {
  clipTimeLimitMessage,
  clipTimeOverLimit,
  createSourceLoader,
  createValueSource,
  followSignal,
  isLoadingClip,
  isLoadingMidiClip,
  isMidiClip,
  isTimeLimit,
  sourceLabel,
  timeoutError,
} from '@waveform-playlist/core';
import type {
  ArrangementTrack,
  TrackClip,
  ClipSource,
  LoadingAudioClip,
  LoadingClip,
  LoadingMidiClip,
  MidiClip,
  NewMidiClip,
  SongTempo,
  SourceLoader,
  SourceState,
  ValueSource,
} from '@waveform-playlist/core';
import type { LoadSource } from './loadSource';
import type { LoadMidiSource, MidiSource } from './loadMidiSource';
import { midiClipOfLength, type MidiClips } from './midiClips';
import {
  assertMidiSource,
  beatsUntilNext,
  notesOfLoadingClip,
  unnamedTrackWarning,
} from './resolveLoadingMidiClip';
import { fitArrivedClip, resolveLoadingClip } from './resolveLoadingClip';
import type { ClipPlaces } from './places';
import type { NextClip, ResolvedLoadingClip } from './resolveLoadingClip';

type Tracks = readonly ArrangementTrack[];

/** Where one source is. `error` is there when it failed. */
export interface ArrangementSourceState {
  status: 'pending' | 'loaded' | 'failed';
  error?: Error;
}

/** What `arrangement.sources` holds. A new object only when a status changes. */
export interface ArrangementSourcesValue {
  /** Every source the arrangement's clips name. The order of the entries means nothing. */
  sources: ReadonlyMap<ClipSource, ArrangementSourceState>;
  pendingCount: number;
  failedCount: number;
  /** True while a source is pending. */
  isLoading: boolean;
  /**
   * Whether a press of Play would play: false until the arrangement's first
   * ready, true from then on, never false again. The first ready is the first
   * time an engine is attached, no source is pending and no
   * `holdFirstReady()` is held, checked in a microtask after each change, so
   * tracks added in the same task are counted first (#1203).
   */
  canPlay: boolean;
}

/** Which state a file has that is loaded as audio and as MIDI. */
const WEIGHT = { loaded: 0, pending: 1, failed: 2 } as const;

const EMPTY_VALUE: ArrangementSourcesValue = {
  sources: new Map(),
  pendingCount: 0,
  failedCount: 0,
  isLoading: false,
  canPlay: false,
};

/** The arrangement's two limits on a load, in milliseconds (`Infinity`: no limit). */
export interface SourceLoadLimits {
  /** The total time one load may take, enforced here around any `loadSource`. */
  timeout: number;
  /** How long a load may go without receiving data: handed to `loadSource`, not enforced here. */
  stallTimeout: number;
}

/** How a source of each kind is loaded; `midi` is null when the app gave no loader. */
export interface SourceLoads {
  audio: LoadSource;
  midi: LoadMidiSource | null;
}

const NO_MIDI_LOADER =
  'a MIDI clip names a file, and the arrangement has no loadMidiSource: give it ' +
  "the one of '@dawcore/midi', createArrangement({ loadMidiSource })";

/** What one track object names. Worked out once per object: tracks are never written to. */
interface TrackSources {
  /** The loading clips the track holds. */
  loading: readonly LoadingClip[];
  /** Loaded clips that carry their source and its audio. */
  carried: ReadonlyArray<readonly [ClipSource, AudioBuffer]>;
}

interface Deferred {
  promise: Promise<void>;
  resolve(): void;
}

function deferred(): Deferred {
  let resolve = () => {};
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function sameMembers<T>(a: ReadonlySet<T>, b: ReadonlySet<T>): boolean {
  if (a.size !== b.size) return false;
  for (const member of a) if (!b.has(member)) return false;
  return true;
}

export class ArrangementSources {
  readonly value: ValueSource<ArrangementSourcesValue>;
  private readonly _publish: (value: ArrangementSourcesValue) => void;
  private readonly _loader: SourceLoader<ClipSource, AudioBuffer>;
  private readonly _midiLoader: SourceLoader<ClipSource, MidiSource>;
  private readonly _trackSources = new WeakMap<ArrangementTrack, TrackSources>();
  /** A loading clip and the buffer it was converted with: the same clip object every time. */
  private readonly _resolved = new WeakMap<
    LoadingAudioClip,
    { buffer: AudioBuffer; result: ResolvedLoadingClip }
  >();
  /** The same for a MIDI clip: a tempo change makes a new loading clip, so a result is at the tempo of now. */
  private readonly _resolvedMidi = new WeakMap<
    LoadingMidiClip,
    { file: MidiSource; result: { clip: MidiClip } | { unusable: string } }
  >();
  /** Per MIDI clip that was cut at the next one, by its length in beats: the same object in every state. */
  private readonly _midiCuts = new WeakMap<MidiClip, Map<number, MidiClip>>();
  /** What was said of a clip, for a clip with several objects (a tempo change, an edit of its track). */
  private readonly _said = new Set<string>();
  private _wanted: ReadonlySet<ClipSource> = new Set();
  private _wantedMidi: ReadonlySet<ClipSource> = new Set();
  /** Per source, the reason a clip of the CURRENT tracks could not be made (found by the last pass). */
  private _unusable: ReadonlyMap<ClipSource, string> = new Map();
  private _getContext: (() => Promise<BaseAudioContext>) | null = null;
  private _attached = deferred();
  /** While `declare` talks to the loader, its notifications are not acted on. */
  private _declaring = false;
  /** Counts declares, so one can tell that another ran inside it. */
  private _declares = 0;
  /** The first ready has happened (#1203): never false again. */
  private _canPlay = false;
  private _engineAttached = false;
  /** Open `holdFirstReady()` holds. */
  private _holds = 0;
  private _checkQueued = false;

  /**
   * @param loads how a source becomes an AudioBuffer, or the notes of a MIDI file
   * @param onSettled called when a source settled by itself (a load finished or failed)
   * @param limits how long a load may take
   * @param _midi makes the MIDI clips, as of clips that come in with their notes
   */
  constructor(
    loads: SourceLoads,
    onSettled: () => void,
    limits: SourceLoadLimits,
    private readonly _midi: MidiClips
  ) {
    const { source, publish } = createValueSource<ArrangementSourcesValue>(EMPTY_VALUE);
    this.value = source;
    this._publish = publish;
    this._loader = createSourceLoader<ClipSource, AudioBuffer>({
      load: async (src, signal) => {
        // Nothing is fetched until there is a context to decode with.
        let getContext = this._getContext;
        while (!getContext) {
          await this._attached.promise;
          getContext = this._getContext;
        }
        signal.throwIfAborted();
        const audioContext = await getContext();
        signal.throwIfAborted();
        // The time starts here: the wait for a context has no limit.
        return loadWithin(limits, src, signal, (own) =>
          loads.audio(src, { signal: own, audioContext, stallTimeout: limits.stallTimeout })
        );
      },
    });
    this._midiLoader = createSourceLoader<ClipSource, MidiSource>({
      load: async (src, signal) => {
        // It needs no context, and waits like audio: an arrangement without an
        // engine fetches nothing (React's StrictMode makes one it drops).
        if (!this._getContext) await this._attached.promise;
        signal.throwIfAborted();
        const { midi } = loads;
        if (!midi) throw new Error(NO_MIDI_LOADER);
        const file: unknown = await loadWithin(limits, src, signal, (own) =>
          midi(src, { signal: own, stallTimeout: limits.stallTimeout })
        );
        assertMidiSource(file, src);
        return file;
      },
    });
    const settled = () => {
      if (!this._declaring) onSettled();
    };
    this._loader.subscribe(settled);
    this._midiLoader.subscribe(settled);
  }

  /**
   * Give the loader a context to decode with; loads that were waiting start.
   * Returns the function that takes it away again: loads in flight are
   * aborted, loaded sources are kept, and the next attach starts the aborted
   * ones again.
   */
  attachDecodeContext(getContext: () => Promise<BaseAudioContext>): () => void {
    if (this._getContext) {
      console.warn(
        '[waveform-playlist] An arrangement decodes with one audio context at a time: a ' +
          'context was attached while another still is. Detach the first (dispose its ' +
          'engine) before attaching another.'
      );
    }
    this._getContext = getContext;
    this._attached.resolve();
    // Loads a detach aborted are pending without a load: this starts them.
    this._loader.setWanted(this._wanted);
    this._midiLoader.setWanted(this._wantedMidi);
    return () => {
      if (this._getContext !== getContext) return;
      this._getContext = null;
      this._attached = deferred();
      this._loader.suspend();
      this._midiLoader.suspend();
    };
  }

  /** Start a source whose load failed again. Does nothing for any other source. */
  retry(src: ClipSource): void {
    this._loader.retry(src);
    this._midiLoader.retry(src);
  }

  /**
   * Tell the loader what `states` name. The loader is touched only when the
   * set of wanted sources changed or a clip brought the audio of a source
   * that is not loaded yet.
   */
  declare(states: Iterable<Tracks>): void {
    const wanted = new Set<ClipSource>();
    const wantedMidi = new Set<ClipSource>();
    const carried = new Map<ClipSource, AudioBuffer>();
    for (const tracks of states) {
      for (const track of tracks) {
        const named = this._sourcesOf(track);
        for (const clip of named.loading) {
          (isLoadingMidiClip(clip) ? wantedMidi : wanted).add(clip.src);
        }
        for (const [src, buffer] of named.carried) if (!carried.has(src)) carried.set(src, buffer);
      }
    }
    // A source a loaded clip carries is kept as loaded for as long as it is named.
    for (const src of carried.keys()) wanted.add(src);

    // A load the loader aborts calls the app's abort listener, which can make a
    // change whose own declare runs inside this one, with newer states.
    const epoch = ++this._declares;
    const wasDeclaring = this._declaring;
    this._declaring = true;
    try {
      // The loader keeps the buffer it has for a source that is loaded already.
      for (const [src, buffer] of carried) {
        this._loader.provide(src, buffer);
        // That declare has set the wanted sources: this one's are older.
        if (this._declares !== epoch) return;
      }
      if (!sameMembers(wanted, this._wanted)) {
        this._wanted = wanted;
        this._loader.setWanted(wanted);
        if (this._declares !== epoch) return;
      }
      if (!sameMembers(wantedMidi, this._wantedMidi)) {
        this._wantedMidi = wantedMidi;
        this._midiLoader.setWanted(wantedMidi);
      }
    } finally {
      this._declaring = wasDeclaring;
    }
  }

  /**
   * One pass over every state: two functions that replace, in a tracks
   * array, every loading clip whose source is loaded with its loaded clip.
   * They remember each track they have seen, so states that shared a track
   * object go on sharing one, and they return the same array when nothing in
   * it changed. Call `current` with the current tracks FIRST, then `stored`
   * for each stored state, then `finishPass()`.
   *
   * A clip that cannot be made fails its source only while it is in the
   * current tracks: one that only an undo or redo state holds is not
   * something the app can see or mend.
   *
   * @param places the beat the loaded clip gets, and where it is cut
   * @param tempo the song's, for the times of a MIDI clip
   */
  beginPass(
    places: ClipPlaces,
    tempo: SongTempo
  ): {
    current(tracks: Tracks): Tracks;
    stored(tracks: Tracks): Tracks;
    /**
     * The loading clips with nothing of their audio left, by track id (#859):
     * the pass leaves them where they are, and the arrangement takes these
     * objects out of every state.
     */
    removals(): ReadonlyMap<string, ReadonlySet<LoadingClip>>;
  } {
    const loaded = this._loader.getSnapshot();
    const loadedMidi = this._midiLoader.getSnapshot();
    const unusable = new Map<ClipSource, string>();
    this._unusable = unusable;
    const seen = new Map<ArrangementTrack, ArrangementTrack>();
    let inCurrentTracks = false;
    const removals = new Map<string, Set<LoadingClip>>();
    let trackIdNow = '';

    const refuse = (clip: LoadingClip, reason: string): LoadingClip => {
      if (inCurrentTracks && !unusable.has(clip.src)) unusable.set(clip.src, reason);
      return clip;
    };
    const switchedMidi = (clip: LoadingMidiClip): TrackClip | LoadingClip => {
      const state = loadedMidi.get(clip.src);
      if (state?.status !== 'loaded') return clip;
      const result = this._resolveMidi(clip, state.value, tempo);
      return 'clip' in result ? result.clip : refuse(clip, result.unusable);
    };
    const switched = (clip: LoadingClip): TrackClip | LoadingClip => {
      if (isLoadingMidiClip(clip)) return switchedMidi(clip);
      const state = loaded.get(clip.src);
      if (state?.status !== 'loaded') return clip;
      const result = this._resolve(clip, state.value, places);
      if ('clip' in result) return result.clip;
      if ('removed' in result) {
        // Nothing of its audio is left: removed by the arrangement after the pass.
        const set = removals.get(trackIdNow) ?? new Set<LoadingClip>();
        removals.set(trackIdNow, set.add(clip));
        return clip;
      }
      return refuse(clip, result.unusable);
    };

    const mapTrack = (track: ArrangementTrack): ArrangementTrack => {
      const known = seen.get(track);
      if (known) return known;
      let next = track;
      if (this._sourcesOf(track).loading.length > 0) {
        trackIdNow = track.id;
        const mapped = track.clips.map((clip) => (isLoadingClip(clip) ? switched(clip) : clip));
        // A clip this pass removes is not a neighbour to be cut against.
        const fitted = fitArrivals(track.clips, mapped, places, removals.get(track.id));
        const clips = this._fitMidiArrivals(track.clips, fitted, tempo);
        if (clips.some((clip, i) => clip !== track.clips[i])) next = { ...track, clips };
      }
      seen.set(track, next);
      return next;
    };

    const apply = (tracks: Tracks): Tracks => {
      const next = tracks.map(mapTrack);
      return next.some((track, i) => track !== tracks[i]) ? next : tracks;
    };
    return {
      current: (tracks) => {
        inCurrentTracks = true;
        try {
          return apply(tracks);
        } finally {
          inCurrentTracks = false;
        }
      },
      stored: (tracks) => apply(tracks),
      removals: () => removals,
    };
  }

  /** After a pass over every state: publish `value` if a status changed. */
  finishPass(): void {
    const next = this._currentValue();
    const previous = this.value.getSnapshot();
    if (!sameValue(previous, next)) this._publish(next);
    this._queueFirstReadyCheck();
  }

  /** Whether an engine is attached: one of the conditions of the first ready. */
  setEngineAttached(attached: boolean): void {
    this._engineAttached = attached;
    if (attached) this._queueFirstReadyCheck();
  }

  /** See `Arrangement.holdFirstReady`. */
  holdFirstReady(): () => void {
    if (this._canPlay) return () => {};
    this._holds++;
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this._holds--;
      this._queueFirstReadyCheck();
    };
  }

  /**
   * Check for the first ready in a microtask: what the same task adds (the
   * tracks of a page, a hold) is counted first.
   */
  private _queueFirstReadyCheck(): void {
    if (this._canPlay || this._checkQueued) return;
    this._checkQueued = true;
    queueMicrotask(() => {
      this._checkQueued = false;
      if (this._canPlay || !this._engineAttached || this._holds > 0) return;
      const next = this._currentValue();
      if (next.pendingCount > 0) return;
      this._canPlay = true;
      this._publish({ ...next, canPlay: true });
    });
  }

  private _sayOnce(message: string): void {
    if (this._said.has(message)) return;
    this._said.add(message);
    console.warn(message);
  }

  private _resolveMidi(
    loading: LoadingMidiClip,
    file: MidiSource,
    tempo: SongTempo
  ): { clip: MidiClip } | { unusable: string } {
    const memo = this._resolvedMidi.get(loading);
    if (memo && memo.file === file) return memo.result;
    const notes = notesOfLoadingClip(loading, file);
    const result = 'clip' in notes ? this._withNotes(notes.clip, tempo) : notes;
    if ('clip' in result) {
      const warning = unnamedTrackWarning(loading, file);
      if (warning !== null) this._sayOnce(warning);
    }
    this._resolvedMidi.set(loading, { file, result });
    return result;
  }

  private _withNotes(
    given: NewMidiClip,
    tempo: SongTempo
  ): { clip: MidiClip } | { unusable: string } {
    const clip = this._midi.enterClip(given, tempo);
    const over = clipTimeOverLimit(clip);
    if (over === null) return { clip };
    return { unusable: `clip "${clip.id}": ${clipTimeLimitMessage(over, clip)}` };
  }

  /**
   * MIDI clips do not overlap either: one whose notes run into the next clip ends
   * where that one starts. In beats, which no tempo change moves apart.
   */
  private _fitMidiArrivals(
    before: readonly (TrackClip | LoadingClip)[],
    after: readonly (TrackClip | LoadingClip)[],
    tempo: SongTempo
  ): readonly (TrackClip | LoadingClip)[] {
    return after.map((clip, i) => {
      if (clip === before[i] || isLoadingClip(clip) || !isMidiClip(clip)) return clip;
      const cut = beatsUntilNext(clip, before);
      if (!cut) return clip;
      this._sayOnce(
        `[waveform-playlist] clip "${clip.id}": its notes ran into clip "${cut.next}" and were cut where it starts`
      );
      const cuts = this._midiCuts.get(clip) ?? new Map<number, MidiClip>();
      this._midiCuts.set(clip, cuts);
      const same = cuts.get(cut.durationBeats);
      if (same) return same;
      const fitted = this._midi.own(midiClipOfLength(clip, cut.durationBeats, tempo));
      cuts.set(cut.durationBeats, fitted);
      return fitted;
    });
  }

  private _resolve(
    clip: LoadingAudioClip,
    buffer: AudioBuffer,
    places: ClipPlaces
  ): ResolvedLoadingClip {
    const memo = this._resolved.get(clip);
    if (memo && memo.buffer === buffer) return memo.result;
    let result = resolveLoadingClip(clip, buffer);
    if ('clip' in result) {
      result = { clip: { ...result.clip, startBeat: places.beatOf(clip) } };
      places.copy(clip, result.clip);
    }
    this._resolved.set(clip, { buffer, result });
    return result;
  }

  private _sourcesOf(track: ArrangementTrack): TrackSources {
    const known = this._trackSources.get(track);
    if (known) return known;
    const loading: LoadingClip[] = [];
    const carried: Array<readonly [ClipSource, AudioBuffer]> = [];
    for (const clip of track.clips) {
      if (isLoadingClip(clip)) loading.push(clip);
      else if (clip.src !== undefined && clip.audioBuffer)
        carried.push([clip.src, clip.audioBuffer]);
    }
    const named: TrackSources = { loading, carried };
    this._trackSources.set(track, named);
    return named;
  }

  private _failure(src: ClipSource, message: string): Error {
    // The Error the value already shows for it, so an unchanged failure is the same state.
    const shown = this.value.getSnapshot().sources.get(src)?.error;
    return shown && shown.message === message ? shown : new Error(message);
  }

  private _currentValue(): ArrangementSourcesValue {
    const stateOf = (
      src: ClipSource,
      { status, error }: { status: SourceState<unknown>['status']; error?: Error }
    ): ArrangementSourceState => {
      const reason = this._unusable.get(src);
      if (status === 'failed') return { status, error };
      if (status === 'loaded' && reason !== undefined) {
        return { status: 'failed', error: this._failure(src, reason) };
      }
      return { status };
    };
    const sources = new Map<ClipSource, ArrangementSourceState>();
    const audio = this._loader.getSnapshot();
    for (const src of this._wanted) {
      sources.set(src, stateOf(src, audio.get(src) ?? { status: 'pending' }));
    }
    const midi = this._midiLoader.getSnapshot();
    for (const src of this._wantedMidi) {
      const state = stateOf(src, midi.get(src) ?? { status: 'pending' });
      // Named as audio too: failed when either is, else pending while either is.
      const other = sources.get(src);
      if (!other || WEIGHT[state.status] > WEIGHT[other.status]) sources.set(src, state);
    }
    let pendingCount = 0;
    let failedCount = 0;
    for (const state of sources.values()) {
      if (state.status === 'pending') pendingCount++;
      else if (state.status === 'failed') failedCount++;
    }
    return {
      sources,
      pendingCount,
      failedCount,
      isLoading: pendingCount > 0,
      canPlay: this._canPlay,
    };
  }
}

/**
 * One call of `load`, failed with a `TimeoutError` when it takes longer than
 * `limits.timeout`. The signal the load gets follows `outer`, the loader's, and
 * is aborted with that error too; a load that ignores it is failed all the same.
 */
function loadWithin<T>(
  { timeout }: SourceLoadLimits,
  src: ClipSource,
  outer: AbortSignal,
  load: (signal: AbortSignal) => Promise<T>
): Promise<T> {
  if (!isTimeLimit(timeout)) return load(outer);
  // The caller has checked that `outer` is not aborted: the listener
  // below, which clears the timer, would not run for an abort before this line.
  const { controller, release } = followSignal(outer);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timedOut = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      const error = timeoutError(
        `Loading ${sourceLabel(src)} took longer than ${timeout / 1000} s`
      );
      reject(error);
      controller.abort(error);
    }, timeout);
  });
  // Also when the loader aborts a load that never settles: no timer is left behind.
  controller.signal.addEventListener('abort', () => clearTimeout(timer), { once: true });
  const loaded = Promise.resolve().then(() => load(controller.signal));
  return Promise.race([loaded, timedOut]).finally(() => {
    clearTimeout(timer);
    release();
  });
}

/**
 * `after` (a track's clips with arrived audio switched in) with each clip that
 * arrived cut where the next clip was put (`fitArrivedClip`). A clip in
 * `removed` is no neighbour.
 */
function fitArrivals(
  before: readonly (TrackClip | LoadingClip)[],
  after: readonly (TrackClip | LoadingClip)[],
  places: ClipPlaces,
  removed: ReadonlySet<LoadingClip> = new Set()
): readonly (TrackClip | LoadingClip)[] {
  return after.map((clip, i) => {
    const loading = before[i];
    if (!isLoadingClip(loading) || isLoadingClip(clip) || isMidiClip(clip)) return clip;
    let next: NextClip | null = null;
    for (const other of before) {
      const gap = isLoadingClip(other) && removed.has(other) ? 0 : places.gap(loading, other);
      if (gap > 0 && (next === null || gap < next.gap)) next = { id: other.id, gap };
    }
    const fitted = fitArrivedClip(loading, clip, next);
    if (fitted !== clip) places.copy(clip, fitted);
    return fitted;
  });
}

function sameValue(a: ArrangementSourcesValue, b: ArrangementSourcesValue): boolean {
  if (a.canPlay !== b.canPlay || a.sources.size !== b.sources.size) return false;
  for (const [src, state] of b.sources) {
    const before = a.sources.get(src);
    if (!before || before.status !== state.status || before.error !== state.error) return false;
  }
  return true;
}

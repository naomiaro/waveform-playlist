import type {
  ClipTrack,
  MusicalTime,
  PanLaw,
  PlayoutTrack,
  TrackId,
} from '@waveform-playlist/core';
import type { Arrangement } from './arrangement';

/**
 * Interface for pluggable audio playback adapters.
 * Implement this to connect EditorEngine to any audio backend
 * (Tone.js, native Web Audio, HTMLAudioElement, etc.)
 */
export interface PlayoutAdapter {
  readonly audioContext: AudioContext;
  readonly ppqn: number;
  /** Set the adapter's tick resolution. Optional — adapters with fixed PPQN ignore this. */
  setPpqn?(ppqn: number): void;
  init(): Promise<void>;
  /**
   * Copies of the engine's tracks without their view fields (core's
   * `TRACK_VIEW_FIELDS`), sharing its clips: read them, never write to them.
   * A change of view fields alone causes no adapter call.
   */
  setTracks(tracks: readonly PlayoutTrack[]): void;
  /** Incrementally add a single track without rebuilding the entire playout. */
  addTrack?(track: PlayoutTrack): void;
  /** Incrementally remove a single track without rebuilding the entire playout. */
  removeTrack?(trackId: TrackId): void;
  /** Update a single track's clips (removes old, adds new). */
  updateTrack?(trackId: TrackId, track: PlayoutTrack): void;
  play(startTime: number, endTime?: number): void;
  /**
   * Move the end of the play that runs, or take it away (`undefined`: it plays
   * on), as if `play()` had been given that `endTime`. Nothing starts again: no
   * gap, no count-in, and a count-in in progress goes on. What is scheduled
   * past a nearer end must not sound, what a later end reaches must, and
   * `onPlaybackEnded` reports the end once, where it is then. An end at or
   * before the position ends the play. Does nothing while nothing plays. The
   * engine switches the loop off (`setLoop`) before it gives a play an end.
   *
   * Optional. The engine stops an adapter without it and plays it again from
   * the position that is heard, so its user hears a gap as long as it takes
   * the adapter to start: its `lookAhead` at least, about 0.1 s for one on
   * Tone.js, and silence for as long as a key that moves the end is held down.
   * An adapter with a count-in counts in again.
   */
  setPlayEnd?(endTime?: number): void;
  /**
   * Whether a take runs with this adapter. The engine calls it with `true`
   * before the play of a take (as the take is added, while its capture is still
   * starting) and with `false` once the last take has ended, was refused or was
   * cancelled, and before it lets go of the adapter. A count-in that is for
   * recording only depends on it. Optional: for an adapter that has none.
   */
  setRecording?(recording: boolean): void;
  pause(): void;
  stop(): void;
  /**
   * Move the position. While playing, the audio goes on from `time`, with no
   * end, and with no count-in. An adapter that has `setPlayEnd` may stop
   * instead (`isPlaying()` is then false), as the native transport does during
   * a count-in: the engine plays it from `time`. For one that has not,
   * `engine.seek()` calls this alone (after `setLoop()`, when a loop is on): when
   * it does not move the audio, `engine.setPlayEnd()` after it does, as both
   * editors call it.
   */
  seek(time: number): void;
  getCurrentTime(): number;
  isPlaying(): boolean;
  /** Subscribe to adapter-initiated playback completion (duration-limited
   *  play(start, end) reaching its end). NOT fired for consumer-initiated
   *  stop()/pause(). Pass null to unsubscribe. Optional — adapters without
   *  self-terminating playback (or whose consumers poll) omit it. */
  onPlaybackEnded?(callback: (() => void) | null): void;
  setMasterVolume(volume: number): void;
  setTrackVolume(trackId: TrackId, volume: number): void;
  setTrackMute(trackId: TrackId, muted: boolean): void;
  setTrackSolo(trackId: TrackId, soloed: boolean): void;
  setTrackPan(trackId: TrackId, pan: number): void;
  /**
   * A track's pan law changed (#684). `'auto'` means "from the track's
   * clips" (core's `trackPanLaw`); it is sent when an undo returns a track
   * without audio to it. Optional: an adapter without it is sent the track
   * again (`updateTrack`, else `setTracks`), with the law in `track.panLaw`.
   */
  setTrackPanLaw?(trackId: TrackId, panLaw: PanLaw): void;
  setLoop(enabled: boolean, start: number, end: number): void;
  /** Set tempo at a tick position. A defaulted (no atTick) call sets the base
   *  tempo on a single-entry map; adapters MAY refuse it when their tempo map
   *  has multiple entries (return `false`) so a "display BPM" write can't
   *  clobber a consumer-installed tempo curve (#407). Pass an explicit atTick
   *  to modify a multi-entry map. A `void` return counts as accepted. */
  setTempo?(bpm: number, atTick?: number): boolean | void;
  /** Set time signature at a tick position. */
  setMeter?(numerator: number, denominator: number, atTick?: number): void;
  /**
   * Every tempo and time signature that was set, in ticks of `ppqn`: by the
   * app, in the adapter's options or by the engine. A list is empty when none
   * was set (120 bpm, 4/4). Setting it replaces both lists, an empty one with
   * that default, or throws and changes nothing.
   *
   * The engine reads it when it lets go of the adapter, and gives it to the
   * adapter of the next engine on the arrangement, before the tracks: each
   * list that this one has empty. Optional: an adapter without it is given
   * one tempo, with `setTempo(bpm)`, when there was only one.
   */
  musicalTime?: MusicalTime;
  /**
   * Take the one listener that is told after every change of `musicalTime`,
   * whoever made it, with `musicalTime` and the conversions at the new time
   * already; `null` takes it away. The engine sets it, and so hears a tempo the
   * app sets on the adapter's own transport. Optional: without it only changes
   * made through the engine or the arrangement reach them.
   */
  onMusicalTimeChange?(callback: (() => void) | null): void;
  /** Convert ticks to seconds using the adapter's tempo map. Accepts a
   *  fractional tick position (e.g. from secondsToTicksExact). */
  ticksToSeconds?(tick: number): number;
  /** `ticksToSeconds` as it would be after `setTempo(bpm, atTick)`, changing
   *  nothing. The engine checks a tempo change with it before making it (a
   *  clip it would move to 2^22 s or past is refused). Without it, a change
   *  with no `atTick` is checked at one tempo for the whole timeline, and one
   *  with an `atTick` is not checked. */
  previewTempo?(bpm: number, atTick?: number): (tick: number) => number;
  /** Convert seconds to an integer tick using the adapter's tempo map. */
  secondsToTicks?(seconds: number): number;
  /** Convert seconds to a fractional tick position using the adapter's tempo
   *  map — for sub-tick placement (a recorded note between ticks, before
   *  quantising). The engine keeps the loop's place on the beats with it.
   *  Optional; an adapter that cannot provide it leaves it out, and a consumer
   *  that needs it falls back to secondsToTicks, as the engine does. */
  secondsToTicksExact?(seconds: number): number;
  /** Register a worklet module URL on this adapter's AudioContext.
   *  Abstracts native vs standardized-audio-context differences. */
  addWorkletModule?(url: string): Promise<void>;
  /** Create an AudioWorkletNode on this adapter's context.
   *  Required for standardized-audio-context (Tone.js) compatibility. */
  createAudioWorkletNode?(name: string, options?: AudioWorkletNodeOptions): AudioWorkletNode;
  /** Create a MediaStreamSource on this adapter's context. */
  createMediaStreamSource?(stream: MediaStream): MediaStreamAudioSourceNode;
  /** The master output AudioNode. Connect your own nodes (analyzers, recorders, etc.)
   *  in parallel or series. The adapter already routes this to audioContext.destination. */
  readonly masterOutputNode?: AudioNode;
  /** Audio scheduling lookahead in seconds — `getCurrentTime()` is this far ahead of
   *  what the listener actually hears. Tone.js Transport reports a position that's
   *  `lookAhead` ahead of audible (default 0.1s); native AudioContext-based adapters
   *  have no lookahead. Consumers visualizing playback position should use
   *  `EditorEngine.getAudibleTime()`, which applies this (plus
   *  `EditorEngine.outputLatency`) only while playing. Returns 0 or undefined when
   *  there's no lookahead. */
  readonly lookAhead?: number;
  /** The output latency the app gave, in seconds: how long after the audio context
   *  has played a sound the listener hears it. The playhead and everything that
   *  follows what is heard wait for it, and a take skips it unless
   *  `roundTripLatency` is given. `undefined`: the browser's figure counts. Read
   *  on every frame, so it can change during a play. */
  readonly outputLatency?: number | undefined;
  /** The round trip the app measured, in seconds: output and input latency together,
   *  without `lookAhead`, which is added. A take and its preview skip it in the place
   *  of the output latency; the playhead does not use it. `undefined`: a take skips
   *  the output latency. A take keeps what the adapter had when its playback began. */
  readonly roundTripLatency?: number | undefined;
  /** The browser's figure for the output latency, in seconds, for an adapter whose
   *  `audioContext` does not report `outputLatency` itself (Tone.js's default
   *  context). Return the current value; 0 while it is not known. Left out: the
   *  engine reads `audioContext.outputLatency`. */
  readonly contextOutputLatency?: number | undefined;
  /**
   * The MIDI of a track, ready to be rendered offline with the voices that play
   * it now: an export calls this once per MIDI track when it starts. A later
   * change of the voices (another SoundFont) does not change what it returns.
   * `null`: the track has no notes. Works while the adapter plays, and does not
   * change what is heard.
   *
   * Optional. Without it an export leaves MIDI tracks out, with a warning.
   */
  prepareMidiRender?(track: PlayoutTrack): MidiRender | null;
  dispose(): void;
}

/** The MIDI of one track, as an adapter's `prepareMidiRender()` gives it to an export. */
export interface MidiRender {
  /** When the last note has faded out, in seconds on the timeline. */
  readonly endTime: number;
  /**
   * The track's notes before its effects, volume, pan and mute, as they sound in
   * this stretch of the timeline: a note that began before `startTime` goes on in
   * it, and does not start again. One or two channels, at `sampleRate`.
   */
  render(window: MidiRenderWindow): Promise<AudioBuffer>;
}

/** The stretch of the timeline an export asks a `MidiRender` for. */
export interface MidiRenderWindow {
  /** Start on the timeline, in seconds. */
  readonly startTime: number;
  /** Length in seconds. */
  readonly duration: number;
  readonly sampleRate: number;
}

/**
 * Snapshot of playlist engine state, emitted on every state change.
 */
export interface EngineState {
  /**
   * The tracks, each with its current mixer values. The same array until the
   * tracks or the mix change. It is the engine's own, shared with the undo
   * history: never write to it or to a track or clip in it (copy first).
   * Outside production builds it is frozen, so a write throws.
   */
  tracks: readonly ClipTrack[];
  /** Monotonic counter incremented on any structural tracks mutation (setTracks, addTrack, removeTrack, moveClip, trimClip, splitClip). Does NOT change on per-track mixer edits — see `mixerVersion`. */
  tracksVersion: number;
  /** Monotonic counter incremented on per-track mixer edits (setTrackVolume, setTrackMute, setTrackSolo, setTrackPan). Lets consumers refresh a cached track snapshot to keep mixer state without triggering the structural resync work (audio-graph rewire, peak regeneration) gated on `tracksVersion`. */
  mixerVersion: number;
  duration: number;
  currentTime: number;
  isPlaying: boolean;
  samplesPerPixel: number;
  sampleRate: number;
  selectedTrackId: TrackId | null;
  zoomIndex: number;
  canZoomIn: boolean;
  canZoomOut: boolean;
  /** Start of the audio selection range. Guaranteed: selectionStart <= selectionEnd. */
  selectionStart: number;
  /** End of the audio selection range. Guaranteed: selectionStart <= selectionEnd. */
  selectionEnd: number;
  /** Master output volume (linear gain >= 0, default 1.0). */
  masterVolume: number;
  /** Start of the loop region, in seconds. A tempo change moves it, as a clip. Guaranteed: loopStart <= loopEnd. */
  loopStart: number;
  /** End of the loop region, in seconds. A tempo change moves it, as a clip. Guaranteed: loopStart <= loopEnd. */
  loopEnd: number;
  /** Whether loop playback is active. */
  isLoopEnabled: boolean;
  /** Tempo at the start of the timeline, in BPM; one set at a later tick does not change it. */
  bpm: number;
  /** Pulses per quarter note. */
  ppqn: number;
  /** Whether undo is available. */
  canUndo: boolean;
  /** Whether redo is available. */
  canRedo: boolean;
}

/** Options of `EditorEngine.dispose()`. */
export interface EngineDisposeOptions {
  /**
   * Leave the adapter undisposed (#848), for a host that plays another
   * arrangement on the same adapter next: playback is stopped, the engine
   * lets go of its arrangement and of the adapter's `onPlaybackEnded`, and a
   * new engine can be built with the adapter.
   */
  keepAdapter?: boolean;
}

/**
 * Configuration options for EditorEngine constructor.
 */
export interface EditorEngineOptions {
  adapter?: PlayoutAdapter;
  /**
   * The arrangement to play, from `createArrangement()`. It outlives the
   * engine: dispose the engine, build another on the same arrangement, and
   * the tracks, the mix and the undo history are all still there. Left out,
   * the engine makes an arrangement of its own. One engine at a time.
   */
  arrangement?: Arrangement;
  /** Audio sample rate (default 48000). Throws for a value that is not a positive finite number; `undefined` or `null` takes the default. */
  sampleRate?: number;
  samplesPerPixel?: number;
  zoomLevels?: number[];
  /**
   * Maximum number of undo steps (default 100). Only when the engine makes its
   * own arrangement; an arrangement that is passed in has its own limit.
   */
  undoLimit?: number;
  /**
   * `false`: the engine does not give its arrangement the adapter's audio
   * context to decode with, because the host does that itself with
   * `attachDecodeContext()`. Default `true`: an engine with an adapter
   * attaches `adapter.audioContext` when it is built and detaches it in
   * `dispose()`. An engine without an adapter has no context to attach.
   */
  attachDecodeContext?: boolean;
  /**
   * Initial tempo in BPM. Default: the adapter's own, else the one a passed `arrangement` was
   * left at by the engine before (with every later tempo, `PlayoutAdapter.musicalTime`), else 120.
   * A given one is set as `setTempo(bpm)` sets it: the adapter gets it, the clips move to their
   * beats at it, and a timeline with several tempos refuses it. Throws for a value that is not a
   * positive finite number; `undefined` or `null` takes the default.
   */
  bpm?: number;
  /**
   * Pulses per quarter note when there is no adapter, or when the adapter's `ppqn` is not a whole
   * number from 1 to 2^53 - 1. A valid `adapter.ppqn` is used before it. Either one that is given
   * but is not a whole number from 1 to 2^53 - 1 is ignored with a console warning: the next valid
   * one is used, else 960. `undefined` or `null` is passed over without a warning.
   */
  ppqn?: number;
}

/**
 * Events emitted by EditorEngine.
 */
export interface EngineEvents {
  statechange: (state: EngineState) => void;
  play: () => void;
  pause: () => void;
  /**
   * `how.atEnd`: the play came to the end it was given (`play(start, endTime)`,
   * `setPlayEnd`), and nobody called `stop()`. A play without an end goes on
   * until `stop()` or `pause()`.
   */
  stop: (how?: { readonly atEnd: true }) => void;
  /**
   * The adapter threw while a change of the arrangement was applied to it. The
   * change stands; the adapter may be out of step with it. Sent once for each
   * change the adapter threw on: an edit (the call that made it also throws the
   * error, unless it was made from inside a listener), and audio that arrived
   * by itself, which has no caller. With no listener, that last one is logged
   * with `console.error`.
   */
  adaptererror: (error: unknown) => void;
}

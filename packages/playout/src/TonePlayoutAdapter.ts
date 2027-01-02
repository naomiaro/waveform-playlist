import type {
  AudioClip,
  LatencyOptions,
  MusicalTime,
  PanLaw,
  PlayoutTrack,
  Track,
  TrackId,
} from '@waveform-playlist/core';
import {
  GivenLatencies,
  isMidiClip,
  ppqnProblem,
  tempoOf,
  trackPanLaw,
  trackKind,
} from '@waveform-playlist/core';
import type { PlayoutAdapter } from '@waveform-playlist/engine';
import { TonePlayout } from './TonePlayout';
import type { EffectsFunction } from './TonePlayout';
import type { ClipInfo, ToneTrack, TrackEffectsFunction } from './ToneTrack';
import { midiTrackParts } from './midiTrackParts';
import { prepareMidiRender } from './midiRender';
import { songTempo } from './songTempo';
import type { SoundFontCache } from './SoundFontCache';
import { now } from 'tone';
import {
  browserOutputLatency,
  getGlobalAudioContext,
  getGlobalContext,
  isNativeGlobalContext,
} from './audioContext';

export interface ToneAdapterOptions extends LatencyOptions {
  /** Master effects chain. */
  effects?: EffectsFunction;
  /**
   * Returns the effects function of a track, or `undefined` for none. Called
   * with the track's id each time the adapter builds that track's audio graph:
   * `setTracks`, `addTrack`, a SoundFont swap, and an `updateTrack` that
   * builds rather than edits in place (a MIDI track, or an audio track that
   * gets its first clip). An `updateTrack` that only changes the clips of an
   * audio track, also by taking the last one, keeps its graph and does not ask.
   * Nor does an engine's or an arrangement's `setTracks` for a track that stays:
   * to give it other effects, remove the track and add it again.
   */
  trackEffects?: (trackId: TrackId) => TrackEffectsFunction | undefined;
  /** When provided, MIDI clips use SoundFont sample playback instead of PolySynth */
  soundFontCache?: SoundFontCache;
  /** Ticks (pulses) per quarter note: a whole number from 1 to 2^53 - 1.
   *  Defaults to 192 (Tone.js native); `null` is read as not given. Any other
   *  value throws, as the native `Transport` constructor does.
   *
   *  It is the `PPQ` of `Tone.getTransport()`, for your own Tone.js parts: with
   *  480, `"480i"` is a beat. The song is in beats and does not depend on it.
   *  Tone does not convert what it has: with parts on the Transport already, or another
   *  adapter in use, its PPQ stays and a warning says so. */
  ppqn?: number;
}

/**
 * Effects wiring hooks consumed by dawcore's EffectsManager (structural match
 * for its EffectsTransportLike). All hooks require native-context mode —
 * effect chains carry native AudioNodes (incl. WAM worklets) that cannot join
 * a standardized-audio-context graph.
 */
export interface ToneEffectsTransport {
  /** Pre-fader track insert: clips → input … output → volume → pan → mute. */
  connectTrackEffects(trackId: TrackId, input: AudioNode, output: AudioNode): void;
  disconnectTrackEffects(trackId: TrackId): void;
  connectMasterOutput(node: AudioNode): void;
  disconnectMasterOutput(): void;
  readonly masterOutputNode: AudioNode;
}

export interface ToneAdapter extends PlayoutAdapter {
  /**
   * Provide or swap the SoundFont after creation. Rebuilds only the MIDI
   * tracks whose routing changes; audio tracks keep playing untouched.
   * Pass undefined to revert MIDI tracks to PolySynth synthesis.
   */
  setSoundFontCache(cache: SoundFontCache | undefined): void;
  /** The output latency the app gave, in seconds; set it at any time, also
   *  while playing. `undefined`: the engine uses what the browser reports. */
  outputLatency?: number | undefined;
  /** The round trip the app measured, in seconds, for the takes whose
   *  playback begins after it is set. `undefined`: a take skips the output latency. */
  roundTripLatency?: number | undefined;
  /** Effects wiring hooks (dawcore EffectsManager). Requires native-context mode. */
  readonly transport: ToneEffectsTransport;
}

/**
 * Capability check for Tone-specific adapter features. Structural, not
 * instanceof — any adapter implementing setSoundFontCache passes. Narrows a
 * generic PlayoutAdapter so soundfont calls typecheck without casts.
 */
export function isToneAdapter(adapter: PlayoutAdapter | null | undefined): adapter is ToneAdapter {
  return typeof (adapter as Partial<ToneAdapter>)?.setSoundFontCache === 'function';
}

/** The tick resolution of the adapter: 192 when not given; a ppqn core's rule
 *  refuses (`ppqnProblem`) throws, with the error text of the native
 *  `Transport`, so both shipped adapters refuse the same input the same way
 *  (#1147). */
function adapterPpqn(given: number | null | undefined): number {
  const ppqn = given ?? 192;
  const problem = ppqnProblem(ppqn);
  if (problem !== null) throw new Error('[waveform-playlist] createToneAdapter: ' + problem);
  return ppqn;
}

export function createToneAdapter(options?: ToneAdapterOptions): ToneAdapter {
  // Checked before anything is built: a refused ppqn leaves no Tone graph behind.
  const ppqn = adapterPpqn(options?.ppqn);
  const _latencies = new GivenLatencies('createToneAdapter', options);
  // Ensure the global shared context exists BEFORE creating the playout.
  // Without this, TonePlayout's Volume is created on Tone's default context,
  // which is replaced by getGlobalContext() later — causing cross-context errors.
  getGlobalContext();
  if (options?.ppqn != null) songTempo().countIn(ppqn);

  let _playoutGeneration = 1;
  let playout: TonePlayout | null = new TonePlayout({ effects: options?.effects });
  let _onPlaybackEnded: (() => void) | null = null;
  playout.setOnPlaybackComplete(() => {
    if (_playoutGeneration === 1) {
      _isPlaying = false;
      _onPlaybackEnded?.();
    }
  });
  let _isPlaying = false;
  let _loopEnabled = false;
  let _loopStart = 0;
  let _loopEnd = 0;
  let _audioInitialized = false;
  let _pendingInit: Promise<void> | null = null;
  let _musicalTime: MusicalTime | null = null;
  // What the notes, which are in beats, are timed by. An engine that lets go of
  // the adapter leaves it: the adapter keeps what it plays.
  let _noteTempo = tempoOf({ tempos: [] });
  let _soundFontCache = options?.soundFontCache;
  // Snapshot of the adapter's tracks, kept fresh by setTracks/addTrack/
  // updateTrack/removeTrack and the per-track control setters. Used by
  // setSoundFontCache to rebuild MIDI tracks without an engine round-trip.
  const _currentTracks = new Map<string, PlayoutTrack>();
  // What each MIDI track was built with (null = PolySynth), by track id. The
  // rebuild guard compares effective routing against this build record —
  // not against the previous setSoundFontCache argument — because the same
  // cache object can flip isLoaded after a late load().
  const _midiTrackBuild = new Map<string, SoundFontCache | null>();

  // A track is ONE playout track under its own id, built from its kind
  // (#756): audio clips for an audio track, MIDI clips for a MIDI track. The
  // engine rejects a track whose clips do not match its kind, so the filters
  // below only drop what cannot play yet (an undecoded clip, an empty note list).
  function playableAudioClips(track: PlayoutTrack) {
    return track.clips.filter((c): c is AudioClip => Boolean(c.audioBuffer) && !isMidiClip(c));
  }

  /** The clips as a playout track holds them: their starts counted from that of the first. */
  function clipInfosOf(audioClips: readonly AudioClip[], startTime: number): ClipInfo[] {
    return audioClips.map((clip) => ({
      buffer: clip.audioBuffer!,
      startTime: clip.start - startTime,
      duration: clip.duration,
      offset: clip.offset,
      fadeIn: clip.fadeIn,
      fadeOut: clip.fadeOut,
      gain: clip.gain,
    }));
  }

  /**
   * Gives an audio track that has a playout track the clips it has now, which
   * keeps its audio graph (no glitch), also when the last clip goes: that one
   * sounds until the track it was moved to takes over. False: there is none.
   */
  function replaceAudioClips(p: TonePlayout, track: PlayoutTrack): boolean {
    const audioClips = playableAudioClips(track);
    if (audioClips.length === 0) return p.replaceTrackClips(track.id, []);
    const startTime = Math.min(...audioClips.map((clip) => clip.start));
    const clipInfos = clipInfosOf(audioClips, startTime);
    // The track's own pan law (#684), exactly as on the native transport
    // and in the export; its clips do not change it.
    return p.replaceTrackClips(track.id, clipInfos, startTime, trackPanLaw(track));
  }

  /** `clipsLater`: the track is built with none of its clips. */
  function addAudioTrackToPlayout(p: TonePlayout, track: PlayoutTrack, clipsLater: boolean): void {
    const audioClips = playableAudioClips(track);
    if (audioClips.length === 0) return;

    const startTime = Math.min(...audioClips.map((clip) => clip.start));
    const endTime = Math.max(...audioClips.map((clip) => clip.start + clip.duration));

    const trackObj: Track = {
      id: track.id,
      // The adapter is not given the track's name (a view field, core's
      // TRACK_VIEW_FIELDS); nothing in TonePlayout reads this one.
      name: track.id,
      gain: track.volume,
      muted: track.muted,
      soloed: track.soloed,
      stereoPan: track.pan,
      startTime,
      endTime,
    };

    p.addTrack({
      clips: clipsLater ? [] : clipInfosOf(audioClips, startTime),
      track: trackObj,
      effects: options?.trackEffects?.(track.id),
      panLaw: trackPanLaw(track),
    });
  }

  function addMidiTrackToPlayout(p: TonePlayout, track: PlayoutTrack): void {
    const parts = midiTrackParts(track, _noteTempo, _soundFontCache);
    if (!parts) return;
    const { clips, startTime, endTime, soundFont } = parts;

    const trackId = track.id;

    const trackObj: Track = {
      id: trackId,
      // The adapter is not given the track's name (a view field, core's
      // TRACK_VIEW_FIELDS); nothing in TonePlayout reads this one.
      name: track.id,
      gain: track.volume,
      muted: track.muted,
      soloed: track.soloed,
      stereoPan: track.pan,
      startTime,
      endTime,
    };

    const effects = options?.trackEffects?.(track.id);

    if (soundFont) {
      p.addSoundFontTrack({ clips, track: trackObj, ...soundFont, effects });
    } else {
      p.addMidiTrack({ clips, track: trackObj, effects });
    }
    _midiTrackBuild.set(trackId, soundFont?.soundFontCache ?? null);
  }

  // Add a single PlayoutTrack to the playout (shared by buildPlayout and addTrack)
  function addTrackToPlayout(p: TonePlayout, track: PlayoutTrack, clipsLater = false): void {
    try {
      if (trackKind(track) === 'midi') {
        addMidiTrackToPlayout(p, track);
      } else {
        addAudioTrackToPlayout(p, track, clipsLater);
      }
    } finally {
      // Nothing to play, or it could not be built: its solo counts all the
      // same, as on the native transport.
      if (track.soloed && !p.getTrack(track.id)) p.setSolo(track.id, true);
    }
  }

  // Adds one track, to a song that may be playing: its clips join the play once
  // the track is there and its solo counts. A MIDI track has no handover; its
  // notes are started from the position.
  function addTrackToSong(p: TonePlayout, track: PlayoutTrack): void {
    addTrackToPlayout(p, track, _isPlaying);
    p.applyInitialSoloState();
    if (!_isPlaying) return;
    if (trackKind(track) === 'midi') p.resumeTrackMidPlayback(track.id);
    else replaceAudioClips(p, track);
  }

  // Recreates TonePlayout after dispose. The initial playout is created eagerly
  // above. setTracks() uses the incremental path when playout exists.
  function buildPlayout(tracks: readonly PlayoutTrack[]): void {
    if (playout) {
      try {
        playout.dispose();
      } catch (err) {
        console.warn('[waveform-playlist] Error disposing previous playout:' + ' ' + String(err));
      }
      playout = null;
    }

    _playoutGeneration++;
    const generation = _playoutGeneration;

    playout = new TonePlayout({
      effects: options?.effects,
    });

    // If Tone.start() was already called (AudioContext resumed), carry
    // initialization forward. Store the promise so adapter.init() can await it.
    if (_audioInitialized) {
      _pendingInit = playout.init().catch((err) => {
        console.warn(
          '[waveform-playlist] Failed to initialize playout. ' +
            'Audio playback will require another user gesture.' +
            ' ' +
            String(err)
        );
        _audioInitialized = false;
      });
    }

    if (_musicalTime) songTempo().setMusicalTime(playout, _musicalTime);
    for (const track of tracks) {
      addTrackToPlayout(playout, track);
    }
    playout.applyInitialSoloState();
    playout.setLoop(_loopEnabled, _loopStart, _loopEnd);

    playout.setOnPlaybackComplete(() => {
      if (generation === _playoutGeneration) {
        _isPlaying = false;
        _onPlaybackEnded?.();
      }
    });
  }

  function requireEffectsPlayout(): TonePlayout {
    if (!isNativeGlobalContext()) {
      throw new Error(
        '[waveform-playlist] Effects chains on the Tone adapter require a native ' +
          'AudioContext. Call configureGlobalContext({ nativeAudioContext: true }) from ' +
          '@waveform-playlist/playout before any audio initialization.'
      );
    }
    if (!playout) {
      throw new Error('[waveform-playlist] adapter.transport accessed after dispose.');
    }
    return playout;
  }

  const effectsTransport: ToneEffectsTransport = {
    connectTrackEffects: (trackId, input, output) =>
      requireEffectsPlayout().connectTrackEffects(trackId, input, output),
    disconnectTrackEffects: (trackId) => requireEffectsPlayout().disconnectTrackEffects(trackId),
    connectMasterOutput: (node) => requireEffectsPlayout().connectMasterOutput(node),
    disconnectMasterOutput: () => requireEffectsPlayout().disconnectMasterOutput(),
    get masterOutputNode(): AudioNode {
      return requireEffectsPlayout().masterBusInputNode;
    },
  };

  return {
    async init(): Promise<void> {
      // If buildPlayout already started init (rebuild after setTracks), await it
      if (_pendingInit) {
        await _pendingInit;
        _pendingInit = null;
        return;
      }
      if (playout) {
        await playout.init();
        _audioInitialized = true;
      }
    },

    setTracks(tracks: readonly PlayoutTrack[]): void {
      _currentTracks.clear();
      _midiTrackBuild.clear();
      for (const track of tracks) {
        _currentTracks.set(track.id, track);
      }

      if (!playout) {
        buildPlayout(tracks);
        return;
      }
      playout.silenceRemovedTracks();
      // Incremental: diff by track ID — only remove/add what changed
      const newTrackIds = new Set(tracks.map((t) => t.id));
      const oldTrackIds = new Set(playout.heldTrackIds());

      // Remove tracks no longer present
      for (const id of oldTrackIds) {
        if (!newTrackIds.has(id)) {
          playout.takeOutTrack(id);
        }
      }
      // Add or replace tracks
      for (const track of tracks) {
        if (oldTrackIds.has(track.id)) {
          playout.takeOutTrack(track.id);
        }
        addTrackToPlayout(playout, track);
      }
      playout.applyInitialSoloState();
      // Resume mid-clip sources if playing
      if (_isPlaying) {
        for (const track of tracks) {
          playout.resumeTrackMidPlayback(track.id);
        }
      }
    },

    updateTrack(trackId: TrackId, track: PlayoutTrack): void {
      _currentTracks.set(trackId, track);

      if (!playout) return;

      // A MIDI track is always rebuilt.
      if (trackKind(track) !== 'midi' && replaceAudioClips(playout, track)) {
        playout.applyInitialSoloState();
        return;
      }

      // Full remove and re-add: a MIDI track, or an audio track with no
      // playout track yet (an empty placeholder getting its first clip).
      playout.takeOutTrack(trackId);
      _midiTrackBuild.delete(trackId);
      addTrackToSong(playout, track);
    },

    addTrack(track: PlayoutTrack): void {
      _currentTracks.set(track.id, track);

      if (!playout) {
        console.warn(
          '[waveform-playlist] adapter.addTrack() called but playout is not available ' +
            '(adapter may have been disposed).'
        );
        return;
      }
      addTrackToSong(playout, track);
    },

    removeTrack(trackId: TrackId): void {
      _currentTracks.delete(trackId);
      _midiTrackBuild.delete(trackId);

      if (!playout) return;
      playout.removeTrack(trackId);
      playout.applyInitialSoloState();
    },

    play(startTime: number, endTime?: number): void {
      if (!playout) {
        console.warn(
          '[waveform-playlist] adapter.play() called but no playout is available. ' +
            'Tracks may not have been set, or the adapter was disposed.'
        );
        return;
      }
      const duration = endTime !== undefined ? endTime - startTime : undefined;
      playout.play(now(), startTime, duration);
      // Only set _isPlaying if play() didn't throw
      // (TonePlayout.play() re-throws after cleanup on Transport failure)
      _isPlaying = true;
    },

    setPlayEnd(endTime?: number): void {
      if (_isPlaying) playout?.setPlayEnd(endTime);
    },

    pause(): void {
      playout?.pause();
      _isPlaying = false;
    },

    stop(): void {
      playout?.stop();
      _isPlaying = false;
    },

    seek(time: number): void {
      if (!playout || !_isPlaying) {
        playout?.seekTo(time);
        return;
      }
      // The sources are on the audio context's clock and do not follow the
      // Transport: they are started again at the new position.
      _isPlaying = false; // stays so when the play below is refused
      playout.play(now(), time);
      _isPlaying = true;
    },

    getCurrentTime(): number {
      return playout?.getCurrentTime() ?? 0;
    },

    isPlaying(): boolean {
      return _isPlaying;
    },

    onPlaybackEnded(callback: (() => void) | null): void {
      _onPlaybackEnded = callback;
    },

    setMasterVolume(volume: number): void {
      playout?.setMasterGain(volume);
    },

    setTrackVolume(trackId: TrackId, volume: number): void {
      const existing = _currentTracks.get(trackId);
      if (existing) _currentTracks.set(trackId, { ...existing, volume });
      playout?.getTrack(trackId)?.setVolume(volume);
    },

    setTrackMute(trackId: TrackId, muted: boolean): void {
      const existing = _currentTracks.get(trackId);
      if (existing) _currentTracks.set(trackId, { ...existing, muted });
      playout?.setMute(trackId, muted);
    },

    setTrackSolo(trackId: TrackId, soloed: boolean): void {
      const existing = _currentTracks.get(trackId);
      if (existing) _currentTracks.set(trackId, { ...existing, soloed });
      playout?.setSolo(trackId, soloed);
    },

    setTrackPan(trackId: TrackId, pan: number): void {
      const existing = _currentTracks.get(trackId);
      if (existing) _currentTracks.set(trackId, { ...existing, pan });
      playout?.getTrack(trackId)?.setPan(pan);
    },

    // A track's pan law changed (#684). 'auto': from the clips of the track
    // last sent. The clips are not replaced; the pan stage ramps. A MIDI or
    // SoundFont track has no law to set.
    setTrackPanLaw(trackId: TrackId, panLaw: PanLaw): void {
      const existing = _currentTracks.get(trackId);
      const track = playout?.getTrack(trackId);
      if (!existing || !track || !('setPanLaw' in track)) return;
      (track as ToneTrack).setPanLaw(trackPanLaw({ ...existing, panLaw }));
    },

    setLoop(enabled: boolean, start: number, end: number): void {
      _loopEnabled = enabled;
      _loopStart = start;
      _loopEnd = end;
      playout?.setLoop(enabled, start, end);
    },

    get audioContext(): AudioContext {
      return getGlobalAudioContext();
    },

    get lookAhead(): number {
      // Tone.js Transport reports a position `lookAhead` ahead of what's audible.
      // Consumers visualizing playback should subtract this to align the playhead
      // with the listener's "now". Default is 0.1s on Tone Context wrappers.
      return getGlobalContext().lookAhead ?? 0;
    },

    get outputLatency(): number | undefined {
      return _latencies.outputLatency;
    },

    set outputLatency(seconds: number | undefined) {
      _latencies.outputLatency = seconds;
    },

    get roundTripLatency(): number | undefined {
      return _latencies.roundTripLatency;
    },

    set roundTripLatency(seconds: number | undefined) {
      _latencies.roundTripLatency = seconds;
    },

    get contextOutputLatency(): number {
      return browserOutputLatency(getGlobalAudioContext());
    },

    setMusicalTime(time: MusicalTime | null): void {
      const noteTempo = time ? tempoOf(time) : _noteTempo;
      if (playout) {
        if (time) songTempo().setMusicalTime(playout, time);
        else songTempo().letGo(playout);
      }
      // Kept once nothing can throw. The engine gives the tracks whose notes move again.
      _musicalTime = time;
      _noteTempo = noteTempo;
    },

    // --- Cross-context worklet support ---
    // Tone.js wraps standardized-audio-context. Native AudioWorkletNode constructor
    // rejects it ("parameter 1 is not of type 'BaseAudioContext'").
    // These methods use Tone.js Context wrappers that handle both context types.
    // Note: addWorkletModule is NOT needed — rawContext.audioWorklet.addModule() works
    // identically for both native and standardized contexts. Only node/source creation differs.

    createAudioWorkletNode(name: string, options?: AudioWorkletNodeOptions): AudioWorkletNode {
      return getGlobalContext().createAudioWorkletNode(name, options);
    },

    createMediaStreamSource(stream: MediaStream): MediaStreamAudioSourceNode {
      return getGlobalContext().createMediaStreamSource(stream);
    },

    get masterOutputNode(): AudioNode {
      if (!playout) {
        throw new Error(
          '[waveform-playlist] adapter.masterOutputNode accessed after dispose. ' +
            'Disconnect your analyzer before disposing the adapter.'
        );
      }
      return playout.masterOutputNode;
    },

    get transport(): ToneEffectsTransport {
      return effectsTransport;
    },

    prepareMidiRender(track) {
      // The voices the track was built with: a SoundFont that has loaded since
      // it was given plays only once it is given again.
      const built = _midiTrackBuild.get(track.id);
      return prepareMidiRender(
        track,
        _noteTempo,
        built === undefined ? _soundFontCache : (built ?? undefined)
      );
    },

    setSoundFontCache(cache: SoundFontCache | undefined): void {
      _soundFontCache = cache;
      if (cache && !cache.isLoaded) {
        console.warn(
          '[waveform-playlist] setSoundFontCache called with a SoundFontCache that is not ' +
            'loaded — MIDI tracks remain on PolySynth. Await cache.load() and call again.'
        );
      }
      if (!playout) return;

      const effective = cache?.isLoaded ? cache : null;
      const swapped: TrackId[] = [];

      for (const track of _currentTracks.values()) {
        if (trackKind(track) !== 'midi') continue;
        const hasNotes = track.clips.some((c) => c.midiNotes && c.midiNotes.length > 0);
        if (!hasNotes) continue;

        const midiTrackId = track.id;
        if (_midiTrackBuild.get(midiTrackId) === effective) continue;

        // Isolate per-track failures — a Tone.js graph error on one track
        // must not leave the remaining tracks stuck on their old routing
        // or escape into the caller (in React that unmounts the playlist
        // via the error boundary).
        try {
          playout.takeOutTrack(midiTrackId);
          addTrackToPlayout(playout, track);
          swapped.push(midiTrackId);
        } catch (err) {
          console.warn(
            `[waveform-playlist] SoundFont swap failed for track "${track.id}": ` + String(err)
          );
        }
      }

      if (swapped.length === 0) return;
      playout.applyInitialSoloState();
      if (!_isPlaying) return;
      // After the muting: a silent track would be heard until then.
      for (const id of swapped) {
        try {
          playout.resumeTrackMidPlayback(id);
        } catch (err) {
          console.warn(
            `[waveform-playlist] Track "${id}" could not go on after a SoundFont swap: ` +
              String(err)
          );
        }
      }
    },

    dispose(): void {
      try {
        playout?.dispose();
      } catch (err) {
        console.warn('[waveform-playlist] Error disposing playout: ' + String(err));
      }
      playout = null;
      _isPlaying = false;
      _onPlaybackEnded = null;
      _currentTracks.clear();
      _midiTrackBuild.clear();
    },
  };
}

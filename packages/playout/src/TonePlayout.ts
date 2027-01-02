import type { TrackId } from '@waveform-playlist/core';
import {
  Volume,
  Gain,
  ToneAudioNode,
  getDestination,
  start,
  now,
  getTransport,
  getContext,
  BaseContext,
} from 'tone';
import { askToStart, gainToDb, type DecidedPanLaw } from '@waveform-playlist/core';
import { browserContext } from './audioContext';
import { ToneTrack, ToneTrackOptions, type ClipInfo } from './ToneTrack';
import { MidiToneTrack, MidiToneTrackOptions } from './MidiToneTrack';
import type { PlayableTrack } from './MidiToneTrack';
import { SoundFontToneTrack, SoundFontToneTrackOptions } from './SoundFontToneTrack';
import type { SongLoop } from './songPlay';
import { songTempo } from './songTempo';
import { setGainNow } from './setGainNow';

export type EffectsFunction = (
  masterGainNode: Volume,
  destination: ToneAudioNode,
  isOffline: boolean
) => void | (() => void);

export interface TonePlayoutOptions {
  tracks?: ToneTrack[];
  masterGain?: number;
  effects?: EffectsFunction;
}

export class TonePlayout {
  private tracks: Map<TrackId, PlayableTrack> = new Map();
  /** Removed tracks that sound until the others take over. */
  private readonly retiredTracks = new Set<ToneTrack>();
  private masterVolume: Volume;
  private _masterTap: Gain;
  private isInitialized = false;
  private soloedTracks: Set<TrackId> = new Set();
  private manualMuteState: Map<string, boolean> = new Map();
  private effectsCleanup?: () => void;
  private onPlaybackCompleteCallback?: () => void;
  // The song on the Transport of the context this playout was made on.
  private readonly _song = songTempo();
  private _loop: SongLoop | null = null;
  private _masterChainNode: AudioNode | null = null;

  constructor(options: TonePlayoutOptions = {}) {
    this.masterVolume = new Volume(gainToDb(options.masterGain ?? 1));
    // Pass-through tap node for consumer connections (analyzers, recorders).
    // Shares the same standardized-audio-context as masterVolume.
    this._masterTap = new Gain(1);

    // Serial chain: masterVolume → tap → destination.
    // When effects are present: masterVolume → effects → tap → destination.
    // Consumers connect analyzers, effects, recorders to the tap node.
    if (options.effects) {
      const cleanup = options.effects(this.masterVolume, this._masterTap, false);
      if (cleanup) {
        this.effectsCleanup = cleanup;
      }
      this._masterTap.connect(getDestination());
    } else {
      this.masterVolume.chain(this._masterTap, getDestination());
    }

    if (options.tracks) {
      options.tracks.forEach((track) => {
        this.tracks.set(track.id, track);
        this.manualMuteState.set(track.id, track.muted);
      });
    }
  }

  private reportCompletion(): void {
    try {
      this.onPlaybackCompleteCallback?.();
    } catch (err) {
      console.warn(
        '[waveform-playlist] Error in playback completion callback:' + ' ' + String(err)
      );
    }
  }

  async init(): Promise<void> {
    if (this.isInitialized) return;

    // A refused resume stays pending. In this task, which can be a click's.
    askToStart(browserContext(getContext().rawContext as AudioContext));
    await start();
    this.isInitialized = true;
  }

  addTrack(trackOptions: ToneTrackOptions): ToneTrack {
    // Ensure tracks connect to master volume instead of destination
    const optionsWithDestination = {
      ...trackOptions,
      destination: this.masterVolume,
    };
    const toneTrack = new ToneTrack(optionsWithDestination);
    this.tracks.set(toneTrack.id, toneTrack);
    this.manualMuteState.set(toneTrack.id, trackOptions.track.muted ?? false);
    if (trackOptions.track.soloed) {
      this.soloedTracks.add(toneTrack.id);
    }
    return toneTrack;
  }

  addMidiTrack(trackOptions: MidiToneTrackOptions): MidiToneTrack {
    const optionsWithDestination = {
      ...trackOptions,
      destination: this.masterVolume,
    };
    const midiTrack = new MidiToneTrack(optionsWithDestination);
    this.tracks.set(midiTrack.id, midiTrack);
    this.manualMuteState.set(midiTrack.id, trackOptions.track.muted ?? false);
    if (trackOptions.track.soloed) {
      this.soloedTracks.add(midiTrack.id);
    }
    return midiTrack;
  }

  addSoundFontTrack(trackOptions: SoundFontToneTrackOptions): SoundFontToneTrack {
    const optionsWithDestination = {
      ...trackOptions,
      destination: this.masterVolume,
    };
    const sfTrack = new SoundFontToneTrack(optionsWithDestination);
    this.tracks.set(sfTrack.id, sfTrack);
    this.manualMuteState.set(sfTrack.id, trackOptions.track.muted ?? false);
    if (trackOptions.track.soloed) {
      this.soloedTracks.add(sfTrack.id);
    }
    return sfTrack;
  }

  /**
   * Apply solo muting after all tracks have been added.
   * Call this after adding all tracks to ensure solo logic is applied correctly.
   */
  applyInitialSoloState(): void {
    this.updateSoloMuting();
  }

  /**
   * Removes a track. The others sound again when it was the last one soloed.
   * For what sounds of an audio track that is the same edit as
   * `replaceTrackClips(trackId, [])`: it is heard until the others take over,
   * 20 to 35 ms, and the track is disposed then. One that has or had effects of
   * its own is silent at once: its chain can be taken apart before or after this
   * call, and the rest would be heard without it.
   */
  removeTrack(trackId: TrackId): void {
    const wasSoloed = this.soloedTracks.has(trackId);
    this.retireTrack(trackId)?.();
    if (wasSoloed) this.updateSoloMuting();
  }

  /**
   * Takes all tracks out, for a caller that builds the whole list again, and
   * returns what ends those that still sound, by track id: to be called once
   * the track that takes over is there. A MIDI track and one with effects are
   * silent at once (`removeTrack`). `applyInitialSoloState()` has to follow.
   * @internal
   */
  takeOutTracks(): Map<TrackId, () => void> {
    const ends = new Map<TrackId, () => void>();
    for (const trackId of [...this.tracks.keys()]) {
      const end = this.retireTrack(trackId);
      if (end) ends.set(trackId, end);
    }
    // One that is held for an id without a track, too.
    this.soloedTracks.clear();
    return ends;
  }

  /**
   * Takes a track out and leaves the muting of the others as it is. Returns
   * what ends its sound at the handover and disposes it then; undefined for one
   * that is silent and gone already.
   */
  private retireTrack(trackId: TrackId): (() => void) | undefined {
    const removed = this.tracks.get(trackId);
    const track = removed && 'whenSilent' in removed ? (removed as ToneTrack) : undefined;
    if (!track || track.hadEffects) {
      this.takeOutTrack(trackId);
      return undefined;
    }
    this.forgetTrack(trackId);
    this.retiredTracks.add(track);
    return () => {
      track.replaceClips([]);
      track.whenSilent(() => {
        this.retiredTracks.delete(track);
        track.dispose();
      });
    };
  }

  private forgetTrack(trackId: TrackId): void {
    this.tracks.delete(trackId);
    this.manualMuteState.delete(trackId);
    this.soloedTracks.delete(trackId);
  }

  /**
   * Removes a track and leaves the muting of the others as it is, for a caller
   * that builds the track again: a soloed one would let them sound in between.
   * `applyInitialSoloState()` has to follow.
   * @internal
   */
  takeOutTrack(trackId: TrackId): void {
    this.tracks.get(trackId)?.dispose();
    this.forgetTrack(trackId);
  }

  getTrack(trackId: TrackId): PlayableTrack | undefined {
    return this.tracks.get(trackId);
  }

  getTrackIds(): TrackId[] {
    return [...this.tracks.keys()];
  }

  /**
   * Replace clips on a track, preserving the track's audio graph.
   * Only works for ToneTrack (audio clips), not MidiToneTrack.
   * `panLaw` is the track's pan law (core's trackPanLaw); `undefined` or
   * `null` leaves it unchanged. A law that is not `'mono'` or `'stereo'`
   * throws (core's pan stage) before the clips are replaced.
   */
  replaceTrackClips(
    trackId: TrackId,
    newClips: ClipInfo[],
    newStartTime?: number,
    panLaw?: DecidedPanLaw
  ): boolean {
    const track = this.tracks.get(trackId);
    if (!track || !('replaceClips' in track)) return false;
    const toneTrack = track as ToneTrack;
    // The law first: a refused one throws before anything has changed.
    if (panLaw != null) {
      toneTrack.setPanLaw(panLaw);
    }
    toneTrack.replaceClips(newClips, newStartTime);
    return true;
  }

  /**
   * Start mid-clip sources for a specific track at the current Transport position.
   * Call after adding/updating a track during active playback so clips that span
   * the current position produce audio immediately.
   */
  resumeTrackMidPlayback(trackId: TrackId): void {
    const track = this.tracks.get(trackId);
    if (!track) return;
    // From the audible position, so new sources overlap with remaining buffered
    // audio for a seamless transition; what the Transport has yet to schedule
    // is left to its events.
    for (const { time, audible, scheduling, until } of this._song.stretches()) {
      track.setScheduleGuardOffset(scheduling);
      track.startMidClipSources(audible, time);
      // Fades were last prepared at play(), before this track was added or
      // swapped in — schedule its envelopes for the current cycle (no-op for
      // MIDI tracks, whose prepareFades is empty).
      track.prepareFades(time, audible);
      if (until !== undefined) track.stopAllSources(until);
    }
  }

  play(when?: number, offset?: number, duration?: number): void {
    if (!this.isInitialized) {
      throw new Error('[waveform-playlist] TonePlayout not initialized. Call init() first.');
    }

    const time = when ?? now();
    const seconds = offset ?? 0;
    const eachTrack = (run: (track: PlayableTrack) => void) => this.tracks.forEach(run);

    try {
      // Native sources do not respond to the Transport: those of a play that
      // still runs would sound on.
      this.stopAllSources();
      eachTrack((track) => track.cancelFades());
      this._song.start(this, {
        time,
        seconds,
        loop: this._loop,
        end: duration === undefined ? undefined : seconds + duration,
        onPass: (passTime, passSeconds) => this.startPass(passTime, passSeconds),
        onStop: (stopTime) => this.stopAllSources(stopTime),
        onEnd: () => this.reportCompletion(),
      });
      eachTrack((track) => {
        track.prepareFades(time, seconds);
        // What begins after the position is left to its event; the rest, the
        // clips the position is inside of among them, is started here.
        track.setScheduleGuardOffset(seconds);
        track.startMidClipSources(seconds, time);
      });
    } catch (err) {
      eachTrack((track) => track.cancelFades());
      this._song.rest(this, seconds);
      console.warn(
        '[waveform-playlist] Transport.start() failed. Audio playback could not begin.' +
          ' ' +
          String(err)
      );
      throw err;
    }
  }

  /**
   * The loop went back to `seconds` at the context time `time`, which is up to
   * the lookahead after now. The pass that ends is heard until then, so nothing
   * here acts before it: a clip that sounds keeps the gain node and the fades it
   * has, and what is cancelled is not heard yet.
   */
  private startPass(time: number, seconds: number): void {
    this.retiredTracks.forEach((track) => track.stopAllSources(time));
    this.tracks.forEach((track) => {
      try {
        track.stopAllSources(time);
        track.cancelFades();
        track.setScheduleGuardOffset(seconds);
        track.startMidClipSources(seconds, time);
        track.prepareFades(time, seconds);
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error re-scheduling track "${track.id}" on loop:` + ' ' + String(err)
        );
      }
    });
  }

  /**
   * Moves the end of the play that runs (`undefined`: it has none). The sources
   * play on untouched. An end that is already heard is reported now.
   */
  setPlayEnd(endTime?: number): void {
    this._song.setEnd(this, endTime);
  }

  private stopAllSources(when?: number): void {
    this.retiredTracks.forEach((track) => track.stopAllSources(when));
    this.tracks.forEach((track) => track.stopAllSources(when));
  }

  pause(): void {
    const position = this.getCurrentTime();
    this.haltTransport('pause');
    // Native AudioBufferSourceNodes ignore Transport state changes —
    // they must be explicitly stopped.
    this.stopAllSources();
    this.tracks.forEach((track) => track.cancelFades());
    this._song.rest(this, position);
  }

  stop(): void {
    this.haltTransport('stop');
    // Stop all native sources explicitly
    this.retiredTracks.forEach((track) => track.stopAllSources());
    this.tracks.forEach((track) => {
      try {
        track.stopAllSources();
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error stopping sources for track "${track.id}":` + ' ' + String(err)
        );
      }
    });
    this.tracks.forEach((track) => {
      try {
        track.cancelFades();
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error canceling fades for track "${track.id}":` + ' ' + String(err)
        );
      }
    });
    this._song.rest(this, 0);
  }

  /** Pauses or stops the Transport, unless another playout plays on it. */
  private haltTransport(how: 'pause' | 'stop'): void {
    if (this._song.isPlayedByAnother(this)) return;
    try {
      getTransport()[how]();
    } catch (err) {
      console.warn(`[waveform-playlist] Transport.${how}() failed:` + ' ' + String(err));
    }
  }

  setMasterGain(gain: number): void {
    setGainNow(this.masterVolume.volume, gainToDb(gain));
  }

  /** The master output tap node. In the signal chain: masterVolume → tap → destination.
   *  Connect analyzers/effects/recorders here — parallel or serial.
   *  The tap's native GainNode is on the same standardized-audio-context as adapter.audioContext. */
  get masterOutputNode(): GainNode {
    return this._masterTap.input;
  }

  /**
   * Native GainNode behind masterVolume.input — the master-bus junction that
   * per-track effect chains reconnect into (pre master volume). Distinct from
   * masterOutputNode (the post-volume tap for analyzers).
   */
  get masterBusInputNode(): GainNode {
    return (this.masterVolume.input as unknown as Gain).input;
  }

  /**
   * Insert an external chain on a track, PRE-FADER (#660): clips → input …
   * output → volume → pan → mute. The track wires both edges.
   */
  connectTrackEffects(trackId: TrackId, input: AudioNode, output: AudioNode): void {
    const track = this.tracks.get(trackId);
    if (!track) {
      throw new Error('[waveform-playlist] connectTrackEffects: unknown track "' + trackId + '"');
    }
    if (!(track instanceof ToneTrack)) {
      throw new Error(
        '[waveform-playlist] connectTrackEffects: per-track effects chains are not supported ' +
          'for MIDI tracks on the Tone adapter (track "' +
          trackId +
          '")'
      );
    }
    track.connectEffects(input, output);
  }

  /** Restore a track's direct connection. No-op for unknown or MIDI tracks. */
  disconnectTrackEffects(trackId: TrackId): void {
    const track = this.tracks.get(trackId);
    if (track instanceof ToneTrack) {
      track.disconnectEffects();
    }
  }

  /**
   * Insert an external master chain after the tap: masterVolume → [closure
   * effects] → tap → node (caller wires node.output → ctx.destination).
   */
  connectMasterOutput(node: AudioNode): void {
    // Guard the disconnect (as disconnectMasterOutput does) — a consumer may
    // have disposed the old chain node externally; the rewire must proceed.
    try {
      if (this._masterChainNode) {
        this._masterTap.disconnect(this._masterChainNode);
      } else {
        this._masterTap.disconnect(getDestination());
      }
    } catch (err) {
      console.warn('[waveform-playlist] connectMasterOutput disconnect: ' + String(err));
    }
    this._masterTap.connect(node);
    this._masterChainNode = node;
  }

  /** Restore tap → destination. Safe when no master chain is connected. */
  disconnectMasterOutput(): void {
    if (!this._masterChainNode) return;
    try {
      this._masterTap.disconnect(this._masterChainNode);
    } catch (err) {
      console.warn(
        '[waveform-playlist] disconnectMasterOutput: ' +
          (err instanceof Error ? err.message : String(err))
      );
    }
    this._masterTap.connect(getDestination());
    this._masterChainNode = null;
  }

  /** Also for an id with no track here: a soloed track with nothing to play keeps the others silent. */
  setSolo(trackId: TrackId, soloed: boolean): void {
    this.tracks.get(trackId)?.setSolo(soloed);
    if (soloed) {
      this.soloedTracks.add(trackId);
    } else {
      this.soloedTracks.delete(trackId);
    }
    this.updateSoloMuting();
  }

  private updateSoloMuting(): void {
    const hasSoloedTracks = this.soloedTracks.size > 0;

    this.tracks.forEach((track, id) => {
      if (hasSoloedTracks) {
        if (!this.soloedTracks.has(id)) {
          track.setMute(true);
        } else {
          const manuallyMuted = this.manualMuteState.get(id) ?? false;
          track.setMute(manuallyMuted);
        }
      } else {
        const manuallyMuted = this.manualMuteState.get(id) ?? false;
        track.setMute(manuallyMuted);
      }
    });
  }

  setMute(trackId: TrackId, muted: boolean): void {
    const track = this.tracks.get(trackId);
    if (track) {
      this.manualMuteState.set(trackId, muted);
      // Route through solo-aware muting: while any track is soloed, a
      // non-soloed track must stay silent regardless of its manual mute —
      // the manual state is remembered and applies when solo clears.
      this.updateSoloMuting();
    }
  }

  /** The loop of this playout's plays, the one that runs included. */
  setLoop(enabled: boolean, loopStart: number, loopEnd: number): void {
    this._loop = enabled ? { start: loopStart, end: loopEnd } : null;
    this._song.setLoop(this, this._loop);
  }

  getCurrentTime(): number {
    return this._song.position(this);
  }

  seekTo(time: number): void {
    this._song.rest(this, time);
  }

  dispose(): void {
    // Stop Transport and all active sources before disposing.
    // Without this, the global Transport singleton keeps firing scheduled
    // callbacks and native AudioBufferSourceNodes continue playing through
    // the shared AudioContext (e.g., during Docusaurus client-side navigation).
    try {
      this.stop();
    } catch (err) {
      console.warn(
        '[waveform-playlist] Error stopping Transport during dispose:' + ' ' + String(err)
      );
    }

    this.tracks.forEach((track) => {
      try {
        track.dispose();
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error disposing track "${track.id}":` + ' ' + String(err)
        );
      }
    });
    this.tracks.clear();
    this._song.letGo(this);

    if (this.effectsCleanup) {
      try {
        this.effectsCleanup();
      } catch (err) {
        console.warn(
          '[waveform-playlist] Error during master effects cleanup:' + ' ' + String(err)
        );
      }
    }

    try {
      this._masterTap.dispose();
    } catch (err) {
      console.warn('[waveform-playlist] Error disposing master tap: ' + String(err));
    }

    try {
      this.masterVolume.dispose();
    } catch (err) {
      console.warn('[waveform-playlist] Error disposing master volume: ' + String(err));
    }
  }

  get context(): BaseContext {
    return getContext();
  }

  get sampleRate(): number {
    return getContext().sampleRate;
  }

  setOnPlaybackComplete(callback: () => void): void {
    this.onPlaybackCompleteCallback = callback;
  }
}

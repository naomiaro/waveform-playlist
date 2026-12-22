import { clipEndUnits, clipTimeUnits, scheduleLiveClipFades } from '@waveform-playlist/core';
import type { PlayoutTrack, AudioClip, FadeType } from '@waveform-playlist/core';
import type { Tick, SchedulerEvent, SchedulerListener } from '../types';
import type { TempoMap } from '../timeline/tempo-map';
import type { TrackNode } from './track-node';

export interface ClipEvent extends SchedulerEvent {
  trackId: string;
  clipId: string;
  audioBuffer: AudioBuffer;
  /** Where this source starts on the timeline, in seconds. */
  start: number;
  /** Where in the audio buffer the source starts, in seconds. */
  offset: number;
  /** How long the source plays, in seconds. */
  duration: number;
  /** Clip gain multiplier */
  gain: number;
  /** Fade in duration, in seconds. */
  fadeInDuration: number;
  /** Fade out duration, in seconds. */
  fadeOutDuration: number;
  /** The fade-in's curve. Default: core's `DEFAULT_FADE_TYPE` (logarithmic). */
  fadeInType?: FadeType;
  /** The fade-out's curve. Default: core's `DEFAULT_FADE_TYPE` (logarithmic). */
  fadeOutType?: FadeType;
  /**
   * How far into the clip this source starts, in seconds: more than 0 for a
   * start mid-clip, which continues the fades from there. Default: 0.
   */
  clipElapsed?: number;
  /**
   * The clip's whole length in seconds, which `duration` is not when the
   * source starts mid-clip or is cut at the loop end. The fade-out ends at
   * the clip's own end. Default: `duration` after `clipElapsed`.
   */
  clipDuration?: number;
}

interface TrackClipState {
  track: PlayoutTrack;
  clips: readonly AudioClip[];
}

export class ClipPlayer implements SchedulerListener<ClipEvent> {
  private _audioContext: AudioContext;
  private _tempoMap: TempoMap;
  private _toAudioTime: (transportTime: number) => number;
  private _tracks: Map<string, TrackClipState> = new Map();
  private _trackNodes: Map<string, TrackNode> = new Map();
  /** `stopsAt`: the context time a position jump has told the source to stop at. */
  private _activeSources: Map<
    AudioBufferSourceNode,
    { trackId: string; gainNode: GainNode; stopsAt?: number }
  > = new Map();

  private _playEnd: number | null = null;

  constructor(
    audioContext: AudioContext,
    tempoMap: TempoMap,
    toAudioTime: (transportTime: number) => number
  ) {
    this._audioContext = audioContext;
    this._tempoMap = tempoMap;
    this._toAudioTime = toAudioTime;
  }

  /** Swap in a new (immutable) TempoMap (Transport does this on every tempo edit). */
  setTempoMap(tempoMap: TempoMap): void {
    this._tempoMap = tempoMap;
  }

  /** Where playback ends, in seconds (a bounded play): sources stop there, not
   *  at the timer tick that finds the end passed. Null: nowhere. */
  setPlayEnd(endSeconds: number | null): void {
    this._playEnd = endSeconds;
  }

  setTracks(tracks: readonly PlayoutTrack[], trackNodes: Map<string, TrackNode>): void {
    this._tracks.clear();
    this._trackNodes = trackNodes;
    for (const track of tracks) {
      this._tracks.set(track.id, { track, clips: track.clips });
    }
    const playing = new Set([...this._activeSources.values()].map(({ trackId }) => trackId));
    for (const trackId of playing) {
      if (!this._tracks.has(trackId)) this._silenceTrack(trackId);
    }
  }

  updateTrack(trackId: string, track: PlayoutTrack): void {
    this._tracks.set(trackId, { track, clips: track.clips });
    this._silenceTrack(trackId);
  }

  generate(fromTick: Tick, toTick: Tick): ClipEvent[] {
    const events: ClipEvent[] = [];

    for (const [trackId, state] of this._tracks) {
      for (const clip of state.clips) {
        if (!(clip.duration > 0)) continue;
        // A MIDI clip's source is its notes, not a buffer (#1096), as in the Tone adapter.
        if (!clip.audioBuffer || clip.midiNotes != null) continue;

        // Use startTick when available, fall back to the tick of the start
        const clipTick: number =
          clip.startTick !== undefined
            ? clip.startTick
            : (this._tempoMap.secondsToTicks(clip.start) as number);

        // Only schedule when the clip START falls within this window.
        // Clips that started in a previous window are already playing
        // (AudioBufferSourceNode runs for its full duration).
        // Mid-clip starts (seek, loop wrap) are handled by onPositionJump().
        if (clipTick < (fromTick as number)) continue;
        if (clipTick >= (toTick as number)) continue;

        // A clip's times are seconds: the same place on a timeline and in
        // a buffer of any sample rate, so nothing is converted here. A clip
        // that runs past a loop's end is given its whole length: the jump at
        // the wrap stops it there, and it plays on when the loop is switched
        // off or moved before then.
        events.push({
          trackId,
          clipId: clip.id,
          audioBuffer: clip.audioBuffer,
          tick: clipTick as Tick,
          start: clip.start,
          offset: clip.offset,
          duration: clip.duration,
          gain: clip.gain,
          fadeInDuration: clip.fadeIn?.duration ?? 0,
          fadeOutDuration: clip.fadeOut?.duration ?? 0,
          fadeInType: clip.fadeIn?.type,
          fadeOutType: clip.fadeOut?.type,
          clipDuration: clip.duration,
        });
      }
    }

    return events;
  }

  consume(event: ClipEvent): void {
    const trackNode = this._trackNodes.get(event.trackId);
    if (!trackNode) {
      console.warn(
        '[waveform-playlist] ClipPlayer.consume: no TrackNode for trackId "' +
          event.trackId +
          '", clipId "' +
          event.clipId +
          '" — clip will not play'
      );
      return;
    }

    // A source whose time has passed (the timer was held up) starts now, as far
    // in as it would be: it keeps its place against what plays on time.
    const transportSeconds = this._tempoMap.ticksToSeconds(event.tick);
    const due = this._toAudioTime(transportSeconds);
    const late = Math.max(0, this._audioContext.currentTime - due);
    const when = due + late;
    const offsetSeconds = event.offset + late;
    const untilPlayEnd = (this._playEnd ?? Infinity) - transportSeconds;
    const durationSeconds = Math.min(event.duration, untilPlayEnd) - late;
    if (!(durationSeconds > 0)) return;

    // Guard against invalid offset
    if (offsetSeconds >= event.audioBuffer.duration) {
      console.warn(
        '[waveform-playlist] ClipPlayer.consume: offset (' +
          offsetSeconds +
          's) exceeds audioBuffer.duration (' +
          event.audioBuffer.duration +
          's) for clipId "' +
          event.clipId +
          '" — clip will not play'
      );
      return;
    }

    const source = this._audioContext.createBufferSource();
    source.buffer = event.audioBuffer;

    // Create a gain node for per-clip gain and fades
    const gainNode = this._audioContext.createGain();
    gainNode.gain.value = event.gain;

    // The fades (AudioParam scheduling uses AudioContext time), by the same
    // function every other player and export uses. The fades are placed against the WHOLE clip, so a
    // source that starts mid-clip continues them, and one cut at the loop
    // end keeps its fade-out at the clip's own end.
    const elapsedSeconds = (event.clipElapsed ?? 0) + late;
    // A schedule the browser refuses is tried once more, and a clip whose
    // fades cannot be scheduled plays at its gain without them, so one clip
    // cannot stop `play()` or the rest of a pass (`scheduleLiveClipFades`).
    scheduleLiveClipFades(
      gainNode.gain,
      this._audioContext,
      {
        startTime: when,
        clipDuration: event.clipDuration ?? (event.clipElapsed ?? 0) + event.duration,
        gain: event.gain,
        elapsed: elapsedSeconds,
        fadeIn: { duration: event.fadeInDuration, type: event.fadeInType },
        fadeOut: { duration: event.fadeOutDuration, type: event.fadeOutType },
      },
      'clipId "' + event.clipId + '"'
    );

    source.connect(gainNode);
    gainNode.connect(trackNode.input);

    // Clean up when source finishes
    source.addEventListener('ended', () => {
      this._activeSources.delete(source);
      try {
        gainNode.disconnect();
      } catch (err) {
        console.warn('[waveform-playlist] ClipPlayer: error disconnecting gain node:', String(err));
      }
    });

    source.start(when, offsetSeconds, durationSeconds);
    // Known only once it plays: a source the browser refused has no end to wait for.
    this._activeSources.set(source, { trackId: event.trackId, gainNode });
  }

  onPositionJump(newTick: Tick): void {
    const now = this._tempoMap.ticksToSeconds(newTick);
    this._stopSourcesAt(this._toAudioTime(now));
    this._startSpanning(newTick);
  }

  /**
   * Plays tracks that changed during playback as they are now: what they had
   * scheduled stops, and the clips that span `fromTick` (the position) or start
   * before `toTick` (how far the scheduler has got) are started.
   */
  restartTracks(trackIds: ReadonlySet<string>, fromTick: Tick, toTick: Tick): void {
    for (const trackId of trackIds) this._silenceTrack(trackId);
    this._startSpanning(fromTick, trackIds);
    for (const event of this.generate(fromTick, toTick)) {
      if (trackIds.has(event.trackId)) this.consume(event);
    }
  }

  /** Starts, mid-clip, each clip that began before `newTick` and is not over. */
  private _startSpanning(newTick: Tick, only?: ReadonlySet<string>): void {
    const now = this._tempoMap.ticksToSeconds(newTick);
    const nowUnits = clipTimeUnits(now);

    // Re-schedule mid-clip sources for clips that span the new position
    for (const [trackId, state] of this._tracks) {
      if (only && !only.has(trackId)) continue;
      for (const clip of state.clips) {
        if (!(clip.duration > 0)) continue;
        // A MIDI clip's source is its notes, not a buffer (#1096), as in the Tone adapter.
        if (!clip.audioBuffer || clip.midiNotes != null) continue;

        // Start comparison in ticks (strict < to avoid double-scheduling)
        const clipTick: number =
          clip.startTick !== undefined
            ? clip.startTick
            : (this._tempoMap.secondsToTicks(clip.start) as number);

        if (clipTick >= (newTick as number)) continue; // hasn't started yet

        // End comparison on the clip-time grid, as every other comparison
        // of clip times is: a jump to a clip's end starts nothing.
        if (clipEndUnits(clip) <= nowUnits) continue; // already finished

        // How far into the clip we are, and how much of it is left.
        // The tick says the clip has started; a `start` that the tick is
        // ahead of by a rounding plays from the clip's beginning.
        const elapsed = Math.max(0, now - clip.start);
        const remaining = clip.duration - elapsed;
        if (!(remaining > 0)) continue;

        this.consume({
          trackId,
          clipId: clip.id,
          audioBuffer: clip.audioBuffer,
          tick: newTick as Tick,
          start: now,
          offset: clip.offset + elapsed,
          duration: remaining,
          gain: clip.gain,
          fadeInDuration: clip.fadeIn?.duration ?? 0,
          fadeOutDuration: clip.fadeOut?.duration ?? 0,
          fadeInType: clip.fadeIn?.type,
          fadeOutType: clip.fadeOut?.type,
          clipElapsed: elapsed,
          clipDuration: clip.duration,
        });
      }
    }
  }

  /**
   * Stops what plays when the new position is heard: at once for a seek, and at
   * the loop's end for a wrap, which is scheduled up to the lookahead before it.
   * The sources stay in the map until they have ended, so `silence()` reaches
   * them meanwhile. One that already has a time to stop keeps it: a second
   * `stop()` replaces the first, and a short loop wraps again before then.
   */
  private _stopSourcesAt(when: number): void {
    for (const [source, info] of this._activeSources) {
      if (info.stopsAt !== undefined && info.stopsAt <= when) continue;
      try {
        source.stop(Math.max(0, when));
        this._activeSources.set(source, { ...info, stopsAt: when });
      } catch (err) {
        console.warn(
          '[waveform-playlist] ClipPlayer.onPositionJump: error stopping source:',
          String(err)
        );
      }
    }
  }

  silence(): void {
    for (const [source, { gainNode }] of this._activeSources) {
      try {
        source.stop();
      } catch (err) {
        console.warn('[waveform-playlist] ClipPlayer.silence: error stopping source:', String(err));
      }
      try {
        gainNode.disconnect();
      } catch (err) {
        console.warn('[waveform-playlist] ClipPlayer.silence: error disconnecting:', String(err));
      }
    }
    this._activeSources.clear();
  }

  private _silenceTrack(trackId: string): void {
    const toDelete: AudioBufferSourceNode[] = [];
    for (const [source, info] of this._activeSources) {
      if (info.trackId === trackId) {
        try {
          source.stop();
        } catch (err) {
          console.warn(
            '[waveform-playlist] ClipPlayer._silenceTrack: error stopping source:',
            String(err)
          );
        }
        try {
          info.gainNode.disconnect();
        } catch (err) {
          console.warn(
            '[waveform-playlist] ClipPlayer._silenceTrack: error disconnecting:',
            String(err)
          );
        }
        toDelete.push(source);
      }
    }
    for (const source of toDelete) {
      this._activeSources.delete(source);
    }
  }
}

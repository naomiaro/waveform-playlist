import { Volume, Gain, ToneAudioNode, connect, getDestination, getContext } from 'tone';
import {
  Track,
  clipHandoverTime,
  clipJoinTime,
  gainToDb,
  isSameClipSound,
  playsToHandover,
  scheduleLiveClipFades,
  createPanStage,
  type ClipJoin,
  type ClipSound,
  type DecidedPanLaw,
  type Fade,
  type PanStage,
  type StartedSource,
  type TrackId,
} from '@waveform-playlist/core';
import { ActiveSources } from './activeSources';
import type { RunningStretch, SongEvent } from './songPlay';
import { songTempo } from './songTempo';

/**
 * Wires a track's effects, PRE-FADER (#660): connect `trackInput` through
 * your effects and into `faderInput`. The track's volume, pan and mute come
 * after, so the fader never changes how hard a compressor or distortion
 * works.
 *
 * The chain MUST end at `faderInput`. Anything connected elsewhere (the
 * master bus, `toDestination()`) bypasses the track's volume, pan, mute and
 * solo.
 *
 * @param trackInput - Where the track's clips/notes arrive (unity gain)
 * @param faderInput - The track's volume stage; connect the chain's end here
 * @param isOffline - Whether rendering offline (for export)
 * @returns Optional cleanup function called when the track is disposed
 */
export type TrackEffectsFunction = (
  trackInput: Gain,
  faderInput: ToneAudioNode,
  isOffline: boolean
) => void | (() => void);

export interface ClipInfo {
  buffer: AudioBuffer;
  startTime: number; // When this clip starts in the track timeline (seconds)
  duration: number; // How long this clip plays (seconds)
  offset: number; // Where to start playing within the buffer (seconds)
  fadeIn?: Fade;
  fadeOut?: Fade;
  gain: number; // Clip-level gain
}

export interface ToneTrackOptions {
  buffer?: AudioBuffer; // Legacy: single buffer (deprecated, use clips instead)
  clips?: ClipInfo[]; // Modern: array of clips
  track: Track;
  effects?: TrackEffectsFunction;
  destination?: ToneAudioNode;
  /** The track's pan law (core's trackPanLaw). Default: 'mono' */
  panLaw?: DecidedPanLaw;
}

/** Per-clip scheduling info and audio nodes */
interface ScheduledClip {
  clipInfo: ClipInfo;
  // Native GainNode with the clip's gain and fade envelope, of the pass that is
  // being scheduled. A pass that is still heard keeps its own (endPass()).
  fadeGainNode: GainNode;
  hasFades: boolean; // An envelope was scheduled on that node
  sources: ActiveSources;
  event: SongEvent; // At the clip's start, on the Transport
  // Who starts the clip in this pass: its event, or startMidClipSources(). It
  // also refuses ghost ticks: after stop/start cycles with loops, a stale
  // Clock._lastUpdate makes ticks of the previous cycle fire events at past
  // positions (Tone.js #1419).
  leftToEvent: boolean;
}

export class ToneTrack {
  private scheduledClips: ScheduledClip[];
  /** Clips an edit took off the track, whose sources sound until the handover. */
  private readonly leavingClips = new Set<ScheduledClip>();
  /** What is left to do once the last of those is silent (`whenSilent()`). */
  private onSilent?: () => void;
  private readonly song = songTempo();
  /** Pre-fader summing point: clip sources → inputGain → [effects] → volume. */
  private inputGain: Gain;
  private volumeNode: Volume;
  private panStage: PanStage;
  private muteGain: Gain;
  private track: Track;
  private effectsCleanup?: () => void;
  private _hasClosureEffects: boolean;
  private _hadEffects: boolean;
  private _effectsChain: { input: AudioNode; output: AudioNode } | null = null;

  constructor(options: ToneTrackOptions) {
    this.track = options.track;

    // Core's gain-matrix pan stage, built from native nodes on Tone's raw
    // context. The pan LAW is the track's own (core's trackPanLaw). It is
    // built first: a law that is not 'mono' or 'stereo' throws there, before
    // a Tone node exists that nothing would dispose.
    this.panStage = createPanStage(
      getContext().rawContext as BaseAudioContext,
      options.track.stereoPan,
      options.panLaw ?? 'mono'
    );
    // Create shared track-level Tone.js nodes
    this.inputGain = new Gain({ gain: 1 });
    this.volumeNode = new Volume(gainToDb(options.track.gain));
    this.muteGain = new Gain(options.track.muted ? 0 : 1);

    // Every source goes through the gain-matrix pan stage (never a Tone
    // Panner — see the playout CLAUDE.md): Volume → Pan → MuteGain → destination.
    // Tone's connect() helper makes the native → Tone edge.
    this.volumeNode.connect(this.panStage.input);
    connect(this.panStage.output, this.muteGain);
    this.muteGain.connect(options.destination || getDestination());

    // Pre-fader insert (#660): inputGain → [effects] → Volume. The fader,
    // pan and mute all come after the effects.
    this._hasClosureEffects = Boolean(options.effects);
    this._hadEffects = this._hasClosureEffects;
    if (options.effects) {
      const cleanup = options.effects(this.inputGain, this.volumeNode, false);
      if (cleanup) {
        this.effectsCleanup = cleanup;
      }
    } else {
      this.inputGain.connect(this.volumeNode);
    }

    // Create clips array - support both legacy single buffer and modern clips array
    const clipInfos: ClipInfo[] =
      options.clips ||
      (options.buffer
        ? [
            {
              buffer: options.buffer,
              startTime: 0,
              duration: options.buffer.duration,
              offset: 0,
              fadeIn: options.track.fadeIn,
              fadeOut: options.track.fadeOut,
              gain: 1,
            },
          ]
        : []);

    this.scheduledClips = [];
    clipInfos.forEach((clipInfo) => this.addClip(clipInfo));
  }

  /**
   * Create and start an AudioBufferSourceNode for a clip.
   * Sources are one-shot: each play or loop iteration creates a fresh one.
   */
  private startClipSource(
    scheduled: ScheduledClip,
    audioContextTime: number,
    offset: number,
    duration: number
  ): void {
    const { clipInfo, fadeGainNode, sources } = scheduled;
    const rawContext = getContext().rawContext as AudioContext;
    const source = rawContext.createBufferSource();
    source.buffer = clipInfo.buffer;
    source.connect(fadeGainNode);

    try {
      source.start(audioContextTime, offset, duration);
    } catch (err) {
      console.warn(
        `[waveform-playlist] Failed to start source on track "${this.id}" ` +
          `(time=${audioContextTime}, offset=${offset}, duration=${duration}):` +
          ' ' +
          String(err)
      );
      source.disconnect();
      return;
    }

    // The event of a timer that was held up comes with a past time.
    const startsAt = Math.max(audioContextTime, getContext().currentTime);
    const elapsed = offset - clipInfo.offset;
    sources.add(source, { startsAt, elapsed, stopsAt: startsAt + duration });
    source.onended = () => {
      sources.delete(source);
      const isLeaving = this.leavingClips.has(scheduled);
      // The gain node of a pass that has ended, or of a clip that is gone.
      if (isLeaving || scheduled.fadeGainNode !== fadeGainNode) fadeGainNode.disconnect();
      if (isLeaving && sources.size === 0) {
        // The one it got for the next pass, where nothing of it was started.
        if (scheduled.fadeGainNode !== fadeGainNode) scheduled.fadeGainNode.disconnect();
        this.forgetLeavingClip(scheduled);
      }
    };
  }

  /**
   * Leave the clips after `offset` (seconds) to their Transport events. Those
   * at or before it are startMidClipSources()'s. Must be called before
   * transport.start() and in the loop handler.
   */
  setScheduleGuardOffset(offset: number): void {
    this.scheduledClips.forEach((scheduled) => this.decideStart(scheduled, offset));
  }

  /** Whether the clip's event or startMidClipSources() starts it, from `offset` on. */
  private decideStart(scheduled: ScheduledClip, offset: number): void {
    scheduled.leftToEvent = this.song.isLeftToTone(scheduled.event, offset);
  }

  /**
   * Start the clips that have not ended at `transportOffset` and that no event
   * will start: those the position is inside of, and those that begin at it or
   * so close after it that the Transport may never visit their event's tick
   * (setScheduleGuardOffset()). `audioContextTime` is when the position is at
   * `transportOffset`; a clip that begins later starts that much later.
   */
  startMidClipSources(transportOffset: number, audioContextTime: number): void {
    this.scheduledClips.forEach((scheduled) => {
      if (!scheduled.leftToEvent) this.startClipAt(scheduled, transportOffset, audioContextTime);
    });
  }

  /**
   * Start one clip by hand, inside it or at its start; nothing once it has
   * ended. One whose time has passed starts as far in as it is late: a source
   * given a past time starts at its offset all the same, and stays late.
   */
  private startClipAt(
    scheduled: ScheduledClip,
    transportOffset: number,
    audioContextTime: number
  ): void {
    const { clipInfo } = scheduled;
    const startsAt = audioContextTime + this.track.startTime + clipInfo.startTime - transportOffset;
    const time = Math.max(startsAt, audioContextTime, getContext().currentTime);
    const elapsed = time - startsAt;
    if (elapsed >= clipInfo.duration) return;
    this.startClipSource(scheduled, time, clipInfo.offset + elapsed, clipInfo.duration - elapsed);
  }

  /** A gain node at the clip's own gain, into the track. */
  private createFadeGain(clipInfo: ClipInfo): GainNode {
    const fadeGainNode = (getContext().rawContext as AudioContext).createGain();
    fadeGainNode.gain.value = clipInfo.gain;
    fadeGainNode.connect(this.inputGain.input);
    return fadeGainNode;
  }

  /**
   * Add a clip to this track: a native GainNode for its fade envelope, kept
   * across play cycles (a loop pass that is still heard keeps the one it has),
   * and a permanent Transport event at its place on the timeline, which starts
   * the clip in every play and loop pass that is left to it.
   */
  addClip(clipInfo: ClipInfo): ScheduledClip {
    const absTransportTime = this.track.startTime + clipInfo.startTime;
    const scheduled: ScheduledClip = {
      clipInfo,
      fadeGainNode: this.createFadeGain(clipInfo),
      hasFades: false,
      sources: new ActiveSources(),
      event: this.song.schedule(absTransportTime, (audioContextTime) => {
        if (!scheduled.leftToEvent) return;
        this.startClipSource(scheduled, audioContextTime, clipInfo.offset, clipInfo.duration);
      }),
      leftToEvent: true,
    };
    this.scheduledClips.push(scheduled);
    return scheduled;
  }

  /**
   * Remove a scheduled clip by index. Clears the Transport event and
   * disconnects the fadeGainNode.
   */
  removeScheduledClip(index: number): void {
    const scheduled = this.scheduledClips[index];
    if (!scheduled) return;

    scheduled.sources.stop(undefined, this.id);
    try {
      this.song.clear(scheduled.event);
    } catch (err) {
      console.warn(
        '[waveform-playlist] removeScheduledClip: clear failed on track "' +
          this.id +
          '": ' +
          String(err)
      );
    }
    try {
      scheduled.fadeGainNode.disconnect();
    } catch (err) {
      console.warn(
        '[waveform-playlist] removeScheduledClip: disconnect failed on track "' +
          this.id +
          '": ' +
          String(err)
      );
    }

    this.scheduledClips.splice(index, 1);
  }

  /**
   * Switch the track's pan law (the gains ramp). The law is the track's own
   * (#684): its clips do not change it, on any renderer.
   */
  setPanLaw(panLaw: DecidedPanLaw): void {
    this.panStage.setPanLaw(panLaw);
  }

  /**
   * Replace the clips of this track. A clip that is heard the same as before
   * keeps its sources and its event: nothing of it is started again, also when
   * the track now begins elsewhere and its `startTime` in the track is another.
   * While the song plays, the others are exchanged at one time a little ahead,
   * so that neither a gap nor a delay is heard (core's `clipHandoverTime`).
   */
  replaceClips(newClips: ClipInfo[], newStartTime?: number): void {
    // One reading of the clock places all of the new clips, and says which are
    // started here and which by their event. It comes first: a loop that has
    // wrapped since the last tick starts its pass here, with the track as it was.
    const stretches = this.song.stretches();
    const before = this.scheduledClips.map((scheduled) => ({
      scheduled,
      sound: this.soundOf(scheduled.clipInfo),
    }));
    if (newStartTime !== undefined) this.track.startTime = newStartTime;

    const kept = new Set<ScheduledClip>();
    const toAdd: ClipInfo[] = [];
    for (const clipInfo of newClips) {
      const sound = this.soundOf(clipInfo);
      const same = before.find(
        (old) => !kept.has(old.scheduled) && isSameClipSound(old.sound, sound)
      )?.scheduled;
      if (same) {
        same.clipInfo = clipInfo;
        kept.add(same);
      } else {
        toAdd.push(clipInfo);
      }
    }

    const { currentTime, rawContext } = getContext();
    const handover = clipHandoverTime(rawContext as AudioContext);
    const gone = this.scheduledClips.filter((scheduled) => !kept.has(scheduled));
    gone.forEach((scheduled) => this.takeOff(scheduled));
    this.scheduledClips = [...kept];
    // With those of an edit just before: they stop where its new ones begin.
    const times = [...this.leavingClips].flatMap(({ sources }) => sources.times);
    // Where no clip of this track takes over, one of another may, at the wrap of
    // a loop: nothing is carried on past it.
    const isOnlyRemoved = (scheduled: ScheduledClip) =>
      toAdd.length === 0 && gone.includes(scheduled);
    this.leavingClips.forEach((scheduled) => {
      const carriers = isOnlyRemoved(scheduled) ? [] : times;
      const playsOn = (source: StartedSource) => playsToHandover(source, carriers, currentTime);
      scheduled.sources.handOver(handover, playsOn, this.id);
      if (scheduled.sources.size === 0) this.dropLeavingClip(scheduled);
    });
    const leaving = [...this.leavingClips].flatMap(({ sources }) => sources.times);

    const added = toAdd.map((clipInfo) => this.addClip(clipInfo));
    for (const stretch of stretches) {
      added.forEach((scheduled) =>
        this.joinPlay(scheduled, stretch, { currentTime, handover, leaving })
      );
    }
  }

  /** What is heard of a clip, at its place on the timeline. */
  private soundOf({ buffer, startTime, ...rest }: ClipInfo): ClipSound {
    return { ...rest, audioBuffer: buffer, start: this.track.startTime + startTime };
  }

  /** Takes a clip off the track; its sources are still to be stopped. */
  private takeOff(scheduled: ScheduledClip): void {
    try {
      this.song.clear(scheduled.event);
    } catch (err) {
      console.warn(
        '[waveform-playlist] replaceClips: clear failed on track "' + this.id + '": ' + String(err)
      );
    }
    this.leavingClips.add(scheduled);
  }

  /** Silences a clip that was to sound until the handover. */
  private dropLeavingClip(scheduled: ScheduledClip): void {
    scheduled.sources.stop(undefined, this.id);
    try {
      scheduled.fadeGainNode.disconnect();
    } catch (err) {
      console.warn(
        '[waveform-playlist] replaceClips: disconnect failed on track "' +
          this.id +
          '": ' +
          String(err)
      );
    }
    this.forgetLeavingClip(scheduled);
  }

  private forgetLeavingClip(scheduled: ScheduledClip): void {
    this.leavingClips.delete(scheduled);
    if (this.leavingClips.size === 0) this.onSilent?.();
  }

  /**
   * Calls `run` when nothing sounds of a track whose clips are all off it, which can be at once.
   * @internal
   */
  whenSilent(run: () => void): void {
    if (this.leavingClips.size === 0) run();
    else this.onSilent = run;
  }

  /** A clip that is new in a running play, for one stretch of it (core's `clipJoinTime`). */
  private joinPlay(
    scheduled: ScheduledClip,
    stretch: RunningStretch,
    exchange: Pick<ClipJoin, 'currentTime' | 'handover' | 'leaving'>
  ): void {
    const { scheduling, until } = stretch;
    const clipStart = this.track.startTime + scheduled.clipInfo.startTime;
    const clipStartsAt = stretch.time + clipStart - stretch.audible;
    const time = clipJoinTime({
      ...exchange,
      clipStartsAt,
      passBegins: stretch.time,
      passEnds: until,
    });
    if (until !== undefined && time >= until) return; // the pass is over by then
    const audible = stretch.audible + time - stretch.time;
    this.decideStart(scheduled, scheduling);
    if (!scheduled.leftToEvent) this.startClipAt(scheduled, audible, time);
    // Fades were prepared at play(), before this clip existed.
    this.prepareClipFades(scheduled, time, audible);
    if (until !== undefined) this.endPass(scheduled, until);
  }

  /**
   * End the clip's part in the pass that is over at `when`. What still sounds
   * keeps its gain node, with the fades of that pass on it, and the clip gets
   * another: one gain cannot have the envelopes of two passes at once.
   */
  private endPass(scheduled: ScheduledClip, when: number): void {
    if (scheduled.sources.size === 0) return;
    scheduled.sources.stop(when, this.id);
    this.renewFadeGain(scheduled);
  }

  private renewFadeGain(scheduled: ScheduledClip): void {
    scheduled.fadeGainNode = this.createFadeGain(scheduled.clipInfo);
    scheduled.hasFades = false;
  }

  /**
   * Stop all active AudioBufferSourceNodes, now or at `when` (context time),
   * the end of a loop pass. Native AudioBufferSourceNodes ignore Transport
   * state changes — they must be explicitly stopped.
   */
  stopAllSources(when?: number): void {
    [...this.leavingClips].forEach((scheduled) => {
      if (when === undefined) this.dropLeavingClip(scheduled);
      else scheduled.sources.stop(when, this.id);
    });
    this.scheduledClips.forEach((scheduled) => {
      if (when === undefined) scheduled.sources.stop(undefined, this.id);
      else this.endPass(scheduled, when);
    });
  }

  /**
   * Schedule a clip's fade envelope for one start of its source, with core's
   * scheduler (the one the native player and the exports use), on the native
   * `GainNode.gain` of the clip's fade node.
   *
   * @param startTime - AudioContext time at which the source starts.
   * @param elapsed - Seconds of the clip already past at that start.
   */
  private scheduleFades(scheduled: ScheduledClip, startTime: number, elapsed: number = 0): void {
    const { clipInfo, fadeGainNode } = scheduled;
    scheduled.hasFades = true;
    scheduleLiveClipFades(
      fadeGainNode.gain,
      getContext(),
      {
        startTime,
        clipDuration: clipInfo.duration,
        gain: clipInfo.gain,
        elapsed,
        fadeIn: clipInfo.fadeIn,
        fadeOut: clipInfo.fadeOut,
      },
      'a clip of track "' + this.id + '"'
    );
  }

  /**
   * Prepare fade envelopes for all clips based on Transport offset.
   * Called before Transport.start() to schedule fades at correct AudioContext times.
   */
  prepareFades(when: number, transportOffset: number): void {
    this.scheduledClips.forEach((scheduled) =>
      this.prepareClipFades(scheduled, when, transportOffset)
    );
  }

  /** One clip's fade envelope for a cycle that is at `transportOffset` at `when`. */
  private prepareClipFades(scheduled: ScheduledClip, when: number, transportOffset: number): void {
    const { startTime, duration } = scheduled.clipInfo;
    const untilStart = this.track.startTime + startTime - transportOffset;
    if (untilStart + duration <= 0) return; // clip already finished
    this.scheduleFades(scheduled, when + Math.max(0, untilStart), Math.max(0, -untilStart));
  }

  /**
   * Take the fades off: each clip gets a clean gain node at its own gain.
   * Not `cancelScheduledValues()`: in Firefox a value curve that has begun
   * plays on through it, and the param refuses every other value until the end
   * of the curve (`NotSupportedError`; run in Firefox 159). What still sounds
   * keeps the old node, which goes when that has ended.
   */
  cancelFades(): void {
    this.scheduledClips.forEach((scheduled) => {
      if (!scheduled.hasFades) return;
      const { fadeGainNode, sources } = scheduled;
      this.renewFadeGain(scheduled);
      if (sources.size === 0) fadeGainNode.disconnect();
    });
  }

  setVolume(gain: number): void {
    this.track.gain = gain;
    this.volumeNode.volume.value = gainToDb(gain);
  }

  setPan(pan: number): void {
    this.track.stereoPan = pan;
    this.panStage.setPan(pan);
  }

  setMute(muted: boolean): void {
    this.track.muted = muted;
    const value = muted ? 0 : 1;
    // Use setValueAtTime on the raw AudioParam to ensure the value is applied
    // even when the AudioContext is suspended. Setting .gain.value on the Tone.js
    // Signal wrapper doesn't propagate to the underlying AudioParam until the
    // context resumes, causing a brief audio glitch (e.g., all tracks audible
    // before solo muting takes effect). `Gain.input` is the native GainNode
    // (public Tone API), so no private field is involved.
    this.muteGain.input.gain.setValueAtTime(value, 0);
    this.muteGain.gain.value = value;
  }

  setSolo(soloed: boolean): void {
    this.track.soloed = soloed;
  }

  /** Native node behind the Volume stage — where an external chain returns. */
  private get _faderNativeInput(): AudioNode {
    // Volume.input is a Tone.js Gain<"decibels"> whose .input is the native
    // GainNode; cast through unknown (Gain<"decibels"> vs Gain<"gain">).
    return (this.volumeNode.input as unknown as Gain).input;
  }

  /**
   * Insert an external effects chain PRE-FADER (#660):
   * `inputGain → input … output → volume → pan → mute`. The track owns both
   * edges; the caller only builds what lies between the two nodes (pass the
   * same node twice for a single-node effect). Replaces any chain connected
   * earlier; the chain that is connected already is never let go (a block
   * rendered in between would be missing from what sounds). Mutually exclusive
   * with the TrackEffectsFunction closure model.
   */
  connectEffects(input: AudioNode, output: AudioNode): void {
    if (this._hasClosureEffects) {
      throw new Error(
        '[waveform-playlist] Track "' +
          this.track.id +
          '" was built with a TrackEffectsFunction closure — transport effects hooks and ' +
          'closure effects are mutually exclusive.'
      );
    }
    if (this._effectsChain?.input === input && this._effectsChain.output === output) {
      // Connecting twice adds nothing; an edge the caller took away comes back.
      this.inputGain.connect(input);
      output.connect(this._faderNativeInput);
      return;
    }
    this._releaseEffectsChain();
    // Guard the disconnect — the rewire must proceed even if the direct edge
    // is already gone.
    try {
      this.inputGain.disconnect();
    } catch (err) {
      console.warn(
        '[waveform-playlist] connectEffects disconnect on track "' +
          this.track.id +
          '": ' +
          String(err)
      );
    }
    this.inputGain.connect(input);
    output.connect(this._faderNativeInput);
    this._effectsChain = { input, output };
    this._hadEffects = true;
  }

  /** Restore the direct inputGain → volume connection. Safe when nothing is connected. */
  disconnectEffects(): void {
    if (!this._effectsChain) return;
    this._releaseEffectsChain();
    try {
      this.inputGain.disconnect();
    } catch (err) {
      console.warn(
        '[waveform-playlist] disconnectEffects: ' +
          (err instanceof Error ? err.message : String(err))
      );
    }
    this.inputGain.connect(this.volumeNode);
  }

  /**
   * Whether the track has effects of its own or had some: a `trackEffects`
   * function, also one that connects an empty chain, or `connectEffects()`.
   * @internal
   */
  get hadEffects(): boolean {
    return this._hadEffects;
  }

  /** Targeted disconnect of the chain's return edge (output → volume); a
   *  consumer may have disposed its chain first, so failures only warn. */
  private _releaseEffectsChain(): void {
    if (!this._effectsChain) return;
    try {
      this._effectsChain.output.disconnect(this._faderNativeInput);
    } catch (err) {
      console.warn(
        '[waveform-playlist] effects chain was already disconnected from track "' +
          this.track.id +
          '": ' +
          String(err)
      );
    }
    this._effectsChain = null;
  }

  dispose(): void {
    // First: the rest must not be heard without the effects.
    this.stopAllSources();

    if (this.effectsCleanup) {
      try {
        this.effectsCleanup();
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error during track "${this.id}" effects cleanup:` + ' ' + String(err)
        );
      }
    }

    // Clear Transport schedule events and disconnect native fade gain nodes
    this.scheduledClips.forEach((scheduled, index) => {
      try {
        this.song.clear(scheduled.event);
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error clearing schedule ${index} on track "${this.id}":` +
            ' ' +
            String(err)
        );
      }
      try {
        scheduled.fadeGainNode.disconnect();
      } catch (err) {
        console.warn(
          `[waveform-playlist] Error disconnecting fadeGain ${index} on track "${this.id}":` +
            ' ' +
            String(err)
        );
      }
    });

    // Drop an external chain's return edge so it stops feeding (and
    // retaining) this track's dead volume node.
    this._releaseEffectsChain();
    try {
      this.inputGain.dispose();
    } catch (err) {
      console.warn(
        `[waveform-playlist] Error disposing inputGain on track "${this.id}":` + ' ' + String(err)
      );
    }
    try {
      this.volumeNode.dispose();
    } catch (err) {
      console.warn(
        `[waveform-playlist] Error disposing volumeNode on track "${this.id}":` + ' ' + String(err)
      );
    }
    try {
      this.panStage.dispose();
    } catch (err) {
      console.warn(
        `[waveform-playlist] Error disposing panNode on track "${this.id}":` + ' ' + String(err)
      );
    }
    try {
      this.muteGain.dispose();
    } catch (err) {
      console.warn(
        `[waveform-playlist] Error disposing muteGain on track "${this.id}":` + ' ' + String(err)
      );
    }
  }

  get id(): TrackId {
    return this.track.id;
  }

  get duration(): number {
    // Max end across clips — the array is NOT sorted by startTime
    // (replaceClips/addClip append), so array-last is not the latest-ending.
    let max = 0;
    for (const { clipInfo } of this.scheduledClips) {
      const end = clipInfo.startTime + clipInfo.duration;
      if (end > max) max = end;
    }
    return max;
  }

  get buffer(): AudioBuffer {
    return this.scheduledClips[0]?.clipInfo.buffer;
  }

  get muted(): boolean {
    return this.track.muted;
  }

  get startTime(): number {
    return this.track.startTime;
  }
}

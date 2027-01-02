import {
  BEAT_UNITS_PER_QUARTER,
  beatUnits,
  clipEndUnits,
  clipHandoverTime,
  clipJoinTime,
  clipTimeUnits,
  isSameClipSound,
  playsToHandover,
  scheduleLiveClipFades,
} from '@waveform-playlist/core';
import type {
  AudioClip,
  ClipJoin,
  PlayoutTrack,
  StartedSource,
  TrackClip,
  FadeType,
  ClipId,
  TempoMap,
  TrackId,
} from '@waveform-playlist/core';
import type { Tick, SchedulerEvent, SchedulerListener } from '../types';
import type { TrackNode } from './track-node';

export interface ClipEvent extends SchedulerEvent {
  trackId: TrackId;
  clipId: ClipId;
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

interface ActiveSource {
  readonly trackId: TrackId;
  /** The track's nodes it plays into; a track that is added again has others. */
  readonly trackNode: TrackNode;
  /** What it plays, as the track had it then; none for an event of a clip the track has not. */
  readonly clip: TrackClip | undefined;
  readonly gainNode: GainNode;
  /** The whole tick at which the scheduler's window finds the clip; null for
   *  a clip the track has not. */
  readonly startTick: Tick | null;
  /** The clip's start in seconds when that is what places it (it has no
   *  `startBeat`): its tick is another one after a tempo change. */
  readonly startSeconds: number | null;
  /** The context time it begins at. */
  readonly startsAt: number;
  /** How far into its clip it begins, in seconds. */
  readonly elapsed: number;
  /** The context time its clip ends at. */
  readonly clipEndsAt: number;
  /** The context time a position jump, or an edit, has told it to stop at. */
  readonly stopsAt?: number;
  /** The handover of the edit that took its clip off the track: it sounds until then. */
  readonly leavesAt?: number;
}

/** A pass of a loop that is scheduled and not over; without a loop, all of the play. */
export interface ScheduledPass {
  /** The place at which it begins, or that is heard now, in seconds. */
  readonly from: number;
  /** Clips that start from this tick on are not scheduled in it. */
  readonly toTick: Tick;
  /** How far the clock was moved back by the wraps after it, in seconds. */
  readonly shift: number;
  /** The context time at which the loop goes back. */
  readonly until?: number;
}

/** Context times closer than this are one: a rounding apart, far less than a sample. */
const SAME_TIME = 1e-6;

/** Far less than a tick: what two conversions of one time can differ by. */
const ROUNDING_TICKS = 1e-6;

type PlayableClip = AudioClip & { readonly audioBuffer: AudioBuffer };

/** A MIDI clip's source is its notes, not a buffer (#1096), as in the Tone adapter. */
function isPlayable(clip: TrackClip): clip is PlayableClip {
  return clip.duration > 0 && !!clip.audioBuffer && clip.midiNotes == null;
}

function startedSource({ startsAt, elapsed, clipEndsAt, stopsAt }: ActiveSource): StartedSource {
  return { startsAt, elapsed, stopsAt: Math.min(clipEndsAt, stopsAt ?? Infinity) };
}

interface TrackClipState {
  track: PlayoutTrack;
  clips: readonly TrackClip[];
}

export class ClipPlayer implements SchedulerListener<ClipEvent> {
  private _audioContext: AudioContext;
  private _tempoMap: TempoMap;
  private _toAudioTime: (transportTime: number) => number;
  private _tracks: Map<TrackId, TrackClipState> = new Map();
  private _trackNodes: Map<TrackId, TrackNode> = new Map();
  private _activeSources: Map<AudioBufferSourceNode, ActiveSource> = new Map();
  /** What is to be done once nothing of a removed track sounds, by its nodes. */
  private _whenSilent: Map<TrackNode, () => void> = new Map();

  /** Where the scheduler's last window ended: the cursor, and the time up to which
   *  clips were found. They are found by the nearest tick: half a tick before it. */
  private _windowEnd = { tick: 0, seconds: 0 };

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
    // As the scheduler moves its cursor.
    const tick = tempoMap.secondsToTicks(this._tempoMap.ticksToSeconds(this._windowEnd.tick));
    this._windowEnd = { ...this._windowEnd, tick };
    this._tempoMap = tempoMap;
    for (const [source, info] of this._activeSources) {
      if (info.startTick === null || info.startSeconds === null) continue;
      const startTick = tempoMap.secondsToTicks(info.startSeconds) as Tick;
      this._activeSources.set(source, { ...info, startTick });
    }
  }

  /** Where playback ends, in seconds (a bounded play): sources stop there, not
   *  at the timer tick that finds the end passed. Null: nowhere. What plays
   *  now follows an end that moves, either way. */
  setPlayEnd(endSeconds: number | null): void {
    if (endSeconds === this._playEnd) return;
    this._playEnd = endSeconds;
    for (const [source, info] of this._activeSources) this._applyEnd(source, info);
  }

  /** Drops the clips that start at `tick` or later: the scheduler's cursor has
   *  gone back there, and finds them again if playback gets that far. */
  dropFrom(tick: Tick): void {
    for (const [source, info] of this._activeSources) {
      if (info.startTick !== null && info.startTick >= tick) this._silenceSource(source, info);
    }
  }

  /** Tells a source when to stop: a second `stop()` replaces the first, so the
   *  time can move later as well as earlier until it has stopped. */
  private _applyEnd(source: AudioBufferSourceNode, info: ActiveSource): void {
    const when = Math.min(info.clipEndsAt, info.stopsAt ?? Infinity, this._playEndsAt());
    try {
      source.stop(Math.max(0, when));
    } catch (err) {
      console.warn('[waveform-playlist] ClipPlayer: error stopping source:', String(err));
    }
  }

  /** The context time at which a bounded play ends. */
  private _playEndsAt(): number {
    return this._playEnd === null ? Infinity : this._toAudioTime(this._playEnd);
  }

  setTracks(tracks: readonly PlayoutTrack[], trackNodes: Map<TrackId, TrackNode>): void {
    this._tracks.clear();
    this._trackNodes = trackNodes;
    for (const track of tracks) {
      this._tracks.set(track.id, { track, clips: track.clips });
    }
    // What a removal during the play has left sounds until the handover.
    for (const [source, info] of this._activeSources) {
      if (!this._tracks.has(info.trackId) && info.leavesAt === undefined) {
        this._silenceSource(source, info);
      }
    }
  }

  /** Calls `run` when nothing of a removed track sounds, which can be at once. */
  whenSilent(trackNode: TrackNode, run: () => void): void {
    this._whenSilent.set(trackNode, run);
    this._reportSilence(trackNode);
  }

  private _reportSilence(trackNode: TrackNode): void {
    const run = this._whenSilent.get(trackNode);
    if (!run) return;
    if ([...this._activeSources.values()].some((info) => info.trackNode === trackNode)) return;
    this._whenSilent.delete(trackNode);
    run();
  }

  /** A track that changed while nothing plays. */
  updateTrack(trackId: TrackId, track: PlayoutTrack): void {
    this._tracks.set(trackId, { track, clips: track.clips });
    this.silenceTrack(trackId);
  }

  /**
   * A track that changed while it plays. A clip that is heard the same as
   * before plays on: nothing of it is started again. The others are exchanged at
   * one time a little ahead, so that neither a gap nor a delay is heard (core's
   * `clipHandoverTime`). A track that is new in the play has only clips to start.
   * `sharedHandover`: the time that several tracks are exchanged at.
   * @internal
   */
  replaceTrack(
    trackId: TrackId,
    track: PlayoutTrack,
    passes: readonly ScheduledPass[],
    sharedHandover?: number
  ): void {
    this._tracks.set(trackId, { track, clips: track.clips });
    const playable = track.clips.filter(isPlayable);
    const { currentTime } = this._audioContext;
    const handover = sharedHandover ?? clipHandoverTime(this._audioContext);
    const exchange = { currentTime, handover, leaving: [] as StartedSource[] };
    // What each clip that sounds is now; it has a source for each pass.
    const kept = new Map<TrackClip, TrackClip>();
    const taken = new Set<TrackClip>();
    // Those of the clips that changed, and of an edit just before.
    const going: [AudioBufferSourceNode, ActiveSource][] = [];
    const trackNode = this._trackNodes.get(trackId);
    for (const [source, info] of this._activeSources) {
      // Nor those of a removed track that had this id.
      if (info.trackNode !== trackNode) continue;
      const { clip: before, leavesAt } = info;
      if (before && leavesAt === undefined) {
        const same =
          kept.get(before) ??
          playable.find((clip) => !taken.has(clip) && this._soundsAs(before, clip));
        if (same) {
          kept.set(before, same);
          taken.add(same);
          // The next edit compares with the track as it is now.
          this._activeSources.set(source, { ...info, clip: same });
          continue;
        }
      }
      going.push([source, info]);
    }
    const atHandover = this._sourcesToHandover();
    const atAnyJoin = [...going.map(([, info]) => startedSource(info)), ...atHandover];
    // Where no clip of this track takes over, one of another may, at the wrap of
    // a loop: nothing is carried on past it, but for what leads to a clip that stays.
    const isOnlyRemoved = playable.every((clip) => taken.has(clip));
    for (const [source, info] of going) {
      const leadsOn = info.leavesAt !== undefined && kept.size > 0;
      const carriers = isOnlyRemoved && !leadsOn ? atHandover : atAnyJoin;
      if (!playsToHandover(startedSource(info), carriers, currentTime)) {
        this._silenceSource(source, info);
        continue;
      }
      const stopped = this._stopSourceAt(
        source,
        { ...info, leavesAt: info.leavesAt ?? handover },
        handover
      );
      exchange.leaving.push(startedSource(stopped));
    }
    for (const pass of passes) {
      for (const clip of playable) {
        if (!taken.has(clip)) this._joinPass(trackId, clip, pass, exchange);
      }
    }
  }

  /**
   * All tracks are replaced while they play, each with nodes of its own: what
   * sounds plays into the old nodes to one time a little ahead, and every new
   * track takes over there.
   * @internal
   */
  replaceTracks(
    tracks: readonly PlayoutTrack[],
    trackNodes: Map<TrackId, TrackNode>,
    passes: readonly ScheduledPass[]
  ): void {
    const handover = clipHandoverTime(this._audioContext);
    for (const [trackId, { track }] of [...this._tracks]) {
      this.replaceTrack(trackId, { ...track, clips: [] }, [], handover);
    }
    this._tracks.clear();
    this._trackNodes = trackNodes;
    for (const track of tracks) this.replaceTrack(track.id, track, passes, handover);
  }

  /**
   * Those an edit just before has told to play to its handover, not to the end of
   * a loop, of every track: what took over from them there can be on another
   * track, or on new nodes.
   */
  private _sourcesToHandover(): readonly StartedSource[] {
    return [...this._activeSources.values()]
      .filter(({ leavesAt, stopsAt }) => leavesAt !== undefined && leavesAt === stopsAt)
      .map(startedSource);
  }

  /** Whether a clip is heard as another, and the scheduler finds both at one tick. */
  private _soundsAs(before: TrackClip, clip: PlayableClip): boolean {
    return (
      isPlayable(before) &&
      isSameClipSound(before, clip) &&
      Math.round(this._tickOf(before)) === Math.round(this._tickOf(clip))
    );
  }

  /** Starts a clip that is new in a pass (core's `clipJoinTime` says when). */
  private _joinPass(
    trackId: TrackId,
    clip: PlayableClip,
    { from, toTick, shift, until }: ScheduledPass,
    exchange: Pick<ClipJoin, 'currentTime' | 'handover' | 'leaving'>
  ): void {
    const tick = this._tickOf(clip);
    if (Math.round(tick) >= toTick) return; // generate() finds it
    const clipStartsAt = this._toAudioTime(this._tempoMap.ticksToSeconds(tick) - shift);
    const passBegins = this._toAudioTime(from - shift);
    const joinsAt = clipJoinTime({ ...exchange, clipStartsAt, passBegins, passEnds: until });
    if (until !== undefined && joinsAt >= until) return; // the pass is over by then
    const event = this._eventOf(trackId, clip, tick as Tick, joinsAt - clipStartsAt);
    this._start(event, joinsAt, until);
  }

  /** A clip from `elapsed` seconds in, which is at `tick`. */
  private _eventOf(trackId: TrackId, clip: PlayableClip, tick: Tick, elapsed?: number): ClipEvent {
    const past = elapsed ?? 0;
    return {
      trackId,
      clipId: clip.id,
      audioBuffer: clip.audioBuffer,
      tick,
      start: clip.start + past,
      offset: clip.offset + past,
      duration: clip.duration - past,
      gain: clip.gain,
      fadeInDuration: clip.fadeIn?.duration ?? 0,
      fadeOutDuration: clip.fadeOut?.duration ?? 0,
      fadeInType: clip.fadeIn?.type,
      fadeOutType: clip.fadeOut?.type,
      clipElapsed: elapsed,
      clipDuration: clip.duration,
    };
  }

  generate(fromTick: Tick, toTick: Tick): ClipEvent[] {
    const events: ClipEvent[] = [];
    const firstTick = this._firstTickOf(fromTick);
    this._windowEnd = { tick: toTick, seconds: this._tempoMap.ticksToSeconds(toTick - 0.5) };

    for (const [trackId, state] of this._tracks) {
      for (const clip of state.clips) {
        if (!isPlayable(clip)) continue;

        const clipTick = this._tickOf(clip);
        const cursorTick = Math.round(clipTick);

        // Only schedule when the clip START falls within this window.
        // Clips that started in a previous window are already playing
        // (AudioBufferSourceNode runs for its full duration).
        // Mid-clip starts (seek, loop wrap) are handled by onPositionJump().
        if (cursorTick < firstTick) continue;
        if (cursorTick >= (toTick as number)) continue;

        if (this._isScheduled(trackId, clip, clipTick)) continue;

        // A clip's times are seconds: the same place on a timeline and in
        // a buffer of any sample rate, so nothing is converted here. A clip
        // that runs past a loop's end is given its whole length: the jump at
        // the wrap stops it there, and it plays on when the loop is switched
        // off or moved before then.
        events.push(this._eventOf(trackId, clip, clipTick as Tick));
      }
    }

    return events;
  }

  /**
   * The first tick to look for clips at, in a window from `fromTick`. After a tempo
   * change the cursor is a whole tick of the new tempo, and so is a clip's: one
   * that had not been found can be before it now, by a rounding.
   */
  private _firstTickOf(fromTick: Tick): number {
    if (fromTick !== this._windowEnd.tick) return fromTick;
    const exact = this._tempoMap.secondsToTicksExact(this._windowEnd.seconds);
    return Math.min(fromTick, Math.round(exact + ROUNDING_TICKS));
  }

  /** Whether a clip has its source for the pass that is scheduled: after a tempo
   *  change it can be found a second time, by a rounding. */
  private _isScheduled(trackId: TrackId, clip: TrackClip, clipTick: number): boolean {
    const due = this._tempoMap.ticksToSeconds(clipTick);
    const isNear = ({ startsAt, elapsed }: ActiveSource) =>
      Math.abs(startsAt - elapsed - this._toAudioTime(due)) <
      this._tempoMap.ticksToSeconds(clipTick + 2) - due;
    const trackNode = this._trackNodes.get(trackId);
    return [...this._activeSources.values()].some(
      (info) =>
        info.clip === clip &&
        info.trackNode === trackNode &&
        info.leavesAt === undefined &&
        isNear(info)
    );
  }

  consume(event: ClipEvent): void {
    this._start(event, this._toAudioTime(this._tempoMap.ticksToSeconds(event.tick)));
  }

  /** Starts the source of an event at the context time `due`; it stops at `until` if not before. */
  private _start(event: ClipEvent, due: number, until?: number): void {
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
    const late = Math.max(0, this._audioContext.currentTime - due);
    const when = due + late;
    const offsetSeconds = event.offset + late;
    const untilPlayEnd = this._playEndsAt() - due;
    const durationSeconds = event.duration - late;
    // One that would begin after the play's end is made all the same, and told to
    // stop before it starts: the end can still move.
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
      this._reportSilence(trackNode);
    });

    source.start(when, offsetSeconds, durationSeconds);
    const clip = this._tracks.get(event.trackId)?.clips.find(({ id }) => id === event.clipId);
    // Known only once it plays: a source the browser refused has no end to wait for.
    const info: ActiveSource = {
      trackId: event.trackId,
      trackNode,
      clip,
      gainNode,
      startTick: clip ? (Math.round(this._tickOf(clip)) as Tick) : null,
      startSeconds: clip && clip.startBeat == null ? clip.start : null,
      startsAt: when,
      elapsed: elapsedSeconds,
      clipEndsAt: when + durationSeconds,
      stopsAt: until,
    };
    this._activeSources.set(source, info);
    // Not by the duration given to `start()`, which could not grow again.
    if (until !== undefined || untilPlayEnd < event.duration) this._applyEnd(source, info);
  }

  onPositionJump(newTick: Tick): void {
    const now = this._tempoMap.ticksToSeconds(newTick);
    this._stopSourcesAt(this._toAudioTime(now));
    this._startSpanning(newTick);
  }

  /**
   * Takes back the wrap of a loop that is scheduled for the context time `when`,
   * and the ones after it: what was to stop there sounds on, and what the passes
   * after it start is dropped.
   * @internal
   */
  undoJump(when: number): void {
    for (const [source, info] of this._activeSources) {
      // A jump tells all that is scheduled by then to stop: the rest is later.
      if (!(info.stopsAt !== undefined && info.stopsAt < when + SAME_TIME)) {
        this._silenceSource(source, info);
      } else if (info.stopsAt > when - SAME_TIME) {
        const playsOn = { ...info, stopsAt: undefined };
        this._activeSources.set(source, playsOn);
        this._applyEnd(source, playsOn);
      }
    }
  }

  /** The tick a clip sounds at, with its fraction: of its beat; one without a beat has the nearest
   *  tick to its `start`. The scheduler's windows, a loop's ends and a jump are whole ticks, so
   *  what is found by them is the nearest tick: else a clip between two ticks begins part-way in
   *  at the start of its loop, or is heard for a moment when it follows the loop. */
  private _tickOf({ start, startBeat }: TrackClip): number {
    if (startBeat == null) return this._tempoMap.secondsToTicks(start);
    return (beatUnits(startBeat) * this._tempoMap.ppqn) / BEAT_UNITS_PER_QUARTER;
  }

  /** Starts, mid-clip, each clip that began before `newTick` and is not over. */
  private _startSpanning(newTick: Tick): void {
    const now = this._tempoMap.ticksToSeconds(newTick);
    const nowUnits = clipTimeUnits(now);

    // Re-schedule mid-clip sources for clips that span the new position
    for (const [trackId, state] of this._tracks) {
      for (const clip of state.clips) {
        if (!isPlayable(clip)) continue;

        // Start comparison in ticks (strict < to avoid double-scheduling)
        if (Math.round(this._tickOf(clip)) >= (newTick as number)) continue; // hasn't started yet

        // End comparison on the clip-time grid, as every other comparison
        // of clip times is: a jump to a clip's end starts nothing.
        if (clipEndUnits(clip) <= nowUnits) continue; // already finished

        // How far into the clip we are, and how much of it is left.
        // The tick says the clip has started; a `start` that the tick is
        // ahead of by a rounding plays from the clip's beginning.
        const elapsed = Math.max(0, now - clip.start);
        if (elapsed >= clip.duration) continue;

        this.consume(this._eventOf(trackId, clip, newTick, elapsed));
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
    for (const [source, info] of this._activeSources) this._stopSourceAt(source, info, when);
  }

  private _stopSourceAt(
    source: AudioBufferSourceNode,
    info: ActiveSource,
    when: number
  ): ActiveSource {
    const stopped = { ...info, stopsAt: Math.min(when, info.stopsAt ?? Infinity) };
    this._activeSources.set(source, stopped);
    if (stopped.stopsAt !== info.stopsAt) this._applyEnd(source, stopped);
    return stopped;
  }

  silence(): void {
    for (const [source, info] of this._activeSources) this._silenceSource(source, info);
  }

  /** Stops all of a track at once, what an edit has told to stop a little later too. */
  silenceTrack(trackId: TrackId): void {
    for (const [source, info] of this._activeSources) {
      if (info.trackId === trackId) this._silenceSource(source, info);
    }
  }

  private _silenceSource(source: AudioBufferSourceNode, info: ActiveSource): void {
    try {
      source.stop();
    } catch (err) {
      console.warn('[waveform-playlist] ClipPlayer: error stopping source:', String(err));
    }
    try {
      info.gainNode.disconnect();
    } catch (err) {
      console.warn('[waveform-playlist] ClipPlayer: error disconnecting gain node:', String(err));
    }
    this._activeSources.delete(source);
    this._reportSilence(info.trackNode);
  }
}

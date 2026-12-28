import { getTransport, Ticks } from 'tone';
import type { MusicalTime } from '@waveform-playlist/core';
import type { RunningStretch, SongEvent, SongLoop, SongPlay, SongPlayer } from './songPlay';
import { createSongMap, TICK_EPSILON, wholeTick, type SongMap, type TempoStep } from './songMap';

type Transport = ReturnType<typeof getTransport>;

/** How far ahead of Tone's clock its tempos are written, in seconds. */
const WRITTEN_AHEAD = 2;

/**
 * How long before the end of a bounded play Tone is told to pause there, in
 * seconds: more than one of its updates, so that nothing fires at the end.
 */
const PAUSED_AHEAD = 0.1;

/**
 * Two places this close are one, in seconds: a clip's time is on a grid of its
 * own (core's `clipTimeUnits`), some nanoseconds from the same beat in seconds.
 */
const SAME_PLACE = 1e-6;

/** Tone takes two times this close for one, in seconds. */
const TONE_SAME_TIME = 1e-5;

/** A Transport further than this from the song, in ticks, has been moved: a wrap is off by up to one. */
const MOVED_TICKS = 1.5;

/** The bpm of a Transport nobody has set. */
const TONE_DEFAULT_BPM = 120;

/**
 * The largest PPQ given to Tone. Its clock calls back on every tick, which costs
 * 1.1 ms for each second of play at 192 and 120 bpm, 3.9 ms at 960 and 60 ms at
 * this one; somewhere above it a page stands still.
 */
const LARGEST_PPQ = 15360;

/** What Tone keeps private and this file needs; `toneInternals.test.ts` checks each. */
interface ToneInternals {
  /** `_lastUpdate`: up to where the clock has fired its ticks. `_loop` fires the rest. */
  _clock: {
    _lastUpdate: number;
    _loop(): void;
    emit(event: 'stop', time: number): unknown;
    getStateAtTime(time: number): string;
    _state: {
      forEachAtTime(time: number, callback: (state: { state: string }) => void): unknown;
      remove(state: { state: string }): unknown;
    };
  };
  /** Every event on the Transport, repeated ones too, by id. */
  _scheduledEvents: object;
}

/** Where an event is on the Transport. */
interface PlacedEvent {
  tick: number;
  id: number;
  /** The pass it last fired in: once each. */
  firedIn: number;
}

/** A part of the song without a jump: at the context time `time` it is at `seconds`. */
interface SongPass {
  time: number;
  seconds: number;
  /** The context time at which the loop went back. */
  until?: number;
}

/** Where Tone's tempos are written up to. */
interface Cursor {
  time: number;
  seconds: number;
  /** Where Tone is, when that is not the song's tick. */
  tick?: number;
}

const isSameBpm = (a: number, b: number) => Math.abs(a - b) <= Math.abs(b) * 1e-6;

/**
 * Runs a Transport of Tone.js at the song's tempo, so that what an app
 * schedules on it in beats is on the song's beats.
 *
 * The song itself is counted in seconds of the audio clock, here: a place's
 * time is that of the pass it is in, whatever Tone's tempo is. Events sit on the
 * Transport at their whole tick, for Tone to call them in time, and are given
 * their exact time. Tone's tempo is written a little ahead, and put back when an
 * app has changed it.
 *
 * One for each Transport (`songTempo()`). An `owner` is the playout that tells
 * it the tempos or plays; the one that plays has its own tempos there.
 */
export class SongTempo {
  private map: SongMap;
  /** Until each lets go, the one that told last at the end. */
  private readonly given = new Map<object, { time: MusicalTime; ppqn: number }>();
  private holder: object | null = null;
  private player: (SongPlayer & { owner: object }) | null = null;
  private readonly events = new Map<SongEvent, PlacedEvent>();

  /** Those not over yet; the last one is scheduled now. Empty at rest. */
  private passes: SongPass[] = [];
  private passCount = 0;
  private loop: SongLoop | null = null;
  private wrapTime = Infinity;
  private end: number | undefined;
  /** The context time at which Tone is told to pause, for `end`. */
  private pausesAt: number | null = null;
  /** The context time at which the sources are told to stop, for `end`. */
  private stopsAt: number | null = null;
  /** Up to this place of the pass the events are started here, not by Tone. */
  private startedUntil = -Infinity;
  /** Where each playout rests, and the one whose place Tone is at. */
  private readonly restingPlaces = new WeakMap<object, number>();
  private rester: object | null = null;

  /** The context time at which Tone was last started. */
  private startsAt = 0;
  /** Until then Tone catches up with the song, at another tempo. */
  private catchesUpUntil = -Infinity;
  private cursor: Cursor | null = null;
  /** The tempos written, from the one in force on. */
  private written: { time: number; bpm: number }[] = [];
  /** What Tone's bpm was left at, while nobody holds it. */
  private leftBpm = TONE_DEFAULT_BPM;
  private readonly warnedAbout = new WeakMap<object, Set<string>>();
  private isUpdating = false;

  constructor(private readonly transport: Transport) {
    this.map = this.steadyMap();
    transport.on('loopEnd', this.onToneLoopEnd);
  }

  // --- Tempo -----------------------------------------------------------------

  /**
   * `owner`'s tempos. While something plays they wait for `owner`'s next play:
   * an engine changes them only at rest. Its time signature does not wait.
   */
  setMusicalTime(owner: object, time: MusicalTime, ppqn: number): void {
    this.given.delete(owner);
    this.given.set(owner, { time, ppqn });
    if (!this.player) this.takeOver(owner);
    else if (this.player.owner === owner) this.writeMeter(time);
  }

  /** `owner` is done with the Transport, which goes to another playout, or is the app's again. */
  letGo(owner: object): void {
    this.given.delete(owner);
    if (this.holder !== owner) return;
    const next = [...this.given.keys()].pop();
    if (next) {
      this.takeOver(next);
      return;
    }
    // The tempo there is stays: none of the song's later ones.
    this.cancelTempos(this.now());
    this.holder = null;
    this.leftBpm = this.transport.bpm.value;
  }

  /** At rest: the Transport is at `owner`'s place, at its tempo. */
  private takeOver(owner: object): void {
    this.rester = owner;
    this.changeMap(() => this.hold(owner));
  }

  private get resting(): number {
    return this.restingOf(this.rester);
  }

  private restingOf(owner: object | null): number {
    return (owner && this.restingPlaces.get(owner)) ?? 0;
  }

  /**
   * Has Tone count in `ppqn`, so that an app can schedule in the ticks of the
   * clips. Only while nothing is counted in the PPQ it has: Tone keeps events in
   * ticks and does not convert them.
   */
  countIn(ppqn: number): void {
    const { transport } = this;
    if (transport.PPQ === ppqn) return;
    const keeps = this.keepsPpq(ppqn);
    if (keeps !== null) {
      console.warn(
        `[waveform-playlist] createToneAdapter: Tone's Transport stays at a PPQ of ` +
          `${transport.PPQ}, not the ppqn ${ppqn} of the adapter, because ${keeps}. ` +
          'Clips and notes are on their beats all the same; count the ticks of your own ' +
          'Tone.js parts in Tone.getTransport().PPQ.'
      );
      return;
    }
    // Tone keeps these in ticks too, and the bpm's automation goes.
    const { swingSubdivision, loopStart, loopEnd } = transport;
    transport.PPQ = ppqn;
    transport.swingSubdivision = swingSubdivision;
    transport.setLoopPoints(loopStart as number, loopEnd as number);
    this.map = this.steadyMap();
  }

  private keepsPpq(ppqn: number): string | null {
    if (ppqn > LARGEST_PPQ) return `Tone.js cannot keep up with more than ${LARGEST_PPQ}`;
    const { _scheduledEvents } = this.transport as unknown as ToneInternals;
    const isEmpty = !this.isHeld && Object.keys(_scheduledEvents).length === 0;
    if (isEmpty && this.transport.state === 'stopped') return null;
    return (
      'something is on it already, which Tone.js would play at the wrong time. ' +
      'Create the adapter before your Tone.js parts, and give every adapter of the page one ppqn'
    );
  }

  /** Whether a playout has told its tempos and has not let go. */
  private get isHeld(): boolean {
    return this.holder !== null;
  }

  private hold(owner: object): void {
    const given = this.given.get(owner);
    const wasHeld = this.isHeld;
    this.holder = given ? owner : null;
    if (!given) {
      this.map = this.steadyMap();
      return;
    }
    this.map = createSongMap(given.time, given.ppqn, this.transport.PPQ);
    this.writeMeter(given.time);
    const found = this.transport.bpm.value;
    if (!wasHeld && !isSameBpm(found, this.leftBpm)) this.warnAbout(found);
  }

  private writeMeter({ meters: [meter] }: MusicalTime): void {
    this.transport.timeSignature = meter ? (meter.numerator * 4) / meter.denominator : 4;
  }

  /** The tempo Tone has: a playout that was told none plays at it. */
  private steadyMap(bpm = this.transport.bpm.value): SongMap {
    const { PPQ } = this.transport;
    return createSongMap({ tempos: [{ tick: 0, bpm }], meters: [] }, PPQ, PPQ);
  }

  /** The song's places keep their seconds; their ticks, and Tone's own, change. */
  private changeMap(change: () => void): void {
    if (this.pass) this.passWraps(this.finishTicks());
    change();
    this.placeEvents();
    if (this.pass) this.resync();
    else this.writeRest();
  }

  // --- Events ----------------------------------------------------------------

  /** Calls `callback` with the time of `seconds` in each pass that goes through it. */
  schedule(seconds: number, callback: (time: number) => void): SongEvent {
    const event: SongEvent = { seconds, callback };
    this.place(event);
    return event;
  }

  clear(event: SongEvent): void {
    const placed = this.events.get(event);
    if (placed) this.transport.clear(placed.id);
    this.events.delete(event);
  }

  /**
   * Whether Tone will call `event` when the song goes on from `position`: only
   * from the tick after it on. Tone may not visit the one it starts on, so what
   * begins there is started by hand.
   */
  isLeftToTone(event: SongEvent, position: number): boolean {
    const from = Math.max(position, this.startedUntil);
    return this.tickOf(event) > wholeTick(this.map.tickAt(from));
  }

  private tickOf({ seconds }: SongEvent): number {
    return wholeTick(this.map.tickAt(seconds));
  }

  private place(event: SongEvent): void {
    const tick = this.tickOf(event);
    const placed: PlacedEvent = { tick, id: 0, firedIn: this.events.get(event)?.firedIn ?? -1 };
    // Half a tick in: Tone keeps an event at the floor of its tick, and a
    // whole one can come out of its conversion a rounding error short.
    placed.id = this.atOneTempo(
      () =>
        this.transport.schedule(
          (toneTime) => this.fire(event, placed, toneTime),
          Ticks(tick + 0.5)
        ),
      (id) => this.transport.clear(id)
    );
    this.events.set(event, placed);
  }

  private placeEvents(): void {
    for (const [event, { tick, id }] of [...this.events]) {
      if (this.tickOf(event) === tick) continue;
      this.transport.clear(id);
      this.place(event);
    }
  }

  private fire(event: SongEvent, placed: PlacedEvent, toneTime: number): void {
    // Tone processes its ticks up to 50 ms late: a Transport that has been
    // paused or stopped still fires the events of the ticks before that.
    // What is before the pause at the end of a bounded play, `comeToEnd` fires.
    if (this.transport.state !== 'started') return;
    if (!this.pass) {
      // An app started the Transport itself.
      const part = this.map.tickAt(event.seconds) - placed.tick - 0.5;
      event.callback(toneTime + part * this.transport.bpm.getDurationOfTicks(1, toneTime));
      return;
    }
    this.fireInPass(event, placed);
  }

  private fireInPass(event: SongEvent, placed: PlacedEvent): void {
    const time = this.timeOf(event.seconds);
    const isAfterPass = time >= Math.min(this.wrapTime, this.endTime) - SAME_PLACE;
    if (placed.firedIn === this.passCount || isAfterPass) return;
    placed.firedIn = this.passCount;
    event.callback(time);
  }

  /** Fires what Tone does not come to any more, or too late, up to the place `until`. */
  private fireUntil(until: number): void {
    const { pass } = this;
    if (!pass) return;
    this.startedUntil = Math.max(this.startedUntil, until);
    const tick = wholeTick(this.map.tickAt(until));
    for (const [event, placed] of [...this.events]) {
      if (event.seconds < pass.seconds - 1e-9 || placed.tick > tick) continue;
      try {
        this.fireInPass(event, placed);
      } catch (err) {
        console.warn('[waveform-playlist] A clip or note could not be started: ' + String(err));
      }
    }
  }

  // --- Play ------------------------------------------------------------------

  /** Starts the Transport for `owner`. What `isLeftToTone` refuses is the caller's to start. */
  start(owner: object, { time, seconds, loop, end, onPass, onStop, onEnd }: SongPlay): void {
    this.hold(owner);
    this.placeEvents();
    this.player = { owner, onPass, onStop, onEnd };
    // From a loop's end on, a play goes on after it, as in the engine.
    const isAtLoopEnd = loop !== null && Math.abs(loop.end - seconds) < SAME_PLACE;
    this.loop = isAtLoopEnd ? null : this.usableLoop(loop);
    this.end = end;
    this.stopsAt = null;
    this.passes = [];
    this.beginPass(time, seconds);
    this.jump(time, seconds);
    this.pauseAtEnd();
    this.listen();
  }

  /** Follows a Transport that the caller starts, in an offline render: it is at `seconds` at `time`. */
  follow(time: number, seconds: number): void {
    this.passes = [];
    this.beginPass(time, seconds);
  }

  /** Ends `owner`'s play; the Transport is the caller's to stop. It rests at `seconds`. */
  rest(owner: object, seconds: number): void {
    this.restingPlaces.set(owner, seconds);
    if (this.isPlayedByAnother(owner)) return;
    if (this.player) this.transport.loop = false;
    this.player = null;
    this.passes = [];
    if (this.holder !== owner && this.given.has(owner)) {
      this.takeOver(owner);
      return;
    }
    // One that has let go leaves Tone at the place of the one that holds it.
    if (!this.isHeld || this.holder === owner) this.rester = owner;
    this.writeRest();
  }

  isPlayedBy(owner: object): boolean {
    return this.player?.owner === owner;
  }

  /** Whether another than `owner` plays: the Transport is then not `owner`'s to change. */
  isPlayedByAnother(owner: object): boolean {
    return this.player !== null && this.player.owner !== owner;
  }

  setLoop(owner: object, loop: SongLoop | null): void {
    if (!this.isPlayedBy(owner)) return;
    const next = this.usableLoop(loop);
    const isSame =
      next === this.loop || (next?.start === this.loop?.start && next?.end === this.loop?.end);
    if (isSame) return;
    const now = this.finishTicks();
    this.passWraps(now);
    this.loop = next;
    // An end that is behind the position is where the song goes back now.
    this.wrapTime = next ? Math.max(now, this.timeOf(next.end)) : Infinity;
    this.applyLoop();
    this.passWraps(now);
    this.resync();
  }

  setEnd(owner: object, end: number | undefined): void {
    if (!this.isPlayedBy(owner) || end === this.end) return;
    const { end: before, stopsAt, pausesAt } = this;
    // As far as Tone has come, when it was told to pause at the end there was.
    const came = pausesAt === null ? null : Math.min(this.finishTicks(), pausesAt);
    this.end = end;
    this.stopsAt = null;
    if (before !== undefined && stopsAt !== null && this.endTime > stopsAt) {
      // The sources end there: others join them, gapless while that is not heard yet.
      const time = Math.max(stopsAt, this.transport.context.currentTime);
      const seconds = before + time - stopsAt;
      this.beginPass(time, seconds);
      this.player?.onPass(time, seconds);
    }
    if (came !== null) this.goOnFrom(came);
    this.comeToEnd();
  }

  /** Tone goes on from `came`, or stays paused there when the end is not after it. */
  private goOnFrom(came: number): void {
    const time = Math.max(came, this.pass?.time ?? came);
    if (time < this.endTime) this.jump(time, this.positionAt(time), true);
    else this.pauseAt(came);
    this.fireUntil(this.positionAt(this.now()));
  }

  /** Whether Tone is paused by `pauseAtEnd`, and by nobody else. */
  private get isPausedAtEnd(): boolean {
    return this.pausesAt !== null && this.transport.state === 'paused';
  }

  /** Has Tone pause at the end of a bounded play once that is near. */
  private pauseAtEnd(): void {
    const { endTime } = this;
    if (this.pausesAt !== null || endTime - this.now() > PAUSED_AHEAD) return;
    // Not before what it has fired, or that is fired again when the end moves on,
    // and not before a start that is still to come, which would undo the pause.
    this.pauseAt(Math.max(endTime, this.clock._lastUpdate, this.startsAt));
  }

  private pauseAt(time: number): void {
    this.pausesAt = time;
    this.transport.pause(time);
  }

  /** What there is to do for the end by now; whether all is scheduled up to it. */
  private comeToEnd(): boolean {
    const { player, end, endTime } = this;
    if (!player || end === undefined) return false;
    this.pauseAtEnd();
    if (this.now() < endTime) return false;
    const { currentTime } = this.transport.context;
    if (this.stopsAt === null) {
      this.fireUntil(end);
      this.stopsAt = endTime;
      player.onStop(Math.max(endTime, currentTime));
    }
    if (currentTime >= endTime) {
      if (this.transport.state === 'started') this.transport.pause();
      this.rest(player.owner, end);
      player.onEnd();
    }
    return true;
  }

  /** The place `owner` schedules at, the lookahead ahead of what is heard, or rests at. */
  position(owner: object | null = this.player?.owner ?? this.rester): number {
    const now = this.now();
    if (owner && this.isPlayedByAnother(owner)) return this.restingOf(owner);
    if (this.pass) return this.positionAt(now);
    if (this.transport.state !== 'started') return this.restingOf(owner);
    return this.map.secondsAt(this.transport.getTicksAtTime(now));
  }

  /** What is scheduled and not over: one stretch for each pass; none at rest. */
  stretches(): RunningStretch[] {
    const now = this.now();
    const { lookAhead } = this;
    const heard = now - lookAhead;
    if (!this.pass) {
      if (this.transport.state !== 'started') return [];
      const scheduling = this.position();
      return [{ time: heard, audible: Math.max(0, scheduling - lookAhead), scheduling }];
    }
    this.passWraps(now);
    return this.passes
      .map((pass) => ({ ...pass, until: pass.until ?? this.stopsAt ?? undefined }))
      .filter(({ until }) => until === undefined || until > heard)
      .map(({ time: began, seconds, until }) => {
        const time = Math.max(began, heard);
        const audible = seconds + time - began;
        return until === undefined
          ? { time, audible, scheduling: this.positionAt(now) }
          : { time, audible, scheduling: seconds + until - began, until };
      });
  }

  private get pass(): SongPass | undefined {
    return this.passes[this.passes.length - 1];
  }

  private now(): number {
    return this.transport.now();
  }

  /** How far `now()` is ahead of what is heard. */
  private get lookAhead(): number {
    return (this.transport.context as { lookAhead?: number }).lookAhead ?? 0;
  }

  /** The context time of a place, in the pass that is scheduled. */
  private timeOf(seconds: number): number {
    const { pass } = this;
    return pass ? pass.time + seconds - pass.seconds : NaN;
  }

  private get endTime(): number {
    return this.end === undefined ? Infinity : this.timeOf(this.end);
  }

  private positionAt(time: number): number {
    const { pass, loop, wrapTime, end } = this;
    if (!pass) return this.resting;
    // What is heard then is the end.
    if (end !== undefined && time > this.endTime)
      return Math.min(end + this.lookAhead, end + time - this.endTime);
    if (loop && time >= wrapTime) {
      return loop.start + ((time - wrapTime) % (loop.end - loop.start));
    }
    return pass.seconds + Math.max(0, time - pass.time);
  }

  private beginPass(time: number, seconds: number): void {
    const heard = this.transport.context.currentTime;
    const before = this.passes.map((pass) =>
      pass === this.pass ? { ...pass, until: time } : pass
    );
    this.passes = [...before.filter(({ until = 0 }) => until > heard), { time, seconds }];
    this.passCount++;
    this.startedUntil = -Infinity;
    this.wrapTime = this.loop ? Math.max(time, this.timeOf(this.loop.end)) : Infinity;
  }

  /** Goes back to the loop's start for each wrap up to `now`. */
  private passWraps(now: number): void {
    while (this.loop && now >= this.wrapTime) {
      const { wrapTime: time, loop } = this;
      this.fireUntil(loop.end);
      this.beginPass(time, loop.start);
      this.player?.onPass(time, loop.start);
    }
  }

  // --- Tone's Transport --------------------------------------------------------

  private get clock(): ToneInternals['_clock'] {
    return (this.transport as unknown as ToneInternals)._clock;
  }

  /** Fires the ticks up to now, and returns the time up to which they are. */
  private finishTicks(): number {
    this.clock._loop();
    return this.clock._lastUpdate;
  }

  /**
   * The tick Tone goes from for a play or a loop from `seconds`: one before the
   * first of them, where Tone puts `'0:3:0'` at many tempos (it rounds the beat
   * down from a hair below it). A loop ends one tick early for the same reason,
   * so an event on its last beat is not in it.
   */
  private firstTick(seconds: number): number {
    return Math.ceil(this.map.tickAt(seconds) - TICK_EPSILON) - 1;
  }

  /**
   * Starts the Transport where the song is, at `time`: early, by what is between
   * `firstTick` and the place, so that all of its ticks are on time. One that
   * `goesOn` has fired those before `time`, and starts at the next.
   */
  private jump(time: number, seconds: number, goesOn = false): void {
    const { transport } = this;
    const tick = Math.max(0, this.firstTick(seconds) + (goesOn ? 1 : 0));
    const early = Math.min(time, seconds - this.map.secondsAt(tick));
    const from = time - early;
    // One time, not two a rounding error apart: Tone would stand still.
    const stopsFrom = from - time > TONE_SAME_TIME ? time : from;
    // What it last told: a stop of this same moment is still to be told, and goes below.
    const wasRunning =
      this.clock.getStateAtTime(this.clock._lastUpdate - TONE_SAME_TIME) === 'started';
    // Not the ticks before that: Tone would go through those of the play
    // before, which may be past the loop's end (Tone.js #1419).
    this.clock._lastUpdate = stopsFrom;
    // Always: a Transport that is to stop at this very time would stay stopped.
    transport.stop(stopsFrom);
    this.pausesAt = null;
    this.startsAt = from;
    this.write({ time: from, seconds: seconds - early });
    this.applyLoop();
    this.atOneTempo(() => transport.start(from, `${tick}i`));
    // A `Tone.Loop` and a synced source go by the events. Of two states at
    // the time its update begins Tone 15.1 tells the last alone and 15.5 both: the
    // clock keeps the start.
    if (stopsFrom !== from) return;
    const states = this.clock._state;
    states.forEachAtTime(from, (state) => {
      if (state.state === 'stopped') states.remove(state);
    });
    if (wasRunning) this.clock.emit('stop', from);
  }

  /** Brings Tone to the song's tick: in a short stretch at another tempo, or with a jump. */
  private resync(): void {
    const now = this.finishTicks();
    this.passWraps(now);
    const seconds = this.positionAt(now);
    const tick = this.transport.getTicksAtTime(now);
    if (Math.abs(tick - this.map.tickAt(seconds)) < TICK_EPSILON) {
      this.write({ time: now, seconds });
      this.applyLoop();
      this.fireUntil(seconds);
      return;
    }
    const step = this.map.catchUp(seconds, tick, this.wrapPlace(seconds));
    if (step) {
      this.write({ time: now, seconds }, step);
      this.catchesUpUntil = now + step.until - seconds;
      this.applyLoop();
    } else {
      this.jump(now, seconds);
    }
    this.fireUntil(step?.until ?? seconds);
    this.pauseAtEnd();
  }

  /** Tone at a loop's end: a wrap of the song, unless an app's tempo brought it there early. */
  private readonly onToneLoopEnd = (toneTime: number): void => {
    const { pass, loop, map, transport } = this;
    if (!pass || !loop) return;
    // Tone goes back up to a tick before the song does, at the tempo before that.
    const ahead = loop.end - map.secondsAt(this.firstTick(loop.end));
    this.passWraps(toneTime + ahead + transport.bpm.getDurationOfTicks(0.5, toneTime));
  };

  /** A loop shorter than a tick is played through, as on the native transport. */
  private usableLoop(loop: SongLoop | null): SongLoop | null {
    if (!loop) return null;
    return this.map.tickAt(loop.end) - this.map.tickAt(loop.start) >= 1 ? loop : null;
  }

  /** The ends go before the switch: Tone tests every tick against the end it has. */
  private applyLoop(): void {
    const { transport, loop } = this;
    if (loop) {
      const end = this.firstTick(loop.end) - 0.01;
      const start = this.firstTick(loop.start);
      this.atOneTempo(() => (transport.loopStart = Ticks(start) as never));
      this.atOneTempo(() => (transport.loopEnd = Ticks(end) as never));
    } else {
      transport.loopEnd = Infinity;
    }
    transport.loop = loop !== null;
  }

  /**
   * Tone turns a tick into seconds and back, and reads its clock for each: in a
   * glide the clock may move on between the two.
   */
  private atOneTempo<T>(run: () => T, undo?: (result: T) => void): T {
    for (let tries = 1; ; tries++) {
      const before = this.transport.bpm.value;
      const result = run();
      if (tries === 5 || this.transport.bpm.value === before) return result;
      undo?.(result);
    }
  }

  // --- Writing the tempo -------------------------------------------------------

  /** The place at which Tone wraps, on a whole tick, for a play that is at `seconds`. */
  private wrapPlace(seconds: number): number {
    if (!this.loop) return Infinity;
    const place = this.map.secondsAt(this.firstTick(this.loop.end));
    return seconds < place ? place : Infinity;
  }

  /** Writes the tempos anew from `from` on, `first` before the song's own. */
  private write(from: Cursor, first?: TempoStep): void {
    this.cancelTempos(from.time);
    this.cursor = from;
    if (first) this.writeStep(from, first);
    this.writeUntil(Math.max(from.time, this.now()) + WRITTEN_AHEAD);
  }

  private writeUntil(end: number): void {
    while (this.cursor && this.cursor.time < end) {
      const { cursor, map } = this;
      const limit = this.wrapPlace(cursor.seconds);
      this.writeStep(
        cursor,
        cursor.tick === undefined ||
          Math.abs(cursor.tick - map.tickAt(cursor.seconds)) < TICK_EPSILON
          ? map.stepFrom(cursor.seconds, limit)
          : map.stepFromTick(cursor.seconds, cursor.tick, limit)
      );
    }
  }

  private writeStep({ time, seconds }: Cursor, { bpm, until }: TempoStep): void {
    this.writeBpm(bpm, time);
    const wrap = this.wrapPlace(seconds);
    if (this.loop && until >= wrap && wrap !== Infinity) {
      const place = this.loop.start + wrap - this.loop.end;
      this.cursor = {
        time: time + wrap - seconds,
        seconds: place,
        tick: this.firstTick(this.loop.start),
      };
    } else {
      this.cursor = until === Infinity ? null : { time: time + until - seconds, seconds: until };
    }
  }

  private writeBpm(bpm: number, time: number): void {
    if (this.written[this.written.length - 1]?.bpm === bpm) return;
    this.transport.bpm.setValueAtTime(bpm, time);
    this.written = [...this.written, { time, bpm }];
  }

  /** Takes off the tempos from `time` on; how Tone got there stays as it was. */
  private cancelTempos(time: number): void {
    const { bpm } = this.transport;
    const before = bpm.getValueAtTime(time - 1 / this.transport.context.sampleRate);
    bpm.cancelScheduledValues(time);
    // An app's ramp loses its end point with that, and Tone its count of ticks.
    if (!isSameBpm(before, bpm.getValueAtTime(time))) bpm.linearRampToValueAtTime(before, time);
    this.written = [];
  }

  /** At rest: the tempo and the tick of the place, and nothing after it. */
  private writeRest(): void {
    this.cursor = null;
    const now = this.now();
    if (this.isHeld) {
      this.cancelTempos(now);
      this.writeBpm(this.map.stepFrom(this.resting, this.resting + 0.001).bpm, now);
      this.listen();
    }
    if (this.transport.state !== 'started') this.transport.ticks = this.map.tickAt(this.resting);
  }

  // --- With Tone's clock ---------------------------------------------------------

  private listen(): void {
    if (this.isUpdating) return;
    this.isUpdating = true;
    this.transport.context.on('tick', this.update);
  }

  /** After Tone has fired its ticks, about every 50 ms. */
  private readonly update = (): void => {
    const now = this.now();
    if (this.pass) {
      const isRunning = this.transport.state === 'started' || this.isPausedAtEnd;
      if (!isRunning && now >= this.startsAt) {
        // An app has stopped or paused it: the song is where it was then.
        const { owner } = this.player ?? {};
        if (owner) this.rest(owner, this.positionAt(now));
        return;
      }
      this.passWraps(now);
      if (this.comeToEnd()) return;
    }
    if (!this.pass && !this.isHeld) return;
    if (this.transport.PPQ !== this.map.tonePpq) {
      this.changeMap(() => {
        const { time, ppqn } = this.map;
        this.map = createSongMap(time, ppqn, this.transport.PPQ);
      });
    } else if (this.isForeign(now)) {
      this.putBack(now);
    } else if (this.isMoved(now)) {
      this.resync();
      this.warnOfMove();
    } else {
      this.writeUntil(now + WRITTEN_AHEAD);
      this.forgetWritten(now);
    }
  };

  private forgetWritten(now: number): void {
    const next = this.written.findIndex(({ time }) => time > now);
    const current = (next === -1 ? this.written.length : next) - 1;
    if (current > 0) this.written = this.written.slice(current);
  }

  private writtenAt(time: number): number | undefined {
    return this.written.filter((step) => step.time <= time).pop()?.bpm;
  }

  /** Whether Tone's tempo, now or as far as it is written, is another than the song's. */
  private isForeign(now: number): boolean {
    return [now, now + WRITTEN_AHEAD - 0.1].some((time) => {
      const found = this.transport.bpm.getValueAtTime(time);
      // Around a step.
      const own = [time - TONE_SAME_TIME, time, time + TONE_SAME_TIME].map((at) =>
        this.writtenAt(at)
      );
      return own.every((bpm) => bpm !== undefined && !isSameBpm(found, bpm));
    });
  }

  /** Whether something but this has moved Tone's Transport, or has it loop, during a play. */
  private isMoved(now: number): boolean {
    const { transport, map } = this;
    // Not before a play that is to start later.
    if (!this.pass || transport.state !== 'started') return false;
    if (transport.loop !== (this.loop !== null)) return true;
    // A song that has just wrapped, by a clock that went on since Tone's update, is ahead of it.
    if (now < this.catchesUpUntil || this.clock._lastUpdate < this.pass.time) return false;
    const tick = map.tickAt(this.positionAt(now));
    return Math.abs(transport.getTicksAtTime(now) - tick) > MOVED_TICKS;
  }

  private putBack(now: number): void {
    const { bpm } = this.transport;
    // Where an app's ramp goes to, rather than how far it has come.
    const last = this.written[this.written.length - 1]?.bpm;
    const goal = bpm.getValueAtTime(now + 1e6);
    const found = last !== undefined && isSameBpm(goal, last) ? bpm.getValueAtTime(now) : goal;
    if (!this.isHeld) {
      // Nobody has told a tempo: the app's is the one that counts.
      this.changeMap(() => (this.map = this.steadyMap(found)));
      return;
    }
    if (this.pass) this.resync();
    else this.writeRest();
    this.warnAbout(found);
  }

  private warnOfMove(): void {
    if (!this.isNewTo(this.holder, 'moved')) return;
    console.warn(
      "[waveform-playlist] Something moved Tone's Transport, or had it loop, during a play. It " +
        'is back at the place of the song. To move the song, seek or set a loop in the editor.'
    );
  }

  private isNewTo(holder: object | null, text: string): boolean {
    if (!holder) return false;
    const warned = this.warnedAbout.get(holder) ?? new Set<string>();
    if (warned.has(text)) return false;
    this.warnedAbout.set(holder, warned.add(text));
    return true;
  }

  /** Once for each playout and tempo, and not for the song's own. */
  private warnAbout(found: number): void {
    const { holder, map } = this;
    const [text, song] = [found, map.stepFrom(this.position(), Infinity).bpm].map((bpm) =>
      String(Math.round(bpm * 100) / 100)
    );
    if (text === song || !this.isNewTo(holder, text)) return;
    console.warn(
      `[waveform-playlist] Something set the bpm of Tone's Transport to ${text}. It is back at ` +
        `the song's tempo, ${song}: the Transport follows the arrangement. ` +
        'To change the tempo, call arrangement.setMusicalTime().'
    );
  }
}

const songs = new WeakMap<Transport, SongTempo>();

/** The song on Tone's Transport of the moment: an offline render has its own. */
export function songTempo(): SongTempo {
  const transport = getTransport();
  const song = songs.get(transport) ?? new SongTempo(transport);
  songs.set(transport, song);
  return song;
}

/**
 * Whether what is scheduled on Tone's Transport is on the song's beats:
 * measured from the times Tone gives the callbacks, not from the ear.
 */
import { TICKS_BEAT, type OutsideParts, type PartId, type ToneModule } from './outsideParts';
import type { Song } from './song';

/**
 * The largest distance the readout calls "in time", in ms, beyond one tick of
 * Tone's Transport: its own Sequence puts some steps one tick late.
 */
export const IN_TIME_MS = 1;
/** Events twice as fast as the song still fall on its hits: the positions have to agree too. */
const IN_TIME_BEATS = 0.02;
const MAX_KEPT_EVENTS = 5000;

/** The editor, as the readout sees it. */
export interface SongPlayer {
  /** Where the engine schedules now, in seconds of the song (ahead of what is heard); `null`: it does not play. */
  position(): number | null;
  /** The loop that plays, in seconds of the song. */
  loop(): { readonly start: number; readonly end: number } | null;
}

export interface OutsideEvent {
  readonly part: PartId;
  /** Context time, as the callback got it. */
  readonly time: number;
  /** Seconds of the song that are heard at `time`. */
  readonly songSeconds: number;
  /** From the nearest hit of the clips; positive: late. */
  readonly distanceMs: number;
}

export interface SyncReadout {
  readonly isPlaying: boolean;
  /** Bars, beats and sixteenths, counted from 0 as Tone does. */
  readonly songPosition: string;
  readonly tonePosition: string;
  /** How many beats Tone's position is ahead of the song's. */
  readonly beatsApart: number;
  readonly toneBpm: number;
  readonly songBpm: number;
  readonly eventCount: number;
  /** `null`: no event yet. */
  readonly worstMs: number | null;
  readonly worstMsByPart: Readonly<Partial<Record<PartId, number>>>;
  /** From bar 3 of the song to the bell; `null`: it did not ring. */
  readonly bellMs: number | null;
  /** From its beat to the part scheduled in ticks. */
  readonly ticksMs: number | null;
  readonly echoSeconds: number;
  readonly songEighthSeconds: number;
  readonly isInTime: boolean | null;
}

function barsBeats(beats: number, beatsPerBar: number): string {
  const rounded = Math.round(beats * 4000) / 4000;
  const bar = Math.floor(rounded / beatsPerBar);
  const inBar = rounded - bar * beatsPerBar;
  const beat = Math.floor(inBar);
  return `${bar}:${beat}:${((inBar - beat) * 4).toFixed(2)}`;
}

export class SyncMeter {
  private _events: OutsideEvent[] = [];
  private _song: Song;
  private readonly _tone: ToneModule;
  private readonly _player: SongPlayer;

  constructor(tone: ToneModule, player: SongPlayer, song: Song) {
    this._tone = tone;
    this._player = player;
    this._song = song;
  }

  setSong(song: Song): void {
    this._song = song;
    this.reset();
  }

  reset(): void {
    this._events = [];
  }

  get events(): readonly OutsideEvent[] {
    return this._events;
  }

  /** Give it to `createOutsideParts`. */
  readonly onEvent = (part: PartId, time: number): void => {
    const songSeconds = this._songSecondsAt(time);
    if (songSeconds === null || songSeconds > this._song.duration) return;
    const distance = this._song.hits.reduce((nearest, hit) => {
      const from = songSeconds - hit;
      return Math.abs(from) < Math.abs(nearest) ? from : nearest;
    }, Infinity);
    const event = { part, time, songSeconds, distanceMs: distance * 1000 };
    this._events = [...this._events.slice(1 - MAX_KEPT_EVENTS), event];
  };

  /** The context time and the song's position, from one tick of the context's clock. */
  private _clock(): { now: number; position: number } | null {
    for (let attempt = 0; ; attempt++) {
      const now = this._tone.now();
      const position = this._player.position();
      if (position === null) return null;
      if (this._tone.now() === now || attempt === 5) return { now, position };
    }
  }

  private _songSecondsAt(time: number): number | null {
    const clock = this._clock();
    if (!clock) return null;
    const seconds = clock.position + (time - clock.now);
    const loop = this._player.loop();
    // The Transport has gone back to the loop's start between `time` and now.
    if (loop && clock.position >= loop.start && seconds < loop.start - 1e-4) {
      return seconds + (loop.end - loop.start);
    }
    return seconds;
  }

  /** Of a part with one place in the song: its furthest event from there, in ms. */
  private _worstFrom(id: PartId, place: number): number | null {
    const events = this._events.filter(({ part }) => part === id);
    if (events.length === 0) return null;
    return events.reduce((max, { songSeconds }) => {
      const from = (songSeconds - place) * 1000;
      return Math.abs(from) > Math.abs(max) ? from : max;
    }, 0);
  }

  read(parts: OutsideParts | null): SyncReadout {
    const { ppqn, beatsPerBar, tickAt, secondsAt } = this._song;
    const transport = this._tone.getTransport();
    const clock = this._clock();
    const songTick = clock ? tickAt(clock.position) : 0;
    const songBeats = songTick / ppqn;
    const toneBeats = clock ? transport.getTicksAtTime(clock.now) / transport.PPQ : 0;
    const eighth = secondsAt(songTick + ppqn / 2) - secondsAt(songTick);
    const worst = (events: readonly OutsideEvent[]) =>
      events.reduce((max, { distanceMs }) => Math.max(max, Math.abs(distanceMs)), 0);
    const byPart = Object.fromEntries(
      [...new Set(this._events.map(({ part }) => part))].map((part) => [
        part,
        worst(this._events.filter((event) => event.part === part)),
      ])
    );
    const bellMs = this._worstFrom('bell', secondsAt(2 * beatsPerBar * ppqn));
    const ticksMs = this._worstFrom('ticks', secondsAt(TICKS_BEAT * ppqn));
    const loop = this._player.loop();
    const loopBeats = loop ? (tickAt(loop.end) - tickAt(loop.start)) / ppqn : 0;
    // At a loop's end Tone's position goes back with its next update, up to 50 ms on.
    const isBeforeWrap = loop !== null && Math.abs(toneBeats - songBeats - loopBeats) < 0.2;
    const beatsApart = toneBeats - songBeats - (isBeforeWrap ? loopBeats : 0);
    const worstMs = this._events.length > 0 ? worst(this._events) : null;
    return {
      isPlaying: clock !== null,
      songPosition: barsBeats(songBeats, beatsPerBar),
      tonePosition: clock ? String(transport.position) : '0:0:0',
      beatsApart,
      toneBpm: transport.bpm.value,
      songBpm: 30 / eighth,
      eventCount: this._events.length,
      worstMs,
      worstMsByPart: byPart,
      bellMs,
      ticksMs,
      echoSeconds: parts?.delaySeconds() ?? 0,
      songEighthSeconds: eighth,
      isInTime:
        worstMs === null
          ? null
          : Math.max(worstMs, Math.abs(bellMs ?? 0), Math.abs(ticksMs ?? 0)) <=
              IN_TIME_MS + 60000 / (transport.bpm.value * transport.PPQ) &&
            Math.abs(beatsApart) <= IN_TIME_BEATS,
    };
  }
}

/** The page's numbers for a script (an e2e test, a probe): `window.toneTransportDemo`. */
export interface DemoProbe {
  read(): SyncReadout;
  events(): readonly OutsideEvent[];
  reset(): void;
}
declare global {
  interface Window {
    toneTransportDemo?: DemoProbe;
  }
}

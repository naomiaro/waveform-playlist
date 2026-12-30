/** The "Tone Transport" demo without its page: what both editors' pages share. */
import type { ArrangementTrack, MusicalTime } from '@waveform-playlist/core';
import {
  createOutsideParts,
  type OutsideParts,
  type PartSwitches,
  type ToneModule,
} from './outsideParts';
import { renderOutsideParts } from './exportWav';
import { applySong, createSong, LOOP_BARS, type Song, type SongChoice } from './song';
import { SyncMeter, type SongPlayer, type SyncReadout } from './syncMeter';

export interface DemoOptions {
  readonly tone: ToneModule;
  readonly player: SongPlayer;
  readonly arrangement: {
    setMusicalTime(time: MusicalTime): void;
    setTracks(tracks: readonly ArrangementTrack[]): void;
  };
  /** The adapter's, for the parts in ticks. */
  readonly ppqn: number;
  readonly choice: SongChoice;
  readonly switches: PartSwitches;
}

/** Made once the editor has its Tone.js adapter: the adapter gives Tone its audio context. */
export class ToneTransportDemo {
  private readonly _options: DemoOptions;
  private readonly _meter: SyncMeter;
  private _choice: SongChoice;
  private _song: Song;
  private _switches: PartSwitches;
  private _parts: OutsideParts;

  constructor(options: DemoOptions) {
    const { tone, player, ppqn, choice, switches } = options;
    this._options = options;
    this._choice = choice;
    this._switches = switches;
    this._song = createSong(choice);
    this._meter = new SyncMeter(tone, player, this._song);
    this._parts = createOutsideParts(tone, switches, ppqn, this._meter.onEvent);
    tone.getTransport().on('start', this._onStart);
    window.toneTransportDemo = {
      read: () => this.read(),
      events: () => this._meter.events,
      reset: () => this._meter.reset(),
    };
  }

  /** Each play and each seek is measured on its own. */
  private readonly _onStart = (): void => this._meter.reset();

  get song(): Song {
    return this._song;
  }

  /** The seconds of the loop button's bars. */
  get loop(): { start: number; end: number } {
    const { secondsAt, beatsPerBar } = this._song;
    return {
      start: secondsAt((LOOP_BARS.from - 1) * beatsPerBar),
      end: secondsAt((LOOP_BARS.to - 1) * beatsPerBar),
    };
  }

  /** At rest only: the arrangement throws for another tempo while it plays, and nothing has changed. */
  setChoice(choice: SongChoice): void {
    const isSameBars = choice.meter === this._choice.meter && choice.preset === this._choice.preset;
    const song = createSong(choice);
    applySong(this._options.arrangement, song);
    this._choice = choice;
    this._song = song;
    this._meter.setSong(song);
    // "2:0:0" and the parts' first ticks are read by Tone when a part is made.
    // A tempo alone leaves them where they are, as in an app.
    if (!isSameBars) {
      this._parts.dispose();
      const { tone, ppqn } = this._options;
      this._parts = createOutsideParts(tone, this._switches, ppqn, this._meter.onEvent);
    }
  }

  setSwitches(switches: PartSwitches): void {
    this._switches = switches;
    this._parts.setSwitches(switches);
  }

  read(): SyncReadout {
    return this._meter.read(this._parts);
  }

  /** The outside parts of the whole song, to mix with the editor's export. */
  renderOutside(duration: number, sampleRate: number): Promise<AudioBuffer> {
    const { tone, ppqn } = this._options;
    return renderOutsideParts(tone, this._switches, duration, sampleRate, this._song, ppqn);
  }

  dispose(): void {
    this._options.tone.getTransport().off('start', this._onStart);
    this._parts.dispose();
    delete window.toneTransportDemo;
  }
}

/** Beside the song's controls, which are unavailable while it plays. */
export const AT_REST_HINT = 'Pause to change the tempo';

export const PPQNS = [192, 480, 960] as const;

/** The page's `?ppqn=`; Tone's own 192 for any other value. */
export function ppqnOfPage(): number {
  const asked = Number(new URLSearchParams(window.location.search).get('ppqn'));
  return PPQNS.find((ppqn) => ppqn === asked) ?? PPQNS[0];
}

/** An adapter keeps its ppqn: another one needs a new page. */
export function loadWithPpqn(ppqn: string): void {
  const url = new URL(window.location.href);
  url.searchParams.set('ppqn', ppqn);
  window.location.assign(url);
}

/** The readout's lines, in words. */
export function readoutText(readout: SyncReadout): ReadonlyArray<readonly [string, string]> {
  const ms = (value: number | null) => (value === null ? 'none yet' : `${value.toFixed(2)} ms`);
  return [
    ['Song position (bars:beats:sixteenths)', readout.songPosition],
    ['Tone.Transport.position', readout.tonePosition],
    ['Tone is ahead of the song by', `${readout.beatsApart.toFixed(2)} beats`],
    ['Tempo here: song / Tone', `${readout.songBpm.toFixed(1)} / ${readout.toneBpm.toFixed(1)}`],
    ['Furthest outside event from a hit', ms(readout.worstMs)],
    ['Bell, from the start of bar 3', ms(readout.bellMs)],
    ['Part in ticks, from beat 6', ms(readout.ticksMs)],
    [
      'Echo / the song’s eighth',
      `${(readout.echoSeconds * 1000).toFixed(0)} / ${(readout.songEighthSeconds * 1000).toFixed(0)} ms`,
    ],
  ];
}

export function verdictText({ isInTime, eventCount }: SyncReadout): string {
  if (isInTime === null) return 'Press Play';
  return isInTime ? `In time (${eventCount} events)` : `Out of time (${eventCount} events)`;
}

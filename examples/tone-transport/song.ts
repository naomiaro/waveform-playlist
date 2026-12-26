/**
 * The song of the "Tone Transport" demo, for both editors: a few clips whose
 * hits lie on the beats of its tempos, and one MIDI clip.
 */
import {
  createClipFromSeconds,
  createTrack,
  tempoOf,
  type ArrangementTrack,
  type MidiNoteData,
  type MusicalTime,
  type TempoChange,
} from '@waveform-playlist/core';

export const BARS = 8;
/** The loop button's bars, counted from 1. */
export const LOOP_BARS = { from: 2, to: 4 } as const;
const SAMPLE_RATE = 48000;

export type PresetId = 'one' | 'step' | 'glide';
export type MeterId = '4/4' | '3/4' | '6/8';

interface PresetTempo extends Omit<TempoChange, 'tick'> {
  readonly bar: number;
}

/** The tempos of each preset, by the bar (from 0) they start at. */
const PRESET_TEMPOS: Readonly<Record<PresetId, readonly PresetTempo[]>> = {
  one: [{ bar: 0, bpm: 90 }],
  step: [
    { bar: 0, bpm: 120 },
    { bar: 2, bpm: 60 },
  ],
  glide: [
    { bar: 0, bpm: 80 },
    { bar: 1, bpm: 80 },
    { bar: 5, bpm: 160, interpolation: 'linear' },
  ],
};

export const PRESETS: ReadonlyArray<{ readonly id: PresetId; readonly label: string }> = [
  { id: 'one', label: 'One tempo (90)' },
  { id: 'step', label: '120, then 60 from bar 3' },
  { id: 'glide', label: 'Glide from 80 to 160' },
];
export const METERS: readonly MeterId[] = ['4/4', '3/4', '6/8'];
export const BPM_LIMITS = { min: 40, max: 240 } as const;

/** What the page's controls choose. `bpm` is the tempo at the start; the others keep their ratio to it. */
export interface SongChoice {
  readonly preset: PresetId;
  readonly meter: MeterId;
  readonly bpm: number;
}

export const presetBpm = (preset: PresetId): number => PRESET_TEMPOS[preset][0].bpm;

/** A hit of the clips, in seconds of the song. */
export interface Song {
  readonly musicalTime: MusicalTime;
  readonly ppqn: number;
  readonly ticksPerBar: number;
  readonly beatsPerBar: number;
  readonly secondsAt: (tick: number) => number;
  /** Not rounded. */
  readonly tickAt: (seconds: number) => number;
  /** Every eighth note of the song has one. */
  readonly hits: readonly number[];
  readonly duration: number;
}

export function createSong({ preset, meter, bpm }: SongChoice, ppqn: number): Song {
  const [numerator, denominator] = meter.split('/').map(Number);
  const beatsPerBar = (numerator * 4) / denominator;
  const ticksPerBar = beatsPerBar * ppqn;
  const factor = bpm / presetBpm(preset);
  const musicalTime: MusicalTime = {
    tempos: PRESET_TEMPOS[preset].map(({ bar, bpm: tempo, ...rest }) => ({
      ...rest,
      tick: bar * ticksPerBar,
      bpm: tempo * factor,
    })),
    meters: [{ tick: 0, numerator, denominator }],
  };
  const tempo = tempoOf(musicalTime, ppqn);
  const eighths = BARS * beatsPerBar * 2;
  return {
    musicalTime,
    ppqn,
    ticksPerBar,
    beatsPerBar,
    secondsAt: tempo.ticksToSeconds,
    tickAt: tempo.secondsToTicks,
    hits: Array.from({ length: eighths }, (_, i) => tempo.ticksToSeconds((i * ppqn) / 2)),
    duration: tempo.ticksToSeconds(BARS * ticksPerBar),
  };
}

interface Hit {
  readonly at: number;
  readonly hertz: number;
  readonly level: number;
}

/** Short decaying tones at their times. */
function renderHits(duration: number, hits: readonly Hit[], decay = 0.025): AudioBuffer {
  const length = Math.max(1, Math.ceil(duration * SAMPLE_RATE));
  const buffer = new AudioBuffer({ length, sampleRate: SAMPLE_RATE, numberOfChannels: 1 });
  const samples = buffer.getChannelData(0);
  for (const { at, hertz, level } of hits) {
    const from = Math.round(at * SAMPLE_RATE);
    const to = Math.min(length, from + Math.round(decay * 8 * SAMPLE_RATE));
    for (let i = from; i < to; i++) {
      const t = (i - from) / SAMPLE_RATE;
      samples[i] += level * Math.exp(-t / decay) * Math.sin(2 * Math.PI * hertz * t);
    }
  }
  return buffer;
}

/** A click on every eighth, in clips of two bars that touch. */
function clickClips(song: Song) {
  const eighth = song.ppqn / 2;
  return Array.from({ length: BARS / 2 }, (_, i) => {
    const from = i * 2 * song.ticksPerBar;
    const start = song.secondsAt(from);
    const duration = song.secondsAt(from + 2 * song.ticksPerBar) - start;
    const hits = Array.from({ length: (2 * song.ticksPerBar) / eighth }, (_, n): Hit => {
      const tick = n * eighth;
      const isBar = tick % song.ticksPerBar === 0;
      const isBeat = tick % song.ppqn === 0;
      return {
        at: song.secondsAt(from + tick) - start,
        hertz: isBar ? 1600 : 1100,
        level: isBar ? 0.5 : isBeat ? 0.35 : 0.12,
      };
    });
    return createClipFromSeconds({
      audioBuffer: renderHits(duration, hits),
      start,
      duration,
      name: `Bars ${i * 2 + 1}-${i * 2 + 2}`,
    });
  });
}

/** One short clip on the first beat of each bar. */
function kickClips(song: Song) {
  const buffer = renderHits(0.3, [{ at: 0, hertz: 65, level: 0.7 }], 0.06);
  return Array.from({ length: BARS }, (_, i) =>
    createClipFromSeconds({
      audioBuffer: buffer,
      start: song.secondsAt(i * song.ticksPerBar),
      name: `Kick ${i + 1}`,
    })
  );
}

const BASS = [
  { midi: 45, name: 'A2' },
  { midi: 52, name: 'E3' },
  { midi: 48, name: 'C3' },
  { midi: 52, name: 'E3' },
];

function bassClip(song: Song) {
  const beats = Math.floor(BARS * song.beatsPerBar);
  const midiNotes = Array.from({ length: beats }, (_, i): MidiNoteData => {
    const time = song.secondsAt(i * song.ppqn);
    const end = song.secondsAt((i + 0.6) * song.ppqn);
    return { ...BASS[i % BASS.length], time, duration: end - time, velocity: 0.45 };
  });
  return createClipFromSeconds({
    midiNotes,
    start: 0,
    duration: song.duration,
    sourceDuration: song.duration,
    name: 'Bass',
  });
}

export function buildTracks(song: Song): ArrangementTrack[] {
  return [
    createTrack({ name: 'Clicks', clips: clickClips(song), volume: 0.6 }),
    createTrack({ name: 'Kick', clips: kickClips(song), volume: 0.7 }),
    createTrack({ name: 'Bass (MIDI)', kind: 'midi', clips: [bassClip(song)], volume: 0.35 }),
  ];
}

/** The part of an `Arrangement` the demo writes. */
export interface SongTarget {
  setMusicalTime(time: MusicalTime): void;
  setTracks(tracks: readonly ArrangementTrack[]): void;
}

/**
 * Gives the arrangement the song. An engine that plays one tempo refuses
 * several: the clips are then still where the song's tempos put them, and the
 * answer is why.
 */
export function applySong(target: SongTarget, song: Song): string | null {
  let refusal: string | null = null;
  try {
    target.setMusicalTime(song.musicalTime);
  } catch (err) {
    refusal = err instanceof Error ? err.message : String(err);
  }
  target.setTracks(buildTracks(song));
  return refusal;
}

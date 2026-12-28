/** The real engine, adapter and Tone.js on the fake context of `realTone.ts`. */
import { FakeContext, UPDATE_SECONDS } from './realTone';
import * as Tone from 'tone';
import {
  createClipFromTicks,
  createTrack,
  tempoOf,
  type MusicalTime,
  type TempoChange,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine } from '@waveform-playlist/engine';
import {
  closeGlobalAudioContext,
  configureGlobalContext,
  getGlobalContext,
} from '../../audioContext';
import { createToneAdapter } from '../../TonePlayoutAdapter';

export const PPQN = 960;

export const tempos = (...list: TempoChange[]): MusicalTime => ({ tempos: list, meters: [] });
export const steady = (bpm: number): MusicalTime => tempos({ tick: 0, bpm });

/** A page of its own: a new Tone context, whose time starts at `seconds`. */
export async function newPage(seconds = 10) {
  await closeGlobalAudioContext();
  configureGlobalContext({ nativeAudioContext: true });
  const context = getGlobalContext();
  // Only `advance` ticks.
  (context as unknown as { _ticker: { dispose(): void } })._ticker.dispose();
  const raw = context.rawContext as unknown as FakeContext;
  raw.currentTime = seconds;
  context.emit('tick');
  const advance = (by: number) => {
    const end = raw.currentTime + by;
    while (raw.currentTime < end - 1e-9) {
      raw.currentTime = Math.min(end, raw.currentTime + UPDATE_SECONDS);
      context.emit('tick');
    }
  };
  return { raw, context, transport: Tone.getTransport(), advance };
}
export type Page = Awaited<ReturnType<typeof newPage>>;

/** The buffer of the clip on `beat` of track `track`, and the clip it belongs to. */
export interface BeatBuffer {
  beat: number;
  track: number;
}

/** An editor with a clip on every beat, `clipSeconds` long, on each of its tracks. */
export async function newEditor(
  page: Page,
  musicalTime: MusicalTime,
  { beats = 32, tracks = 1, clipSeconds = 0.02, ppqn = PPQN } = {}
) {
  const adapter = createToneAdapter({ ppqn });
  await adapter.init();
  const { ticksToSeconds } = tempoOf(musicalTime, ppqn);
  const list = Array.from({ length: tracks }, (_, track) =>
    createTrack({
      name: `track ${track}`,
      kind: 'audio',
      timebase: 'ticks',
      clips: Array.from({ length: beats }, (_, beat) => {
        const length = Math.round(clipSeconds * page.raw.sampleRate);
        const audioBuffer = Object.assign(page.raw.createBuffer(1, length, page.raw.sampleRate), {
          beat,
          track,
        }) as unknown as AudioBuffer;
        return createClipFromTicks({ startTick: beat * ppqn, ticksToSeconds, audioBuffer });
      }),
    })
  );
  const arrangement = createArrangement({ tracks: list, musicalTime });
  const engine = new EditorEngine({ adapter, arrangement });
  return { adapter, arrangement, engine };
}

/** What is heard of the clips: those that were not stopped before they began. */
export function heard({ raw }: Page, track = 0) {
  return raw.sources
    .filter((source) => (source.buffer as BeatBuffer).track === track && source.stop > source.when)
    .map(({ buffer, ...times }) => ({ beat: (buffer as BeatBuffer).beat, ...times }))
    .sort((a, b) => a.when - b.when);
}

/** An app's own events on the beats of Tone's Transport. */
export function appBeats(page: Page, beats = 32) {
  const fired: { beat: number; time: number }[] = [];
  for (let beat = 0; beat < beats; beat++) {
    page.transport.schedule((time) => fired.push({ beat, time }), `0:${beat}:0`);
  }
  return fired;
}

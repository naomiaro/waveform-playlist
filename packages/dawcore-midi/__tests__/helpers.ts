import { readFileSync } from 'node:fs';
import { Midi } from '@tonejs/midi';

const PPQN = 480;

/** A file of one track with a one-beat note on each of `beats`, and these events, by tick. */
export function midiBytes({
  tempos = [],
  meters = [],
  beats = [0],
}: {
  tempos?: [tick: number, bpm: number][];
  meters?: [tick: number, numerator: number, denominator: number][];
  beats?: number[];
} = {}): ArrayBuffer {
  const midi = new Midi();
  midi.header.tempos = tempos.map(([ticks, bpm]) => ({ ticks, bpm }));
  midi.header.timeSignatures = meters.map(([ticks, ...timeSignature]) => ({
    ticks,
    timeSignature,
  }));
  midi.header.update();
  const track = midi.addTrack();
  for (const beat of beats) {
    track.addNote({ midi: 60, ticks: beat * PPQN, durationTicks: PPQN });
  }
  return bufferOf(midi.toArray());
}

/** A MIDI file of the website's examples. */
export const exampleFile = (name: string): ArrayBuffer =>
  bufferOf(
    readFileSync(new URL(`../../../website/static/media/midi/${name}.mid`, import.meta.url))
  );

/** A fresh ArrayBuffer: `.buffer` of a Uint8Array is ArrayBufferLike (TS2345). */
function bufferOf(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(new ArrayBuffer(bytes.length));
  copy.set(bytes);
  return copy.buffer;
}

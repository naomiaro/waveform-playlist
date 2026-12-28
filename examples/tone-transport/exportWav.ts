/** The outside parts of the "Tone Transport" demo in a WAV file, with the editor's export. */
import type { Song } from './song';
import { createOutsideParts, type PartSwitches, type ToneModule } from './outsideParts';

/** Seconds, more than one block. */
const LOOK_AHEAD = 0.01;

/** The outside parts alone, on the Transport of a `Tone.Offline()` render. */
export async function renderOutsideParts(
  Tone: ToneModule,
  switches: PartSwitches,
  duration: number,
  sampleRate: number,
  song: Song,
  ppqn: number
): Promise<AudioBuffer> {
  const rendered = await Tone.Offline(
    (context) => {
      // Without a lookahead Tone calls an event when its 128-sample block has
      // passed, and starts the sound up to 2.7 ms late.
      context.lookAhead = LOOK_AHEAD;
      // An offline render has a Transport of its own, at 120 until it is told.
      const { transport } = context;
      // The ticks of the page's Transport, which the adapter has set.
      transport.PPQ = ppqn;
      transport.timeSignature = song.beatsPerBar;
      song.musicalTime.tempos.forEach(({ beat, bpm, interpolation }) => {
        const time = song.secondsAt(beat);
        // Our 'linear' is even in beats: in seconds that is Tone's exponential ramp.
        if (interpolation === 'linear') transport.bpm.exponentialRampToValueAtTime(bpm, time);
        else transport.bpm.setValueAtTime(bpm, time);
      });
      createOutsideParts(Tone, switches, ppqn);
      // The file is longer than the song by the time its last notes ring.
      transport.start(0).stop(song.duration);
    },
    duration,
    2,
    sampleRate
  );
  const buffer = rendered.get();
  if (!buffer) throw new Error('Tone.Offline() returned no audio');
  return buffer;
}

/** `song` and `outside` together, as a 16-bit stereo WAV file of the length of `song`. */
export function mixToWav(song: AudioBuffer, outside: AudioBuffer): Blob {
  const { length, sampleRate } = song;
  const channel = (buffer: AudioBuffer, index: number) =>
    buffer.getChannelData(Math.min(index, buffer.numberOfChannels - 1));
  const pairs = [0, 1].map((i) => [channel(song, i), channel(outside, i)] as const);
  const bytes = length * 4;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (at: number, value: string) =>
    [...value].forEach((letter, i) => view.setUint8(at + i, letter.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  for (let i = 0; i < length; i++) {
    pairs.forEach(([a, b], side) => {
      const value = Math.max(-1, Math.min(1, a[i] + (b[i] ?? 0)));
      view.setInt16(44 + i * 4 + side * 2, Math.round(value * 32767), true);
    });
  }
  return new Blob([view.buffer], { type: 'audio/wav' });
}

export function downloadFile(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

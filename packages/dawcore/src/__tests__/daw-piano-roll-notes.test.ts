// Where <daw-piano-roll> draws its notes: `pixelAtBeat` gives the pixel of the
// clip for each beat.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MidiNoteData, PixelAtBeat } from '@waveform-playlist/core';
import type { DawPianoRollElement } from '../elements/daw-piano-roll';

/** A beat over 100 pixels, then beats over 50 each, of a clip that starts at beat `from`. */
const twoTempos = (from = 0): PixelAtBeat => {
  const pixel = (beat: number) =>
    beat < from + 1 ? beat * 100 : (from + 1) * 100 + (beat - from - 1) * 50;
  return (beat) => pixel(beat) - pixel(from);
};
const note = (startBeat: number, durationBeats: number): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  startBeat,
  durationBeats,
  velocity: 1,
});

let frames: Array<(time: number) => void>;
let roll: DawPianoRollElement | null = null;

beforeAll(async () => {
  await import('../elements/daw-piano-roll');
});
beforeEach(() => {
  frames = [];
  vi.stubGlobal(
    'requestAnimationFrame',
    vi.fn((frame: (time: number) => void) => frames.push(frame))
  );
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('devicePixelRatio', 1);
});
afterEach(() => {
  roll?.remove();
  roll = null;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The notes drawn on each canvas since the last look, `[x, width]`; none for one left as it was. */
async function drawnNotes(props: Partial<DawPianoRollElement>) {
  const drawn: Array<[number, number][]> = [];
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    const notes: [number, number][] = [];
    drawn[Number(this.dataset.index)] = notes;
    return {
      clearRect: vi.fn(),
      resetTransform: vi.fn(),
      scale: vi.fn(),
      beginPath: vi.fn(),
      fill: vi.fn(),
      roundRect: (x: number, _y: number, width: number) => notes.push([x, width]),
    } as unknown as CanvasRenderingContext2D;
  } as never);
  if (!roll) {
    roll = document.createElement('daw-piano-roll');
    Object.assign(roll, { length: 150 });
    document.body.append(roll);
  }
  Object.assign(roll, props);
  await roll.updateComplete;
  frames.splice(0).forEach((frame) => frame(0));
  return drawn;
}

describe('<daw-piano-roll>.pixelAtBeat', () => {
  it('puts each note at its beat, as wide as the pixels it lasts', async () => {
    const midiNotes = [note(0.5, 0.2), note(0.9, 0.3), note(1.5, 0.2)];
    const [notes] = await drawnNotes({ midiNotes, pixelAtBeat: twoTempos() });
    expect(notes.flat().map((n) => +n.toFixed(6))).toEqual([50, 20, 90, 20, 125, 10]);
  });

  it('counts its positions from the start of the clip, not of the notes', async () => {
    const midiNotes = [note(3.5, 0.2)];
    const [notes] = await drawnNotes({ midiNotes, pixelAtBeat: twoTempos(2) });
    expect(notes.flat().map((n) => +n.toFixed(6))).toEqual([125, 10]);
  });

  it('draws no mark for the notes before and after the part the clip plays', async () => {
    const midiNotes = [note(0, 0.5), note(0.5, 0.5), note(1.5, 0.1), note(3, 0.5), note(4, 1)];
    const [notes] = await drawnNotes({ midiNotes, pixelAtBeat: twoTempos(1) });
    expect(notes).toEqual([[50, 10]]);
  });

  it('draws a note the clip cuts past its edge, so that its corners are not in it', async () => {
    const midiNotes = [note(0.5, 1), note(2.5, 2)];
    const [notes] = await drawnNotes({ midiNotes, pixelAtBeat: twoTempos(1) });
    expect(notes).toEqual([
      [-50, 100],
      [125, 100],
    ]);
  });

  it('draws a note that crosses from one canvas to the next on both, however short', async () => {
    const pixelAtBeat = (beat: number) => beat * 100;
    for (const midiNotes of [[note(9.5, 1)], [note(9.99, 0.001)]]) {
      const [first, second] = await drawnNotes({ length: 2000, midiNotes, pixelAtBeat });
      expect(first).toHaveLength(1);
      expect(second[0][0]).toBeCloseTo(first[0][0] - 1000, 6);
    }
  });

  it('draws a note on no canvas but its own', async () => {
    const pixelAtBeat = (beat: number) => beat * 100;
    const props = { length: 3000, midiNotes: [note(15, 1)], pixelAtBeat };
    expect(await drawnNotes(props)).toEqual([[], [[500, 100]], []]);
  });

  it('is drawn again for another function, and not for the same one', async () => {
    const midiNotes = [note(1.5, 0.2)];
    const pixelAtBeat = twoTempos();
    await drawnNotes({ midiNotes, pixelAtBeat });
    expect(await drawnNotes({ pixelAtBeat })).toEqual([]);
    expect(await drawnNotes({ pixelAtBeat: (beat) => beat * 10 })).toEqual([[[15, 2]]]);
    expect(await drawnNotes({ pixelAtBeat: undefined })).toEqual([[]]);
  });
});

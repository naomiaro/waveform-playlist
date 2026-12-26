// Notes of a clip under a changing tempo: `segments` says which pixels of the
// clip each stretch of it fills.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipSegment, MidiNoteData } from '@waveform-playlist/core';
import type { DawPianoRollElement } from '../elements/daw-piano-roll';

/** A second over 100 pixels, then one over 50. */
const SEGMENTS: readonly ClipSegment[] = [
  { start: 0, end: 1, pixelStart: 0, pixelEnd: 100 },
  { start: 1, end: 2, pixelStart: 100, pixelEnd: 150 },
];
const note = (time: number, duration: number): MidiNoteData => ({
  midi: 60,
  name: 'C4',
  time,
  duration,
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
    Object.assign(roll, { length: 150, sampleRate: 48000, samplesPerPixel: 480 });
    document.body.append(roll);
  }
  Object.assign(roll, props);
  await roll.updateComplete;
  frames.splice(0).forEach((frame) => frame(0));
  return drawn;
}

describe('<daw-piano-roll>.segments', () => {
  it('puts each note where its stretch does, as wide as the pixels it lasts', async () => {
    const midiNotes = [note(0.5, 0.2), note(0.9, 0.3), note(1.5, 0.2)];
    const [notes] = await drawnNotes({ midiNotes, segments: SEGMENTS });
    expect(notes.flat().map((n) => +n.toFixed(6))).toEqual([50, 20, 90, 20, 125, 10]);
  });

  it('counts its positions from the start of the clip, not of the notes', async () => {
    const midiNotes = [note(3.5, 0.2)];
    const [notes] = await drawnNotes({ midiNotes, segments: SEGMENTS, clipOffsetSeconds: 2 });
    expect(notes.flat().map((n) => +n.toFixed(6))).toEqual([125, 10]);
  });

  it('draws no mark for the notes before and after the part the clip plays', async () => {
    const midiNotes = [note(0, 0.5), note(0.5, 0.5), note(1.5, 0.1), note(3, 0.5), note(4, 1)];
    const [notes] = await drawnNotes({ midiNotes, segments: SEGMENTS, clipOffsetSeconds: 1 });
    expect(notes).toEqual([[50, 10]]);
    expect(await drawnNotes({ segments: undefined })).toEqual([[[50, 10]]]);
    expect(await drawnNotes({ segments: [] })).toEqual([[]]);
  });

  it('draws a note the clip cuts past its edge, so that its corners are not in it', async () => {
    const midiNotes = [note(0.5, 1), note(2.5, 2)];
    const [notes] = await drawnNotes({ midiNotes, segments: SEGMENTS, clipOffsetSeconds: 1 });
    expect(notes).toEqual([
      [-50, 100],
      [125, 100],
    ]);
  });

  it('draws a note that crosses from one canvas to the next on both, however short', async () => {
    const segments = [{ start: 0, end: 20, pixelStart: 0, pixelEnd: 2000 }];
    for (const midiNotes of [[note(9.5, 1)], [note(9.99, 0.001)]]) {
      const [first, second] = await drawnNotes({ length: 2000, midiNotes, segments });
      expect(first).toHaveLength(1);
      expect(second[0][0]).toBeCloseTo(first[0][0] - 1000, 6);
      expect(await drawnNotes({ segments: undefined })).toEqual([first, second]);
    }
  });

  it('draws a note on no canvas but its own', async () => {
    const segments = [{ start: 0, end: 30, pixelStart: 0, pixelEnd: 3000 }];
    const props = { length: 3000, midiNotes: [note(15, 1)], segments };
    expect(await drawnNotes(props)).toEqual([[], [[500, 100]], []]);
  });

  it('is drawn again for other segments, and not for the same ones in another list', async () => {
    const midiNotes = [note(1.5, 0.2)];
    await drawnNotes({ midiNotes, segments: SEGMENTS });
    // A clip that moves at one tempo: the same but for the last digits.
    const alike = SEGMENTS.map((s) => ({ ...s, end: s.end + 1e-14, pixelEnd: s.pixelEnd - 1e-11 }));
    expect(await drawnNotes({ segments: alike })).toEqual([]);
    const changed = [
      ...(['end', 'pixelEnd'] as const).map((field) => [1, field] as const),
      ...(['start', 'pixelStart'] as const).map((field) => [0, field] as const),
    ];
    for (const [index, field] of changed) {
      const others = SEGMENTS.map((segment, i) =>
        i === index ? { ...segment, [field]: segment[field] + 0.01 } : segment
      );
      expect(await drawnNotes({ segments: others })).toHaveLength(1);
      expect(await drawnNotes({ segments: SEGMENTS })).toHaveLength(1);
    }
    expect(await drawnNotes({ segments: undefined })).toHaveLength(1);
    expect(await drawnNotes({ segments: SEGMENTS })).toHaveLength(1);
    expect(await drawnNotes({ segments: SEGMENTS.slice(0, 1) })).toHaveLength(1);
  });
});

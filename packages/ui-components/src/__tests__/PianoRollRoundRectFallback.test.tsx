// #819: the piano roll's notes go through core's addBarToPath, which falls
// back to square corners on a canvas without roundRect (Safari < 16,
// Firefox < 112) instead of throwing.
import React from 'react';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import type { MidiNoteData } from '@waveform-playlist/core';
import { PianoRollChannel } from '../components/PianoRollChannel';

let rects: Array<[number, number, number, number]>;

beforeEach(() => {
  rects = [];
  // A context with no roundRect.
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
    return {
      fillStyle: '',
      globalAlpha: 1,
      imageSmoothingEnabled: true,
      resetTransform() {},
      scale() {},
      beginPath() {},
      clearRect() {},
      fill() {},
      rect(x: number, y: number, w: number, h: number) {
        rects.push([x, y, w, h]);
      },
    } as unknown as CanvasRenderingContext2D;
  } as unknown as HTMLCanvasElement['getContext']);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const NOTES: MidiNoteData[] = [
  { midi: 60, name: 'C4', startBeat: 0.125, durationBeats: 0.25, velocity: 0.5 },
  { midi: 64, name: 'E4', startBeat: 0.5, durationBeats: 0.25, velocity: 0.5 },
];

describe('PianoRollChannel on a canvas without roundRect', () => {
  it('draws each note with square corners', () => {
    render(
      <PianoRollChannel
        index={0}
        midiNotes={NOTES}
        length={100}
        waveHeight={80}
        devicePixelRatio={1}
        pixelAtBeat={(beat) => beat * 100}
      />
    );
    // 100 px per beat: notes at 12.5 px and 50 px, 25 px long.
    expect(rects.map(([x, , w]) => [x, w])).toEqual([
      [12.5, 25],
      [50, 25],
    ]);
  });
});

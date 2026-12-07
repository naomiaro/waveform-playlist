// #819: the piano roll's notes go through core's addBarToPath, which falls
// back to square corners on a canvas without roundRect (Safari < 16.4,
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
  { midi: 60, name: 'C4', time: 0.1, duration: 0.2, velocity: 0.5 },
  { midi: 64, name: 'E4', time: 0.4, duration: 0.2, velocity: 0.5 },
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
        samplesPerPixel={480}
        sampleRate={48000}
        clipOffsetSeconds={0}
      />
    );
    // 100 px per second: notes at 10 px and 40 px, 20 px long.
    expect(rects.map(([x, , w]) => [x, w])).toEqual([
      [10, 20],
      [40, 20],
    ]);
  });
});

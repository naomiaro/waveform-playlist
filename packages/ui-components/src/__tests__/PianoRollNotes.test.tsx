// The notes are drawn where the view says their beats are.
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { PianoRollChannel } from '../components/PianoRollChannel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('PianoRollChannel draws a note from the pixel of its first beat to that of its last', () => {
  const rects: number[][] = [];
  const nothing = () => {};
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    resetTransform: nothing,
    scale: nothing,
    beginPath: nothing,
    clearRect: nothing,
    fill: nothing,
    rect: (x: number, _y: number, width: number) => rects.push([x, width]),
  } as unknown as CanvasRenderingContext2D);

  render(
    <PianoRollChannel
      index={0}
      midiNotes={[{ midi: 60, name: 'C4', startBeat: 0.75, durationBeats: 0.25, velocity: 0.5 }]}
      length={100}
      waveHeight={80}
      devicePixelRatio={1}
      // The clip starts half a beat into its notes.
      pixelAtBeat={(beat) => (beat - 0.5) * 100}
    />
  );

  expect(rects).toEqual([[25, 25]]);
});

// The notes of a clip that starts to play inside its notes are drawn from there.
import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { PianoRollChannel } from '../components/PianoRollChannel';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('PianoRollChannel draws a note at its time less the offset of the clip', () => {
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
      midiNotes={[{ midi: 60, name: 'C4', time: 0.75, duration: 0.25, velocity: 0.5 }]}
      length={100}
      waveHeight={80}
      devicePixelRatio={1}
      samplesPerPixel={480}
      sampleRate={48000}
      clipOffsetSeconds={0.5}
    />
  );

  // 100 px per second: 0.25 s into the clip.
  expect(rects).toEqual([[25, 25]]);
});

import React from 'react';
import { describe, it, expect, afterEach } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { BeatsAndBarsProvider, useBeatsAndBars } from '../contexts/BeatsAndBars';

afterEach(() => cleanup());

describe('BeatsAndBarsProvider', () => {
  it('provides the tempo and meter, and no snap value (a leftover snapTo is ignored)', () => {
    let seen: ReturnType<typeof useBeatsAndBars> = null;
    const Probe = () => {
      seen = useBeatsAndBars();
      return null;
    };
    // A leftover prop from code written for the old API, in plain JavaScript.
    const leftover = { snapTo: 'beat' } as Record<string, unknown>;
    render(
      <BeatsAndBarsProvider bpm={120} timeSignature={[3, 4]} {...leftover}>
        <Probe />
      </BeatsAndBarsProvider>
    );
    expect(seen).toEqual({
      bpm: 120,
      timeSignature: [3, 4],
      scaleMode: 'beats',
      ticksPerBeat: 192,
      ticksPerBar: 576,
    });
  });
});

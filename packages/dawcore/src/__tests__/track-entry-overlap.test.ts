import { describe, it, expect } from 'vitest';
import type { AudioClip, LoadingClip } from '@waveform-playlist/core';
import { buildArrangementTrack } from '../interactions/track-entry';
import type { DomClipDescriptor, StoredTrackDescriptor } from '../types';

const RATE = 48000;
const NOTES = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
const MIX = { volume: 1, pan: 0, muted: false, soloed: false, panLaw: 'auto' as const };

function midiClip(clipId: string, start: number, duration = 1): DomClipDescriptor {
  return {
    kind: 'dom',
    clipId,
    src: '',
    peaksSrc: '',
    start,
    duration,
    offset: 0,
    gain: 1,
    name: clipId,
    fadeIn: 0,
    fadeOut: 0,
    fadeType: 'linear',
    midiNotes: NOTES,
    midiChannel: null,
    midiProgram: null,
  };
}

function descriptor(clips: DomClipDescriptor[]): StoredTrackDescriptor {
  return {
    name: 'Keys',
    src: '',
    kind: 'midi',
    renderMode: 'waveform',
    clips,
  } as StoredTrackDescriptor;
}

describe('buildArrangementTrack: the overlap check sees where a moved clip is (#859 review)', () => {
  it('without heldOf, a declared clip that overlaps an earlier one is refused', () => {
    const built = buildArrangementTrack(
      't',
      descriptor([midiClip('a', 0), midiClip('b', 0.5)]),
      MIX,
      RATE
    );
    expect(built.refused.map((r) => r.clipId)).toEqual(['b']);
  });

  it('a clip another track holds is checked where it is held, not where its element says', () => {
    // `a`'s element still declares 0 s, but the clip another track holds is
    // at 5 s (a move made by the page): `b` at 0.5 s does not overlap it.
    const held = {
      id: 'a',
      startSample: 5 * RATE,
      durationSamples: RATE,
      sampleRate: RATE,
    } as AudioClip;
    const built = buildArrangementTrack(
      't',
      descriptor([midiClip('a', 0), midiClip('b', 0.5)]),
      MIX,
      RATE,
      (id) => (id === 'a' ? held : undefined)
    );
    expect(built.refused).toEqual([]);
    expect(built.track.clips.map((c) => c.id)).toEqual(['a', 'b']);
  });

  it('a clip held as the other kind blocks nothing: it will be refused, not taken over', () => {
    // `a` is held by another track as an AUDIO loading clip at 0.5 to 1.5 s;
    // this is a MIDI track, so the take-over refuses it and `b` must enter.
    const heldAudio = { id: 'a', src: 'a.wav', start: 0.5, duration: 1 } as LoadingClip;
    const built = buildArrangementTrack(
      't',
      descriptor([midiClip('a', 5), midiClip('b', 1)]),
      MIX,
      RATE,
      (id) => (id === 'a' ? heldAudio : undefined)
    );
    expect(built.refused).toEqual([]);
    expect(built.track.clips.map((c) => c.id)).toEqual(['a', 'b']);
  });
});

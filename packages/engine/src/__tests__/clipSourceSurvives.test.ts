import { describe, it, expect, beforeEach } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import type { ClipSource, ClipTrack } from '@waveform-playlist/core';
import { EditorEngine } from '../EditorEngine';
import { splitClip } from '../operations/clipOperations';
import { sampleClip, toSamples } from './helpers/samples';
import { steadyTempo } from './helpers/tempo';

// A clip the provider loaded carries `src`; every operation that makes a clip
// from another must keep it, or the provider cannot tell the clip is loaded.
function makeTrack(src: ClipSource): ClipTrack {
  const clip = {
    ...sampleClip({
      startSample: 1000,
      durationSamples: 48000,
      offsetSamples: 0,
      // With its audio: a clip that names a src and has none is still loading.
      audioBuffer: { sampleRate: 48000, length: 96000, duration: 2 } as AudioBuffer,
    }),
    src,
  };
  return createTrack({ name: 'T', clips: [clip] });
}

function firstClipSrc(engine: EditorEngine): ClipSource | undefined {
  return engine.getState().tracks[0].clips[0].src;
}

describe('a clip keeps its src through engine operations', () => {
  let engine: EditorEngine;
  let track: ClipTrack;
  let trackId: string;
  let clipId: string;

  beforeEach(() => {
    engine = new EditorEngine({ sampleRate: 48000 });
    track = makeTrack('a.mp3');
    engine.setTracks([track]);
    trackId = track.id;
    clipId = track.clips[0].id;
  });

  it('setTracks', () => {
    expect(firstClipSrc(engine)).toBe('a.mp3');
  });

  it('addTrack', () => {
    const e = new EditorEngine({ sampleRate: 48000 });
    e.addTrack(track);
    expect(firstClipSrc(e)).toBe('a.mp3');
  });

  it('updateTrack with a track', () => {
    engine.updateTrack(trackId, { ...track, name: 'renamed' });
    expect(firstClipSrc(engine)).toBe('a.mp3');
  });

  it('moveClip', () => {
    engine.moveClip(clipId, 500 / 48000);
    expect(toSamples(engine.getState().tracks[0].clips[0].start, 48000)).toBe(1500);
    expect(firstClipSrc(engine)).toBe('a.mp3');
  });

  it('trimClip, left and right', () => {
    const before = engine.getState().tracks[0].clips[0];
    engine.trimClip(clipId, 'left', 100 / 48000);
    const afterLeft = engine.getState().tracks[0].clips[0];
    expect(toSamples(afterLeft.start, 48000)).not.toBe(toSamples(before.start, 48000));
    expect(firstClipSrc(engine)).toBe('a.mp3');
    engine.trimClip(clipId, 'right', -100 / 48000);
    const afterRight = engine.getState().tracks[0].clips[0];
    expect(toSamples(afterRight.duration, 48000)).not.toBe(toSamples(afterLeft.duration, 48000));
    expect(firstClipSrc(engine)).toBe('a.mp3');
  });

  it('splitClip keeps src on both halves', () => {
    engine.splitClip(clipId, 25000 / 48000);
    const clips = engine.getState().tracks[0].clips;
    expect(clips).toHaveLength(2);
    expect(clips[0].src).toBe('a.mp3');
    expect(clips[1].src).toBe('a.mp3');
  });

  it('splitClip gives both halves the same Blob object', () => {
    const blob = new Blob(['x']);
    const e = new EditorEngine({ sampleRate: 48000 });
    const t = makeTrack(blob);
    e.setTracks([t]);
    e.splitClip(t.clips[0].id, 25000 / 48000);
    const clips = e.getState().tracks[0].clips;
    expect(clips[0].src).toBe(blob);
    expect(clips[1].src).toBe(blob);
  });

  it('splitClip adds no src key when the clip had none', () => {
    const plain = createTrack({
      name: 'P',
      clips: [
        sampleClip({
          startSample: 0,
          durationSamples: 48000,
          sampleRate: 48000,
          sourceDurationSamples: 96000,
        }),
      ],
    });
    const { left, right } = splitClip(plain.clips[0], 24000 / 48000, steadyTempo());
    expect('src' in left).toBe(false);
    expect('src' in right).toBe(false);
  });

  it('undo and redo', () => {
    engine.moveClip(clipId, 500 / 48000);
    engine.undo();
    expect(firstClipSrc(engine)).toBe('a.mp3');
    engine.redo();
    expect(firstClipSrc(engine)).toBe('a.mp3');
  });

  it('the splitClip operation, called directly', () => {
    const { left, right } = splitClip(track.clips[0], 25000 / 48000, steadyTempo());
    expect(left.src).toBe('a.mp3');
    expect(right.src).toBe('a.mp3');
  });
});

import { describe, expect, it } from 'vitest';
import {
  assertTrackKind,
  carveTrackClipRange,
  clipKind,
  isLoadingClip,
  isLoadingMidiClip,
  isMidiClip,
  loadingClipSpan,
  splitTrackByKind,
} from '../index';
import type { LoadingAudioClip, LoadingMidiClip, NewTrack } from '../index';

const midi: LoadingMidiClip = { kind: 'midi', id: 'm', src: '/song.mid', midiTrack: 1, start: 2 };
const audio: LoadingAudioClip = { id: 'a', src: '/song.mp3', start: 2 };

const track = (kind: 'audio' | 'midi', clip: LoadingAudioClip | LoadingMidiClip): NewTrack => ({
  id: 't',
  name: 'T',
  kind,
  clips: [clip],
  muted: false,
  soloed: false,
  volume: 1,
  pan: 0,
});

describe('a MIDI clip that is still loading', () => {
  it('is a loading clip of the MIDI kind, without notes yet', () => {
    expect(isLoadingClip(midi)).toBe(true);
    expect(isLoadingMidiClip(midi)).toBe(true);
    expect(clipKind(midi)).toBe('midi');
    expect(isMidiClip(midi)).toBe(false);
  });

  it('leaves a loading clip without a kind an audio clip', () => {
    expect(isLoadingMidiClip(audio)).toBe(false);
    expect(clipKind(audio)).toBe('audio');
  });

  it('is loaded once it has notes, also none', () => {
    const loaded = { ...midi, midiNotes: [], start: 0, duration: 1, offset: 0, sourceDuration: 1 };
    expect(isLoadingClip(loaded as never)).toBe(false);
    expect(isLoadingMidiClip(loaded as never)).toBe(false);
  });

  it('goes on a MIDI track only', () => {
    expect(() => assertTrackKind(track('midi', midi))).not.toThrow();
    expect(() => assertTrackKind(track('audio', midi))).toThrow(/is a midi clip/);
    expect(() => assertTrackKind(track('midi', audio))).toThrow(/is an audio clip/);
  });

  it('goes to the MIDI track of a split by kind', () => {
    const mixed = { ...track('audio', audio), clips: [audio, midi] };
    const tracks = splitTrackByKind(mixed as never);
    expect(tracks.map(({ kind, clips }) => [kind, clips.map(({ id }) => id)])).toEqual([
      ['audio', ['a']],
      ['midi', ['m']],
    ]);
  });

  it('holds its start, and its length when that is given', () => {
    expect(loadingClipSpan(midi)).toEqual({ start: 2, end: null });
    expect(loadingClipSpan({ ...midi, duration: 3 })).toEqual({ start: 2, end: 5 });
  });

  it('is carved in seconds: the pieces lose the beats of what changed', () => {
    const inBeats = { ...midi, startBeat: 4, durationBeats: 8, offsetBeats: 0, duration: 4 };
    const { clips } = carveTrackClipRange([inBeats], 3, 4);
    expect(clips).toMatchObject([
      { id: 'm', start: 2, duration: 1, startBeat: 4 },
      { start: 4, duration: 2, offset: 2 },
    ]);
    expect(clips[0]).not.toHaveProperty('durationBeats');
    for (const field of ['startBeat', 'durationBeats', 'offsetBeats']) {
      expect(clips[1]).not.toHaveProperty(field);
    }
  });
});

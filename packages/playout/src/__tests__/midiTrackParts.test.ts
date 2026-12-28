import { describe, it, expect, vi, afterEach } from 'vitest';
import type { MidiClip } from '@waveform-playlist/core';

// How a MIDI track is voiced, for playback and for the WAV export (#759), and
// when its last note has faded out.
vi.mock('tone', () => ({
  Synth: { getDefaults: () => ({ envelope: { release: 1 } }) },
  MembraneSynth: { getDefaults: () => ({ envelope: { release: 1.4 } }) },
  MetalSynth: { getDefaults: () => ({ envelope: { release: 0.2 } }) },
}));

import { midiTrackParts, midiRingEnd, soundingNotes } from '../midiTrackParts';
import type { SoundFontCache, SoundFontSample } from '../SoundFontCache';
import { inBeats, STEADY } from './helpers/notes';

const note = (time: number, duration: number, midi = 60, channel = 0) =>
  inBeats({ midi, name: 'C4', time, duration, velocity: 0.9, channel });

const clip = (fields: Partial<MidiClip>): MidiClip => ({
  id: 'c',
  start: 0,
  duration: 1,
  offset: 0,
  sourceDuration: 4,
  midiNotes: [note(0, 0.5)],
  ...fields,
});

const track = (...clips: MidiClip[]) => ({ id: 'T', clips });

const ringEnd = (midi: ReturnType<typeof track>, cache: SoundFontCache | undefined) =>
  midiRingEnd(soundingNotes(midi, STEADY, cache));

/** A loaded SoundFont whose samples are `seconds` long. */
function soundFont(fields: Partial<SoundFontSample> = {}, seconds = 3) {
  const sample = {
    buffer: { duration: seconds, numberOfChannels: 1 },
    playbackRate: 1,
    loopMode: 1,
    releaseVolEnv: 0.2,
  };
  const getAudioBuffer = vi.fn(() => ({ ...sample, ...fields }));
  return { isLoaded: true, getAudioBuffer } as unknown as SoundFontCache & {
    getAudioBuffer: typeof getAudioBuffer;
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('midiTrackParts', () => {
  it('places every clip with notes from the start of the first', () => {
    const parts = midiTrackParts(
      track(
        clip({ start: 1, midiNotes: [] }),
        clip({ start: 5, duration: 2, offset: 0.5 }),
        clip({ start: 2 })
      ),
      STEADY,
      undefined
    );
    expect(parts).toEqual({
      clips: [
        { notes: [{ note: note(0, 0.5), start: -0.5, duration: 0.5 }], startTime: 3, duration: 2 },
        { notes: [{ note: note(0, 0.5), start: 0, duration: 0.5 }], startTime: 0, duration: 1 },
      ],
      startTime: 2,
      endTime: 7,
      soundFont: null,
    });
  });

  it('is null when no clip holds a note', () => {
    expect(midiTrackParts(track(clip({ midiNotes: [] })), STEADY, undefined)).toBeNull();
  });

  it('takes the instrument of the first clip with notes', () => {
    const cache = soundFont();
    const melodic = track(clip({ midiProgram: 42 }), clip({ midiChannel: 9 }));
    expect(midiTrackParts(melodic, STEADY, cache)?.soundFont).toEqual({
      soundFontCache: cache,
      programNumber: 42,
      isPercussion: false,
    });
    const drums = track(clip({ midiChannel: 9 }));
    expect(midiTrackParts(drums, STEADY, cache)?.soundFont).toEqual({
      soundFontCache: cache,
      programNumber: 0,
      isPercussion: true,
    });
  });

  it('uses the synths, with a warning, for a SoundFont that is not loaded', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const cache = { isLoaded: false } as SoundFontCache;
    expect(midiTrackParts(track(clip({})), STEADY, cache)?.soundFont).toBeNull();
    expect(warn).toHaveBeenCalledTimes(1);
    expect(String(warn.mock.lastCall?.[0])).toContain('SoundFont not loaded for track "T"');
  });
});

describe('midiRingEnd', () => {
  it('adds the release of the synth to the end of the last note', () => {
    expect(ringEnd(track(clip({ start: 2, duration: 0.25 })), undefined)).toBe(3.25);
  });

  it('is the latest end, not that of the last note', () => {
    const notes = [note(0, 0.9), note(0.8, 0.1, 36, 9)];
    expect(ringEnd(track(clip({ midiNotes: notes })), undefined)).toBe(1.9);
  });

  it.each([
    [36, 0.1],
    [38, 0.05],
    [42, 0.1],
    [45, 0.1],
  ])('adds the release of a drum, note %i', (midi, release) => {
    const drums = track(clip({ midiNotes: [note(0, 0.5, midi, 9)] }));
    expect(ringEnd(drums, undefined)).toBe(0.5 + release);
  });

  it('adds the release of a SoundFont sample that loops', () => {
    expect(ringEnd(track(clip({ start: 1 })), soundFont())).toBe(1.7);
  });

  it('lets a SoundFont sample that does not loop ring to its end', () => {
    // 3 s of audio at twice the speed; the release is past its end, so silent.
    const cache = soundFont({ loopMode: 0, playbackRate: 2 });
    expect(ringEnd(track(clip({ start: 1 })), cache)).toBe(2.5);
  });

  it('adds the whole release of a looping sample that is shorter than its note', () => {
    expect(ringEnd(track(clip({ start: 1 })), soundFont({}, 0.25))).toBe(1.7);
  });

  it('is that of the synth for a SoundFont that is not loaded', () => {
    const cache = { isLoaded: false, getAudioBuffer: () => null } as unknown as SoundFontCache;
    expect(ringEnd(track(clip({})), cache)).toBe(1.5);
  });

  it('is the end of a sample shorter than its note', () => {
    const cache = soundFont({ loopMode: 0 }, 0.25);
    expect(ringEnd(track(clip({ start: 1 })), cache)).toBe(1.25);
  });

  it('looks up the sample that plays: the instrument, drums on channel 9', () => {
    const cache = soundFont();
    const notes = [note(0, 0.5), note(0, 0.5, 38, 9)];
    ringEnd(track(clip({ midiProgram: 42, midiNotes: notes })), cache);
    ringEnd(track(clip({ midiChannel: 9, midiNotes: [note(0, 0.5, 40)] })), cache);
    expect(cache.getAudioBuffer.mock.calls).toEqual([
      [60, 0, 42],
      [38, 128, 0],
      [40, 128, 0],
    ]);
  });

  it('leaves out a note outside the window, and one the SoundFont has no sample for', () => {
    const outside = clip({ midiNotes: [note(0, 0.5), note(1.5, 2)] });
    expect(ringEnd(track(outside), undefined)).toBe(1.5);
    const none = { isLoaded: true, getAudioBuffer: () => null } as unknown as SoundFontCache;
    expect(ringEnd(track(clip({})), none)).toBe(0);
  });
});

describe('soundingNotes', () => {
  it('has each note from its start in the clip until it has faded out', () => {
    const notes = [note(0.5, 1), note(2, 0.25)];
    const cut = clip({ start: 10, offset: 1, duration: 3, midiNotes: notes });
    expect(soundingNotes(track(cut), STEADY, undefined)).toEqual([
      { start: 10, end: 11.5, channels: 1 },
      { start: 11, end: 12.25, channels: 1 },
    ]);
  });

  it('has the channels of the voice: a snare of the synths is stereo, no other voice is', () => {
    const midis = [35, 36, 37, 38, 39, 40, 41, 42, 45];
    const drums = clip({ midiNotes: midis.map((midi) => note(0, 0.5, midi, 9)) });
    expect(soundingNotes(track(drums), STEADY, undefined).map(({ channels }) => channels)).toEqual([
      1, 1, 2, 2, 2, 2, 1, 1, 1,
    ]);
    const melodic = clip({ midiNotes: [note(0, 0.5, 38)] });
    expect(soundingNotes(track(melodic), STEADY, undefined)[0].channels).toBe(1);
    expect(soundingNotes(track(drums), STEADY, soundFont())[2].channels).toBe(1);
    const stereo = { duration: 3, numberOfChannels: 2 } as AudioBuffer;
    expect(soundingNotes(track(melodic), STEADY, soundFont({ buffer: stereo }))[0].channels).toBe(
      2
    );
  });
});

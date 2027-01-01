import './helpers/realTone';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipTrack } from '@waveform-playlist/core';

/** What each track was told, in order, by track id; a rebuilt track adds to its list. */
const muted = vi.hoisted(() => new Map<string, boolean[]>());

const soundFont = vi.hoisted(() => ({ isBroken: false }));

/** The id of a track whose start in the middle of a play throws. */
const failing = vi.hoisted(() => ({ id: '' }));

/** Mutes and mid-play starts of all tracks, in order. */
const calls = vi.hoisted(() => [] as string[]);

const fakeTrack = vi.hoisted(() => () => {
  return class {
    readonly id: string;
    constructor({ track }: { track: { id: string } }) {
      this.id = track.id;
      if (!muted.has(track.id)) muted.set(track.id, []);
    }
    setMute(value: boolean) {
      muted.get(this.id)!.push(value);
      calls.push(`${this.id} ${value ? 'muted' : 'sounds'}`);
    }
    setSolo() {}
    replaceClips(clips: unknown[]) {
      if (clips.length > 0) calls.push(`${this.id} started`);
    }
    setPanLaw() {}
    stopAllSources() {}
    cancelFades() {}
    prepareFades() {}
    setScheduleGuardOffset() {}
    startMidClipSources() {
      if (this.id === failing.id) throw new Error('no source');
      calls.push(`${this.id} started`);
    }
    dispose() {}
  };
});

vi.mock('../ToneTrack', () => ({ ToneTrack: fakeTrack() }));
vi.mock('../MidiToneTrack', () => ({ MidiToneTrack: fakeTrack() }));
vi.mock('../SoundFontToneTrack', () => ({
  SoundFontToneTrack: class extends fakeTrack() {
    constructor(options: { track: { id: string } }) {
      if (soundFont.isBroken) throw new Error('no voices');
      super(options);
    }
  },
}));

import { newPage } from './helpers/song';
import { createToneAdapter } from '../TonePlayoutAdapter';
import type { SoundFontCache } from '../SoundFontCache';
import { inBeats } from './helpers/notes';

const clip = { id: 'c', name: '', start: 0, duration: 1, offset: 0, sourceDuration: 1, gain: 1 };
const mixer = { muted: false, soloed: false, volume: 1, pan: 0 };
const audioTrack = (id: string, mix: Partial<typeof mixer> = {}) =>
  ({
    ...mixer,
    ...mix,
    id,
    name: id,
    kind: 'audio',
    clips: [{ ...clip, id: `${id}-clip`, audioBuffer: { duration: 1, sampleRate: 48000 } }],
  }) as unknown as ClipTrack;
const midiTrack = (id: string, mix: Partial<typeof mixer> = {}) =>
  ({
    ...mixer,
    ...mix,
    id,
    name: id,
    kind: 'midi',
    clips: [
      {
        ...clip,
        id: `${id}-clip`,
        midiNotes: [inBeats({ midi: 60, name: 'C4', time: 0, duration: 1, velocity: 1 })],
      },
    ],
  }) as unknown as ClipTrack;

beforeEach(async () => {
  await newPage();
  muted.clear();
  calls.length = 0;
  soundFont.isBroken = false;
  failing.id = '';
});

describe('a soloed track that is built again', () => {
  function soloedLead() {
    const adapter = createToneAdapter();
    adapter.setTracks([midiTrack('lead', { soloed: true }), audioTrack('drums')]);
    expect(muted.get('drums')).toEqual([true]);
    muted.set('drums', []);
    return adapter;
  }

  it('keeps the others silent throughout: an update of a MIDI track', () => {
    soloedLead().updateTrack!('lead', midiTrack('lead', { soloed: true }));

    expect(muted.get('drums')).toEqual([true]);
  });

  it('keeps the others silent throughout: a change of SoundFont', () => {
    soloedLead().setSoundFontCache({ isLoaded: true } as unknown as SoundFontCache);

    expect(muted.get('drums')).toEqual([true]);
  });

  it('keeps the others silent throughout: a new list of tracks', () => {
    // The track that is not in the list any more was soloed, and so is the new one.
    soloedLead().setTracks([audioTrack('drums'), midiTrack('bass', { soloed: true })]);

    expect(muted.get('drums')).toEqual([true]);
  });

  it('keeps the others silent throughout: the same list of tracks again', () => {
    soloedLead().setTracks([midiTrack('lead', { soloed: true }), audioTrack('drums')]);

    expect(muted.get('drums')).toEqual([true]);
  });

  it('lets the others sound when it is removed', () => {
    soloedLead().removeTrack!('lead');

    expect(muted.get('drums')!.pop()).toBe(false);
  });

  it('lets the others sound when it is removed after it could not be built again', () => {
    const adapter = soloedLead();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    soundFont.isBroken = true;
    adapter.setSoundFontCache({ isLoaded: true } as unknown as SoundFontCache);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('SoundFont swap failed'));
    expect(muted.get('drums')!.pop()).toBe(true);

    adapter.removeTrack!('lead');

    expect(muted.get('drums')!.pop()).toBe(false);
    warn.mockRestore();
  });
});

describe('a soloed track with nothing to play', () => {
  const empty = (track: ClipTrack) => ({ ...track, clips: [] }) as ClipTrack;

  it.each([
    ['audio', audioTrack],
    ['MIDI', midiTrack],
  ] as const)('keeps its solo when it loses its last clip (%s)', (_kind, make) => {
    const adapter = createToneAdapter();
    const lead = make('lead', { soloed: true });
    adapter.setTracks([lead, audioTrack('drums')]);

    adapter.updateTrack!('lead', empty(lead));
    expect(muted.get('drums')).not.toContain(false);

    adapter.setTrackSolo('lead', false);
    expect(muted.get('drums')!.pop()).toBe(false);
  });

  it('keeps its solo in a list, when it is added, and when it is soloed later', () => {
    const lead = empty(audioTrack('lead', { soloed: true }));
    const listed = createToneAdapter();
    listed.setTracks([lead, audioTrack('drums')]);
    expect(muted.get('drums')!.pop()).toBe(true);

    const added = createToneAdapter();
    added.setTracks([audioTrack('bass')]);
    added.addTrack!(lead);
    expect(muted.get('bass')!.pop()).toBe(true);

    const later = createToneAdapter();
    later.setTracks([empty(audioTrack('lead')), audioTrack('keys')]);
    later.setTrackSolo('lead', true);
    expect(muted.get('keys')!.pop()).toBe(true);
  });

  it('lets the others sound when it is removed, or is not in the next list', () => {
    const lead = empty(audioTrack('lead', { soloed: true }));
    const adapter = createToneAdapter();
    adapter.setTracks([lead, audioTrack('drums')]);
    adapter.removeTrack!('lead');
    expect(muted.get('drums')!.pop()).toBe(false);

    adapter.setTracks([lead, audioTrack('drums')]);
    expect(muted.get('drums')!.pop()).toBe(true);
    adapter.setTracks([audioTrack('drums')]);
    expect(muted.get('drums')!.pop()).toBe(false);

    adapter.setTracks([lead, audioTrack('drums')]);
    adapter.setTracks([{ ...lead, soloed: false }, audioTrack('drums')]);
    expect(muted.get('drums')!.pop()).toBe(false);
  });
});

describe('a track that is not in the next list', () => {
  it('is taken out, soloed or not', () => {
    const adapter = createToneAdapter();
    adapter.setTracks([audioTrack('drums'), audioTrack('bass')]);
    adapter.setTracks([audioTrack('drums')]);
    muted.set('bass', []);

    adapter.setTrackMute('drums', true);

    expect(muted.get('bass')).toEqual([]);
  });
});

describe('a solo of a track that is gone', () => {
  it('ends with the next list of tracks', () => {
    const adapter = createToneAdapter();
    adapter.setTracks([audioTrack('drums')]);
    adapter.setTrackSolo('gone', true);
    expect(muted.get('drums')!.pop()).toBe(true);

    adapter.setTracks([audioTrack('drums')]);

    expect(muted.get('drums')!.pop()).toBe(false);
  });
});

describe('a track that is new during playback', () => {
  it.each([
    ['audio, added', audioTrack, 'addTrack'],
    ['MIDI, added', midiTrack, 'addTrack'],
    ['audio, with its first clip', audioTrack, 'updateTrack'],
    ['MIDI, with its first clip', midiTrack, 'updateTrack'],
  ] as const)('is muted by a solo before it starts: %s', async (_, make, call) => {
    const adapter = createToneAdapter();
    const lead = make('lead');
    const others = [audioTrack('drums', { soloed: true })];
    if (call === 'updateTrack') others.push({ ...lead, clips: [] } as ClipTrack);
    adapter.setTracks(others);
    await adapter.init();
    adapter.play(0);
    calls.length = 0;

    if (call === 'addTrack') adapter.addTrack!(lead);
    else adapter.updateTrack!('lead', lead);

    const ofLead = calls.filter((entry) => entry.startsWith('lead'));
    expect(ofLead).toEqual(['lead muted', 'lead started']);
  });
});

describe('a change of SoundFont during playback', () => {
  it('goes on with the other tracks when one cannot start', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = createToneAdapter();
    adapter.setTracks([midiTrack('lead'), midiTrack('bass')]);
    await adapter.init();
    adapter.play(0);
    calls.length = 0;
    failing.id = 'lead';

    adapter.setSoundFontCache({ isLoaded: true } as unknown as SoundFontCache);

    expect(warn).toHaveBeenCalledWith(
      '[waveform-playlist] Track "lead" could not go on after a SoundFont swap: Error: no source'
    );
    expect(calls).toContain('bass started');
    warn.mockRestore();
  });

  it('mutes a track that is built again before it starts', async () => {
    const adapter = createToneAdapter();
    adapter.setTracks([midiTrack('lead', { muted: true }), midiTrack('bass')]);
    await adapter.init();
    adapter.play(0);
    calls.length = 0;

    adapter.setSoundFontCache({ isLoaded: true } as unknown as SoundFontCache);

    expect(calls.indexOf('lead started')).toBeGreaterThan(-1);
    expect(calls.indexOf('lead muted')).toBeGreaterThan(-1);
    expect(calls.indexOf('lead muted')).toBeLessThan(calls.indexOf('lead started'));
    expect(calls).toContain('bass started');
  });
});

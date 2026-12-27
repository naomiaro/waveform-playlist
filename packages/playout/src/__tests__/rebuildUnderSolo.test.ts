import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ClipTrack } from '@waveform-playlist/core';

/** What each track was told, in order, by track id; a rebuilt track adds to its list. */
const muted = vi.hoisted(() => new Map<string, boolean[]>());

const soundFont = vi.hoisted(() => ({ isBroken: false }));

const fakeTrack = vi.hoisted(() => () => {
  return class {
    readonly id: string;
    constructor({ track }: { track: { id: string } }) {
      this.id = track.id;
      if (!muted.has(track.id)) muted.set(track.id, []);
    }
    setMute(value: boolean) {
      muted.get(this.id)!.push(value);
    }
    setSolo() {}
    replaceClips() {}
    setPanLaw() {}
    stopAllSources() {}
    cancelFades() {}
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
vi.mock('../audioContext', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../audioContext')>()),
  getGlobalAudioContext: () => ({ sampleRate: 48000 }),
  getGlobalContext: () => ({ lookAhead: 0.1 }),
  isNativeGlobalContext: () => true,
}));
vi.mock('tone', () => {
  class FakeNode {
    volume = { value: 0 };
    input = { input: {} };
    connect() {}
    chain() {}
    disconnect() {}
    dispose() {}
  }
  const transport = { on() {}, off() {}, clear() {}, stop() {}, state: 'stopped', seconds: 0 };
  return {
    Volume: FakeNode,
    Gain: FakeNode,
    ToneAudioNode: FakeNode,
    OfflineContext: class {},
    Synth: { getDefaults: () => ({ envelope: { release: 1 } }) },
    getTransport: () => transport,
    getDestination: () => ({}),
    getContext: () => ({ sampleRate: 48000 }),
    now: () => 0,
  };
});

import { createToneAdapter } from '../TonePlayoutAdapter';
import type { SoundFontCache } from '../SoundFontCache';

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
        midiNotes: [{ midi: 60, name: 'C4', time: 0, duration: 1, velocity: 1 }],
      },
    ],
  }) as unknown as ClipTrack;

describe('a soloed track that is built again', () => {
  function soloedLead() {
    const adapter = createToneAdapter();
    adapter.setTracks([midiTrack('lead', { soloed: true }), audioTrack('drums')]);
    expect(muted.get('drums')).toEqual([true]);
    muted.set('drums', []);
    return adapter;
  }

  beforeEach(() => {
    muted.clear();
    soundFont.isBroken = false;
  });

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
    expect(muted.get('drums')).toEqual([]);

    adapter.removeTrack!('lead');

    expect(muted.get('drums')).toEqual([false]);
    warn.mockRestore();
  });
});

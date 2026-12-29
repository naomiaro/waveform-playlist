import { afterEach, describe, expect, it, vi } from 'vitest';
import { Midi } from '@tonejs/midi';
import { createTrack } from '@waveform-playlist/core';
import type { NewMidiClip } from '@waveform-playlist/core';
import { attachDecodeContext, createArrangement } from '@waveform-playlist/engine';
import type { LoadMidiSource } from '@waveform-playlist/engine';
import { loadMidiSource, loadMidiTracks } from '../src';

/** An empty track, a piano part, and one track with a bass and drums on two channels. */
function song(): Blob {
  const midi = new Midi();
  midi.header.setTempo(90);
  const piano = midi.addTrack();
  piano.name = 'Piano';
  piano.instrument.number = 4;
  piano.addNote({ midi: 60, ticks: 0, durationTicks: midi.header.ppq });
  const silent = midi.addTrack();
  silent.name = 'Silent';
  const drums = midi.addTrack();
  drums.name = 'Drums';
  drums.channel = 9;
  drums.addNote({ midi: 36, ticks: midi.header.ppq * 2, durationTicks: midi.header.ppq });
  return new Blob([new Uint8Array(midi.toArray())]);
}
const signal = new AbortController().signal;

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loadMidiSource', () => {
  it('lists the tracks as loadMidiTracks adds them', async () => {
    const { tracks } = await loadMidiSource(song(), { signal });
    const added = (await loadMidiTracks(song())).tracks;
    expect(tracks.map(({ name }) => name)).toEqual(added.map(({ name }) => name));
    expect(tracks.map(({ notes }) => notes)).toEqual(
      added.map(({ clips }) => (clips[0] as NewMidiClip).midiNotes)
    );
    expect(tracks).toMatchObject([
      { name: 'Electric Piano 1', channel: 0, programNumber: 4 },
      { name: 'Drums', channel: 9 },
    ]);
  });

  it('rejects with the reason of an aborted signal, before it fetches', async () => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const reason = new Error('gone');
    await expect(loadMidiSource('/a.mid', { signal: AbortSignal.abort(reason) })).rejects.toBe(
      reason
    );
    expect(fetch).not.toHaveBeenCalled();
  });

  it('rejects with the reason of an abort while a Blob is read', async () => {
    const ends = new AbortController();
    const reason = new Error('gone');
    const load = loadMidiSource(song(), { signal: ends.signal });
    ends.abort(reason);
    await expect(load).rejects.toBe(reason);
  });

  it('names itself for a Blob that cannot be read', async () => {
    const blob = new Blob(['x']);
    blob.arrayBuffer = () => Promise.reject(new Error('disk'));
    await expect(loadMidiSource(blob, { signal })).rejects.toThrow(/loadMidiSource: the Blob/);
  });

  it('gives a clip of an arrangement its notes, at the tempo of the song', async () => {
    const load: LoadMidiSource = loadMidiSource;
    const src = song();
    const arrangement = createArrangement({
      loadMidiSource: load,
      tracks: [
        {
          ...createTrack({ name: 'M', kind: 'midi' }),
          clips: [{ kind: 'midi', id: 'drums', src, midiTrack: 1, startBeat: 4 }],
        },
      ],
    });
    attachDecodeContext(arrangement, async () => ({}) as BaseAudioContext);
    await vi.waitFor(() =>
      expect(arrangement.getTracks()[0].clips[0]).toMatchObject({
        midiNotes: [{ midi: 36, startBeat: 2, durationBeats: 1 }],
        midiChannel: 9,
        startBeat: 4,
        durationBeats: 3,
        start: 2,
        duration: 1.5,
      })
    );
  });
});

import { describe, it, expect, vi, afterEach } from 'vitest';
import type { AudioClip, ClipTrack } from '@waveform-playlist/core';
import { prepareExportMidi, warnMidiLeftOut } from '../exportMidi';
import type { MidiRender } from '../types';

const NOTE = { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.9 };

const clip = (fields: Partial<AudioClip> = {}) =>
  ({
    id: 'c',
    start: 1,
    duration: 2,
    offset: 0,
    sourceDuration: 2,
    gain: 1,
    ...fields,
  }) satisfies AudioClip;

const track = (id: string, kind: 'midi' | 'audio', clips: AudioClip[]) =>
  ({
    id,
    name: id,
    kind,
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) satisfies ClipTrack;

const midi = (id: string, fields: Partial<AudioClip> = {}) =>
  track(id, 'midi', [clip({ midiNotes: [NOTE], ...fields })]);

const render = (endTime: number): MidiRender => ({ endTime, render: vi.fn() });

afterEach(() => vi.restoreAllMocks());

describe('prepareExportMidi (#759)', () => {
  it('asks once for each MIDI track, and ends with the last note of them all', () => {
    const renders = { A: render(4), B: render(7), C: null };
    const prepareMidiRender = vi.fn((t: { id: string }) => renders[t.id as keyof typeof renders]);
    const tracks = [midi('A'), track('audio', 'audio', [clip()]), midi('B'), midi('C')];
    const prepared = prepareExportMidi(tracks, { prepareMidiRender });
    expect(prepareMidiRender.mock.calls.map(([t]) => t.id)).toEqual(['A', 'B', 'C']);
    expect([...prepared.renders]).toEqual([
      ['A', renders.A],
      ['B', renders.B],
    ]);
    expect(prepared.endTime).toBe(7);
    expect(prepared.refusal).toBeNull();
  });

  it('calls it on the adapter', () => {
    const adapter = {
      end: 3,
      prepareMidiRender() {
        return render(this.end);
      },
    };
    expect(prepareExportMidi([midi('A')], adapter).endTime).toBe(3);
  });

  it.each([
    ['no adapter', null, 'there is no playout adapter'],
    ['an adapter without the method', {}, 'has no prepareMidiRender()'],
  ])('%s: renders nothing and says why', (_name, adapter, reason) => {
    const prepared = prepareExportMidi([midi('A')], adapter);
    expect(prepared.renders.size).toBe(0);
    expect(prepared.endTime).toBe(0);
    expect(prepared.refusal).toContain(reason);
  });
});

describe('warnMidiLeftOut (#759)', () => {
  const warningsFor = (tracks: ClipTrack[], adapter: object, startTime = 0, duration = 10) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    warnMidiLeftOut(prepareExportMidi(tracks, adapter), tracks, { startTime, duration });
    return warn.mock.calls.map(([message]) => String(message));
  };

  it('names each track with notes once, however many clips it has', () => {
    const two = track('A', 'midi', [clip({ midiNotes: [NOTE] }), clip({ midiNotes: [NOTE] })]);
    const warnings = warningsFor([two, midi('B')], {});
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('"A"');
    expect(warnings[1]).toContain('"B"');
  });

  it('says nothing when nothing is missing', () => {
    expect(warningsFor([midi('A')], { prepareMidiRender: () => null })).toEqual([]);
    expect(warningsFor([midi('A', { midiNotes: [] })], {})).toEqual([]);
    expect(warningsFor([track('A', 'audio', [clip()])], {})).toEqual([]);
    // The clip is heard from 1 to 3 s.
    expect(warningsFor([midi('A')], {}, 3, 1)).toEqual([]);
    expect(warningsFor([midi('A')], {}, 0, 1)).toEqual([]);
    expect(warningsFor([midi('A')], {}, 2.9, 1)).toHaveLength(1);
  });
});

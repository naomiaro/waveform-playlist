import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import { appendTrackElement } from './helpers/editor-harness';
import { sampleClip } from './helpers/samples';

/** A track as it is played (loaded clips, current mix), read from the arrangement (#848). */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const played = (editor: any, id: string) => editor._loadedTracks().find((t: any) => t.id === id);

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  // Register daw-piano-roll up front: happy-dom 20's CustomElementReactionStack
  // upgrades cloned elements only if the class is defined before template cloning.
  // Late registration (inside a test) leaves the editor's cloned <daw-piano-roll>
  // un-upgraded, so Lit's connectedCallback runs without createRenderRoot.
  await import('../elements/daw-piano-roll');
});

let fetchSpy: ReturnType<typeof vi.fn>;

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  fetchSpy = vi.fn().mockRejectedValue(new Error('fetch should not have been called'));
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** The `<daw-track>` element `editor.addTrack()` appended, from the id it resolved with. */
/** A <daw-track> the page declares (addTrack makes no element since #848). */
async function addTrackElement(editor: any, config: object): Promise<any> {
  return appendTrackElement(editor, config);
}

function makeMockAdapter() {
  // Minimal PlayoutAdapter stub — engine accepts but doesn't actually play.
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setTempo: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

describe('<daw-editor> MIDI loading', () => {
  it('does not fetch when a clip has midiNotes set', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeMockAdapter();
    document.body.appendChild(editor);

    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    track.setAttribute('name', 'Lead');

    const clip = document.createElement('daw-clip') as any;
    clip.midiNotes = [
      { midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 },
      { midi: 64, name: 'E4', time: 0.5, duration: 0.5, velocity: 0.7 },
    ];
    track.appendChild(clip);
    editor.appendChild(track);

    await new Promise<void>((resolve) => {
      editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
    });

    expect(fetchSpy).not.toHaveBeenCalled();
    document.body.removeChild(editor);
  });

  it('passes midiNotes through to engine.setTracks', async () => {
    const editor = document.createElement('daw-editor') as any;
    const adapter = makeMockAdapter();
    editor.adapter = adapter;
    document.body.appendChild(editor);

    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    const clip = document.createElement('daw-clip') as any;
    const notes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    clip.midiNotes = notes;
    track.appendChild(clip);
    editor.appendChild(track);

    await new Promise<void>((resolve) => {
      editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
    });

    const lastCall = adapter.setTracks.mock.lastCall;
    expect(lastCall).toBeDefined();
    const tracks = lastCall![0];
    expect(tracks).toHaveLength(1);
    expect(tracks[0].clips).toHaveLength(1);
    expect(tracks[0].clips[0].midiNotes).toEqual(notes);
    expect(tracks[0].clips[0].audioBuffer).toBeUndefined();
    document.body.removeChild(editor);
  });

  it('mounts <daw-piano-roll> when track.renderMode === "piano-roll"', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeMockAdapter();
    document.body.appendChild(editor);

    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    const clip = document.createElement('daw-clip') as any;
    clip.midiNotes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    track.appendChild(clip);
    editor.appendChild(track);

    await new Promise<void>((resolve) => {
      editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
    });
    await editor.updateComplete;

    const pianoRoll = editor.shadowRoot.querySelector('daw-piano-roll');
    const waveform = editor.shadowRoot.querySelector('daw-waveform');
    expect(pianoRoll).toBeTruthy();
    expect(waveform).toBeFalsy();
    document.body.removeChild(editor);
  });

  it('registers a placeholder clip (no notes, no duration) so late arrivals can find it', async () => {
    const editor = document.createElement('daw-editor') as any;
    const adapter = makeMockAdapter();
    editor.adapter = adapter;
    document.body.appendChild(editor);

    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    // Clip with neither midiNotes nor duration — pure placeholder
    const clip = document.createElement('daw-clip') as any;
    track.appendChild(clip);
    editor.appendChild(track);

    await new Promise<void>((resolve) => {
      editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
    });

    const lastCall = adapter.setTracks.mock.lastCall;
    const engineClip = lastCall![0][0].clips[0];
    // Discriminator: must be != null (and specifically [] in this case)
    expect(engineClip.midiNotes).toEqual([]);
    expect(engineClip.midiNotes).not.toBeUndefined();
    // 1-second placeholder span at 48000 Hz
    expect(engineClip.sourceDuration).toBe(1);
    // No audio buffer
    expect(engineClip.audioBuffer).toBeUndefined();
    document.body.removeChild(editor);
  });

  it('a MIDI clip keeps its seconds whatever rate the adapter runs at (#913)', async () => {
    const editor = document.createElement('daw-editor') as any;
    const adapter = makeMockAdapter();
    (adapter.audioContext as { sampleRate: number }).sampleRate = 44100;
    editor.adapter = adapter;
    document.body.appendChild(editor);

    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    const clip = document.createElement('daw-clip') as any;
    clip.midiNotes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    // Neither time is a whole sample at 44100.
    clip.setAttribute('start', '1.000011');
    clip.setAttribute('duration', '0.500077');
    track.appendChild(clip);
    editor.appendChild(track);
    await new Promise<void>((resolve) => {
      editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
    });

    const held = () => editor._arrangement.getTracks()[0].clips[0];
    expect(held()).toMatchObject({ start: 1.000011, duration: 0.500077, offset: 0 });
    expect(held()).not.toHaveProperty('sampleRate');
    expect(editor.tracks[0].clips[0]).toMatchObject({ start: 1.000011, duration: 0.500077 });

    // A change from the element is stored as declared too.
    clip.setAttribute('start', '1.5');
    await editor.updateComplete;
    await new Promise((r) => setTimeout(r, 0));
    expect(held().start).toBe(1.5);
    expect(held().duration).toBe(0.500077);
    document.body.removeChild(editor);
  });

  it('addTrack({ midi }) creates a MIDI track with one MIDI clip', async () => {
    const editor = document.createElement('daw-editor') as any;
    const adapter = makeMockAdapter();
    editor.adapter = adapter;
    document.body.appendChild(editor);

    const notes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    const track = await addTrackElement(editor, {
      name: 'Lead',
      midi: { notes, channel: 0, program: 24 },
    });

    expect(track.getAttribute('kind')).toBe('midi');
    expect(track.getAttribute('render-mode')).toBeNull();
    expect(editor.tracks[0]).toMatchObject({ kind: 'midi', renderMode: 'waveform' });
    expect(adapter.setTracks.mock.lastCall![0][0].kind).toBe('midi');
    expect(track.name).toBe('Lead');
    const clipEls = track.querySelectorAll('daw-clip');
    expect(clipEls.length).toBe(1);
    expect(clipEls[0].midiNotes).toEqual(notes);
    expect(clipEls[0].midiChannel).toBe(0);
    expect(clipEls[0].midiProgram).toBe(24);
    document.body.removeChild(editor);
  });

  it('updates engine clip when midiNotes is assigned after track-ready', async () => {
    const editor = document.createElement('daw-editor') as any;
    const adapter = makeMockAdapter();
    editor.adapter = adapter;
    document.body.appendChild(editor);

    const track = document.createElement('daw-track') as any;
    track.setAttribute('kind', 'midi');
    const clip = document.createElement('daw-clip') as any;
    clip.duration = 4; // placeholder span — notes not yet set
    track.appendChild(clip);
    editor.appendChild(track);

    await new Promise<void>((resolve) => {
      editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
    });
    // Engine always takes the incremental path — updateTrack is a required mock field.
    const updateTrackCallsBefore = adapter.updateTrack.mock.calls.length;

    // Now assign notes
    const notes = [
      { midi: 60, name: 'C4', time: 0, duration: 1, velocity: 0.8 },
      { midi: 64, name: 'E4', time: 1, duration: 1, velocity: 0.6 },
    ];
    clip.midiNotes = notes;
    await clip.updateComplete;
    // _applyClipUpdate is sync after the event; allow microtasks
    await new Promise((r) => setTimeout(r, 0));

    const updateTrackCallsAfter = adapter.updateTrack.mock.calls.length;
    expect(updateTrackCallsAfter).toBeGreaterThan(updateTrackCallsBefore);

    const lastUpdateTrack = adapter.updateTrack.mock.lastCall;
    expect(lastUpdateTrack).toBeDefined();
    const updatedClip = lastUpdateTrack![1].clips[0];
    expect(updatedClip).toBeDefined();
    expect(updatedClip!.midiNotes).toEqual(notes);
    expect(updatedClip!.audioBuffer).toBeUndefined();
    document.body.removeChild(editor);
  });

  it('refuses notes on a clip of an audio track: the clip and its caches stay as they were (#756)', async () => {
    const editor = document.createElement('daw-editor') as any;
    const adapter = makeMockAdapter();
    editor.adapter = adapter;
    document.body.appendChild(editor);

    const trackId = 'track-1';
    const clipId = 'clip-1';
    const fakeBuffer = {
      length: 48000,
      sampleRate: 48000,
      numberOfChannels: 1,
    } as AudioBuffer;

    // Manually populate audio caches as if an audio clip had previously loaded
    editor._clipBuffers = new Map(editor._clipBuffers).set(clipId, fakeBuffer);
    editor._clipOffsets.set(clipId, { offsetSamples: 0, durationSamples: 48000 });
    editor._peaksData = new Map(editor._peaksData).set(clipId, {
      data: [new Int16Array(0)],
      length: 0,
      bits: 16,
    });

    // The audio clip in the arrangement, so _applyClipUpdate finds it (#848)
    editor._arrangement.addTrack({
      id: trackId,
      kind: 'audio',
      name: 'Test',
      volume: 1,
      pan: 0,
      muted: false,
      soloed: false,
      clips: [
        {
          id: clipId,
          audioBuffer: fakeBuffer,
          start: 0,
          duration: 1,
          offset: 0,
          sourceDuration: 1,
          gain: 1,
        },
      ],
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const errors: any[] = [];
    editor.addEventListener('daw-clip-error', (e: CustomEvent) => errors.push(e.detail));

    // Simulate a DawClipElement with midiNotes set (audio→MIDI transition)
    const fakeClipEl = {
      midiNotes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }],
      midiChannel: null,
      midiProgram: null,
      start: 0,
      duration: 0.5,
      offset: 0,
      gain: 1,
      name: 'X',
    };

    editor._applyClipUpdate(trackId, clipId, fakeClipEl);

    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ trackId, clipId });
    expect(String(errors[0].error.message)).toMatch(/MIDI clip.*audio track "Test".*kind="midi"/);
    // Nothing changed: still the audio clip, with its caches.
    const clipAfter = played(editor, trackId).clips[0];
    expect(clipAfter.audioBuffer).toBe(fakeBuffer);
    expect(clipAfter.midiNotes).toBeUndefined();
    expect(editor._clipBuffers.has(clipId)).toBe(true);
    expect(editor._clipOffsets.has(clipId)).toBe(true);
    expect(editor._peaksData.has(clipId)).toBe(true);
    expect(adapter.updateTrack).not.toHaveBeenCalled();

    document.body.removeChild(editor);
  });

  it('updateTrack({ renderMode }) changes how the track is drawn, not its attribute (#848)', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeMockAdapter();
    document.body.appendChild(editor);

    const track = await addTrackElement(editor, { name: 'Test' });
    expect(track.getAttribute('render-mode')).toBeNull();

    editor.updateTrack(track.trackId, { renderMode: 'spectrogram' });
    await track.updateComplete;
    expect(track.getAttribute('render-mode')).toBeNull();
    expect(editor.tracks[0].renderMode).toBe('spectrogram');
    document.body.removeChild(editor);
  });

  it('updateTrack({ midi }) is silently ignored — does not create or modify clips', async () => {
    const editor = document.createElement('daw-editor') as any;
    editor.adapter = makeMockAdapter();
    document.body.appendChild(editor);

    const track = await addTrackElement(editor, { name: 'Audio Track' }); // no midi
    const clipsBefore = track.querySelectorAll('daw-clip').length;

    // updateTrack with midi field — should be silently ignored per JSDoc contract
    editor.updateTrack(track.trackId, {
      midi: { notes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }] },
    });
    await track.updateComplete;

    const clipsAfter = track.querySelectorAll('daw-clip').length;
    expect(clipsAfter).toBe(clipsBefore);
    expect(track.getAttribute('render-mode')).toBeNull(); // not flipped to piano-roll
    document.body.removeChild(editor);
  });

  it('does not emit "no AudioBuffer" warning for MIDI tracks during statechange', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeMockAdapter();
      document.body.appendChild(editor);

      await editor.addTrack({
        name: 'MIDI',
        midi: {
          notes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }],
        },
      });

      // Trigger a tracksVersion bump by calling _applyClipUpdate path via property change
      // Simplest: re-emit statechange manually if engine exists, or do a no-op update.
      // Use updateClip on the auto-created MIDI clip:
      const trackEl = editor.querySelector('daw-track');
      const clipEl = trackEl?.querySelector('daw-clip');
      if (clipEl) {
        clipEl.midiNotes = [{ midi: 62, name: 'D4', time: 0, duration: 0.5, velocity: 0.8 }];
        await clipEl.updateComplete;
        await new Promise((r) => setTimeout(r, 0));
      }

      const warnCalls = warnSpy.mock.calls
        .map((c) => String(c[0]))
        .filter((s) => s.includes('no AudioBuffer'));
      expect(warnCalls).toEqual([]);
      document.body.removeChild(editor);
    } finally {
      warnSpy.mockRestore();
    }
  });

  describe('isMidiClip', () => {
    it('returns false for unknown trackId', () => {
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeMockAdapter();
      document.body.appendChild(editor);
      expect(editor.isMidiClip('missing-track', 'any-clip')).toBe(false);
      document.body.removeChild(editor);
    });

    it('returns false for known track but unknown clipId', async () => {
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeMockAdapter();
      document.body.appendChild(editor);
      const track = await addTrackElement(editor, {
        name: 'M',
        midi: { notes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }] },
      });
      expect(editor.isMidiClip(track.trackId, 'missing-clip')).toBe(false);
      document.body.removeChild(editor);
    });

    it('returns true for an empty-array placeholder MIDI clip', async () => {
      // Critical: empty array != undefined, must still register as MIDI
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeMockAdapter();
      document.body.appendChild(editor);
      const trackEl = document.createElement('daw-track') as any;
      trackEl.setAttribute('kind', 'midi');
      const clipEl = document.createElement('daw-clip') as any;
      clipEl.duration = 4; // placeholder span
      trackEl.appendChild(clipEl);
      editor.appendChild(trackEl);
      await new Promise<void>((resolve) => {
        editor.addEventListener('daw-track-ready', () => resolve(), { once: true });
      });
      expect(editor.isMidiClip(trackEl.trackId, clipEl.clipId)).toBe(true);
      document.body.removeChild(editor);
    });

    it('returns true for a clip with non-empty midiNotes', async () => {
      const editor = document.createElement('daw-editor') as any;
      editor.adapter = makeMockAdapter();
      document.body.appendChild(editor);
      const track = await addTrackElement(editor, {
        name: 'M',
        midi: { notes: [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }] },
      });
      const clipEl = track.querySelector('daw-clip');
      expect(editor.isMidiClip(track.trackId, clipEl.clipId)).toBe(true);
      document.body.removeChild(editor);
    });
  });
});

describe('splitAtPlayhead on a MIDI clip (#838)', () => {
  const notes: import('@waveform-playlist/core').MidiNoteData[] = [
    { midi: 60, name: 'C4', time: 0.5, duration: 1, velocity: 0.8 },
  ];

  async function engineWithMidiTrack() {
    const { EditorEngine, createArrangement } = await import('@waveform-playlist/engine');
    const { createTrack } = await import('@waveform-playlist/core');
    const arrangement = createArrangement();
    const engine = new EditorEngine({ sampleRate: 48000, arrangement });
    const clip = {
      ...sampleClip({
        startSample: 0,
        durationSamples: 96000,
        offsetSamples: 0,
        sampleRate: 48000,
        sourceDurationSamples: 96000,
        midiNotes: notes,
        midiChannel: 3,
        midiProgram: 5,
      }),
      id: 'c1',
    };
    engine.setTracks([{ ...createTrack({ name: 'Keys', kind: 'midi', clips: [clip] }), id: 't1' }]);
    return { engine, arrangement };
  }

  it('splits the clip; both halves keep the notes, channel and program', async () => {
    const { splitAtPlayhead } = await import('../interactions/split-handler');
    const { engine, arrangement } = await engineWithMidiTrack();
    const events: CustomEvent[] = [];
    const result = splitAtPlayhead({
      selectedTrackId: 't1',
      currentTime: 1.0,
      isPlaying: false,
      engine,
      arrangement,
      dispatchEvent: (event: Event) => {
        events.push(event as CustomEvent);
        return true;
      },
      reportAdapterError: vi.fn(),
      stop: vi.fn(),
      play: vi.fn(),
    });

    expect(result).toBe(true);
    const clips = engine.getState().tracks[0].clips;
    expect(clips.map((c) => [c.start, c.offset, c.duration])).toEqual([
      [0, 0, 1],
      [1, 1, 1],
    ]);
    expect(clips.map((c) => [c.midiNotes, c.midiChannel, c.midiProgram])).toEqual([
      [notes, 3, 5],
      [notes, 3, 5],
    ]);
    expect(events.map((e) => [e.type, e.detail.originalClipId, e.detail.leftClipId])).toEqual([
      ['daw-clip-split', 'c1', 'c1'],
    ]);
    expect(events[0].detail.rightClipId).toBe(clips[1].id);
    engine.dispose();
  });

  it('while playing: stops, splits, and plays again from the playhead', async () => {
    const { splitAtPlayhead } = await import('../interactions/split-handler');
    const { engine, arrangement } = await engineWithMidiTrack();
    const calls: string[] = [];
    const result = splitAtPlayhead({
      selectedTrackId: 't1',
      currentTime: 1.0,
      isPlaying: true,
      engine,
      arrangement,
      dispatchEvent: () => true,
      reportAdapterError: vi.fn(),
      stop: () => calls.push('stop'),
      play: (time?: number) =>
        calls.push(`play ${time} with ${engine.getState().tracks[0].clips.length} clips`),
    });
    expect(result).toBe(true);
    expect(calls).toEqual(['stop', 'play 1 with 2 clips']);
    engine.dispose();
  });
});

// The effects chains of the tracks stay connected whatever an app answers a
// change of its arrangement with: the editor connects them again after the
// adapter has built its tracks for that change, not before.
import { describe, it, expect, beforeAll, beforeEach, afterEach, vi } from 'vitest';
import type { Mock } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import type { TakePhase } from '@waveform-playlist/engine';
import type { ArrangementTrack, PlayoutTrack } from '@waveform-playlist/core';
import { audioTrack, createTrack, createValueSource } from '@waveform-playlist/core';
import { makeAudioBuffer, makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;
type Arrangement = ReturnType<typeof createArrangement>;

const plain = (id: string): ArrangementTrack => ({
  ...createTrack({ name: id, kind: 'midi' as const, clips: [] }),
  id,
});

const withClip = (id: string): ArrangementTrack => ({
  ...audioTrack({ name: id, audioBuffer: makeAudioBuffer(2, 48000) }),
  id,
});

/**
 * An adapter with effects hooks that forgets them where the real ones do: with
 * every track built again. `likeTone`: it builds no track without clips, and
 * throws when one it did not build is connected. `connected()` lists the tracks
 * whose chain is in the signal now.
 */
function effectsAdapter({ likeTone = false, onlySetTracks = false } = {}) {
  const adapter = makeFakeAdapter().adapter as ReturnType<typeof makeFakeAdapter>['adapter'] &
    Record<'setTracks' | 'addTrack' | 'removeTrack' | 'updateTrack', Mock>;
  let built = new Map<string, { chain: unknown }>();
  const build = ({ id, clips }: PlayoutTrack) => {
    if (likeTone && clips.length === 0) built.delete(id);
    else built.set(id, { chain: null });
  };
  adapter.setTracks.mockImplementation((tracks: readonly PlayoutTrack[]) => {
    built = new Map();
    tracks.forEach(build);
  });
  adapter.addTrack.mockImplementation(build);
  adapter.removeTrack.mockImplementation((id: string) => void built.delete(id));
  if (likeTone) {
    adapter.updateTrack.mockImplementation((_id: string, track: PlayoutTrack) => build(track));
  }
  if (onlySetTracks) {
    Object.assign(adapter, { addTrack: undefined, removeTrack: undefined, updateTrack: undefined });
  }
  const connectTrackEffects = vi.fn((id: string, input: unknown) => {
    const track = built.get(id);
    if (track) track.chain = input;
    else if (likeTone) throw new Error('unknown track ' + id);
  });
  const node = () => ({ gain: { value: 1 }, connect: vi.fn(), disconnect: vi.fn() });
  Object.assign(adapter.audioContext, { createGain: node, destination: node() });
  Object.assign(adapter, {
    transport: {
      connectTrackEffects,
      disconnectTrackEffects: vi.fn(),
      connectMasterOutput: vi.fn(),
      disconnectMasterOutput: vi.fn(),
      masterOutputNode: node(),
    },
  });
  const connected = () => [...built].filter(([, { chain }]) => chain !== null).map(([id]) => id);
  return { adapter, connected, connectTrackEffects };
}

/** The warnings about effects that are not connected (there is no Worker here, which warns too). */
function effectsWarnings() {
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
  return () => warn.mock.calls.map(String).filter((text) => text.includes('are not connected'));
}

async function editorOf(
  arrangement: Arrangement,
  {
    effectsOn = ['a'],
    ...options
  }: {
    effectsOn?: string[];
    likeTone?: boolean;
    onlySetTracks?: boolean;
  } = {}
) {
  const made = effectsAdapter(options);
  const editor: Editor = await mountEditor({ adapter: made.adapter });
  editor.arrangement = arrangement;
  await tick();
  for (const id of effectsOn) editor.addTrackEffect(id, 'native-gain');
  expect(made.connected()).toEqual(effectsOn);
  return { editor, ...made };
}

describe('an app that answers a change of the tracks with another one', () => {
  // It subscribed before the editor did, so its answer is in the arrangement
  // while the editor hears the change, and reaches the adapter after that.
  // An adapter with setTracks alone: every change builds every track again.
  async function answering(answer: (arrangement: Arrangement, editor: Editor) => void) {
    const arrangement = createArrangement({ tracks: ['a', 'b', 'c'].map(plain) });
    let armed = false;
    let editor: Editor = null;
    arrangement.subscribe(() => {
      if (!armed) return;
      armed = false;
      answer(arrangement, editor);
    });
    const made = await editorOf(arrangement, { onlySetTracks: true });
    editor = made.editor;
    return { ...made, arrangement, arm: () => void (armed = true) };
  }
  const again = (arrangement: Arrangement) =>
    arrangement.setTracks([...arrangement.getTracks(), plain('y')]);

  it.each<[string, (arrangement: Arrangement, editor: Editor) => void]>([
    ['nothing else', () => {}],
    ['a choice of a track', (_arrangement, editor) => (editor.selectedTrackId = 'c')],
    ['a zoom', (_arrangement, editor) => editor.engine.zoomIn()],
    ['a seek', (_arrangement, editor) => editor.engine.seek(1)],
    ['a change of the volume', (arrangement) => arrangement.setTrackVolume('a', 0.5)],
    ['another change of the tracks', (arrangement) => arrangement.addTrack(plain('z'))],
  ])('setTracks() and %s', async (_name, more) => {
    const { arrangement, arm, connected, adapter } = await answering((own, editor) => {
      again(own);
      more(own, editor);
    });
    arm();
    adapter.setTracks.mockClear();
    arrangement.addTrack(plain('d'));
    expect(adapter.setTracks).toHaveBeenCalled();
    expect(connected()).toEqual(['a']);
  });

  it.each<[string, (arrangement: Arrangement) => void]>([
    ['addTrack', (arrangement) => arrangement.addTrack(plain('d'))],
    ['removeTrack', (arrangement) => arrangement.removeTrack('c')],
    ['updateTrack', (arrangement) => arrangement.updateTrack('c', { ...plain('c'), name: 'C' })],
    ['setTracks', (arrangement) => arrangement.setTracks([plain('a'), plain('x')])],
    ['reorderTrack', (arrangement) => arrangement.reorderTrack('c', 0)],
  ])('%s, and the answer brings the selected track back', async (_name, change) => {
    const { editor, arrangement, arm, connected } = await answering((own) =>
      own.setTracks([...own.getTracks(), plain('b')])
    );
    editor.selectedTrackId = 'b';
    arrangement.setTracks([plain('a'), plain('c')]);
    arm();
    change(arrangement);
    expect(connected()).toEqual(['a']);
    expect(editor.engine.getState().selectedTrackId).toBe('b');
  });

  it('removeTrack, and the answer drops the selected track', async () => {
    const { editor, arrangement, arm, connected } = await answering((own) =>
      own.setTracks([plain('a')])
    );
    editor.selectedTrackId = 'b';
    arm();
    arrangement.removeTrack('c');
    expect(connected()).toEqual(['a']);
    expect(editor.engine.getState().selectedTrackId).toBeNull();
  });
});

describe('the effects chains are connected again', () => {
  const tracks = () => ['a', 'b'].map(plain);

  // An adapter with setTracks alone builds every track again for each of these.
  it.each<[string, (arrangement: Arrangement, editor: Editor) => void]>([
    ['set', (arrangement) => arrangement.setTracks([...tracks(), plain('c')])],
    ['add', (arrangement) => arrangement.addTrack(plain('c'))],
    ['remove', (arrangement) => arrangement.removeTrack('b')],
    ['update', (arrangement) => arrangement.updateTrack('b', plain('c'))],
    [
      'restore',
      (arrangement) => {
        arrangement.removeTrack('b');
        arrangement.undo();
      },
    ],
    ['load', (arrangement) => arrangement.addTrack(audioTrack({ name: 'L', src: 'l.wav' }))],
    ['recompute', (_arrangement, editor) => editor.engine.setTempo(90)],
  ])('after a change of the type %s', async (type, change) => {
    const arrangement = createArrangement({
      tracks: tracks(),
      loadSource: async () => makeAudioBuffer(2, 48000),
    });
    const { editor, adapter, connected } = await editorOf(arrangement, { onlySetTracks: true });
    const calls: number[] = [];
    arrangement.subscribe((info) => {
      if (info.type === type) calls.push(adapter.setTracks.mock.calls.length);
    });
    adapter.setTracks.mockClear();
    change(arrangement, editor);
    await tick(3);
    expect(calls).toEqual([adapter.setTracks.mock.calls.length]);
    expect(calls[0]).toBeGreaterThan(0);
    expect(connected()).toEqual(['a']);
  });

  it('after a change on which the adapter threw once its tracks were built (#1254)', async () => {
    const arrangement = createArrangement({ tracks: tracks() });
    const { adapter, connected } = await editorOf(arrangement, { onlySetTracks: true });
    const build = adapter.setTracks.getMockImplementation()!;
    adapter.setTracks.mockImplementationOnce((given: readonly PlayoutTrack[]) => {
      build(given);
      throw new Error('adapter');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => arrangement.setTracks([...tracks(), plain('c')])).toThrow('adapter');
    expect(connected()).toEqual(['a']);
  });

  it('once, when the arrangement played is swapped for one with a track of that id', async () => {
    const unconnected = effectsWarnings();
    const { editor, connected, connectTrackEffects } = await editorOf(
      createArrangement({ tracks: [withClip('a'), withClip('b')] }),
      { likeTone: true }
    );
    connectTrackEffects.mockClear();
    // A clip without ticks: the engine's attach counts them, which is a change
    // of the tracks before the adapter was sent any.
    editor.arrangement = createArrangement({ tracks: [withClip('a'), withClip('z')] });
    expect(connected()).toEqual(['a']);
    expect(connectTrackEffects).toHaveBeenCalledTimes(1);
    expect(unconnected()).toEqual([]);
  });

  it('on the other tracks when the one of a swapped arrangement has no clips', async () => {
    const unconnected = effectsWarnings();
    const { editor, connected } = await editorOf(
      createArrangement({ tracks: [withClip('a'), withClip('b')] }),
      { effectsOn: ['a', 'b'], likeTone: true }
    );
    const onError = vi.fn();
    editor.addEventListener('daw-error', onError);
    editor.arrangement = createArrangement({ tracks: [plain('a'), withClip('b')] });
    expect(onError).not.toHaveBeenCalled();
    expect(connected()).toEqual(['b']);
    expect(unconnected()).toHaveLength(1);
  });

  it('on every other track while one has no clips, with one warning each time it has none', async () => {
    const unconnected = effectsWarnings();
    const arrangement = createArrangement({ tracks: [withClip('a'), withClip('b')] });
    const { editor, connected } = await editorOf(arrangement, {
      effectsOn: ['a', 'b'],
      likeTone: true,
    });
    arrangement.updateTrack('a', plain('a'));
    arrangement.setTracks([...arrangement.getTracks(), plain('c')]);
    arrangement.setTracks([...arrangement.getTracks(), plain('d')]);
    expect(connected()).toEqual(['b']);
    expect(unconnected()).toHaveLength(1);
    expect(unconnected()[0]).toContain('track "a"');
    arrangement.updateTrack('a', withClip('a'));
    expect(connected().sort()).toEqual(['a', 'b']);
    arrangement.updateTrack('a', plain('a'));
    expect(unconnected()).toHaveLength(2);
    // Another track with this id, and a chain of its own.
    editor.removeTrack('a');
    arrangement.addTrack(withClip('a'));
    editor.addTrackEffect('a', 'native-gain');
    arrangement.updateTrack('a', plain('a'));
    expect(unconnected()).toHaveLength(3);
  });

  it('with a warning for each reason a track has in turn', async () => {
    const unconnected = effectsWarnings();
    const arrangement = createArrangement({ tracks: [withClip('a'), withClip('b')] });
    const { connectTrackEffects } = await editorOf(arrangement, { likeTone: true });
    arrangement.updateTrack('a', plain('a'));
    connectTrackEffects.mockImplementation(() => {
      throw new Error('not for MIDI tracks');
    });
    arrangement.addTrack(withClip('c'));
    arrangement.addTrack(withClip('d'));
    expect(unconnected()).toHaveLength(2);
    expect(unconnected()[0]).toContain('unknown track a');
    expect(unconnected()[1]).toContain('not for MIDI tracks');
  });

  it.each([false, true])(
    'when an Undo brings the track back, with nothing said while it is gone (like Tone: %s)',
    async (likeTone) => {
      const unconnected = effectsWarnings();
      const arrangement = createArrangement({ tracks: [withClip('a'), withClip('b')] });
      const { connected, connectTrackEffects } = await editorOf(arrangement, { likeTone });
      connectTrackEffects.mockClear();
      arrangement.removeTrack('a');
      arrangement.addTrack(withClip('c'));
      arrangement.removeTrack('b');
      expect(connectTrackEffects).not.toHaveBeenCalled();
      expect(unconnected()).toEqual([]);
      arrangement.undo();
      arrangement.undo();
      arrangement.undo();
      expect(connected()).toEqual(['a']);
    }
  );

  it('when an Undo brings a track back beside one with effects, which is not built again', async () => {
    const arrangement = createArrangement({ tracks: [withClip('a'), withClip('b')] });
    const { adapter, connected } = await editorOf(arrangement, { effectsOn: ['a', 'b'] });
    arrangement.removeTrack('a');
    const calls = [adapter.setTracks, adapter.updateTrack, adapter.addTrack];
    calls.forEach((call) => call.mockClear());
    arrangement.undo();
    expect(calls.map((call) => call.mock.calls.length)).toEqual([0, 0, 1]);
    expect(connected().sort()).toEqual(['a', 'b']);
  });

  it('not for a change that builds no track of the adapter again', async () => {
    const arrangement = createArrangement({ tracks: tracks() });
    const { connectTrackEffects } = await editorOf(arrangement);
    connectTrackEffects.mockClear();
    arrangement.setTrackVolume('a', 0.5);
    arrangement.setTrackPanLaw('a', 'stereo');
    arrangement.undo();
    arrangement.reorderTrack('b', 0);
    arrangement.clearHistory();
    const { source: phase } = createValueSource<TakePhase>('recording');
    arrangement.addTake({ trackId: 'a', phase, captureStart: () => null, stop: async () => {} })();
    expect(connectTrackEffects).not.toHaveBeenCalled();
  });
});

describe('a track with effects that is removed', () => {
  async function connectedEditor() {
    const arrangement = createArrangement({ tracks: [withClip('a'), withClip('b')] });
    const made = await editorOf(arrangement);
    // What goes in no longer comes out once the chain is taken apart.
    const input = made.connectTrackEffects.mock.calls.slice(-1)[0][1] as { disconnect: Mock };
    input.disconnect.mockClear();
    const { disconnectTrackEffects } = (made.adapter as Editor).transport;
    return { ...made, arrangement, input, disconnectTrackEffects };
  }

  it('leaves the adapter before they are taken apart, or it is heard without them', async () => {
    const { editor, adapter, input, disconnectTrackEffects } = await connectedEditor();
    editor.removeTrack('a');
    const [removed] = adapter.removeTrack.mock.invocationCallOrder;
    expect(removed).toBeLessThan(input.disconnect.mock.invocationCallOrder[0]);
    expect(editor.trackEffects('a')).toEqual([]);
    expect(disconnectTrackEffects).not.toHaveBeenCalled();
  });

  it('takes them apart also when the removal throws', async () => {
    const { editor, arrangement, input, disconnectTrackEffects } = await connectedEditor();
    vi.spyOn(arrangement, 'removeTrack').mockImplementation(() => {
      throw new Error('refused');
    });
    expect(() => editor.removeTrack('a')).toThrow('refused');
    expect(editor.trackEffects('a')).toEqual([]);
    expect(disconnectTrackEffects).toHaveBeenCalledWith('a');
    expect(input.disconnect).toHaveBeenCalled();
  });

  it('and brought back by a listener of the removal: it plays without them', async () => {
    const { editor, arrangement, connected, input, disconnectTrackEffects } =
      await connectedEditor();
    const stop = arrangement.subscribe(() => {
      stop();
      arrangement.undo();
    });
    editor.removeTrack('a');
    expect(arrangement.getTracks()).toHaveLength(2);
    expect(connected()).toEqual([]);
    expect(disconnectTrackEffects).toHaveBeenCalledWith('a');
    expect(input.disconnect).toHaveBeenCalled();
  });

  it('and brought back by a listener that gives it others: it keeps those', async () => {
    const { editor, arrangement, connected, input, disconnectTrackEffects } =
      await connectedEditor();
    const stop = arrangement.subscribe(() => {
      stop();
      arrangement.undo();
      editor.addTrackEffect('a', 'native-gain');
    });
    editor.removeTrack('a');
    expect(connected()).toEqual(['a']);
    expect(disconnectTrackEffects).not.toHaveBeenCalled();
    expect(input.disconnect).toHaveBeenCalled();
  });
});

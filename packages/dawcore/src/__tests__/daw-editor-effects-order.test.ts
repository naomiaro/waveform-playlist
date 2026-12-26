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

/**
 * An adapter with effects hooks that forgets them where the real ones do: with
 * every track built again. `connected()` lists the tracks whose chain is in
 * the signal now.
 */
function effectsAdapter({ throwsOnUnknown = false, onlySetTracks = false } = {}) {
  const adapter = makeFakeAdapter().adapter as ReturnType<typeof makeFakeAdapter>['adapter'] &
    Record<'setTracks' | 'addTrack' | 'removeTrack', Mock>;
  let built = new Map<string, { chain: unknown }>();
  const build = (id: string) => built.set(id, { chain: null });
  adapter.setTracks.mockImplementation((tracks: readonly PlayoutTrack[]) => {
    built = new Map();
    for (const { id } of tracks) build(id);
  });
  adapter.addTrack.mockImplementation((track: PlayoutTrack) => void build(track.id));
  adapter.removeTrack.mockImplementation((id: string) => void built.delete(id));
  if (onlySetTracks) {
    Object.assign(adapter, { addTrack: undefined, removeTrack: undefined, updateTrack: undefined });
  }
  const connectTrackEffects = vi.fn((id: string, input: unknown) => {
    const track = built.get(id);
    if (track) track.chain = input;
    else if (throwsOnUnknown) throw new Error('unknown track ' + id);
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

async function editorOf(
  arrangement: Arrangement,
  {
    effectsOn = ['a'],
    ...options
  }: {
    effectsOn?: string[];
    throwsOnUnknown?: boolean;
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
  async function answering(answer: (arrangement: Arrangement, editor: Editor) => void) {
    const arrangement = createArrangement({ tracks: ['a', 'b', 'c'].map(plain) });
    let armed = false;
    let editor: Editor = null;
    arrangement.subscribe(() => {
      if (!armed) return;
      armed = false;
      answer(arrangement, editor);
    });
    const made = await editorOf(arrangement);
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
    const { adapter, connected } = await editorOf(arrangement);
    const build = adapter.setTracks.getMockImplementation()!;
    adapter.setTracks.mockImplementationOnce((given: readonly PlayoutTrack[]) => {
      build(given);
      throw new Error('adapter');
    });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(() => arrangement.setTracks([...tracks(), plain('c')])).toThrow('adapter');
    expect(connected()).toEqual(['a']);
  });

  it('when the arrangement played is swapped for one with a track of that id', async () => {
    const { editor, connected, adapter } = await editorOf(createArrangement({ tracks: tracks() }));
    adapter.setTracks.mockClear();
    editor.arrangement = createArrangement({ tracks: [plain('a'), plain('z')] });
    expect(adapter.setTracks).toHaveBeenCalled();
    expect(connected()).toEqual(['a']);
  });

  it('on every other track when one is not in the adapter', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = createArrangement({ tracks: tracks() });
    const { connected } = await editorOf(arrangement, {
      effectsOn: ['a', 'b'],
      throwsOnUnknown: true,
    });
    arrangement.setTracks([plain('b')]);
    expect(connected()).toEqual(['b']);
    expect(String(warn.mock.calls[0])).toContain('unknown track a');
    arrangement.setTracks(tracks());
    expect(connected()).toEqual(['a', 'b']);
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
    arrangement.addTake({ trackId: 'a', phase, stop: async () => {} })();
    expect(connectTrackEffects).not.toHaveBeenCalled();
  });
});

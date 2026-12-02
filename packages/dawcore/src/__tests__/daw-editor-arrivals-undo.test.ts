// #994: what the page adds is not an undo step, what the page removes is gone
// for good, and what the user does through the editor is: a drop (or one
// loadFiles() call) is ONE step for all its files, editor.removeTrack() /
// removeClip() are one step each.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import {
  makeAudioFile,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import type { FakeAdapter } from './helpers/editor-harness';

vi.mock('../workers/waveformDataUtils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../workers/waveformDataUtils')>();
  return {
    ...actual,
    extractPeaks: vi.fn(() => ({ data: [new Int16Array(4)], length: 4, bits: 16 })),
  };
});

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  restoreFetch();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const MIDI_TRACK =
  '<daw-track name="Keys" kind="midi"><daw-clip duration="1"></daw-clip></daw-track>';

const TWO_CLIPS =
  '<daw-track name="A"><daw-clip src="/a.wav" duration="1"></daw-clip>' +
  '<daw-clip src="/b.wav" start="2" duration="1"></daw-clip></daw-track>';

function names(editor: any): string[] {
  return editor._arrangement.getTracks().map((t: { name: string }) => t.name);
}

function clipCount(editor: any): number {
  return editor._arrangement.getTracks()[0].clips.length;
}

async function mount(fake: FakeAdapter, html: string): Promise<any> {
  return mountEditor({ adapter: fake.adapter, html, before: (e) => stubPeakPipeline(e) });
}

describe('daw-editor: a drop is one undo step (#994)', () => {
  it('one Undo takes out every file of a drop; one Redo brings them all back', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    expect(editor._arrangement.canUndo).toBe(false);
    const files = [makeAudioFile('one.wav'), makeAudioFile('two.wav'), makeAudioFile('three.wav')];
    const result = await editor.loadFiles(files);
    expect(result.loaded).toHaveLength(3);
    expect(names(editor)).toEqual(['Keys', 'one', 'two', 'three']);

    editor._arrangement.undo();
    expect(names(editor)).toEqual(['Keys']);
    expect(editor._arrangement.canUndo).toBe(false);
    editor._arrangement.redo();
    expect(names(editor)).toEqual(['Keys', 'one', 'two', 'three']);
  });

  it('a file that cannot be loaded leaves the step for the others', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = makeFakeAdapter();
    fake.setDecoded('bad.wav', new Error('cannot decode'));
    const editor = await mount(fake, MIDI_TRACK);
    await editor.loadFiles([makeAudioFile('good.wav'), makeAudioFile('bad.wav')]);
    expect(names(editor)).toEqual(['Keys', 'good']);

    editor._arrangement.undo();
    expect(names(editor)).toEqual(['Keys']);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a drop whose files all fail leaves no step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fake = makeFakeAdapter();
    fake.setDecoded('bad1.wav', new Error('cannot decode'));
    fake.setDecoded('bad2.wav', new Error('cannot decode'));
    const editor = await mount(fake, MIDI_TRACK);
    await editor.loadFiles([makeAudioFile('bad1.wav'), makeAudioFile('bad2.wav')]);
    expect(names(editor)).toEqual(['Keys']);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('two drops are two steps', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    await editor.loadFiles([makeAudioFile('one.wav')]);
    await editor.loadFiles([makeAudioFile('two.wav')]);
    editor._arrangement.undo();
    expect(names(editor)).toEqual(['Keys', 'one']);
    editor._arrangement.undo();
    expect(names(editor)).toEqual(['Keys']);
  });
});

describe('daw-editor: what the page or its script adds is no undo step (#994)', () => {
  it('editor.addTrack() makes no step: an Undo of an earlier edit keeps it', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const keys = editor._arrangement.getTracks()[0].id;
    editor._arrangement.setTrackVolume(keys, 0.5);
    await editor.addTrack({ name: 'Added', kind: 'midi', midi: { notes: [] } });
    expect(names(editor)).toEqual(['Keys', 'Added']);

    editor._arrangement.undo();
    expect(editor._arrangement.getMixer().get(keys)?.volume).toBe(1);
    expect(names(editor)).toEqual(['Keys', 'Added']);
    expect(editor._arrangement.canUndo).toBe(false);
  });
});

describe('daw-editor: the options that ask for the other rule (#994)', () => {
  it('editor.addTrack(config, { undoable: true }) is one step (a user\'s "Add track")', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    await editor.addTrack({ name: 'Added', kind: 'midi', midi: { notes: [] } }, { undoable: true });
    expect(names(editor)).toEqual(['Keys', 'Added']);
    editor._arrangement.undo();
    expect(names(editor)).toEqual(['Keys']);
    editor._arrangement.redo();
    expect(names(editor)).toEqual(['Keys', 'Added']);
  });

  it('editor.addClip(…, { undoable: true }) is one step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const trackId = editor._arrangement.getTracks()[0].id;
    await editor.addClip(trackId, { src: '/c.wav', start: 4, duration: 1 }, { undoable: true });
    expect(clipCount(editor)).toBe(3);
    editor._arrangement.undo();
    expect(clipCount(editor)).toBe(2);
  });

  it('loadFiles(files, { undoable: false }) adds with no step (the page’s own content)', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    await editor.loadFiles([makeAudioFile('one.wav'), makeAudioFile('two.wav')], {
      undoable: false,
    });
    expect(names(editor)).toEqual(['Keys', 'one', 'two']);
    expect(editor._arrangement.canUndo).toBe(false);
  });
});

describe('daw-editor: the page removes for good, the editor as an edit (#994)', () => {
  it('the page removing a <daw-clip>: no step, no Undo brings it back', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    editor.querySelectorAll('daw-clip')[1].remove();
    await tick();
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('editor.removeClip() of a page <daw-clip>: removes the element, one step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const trackId = editor._arrangement.getTracks()[0].id;
    const clipEl = editor.querySelectorAll('daw-clip')[1];
    editor.removeClip(trackId, clipEl.clipId);
    await tick();
    expect(clipEl.isConnected).toBe(false);
    expect(clipCount(editor)).toBe(1);

    editor._arrangement.undo();
    expect(clipCount(editor)).toBe(2);
  });

  it('editor.removeTrack() of a page <daw-track>: removes the element, one step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const trackEl = editor.querySelector('daw-track');
    editor.removeTrack(trackEl.trackId);
    await tick();
    expect(trackEl.isConnected).toBe(false);
    expect(names(editor)).toEqual([]);

    editor._arrangement.undo();
    expect(names(editor)).toEqual(['Keys']);
  });

  it('the page removing a <daw-track>: no step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    editor.querySelector('daw-track').remove();
    await tick();
    expect(names(editor)).toEqual([]);
    expect(editor._arrangement.canUndo).toBe(false);
  });
});

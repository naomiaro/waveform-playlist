// #994: what the page adds is not an undo step, what the page removes is gone
// for good, and what the user does through the editor is: a drop (or one
// loadFiles() call) is ONE step for all its files, editor.removeTrack() /
// removeClip() are one step each.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { Mock } from 'vitest';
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
    cutPeaks: vi.fn(() => ({ data: [new Int16Array(4)], length: 4, bits: 16 })),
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
  '<daw-track name="Keys" kind="midi"><daw-midi-clip duration="1"></daw-midi-clip></daw-track>';

const TWO_CLIPS =
  '<daw-track name="A"><daw-audio-clip src="/a.wav" duration="1"></daw-audio-clip>' +
  '<daw-audio-clip src="/b.wav" start="2" duration="1"></daw-audio-clip></daw-track>';

/** What the helpers read of the editor's arrangement. */
interface WithArrangement {
  _arrangement: {
    getTracks(): ReadonlyArray<{ name: string; clips: ReadonlyArray<{ id: string }> }>;
  };
}

function names(editor: WithArrangement): string[] {
  return editor._arrangement.getTracks().map((t) => t.name);
}

function clipCount(editor: WithArrangement): number {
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
  it('the page removing a <daw-audio-clip>: no step, no Undo brings it back', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    editor.querySelectorAll('daw-audio-clip')[1].remove();
    await tick();
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('editor.removeClip() of a page <daw-audio-clip>: removes the element, one step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const clipEl = editor.querySelectorAll('daw-audio-clip')[1];
    editor.removeClip(clipEl.clipId);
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

describe('the removal mark and a disconnect (review of #995)', () => {
  it('editor.removeTrack() then the editor is moved in the same task: still one undo step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const parent = editor.parentElement;
    editor.removeTrack(editor.querySelector('daw-track').trackId);
    // After a disconnect in the same task the observer takes only moves: the
    // reconnect sweep removes the track, and must keep it the user's edit.
    editor.remove();
    parent.appendChild(editor);
    await tick(3);
    expect(names(editor)).toEqual([]);
    expect(editor._arrangement.canUndo).toBe(true);
  });

  it('editor.removeClip() then the editor is moved in the same task: still one undo step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const parent = editor.parentElement;
    editor.removeClip(editor.querySelectorAll('daw-audio-clip')[1].clipId);
    editor.remove();
    parent.appendChild(editor);
    await tick(3);
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(true);
  });

  it('an element editor.removeTrack() removed, put back by the page, then removed by the page: no step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const trackEl = editor.querySelector('daw-track');
    editor.removeTrack(trackEl.trackId);
    await tick(3);
    editor._arrangement.clearHistory();
    editor.appendChild(trackEl);
    await tick(5);
    expect(names(editor)).toEqual(['Keys']);
    trackEl.remove();
    await tick(3);
    expect(names(editor)).toEqual([]);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('editor.removeTrack() on a detached editor is one undo step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const trackId = editor.querySelector('daw-track').trackId;
    editor.remove();
    editor.removeTrack(trackId);
    expect(names(editor)).toEqual([]);
    expect(editor._arrangement.canUndo).toBe(true);
  });

  it('a <daw-audio-clip> the page removed while the editor was detached is gone with no step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const parent = editor.parentElement;
    editor.remove();
    editor.querySelectorAll('daw-audio-clip')[1].remove();
    parent.appendChild(editor);
    await tick(3);
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a drop whose only file fails, with a <daw-audio-clip> the page appended meanwhile, leaves no step', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
    const fake = makeFakeAdapter();
    const held = fake.holdDecode('bad.wav');
    const editor = await mount(fake, TWO_CLIPS);
    await settle(editor);
    const loading = editor.loadFiles([makeAudioFile('bad.wav')]);
    for (let i = 0; i < 50 && editor._arrangement.getTracks().length < 2; i++) await tick();
    expect(editor._arrangement.canUndo).toBe(true);
    const clipEl = document.createElement('daw-audio-clip');
    clipEl.setAttribute('src', '/c.wav');
    clipEl.setAttribute('start', '5');
    clipEl.setAttribute('duration', '1');
    editor.querySelector('daw-track').appendChild(clipEl);
    await tick(10);
    held.reject(new Error('cannot decode'));
    await loading;
    await settle(editor);
    expect(names(editor)).toEqual(['A']);
    expect(clipCount(editor)).toBe(3);
    expect(editor._arrangement.canUndo).toBe(false);
  });
});

describe('review of #995, round 2', () => {
  it('a drop while the app has a transaction open joins it: one step for both', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const a = editor._arrangement;
    const keys = a.getTracks()[0].id;
    a.beginTransaction();
    a.setTrackVolume(keys, 0.5);
    await editor.loadFiles([makeAudioFile('one.wav')]);
    a.setTrackVolume(keys, 0.25);
    a.commitTransaction();
    expect(names(editor)).toEqual(['Keys', 'one']);
    a.undo();
    expect(a.getMixer().get(keys).volume).toBe(1);
    expect(names(editor)).toEqual(['Keys']);
    expect(a.canUndo).toBe(false);
  });

  it('editor.removeTrack() and a put-back in the same task: a later page removal is no step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const trackEl = editor.querySelector('daw-track');
    editor.removeTrack(trackEl.trackId);
    editor.appendChild(trackEl); // same task: the observer sees a move
    await tick(3);
    expect(names(editor)).toEqual(['Keys']);
    editor._arrangement.clearHistory();
    trackEl.remove();
    await tick(3);
    expect(names(editor)).toEqual([]);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('editor.removeClip() and a put-back in the same task: a later page removal is no step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const trackEl = editor.querySelector('daw-track');
    const clipEl = editor.querySelectorAll('daw-audio-clip')[1];
    editor.removeClip(clipEl.clipId);
    trackEl.appendChild(clipEl); // same task
    await tick(3);
    editor._arrangement.clearHistory();
    clipEl.remove();
    await tick(3);
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a <daw-audio-clip> editor.removeClip() removed, put back later by the page, then removed by the page: no step', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const trackEl = editor.querySelector('daw-track');
    const clipEl = editor.querySelectorAll('daw-audio-clip')[1];
    editor.removeClip(clipEl.clipId);
    await tick(3);
    editor._arrangement.clearHistory();
    trackEl.appendChild(clipEl);
    await settle(editor);
    expect(clipCount(editor)).toBe(2);
    clipEl.remove();
    await tick(3);
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a removeTrack() on a detached editor leaves no mark: the page re-adds and removes the element, no step', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK);
    const parent = editor.parentElement;
    const trackEl = editor.querySelector('daw-track');
    editor.remove();
    editor.removeTrack(trackEl.trackId);
    parent.appendChild(editor);
    // A disconnect lets go of the adapter: a fresh one builds the engine again.
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    editor._arrangement.clearHistory();
    editor.appendChild(trackEl);
    await tick(5);
    expect(names(editor)).toEqual(['Keys']);
    trackEl.remove();
    await tick(3);
    expect(editor._arrangement.canUndo).toBe(false);
  });
});

describe('review of #995, round 3', () => {
  const TWO_TRACKS =
    '<daw-track name="A"><daw-audio-clip src="/a.wav" duration="1"></daw-audio-clip></daw-track>' +
    '<daw-track name="B"><daw-audio-clip src="/b.wav" start="3" duration="1"></daw-audio-clip></daw-track>';

  it('removeClip() and a same-task move of the editor: no mark is left for a later page removal', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const parent = editor.parentElement;
    const trackEl = editor.querySelector('daw-track');
    const clipEl = editor.querySelectorAll('daw-audio-clip')[1];
    editor.removeClip(clipEl.clipId);
    editor.remove();
    parent.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    expect(editor._arrangement.canUndo).toBe(true); // the sweep kept it the user's
    trackEl.appendChild(clipEl);
    await settle(editor);
    expect(clipCount(editor)).toBe(2);
    editor._arrangement.clearHistory();
    clipEl.remove();
    await tick(3);
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a page move of a <daw-audio-clip> while the app has a transaction open joins it', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_TRACKS);
    await settle(editor);
    const a = editor._arrangement;
    const [trackA, trackB] = a.getTracks();
    a.beginTransaction();
    a.setTrackVolume(trackA.id, 0.5);
    const clipEl = editor.querySelectorAll('daw-audio-clip')[0];
    editor.querySelectorAll('daw-track')[1].appendChild(clipEl);
    await tick(3);
    expect(a.inTransaction).toBe(true);
    a.commitTransaction();
    expect(a.getTracks()[1].clips.map((c: { id: string }) => c.id)).toContain(clipEl.clipId);
    a.undo();
    expect(a.getMixer().get(trackA.id).volume).toBe(1);
    expect(a.getTracks()[0].clips.map((c: { id: string }) => c.id)).toEqual([clipEl.clipId]);
    expect(a.getTracks().find((t: { id: string }) => t.id === trackB.id).clips).toHaveLength(1);
    expect(a.canUndo).toBe(false);
  });

  it('a page move of a <daw-track> while the app has a transaction open joins it', async () => {
    const editor = await mount(makeFakeAdapter(), MIDI_TRACK + MIDI_TRACK.replace('Keys', 'Bass'));
    const a = editor._arrangement;
    const keys = a.getTracks()[0].id;
    a.beginTransaction();
    a.setTrackVolume(keys, 0.5);
    const [first, second] = editor.querySelectorAll('daw-track');
    editor.insertBefore(second, first);
    await tick(3);
    expect(a.inTransaction).toBe(true);
    a.commitTransaction();
    expect(names(editor)).toEqual(['Bass', 'Keys']);
    a.undo();
    expect(names(editor)).toEqual(['Keys', 'Bass']);
    expect(a.getMixer().get(keys).volume).toBe(1);
    expect(a.canUndo).toBe(false);
  });
});

describe('review of #995, round 4: the move order and its errors', () => {
  const A_AND_B = (bClips: string) =>
    '<daw-track name="A"><daw-audio-clip src="/a.wav" start="2" duration="1"></daw-audio-clip></daw-track>' +
    `<daw-track name="B">${bClips}</daw-track>`;
  const OVERLAPPING = '<daw-audio-clip src="/c.wav" start="2" duration="1"></daw-audio-clip>';
  const ids = (editor: WithArrangement, name: string) =>
    editor._arrangement
      .getTracks()
      .find((t) => t.name === name)!
      .clips.map((c) => c.id);

  it.each([false, true])(
    'a refused move (an overlap) changes nothing, inside an app transaction: %s',
    async (inApp) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      stubFetch({ '/a.wav': 'ok', '/c.wav': 'ok' });
      const editor = await mount(makeFakeAdapter(), A_AND_B(OVERLAPPING));
      await settle(editor);
      const a = editor._arrangement;
      const [trackA, trackB] = editor.querySelectorAll('daw-track');
      if (inApp) {
        a.beginTransaction();
        a.setTrackVolume(trackA.trackId, 0.5);
      }
      const before = a.getTracks();
      trackB.appendChild(trackA.querySelector('daw-audio-clip'));
      await tick(3);
      expect(a.getTracks()).toBe(before);
      if (inApp) a.commitTransaction();
      expect(a.inTransaction).toBe(false);
      const messages = warn.mock.calls.map((c) => String(c[0]));
      expect(messages.filter((m) => /transaction/.test(m))).toEqual([]);
      // Only the app's change is a step.
      expect(a.canUndo).toBe(inApp);
    }
  );

  it.each([false, true])(
    'the adapter throws on the move (inside an app transaction: %s): the clip moves, never on both tracks',
    async (inApp) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stubFetch({ '/a.wav': 'ok' });
      const fake = makeFakeAdapter();
      const editor = await mount(fake, A_AND_B(''));
      await settle(editor);
      const a = editor._arrangement;
      const [trackA, trackB] = editor.querySelectorAll('daw-track');
      const clipEl = trackA.querySelector('daw-audio-clip');
      if (inApp) a.beginTransaction();
      (fake.adapter.updateTrack as Mock).mockImplementationOnce(() => {
        throw new Error('adapter down');
      });
      trackB.appendChild(clipEl);
      await tick(3);
      if (inApp) a.commitTransaction();
      expect(ids(editor, 'A')).toEqual([]);
      expect(ids(editor, 'B')).toEqual([clipEl.clipId]);
      expect(
        error.mock.calls.some((c) =>
          /adapter failed while a <daw-audio-clip> moved to another track/.test(String(c[0]))
        )
      ).toBe(true);
    }
  );

  it.each([false, true])(
    'an entering track takes over a moved clip when adapter.updateTrack throws (inside an app transaction: %s)',
    async (inApp) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
      const fake = makeFakeAdapter();
      const editor = await mount(fake, TWO_CLIPS);
      await settle(editor);
      const a = editor._arrangement;
      const trackA = editor.querySelector('daw-track');
      const [firstClip, secondClip] = trackA.querySelectorAll('daw-audio-clip');
      const trackErrors: CustomEvent[] = [];
      editor.addEventListener('daw-track-error', (e: Event) => trackErrors.push(e as CustomEvent));

      if (inApp) a.beginTransaction();
      (fake.adapter.updateTrack as Mock).mockImplementationOnce(() => {
        throw new Error('adapter down');
      });
      const late = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      late.appendChild(firstClip);
      editor.appendChild(late);
      await tick(3);
      if (inApp) a.commitTransaction();

      expect(ids(editor, 'A')).toEqual([secondClip.clipId]);
      expect(ids(editor, 'Late')).toEqual([firstClip.clipId]);
      expect(trackErrors).toEqual([]);
      expect(warn.mock.calls.some((c) => /Failed to add track/.test(String(c[0])))).toBe(false);
      expect(
        error.mock.calls.some((c) =>
          /adapter failed while track "[^"]+" entered/.test(String(c[0]))
        )
      ).toBe(true);

      a.undo();
      expect(ids(editor, 'A')).toEqual([firstClip.clipId, secondClip.clipId]);
      expect(ids(editor, 'Late')).toEqual([]);
      a.redo();
      expect(ids(editor, 'A')).toEqual([secondClip.clipId]);
      expect(ids(editor, 'Late')).toEqual([firstClip.clipId]);
    }
  );

  it.each([false, true])(
    'an entering track still takes over a moved clip when adapter.addTrack throws (inside an app transaction: %s)',
    async (inApp) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = vi.spyOn(console, 'error').mockImplementation(() => {});
      stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
      const fake = makeFakeAdapter();
      const editor = await mount(fake, TWO_CLIPS);
      await settle(editor);
      const a = editor._arrangement;
      const trackA = editor.querySelector('daw-track');
      const [firstClip, secondClip] = trackA.querySelectorAll('daw-audio-clip');
      const trackErrors: CustomEvent[] = [];
      editor.addEventListener('daw-track-error', (e: Event) => trackErrors.push(e as CustomEvent));

      if (inApp) a.beginTransaction();
      (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
        throw new Error('adapter down');
      });
      const late = document.createElement('daw-track');
      late.setAttribute('name', 'Late');
      late.appendChild(firstClip);
      editor.appendChild(late);
      await tick(3);
      if (inApp) a.commitTransaction();

      expect(ids(editor, 'A')).toEqual([secondClip.clipId]);
      expect(ids(editor, 'Late')).toEqual([firstClip.clipId]);
      expect(trackErrors).toEqual([]);
      expect(warn.mock.calls.some((c) => /Failed to add track/.test(String(c[0])))).toBe(false);
      expect(
        error.mock.calls.some((c) =>
          /adapter failed while track "[^"]+" entered/.test(String(c[0]))
        )
      ).toBe(true);

      // The track entered with no step; the take-over is one.
      a.undo();
      expect(ids(editor, 'A')).toEqual([firstClip.clipId, secondClip.clipId]);
      expect(ids(editor, 'Late')).toEqual([]);
      a.redo();
      expect(ids(editor, 'A')).toEqual([secondClip.clipId]);
      expect(ids(editor, 'Late')).toEqual([firstClip.clipId]);
    }
  );

  it('a clip put into a track before the track is appended moves with no warning and no daw-clip-error', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const [firstClip, secondClip] = editor
      .querySelector('daw-track')
      .querySelectorAll('daw-audio-clip');
    const clipErrors: CustomEvent[] = [];
    editor.addEventListener('daw-clip-error', (e: Event) => clipErrors.push(e as CustomEvent));

    const late = document.createElement('daw-track');
    late.setAttribute('name', 'Late');
    late.appendChild(firstClip);
    editor.appendChild(late);
    await tick(3);

    expect(ids(editor, 'A')).toEqual([secondClip.clipId]);
    expect(ids(editor, 'Late')).toEqual([firstClip.clipId]);
    expect(clipErrors).toEqual([]);
    expect(warn.mock.calls.some((c) => /cannot move into/.test(String(c[0])))).toBe(false);
  });

  it('editor.addTrack() rejects with the adapter error when the adapter throws as the track enters, and the track stays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const fake = makeFakeAdapter();
    const editor = await mount(fake, TWO_CLIPS);
    await settle(editor);
    const trackErrors: CustomEvent[] = [];
    editor.addEventListener('daw-track-error', (e: Event) => trackErrors.push(e as CustomEvent));
    const down = new Error('adapter down');
    (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
      throw down;
    });

    const reported: unknown[] = [];
    editor.addEventListener('daw-error', (e: Event) => reported.push((e as CustomEvent).detail));

    await expect(
      editor.addTrack({ name: 'Added', kind: 'midi', midi: { notes: [] } })
    ).rejects.toBe(down);

    expect(names(editor)).toEqual(['A', 'Added']);
    expect(trackErrors).toEqual([]);
    expect(reported).toEqual([{ operation: 'adapter', error: down }]);
    expect(error.mock.calls.some((c) => c[1] === down)).toBe(true);
  });

  it('a page track the adapter throws on enters, and the page hears of it with daw-error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok', '/c.wav': 'ok' });
    const fake = makeFakeAdapter();
    const editor = await mount(fake, TWO_CLIPS);
    await settle(editor);
    const reported: unknown[] = [];
    const trackErrors: Event[] = [];
    editor.addEventListener('daw-error', (e: Event) => reported.push((e as CustomEvent).detail));
    editor.addEventListener('daw-track-error', (e: Event) => trackErrors.push(e));
    const down = new Error('adapter down');
    (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
      throw down;
    });

    const late = document.createElement('daw-track');
    late.setAttribute('name', 'Late');
    late.innerHTML = '<daw-audio-clip src="/c.wav" duration="1"></daw-audio-clip>';
    editor.appendChild(late);
    await tick(3);

    expect(names(editor)).toEqual(['A', 'Late']);
    expect(trackErrors).toEqual([]);
    expect(reported).toEqual([{ operation: 'adapter', error: down }]);
  });

  it('after daw-error from the adapter, a reinserted editor with a fresh adapter sends the new engine every track', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const fake = makeFakeAdapter();
    const editor = await mount(fake, TWO_CLIPS);
    await settle(editor);
    (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
      throw new Error('adapter down');
    });
    await editor.addTrack({ name: 'Added', kind: 'midi', midi: { notes: [] } }).catch(() => {});

    const parent = editor.parentNode;
    editor.remove();
    parent.appendChild(editor);
    const fresh = makeFakeAdapter();
    editor.adapter = fresh.adapter;
    await tick(3);

    // Two tracks in the arrangement, and the new engine sends both.
    expect(names(editor)).toEqual(['A', 'Added']);
    const held = editor._arrangement.getTracks().map((t: { id: string }) => t.id);
    const sent = (fresh.adapter.setTracks as Mock).mock.lastCall?.[0] as Array<{ id: string }>;
    expect(sent.map((t) => t.id)).toEqual(held);
  });

  it('a clip moved between entered tracks while the adapter throws moves, with daw-error', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const fake = makeFakeAdapter();
    const editor = await mount(fake, TWO_CLIPS + '<daw-track name="B"></daw-track>');
    await settle(editor);
    const [trackA, trackB] = editor.querySelectorAll('daw-track');
    const [firstClip, secondClip] = trackA.querySelectorAll('daw-audio-clip');
    const reported: unknown[] = [];
    editor.addEventListener('daw-error', (e: Event) => reported.push((e as CustomEvent).detail));
    const down = new Error('adapter down');
    (fake.adapter.updateTrack as Mock).mockImplementationOnce(() => {
      throw down;
    });

    trackB.appendChild(firstClip);
    await tick(3);

    expect(ids(editor, 'A')).toEqual([secondClip.clipId]);
    expect(ids(editor, 'B')).toEqual([firstClip.clipId]);
    expect(reported).toEqual([{ operation: 'adapter', error: down }]);
  });

  it('loadFiles() lists a file whose track the adapter threw on as failed, and takes the track out', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = makeFakeAdapter();
    const editor = await mount(fake, MIDI_TRACK);
    const reported: unknown[] = [];
    editor.addEventListener('daw-error', (e: Event) => reported.push((e as CustomEvent).detail));
    const down = new Error('adapter down');
    (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
      throw down;
    });

    const result = await editor.loadFiles([makeAudioFile('one.wav'), makeAudioFile('two.wav')]);

    expect(result.loaded).toHaveLength(1);
    expect(result.failed.map((f: { error: unknown }) => f.error)).toEqual([down]);
    expect(names(editor)).toEqual(['Keys', 'two']);
    expect(reported).toEqual([{ operation: 'adapter', error: down }]);
    // The kept error was taken: nothing stays behind for the track.
    expect(editor._entryAdapterErrors.size).toBe(0);
  });

  it('loadFiles() takes such a track out also when the adapter throws on its removal (#1224)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = makeFakeAdapter();
    const editor = await mount(fake, MIDI_TRACK);
    const reported: unknown[] = [];
    editor.addEventListener('daw-error', (e: Event) => reported.push((e as CustomEvent).detail));
    const down = new Error('adapter down');
    const stillDown = new Error('adapter still down');
    (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
      throw down;
    });
    // After a failed call the engine may send every track (setTracks) in place of the removal.
    for (const method of ['removeTrack', 'setTracks']) {
      (fake.adapter[method] as Mock).mockImplementationOnce(() => {
        throw stillDown;
      });
    }

    const result = await editor.loadFiles([makeAudioFile('one.wav')]);

    expect(result.failed.map((f: { error: unknown }) => f.error)).toEqual([down]);
    expect(names(editor)).toEqual(['Keys']);
    // The entry's error, then the removal's: both changes stand.
    expect(reported).toEqual([
      { operation: 'adapter', error: down },
      { operation: 'adapter', error: stillDown },
    ]);
  });

  it('loadFiles() fails such a file without waiting for its audio', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fake = makeFakeAdapter();
    const editor = await mount(fake, MIDI_TRACK);
    const down = new Error('adapter down');
    (fake.adapter.addTrack as Mock).mockImplementationOnce(() => {
      throw down;
    });
    // Its audio never decodes: a wait for it would never end.
    (fake.adapter.audioContext.decodeAudioData as Mock).mockImplementationOnce(
      () => new Promise(() => {})
    );

    const result = await editor.loadFiles([makeAudioFile('one.wav')]);

    expect(result.failed.map((f: { error: unknown }) => f.error)).toEqual([down]);
    expect(names(editor)).toEqual(['Keys']);
  });

  it('a track the arrangement refuses is still a failed entry: daw-track-error, and addTrack() rejects', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const trackErrors: CustomEvent[] = [];
    editor.addEventListener('daw-track-error', (e: Event) => trackErrors.push(e as CustomEvent));
    // A refusal changes nothing; no real refusal reaches this point (the
    // editor checks a track before it adds it), so one is made.
    const refused = new Error('refused');
    vi.spyOn(editor._arrangement, 'addTrack').mockImplementationOnce(() => {
      throw refused;
    });

    await expect(
      editor.addTrack({ name: 'Added', kind: 'midi', midi: { notes: [] } })
    ).rejects.toBe(refused);

    expect(names(editor)).toEqual(['A']);
    expect(trackErrors.map((e) => e.detail.error)).toEqual([refused]);
  });

  it('a take-over the arrangement refuses leaves the clip on its track, and the new track in (daw-clip-error)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const a = editor._arrangement;
    const [firstClip] = editor.querySelector('daw-track').querySelectorAll('daw-audio-clip');
    const errors: CustomEvent[] = [];
    for (const type of ['daw-track-error', 'daw-clip-error']) {
      editor.addEventListener(type, (e: Event) => errors.push(e as CustomEvent));
    }
    const refused = new Error('refused');
    vi.spyOn(a, 'updateTrack').mockImplementationOnce(() => {
      throw refused;
    });

    const late = document.createElement('daw-track');
    late.setAttribute('name', 'Late');
    late.appendChild(firstClip);
    editor.appendChild(late);
    await tick(3);

    expect(errors.map((e) => [e.type, e.detail.clipId, e.detail.error])).toEqual([
      ['daw-clip-error', firstClip.clipId, refused],
    ]);
    const [old, entered] = a.getTracks();
    expect(old.clips.map((c: { id: string }) => c.id)).toContain(firstClip.clipId);
    expect(entered).toMatchObject({ name: 'Late', clips: [] });
    expect(a.canUndo).toBe(false);
  });

  it('a clip removeClip() removed while the editor was detached leaves no mark', async () => {
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const editor = await mount(makeFakeAdapter(), TWO_CLIPS);
    await settle(editor);
    const parent = editor.parentElement;
    const trackEl = editor.querySelector('daw-track');
    const clipEl = editor.querySelectorAll('daw-audio-clip')[1];
    editor.remove();
    editor.removeClip(clipEl.clipId);
    parent.appendChild(editor);
    editor.adapter = makeFakeAdapter().adapter;
    await tick(3);
    trackEl.appendChild(clipEl);
    await settle(editor);
    expect(clipCount(editor)).toBe(2);
    editor._arrangement.clearHistory();
    clipEl.remove();
    await tick(3);
    expect(clipCount(editor)).toBe(1);
    expect(editor._arrangement.canUndo).toBe(false);
  });
});

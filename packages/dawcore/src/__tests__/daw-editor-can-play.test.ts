/**
 * Play and recording wait for the first ready (#1203), as under
 * `WebAudioProvider`: `editor.canPlay` is the arrangement's `canPlay`, false
 * until an engine is built, no source is pending and no track is still on
 * its way, the first time; `daw-ready` fires then, once by each editor for
 * each arrangement it plays; a
 * `play()` or `startRecording()` before it does nothing; and
 * `<daw-play-pause-button>` and `<daw-record-button>` are unavailable until it.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { createArrangement, type Arrangement } from '@waveform-playlist/engine';
import { createTrack } from '@waveform-playlist/core';
import { installCustomStates, unavailable } from './helpers/unavailable';
import {
  makeAudioFile,
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

let customStates: ReturnType<typeof installCustomStates>;

beforeAll(async () => {
  customStates = installCustomStates();
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-transport');
  await import('../elements/daw-play-pause-button');
  await import('../elements/daw-record-button');
});
afterAll(() => {
  customStates.restore();
});

type Editor = HTMLElement & {
  canPlay: boolean;
  isPlaying: boolean;
  adapter: unknown;
  arrangement: Arrangement | null;
  play(start?: number, end?: number): Promise<void>;
  startRecording(stream?: MediaStream, options?: { trackId?: string }): Promise<void>;
  loadFiles(files: File[]): Promise<unknown>;
};

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const TRACK = '<daw-track name="A"><daw-clip src="/a.wav"></daw-clip></daw-track>';

/** An editor whose one clip decodes only when the test resolves it. */
async function loadingEditor() {
  stubFetch({ '/a.wav': 'ok' });
  const fake = makeFakeAdapter();
  const decode = fake.holdDecode('/a.wav');
  const readyEvents: Event[] = [];
  const editor = (await mountEditor({
    adapter: fake.adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.addEventListener('daw-ready', (event) => readyEvents.push(event));
    },
    html: TRACK,
  })) as unknown as Editor;
  return { editor, fake, decode, readyEvents };
}

async function loaded(decode: { resolve: () => void }, editor: HTMLElement) {
  decode.resolve();
  await settle(editor as unknown as Parameters<typeof settle>[0]);
}

/** The names of the tracks the arrangement played holds. */
const trackNames = (editor: HTMLElement) =>
  (editor as unknown as { _arrangement: Arrangement })._arrangement.getTracks().map((t) => t.name);

/** The control inside a transport button's shadow root. */
const inner = (el: Element) => el.shadowRoot?.querySelector('button') as HTMLButtonElement;

const playWarnings = () =>
  vi
    .mocked(console.warn)
    .mock.calls.map((args) => String(args[0]))
    .filter((m) => m.includes('before the editor was ready'));

describe('<daw-editor> canPlay and daw-ready (#1203)', () => {
  it('canPlay is false while a source loads, and true with daw-ready once it has loaded', async () => {
    const { editor, decode, readyEvents } = await loadingEditor();
    expect(editor.canPlay).toBe(false);
    expect(readyEvents).toHaveLength(0);

    await loaded(decode, editor);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
    expect(readyEvents[0].bubbles).toBe(true);
    expect(readyEvents[0].composed).toBe(true);
  });

  it('play() before the first ready does nothing and queues nothing; after it, it plays', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, fake, decode } = await loadingEditor();
    const plays: Event[] = [];
    editor.addEventListener('daw-play', (e) => plays.push(e));

    await editor.play();
    await editor.play(1, 2);
    expect(fake.adapter.play).not.toHaveBeenCalled();
    expect(editor.isPlaying).toBe(false);
    expect(plays).toHaveLength(0);
    // One warning per arrangement, however many presses.
    expect(playWarnings()).toHaveLength(1);
    expect(playWarnings()[0]).toMatch(/^\[dawcore\] /);

    await loaded(decode, editor);
    // Nothing was queued: the ready starts nothing.
    expect(fake.adapter.play).not.toHaveBeenCalled();

    await editor.play();
    expect(fake.adapter.play).toHaveBeenCalledTimes(1);
    expect(plays).toHaveLength(1);
  });

  it('in a production build a refused play warns nothing', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const { editor, fake } = await loadingEditor();
      await editor.play();
      expect(fake.adapter.play).not.toHaveBeenCalled();
      expect(playWarnings()).toHaveLength(0);
    } finally {
      process.env.NODE_ENV = before;
    }
  });

  it('daw-ready fires once: a later load leaves canPlay true and fires nothing', async () => {
    const { editor, fake, decode, readyEvents } = await loadingEditor();
    await loaded(decode, editor);
    stubFetch({ '/b.wav': 'ok' });
    fake.holdDecode('/b.wav');
    editor.insertAdjacentHTML(
      'beforeend',
      '<daw-track name="B"><daw-clip src="/b.wav"></daw-clip></daw-track>'
    );
    await tick(4);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });

  it('tracks appended in the task that connected the editor are waited for: an adapter set early does not make it ready empty', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    const decode = fake.holdDecode('/a.wav');
    const readyEvents: Event[] = [];
    const editor = document.createElement('daw-editor') as unknown as Editor;
    stubPeakPipeline(editor as never);
    editor.addEventListener('daw-ready', (event) => readyEvents.push(event));
    editor.adapter = fake.adapter;
    // The editor connects and builds its engine with no track yet; the track
    // comes in the same task, as the children of a parsed or inserted page do.
    document.body.appendChild(editor);
    editor.insertAdjacentHTML('beforeend', TRACK);
    await tick(4);
    expect(editor.canPlay).toBe(false);
    expect(readyEvents).toHaveLength(0);
    await loaded(decode, editor);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });

  it('a track added by addTrack() in the task that connected the editor is waited for', async () => {
    stubFetch({ '/a.wav': 'ok' });
    const fake = makeFakeAdapter();
    const decode = fake.holdDecode('/a.wav');
    const editor = document.createElement('daw-editor') as unknown as Editor & {
      addTrack(config: object): Promise<string>;
    };
    stubPeakPipeline(editor as never);
    editor.adapter = fake.adapter;
    document.body.appendChild(editor);
    void editor.addTrack({ name: 'Added', clips: [{ src: '/a.wav' }] }).catch(() => {});
    await tick(4);
    expect(editor.canPlay).toBe(false);
    await loaded(decode, editor);
    expect(editor.canPlay).toBe(true);
  });

  it('an editor with no tracks is ready once its engine is built', async () => {
    const readyEvents: Event[] = [];
    const editor = (await mountEditor({
      before: (e) => e.addEventListener('daw-ready', (event) => readyEvents.push(event)),
    })) as unknown as Editor;
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });

  it('without an adapter canPlay is false, and play() still reports the missing adapter', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = (await mountEditor({ adapter: null })) as unknown as Editor;
    const errors: Event[] = [];
    editor.addEventListener('daw-error', (e) => errors.push(e));
    expect(editor.canPlay).toBe(false);
    await editor.play();
    expect(errors).toHaveLength(1);
    expect(playWarnings()).toHaveLength(0);
  });

  it('a handed-in arrangement has its own first ready', async () => {
    const { editor, fake, decode, readyEvents } = await loadingEditor();
    await loaded(decode, editor);
    expect(readyEvents).toHaveLength(1);

    stubFetch({ '/c.wav': 'ok' });
    const hold = fake.holdDecode('/c.wav');
    const handed = createArrangement({
      tracks: [
        {
          ...createTrack({ name: 'C', clips: [] }),
          id: 'c-1',
        },
      ],
    });
    editor.arrangement = handed;
    await tick(2);
    // A track with no clips is ready at once.
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(2);
    hold.resolve();
  });
});

describe('every way the waiting ends fires daw-ready (#1203 review)', () => {
  /** An editor connected with its adapter, a `<daw-track>` appended in the same task. */
  function editorWithFreshChild(html = '<daw-track name="A"></daw-track>') {
    const fake = makeFakeAdapter();
    const readyEvents: Event[] = [];
    const editor = document.createElement('daw-editor') as unknown as Editor & {
      _arrangement: { addTrack: (...args: unknown[]) => unknown };
    };
    stubPeakPipeline(editor as never);
    editor.addEventListener('daw-ready', (event) => readyEvents.push(event));
    editor.adapter = fake.adapter;
    document.body.appendChild(editor);
    editor.insertAdjacentHTML('beforeend', html);
    return { editor, fake, readyEvents };
  }

  it('an empty <daw-track> entering after the engine makes it ready', async () => {
    const { editor, readyEvents } = editorWithFreshChild();
    await tick(4);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });

  it('a <daw-track> removed before it registers: daw-ready fires', async () => {
    const { editor, readyEvents } = editorWithFreshChild();
    await Promise.resolve();
    expect(editor.canPlay).toBe(false);
    editor.querySelector('daw-track')!.remove();
    await tick(6);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });

  it('an entry the arrangement refuses: daw-ready fires all the same', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, readyEvents } = editorWithFreshChild();
    editor._arrangement.addTrack = () => {
      throw new Error('refused');
    };
    await tick(6);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });

  it('a <daw-track> appended while the last source loads is in at daw-ready', async () => {
    const { editor, decode, readyEvents } = await loadingEditor();
    const namesAtReady: string[][] = [];
    editor.addEventListener('daw-ready', () => namesAtReady.push(trackNames(editor)));
    editor.insertAdjacentHTML('beforeend', '<daw-track name="B"></daw-track>');
    decode.resolve();
    await tick(10);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
    expect(namesAtReady).toEqual([['A', 'B']]);
  });

  it('a track queued in the task that ended the last load is in at daw-ready', async () => {
    const { editor, readyEvents } = await loadingEditor();
    const namesAtReady: string[][] = [];
    editor.addEventListener('daw-ready', () => namesAtReady.push(trackNames(editor)));
    const arrangement = (editor as unknown as { _arrangement: Arrangement })._arrangement;
    // Nothing pending any more (setTracks keeps no undo state that names the
    // source), and a track on its way, in one task.
    arrangement.setTracks([]);
    void (editor as unknown as { addTrack(c: { name: string }): Promise<string> }).addTrack({
      name: 'B',
    });
    await tick(6);
    await tick(6);
    expect(readyEvents).toHaveLength(1);
    expect(namesAtReady).toEqual([['B']]);
  });

  it('a page track registered while a loading handed-in arrangement plays does not hold it back', async () => {
    const { editor, fake, decode, readyEvents } = await loadingEditor();
    await loaded(decode, editor);
    stubFetch({ '/c.wav': 'ok' });
    const hold = fake.holdDecode('/c.wav');
    editor.arrangement = createArrangement({
      tracks: [
        {
          ...createTrack({
            name: 'C',
            clips: [{ id: 'c1', src: '/c.wav', start: 0, duration: 1, offset: 0 } as never],
          }),
          id: 'c-1',
        },
      ],
    });
    await tick(2);
    editor.insertAdjacentHTML('beforeend', '<daw-track name="P"></daw-track>');
    await tick(4);
    hold.resolve();
    await settle(editor as never);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(2);
  });

  it('a refused play after a swap warns again: one warning per arrangement', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, fake, decode } = await loadingEditor();
    await editor.play();
    await loaded(decode, editor);
    stubFetch({ '/c.wav': 'ok' });
    fake.holdDecode('/c.wav');
    editor.arrangement = createArrangement({
      tracks: [
        {
          ...createTrack({
            name: 'C',
            clips: [{ id: 'c1', src: '/c.wav', start: 0, duration: 1, offset: 0 } as never],
          }),
          id: 'c-1',
        },
      ],
    });
    await tick(2);
    await editor.play();
    expect(playWarnings()).toHaveLength(2);
  });

  it("a move keeps canPlay (the arrangement's); play() then reports the missing adapter", async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = (await mountEditor()) as unknown as Editor;
    await tick(2);
    expect(editor.canPlay).toBe(true);
    editor.remove();
    document.body.appendChild(editor);
    await tick(4);
    expect(editor.adapter ?? null).toBeNull();
    expect(editor.canPlay).toBe(true);
    const errors: Event[] = [];
    editor.addEventListener('daw-error', (e) => errors.push(e));
    await editor.play();
    expect(errors).toHaveLength(1);
    expect(playWarnings()).toHaveLength(0);
  });

  it('an adapter set to null while an engine exists does not let a play through before the first ready', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, fake } = await loadingEditor();
    editor.adapter = null;
    await editor.play();
    expect(fake.adapter.play).not.toHaveBeenCalled();
    expect(playWarnings()).toHaveLength(1);
  });

  it('loadFiles() called as the editor connects holds the first ready until its tracks have loaded', async () => {
    const fake = makeFakeAdapter();
    const readyEvents: Event[] = [];
    const editor = document.createElement('daw-editor') as unknown as Editor;
    stubPeakPipeline(editor as never);
    editor.addEventListener('daw-ready', (event) => readyEvents.push(event));
    editor.adapter = fake.adapter;
    const hold = fake.holdDecode('f');
    document.body.appendChild(editor);
    // The page's first tracks come from a file load, in the same task.
    const load = editor.loadFiles([makeAudioFile('f.wav', 'f')]);
    await tick(6);
    expect(editor.canPlay).toBe(false);
    expect(readyEvents).toHaveLength(0);
    hold.resolve();
    await load;
    await settle(editor as never);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(1);
  });
});

describe('each editor sends daw-ready once for each arrangement it plays (maintainer, #1203)', () => {
  /** An arrangement made ready by an editor that is then removed. */
  async function readyElsewhere(): Promise<Arrangement> {
    const handed = createArrangement({ tracks: [] });
    const first = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    first.arrangement = handed;
    await tick(6);
    expect(handed.canPlay).toBe(true);
    first.remove();
    return handed;
  }

  it('an editor playing an arrangement another editor made ready sends daw-ready once', async () => {
    const handed = await readyElsewhere();
    const ready: Event[] = [];
    const editor = await mountEditor({
      before: (e) => {
        stubPeakPipeline(e);
        e.addEventListener('daw-ready', (ev) => ready.push(ev));
      },
    });
    expect(ready).toHaveLength(1); // its own arrangement
    editor.arrangement = handed;
    await tick(6);
    expect(ready).toHaveLength(2);
    editor.arrangement = null;
    await tick(6);
    editor.arrangement = handed;
    await tick(6);
    expect(ready).toHaveLength(2);
  });

  it('an editor without an engine sends none when another editor makes the arrangement ready', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const handed = createArrangement({ tracks: [] });
    const ready: Event[] = [];
    const waiting = await mountEditor({
      adapter: null,
      before: (e) => {
        stubPeakPipeline(e);
        e.addEventListener('daw-ready', (ev) => ready.push(ev));
      },
    });
    waiting.arrangement = handed;
    await tick(6);
    expect(handed.canPlay).toBe(false);
    const other = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    other.arrangement = handed;
    await tick(6);
    expect(handed.canPlay).toBe(true);
    expect(ready).toHaveLength(0);
  });

  it('without an engine it sends none, until an adapter builds one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const handed = await readyElsewhere();
    const ready: Event[] = [];
    const editor = await mountEditor({
      adapter: null,
      before: (e) => {
        stubPeakPipeline(e);
        e.addEventListener('daw-ready', (ev) => ready.push(ev));
      },
    });
    editor.arrangement = handed;
    await tick(6);
    expect(editor.canPlay).toBe(true);
    expect(ready).toHaveLength(0);
    editor.adapter = makeFakeAdapter().adapter as never;
    await tick(6);
    expect(ready).toHaveLength(1);
  });
});

describe('a hold on the first ready does not outlive the editor playing it (#1203 review)', () => {
  /** An editor without an adapter that plays `handed` with a track queued for it. */
  async function queuedOnHanded() {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({ adapter: null, before: (e) => stubPeakPipeline(e) });
    const handed = createArrangement({ tracks: [] });
    editor.arrangement = handed;
    await tick(2);
    void editor.addTrack({ name: 'X' }).catch(() => {});
    await tick(2);
    return { editor, handed };
  }
  async function playedByAnotherEditor(handed: Arrangement) {
    const other = await mountEditor({ before: (e) => stubPeakPipeline(e) });
    other.arrangement = handed;
    await tick(6);
    return other;
  }

  it('a track a swap ended does not hold the arrangement swapped in', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({ adapter: null, before: (e) => stubPeakPipeline(e) });
    void editor.addTrack({ name: 'Ended by the swap' }).catch(() => {});
    await tick(2);
    const handed = createArrangement({ tracks: [] });
    editor.arrangement = handed;
    await tick(2);
    const other = await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
    editor.remove();
    other.remove();
  });

  it('a track a swap ended out of the page does not hold the arrangement at connect', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = document.createElement('daw-editor') as DawEditorElement;
    stubPeakPipeline(editor);
    void editor.addTrack({ name: 'Ended by the swap' }).catch(() => {});
    const handed = createArrangement({ tracks: [] });
    editor.arrangement = handed;
    document.body.appendChild(editor);
    await tick(2);
    const other = await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
    editor.remove();
    other.remove();
  });

  it('an addTrack() its signal ends lets go of the hold', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({ adapter: null, before: (e) => stubPeakPipeline(e) });
    const handed = createArrangement({ tracks: [] });
    editor.arrangement = handed;
    const controller = new AbortController();
    void editor.addTrack({ name: 'Aborted' }, { signal: controller.signal }).catch(() => {});
    await tick(2);
    controller.abort();
    const other = await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
    editor.remove();
    other.remove();
  });

  it('a queued track removed by removeTrack() lets go of the hold', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, handed } = await queuedOnHanded();
    const [queuedId] = (editor as unknown as { _entryQueue: readonly string[] })._entryQueue;
    editor.removeTrack(queuedId);
    const other = await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
    editor.remove();
    other.remove();
  });

  it('a queued track a failed engine build ends lets go of the hold', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { editor, handed } = await queuedOnHanded();
    const { adapter } = makeFakeAdapter();
    (adapter as unknown as { setTempo: () => void }).setTempo = () => {
      throw new Error('build fails');
    };
    editor.adapter = adapter as never;
    await tick(2);
    const other = await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
    editor.remove();
    other.remove();
  });

  it('a removed editor lets go of its hold', async () => {
    const { editor, handed } = await queuedOnHanded();
    expect(handed.canPlay).toBe(false);
    editor.remove();
    await tick(4);
    const other = await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
    expect(other.canPlay).toBe(true);
  });

  it('a waiting <daw-track> taken out of a removed wrapper lets go of the hold', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({
      adapter: null,
      before: (e) => stubPeakPipeline(e),
      html: '<div><daw-track name="Wrapped"></daw-track></div>',
    });
    await tick(2);
    const own = editor.arrangement as Arrangement;
    const other = await playedByAnotherEditor(own);
    expect(own.canPlay).toBe(false);
    // The observer's record names only the wrapper, and the track is no
    // longer inside it when the callback reads it.
    const wrapper = editor.firstElementChild as HTMLElement;
    const track = wrapper.firstElementChild as HTMLElement;
    wrapper.remove();
    track.remove();
    await tick(6);
    expect(own.canPlay).toBe(true);
    editor.remove();
    other.remove();
  });

  /** An editor without an adapter whose `<daw-track>` children wait, its arrangement played by another. */
  async function waitingPageTracks(html: string) {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await mountEditor({ adapter: null, before: (e) => stubPeakPipeline(e), html });
    await tick(2);
    const own = editor.arrangement as Arrangement;
    const other = await playedByAnotherEditor(own);
    expect(own.canPlay).toBe(false);
    return { editor, own, other };
  }

  it('a waiting <daw-track> moved and then removed in one task lets go of the hold', async () => {
    const { editor, own } = await waitingPageTracks(
      '<daw-track name="A"></daw-track><daw-track name="B"></daw-track>'
    );
    const a = editor.querySelector('daw-track[name="A"]') as HTMLElement;
    editor.appendChild(a);
    a.remove();
    await tick(6);
    // B still waits.
    expect(own.canPlay).toBe(false);
    (editor.querySelector('daw-track') as HTMLElement).remove();
    await tick(6);
    expect(own.canPlay).toBe(true);
  });

  it('a waiting <daw-track> moved into another editor lets go of the hold, and enters there', async () => {
    const { editor, own } = await waitingPageTracks('<daw-track name="A"></daw-track>');
    // No adapter yet, so the track arriving there waits to enter.
    const third = await mountEditor({ adapter: null, before: (e) => stubPeakPipeline(e) });
    await tick(4);
    third.appendChild(editor.querySelector('daw-track') as HTMLElement);
    await tick(8);
    expect(own.canPlay).toBe(true);
    // An editor with an engine on that arrangement: only the hold keeps it from ready.
    const fourth = await playedByAnotherEditor(third.arrangement as Arrangement);
    expect(fourth.canPlay).toBe(false);
    third.adapter = makeFakeAdapter().adapter as never;
    await tick(8);
    expect(trackNames(third)).toEqual(['A']);
    expect(third.canPlay).toBe(true);
    expect(fourth.canPlay).toBe(true);
  });

  it('a swap to another arrangement lets go of the hold on the one swapped out', async () => {
    const { editor, handed } = await queuedOnHanded();
    editor.arrangement = null;
    await tick(4);
    await playedByAnotherEditor(handed);
    expect(handed.canPlay).toBe(true);
  });
});

describe('recording waits for the first ready (#1203)', () => {
  it('the record button stays available during a take, also on a target not ready', async () => {
    const target = document.createElement('div') as HTMLDivElement & Record<string, unknown>;
    target.id = 'duck';
    Object.assign(target, { startRecording: vi.fn(), stopRecording: vi.fn(), canPlay: false });
    document.body.appendChild(target);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'duck');
    const button = document.createElement('daw-record-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    transport.appendChild(button);
    document.body.appendChild(transport);
    await tick(4);
    await button.updateComplete;
    expect(inner(button).getAttribute('aria-disabled')).toBe('true');
    target.dispatchEvent(new CustomEvent('daw-recording-start', { detail: {} }));
    await button.updateComplete;
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
  });

  it('startRecording() before it is refused with daw-recording-error, and the record button is unavailable', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, decode } = await loadingEditor();
    editor.id = 'ed';
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'ed');
    const button = document.createElement('daw-record-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    transport.appendChild(button);
    document.body.appendChild(transport);
    await tick(4);
    await button.updateComplete;
    expect(inner(button).getAttribute('aria-disabled')).toBe('true');
    expect(unavailable(inner(button))).toBe(true);

    const trackId = (editor.querySelector('daw-track') as HTMLElement & { trackId: string })
      .trackId;
    const errors: CustomEvent[] = [];
    editor.addEventListener('daw-recording-error', (e) => errors.push(e as CustomEvent));
    await editor.startRecording({} as MediaStream, { trackId });
    expect(errors).toHaveLength(1);
    expect(errors[0].detail.error.message).toMatch(
      /^Cannot start recording: the playlist is not ready yet/
    );

    // A press before the first ready: its click stops at the button, and no
    // "unsupported" warning is written (the target can record).
    const outer = vi.fn();
    document.body.addEventListener('click', outer);
    inner(button).click();
    document.body.removeEventListener('click', outer);
    expect(outer).not.toHaveBeenCalled();
    expect(
      vi.mocked(console.warn).mock.calls.some((args) => /does not implement/.test(String(args[0])))
    ).toBe(false);

    await loaded(decode, editor);
    await button.updateComplete;
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
    // canPlay is read before a render, never by asking for another one.
    expect(
      vi
        .mocked(console.warn)
        .mock.calls.some((args) => String(args[0]).includes('change-in-update'))
    ).toBe(false);
  });
});

describe('daw-arrangement-change (#1203)', () => {
  it('an arrangement swapped back in keeps its first ready: canPlay true at once, no second daw-ready', async () => {
    const { editor, decode, readyEvents } = await loadingEditor();
    await loaded(decode, editor);
    expect(readyEvents).toHaveLength(1);
    editor.arrangement = createArrangement({ tracks: [] });
    await tick(4);
    expect(readyEvents).toHaveLength(2);
    editor.arrangement = null;
    expect(editor.canPlay).toBe(true);
    await tick(4);
    // A later load on it publishes its sources again: still no daw-ready.
    stubFetch({ '/b.wav': 'ok' });
    editor.insertAdjacentHTML(
      'beforeend',
      '<daw-track name="B"><daw-clip src="/b.wav"></daw-clip></daw-track>'
    );
    await settle(editor as never);
    expect(readyEvents).toHaveLength(2);
  });

  it('a swap fires it once, after the new engine is built, with canPlay false until the new daw-ready', async () => {
    const { editor, fake, decode, readyEvents } = await loadingEditor();
    await loaded(decode, editor);
    const seen: Array<{ canPlay: boolean; engine: boolean }> = [];
    editor.addEventListener('daw-arrangement-change', (event) => {
      expect(event.bubbles && event.composed).toBe(true);
      const e = editor as unknown as { engine: unknown };
      seen.push({ canPlay: editor.canPlay, engine: e.engine !== null });
    });
    stubFetch({ '/c.wav': 'ok' });
    const hold = fake.holdDecode('/c.wav');
    editor.arrangement = createArrangement({
      tracks: [
        {
          ...createTrack({
            name: 'C',
            clips: [{ id: 'c1', src: '/c.wav', start: 0, duration: 1, offset: 0 } as never],
          }),
          id: 'c-1',
        },
      ],
    });
    expect(seen).toEqual([{ canPlay: false, engine: true }]);
    await tick(4);
    expect(editor.canPlay).toBe(false);
    expect(readyEvents).toHaveLength(1);
    hold.resolve();
    await settle(editor as never);
    expect(editor.canPlay).toBe(true);
    expect(readyEvents).toHaveLength(2);
    // Back to the own arrangement: one more.
    editor.arrangement = null;
    expect(seen).toHaveLength(2);
  });

  it('<daw-play-pause-button> turns unavailable at the swap, and available at the new daw-ready', async () => {
    const { editor, fake, decode } = await loadingEditor();
    await loaded(decode, editor);
    editor.id = 'ed';
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'ed');
    const button = document.createElement('daw-play-pause-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    transport.appendChild(button);
    document.body.appendChild(transport);
    await tick(4);
    await button.updateComplete;
    const innerButton = () => button.shadowRoot?.querySelector('button') as HTMLButtonElement;
    expect(innerButton().hasAttribute('aria-disabled')).toBe(false);

    stubFetch({ '/c.wav': 'ok' });
    const hold = fake.holdDecode('/c.wav');
    editor.arrangement = createArrangement({
      tracks: [
        {
          ...createTrack({
            name: 'C',
            clips: [{ id: 'c1', src: '/c.wav', start: 0, duration: 1, offset: 0 } as never],
          }),
          id: 'c-1',
        },
      ],
    });
    await button.updateComplete;
    expect(innerButton().getAttribute('aria-disabled')).toBe('true');
    hold.resolve();
    await settle(editor as never);
    await button.updateComplete;
    expect(innerButton().hasAttribute('aria-disabled')).toBe(false);
  });
});

describe('<daw-play-pause-button> before the first ready (#1203)', () => {
  async function withButton() {
    const loading = await loadingEditor();
    loading.editor.id = 'ed';
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'ed');
    const button = document.createElement('daw-play-pause-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    transport.appendChild(button);
    document.body.appendChild(transport);
    await tick(4);
    await button.updateComplete;
    return { ...loading, button };
  }

  it('is unavailable until daw-ready, ignores a press and stops its click', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, fake, decode, button } = await withButton();
    expect(inner(button).getAttribute('aria-disabled')).toBe('true');
    expect(unavailable(inner(button))).toBe(true);

    const bubbled = vi.fn();
    button.addEventListener('click', bubbled);
    inner(button).click();
    await tick(2);
    expect(bubbled).not.toHaveBeenCalled();
    expect(fake.adapter.play).not.toHaveBeenCalled();
    // The press did not reach play(): no warning of a refused play.
    expect(playWarnings()).toHaveLength(0);

    await loaded(decode, editor);
    await button.updateComplete;
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
    expect(unavailable(inner(button))).toBe(false);
    inner(button).click();
    await tick(2);
    expect(fake.adapter.play).toHaveBeenCalledTimes(1);
  });

  /** A duck-typed target with the getters the controller reads, and its button. */
  async function duckWithButton(target: Record<string, unknown>) {
    const el = document.createElement('div') as unknown as HTMLElement & Record<string, unknown>;
    el.id = 'duck';
    Object.assign(el, { play: vi.fn(), pause: vi.fn(), isPlaying: false }, target);
    document.body.appendChild(el);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'duck');
    const button = document.createElement('daw-play-pause-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    transport.appendChild(button);
    document.body.appendChild(transport);
    await tick(4);
    await button.updateComplete;
    return { el, button, transport };
  }

  it('a paused take before the first ready can be resumed: the button stays available', async () => {
    const togglePauseRecording = vi.fn();
    const { button } = await duckWithButton({
      canPlay: false,
      isRecording: true,
      isRecordingPaused: true,
      togglePauseRecording,
    });
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
    inner(button).click();
    expect(togglePauseRecording).toHaveBeenCalledTimes(1);
  });

  it('a canPlay that changes with no event is read again at the press', async () => {
    const { el, button } = await duckWithButton({ canPlay: false });
    expect(inner(button).getAttribute('aria-disabled')).toBe('true');
    el.canPlay = true;
    inner(button).click();
    expect(el.play).toHaveBeenCalledTimes(1);
  });

  it('a canPlay that changes with no event is read again when the button renders', async () => {
    const { el, button } = await duckWithButton({ canPlay: false });
    el.canPlay = true;
    button.dispatchEvent(new Event('pointerenter'));
    await tick(2);
    await button.updateComplete;
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
  });

  it('a button whose target goes away is available, and its press warns of the missing target', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { el, button } = await duckWithButton({ canPlay: false });
    el.remove();
    button.dispatchEvent(new Event('pointerenter'));
    await tick(2);
    await button.updateComplete;
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
    inner(button).click();
    expect(warn.mock.calls.some((args) => String(args[0]).includes('has no target'))).toBe(true);
  });

  it('a target without canPlay (a duck-typed one) counts as able to play', async () => {
    const target = document.createElement('div') as unknown as HTMLElement &
      Record<string, unknown>;
    target.id = 'duck';
    target.play = vi.fn();
    target.pause = vi.fn();
    target.isPlaying = false;
    document.body.appendChild(target);
    const transport = document.createElement('daw-transport');
    transport.setAttribute('for', 'duck');
    const button = document.createElement('daw-play-pause-button') as HTMLElement & {
      updateComplete: Promise<unknown>;
    };
    transport.appendChild(button);
    document.body.appendChild(transport);
    await tick(4);
    await button.updateComplete;
    expect(inner(button).hasAttribute('aria-disabled')).toBe(false);
    inner(button).click();
    expect(target.play).toHaveBeenCalledTimes(1);
  });
});

// A moved end, a seek and a new selection change the play that runs: with an
// adapter that has `setPlayEnd` (both of ours do) nothing is stopped and
// played again, so there is no gap, no event and no new count-in.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../index');
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

const HTML = `<daw-annotation-track id="s" editable>
      <daw-annotation id="a" start="2" end="6">A</daw-annotation>
      <daw-annotation id="b" start="10" end="12">B</daw-annotation>
    </daw-annotation-track>`;

type Adapter = ReturnType<typeof makeFakeAdapter>['adapter'] & {
  setPlayEnd: ReturnType<typeof vi.fn>;
};
const callsOf = (fn: unknown) => (fn as ReturnType<typeof vi.fn>).mock.calls;

async function setup() {
  const adapter = makeFakeAdapter({ movesEnd: true }).adapter as Adapter;
  const editor: DawEditorElement = await mountEditor({ adapter, html: HTML });
  editor.addTrack({ name: 'T', midi: { notes: [] } });
  await editor.ready();
  const track = editor.querySelector('daw-annotation-track#s') as DawAnnotationTrackElement;
  const events: string[] = [];
  for (const type of ['daw-play', 'daw-stop', 'daw-error']) {
    editor.addEventListener(type, () => events.push(type));
  }
  for (const type of ['play', 'stop', 'statechange'] as const) {
    editor.engine!.on(type, () => events.push('engine ' + type));
  }
  const setTime = (time: number) => (adapter.seek as (t: number) => void)(time);
  const annotation = editor.querySelector('daw-annotation#a') as HTMLElement & {
    start: number;
    end: number;
  };
  return { editor, track, adapter, events, setTime, annotation };
}
type Setup = Awaited<ReturnType<typeof setup>>;

/** Plays annotation `a` (2 to 6), and is at 4. */
async function playing(): Promise<Setup> {
  const s = await setup();
  s.track.activeAnnotationId = 'a';
  s.track.playActive();
  await tick(2);
  s.setTime(4);
  s.events.length = 0;
  callsOf(s.adapter.play).length = 0;
  callsOf(s.adapter.stop).length = 0;
  return s;
}
function expectNoRestart({ adapter, editor }: Setup) {
  expect(callsOf(adapter.play)).toEqual([]);
  expect(callsOf(adapter.stop)).toEqual([]);
  expect(editor.isPlaying).toBe(true);
}

describe('daw-editor: a change of the running play is no new play', () => {
  it('a moved end is given to the adapter, and nobody hears of it', async () => {
    const s = await playing();
    s.annotation.end = 8;
    await tick(2);
    expect(callsOf(s.adapter.setPlayEnd)).toEqual([[8]]);
    expect(s.events).toEqual([]);
    expectNoRestart(s);
    s.setTime(8);
    await tick(2);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.currentTime).toBe(2);
  });

  it('a held boundary key restarts nothing', async () => {
    const s = await playing();
    for (let i = 0; i < 30; i++) {
      s.track.moveEndBoundary(10);
      await tick(1);
    }
    expect(callsOf(s.adapter.setPlayEnd)).toHaveLength(30);
    expect(callsOf(s.adapter.setPlayEnd)[29][0]).toBeCloseTo(6.3);
    expect(s.events).toEqual([]);
    expectNoRestart(s);
  });

  it('continuous play switched on takes the end away', async () => {
    const s = await playing();
    s.track.continuousPlay = true;
    expect(callsOf(s.adapter.setPlayEnd)).toEqual([[undefined]]);
    expect(s.events).toEqual([]);
    expectNoRestart(s);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(2);
  });

  it.each([
    ['seekTo()', (e: DawEditorElement) => e.seekTo(9), undefined],
    ['a new selection', (e: DawEditorElement) => e.setSelection(9, 11), 11],
    ['the cursor moved', (e: DawEditorElement) => e.setSelection(9, 9), undefined],
  ])('%s moves it, and a Stop returns there', async (_name, move, end) => {
    const s = await playing();
    move(s.editor);
    expect(callsOf(s.adapter.seek).slice(-1)).toEqual([[9]]);
    expect(callsOf(s.adapter.setPlayEnd).slice(-1)).toEqual([[end]]);
    expect(s.events.filter((e) => e !== 'engine statechange')).toEqual([]);
    expectNoRestart(s);
    // Not a play of the annotation any more: its end moves nothing.
    s.annotation.end = 7;
    await tick(2);
    expect(callsOf(s.adapter.setPlayEnd)).toHaveLength(1);
    s.setTime(10); // past the end of the play before
    await tick(2);
    expect(s.editor.isPlaying).toBe(true);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(9);
    expect(s.editor.engine!.getCurrentTime()).toBe(9);
  });

  it('during a count-in the transport stops for a seek: the play begins there', async () => {
    const s = await playing();
    (s.adapter.seek as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      (s.adapter.pause as () => void)(); // as `Transport.seek()` does while it counts in
    });
    s.editor.setSelection(9, 11);
    expect(callsOf(s.adapter.play)).toEqual([[9, undefined]]);
    expect(callsOf(s.adapter.setPlayEnd)).toEqual([[11]]);
    expect(s.editor.isPlaying).toBe(true);
  });

  it.each([
    ['the end', 'play', 4, (s: Setup) => (s.annotation.end = 8)],
    ['a seek', 'seek', 9, (s: Setup) => s.editor.seekTo(9)],
  ])('%s refused by the adapter ends the play', async (_name, operation, rest, change) => {
    const s = await playing();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const operations: string[] = [];
    s.editor.addEventListener('daw-error', (e) =>
      operations.push((e as CustomEvent<{ operation: string }>).detail.operation)
    );
    s.adapter.setPlayEnd.mockImplementationOnce(() => {
      throw new Error('no device');
    });
    change(s);
    await tick(2);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.events.filter((e) => e.startsWith('daw'))).toEqual(['daw-stop', 'daw-error']);
    expect(operations).toEqual([operation]);
    expect(s.editor.currentTime).toBe(rest);
    s.editor.stop();
    expect(s.editor.currentTime).toBe(rest);
  });

  // The engine stopped where the play it refused to move had begun; a Play from
  // there on, the page's on the engine included, starts at the cursor.
  it.each(['seek', 'setPlayEnd'] as const)(
    'after a seek the adapter refuses in %s(), the next play starts at the cursor',
    async (method) => {
      const { editor, adapter } = await playing();
      (adapter[method] as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
        throw new Error('no device');
      });
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      editor.seekTo(9);
      expect(editor.isPlaying).toBe(false);
      expect(editor.currentTime).toBe(9);
      expect(editor.engine!.getCurrentTime()).toBe(9);
      editor.engine!.play();
      expect(callsOf(adapter.play)).toEqual([[9, undefined]]);
    }
  );

  it('the stop of an end behind the playhead refused: the cursor is at the start of the play', async () => {
    const s = await playing();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    (s.adapter.stop as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      throw new Error('no device');
    });
    s.annotation.end = 3;
    await tick(2);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.currentTime).toBe(2);
    expect(s.events.filter((e) => e.startsWith('daw'))).toEqual(['daw-stop', 'daw-error']);
  });
});

describe('daw-editor: a play that is over before it began', () => {
  /** Annotation `a` is asked for and waits; it is moved ahead of its start. */
  async function overBeforeItBegan(s: Setup) {
    let resume = () => {};
    (s.adapter.init as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise<void>((resolve) => (resume = resolve))
    );
    s.track.activeAnnotationId = 'a';
    s.track.playActive();
    await tick(1);
    s.annotation.start = 0;
    s.annotation.end = 1;
    await tick(1);
    resume();
    await tick(2);
  }

  it('asked for while another play is paused: the editor is stopped, as React', async () => {
    const s = await setup();
    await s.editor.play(10);
    s.editor.pause();
    s.events.length = 0;
    await overBeforeItBegan(s);
    expect(s.editor.isPlaying).toBe(false);
    expect(s.editor.isPaused).toBe(false);
    expect(s.events.filter((e) => e.startsWith('daw'))).toEqual(['daw-stop']);
    expect(s.editor.currentTime).toBe(2);
  });

  it('one resumed part-way rests where the play of the annotation began', async () => {
    const s = await playing();
    s.editor.pause();
    let resume = () => {};
    (s.adapter.init as ReturnType<typeof vi.fn>).mockImplementation(
      () => new Promise<void>((resolve) => (resume = resolve))
    );
    void s.editor.play();
    await tick(1);
    s.annotation.end = 3; // behind the cursor at 4
    await tick(1);
    resume();
    await tick(2);
    expect(callsOf(s.adapter.play)).toEqual([]);
    expect(s.editor.isPaused).toBe(false);
    expect(s.editor.currentTime).toBe(2);
  });

  it('a play asked for with an end at its start is given to the engine as it is', async () => {
    const s = await setup();
    await s.editor.play(5, 5);
    expect(callsOf(s.adapter.play)).toEqual([[5, 5]]);
  });
});

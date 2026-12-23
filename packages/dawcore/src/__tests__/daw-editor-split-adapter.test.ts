// #1227: a split the arrangement made stands when the playout adapter throws
// as it hears of it. The page hears of the error with daw-error (operation
// 'adapter'), then of the split with daw-clip-split, as for a track that
// enters or a clip that moves while the adapter throws (#1130).
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { Mock } from 'vitest';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
} from './helpers/editor-harness';
import type { FakeAdapter } from './helpers/editor-harness';
import { addFakeTake } from './helpers/fake-take';
import type { Arrangement } from '@waveform-playlist/engine';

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

const ONE_CLIP = '<daw-track name="A"><daw-clip src="/a.wav" duration="2"></daw-clip></daw-track>';

/** What the tests use of the editor. */
interface SplitEditor extends HTMLElement {
  _arrangement: Arrangement;
  readonly currentTime: number;
  selectedTrackId: string | null;
  readonly isPlaying: boolean;
  seekTo(time: number): void;
  play(): Promise<void>;
  stop(): void;
  splitAtPlayhead(): boolean;
}

/** An editor with one 2 s clip, its track selected, the playhead at 1 s. */
async function editorAtOneSecond(fake: FakeAdapter): Promise<SplitEditor> {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  stubFetch({ '/a.wav': 'ok' });
  const editor = await mountEditor({
    adapter: fake.adapter,
    html: ONE_CLIP,
    before: (e) => stubPeakPipeline(e),
  });
  await settle(editor);
  editor.selectedTrackId = editor._arrangement.getTracks()[0].id;
  editor.seekTo(1);
  return editor;
}

/** The adapter throws on every track call from now on. */
function adapterDown(fake: FakeAdapter): Error {
  const down = new Error('adapter down');
  const fail = () => {
    throw down;
  };
  (fake.adapter.updateTrack as Mock).mockImplementation(fail);
  (fake.adapter.setTracks as Mock).mockImplementation(fail);
  return down;
}

function record(editor: HTMLElement): Array<[string, unknown]> {
  const events: Array<[string, unknown]> = [];
  for (const type of ['daw-error', 'daw-clip-split']) {
    editor.addEventListener(type, (e) => events.push([type, (e as CustomEvent).detail]));
  }
  return events;
}

function clipCount(editor: SplitEditor): number {
  return editor._arrangement.getTracks()[0].clips.length;
}

describe('daw-editor: splitAtPlayhead() while the adapter throws (#1227)', () => {
  it('the split stands: daw-error, then daw-clip-split, and it returns true', async () => {
    const fake = makeFakeAdapter();
    const editor = await editorAtOneSecond(fake);
    const events = record(editor);
    const down = adapterDown(fake);

    expect(editor.splitAtPlayhead()).toBe(true);

    expect(clipCount(editor)).toBe(2);
    expect(events.map(([type]) => type)).toEqual(['daw-error', 'daw-clip-split']);
    expect(events[0][1]).toEqual({ operation: 'adapter', error: down });
  });

  it('while playing: the same, and playback goes on from the playhead', async () => {
    const fake = makeFakeAdapter();
    const editor = await editorAtOneSecond(fake);
    await editor.play();
    expect(editor.isPlaying).toBe(true);
    const plays = (fake.adapter.play as Mock).mock.calls.length;
    const events = record(editor);
    const down = adapterDown(fake);

    expect(editor.splitAtPlayhead()).toBe(true);

    expect(clipCount(editor)).toBe(2);
    expect(events.map(([type]) => type)).toEqual(['daw-error', 'daw-clip-split']);
    expect(events[0][1]).toEqual({ operation: 'adapter', error: down });
    expect(fake.adapter.play).toHaveBeenCalledTimes(plays + 1);
    // It goes on from the split point, the playhead at 1 s.
    expect((fake.adapter.play as Mock).mock.lastCall?.[0]).toBeCloseTo(1, 2);
    expect(editor.isPlaying).toBe(true);
  });
});

describe('a split during playback (#1294)', () => {
  it('a running take records on, and Stop returns to where the play began, not to the split', async () => {
    const fake = makeFakeAdapter();
    const editor = await editorAtOneSecond(fake);
    const take = addFakeTake(editor._arrangement, editor.selectedTrackId!);
    await editor.play();
    (fake.adapter.seek as (time: number) => void)(1.5);
    expect(editor.splitAtPlayhead()).toBe(true);
    expect(editor.isPlaying).toBe(true);
    expect(take.stop).not.toHaveBeenCalled();
    editor.stop();
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(editor.currentTime).toBe(1);
  });

  it('a Stop the adapter throws on after it returns to where the play began', async () => {
    const fake = makeFakeAdapter();
    const editor = await editorAtOneSecond(fake);
    addFakeTake(editor._arrangement, editor.selectedTrackId!);
    await editor.play();
    (fake.adapter.seek as (time: number) => void)(1.5);
    editor.splitAtPlayhead();
    (fake.adapter.stop as Mock).mockImplementation(() => {
      throw new Error('no stop');
    });
    editor.stop();
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(1);
  });

  it('one the adapter does not play on from ends the take, back at its start', async () => {
    const fake = makeFakeAdapter();
    const editor = await editorAtOneSecond(fake);
    const take = addFakeTake(editor._arrangement, editor.selectedTrackId!);
    await editor.play();
    (fake.adapter.seek as (time: number) => void)(1.5);
    (fake.adapter.play as Mock).mockImplementation(() => {
      throw new Error('no play');
    });
    const events = record(editor);
    editor.splitAtPlayhead();
    expect(events).toContainEqual([
      'daw-error',
      { operation: 'play', error: new Error('no play') },
    ]);
    expect(take.stop).toHaveBeenCalledTimes(1);
    expect(editor.isPlaying).toBe(false);
    expect(editor.currentTime).toBe(1);
  });
});

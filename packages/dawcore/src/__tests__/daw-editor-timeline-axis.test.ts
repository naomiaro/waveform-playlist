// What the timeline spaces evenly: `timeline-axis`, and the import that even bars need.
// No other file of this test run may import `../beats-axis` first: the registry is per file.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeFakeAdapter, mountEditor, stubPeakPipeline } from './helpers/editor-harness';
import type { DawEditorElement } from '../elements/daw-editor';

type Editor = DawEditorElement & {
  _axis: { timebase: string; pixelAtSeconds(seconds: number): number };
};
const warn = () => vi.mocked(console.warn);
const missing = () =>
  warn().mock.calls.filter(([text]) => String(text).includes("needs import '@dawcore"));

async function mounted(attributes: Record<string, string> = {}) {
  const fake = makeFakeAdapter({ sampleRate: 48000 });
  const editor = (await mountEditor({
    adapter: fake.adapter,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    before: (e: any) => {
      stubPeakPipeline(e);
      for (const [name, value] of Object.entries(attributes)) e.setAttribute(name, value);
    },
  })) as unknown as Editor;
  await editor.updateComplete;
  return editor;
}

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

// In this order: once even bars are imported they stay.
describe('before even bars are imported', () => {
  it('time is even, and nothing is said about bars', async () => {
    const editor = await mounted();
    vi.advanceTimersByTime(60_000);
    expect(editor.timelineAxis).toBe('time');
    expect(editor._axis.timebase).toBe('seconds');
    expect(missing()).toEqual([]);
  });

  it('time stays even for an editor that asks for bars, with one warning, not at once', async () => {
    const editor = await mounted({ 'timeline-axis': 'beats' });
    expect(editor.timelineAxis).toBe('beats');
    expect(editor._axis.timebase).toBe('seconds');
    expect(missing()).toEqual([]);
    vi.advanceTimersByTime(60_000);
    expect(missing()).toHaveLength(1);
  });

  it.each([
    ['is taken out of the page', (editor: Editor) => editor.remove()],
    ['goes back to even time', (editor: Editor) => (editor.timelineAxis = 'time')],
  ])('an editor that %s meanwhile says nothing', async (_what, change) => {
    change(await mounted({ 'timeline-axis': 'beats' }));
    vi.advanceTimersByTime(60_000);
    expect(missing()).toEqual([]);
  });

  it('an editor that is not in the page says nothing', () => {
    const editor = document.createElement('daw-editor') as unknown as Editor;
    editor.timelineAxis = 'beats';
    vi.advanceTimersByTime(60_000);
    expect(missing()).toEqual([]);
  });

  it('warns once, also when the editor is put back into the page', async () => {
    const editor = await mounted({ 'timeline-axis': 'beats' });
    vi.advanceTimersByTime(60_000);
    editor.remove();
    document.body.append(editor);
    vi.advanceTimersByTime(60_000);
    expect(missing()).toHaveLength(1);
  });

  it('warns once, for the last of several sets', async () => {
    const editor = await mounted();
    editor.timelineAxis = 'beats';
    editor.timelineAxis = 'beats';
    vi.advanceTimersByTime(60_000);
    expect(missing()).toHaveLength(1);
  });

  it('is time for another value, with a warning', async () => {
    const editor = await mounted({ 'timeline-axis': 'beats' });
    editor.setAttribute('timeline-axis', 'bars');
    expect(editor.timelineAxis).toBe('time');
    expect(warn()).toHaveBeenCalledWith(expect.stringMatching(/timeline-axis .*"bars"/));
    editor.timelineAxis = 'beats';
    editor.removeAttribute('timeline-axis');
    expect(editor.timelineAxis).toBe('time');
  });

  it('an import that comes later is followed: drawn again, and the tempo moves audio with its beats', async () => {
    const editor = await mounted({ 'timeline-axis': 'beats' });
    const gone = await mounted({ 'timeline-axis': 'beats' });
    gone.remove();
    const drawn = vi.spyOn(editor as unknown as { updated: () => void }, 'updated');
    const setTimebase = vi.spyOn(editor.engine!, 'setAudioTimebase');
    const redraw = vi.spyOn(gone, 'requestUpdate');
    editor.bpm = 60;
    await editor.updateComplete;
    expect(editor._axis.pixelAtSeconds(1)).toBeCloseTo(48000 / 1024, 9);

    drawn.mockClear();
    await import('../beats-axis');
    await editor.updateComplete;
    expect(drawn).toHaveBeenCalled();
    expect(setTimebase).toHaveBeenLastCalledWith('beats');
    expect(redraw).not.toHaveBeenCalled();
    // A beat is as wide as at 120 bpm, and a second one beat long.
    expect(editor._axis.pixelAtSeconds(1)).toBeCloseTo(24000 / 1024, 9);
    vi.advanceTimersByTime(60_000);
    expect(missing()).toEqual([]);

    document.body.append(gone);
    expect(gone._axis.timebase).toBe('beats');
  });
});

describe('once even bars are imported', () => {
  beforeEach(() => import('../beats-axis').then(() => undefined));

  it.each([
    ['time', 'temporal', 'seconds'],
    ['time', 'beats', 'seconds'],
    ['beats', 'temporal', 'beats'],
    ['beats', 'beats', 'beats'],
  ])('%s with the %s ruler', async (axis, ruler, timebase) => {
    const editor = await mounted({ 'timeline-axis': axis, 'scale-mode': ruler, timescale: '' });
    expect(editor._axis.timebase).toBe(timebase);
    const drawn = editor.shadowRoot!.querySelector('daw-ruler')!;
    expect(drawn.scaleMode).toBe(ruler);
    expect(drawn.axis).toBe(editor._axis);
    expect(missing()).toEqual([]);
  });

  it('a switch cuts the peaks, places the notes and starts the playhead again', async () => {
    const editor = await mounted();
    editor.bpm = 60;
    await editor.updateComplete;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const inner = editor as any;
    const clip = { id: 'c', start: 0, duration: 4, offset: 0, startBeat: 0, offsetBeats: 0 };
    const beat = () => inner._pixelAtBeat(clip)(2);
    expect(beat()).toBeCloseTo((2 * 48000) / 1024, 6);
    const recut = vi.spyOn(inner._peaksFiles, 'recut');
    const playhead = vi.spyOn(inner, '_startPlayhead').mockImplementation(() => {});
    const { getSnapshot } = inner._playback;
    vi.spyOn(inner._playback, 'getSnapshot').mockImplementation(() => ({
      ...getSnapshot.call(inner._playback),
      kind: 'playing',
    }));
    editor.timelineAxis = 'beats';
    expect(beat()).toBeCloseTo((2 * 24000) / 1024, 6);
    await editor.updateComplete;
    expect(recut).toHaveBeenCalled();
    expect(playhead).toHaveBeenCalled();
  });

  it('a selected annotation is scrolled to where its time is drawn', async () => {
    const editor = await mounted({ 'timeline-axis': 'beats' });
    editor.arrangement.setMusicalTime({
      tempos: [
        { beat: 0, bpm: 120 },
        { beat: 8, bpm: 60 },
      ],
      meters: [],
    });
    await editor.updateComplete;
    const area = editor.shadowRoot!.querySelector<HTMLElement>('.scroll-area')!;
    const set = vi.spyOn(area, 'scrollLeft', 'set');
    // Beat 14: 8 beats in 4 s, then 6 s of one beat each.
    const detail = { annotation: { start: 10 } };
    editor.dispatchEvent(new CustomEvent('daw-annotation-select', { detail }));
    const pixel = Math.floor((14 * 24000) / 1024);
    expect(set).toHaveBeenCalledExactlyOnceWith(pixel - area.clientWidth / 2);
  });

  it('the axis stays one object until the song, the zoom or the rate is another', async () => {
    const editor = await mounted({ 'timeline-axis': 'beats' });
    const axis = editor._axis;
    editor.timeSignature = [3, 4];
    editor.waveHeight = 50;
    expect(editor._axis).toBe(axis);
    editor.samplesPerPixel = 512;
    expect(editor._axis).not.toBe(axis);
  });
});

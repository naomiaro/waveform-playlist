/* eslint-disable @typescript-eslint/no-explicit-any */
// The tempos and time signatures of a <daw-editor> outlive its engine (#1340),
// and `bpm` is the tempo its clips are played at (#1344). With the native
// adapter: it plays a clip at its tick, the editor draws it at `start`.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { NativePlayoutAdapter, type NativePlayoutAdapterOptions } from '@dawcore/transport';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement } from '@waveform-playlist/engine';
import { makeAudioBuffer, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-annotation');
  await import('../elements/daw-annotation-track');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const param = () => ({
  value: 1,
  setValueAtTime: vi.fn(),
  linearRampToValueAtTime: vi.fn(),
  cancelScheduledValues: vi.fn(),
});
const node = () => ({ gain: param(), pan: param(), connect: vi.fn(), disconnect: vi.fn() });

const native = (options?: NativePlayoutAdapterOptions) =>
  new NativePlayoutAdapter(
    {
      sampleRate: 48000,
      currentTime: 1,
      outputLatency: 0,
      state: 'running',
      destination: node(),
      createGain: vi.fn(node),
      createStereoPanner: vi.fn(node),
      createChannelSplitter: vi.fn(node),
      createChannelMerger: vi.fn(node),
      createBuffer: vi.fn(() => makeAudioBuffer(0.1)),
      resume: vi.fn().mockResolvedValue(undefined),
      decodeAudioData: vi.fn(),
    } as unknown as AudioContext,
    options
  );

/** A track with one clip, on beat 4 at the tempo of the engine there is. */
const trackAt = (start: number) => {
  const clip = createClipFromSeconds({ audioBuffer: makeAudioBuffer(9), start, duration: 1 });
  return createTrack({ name: 't', clips: [clip] });
};

/** An arrangement with a clip on beat 4, left by an engine at `bpm`. */
function madeAt(bpm: number, set: (adapter: NativePlayoutAdapter) => void = () => {}): Arrangement {
  const adapter = native({ tempo: bpm });
  set(adapter);
  const arrangement = createArrangement();
  const engine = new EditorEngine({ adapter, arrangement });
  arrangement.setTracks([trackAt(adapter.ticksToSeconds(3840))]);
  engine.dispose();
  return arrangement;
}

async function mount(
  options: { bpm?: string; adapter?: NativePlayoutAdapter; arrangement?: Arrangement } = {}
) {
  const adapter = options.adapter ?? native();
  const editor: any = await mountEditor({
    adapter: adapter as any,
    before: (e: any) => {
      stubPeakPipeline(e);
      if (options.bpm) e.setAttribute('bpm', options.bpm);
      if (options.arrangement) e.arrangement = options.arrangement;
    },
  });
  editors.push(editor);
  return { editor, adapter };
}

/** Where the clip is drawn and where it is played, in seconds. */
function clipTimes(editor: any, adapter: NativePlayoutAdapter): [number, number] {
  const clip = editor.arrangement.getTracks()[0].clips[0];
  return [clip.start, adapter.ticksToSeconds(clip.startTick)];
}
function expectClipAt(editor: any, adapter: NativePlayoutAdapter, seconds: number) {
  const [drawn, heard] = clipTimes(editor, adapter);
  expect(drawn).toBeCloseTo(seconds, 8);
  expect(heard).toBeCloseTo(seconds, 8);
}

async function reinsert(editor: any, adapter = native()): Promise<NativePlayoutAdapter> {
  const parent = editor.parentNode;
  editor.remove();
  await tick(2);
  editor.adapter = adapter;
  parent.appendChild(editor);
  await tick(2);
  return adapter;
}

describe('<daw-editor> inserted again with a new adapter', () => {
  it('has every tempo and time signature it had', async () => {
    const { editor, adapter } = await mount();
    editor.arrangement.setTracks([trackAt(3)]);
    editor.engine.setTempo(90);
    editor.engine.setTempo(60, 960);
    adapter.setMeter(3, 4);
    const [drawn, heard] = clipTimes(editor, adapter);
    expect(drawn).toBeCloseTo(heard, 8);
    const next = await reinsert(editor);
    expect(next.musicalTime).toEqual(adapter.musicalTime);
    expect(next.musicalTime.tempos).toHaveLength(2);
    expect(editor.bpm).toBe(90);
    expectClipAt(editor, next, drawn);
  });

  it.each([null, '100'])('stays at the bpm that was set last (bpm="%s")', async (bpm) => {
    const { editor } = await mount(bpm ? { bpm } : {});
    editor.arrangement.setTracks([trackAt(2)]);
    editor.bpm = 140;
    const [drawn] = clipTimes(editor, editor.adapter);
    const next = await reinsert(editor);
    expect(editor.bpm).toBe(140);
    expectClipAt(editor, next, drawn);
  });

  it('tick-based annotations are where the clips are', async () => {
    const { editor } = await mount();
    // The page draws by the tempo map of the adapter there is.
    editor.secondsToTicks = (s: number) => editor.adapter?.secondsToTicks(s) ?? s * 1920;
    editor.ticksToSeconds = (t: number) => editor.adapter?.ticksToSeconds(t) ?? t / 1920;
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    const times = () => {
      const { start, end } = editor.querySelector('#a');
      return [start, end];
    };
    expect(times()).toEqual([2, 3]);
    // The tempo at the start stays 120.
    editor.engine.setTempo(60, 960);
    expect(times()).toEqual([3.5, 5.5]);
    await reinsert(editor);
    expect(times()).toEqual([3.5, 5.5]);
    await reinsert(editor, native({ tempo: 60 }));
    expect(times()).toEqual([4, 6]);
  });

  it('without callbacks they follow the tempo the new adapter came with', async () => {
    const { editor } = await mount();
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    await reinsert(editor, native({ tempo: 60 }));
    expect(editor.bpm).toBe(60);
    expect(editor.querySelector('#a').start).toBe(4);
  });
});

describe('<daw-editor bpm> and the tempo of what it plays', () => {
  it('without bpm: the tempo of the adapter the page made', async () => {
    const { editor, adapter } = await mount({ adapter: native({ tempo: 100 }) });
    expect(adapter.transport.getTempo()).toBe(100);
    expect(editor.engine.getState().bpm).toBe(100);
    expect(editor.bpm).toBe(100);
  });

  it('without bpm: the tempo of the arrangement', async () => {
    const { editor, adapter } = await mount({ arrangement: madeAt(140) });
    expect(editor.bpm).toBe(140);
    expectClipAt(editor, adapter, (2 * 120) / 140);
  });

  it('with bpm: the clips move to their beats at it (#1344)', async () => {
    const { editor, adapter } = await mount({ arrangement: madeAt(140), bpm: '100' });
    expect(editor.bpm).toBe(100);
    expect(editor.engine.getState().bpm).toBe(100);
    expectClipAt(editor, adapter, 2.4);
  });

  it('with bpm and an arrangement with several tempos: they stay, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = madeAt(90, (adapter) => adapter.setTempo(60, 960));
    const [{ start }] = arrangement.getTracks()[0].clips;
    const { editor, adapter } = await mount({ arrangement, bpm: '100' });
    expect(adapter.musicalTime.tempos.map((t) => t.bpm)).toEqual([90, 60]);
    expectClipAt(editor, adapter, start!);
    expect(warn).toHaveBeenCalledTimes(1);
    // The tempo in use, not the one asked for; the page's text is its own.
    expect(editor.bpm).toBe(90);
    expect(editor.getAttribute('bpm')).toBe('100');
    // It is not asked for again.
    editor.arrangement = madeAt(140);
    expect(editor.bpm).toBe(140);
    editor.arrangement = arrangement;
    expect(editor.bpm).toBe(90);
  });

  it('an adapter that throws on the tempos after a swap: no engine, and the next one gets them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await mount();
    const errors: any[] = [];
    editor.addEventListener('daw-error', (e: CustomEvent) => errors.push(e.detail));
    const own = adapter.musicalTime;
    Object.defineProperty(adapter, 'musicalTime', {
      get: () => own,
      set: () => {
        throw new Error('no tempos');
      },
    });
    const arrangement = madeAt(90, (a) => a.setTempo(60, 960));
    const [{ start }] = arrangement.getTracks()[0].clips;
    editor.arrangement = arrangement;
    expect(errors.map(({ operation, error }) => [operation, error.message])).toEqual([
      ['engine', 'no tempos'],
    ]);
    expect(editor.engine).toBeNull();
    expect(arrangement.getTracks()[0].clips[0].start).toBe(start);
    const next = await reinsert(editor);
    expect(next.musicalTime.tempos.map((t) => t.bpm)).toEqual([90, 60]);
    expect(editor.bpm).toBe(90);
    expectClipAt(editor, next, start!);
  });

  it('an editor that was ready: each Play tries the adapter once, until it works', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor } = await mount({ bpm: '100' });
    editor.arrangement.setTracks([trackAt(2.4)]);
    await tick(4);
    expect(editor.canPlay).toBe(true);
    const errors: string[] = [];
    editor.addEventListener('daw-error', (e: CustomEvent) => errors.push(e.detail.operation));
    const adapter = native();
    const setTempo = vi.fn(() => {
      throw new Error('no tempo');
    });
    Object.defineProperty(adapter, 'musicalTime', { get: () => undefined });
    Object.assign(adapter, { setTempo });
    await reinsert(editor, adapter);
    expect(errors).toEqual(['engine']);
    for (const count of [1, 2]) {
      await editor.play();
      await tick(4);
      expect(errors).toEqual(['engine', ...Array(count).fill('play')]);
      expect(setTempo).toHaveBeenCalledTimes(1 + count);
      expect(editor.isPlaying).toBe(false);
      expect(editor.engine).toBeNull();
    }
    const next = native();
    editor.adapter = next;
    await tick(4);
    expect(errors).toHaveLength(3);
    expect(editor.bpm).toBe(100);
    expectClipAt(editor, next, 2.4);
    await editor.play();
    expect(editor.isPlaying).toBe(true);
    editor.stop();
  });

  it('an arrangement put in after a failed start is not played at the tempo of the other', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const adapter = native();
    const setTempo = adapter.setTempo;
    Object.assign(adapter, {
      setTempo: () => {
        throw new Error('no tempo');
      },
    });
    const { editor } = await mount({ adapter, arrangement: madeAt(90), bpm: '100' });
    expect(editor.engine).toBeNull();
    Object.assign(adapter, { setTempo });
    editor.removeAttribute('bpm');
    editor.arrangement = madeAt(150);
    await editor.ready();
    expect(editor.bpm).toBe(150);
    expectClipAt(editor, adapter, 1.6);
  });

  it('several tempos refuse a bpm: annotations stay with the clips, also after undo and redo', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await mount();
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    editor.arrangement.setTracks([trackAt(2)]);
    await tick(2);
    editor.engine.setTempo(90);
    editor.engine.setTempo(60, 9600);
    const [{ id }] = editor.arrangement.getTracks()[0].clips;
    editor.engine.moveClip(id, 1);
    for (const change of [() => (editor.bpm = 100), () => editor.undo(), () => editor.redo()]) {
      change();
      expect(editor.bpm).toBe(90);
      expect(editor.querySelector('#a').start).toBeCloseTo((4 * 60) / 90, 8);
    }
    expect(adapter.musicalTime.tempos).toHaveLength(2);
  });

  it('a tempo the page sets on the engine is the bpm of the editor, drawn and heard of', async () => {
    const { editor } = await mount();
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    await editor.updateComplete;
    const updated = vi.spyOn(editor, 'updated');
    editor.engine.setTempo(60);
    expect(editor.bpm).toBe(60);
    expect(editor.querySelector('#a').start).toBe(4);
    await editor.updateComplete;
    expect(updated.mock.calls.some(([map]: any) => map.get('bpm') === 120)).toBe(true);
  });

  it('with both tick callbacks a tempo set on the engine leaves the bpm shown', async () => {
    const { editor } = await mount({ bpm: '100' });
    editor.secondsToTicks = (s: number) => s * 1600;
    editor.ticksToSeconds = (t: number) => t / 1600;
    editor.engine.setTempo(80);
    expect(editor.bpm).toBe(100);
    editor.bpm = 110;
    expect(editor.bpm).toBe(110);
    expect(editor.engine.getState().bpm).toBe(80);
    editor.secondsToTicks = undefined;
    editor.ticksToSeconds = undefined;
    expect(editor.bpm).toBe(80);
  });

  it('a swap: each arrangement at its own tempo, or all at the bpm the page set', async () => {
    const { editor, adapter } = await mount({ arrangement: madeAt(90) });
    const second = madeAt(140, (a) => a.setMeter(3, 4));
    editor.arrangement = second;
    expect(editor.bpm).toBe(140);
    expectClipAt(editor, adapter, (2 * 120) / 140);
    expect(adapter.transport.getMeter().numerator).toBe(3);
    editor.arrangement = madeAt(75);
    expect(editor.bpm).toBe(75);
    expect(adapter.transport.getMeter().numerator).toBe(4);
    editor.bpm = 100;
    editor.arrangement = second;
    expect(editor.bpm).toBe(100);
    expectClipAt(editor, adapter, 2.4);
    // Removed, the page has no bpm of its own: the next arrangement's applies.
    editor.setAttribute('bpm', '100');
    editor.removeAttribute('bpm');
    expect(editor.bpm).toBe(120);
    editor.arrangement = madeAt(140);
    expect(editor.bpm).toBe(140);
  });

  it('with both tick callbacks bpm is for display: the adapter is not told', async () => {
    const editor: any = await mountEditor({
      adapter: native({ tempo: 90 }) as any,
      before: (e: any) => {
        e.secondsToTicks = (s: number) => s * 1440;
        e.ticksToSeconds = (t: number) => t / 1440;
        e.bpm = 100;
      },
    });
    editors.push(editor);
    expect(editor.adapter.transport.getTempo()).toBe(90);
    expect(editor.bpm).toBe(100);
  });

  it('an adapter that converts nothing is counted at the bpm, also with tick callbacks', async () => {
    const adapter = native();
    const members = ['musicalTime', 'ticksToSeconds', 'secondsToTicks', 'secondsToTicksExact'];
    for (const key of members) Object.defineProperty(adapter, key, { value: undefined });
    const editor: any = await mountEditor({
      adapter: adapter as any,
      before: (e: any) => {
        stubPeakPipeline(e);
        e.secondsToTicks = (s: number) => s * 1600;
        e.ticksToSeconds = (t: number) => t / 1600;
        e.bpm = 100;
      },
    });
    editors.push(editor);
    editor.arrangement.setTracks([trackAt(2.4)]);
    expect(editor.engine.getState().bpm).toBe(100);
    expect(editor.arrangement.getTracks()[0].clips[0].startTick).toBe(3840);
  });

  it('the bpm there is, set again after clearTempos(): clips and annotations come back', async () => {
    const { editor, adapter } = await mount({ bpm: '100' });
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    editor.arrangement.setTracks([trackAt(2.4)]);
    await tick(2);
    editor.secondsToTicks = (s: number) => adapter.secondsToTicks(s);
    editor.ticksToSeconds = (t: number) => adapter.ticksToSeconds(t);
    editor.engine.setTempo(60, 960);
    expectClipAt(editor, adapter, 3.6);
    expect(editor.querySelector('#a').start).toBeCloseTo(3.6, 8);
    adapter.transport.clearTempos();
    editor.engine.setTempo(100);
    expectClipAt(editor, adapter, 2.4);
    expect(editor.querySelector('#a').start).toBeCloseTo(2.4, 8);
  });

  it('the same through the property, without callbacks', async () => {
    const { editor, adapter } = await mount({ bpm: '100' });
    editor.arrangement.setTracks([trackAt(2.4)]);
    editor.engine.setTempo(60, 960);
    adapter.transport.clearTempos();
    editor.bpm = 100;
    expectClipAt(editor, adapter, 2.4);
  });

  it('a bpm of the page is given to each new engine, over one set on the engine', async () => {
    const { editor } = await mount({ bpm: '100' });
    editor.arrangement.setTracks([trackAt(2.4)]);
    editor.engine.setTempo(80);
    const next = await reinsert(editor);
    expect(editor.bpm).toBe(100);
    expectClipAt(editor, next, 2.4);
  });

  it('a tempo taken from the adapter is drawn: the editor updates for its bpm', async () => {
    const { editor } = await mount();
    const changed = vi.spyOn(editor, 'updated');
    await reinsert(editor, native({ tempo: 90 }));
    await editor.updateComplete;
    expect(changed.mock.calls.some(([map]: any) => map.get('bpm') === 120)).toBe(true);
    expect(editor.bpm).toBe(90);
  });

  it('with tick callbacks and no bpm: the number shown is the tempo of the adapter', async () => {
    const adapter = native({ tempo: 90 });
    const editor: any = await mountEditor({
      adapter: adapter as any,
      before: (e: any) => {
        stubPeakPipeline(e);
        e.secondsToTicks = (s: number) => adapter.secondsToTicks(s);
        e.ticksToSeconds = (t: number) => adapter.ticksToSeconds(t);
      },
    });
    editors.push(editor);
    expect(editor.bpm).toBe(90);
  });

  it('a build that fails at another ppqn leaves the annotations where they were', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor } = await mount({ bpm: '100' });
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    const { start } = editor.querySelector('#a');
    const broken = native({ ppqn: 480 });
    Object.defineProperty(broken, 'setPpqn', { value: undefined });
    Object.defineProperty(broken, 'musicalTime', { get: () => undefined });
    Object.assign(broken, {
      setTempo: () => {
        throw new Error('no tempo');
      },
    });
    await reinsert(editor, broken);
    expect(editor.engine).toBeNull();
    expect(editor.ppqn).toBe(960);
    expect(editor.querySelector('#a').start).toBe(start);
  });
});

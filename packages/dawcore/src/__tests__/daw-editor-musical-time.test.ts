/* eslint-disable @typescript-eslint/no-explicit-any */
// The tempos and time signatures of a <daw-editor> outlive its engine (#1340),
// and `bpm` is the tempo its clips are played at (#1344). With the native
// adapter: it plays a clip at its tick, the editor draws it at `start`. The
// arrangement owns them; an adapter is told.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NativePlayoutAdapter } from '@dawcore/transport';
import {
  createClipFromSeconds,
  createTrack,
  tempoOf,
  type MusicalTime,
} from '@waveform-playlist/core';
import { createArrangement, EditorEngine, type Arrangement } from '@waveform-playlist/engine';
import { makeAudioBuffer, mountEditor, stubPeakPipeline, tick } from './helpers/editor-harness';
import { native } from './helpers/native-adapter';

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

/** A track with one clip, on beat 4 at the tempo of the engine there is. */
const trackAt = (start: number) => {
  const clip = createClipFromSeconds({ audioBuffer: makeAudioBuffer(9), start, duration: 1 });
  return createTrack({ name: 't', timebase: 'ticks', clips: [clip] });
};

const oneTempo = (bpm: number): MusicalTime => ({ tempos: [{ tick: 0, bpm }], meters: [] });
/** 90 bpm for a beat, then 60. */
const TWO_TEMPOS: MusicalTime = {
  tempos: [
    { tick: 0, bpm: 90 },
    { tick: 960, bpm: 60 },
  ],
  meters: [],
};
const bpmsOf = (arrangement: Arrangement) => arrangement.musicalTime.tempos.map((t) => t.bpm);

/** An arrangement at `time` with a clip on beat 4, which an engine has played. */
function madeAt(time: number | MusicalTime): Arrangement {
  const musicalTime = typeof time === 'number' ? oneTempo(time) : time;
  const arrangement = createArrangement({ musicalTime });
  const engine = new EditorEngine({ arrangement });
  arrangement.setTracks([trackAt(tempoOf(musicalTime, 960).ticksToSeconds(3840))]);
  engine.dispose();
  return arrangement;
}
/** `adapter`, but it throws at what an engine tells it, until it is told `null`. */
function throwing(adapter: NativePlayoutAdapter, message = 'no tempo') {
  const setMusicalTime = vi.fn((time: MusicalTime | null) => {
    if (time) throw new Error(message);
  });
  return Object.assign(adapter, { setMusicalTime });
}

async function mount(
  options: {
    bpm?: string;
    adapter?: NativePlayoutAdapter;
    arrangement?: Arrangement;
    /** What the page does next, still without an engine. */
    later?: (editor: any) => void;
  } = {}
) {
  const adapter = options.adapter ?? native();
  const editor: any = await mountEditor({
    adapter: adapter as any,
    before: (e: any) => {
      stubPeakPipeline(e);
      if (options.bpm) e.setAttribute('bpm', options.bpm);
      if (options.arrangement) e.arrangement = options.arrangement;
      options.later?.(e);
    },
  });
  editors.push(editor);
  return { editor, adapter };
}

/** Where the clip is drawn and where it is played, in seconds. */
function clipTimes(editor: any, adapter: NativePlayoutAdapter): [number, number] {
  const clip = editor.arrangement.getTracks()[0].clips[0];
  return [clip.start, adapter.transport.tickToTime(clip.startTick)];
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
    editor.arrangement.setMusicalTime({
      ...editor.arrangement.musicalTime,
      meters: [{ tick: 0, numerator: 3, denominator: 4 }],
    });
    const [drawn, heard] = clipTimes(editor, adapter);
    expect(drawn).toBeCloseTo(heard, 8);
    const next = await reinsert(editor);
    for (const at of [0, 960, 5000]) {
      expect(next.transport.tickToTime(at as never)).toBe(
        adapter.transport.tickToTime(at as never)
      );
    }
    expect(next.transport.getMeter()).toEqual({ numerator: 3, denominator: 4 });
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
    editor.secondsToTicks = (s: number) => editor.adapter?.transport.timeToTick(s) ?? s * 1920;
    editor.ticksToSeconds = (t: number) => editor.adapter?.transport.tickToTime(t) ?? t / 1920;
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
  });

  it('the ticks of an annotation are counted in the ppqn of the new adapter', async () => {
    const { editor } = await mount();
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    expect(editor.querySelector('#a').start).toBe(2);
    await reinsert(editor, native({ ppqn: 480 }));
    expect(editor.querySelector('#a').start).toBe(4);
  });

  it('the tempo the new adapter came with is replaced, and the annotations stay', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor } = await mount();
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    const next = await reinsert(editor, native({ tempo: 60 }));
    expect(editor.bpm).toBe(120);
    expect(next.transport.getTempo()).toBe(120);
    expect(editor.querySelector('#a').start).toBe(2);
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('arrangement.setMusicalTime()'));
  });
});

describe('<daw-editor bpm> and the tempo of what it plays', () => {
  it('without bpm: the tempo of the arrangement', async () => {
    const { editor, adapter } = await mount({ arrangement: madeAt(140) });
    expect(editor.bpm).toBe(140);
    expectClipAt(editor, adapter, (2 * 120) / 140);
  });

  it('with bpm: the arrangement handed in keeps its own tempo; set after it, the clips move (#1344)', async () => {
    const { editor, adapter } = await mount({ arrangement: madeAt(140), bpm: '100' });
    expect(editor.bpm).toBe(140);
    expect(editor.getAttribute('bpm')).toBe('100');
    expectClipAt(editor, adapter, (2 * 120) / 140);
    editor.bpm = 100;
    expect(editor.engine.getState().bpm).toBe(100);
    expectClipAt(editor, adapter, 2.4);
  });

  it('a bpm does not replace several tempos: they stay, with a warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const arrangement = madeAt(TWO_TEMPOS);
    const [{ start }] = arrangement.getTracks()[0].clips;
    const { editor, adapter } = await mount({ arrangement });
    editor.setAttribute('bpm', '100');
    expect(bpmsOf(arrangement)).toEqual([90, 60]);
    expectClipAt(editor, adapter, start!);
    expect(warn.mock.calls).toEqual([
      [expect.stringMatching(/bpm 100 ignored: .*2 tempos.*arrangement\.setMusicalTime\(\)/)],
    ]);
    expect(editor.bpm).toBe(90);
  });

  it('an adapter that throws on the tempos after a swap: no engine, and the next one gets them', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, adapter } = await mount();
    const errors: any[] = [];
    editor.addEventListener('daw-error', (e: CustomEvent) => errors.push(e.detail));
    throwing(adapter, 'no tempos');
    const arrangement = madeAt(TWO_TEMPOS);
    const [{ start }] = arrangement.getTracks()[0].clips;
    editor.arrangement = arrangement;
    expect(errors.map(({ operation, error }) => [operation, error.message])).toEqual([
      ['engine', 'no tempos'],
    ]);
    expect(editor.engine).toBeNull();
    expect(arrangement.getTracks()[0].clips[0].start).toBe(start);
    const next = await reinsert(editor);
    expect(bpmsOf(arrangement)).toEqual([90, 60]);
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
    const adapter = throwing(native());
    const tries = () => adapter.setMusicalTime.mock.calls.filter(([time]) => time).length;
    await reinsert(editor, adapter);
    expect(errors).toEqual(['engine']);
    for (const count of [1, 2]) {
      await editor.play();
      await tick(4);
      expect(errors).toEqual(['engine', ...Array(count).fill('play')]);
      expect(tries()).toBe(1 + count);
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
    const { setMusicalTime } = adapter;
    throwing(adapter);
    const { editor } = await mount({ adapter, arrangement: madeAt(90), bpm: '100' });
    expect(editor.engine).toBeNull();
    Object.assign(adapter, { setMusicalTime });
    editor.removeAttribute('bpm');
    editor.arrangement = madeAt(150);
    await editor.ready();
    expect(editor.bpm).toBe(150);
    expectClipAt(editor, adapter, 1.6);
  });

  it('several tempos refuse a bpm: annotations stay with the clips, also after undo and redo', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor } = await mount();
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
    expect(bpmsOf(editor.arrangement)).toEqual([90, 60]);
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

  it('with both tick callbacks the bpm the page gives is shown, until they go', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor } = await mount({ bpm: '100' });
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    editor.secondsToTicks = (s: number) => s * 1600;
    editor.ticksToSeconds = (t: number) => t / 1600;
    editor.engine.setTempo(80);
    expect(editor.bpm).toBe(80);
    editor.bpm = 110;
    expect(editor.bpm).toBe(110);
    expect(editor.engine.getState().bpm).toBe(80);
    editor.secondsToTicks = undefined;
    editor.ticksToSeconds = undefined;
    expect(editor.bpm).toBe(80);
    expect(editor.querySelector('#a').start).toBe(3);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a swap: each arrangement at its own tempo, and at 120 where it has none', async () => {
    const { editor, adapter } = await mount({ arrangement: madeAt(90) });
    const second = madeAt({
      ...oneTempo(140),
      meters: [{ tick: 0, numerator: 3, denominator: 4 }],
    });
    editor.arrangement = second;
    expect(editor.bpm).toBe(140);
    expectClipAt(editor, adapter, (2 * 120) / 140);
    expect(adapter.transport.getMeter().numerator).toBe(3);
    editor.arrangement = madeAt(75);
    expect(editor.bpm).toBe(75);
    expect(adapter.transport.getMeter().numerator).toBe(4);
    editor.bpm = 100;
    editor.arrangement = second;
    expect(editor.bpm).toBe(140);
    expectClipAt(editor, adapter, (2 * 120) / 140);
    editor.arrangement = createArrangement();
    expect(editor.bpm).toBe(120);
    expect(adapter.transport.getTempo()).toBe(120);
    expect(bpmsOf(editor.arrangement)).toEqual([]);
    editor.setAttribute('bpm', '100');
    editor.removeAttribute('bpm');
    expect(editor.bpm).toBe(120);
  });

  it('with both tick callbacks bpm is for display: neither the arrangement nor the adapter gets it', async () => {
    const editor: any = await mountEditor({
      adapter: native() as any,
      before: (e: any) => {
        e.arrangement = createArrangement({ musicalTime: oneTempo(90) });
        e.secondsToTicks = (s: number) => s * 1440;
        e.ticksToSeconds = (t: number) => t / 1440;
        e.bpm = 100;
      },
    });
    editors.push(editor);
    expect(editor.adapter.transport.getTempo()).toBe(90);
    expect(editor.bpm).toBe(100);
  });

  it('one bpm again after several tempos: clips and annotations come back', async () => {
    const { editor, adapter } = await mount({ bpm: '100' });
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    editor.arrangement.setTracks([trackAt(2.4)]);
    await tick(2);
    editor.engine.setTempo(60, 960);
    expectClipAt(editor, adapter, 3.6);
    expect(editor.querySelector('#a').start).toBeCloseTo(3.6, 8);
    editor.arrangement.setMusicalTime(oneTempo(100));
    expectClipAt(editor, adapter, 2.4);
    expect(editor.querySelector('#a').start).toBeCloseTo(2.4, 8);
    editor.bpm = 120;
    expectClipAt(editor, adapter, 2);
  });

  it('the last change of the tempo wins, over a new engine too', async () => {
    const { editor } = await mount({ bpm: '100' });
    editor.arrangement.setTracks([trackAt(2.4)]);
    editor.engine.setTempo(80);
    const next = await reinsert(editor);
    expect(editor.bpm).toBe(80);
    expectClipAt(editor, next, 3);
    // Between two engines: the page's, then the app's, then the page's.
    const parent = editor.parentNode;
    editor.remove();
    await tick(2);
    editor.bpm = 60;
    expect(editor.bpm).toBe(60);
    editor.arrangement.setMusicalTime(oneTempo(75));
    editor.bpm = 120;
    expect(editor.bpm).toBe(120);
    const last = native();
    editor.adapter = last;
    parent.appendChild(editor);
    await tick(2);
    expect(editor.bpm).toBe(120);
    expectClipAt(editor, last, 2);
    // And the app's last.
    editor.remove();
    await tick(2);
    editor.bpm = 60;
    editor.arrangement.setMusicalTime(oneTempo(150));
    editor.adapter = native();
    parent.appendChild(editor);
    await tick(2);
    expect(editor.bpm).toBe(150);
  });

  it('clearing the tempos gives 120, over a new engine and between two', async () => {
    const { editor, adapter } = await mount({ bpm: '90' });
    editor.arrangement.setMusicalTime({ tempos: [], meters: [] });
    expect([editor.bpm, adapter.transport.getTempo()]).toEqual([120, 120]);
    const next = await reinsert(editor);
    expect([editor.bpm, next.transport.getTempo()]).toEqual([120, 120]);
    expect(bpmsOf(editor.arrangement)).toEqual([]);
    // Between two engines.
    editor.remove();
    await tick(2);
    editor.arrangement.setMusicalTime({ tempos: [], meters: [] });
    expect(editor.bpm).toBe(120);
  });

  it('out of the page a bpm is the tempo of the arrangement there is, and of no other', async () => {
    const { editor } = await mount({ bpm: '90' });
    const first = editor.arrangement;
    const parent = editor.parentNode;
    editor.remove();
    await tick(2);
    editor.bpm = 80;
    expect(bpmsOf(first)).toEqual([80]);
    editor.arrangement = createArrangement();
    expect(editor.bpm).toBe(120);
    editor.arrangement = createArrangement({ musicalTime: oneTempo(70) });
    expect(editor.bpm).toBe(70);
    const adapter = native();
    editor.adapter = adapter;
    parent.appendChild(editor);
    await tick(2);
    expect([editor.bpm, adapter.transport.getTempo()]).toEqual([70, 70]);
  });

  it('out of the page the properties read what the arrangement got meanwhile', async () => {
    const { editor } = await mount({ bpm: '90', later: (e: any) => (e.timeSignature = [3, 4]) });
    editor.remove();
    await tick(2);
    const meters = [
      { tick: 0, numerator: 7, denominator: 4 },
      { tick: 6720, numerator: 2, denominator: 4 },
    ];
    editor.arrangement.setMusicalTime({ ...oneTempo(60), meters });
    expect(editor.timeSignature).toEqual([7, 4]);
    expect(editor.meterEntries).toEqual(meters);
    expect(editor.bpm).toBe(60);
    // Cleared there: the list is the arrangement's, not one the page set.
    editor.arrangement.setMusicalTime({ ...oneTempo(60), meters: [] });
    editor.arrangement.setMusicalTime({ ...oneTempo(60), meters });
    editor.meterEntries = null;
    expect(editor.meterEntries).toBeUndefined();
  });

  it('a ppqn the page sets before the first engine counts the ticks of annotations', async () => {
    const editor: any = document.createElement('daw-editor');
    stubPeakPipeline(editor);
    editor.arrangement = createArrangement({ musicalTime: oneTempo(120) });
    editor.innerHTML =
      '<daw-annotation-track><daw-annotation start-tick="1920" end-tick="3840"></daw-annotation></daw-annotation-track>';
    editors.push(editor);
    document.body.appendChild(editor);
    await tick(4);
    const annotation = editor.querySelector('daw-annotation');
    expect([annotation.start, annotation.end]).toEqual([1, 2]);
    editor.ppqn = 480;
    expect([annotation.start, annotation.end]).toEqual([2, 4]);
  });

  it('between two engines an annotation given ticks only is counted in the ppqn of the page', async () => {
    const editor: any = await mountEditor({ adapter: native() as any, before: stubPeakPipeline });
    editors.push(editor);
    editor.arrangement.setMusicalTime(oneTempo(60) as any);
    editor.remove();
    await tick(2);
    editor.ppqn = 480;
    expect(editor._annotationTicksToSeconds(960)).toBe(2);
    expect(editor._annotationSecondsToTicks(2)).toBe(960);
  });

  it('before the first engine an arrangement put in has the annotations at its tempo', async () => {
    const editor: any = await mountEditor({ adapter: null as any, before: stubPeakPipeline });
    editors.push(editor);
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="3840" end-tick="5760"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    expect(editor.querySelector('#a').start).toBe(2);
    editor.arrangement = createArrangement({ musicalTime: oneTempo(60) });
    expect(editor.querySelector('#a').start).toBe(4);
  });

  it('out of the page the editor updates for what is set on it, and for the way back', async () => {
    const { editor } = await mount();
    editor.remove();
    await editor.updateComplete;
    const updated = vi.spyOn(editor, 'updated');
    editor.timeSignature = [3, 4];
    await editor.updateComplete;
    editor.timeSignature = [4, 4];
    await editor.updateComplete;
    const olds = updated.mock.calls.map(([map]: any) => map.get('timeSignature'));
    expect(olds.filter(Boolean)).toEqual([
      [4, 4],
      [3, 4],
    ]);
  });

  it("before the first engine bpm and timeSignature are the arrangement's at once", async () => {
    const arrangement = createArrangement({ musicalTime: oneTempo(140) });
    const { editor, adapter } = await mount({
      arrangement,
      later: (e: any) => {
        e.bpm = 100;
        e.timeSignature = [3, 4];
        const meters = [{ tick: 0, numerator: 3, denominator: 4 }];
        expect(arrangement.musicalTime).toMatchObject({ ...oneTempo(100), meters });
      },
    });
    expect(adapter.transport.getTempo()).toBe(100);
    expect(editor.timeSignature).toEqual([3, 4]);
    const other = await mount({
      bpm: '100',
      later: (e: any) => e.arrangement.setMusicalTime(oneTempo(60)),
    });
    expect(other.editor.bpm).toBe(60);
    expect(other.adapter.transport.getTempo()).toBe(60);
  });

  it('a build that fails changes no tempo and no time signature', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const meters = [
      { tick: 0, numerator: 4, denominator: 4 },
      { tick: 3840, numerator: 7, denominator: 4 },
    ];
    const { editor } = await mount();
    editor.arrangement.setMusicalTime({ ...TWO_TEMPOS, meters });
    const broken = throwing(native({ ppqn: 480 }));
    Object.defineProperty(broken, 'setPpqn', { value: undefined });
    await reinsert(editor, broken);
    expect(editor.engine).toBeNull();
    expect([editor.bpm, editor.ppqn, editor.meterEntries]).toEqual([90, 960, meters]);
    const next = await reinsert(editor);
    expect(editor.arrangement.musicalTime).toMatchObject({ ...TWO_TEMPOS, meters });
    expect(next.transport.getMeter(3840 as never).numerator).toBe(7);
  });

  it('an engine that fails on its tracks: the lists it counted in its ticks read as before', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const meters = [4, 7].map((numerator, i) => ({ tick: i * 3840, numerator, denominator: 4 }));
    const arrangement = createArrangement({
      tracks: [trackAt(2)],
      musicalTime: { ...oneTempo(140), meters },
    });
    new EditorEngine({ arrangement, ppqn: 960 }).dispose();
    const broken = native({ ppqn: 480 });
    broken.setTracks = () => {
      throw new Error('no tracks');
    };
    Object.defineProperty(broken, 'setPpqn', { value: undefined });
    const { editor } = await mount({ arrangement, adapter: broken });
    expect(editor.engine).toBeNull();
    expect([editor.bpm, editor.ppqn, editor.meterEntries]).toEqual([140, 960, meters]);
    await reinsert(editor);
    expect(arrangement.musicalTime.meters).toEqual(meters);
  });

  it('the 120 bpm that is set over none wins too, though nothing is announced', async () => {
    const editor: any = document.createElement('daw-editor');
    editors.push(editor);
    stubPeakPipeline(editor);
    editor.setAttribute('bpm', '100');
    document.body.appendChild(editor);
    editor.arrangement.setMusicalTime(oneTempo(120));
    const adapter = native();
    editor.adapter = adapter;
    expect(editor.bpm).toBe(120);
    expect(adapter.transport.getTempo()).toBe(120);
  });

  it('a bpm that is removed is 120, without an engine too', async () => {
    const { editor } = await mount({ arrangement: madeAt(90) });
    editor.remove();
    await tick(2);
    editor.setAttribute('bpm', '70');
    editor.timeSignature = [5, 4];
    expect([editor.bpm, editor.timeSignature]).toEqual([70, [5, 4]]);
    editor.removeAttribute('bpm');
    editor.timeSignature = null;
    expect([editor.bpm, editor.timeSignature]).toEqual([120, [4, 4]]);
  });

  it('annotations are at every tempo of the arrangement before the first engine', async () => {
    const editor: any = await mountEditor({
      adapter: null as any,
      before: (e: any) => {
        stubPeakPipeline(e);
        e.arrangement = createArrangement({ musicalTime: TWO_TEMPOS });
      },
    });
    editors.push(editor);
    const lane = document.createElement('daw-annotation-track');
    lane.innerHTML = '<daw-annotation id="a" start-tick="960" end-tick="1920"></daw-annotation>';
    editor.appendChild(lane);
    await tick(2);
    const a = editor.querySelector('#a');
    expect(a.start).toBeCloseTo(60 / 90, 8);
    expect(a.end).toBeCloseTo(60 / 90 + 1, 8);
    editor.adapter = native();
    await tick(2);
    expect(a.end).toBeCloseTo(60 / 90 + 1, 8);
  });

  it('a tempo the arrangement got between two engines is drawn: the editor updates for its bpm', async () => {
    const { editor } = await mount();
    const changed = vi.spyOn(editor, 'updated');
    editor.arrangement.setMusicalTime(oneTempo(90));
    await reinsert(editor);
    await editor.updateComplete;
    expect(changed.mock.calls.some(([map]: any) => map.get('bpm') === 120)).toBe(true);
    expect(editor.bpm).toBe(90);
  });

  it('with tick callbacks and no bpm: the number shown is the tempo of the arrangement', async () => {
    const { transport } = native();
    const editor: any = await mountEditor({
      adapter: native() as any,
      before: (e: any) => {
        stubPeakPipeline(e);
        e.arrangement = createArrangement({ musicalTime: oneTempo(90) });
        e.secondsToTicks = (s: number) => transport.timeToTick(s);
        e.ticksToSeconds = (t: number) => transport.tickToTime(t as never);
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
    const broken = throwing(native({ ppqn: 480 }));
    Object.defineProperty(broken, 'setPpqn', { value: undefined });
    await reinsert(editor, broken);
    expect(editor.engine).toBeNull();
    expect(editor.ppqn).toBe(960);
    expect(editor.querySelector('#a').start).toBe(start);
  });
});

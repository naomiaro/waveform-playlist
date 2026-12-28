/**
 * dawcore's number attributes and an invalid value (#980). Two rules:
 * - a value that only changes how something is drawn follows the native rule
 *   (`<canvas height="abc">` draws 150): the default is drawn, the property
 *   reports it, and the text is read leniently, as `<meter>` / `<canvas>` do;
 * - a value that places or mixes something is refused with a warning and the
 *   previous value is kept (the maintainer's choice), and only text that is
 *   all a number is taken, as `<input type=range>` does.
 * In both the attribute keeps the page's text.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { DEFAULT_CLIP_HEADER_HEIGHT, DEFAULT_WAVE_HEIGHT } from '@waveform-playlist/core';
import {
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
} from './helpers/editor-harness';
import type { Arrangement } from '@waveform-playlist/engine';
import type { DawEditorElement } from '../elements/daw-editor';

const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const originalAttachInternals = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = () => ({ states: new Set<string>() });
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-annotation');
  await import('../elements/daw-annotation-track');
  await import('../elements/daw-player');
  await import('../elements/daw-piano-roll');
});

afterAll(() => {
  proto.attachInternals = originalAttachInternals;
});

const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) el.remove();
  vi.restoreAllMocks();
});

type El = HTMLElement & { updateComplete: Promise<boolean> } & Record<string, unknown>;

function make(tag: string): El {
  const el = document.createElement(tag) as El;
  document.body.appendChild(el);
  mounted.push(el);
  return el;
}

const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

/** The "is invalid" warnings (a lone tick attribute also warns once that it is half-configured). */
const invalidWarnings = (warn: ReturnType<typeof silence>): string[] =>
  warn.mock.calls.map((call) => String(call[0])).filter((text) => text.includes(' is invalid'));

/** [tag, attribute, property, default, a valid text, what it means] */
const DRAWN: Array<[string, string, string, number, string, number]> = [
  ['daw-editor', 'wave-height', 'waveHeight', DEFAULT_WAVE_HEIGHT, '64px', 64],
  ['daw-editor', 'bar-width', 'barWidth', 1, '2.5', 2.5],
  ['daw-editor', 'bar-gap', 'barGap', 0, '1e0', 1],
  ['daw-editor', 'clip-header-height', 'clipHeaderHeight', DEFAULT_CLIP_HEADER_HEIGHT, '30.9', 30],
  ['daw-editor', 'samples-per-pixel', 'samplesPerPixel', 1024, '512 spp', 512],
  ['daw-editor', 'ticks-per-pixel', 'ticksPerPixel', 24, '48', 48],
  ['daw-player', 'wave-height', 'waveHeight', DEFAULT_WAVE_HEIGHT, '64', 64],
  ['daw-player', 'bar-width', 'barWidth', 1, '3px', 3],
  ['daw-player', 'bar-gap', 'barGap', 0, '.5', 0.5],
  ['daw-piano-roll', 'samples-per-pixel', 'samplesPerPixel', 1024, '512', 512],
  ['daw-piano-roll', 'sample-rate', 'sampleRate', 48000, '44100Hz', 44100],
];

describe.each(DRAWN)(
  '<%s %s>: the native rule',
  (tag, attribute, property, fallback, validText, valid) => {
    it('reads the text leniently, as <meter> / <canvas> do', async () => {
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      expect(el[property]).toBe(valid);
      expect(el.getAttribute(attribute)).toBe(validText);
    });

    it('an invalid attribute draws the default (not the previous value), warns and keeps the text', async () => {
      const warn = silence();
      const el = make(tag);
      el.setAttribute(attribute, validText);
      for (const text of ['abc', '-5', '']) {
        el.setAttribute(attribute, text);
        await el.updateComplete;
        expect(el[property]).toBe(fallback);
        expect(el.getAttribute(attribute)).toBe(text);
      }
      expect(warn).toHaveBeenCalledTimes(3);
      expect(String(warn.mock.calls[0][0])).toContain(
        `<${tag}> ${attribute} the string "abc" is invalid`
      );
    });

    it('removing the attribute draws the default, without a warning', async () => {
      const warn = silence();
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      el.removeAttribute(attribute);
      await el.updateComplete;
      expect(el[property]).toBe(fallback);
      expect(warn).not.toHaveBeenCalled();
    });

    it('a property set of NaN draws the default and writes no attribute', async () => {
      silence();
      const el = make(tag);
      el[property] = valid;
      el[property] = NaN;
      await el.updateComplete;
      expect(el[property]).toBe(fallback);
      expect(el.hasAttribute(attribute)).toBe(false);
    });
  }
);

// Core's rules (#1161): 0 and Infinity cannot be drawn, as React's <WaveformViewOptions> refuses them.
describe.each([
  ['daw-editor', 'bar-width', 'barWidth', 1, ['0', 'Infinity', '1e400']],
  ['daw-player', 'bar-width', 'barWidth', 1, ['0', 'Infinity', '1e400']],
  ['daw-editor', 'bar-gap', 'barGap', 0, ['-0.5', 'Infinity', '1e400']],
  ['daw-editor', 'wave-height', 'waveHeight', DEFAULT_WAVE_HEIGHT, ['0', '2147483648']],
] as const)(
  '<%s %s> refuses what core cannot draw',
  (tag, attribute, property, fallback, texts) => {
    it.each(texts)('%s draws the default', async (text) => {
      silence();
      const el = make(tag);
      el.setAttribute(attribute, text);
      await el.updateComplete;
      expect(el[property]).toBe(fallback);
    });
  }
);

describe('<daw-player playback-rate>', () => {
  it('text that is not a number plays at 1; any finite number is handed to the audio element (#1185)', async () => {
    const warn = silence();
    const el = make('daw-player');
    // No src: no audio element yet to refuse a rate, so each is kept for it.
    const cases: Array<[string, number]> = [
      ['1.5x', 1.5],
      ['abc', 1],
      ['', 1],
      ['-5', -5],
      ['12.5', 12.5],
      ['Infinity', 1],
    ];
    for (const [text, rate] of cases) {
      el.setAttribute('playback-rate', text);
      await el.updateComplete;
      expect(el.playbackRate).toBe(rate);
      expect(el.getAttribute('playback-rate')).toBe(text);
    }
    expect(warn).toHaveBeenCalledTimes(3);
  });
});

/** [tag, attribute, property, default after removal, a valid text, what it means] */
const DATA: Array<[string, string, string, number | null, string, number]> = [
  ['daw-annotation', 'start', 'start', 0, '1.5', 1.5],
  ['daw-annotation', 'end', 'end', 0, '2', 2],
  ['daw-annotation', 'start-tick', 'startTick', null, '480', 480],
  ['daw-annotation', 'end-tick', 'endTick', null, '960', 960],
  ['daw-audio-clip', 'start', 'start', 0, '1.5', 1.5],
  ['daw-audio-clip', 'duration', 'duration', 0, '2.25', 2.25],
  ['daw-audio-clip', 'offset', 'offset', 0, '.5', 0.5],
  ['daw-audio-clip', 'gain', 'gain', 1, '0.8', 0.8],
  ['daw-midi-clip', 'start', 'start', 0, '1.5', 1.5],
  ['daw-midi-clip', 'duration', 'duration', 0, '2.25', 2.25],
  ['daw-midi-clip', 'offset', 'offset', 0, '.5', 0.5],
  ['daw-midi-clip', 'midi-channel', 'midiChannel', null, '9', 9],
  ['daw-midi-clip', 'midi-program', 'midiProgram', null, '40', 40],
  ['daw-audio-clip', 'fade-in', 'fadeIn', 0, '0.25', 0.25],
  ['daw-audio-clip', 'fade-out', 'fadeOut', 0, '1', 1],
  ['daw-track', 'volume', 'volume', 1, '0.5', 0.5],
  ['daw-track', 'pan', 'pan', 0, '-0.5', -0.5],
  ['daw-editor', 'bpm', 'bpm', 120, '96', 96],
  ['daw-editor', 'ppqn', 'ppqn', 960, '480', 480],
];

describe.each(DATA)(
  '<%s %s>: refused, the previous value kept',
  (tag, attribute, property, fallback, validText, valid) => {
    it('takes text that is all a number', async () => {
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      expect(el[property]).toBe(valid);
    });

    it('refuses invalid text with a warning, keeps the previous value and the page text', async () => {
      const warn = silence();
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      // "12o" and "2,5": a typo after the digits is refused too (strict, as
      // <input type=range>), never read as the leading number.
      const invalid = ['abc', '-5', '', validText + 'o', '2,5', ' ' + validText];
      for (const text of invalid) {
        el.setAttribute(attribute, text);
        await el.updateComplete;
        expect(el[property]).toBe(valid);
        expect(el.getAttribute(attribute)).toBe(text);
      }
      const warnings = invalidWarnings(warn);
      expect(warnings).toHaveLength(invalid.length);
      expect(warnings[0]).toBe(
        `[dawcore] <${tag}> ${attribute} the string "abc" is invalid — ignored`
      );
    });

    it('a property set of NaN is refused', async () => {
      silence();
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      el[property] = NaN;
      expect(el[property]).toBe(valid);
    });

    it('a property set of undefined is refused (a typo such as cfg.strat moves nothing)', async () => {
      const warn = silence();
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      el[property] = undefined;
      expect(el[property]).toBe(valid);
      expect(invalidWarnings(warn)).toHaveLength(1);
    });

    it('removing the attribute goes back to the default', async () => {
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      el.removeAttribute(attribute);
      await el.updateComplete;
      expect(el[property]).toBe(fallback);
    });
  }
);

describe('data ranges', () => {
  /** [tag, attribute, property, a valid text, what it means, a text outside the range] */
  it.each([
    ['daw-track', 'pan', 'pan', '0.5', 0.5, '1.5'],
    ['daw-track', 'volume', 'volume', '2', 2, '-0.1'],
    ['daw-midi-clip', 'midi-channel', 'midiChannel', '9', 9, '16'],
    ['daw-midi-clip', 'midi-channel', 'midiChannel', '9', 9, '3.5'],
    ['daw-midi-clip', 'midi-program', 'midiProgram', '40', 40, '128'],
    ['daw-annotation', 'start-tick', 'startTick', '480', 480, '480.5'],
    ['daw-annotation', 'start-tick', 'startTick', '480', 480, '99999999999999999999'],
    ['daw-editor', 'bpm', 'bpm', '90', 90, '0'],
    ['daw-editor', 'ppqn', 'ppqn', '480', 480, '0'],
    ['daw-editor', 'ppqn', 'ppqn', '480', 480, '480.5'],
  ])('<%s %s="%s"> refuses', async (tag, attribute, property, validText, valid, outside) => {
    const warn = silence();
    const el = make(tag);
    el.setAttribute(attribute, validText);
    await el.updateComplete;
    el.setAttribute(attribute, outside);
    await el.updateComplete;
    expect(el[property]).toBe(valid);
    expect(invalidWarnings(warn)).toHaveLength(1);
  });
});

describe('<daw-annotation start> / <daw-annotation end> write no attribute (#983)', () => {
  it.each(['start', 'end'])(
    "after a refused text, a set of the %s keeps the page's text",
    async (key) => {
      silence();
      const el = make('daw-annotation');
      el[key] = 5;
      await el.updateComplete;
      el.setAttribute(key, 'abc');
      await el.updateComplete;
      expect(el.getAttribute(key)).toBe('abc');
      expect(el[key]).toBe(5);
      el[key] = 6;
      await el.updateComplete;
      expect(el[key]).toBe(6);
      expect(el.getAttribute(key)).toBe('abc');
    }
  );

  it('a set that leaves the value as it was fires no daw-annotation-update', async () => {
    // The update event is the track's: the element is live in a track.
    const track = make('daw-annotation-track');
    const el = document.createElement('daw-annotation') as unknown as El;
    el.setAttribute('start', '2');
    el.setAttribute('end', '4'); // an end before the start is refused (#960)
    track.appendChild(el);
    await new Promise((r) => setTimeout(r, 0));
    const events: Event[] = [];
    el.addEventListener('daw-annotation-update', (e) => events.push(e));
    el.start = 2;
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toHaveLength(0);
    el.start = 3;
    await new Promise((r) => setTimeout(r, 0));
    expect(events).toHaveLength(1);
    expect(el.getAttribute('start')).toBe('2');
  });

  it('writes nothing on connect', async () => {
    const el = make('daw-annotation');
    await el.updateComplete;
    expect(el.hasAttribute('start')).toBe(false);
    expect(el.hasAttribute('end')).toBe(false);
  });
});

describe('a live element: a refused value reaches nothing', () => {
  type Editor = El & {
    _arrangement: Arrangement;
    _engine: { setTempo: (bpm: number) => void } | null;
  };

  async function mountLive(): Promise<Editor> {
    stubFetch({ '/a.wav': 'ok' });
    const editor = await mountEditor({
      adapter: makeFakeAdapter().adapter,
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="A" volume="0.8" pan="0.25"><daw-audio-clip src="/a.wav" start="0.5" duration="1" gain="0.9"></daw-audio-clip></daw-track>',
    });
    mounted.push(editor);
    await settle(editor);
    return editor as unknown as Editor;
  }

  it('<daw-track volume="12o"> and pan="abc" change no mix and make no undo step', async () => {
    const editor = await mountLive();
    const track = editor.querySelector('daw-track') as unknown as El & { trackId: string };
    const warn = silence();
    const mixer = editor._arrangement.getMixer();
    const canUndo = editor._arrangement.canUndo;
    track.setAttribute('volume', '12o');
    track.setAttribute('pan', 'abc');
    expect(editor._arrangement.getMixer()).toBe(mixer);
    expect(editor._arrangement.canUndo).toBe(canUndo);
    expect(track.volume).toBe(0.8);
    expect(track.pan).toBe(0.25);
    expect(warn).toHaveBeenCalledTimes(2);
    // A valid value is still a request.
    track.setAttribute('volume', '0.3');
    expect(editor._arrangement.getMixer().get(track.trackId)?.volume).toBe(0.3);
  });

  it('<daw-audio-clip start="2,5"> and gain="NaN" change no clip and make no undo step', async () => {
    const editor = await mountLive();
    const clip = editor.querySelector('daw-audio-clip') as unknown as El;
    const warn = silence();
    const tracks = editor._arrangement.getTracks();
    const canUndo = editor._arrangement.canUndo;
    clip.setAttribute('start', '2,5');
    clip.setAttribute('gain', 'NaN');
    clip.duration = NaN;
    expect(editor._arrangement.getTracks()).toBe(tracks);
    expect(editor._arrangement.canUndo).toBe(canUndo);
    expect(clip.start).toBe(0.5);
    expect(clip.gain).toBe(0.9);
    expect(clip.duration).toBe(1);
    expect(warn).toHaveBeenCalledTimes(3);
  });

  it('an adapter without a ppqn leaves the page ppqn to the editor and the engine, with a warning naming the adapter', async () => {
    const warn = silence();
    const adapter = makeFakeAdapter().adapter;
    (adapter as { ppqn: unknown }).ppqn = undefined;
    const editor = await mountEditor({
      adapter,
      before: (e) => {
        stubPeakPipeline(e);
        e.setAttribute('ppqn', '480');
      },
    });
    mounted.push(editor);
    await settle(editor);
    expect(editor.ppqn).toBe(480);
    const engine = (editor as unknown as { _engine: { getState(): { ppqn: number } } })._engine;
    expect(engine.getState().ppqn).toBe(480);
    expect(invalidWarnings(warn)).toHaveLength(0);
    expect(warn.mock.calls.map((c) => String(c[0]))).toContain(
      "[dawcore] the adapter's ppqn undefined is not a whole number from 1 to 2^53 - 1; <daw-editor> keeps 480"
    );
  });

  it.each([0, 480.5, 2 ** 53])(
    'an adapter with an invalid ppqn (%s) keeps the page ppqn on both editor and engine (#985)',
    async (badPpqn) => {
      const warn = silence();
      const adapter = makeFakeAdapter().adapter;
      (adapter as { ppqn: unknown }).ppqn = badPpqn;
      const editor = await mountEditor({
        adapter,
        before: (e) => {
          stubPeakPipeline(e);
          e.setAttribute('ppqn', '480');
        },
      });
      mounted.push(editor);
      await settle(editor);
      expect(editor.ppqn).toBe(480);
      const engine = (editor as unknown as { _engine: { getState(): { ppqn: number } } })._engine;
      expect(engine.getState().ppqn).toBe(480);
      expect(invalidWarnings(warn)).toHaveLength(0);
      expect(warn.mock.calls.map((c) => String(c[0]))).toContain(
        `[dawcore] the adapter's ppqn ${badPpqn} is not a whole number from 1 to 2^53 - 1; <daw-editor> keeps 480`
      );
    }
  );

  it('editor.updateTrack reads a string as the attribute and null as the default', async () => {
    const editor = await mountLive();
    const track = editor.querySelector('daw-track') as unknown as El & { trackId: string };
    const api = editor as unknown as { updateTrack: (id: string, p: object) => void };
    api.updateTrack(track.trackId, { volume: '0.5', pan: null });
    const mix = editor._arrangement.getMixer().get(track.trackId);
    expect(mix?.volume).toBe(0.5);
    expect(mix?.pan).toBe(0);
  });

  it('editor.updateTrack checks a waiting track the same way (element and declaration)', async () => {
    const warn = silence();
    const editor = await mountEditor({
      adapter: null,
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="A" volume="0.8"></daw-track>',
    });
    mounted.push(editor);
    await settle(editor);
    const api = editor as unknown as {
      updateTrack: (id: string, p: object) => void;
      addTrack: (c: object) => Promise<string>;
      _pending: Map<string, { mix?: { volume: number; pan: number } }>;
    };
    const track = editor.querySelector('daw-track') as unknown as El & { trackId: string };
    api.updateTrack(track.trackId, { volume: 'abc', pan: '0.3' });
    expect(track.volume).toBe(0.8);
    expect(track.pan).toBe(0.3);
    void api.addTrack({ volume: 'abc', pan: 2 }).catch(() => {});
    const declared = [...api._pending.entries()].find(([, entry]) => entry.mix)!;
    expect(declared[1].mix).toMatchObject({ volume: 1, pan: 0 });
    api.updateTrack(declared[0], { volume: '0.2', pan: 'x' });
    expect(api._pending.get(declared[0])!.mix).toMatchObject({ volume: 0.2, pan: 0 });
    expect(invalidWarnings(warn)).toEqual([
      '[dawcore] editor.updateTrack volume the string "abc" is invalid — ignored',
      '[dawcore] editor.addTrack volume the string "abc" is invalid — ignored',
      '[dawcore] editor.addTrack pan 2 is invalid — ignored',
      '[dawcore] editor.updateTrack pan the string "x" is invalid — ignored',
    ]);
  });

  it('editor.addTrack names a midi field in its warning; updateClip checks fadeIn like any number', async () => {
    const editor = await mountLive();
    const warn = silence();
    const api = editor as unknown as {
      addTrack: (c: object) => Promise<string>;
      updateClip: (c: string, p: object) => void;
    };
    void api.addTrack({ kind: 'midi', midi: { notes: [], channel: 20 } }).catch(() => {});
    const clip = editor.querySelector('daw-audio-clip') as unknown as El & { clipId: string };
    api.updateClip(clip.clipId, { fadeIn: 'abc' });
    expect(invalidWarnings(warn)).toEqual([
      '[dawcore] editor.addTrack midi channel 20 is invalid — ignored',
      '[dawcore] editor.updateClip fadeIn the string "abc" is invalid — ignored',
    ]);
  });

  it('editor.updateTrack drops an invalid volume and pan with a warning, and applies the rest', async () => {
    const editor = await mountLive();
    const track = editor.querySelector('daw-track') as unknown as El & { trackId: string };
    const warn = silence();
    (editor as unknown as { updateTrack: (id: string, p: object) => void }).updateTrack(
      track.trackId,
      { volume: 'abc', pan: 5, muted: true }
    );
    const mix = editor._arrangement.getMixer().get(track.trackId);
    expect(mix?.volume).toBe(0.8);
    expect(mix?.pan).toBe(0.25);
    expect(mix?.muted).toBe(true);
    expect(invalidWarnings(warn)).toEqual([
      '[dawcore] editor.updateTrack volume the string "abc" is invalid — ignored',
      '[dawcore] editor.updateTrack pan 5 is invalid — ignored',
    ]);
  });

  it('editor.updateClip drops an invalid start with a warning, and applies the gain', async () => {
    const editor = await mountLive();
    const clip = editor.querySelector('daw-audio-clip') as unknown as El & { clipId: string };
    const warn = silence();
    (editor as unknown as { updateClip: (c: string, p: object) => void }).updateClip(clip.clipId, {
      start: NaN,
      gain: 0.5,
    });
    expect(clip.start).toBe(0.5);
    expect(clip.gain).toBe(0.5);
    expect(invalidWarnings(warn)).toEqual([
      '[dawcore] editor.updateClip start NaN is invalid — ignored',
    ]);
  });

  it('editor.addTrack and addClip give an invalid number its default, with a warning', async () => {
    const editor = await mountLive();
    const warn = silence();
    stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
    const api = editor as unknown as {
      addTrack: (c: object) => Promise<string>;
      addClip: (t: string, c: object) => Promise<string>;
      tracks: Array<{
        trackId: string;
        volume: number;
        pan: number;
        clips: Array<{ start: number; gain: number }>;
      }>;
    };
    const trackId = await api.addTrack({
      volume: NaN,
      pan: 0.5,
      clips: [{ src: '/b.wav', start: 'abc', duration: 1, gain: 0.7 }],
    });
    await settle(editor as unknown as DawEditorElement);
    const added = api.tracks.find((t) => t.trackId === trackId)!;
    expect(added.volume).toBe(1);
    expect(added.pan).toBe(0.5);
    expect(added.clips[0].start).toBe(0);
    expect(added.clips[0].gain).toBe(0.7);
    await api.addClip(trackId, { src: '/b.wav', start: 2, duration: 1, gain: -1 });
    await settle(editor as unknown as DawEditorElement);
    const second = api.tracks.find((t) => t.trackId === trackId)!.clips.find((c) => c.start === 2)!;
    expect(second.gain).toBe(1);
    expect(invalidWarnings(warn)).toEqual([
      '[dawcore] editor.addTrack volume NaN is invalid — ignored',
      '[dawcore] editor.addTrack clip start the string "abc" is invalid — ignored',
      '[dawcore] editor.addClip gain -1 is invalid — ignored',
    ]);
  });

  it('<daw-editor bpm="12o"> sends no tempo to the engine', async () => {
    const editor = await mountLive();
    const setTime = vi.spyOn(editor._arrangement, 'setMusicalTime');
    silence();
    editor.setAttribute('bpm', '12o');
    await editor.updateComplete;
    expect(setTime).not.toHaveBeenCalled();
    expect(editor.bpm).toBe(120);
    editor.setAttribute('bpm', '90');
    expect(setTime).toHaveBeenCalledTimes(1);
    expect(editor._arrangement.musicalTime.tempos).toMatchObject([{ tick: 0, bpm: 90 }]);
  });
});

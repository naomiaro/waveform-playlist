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
import {
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
} from './helpers/editor-harness';
import type { Arrangement } from '@waveform-playlist/engine';

const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const originalAttachInternals = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = () => ({ states: new Set<string>() });
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-annotation');
  await import('../elements/daw-player');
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
  ['daw-editor', 'wave-height', 'waveHeight', 128, '64px', 64],
  ['daw-editor', 'bar-width', 'barWidth', 1, '2.5', 2.5],
  ['daw-editor', 'bar-gap', 'barGap', 0, '1e0', 1],
  ['daw-editor', 'clip-header-height', 'clipHeaderHeight', 20, '24.9', 24],
  ['daw-editor', 'samples-per-pixel', 'samplesPerPixel', 1024, '512 spp', 512],
  ['daw-editor', 'ticks-per-pixel', 'ticksPerPixel', 24, '48', 48],
  ['daw-player', 'wave-height', 'waveHeight', 128, '64', 64],
  ['daw-player', 'bar-width', 'barWidth', 1, '3px', 3],
  ['daw-player', 'bar-gap', 'barGap', 0, '.5', 0.5],
  ['daw-clip', 'fade-in', 'fadeIn', 0, '0.25s', 0.25],
  ['daw-clip', 'fade-out', 'fadeOut', 0, '1', 1],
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
      expect(String(warn.mock.calls[0][0])).toContain(`<${tag}> ${attribute} "abc" is invalid`);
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

describe('<daw-player playback-rate>', () => {
  it('text that is not a number plays at 1, a number outside 0.25-4 is clamped', async () => {
    const warn = silence();
    const el = make('daw-player');
    const cases: Array<[string, number]> = [
      ['1.5x', 1.5],
      ['abc', 1],
      ['', 1],
      ['-5', 0.25],
      ['12.5', 4],
    ];
    for (const [text, rate] of cases) {
      el.setAttribute('playback-rate', text);
      await el.updateComplete;
      expect(el.playbackRate).toBe(rate);
      expect(el.getAttribute('playback-rate')).toBe(text);
    }
    expect(warn).toHaveBeenCalledTimes(4);
  });
});

/** [tag, attribute, property, default after removal, a valid text, what it means] */
const DATA: Array<[string, string, string, number | null, string, number]> = [
  ['daw-annotation', 'start', 'start', 0, '1.5', 1.5],
  ['daw-annotation', 'end', 'end', 0, '2', 2],
  ['daw-annotation', 'start-tick', 'startTick', null, '480', 480],
  ['daw-annotation', 'end-tick', 'endTick', null, '960', 960],
  ['daw-clip', 'start', 'start', 0, '1.5', 1.5],
  ['daw-clip', 'duration', 'duration', 0, '2.25', 2.25],
  ['daw-clip', 'offset', 'offset', 0, '.5', 0.5],
  ['daw-clip', 'gain', 'gain', 1, '0.8', 0.8],
  ['daw-clip', 'midi-channel', 'midiChannel', null, '9', 9],
  ['daw-clip', 'midi-program', 'midiProgram', null, '40', 40],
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
      expect(warnings[0]).toBe(`[dawcore] <${tag}> ${attribute} "abc" is invalid — ignored`);
    });

    it('a property set of NaN is refused', async () => {
      silence();
      const el = make(tag);
      el.setAttribute(attribute, validText);
      await el.updateComplete;
      el[property] = NaN;
      expect(el[property]).toBe(valid);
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
  it.each([
    ['daw-track', 'pan', '1.5'],
    ['daw-clip', 'midi-channel', '16'],
    ['daw-clip', 'midi-channel', '3.5'],
    ['daw-clip', 'midi-program', '128'],
    ['daw-annotation', 'start-tick', '480.5'],
    ['daw-editor', 'bpm', '0'],
    ['daw-editor', 'ppqn', '0'],
  ])('<%s %s="%s"> is refused', async (tag, attribute, text) => {
    const warn = silence();
    const el = make(tag);
    el.setAttribute(attribute, text);
    await el.updateComplete;
    expect(warn).toHaveBeenCalledTimes(1);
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
      html: '<daw-track name="A" volume="0.8" pan="0.25"><daw-clip src="/a.wav" start="0.5" duration="1" gain="0.9"></daw-clip></daw-track>',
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

  it('<daw-clip start="2,5"> and gain="NaN" change no clip and make no undo step', async () => {
    const editor = await mountLive();
    const clip = editor.querySelector('daw-clip') as unknown as El;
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

  it('<daw-editor bpm="12o"> sends no tempo to the engine', async () => {
    const editor = await mountLive();
    const setTempo = vi.spyOn(editor._engine!, 'setTempo');
    silence();
    editor.setAttribute('bpm', '12o');
    await editor.updateComplete;
    expect(setTempo).not.toHaveBeenCalled();
    expect(editor.bpm).toBe(120);
    editor.setAttribute('bpm', '90');
    expect(setTempo).toHaveBeenCalledWith(90);
  });
});

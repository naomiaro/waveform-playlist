/**
 * The editor's warnings name a refused value with core's `shownValue`
 * (#1156): a string that holds a number is named as a string, a value of
 * another type by its type. One case per warning a page can reach.
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach } from 'vitest';
import { makeFakeAdapter, mountEditor, settle, stubPeakPipeline } from './helpers/editor-harness';
import { declaredPanLaw } from '../utils/track-mix';

const proto = HTMLElement.prototype as unknown as { attachInternals?: () => unknown };
const originalAttachInternals = proto.attachInternals;

beforeAll(async () => {
  proto.attachInternals = () => ({ states: new Set<string>() });
  await import('../elements/daw-editor');
});

afterAll(() => {
  proto.attachInternals = originalAttachInternals;
});

const mounted: HTMLElement[] = [];
afterEach(() => {
  for (const el of mounted.splice(0)) el.remove();
  vi.restoreAllMocks();
});

interface Editor extends HTMLElement {
  setTimeFormat(format: never): void;
  seekTo(time: never): void;
  addTrack(config: object): Promise<string>;
}

const silence = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
const texts = (warn: ReturnType<typeof silence>): string[] =>
  warn.mock.calls.map((call) => String(call[0]));

async function mount(): Promise<Editor> {
  const editor = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    before: stubPeakPipeline,
  });
  mounted.push(editor);
  await settle(editor);
  return editor as unknown as Editor;
}

describe("the editor's warnings name a refused value with shownValue", () => {
  it('timeFormat', async () => {
    const editor = await mount();
    const warn = silence();
    editor.setTimeFormat('mm' as never);
    expect(texts(warn)[0]).toMatch(
      /^\[dawcore\] timeFormat: invalid format the string "mm" ignored\./
    );
  });

  it('seekTo', async () => {
    const editor = await mount();
    const warn = silence();
    editor.seekTo('2' as never);
    expect(texts(warn)).toContain('[dawcore] seekTo: ignoring non-finite time the string "2"');
  });

  it("addTrack's kind", async () => {
    const editor = await mount();
    const warn = silence();
    await editor.addTrack({ kind: 'video' });
    expect(texts(warn)).toContain(
      `[dawcore] addTrack: kind the string "video" is not a track kind ('audio' or 'midi'); using "audio"`
    );
  });

  it('<daw-track pan-law>', () => {
    const warn = silence();
    expect(declaredPanLaw('Stereo')).toBe('auto');
    expect(texts(warn)).toEqual([
      '[dawcore] <daw-track pan-law> must be "mono", "stereo" or "auto", got the string "Stereo"',
    ]);
  });
});

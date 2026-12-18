// A clip's `startTick` decides its place when there is one. A start the page
// sets on a live clip writes the tick too, as `arrangement.moveClip()` does:
// the old tick put the clip back at the next tempo change, and the beats view
// drew it at its old place.
import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest';
import type { AudioClip } from '@waveform-playlist/core';
import { isLoadingClip } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

const editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

type Editor = HTMLElement & {
  _arrangement: Arrangement;
  bpm: number;
  updateComplete: Promise<boolean>;
  updateClip(clipId: string, partial: Record<string, unknown>): void;
  addTrack(config: Record<string, unknown>): Promise<string>;
  undo(): void;
  redo(): void;
};

// 960 ticks a quarter at 120 bpm.
const TICKS_PER_SECOND = 1920;

async function setup(kind: 'audio' | 'midi', adapterFields: Record<string, unknown> = {}) {
  stubFetch({ '/a.wav': 'ok' });
  const fake = makeFakeAdapter({ sampleRate: 48000 });
  Object.assign(fake.adapter, adapterFields);
  const mounted = await mountEditor({
    adapter: fake.adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('scale-mode', 'beats');
    },
    html:
      kind === 'audio'
        ? '<daw-track><daw-clip src="/a.wav" start="0" duration="1"></daw-clip></daw-track>'
        : '',
  });
  const editor = mounted as unknown as Editor;
  editors.push(editor);
  await settle(mounted);
  if (kind === 'midi') {
    const midiNotes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    await editor.addTrack({ kind: 'midi', clips: [{ midiNotes, start: 0, duration: 1 }] });
  }
  await editor.updateComplete;
  const clip = () => {
    const held = editor._arrangement.getTracks()[0].clips[0];
    if (isLoadingClip(held)) throw new Error('still loading');
    return held as AudioClip;
  };
  const drawnLeft = async () => {
    await editor.updateComplete;
    const box = editor.shadowRoot!.querySelector<HTMLElement>(
      '.clip-container[data-clip-id="' + clip().id + '"]'
    )!;
    return parseFloat(box.style.left);
  };
  return { editor, clip, drawnLeft };
}

const placeOf = ({ start, startTick }: AudioClip) => ({ start, startTick });

describe.each(['audio', 'midi'] as const)(
  'a new start of a live %s clip moves its tick',
  (kind) => {
    it('updateClip(): the tick moveClip() gives; a tempo change keeps the place in the music', async () => {
      const { editor, clip } = await setup(kind);

      editor.updateClip(clip().id, { start: 0.5 });
      const set = placeOf(clip());
      expect(set).toEqual({ start: 0.5, startTick: 0.5 * TICKS_PER_SECOND });

      editor.undo();
      editor._arrangement.moveClip(clip().id, 0.5);
      expect(placeOf(clip())).toEqual(set);

      editor.bpm = 60;
      expect(placeOf(clip())).toEqual({ start: 1, startTick: 0.5 * TICKS_PER_SECOND });
    });

    it('the beats view draws it at the new place', async () => {
      const { editor, clip, drawnLeft } = await setup(kind);
      expect(await drawnLeft()).toBe(0);

      editor.updateClip(clip().id, { start: 0.5 });

      // 24 ticks a pixel by default.
      expect(await drawnLeft()).toBe((0.5 * TICKS_PER_SECOND) / 24);
    });

    it('an Undo and a Redo bring back the tick with the start', async () => {
      const { editor, clip } = await setup(kind);
      editor.updateClip(clip().id, { start: 0.5 });

      editor.undo();
      expect(placeOf(clip())).toEqual({ start: 0, startTick: 0 });
      editor.redo();
      expect(placeOf(clip())).toEqual({ start: 0.5, startTick: 0.5 * TICKS_PER_SECOND });
    });

    it('a start equal to the one held keeps the start and the tick as they are', async () => {
      const { editor, clip } = await setup(kind);
      // A tick between two whole ones: the tick of its start would be rounded or computed anew.
      const track = editor._arrangement.getTracks()[0];
      editor._arrangement.updateTrack(track.id, (t) => ({
        ...t,
        clips: [{ ...clip(), start: 0.5, startTick: 961 }],
      }));

      editor.updateClip(clip().id, { start: 0.5 + 1e-12, gain: 0.5 });

      expect(clip().gain).toBe(0.5);
      expect(placeOf(clip())).toEqual({ start: 0.5, startTick: 961 });
    });

    it('a tempo map with two tempos: the tick is the one of the map', async () => {
      // 120 bpm for the first second, then 60.
      const secondsToTicks = (s: number) => (s <= 1 ? s * 1920 : 1920 + (s - 1) * 960);
      const ticksToSeconds = (t: number) => (t <= 1920 ? t / 1920 : 1 + (t - 1920) / 960);
      const { editor, clip } = await setup(kind, { secondsToTicks, ticksToSeconds });

      editor.updateClip(clip().id, { start: 2 });

      expect(placeOf(clip())).toEqual({ start: 2, startTick: 2880 });
    });
  }
);

it('<daw-clip start> set on a live clip moves the tick too', async () => {
  const { editor, clip } = await setup('audio');
  const el = editor.querySelector('daw-clip') as unknown as { start: number };

  el.start = 0.5;
  await tick();

  expect(placeOf(clip())).toEqual({ start: 0.5, startTick: 0.5 * TICKS_PER_SECOND });
});

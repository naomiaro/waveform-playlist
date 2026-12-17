/* eslint-disable @typescript-eslint/no-explicit-any */
// #489: a clip's declared fades reach the arrangement's LoadingClip and
// loaded AudioClip; updateClip and live <daw-clip> sets change them, and
// zero means no fade at all.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { isLoadingClip } from '@waveform-playlist/core';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import type { FakeAdapter } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../index');
});

let editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  vi.restoreAllMocks();
});

const clipOf = (editor: any, index = 0) =>
  editor._arrangement.getTracks()[0].clips[index] as {
    id: string;
    fadeIn?: { duration: number; type?: string };
    fadeOut?: { duration: number; type?: string };
  };

async function mount(
  html: string,
  options: { hold?: string } = {}
): Promise<{
  editor: any;
  fake: FakeAdapter;
  held?: { resolve: () => void; reject: (error: Error) => void };
}> {
  const fake = makeFakeAdapter();
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
  const held = options.hold ? fake.holdDecode(options.hold) : undefined;
  const editor = await mountEditor({
    adapter: fake.adapter,
    html,
    before: (e) => stubPeakPipeline(e),
  });
  editors.push(editor);
  return { editor, fake, held };
}

const CLIP_WITH_FADES =
  '<daw-track name="T"><daw-clip src="/a.wav" start="0" duration="2" ' +
  'fade-in="0.5" fade-out="1" fade-type="sCurve"></daw-clip></daw-track>';

describe('clip fades in the arrangement (#489)', () => {
  it('carries <daw-clip> fade attributes into the LoadingClip and the loaded AudioClip', async () => {
    const { editor, held } = await mount(CLIP_WITH_FADES, { hold: '/a.wav' });
    const clipEl = editor.querySelector('daw-clip') as any;
    const loading = clipOf(editor);
    expect(isLoadingClip(loading as never)).toBe(true);
    expect(loading.fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(loading.fadeOut).toEqual({ duration: 1, type: 'sCurve' });
    expect(clipEl.fadeIn).toBe(0.5);
    expect(clipEl.fadeOut).toBe(1);
    expect(clipEl.fadeType).toBe('sCurve');
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0.5,
      fadeOut: 1,
      fadeType: 'sCurve',
    });

    held!.resolve();
    await settle(editor);
    const loaded = clipOf(editor);
    expect(isLoadingClip(loaded as never)).toBe(false);
    expect(loaded.fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(loaded.fadeOut).toEqual({ duration: 1, type: 'sCurve' });
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0.5,
      fadeOut: 1,
      fadeType: 'sCurve',
    });
  });

  it('a zero fade stays no fade object, and the declared fade type remains readable', async () => {
    const { editor, held } = await mount(
      '<daw-track name="T"><daw-clip src="/a.wav" duration="1" fade-in="0" fade-out="0" fade-type="sCurve"></daw-clip></daw-track>',
      { hold: '/a.wav' }
    );
    const clipEl = editor.querySelector('daw-clip') as any;
    const loading = clipOf(editor);
    expect(loading.fadeIn).toBeUndefined();
    expect(loading.fadeOut).toBeUndefined();
    expect('fadeIn' in loading).toBe(false);
    expect('fadeOut' in loading).toBe(false);
    expect(clipEl.fadeIn).toBe(0);
    expect(clipEl.fadeOut).toBe(0);
    expect(clipEl.fadeType).toBe('sCurve');

    held!.resolve();
    await settle(editor);
    const loaded = clipOf(editor);
    expect(loaded.fadeIn).toBeUndefined();
    expect(loaded.fadeOut).toBeUndefined();
  });

  it('a live clip with no fade keeps its declared fade type for a fade added later', async () => {
    const { editor } = await mount(
      '<daw-track name="T"><daw-clip src="/a.wav" duration="1" fade-type="sCurve"></daw-clip></daw-track>'
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    expect(clipEl.fadeType).toBe('sCurve');
    clipEl.setAttribute('fade-in', '0.5');
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
  });

  it('updateClip changes fades on a loading clip, one undo step, and its audio arrives with them', async () => {
    const { editor, held } = await mount(
      '<daw-track name="T"><daw-clip src="/a.wav" duration="2"></daw-clip></daw-track>',
      { hold: '/a.wav' }
    );
    const clipEl = editor.querySelector('daw-clip') as any;
    editor.updateClip(clipEl.clipId, { fadeIn: 0.25, fadeOut: 0.5, fadeType: 'logarithmic' });
    let clip = clipOf(editor);
    expect(clip.fadeIn).toEqual({ duration: 0.25, type: 'logarithmic' });
    expect(clip.fadeOut).toEqual({ duration: 0.5, type: 'logarithmic' });
    expect(clipEl.fadeIn).toBe(0.25);
    expect(clipEl.fadeOut).toBe(0.5);
    expect(clipEl.fadeType).toBe('logarithmic');
    expect(clipEl.getAttribute('fade-in')).toBeNull();
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0.25,
      fadeOut: 0.5,
      fadeType: 'logarithmic',
    });

    editor._arrangement.undo();
    clip = clipOf(editor);
    expect(clip.fadeIn).toBeUndefined();
    expect(clip.fadeOut).toBeUndefined();
    expect(clipEl.fadeIn).toBe(0);
    editor._arrangement.redo();
    clip = clipOf(editor);
    expect(clip.fadeIn).toEqual({ duration: 0.25, type: 'logarithmic' });
    expect(clip.fadeOut).toEqual({ duration: 0.5, type: 'logarithmic' });

    held!.resolve();
    await settle(editor);
    const loaded = clipOf(editor);
    expect(isLoadingClip(loaded as never)).toBe(false);
    expect(loaded.fadeIn).toEqual({ duration: 0.25, type: 'logarithmic' });
    expect(loaded.fadeOut).toEqual({ duration: 0.5, type: 'logarithmic' });
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0.25,
      fadeOut: 0.5,
      fadeType: 'logarithmic',
    });
  });

  it('updateClip changes fades on a loaded clip, clears one at 0, and the adapter sees them', async () => {
    const { editor, fake } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const clipId = clipEl.clipId;
    const updateTrack = fake.adapter.updateTrack as unknown as {
      mockClear: () => void;
      mock: {
        lastCall?: [string, { clips: Array<{ id: string; fadeIn?: unknown; fadeOut?: unknown }> }];
      };
    };
    updateTrack.mockClear();

    editor.updateClip(clipId, { fadeIn: 0.25, fadeOut: 0.5, fadeType: 'exponential' });
    let clip = clipOf(editor);
    expect(clip.fadeIn).toEqual({ duration: 0.25, type: 'exponential' });
    expect(clip.fadeOut).toEqual({ duration: 0.5, type: 'exponential' });
    expect(clipEl.fadeIn).toBe(0.25);
    expect(clipEl.fadeOut).toBe(0.5);
    expect(clipEl.fadeType).toBe('exponential');
    expect(clipEl.getAttribute('fade-in')).toBe('0.5');
    expect(clipEl.getAttribute('fade-out')).toBe('1');
    expect(clipEl.getAttribute('fade-type')).toBe('sCurve');
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0.25,
      fadeOut: 0.5,
      fadeType: 'exponential',
    });
    const handed = updateTrack.mock.lastCall?.[1];
    expect(handed?.clips.find((c) => c.id === clipId)).toMatchObject({
      fadeIn: { duration: 0.25, type: 'exponential' },
      fadeOut: { duration: 0.5, type: 'exponential' },
    });

    editor.updateClip(clipId, { fadeType: 'sCurve' });
    clip = clipOf(editor);
    expect(clip.fadeIn).toEqual({ duration: 0.25, type: 'sCurve' });
    expect(clip.fadeOut).toEqual({ duration: 0.5, type: 'sCurve' });

    editor.updateClip(clipId, { fadeIn: 0 });
    clip = clipOf(editor);
    expect(clip.fadeIn).toBeUndefined();
    expect(clip.fadeOut).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(clipEl.fadeIn).toBe(0);
    expect(clipEl.fadeOut).toBe(0.5);
    expect(clipEl.fadeType).toBe('sCurve');
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0,
      fadeOut: 0.5,
      fadeType: 'sCurve',
    });
  });

  it('live <daw-clip> fade property and attribute sets are undoable arrangement changes', async () => {
    const { editor } = await mount(
      '<daw-track name="T"><daw-clip src="/a.wav" duration="2" fade-in="0.2" fade-type="linear"></daw-clip></daw-track>'
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;

    clipEl.setAttribute('fade-type', 'sCurve');
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.2, type: 'sCurve' });
    expect(clipEl.getAttribute('fade-type')).toBe('sCurve');

    clipEl.fadeOut = 0.4;
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.4, type: 'sCurve' });
    expect(clipEl.getAttribute('fade-out')).toBeNull();

    clipEl.fadeIn = 0;
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(clipEl.fadeIn).toBe(0);
    expect(clipEl.getAttribute('fade-in')).toBe('0.2');

    editor._arrangement.undo();
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.2, type: 'sCurve' });
    expect(clipEl.fadeIn).toBe(0.2);
  });

  it('fades survive engine trim, zoom/mono redraws and split, keeping the existing split rule', async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipId = clipOf(editor).id;

    editor._arrangement.trimClip(clipId, 'right', -0.25);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'sCurve' });

    editor.mono = true;
    editor.samplesPerPixel = 512;
    await tick();
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'sCurve' });

    editor._arrangement.splitClip(clipId, 0.75);
    const left = clipOf(editor, 0);
    const right = clipOf(editor, 1);
    expect(left.id).toBe(clipId);
    expect(left.fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(left.fadeOut).toBeUndefined();
    expect(right.fadeIn).toBeUndefined();
    expect(right.fadeOut).toEqual({ duration: 1, type: 'sCurve' });
  });

  it('carries fades on a MIDI clip and updateClip changes them', async () => {
    const { editor } = await mount(
      '<daw-track name="M" kind="midi"><daw-clip duration="1" fade-in="0.25" fade-type="sCurve"></daw-clip></daw-track>'
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    clipEl.midiNotes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    await tick(2);
    await settle(editor);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.25, type: 'sCurve' });
    editor.updateClip(clipEl.clipId, { fadeIn: 0.1, fadeOut: 0.2, fadeType: 'exponential' });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.1, type: 'exponential' });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.2, type: 'exponential' });
    expect(clipEl.fadeIn).toBe(0.1);
    expect(clipEl.fadeOut).toBe(0.2);
  });
});

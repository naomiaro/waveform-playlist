/* eslint-disable @typescript-eslint/no-explicit-any */
// #489: a clip's declared fades reach the arrangement's LoadingClip and
// loaded AudioClip, each fade with its own curve type; updateClip and live
// <daw-clip> sets change only the fades they name, and zero means no fade.
import { describe, it, expect, beforeAll, afterEach, vi } from 'vitest';
import { DEFAULT_FADE_TYPE, isLoadingClip } from '@waveform-playlist/core';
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

/** A curve type other than the default, for a type that is not what an untyped fade reads. */
const OTHER_TYPE = DEFAULT_FADE_TYPE === 'sCurve' ? 'logarithmic' : 'sCurve';

beforeAll(async () => {
  await import('../index');
});

let editors: HTMLElement[] = [];
afterEach(() => {
  for (const editor of editors.splice(0)) editor.remove();
  restoreFetch();
  vi.restoreAllMocks();
});

type FadeShape = { duration: number; type?: string };
const clipOf = (editor: any, index = 0) =>
  editor._arrangement.getTracks()[0].clips[index] as {
    id: string;
    gain?: number;
    start: number;
    fadeIn?: FadeShape;
    fadeOut?: FadeShape;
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

const track = (clip: string) => '<daw-track name="T">' + clip + '</daw-track>';
const CLIP_WITH_FADES = track(
  '<daw-clip src="/a.wav" start="0" duration="2" fade-in="0.5" fade-out="1" ' +
    'fade-in-type="sCurve" fade-out-type="exponential"></daw-clip>'
);
const PLAIN_CLIP = track('<daw-clip src="/a.wav" duration="2"></daw-clip>');

const warnSpy = () => vi.spyOn(console, 'warn').mockImplementation(() => {});
const warned = (spy: ReturnType<typeof warnSpy>, text: string) =>
  spy.mock.calls.some((call) => String(call[0]).includes(text));

describe('clip fades in the arrangement (#489)', () => {
  it('carries each fade with its own type into the LoadingClip and the loaded AudioClip', async () => {
    const { editor, held } = await mount(CLIP_WITH_FADES, { hold: '/a.wav' });
    const clipEl = editor.querySelector('daw-clip') as any;
    const loading = clipOf(editor);
    expect(isLoadingClip(loading as never)).toBe(true);
    expect(loading.fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(loading.fadeOut).toEqual({ duration: 1, type: 'exponential' });
    expect(clipEl.fadeIn).toBe(0.5);
    expect(clipEl.fadeOut).toBe(1);
    expect(clipEl.fadeInType).toBe('sCurve');
    expect(clipEl.fadeOutType).toBe('exponential');
    expect('fadeType' in clipEl).toBe(false);
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0.5,
      fadeOut: 1,
      fadeInType: 'sCurve',
      fadeOutType: 'exponential',
    });
    expect('fadeType' in editor.tracks[0].clips[0]).toBe(false);

    held!.resolve();
    await settle(editor);
    const loaded = clipOf(editor);
    expect(isLoadingClip(loaded as never)).toBe(false);
    expect(loaded.fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(loaded.fadeOut).toEqual({ duration: 1, type: 'exponential' });
  });

  it('a fade declared with no type has no type field, and reads as DEFAULT_FADE_TYPE', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-in="0.5"></daw-clip>')
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);
    expect(clipEl.fadeOutType).toBe(DEFAULT_FADE_TYPE);
  });

  it('a clip with only a fade-out reads its own type, not a fade-in one', async () => {
    const { editor } = await mount(
      track(
        '<daw-clip src="/a.wav" duration="2" fade-out="1" fade-out-type="exponential"></daw-clip>'
      )
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'exponential' });
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);
    expect(clipEl.fadeOutType).toBe('exponential');
    expect(editor.tracks[0].clips[0]).toMatchObject({
      fadeIn: 0,
      fadeInType: DEFAULT_FADE_TYPE,
      fadeOut: 1,
      fadeOutType: 'exponential',
    });
  });

  it('a type declared where that fade has no length waits for one, with a warning: no fade yet', async () => {
    const warn = warnSpy();
    const { editor, held } = await mount(
      track(
        `<daw-clip src="/a.wav" duration="1" fade-in="0" fade-in-type="${OTHER_TYPE}" ` +
          'fade-out-type="exponential"></daw-clip>'
      ),
      { hold: '/a.wav' }
    );
    const clipEl = editor.querySelector('daw-clip') as any;
    const loading = clipOf(editor);
    expect('fadeIn' in loading).toBe(false);
    expect('fadeOut' in loading).toBe(false);
    expect(warned(warn, `fade-in-type "${OTHER_TYPE}" waits for a fade-in longer than 0`)).toBe(
      true
    );
    expect(warned(warn, 'fade-out-type "exponential" waits for a fade-out longer than 0')).toBe(
      true
    );
    // The live properties read the arrangement: no fade, which reads the default type.
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);
    expect(clipEl.fadeOutType).toBe(DEFAULT_FADE_TYPE);

    held!.resolve();
    await settle(editor);
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(clipOf(editor).fadeOut).toBeUndefined();
  });

  it('a type set from code on a live clip with no such fade is refused: nothing changes, nothing is kept', async () => {
    const { editor } = await mount(PLAIN_CLIP);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const tracksBefore = editor._arrangement.getTracks();
    const warn = warnSpy();

    clipEl.fadeInType = OTHER_TYPE;
    editor.updateClip(clipEl.clipId, { fadeOutType: 'linear' });

    expect(editor._arrangement.getTracks()).toBe(tracksBefore);
    expect(editor._arrangement.canUndo).toBe(false);
    expect(warned(warn, `fadeInType "${OTHER_TYPE}" is ignored`)).toBe(true);
    expect(warned(warn, 'fadeOutType "linear" is ignored')).toBe(true);
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);
    expect(clipEl.fadeOutType).toBe(DEFAULT_FADE_TYPE);

    // No copy of the refused types waits anywhere for a fade added later.
    clipEl.fadeIn = 0.5;
    editor.updateClip(clipEl.clipId, { fadeOut: 0.25 });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.25 });
  });

  it('setting the type a property already reads is a silent no-op', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-out="1"></daw-clip>')
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const tracks = editor._arrangement.getTracks();
    const warn = warnSpy();
    // `clip.fadeInType = clip.fadeInType`, through a variable for no-self-assign.
    const { fadeInType, fadeOutType } = clipEl;
    clipEl.fadeInType = fadeInType;
    clipEl.fadeOutType = fadeOutType;
    clipEl.fadeInType = DEFAULT_FADE_TYPE;
    clipEl.fadeOutType = null;
    editor.updateClip(clipEl.clipId, {
      fadeInType: DEFAULT_FADE_TYPE,
      fadeOutType: DEFAULT_FADE_TYPE,
    });
    expect(editor._arrangement.getTracks()).toBe(tracks);
    expect(editor._arrangement.canUndo).toBe(false);
    expect(warn).not.toHaveBeenCalled();
  });

  it('attributes decide: a type attribute without its fade waits, and applies when a length arrives', async () => {
    const warn = warnSpy();
    const { editor } = await mount(
      track(
        `<daw-clip src="/a.wav" duration="2" fade-in-type="${OTHER_TYPE}" ` +
          'fade-out-type="exponential"></daw-clip>'
      )
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(warned(warn, `fade-in-type "${OTHER_TYPE}" waits for a fade-in`)).toBe(true);

    // A length from the attribute, the property or updateClip: the declared type.
    clipEl.setAttribute('fade-in', '0.5');
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: OTHER_TYPE });
    clipEl.fadeOut = 0.25;
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.25, type: 'exponential' });
    editor.updateClip(clipEl.clipId, { fadeIn: 0, fadeOut: 0 });
    editor.updateClip(clipEl.clipId, { fadeOut: 0.75 });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.75, type: 'exponential' });
    // A type the request names wins.
    editor.updateClip(clipEl.clipId, { fadeIn: 0.2, fadeInType: 'linear' });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.2, type: 'linear' });
    // A fade that has a type keeps it when its length changes.
    clipEl.fadeIn = 0.3;
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.3, type: 'linear' });

    // A type attribute set on the live clip while it has no such fade waits too.
    editor.updateClip(clipEl.clipId, { fadeOut: 0 });
    clipEl.setAttribute('fade-out-type', 'linear');
    expect(warned(warn, 'fade-out-type "linear" waits for a fade-out')).toBe(true);
    expect(clipOf(editor).fadeOut).toBeUndefined();
    clipEl.fadeOut = 1;
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'linear' });

    // Re-entry from the attributes gives the same: fade-in 0.5 (the
    // attribute), with its declared type; no fade-out attribute, no fade-out.
    const trackEl = editor.querySelector('daw-track');
    trackEl.remove();
    await settle(editor);
    editor.appendChild(trackEl);
    await tick(2);
    await settle(editor);
    const again = clipOf(editor);
    expect(again.fadeIn).toEqual({ duration: 0.5, type: OTHER_TYPE });
    expect(again.fadeOut).toBeUndefined();
  });

  it('a waiting type is handed over only with a length above 0: a 0 length or another edit warns nothing', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-in-type="sCurve"></daw-clip>')
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const warn = warnSpy();
    editor.updateClip(clipEl.clipId, { fadeIn: 0 });
    clipEl.fadeIn = 0;
    clipEl.setAttribute('fade-in', '0');
    editor.updateClip(clipEl.clipId, { gain: 0.5 });
    clipEl.start = 0.25;
    expect(warn).not.toHaveBeenCalled();
    expect(clipOf(editor).fadeIn).toBeUndefined();
    clipEl.setAttribute('fade-in', '0.5');
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
  });

  it('a default type attribute where there is no fade warns nothing, at load or live', async () => {
    const warn = warnSpy();
    const { editor } = await mount(
      track(`<daw-clip src="/a.wav" duration="2" fade-in-type="${DEFAULT_FADE_TYPE}"></daw-clip>`)
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    clipEl.setAttribute('fade-out-type', DEFAULT_FADE_TYPE);
    expect(warn).not.toHaveBeenCalled();
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(clipOf(editor).fadeOut).toBeUndefined();
  });

  it('a default type attribute on an untyped live fade-in is stored as written, one undo step; from code it is a no-op', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-in="0.5" fade-out="1"></daw-clip>')
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const tracks = editor._arrangement.getTracks();
    clipEl.fadeOutType = DEFAULT_FADE_TYPE;
    expect(editor._arrangement.getTracks()).toBe(tracks);
    clipEl.setAttribute('fade-in-type', DEFAULT_FADE_TYPE);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: DEFAULT_FADE_TYPE });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });
    editor._arrangement.undo();
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a default type attribute on an untyped live fade-out is stored as written, one undo step', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-in="0.5" fade-out="1"></daw-clip>')
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    clipEl.setAttribute('fade-out-type', DEFAULT_FADE_TYPE);
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: DEFAULT_FADE_TYPE });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    editor._arrangement.undo();
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a type attribute on an untyped live fade-out is stored, one undo step; linear from code on an untyped fade is stored too', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-in="0.5" fade-out="1"></daw-clip>')
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    clipEl.setAttribute('fade-out-type', 'sCurve');
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'sCurve' });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    editor._arrangement.undo();
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });
    expect(editor._arrangement.canUndo).toBe(false);

    // 'linear' changes what an untyped fade reads (DEFAULT_FADE_TYPE): it is stored.
    clipEl.fadeInType = 'linear';
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'linear' });
    expect(clipEl.fadeInType).toBe('linear');
  });

  it('a type property set before the clip enters, with no fade declared, is refused and never applies', async () => {
    const warn = warnSpy();
    const clipEl = document.createElement('daw-clip') as any;
    clipEl.setAttribute('src', '/a.wav');
    clipEl.setAttribute('duration', '2');
    clipEl.fadeInType = OTHER_TYPE;
    expect(warned(warn, `fadeInType "${OTHER_TYPE}" is ignored`)).toBe(true);
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);
    const trackEl = document.createElement('daw-track');
    trackEl.appendChild(clipEl);
    const { editor } = await mount('');
    editor.appendChild(trackEl);
    await tick(2);
    await settle(editor);
    clipEl.fadeIn = 0.5;
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
  });

  it('a length and a type given together in one request make the fade, one undo step', async () => {
    const { editor } = await mount(PLAIN_CLIP);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    editor.updateClip(clipEl.clipId, { fadeIn: 0.25, fadeInType: 'sCurve' });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.25, type: 'sCurve' });
    expect(clipOf(editor).fadeOut).toBeUndefined();
    expect(clipEl.fadeInType).toBe('sCurve');
    editor._arrangement.undo();
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('addClip and addTrack configs take per-fade types; a type with no fade is refused', async () => {
    const { editor } = await mount(track(''));
    await settle(editor);
    const trackId = editor._arrangement.getTracks()[0].id;
    const warn = warnSpy();
    const id = await editor.addClip(trackId, {
      src: '/b.wav',
      start: 0,
      fadeIn: 0.5,
      fadeInType: 'sCurve',
      fadeOutType: 'exponential',
    });
    await settle(editor);
    const clip = editor._arrangement.getTracks()[0].clips.find((c: any) => c.id === id);
    expect(clip.fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(clip.fadeOut).toBeUndefined();
    expect(warned(warn, 'fadeOutType "exponential" is ignored')).toBe(true);

    const bogus = await editor.addClip(trackId, {
      src: '/a.wav',
      start: 5,
      fadeIn: 0.5,
      fadeInType: 'bogus' as never,
    });
    await settle(editor);
    const plain = editor._arrangement.getTracks()[0].clips.find((c: any) => c.id === bogus);
    expect(plain.fadeIn).toEqual({ duration: 0.5 });
    expect(warned(warn, 'editor.addClip fadeInType the string "bogus" is invalid')).toBe(true);

    const second = await editor.addTrack({
      clips: [{ src: '/a.wav', fadeOut: 0.5, fadeOutType: 'logarithmic' }],
    });
    await settle(editor);
    const added = editor._arrangement.getTracks().find((t: any) => t.id === second);
    expect(added.clips[0].fadeOut).toEqual({ duration: 0.5, type: 'logarithmic' });
  });

  it('asking for the fade a clip has already changes nothing: no undo step', async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const tracks = editor._arrangement.getTracks();
    clipEl.fadeInType = 'sCurve';
    clipEl.setAttribute('fade-out', '1');
    editor.updateClip(clipEl.clipId, { fadeIn: 0.5, fadeOutType: 'exponential' });
    expect(editor._arrangement.getTracks()).toBe(tracks);
    expect(editor._arrangement.canUndo).toBe(false);
  });

  it('a fade of length 0 the arrangement holds stays as it is through other edits', async () => {
    const { editor } = await mount(PLAIN_CLIP);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const id = clipEl.clipId;
    editor.arrangement.updateTrack(editor._arrangement.getTracks()[0].id, (t: any) => ({
      ...t,
      clips: t.clips.map((c: any) => (c.id === id ? { ...c, fadeIn: { duration: 0 } } : c)),
    }));
    const fadeIn = clipOf(editor).fadeIn;
    editor.updateClip(id, { gain: 0.5 });
    expect(clipOf(editor).fadeIn).toBe(fadeIn);
  });

  it('a request for one fade type changes only that fade, keeping its length', async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const fadeOut = clipOf(editor).fadeOut;
    editor.updateClip(clipEl.clipId, { fadeInType: 'logarithmic' });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'logarithmic' });
    expect(clipOf(editor).fadeOut).toBe(fadeOut);

    const fadeIn = clipOf(editor).fadeIn;
    clipEl.fadeOutType = 'linear';
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'linear' });
    expect(clipOf(editor).fadeIn).toBe(fadeIn);
  });

  it("'linear' asked for is stored as asked; asked again it changes nothing; null takes it off", async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    editor.updateClip(clipEl.clipId, { fadeInType: 'linear' });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'linear' });
    expect(clipEl.fadeInType).toBe('linear');
    expect(editor.tracks[0].clips[0]).toMatchObject({ fadeInType: 'linear' });

    const tracks = editor._arrangement.getTracks();
    clipEl.fadeInType = 'linear';
    editor.updateClip(clipEl.clipId, { fadeInType: 'linear' });
    expect(editor._arrangement.getTracks()).toBe(tracks);

    clipEl.fadeInType = null;
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    editor.updateClip(clipEl.clipId, { fadeOutType: null });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });
  });

  it('a fade-in-type="linear" attribute is kept on the fade as written', async () => {
    const { editor } = await mount(
      track('<daw-clip src="/a.wav" duration="2" fade-in="0.5" fade-in-type="linear"></daw-clip>')
    );
    await settle(editor);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'linear' });
  });

  it('a type property set before the clip enters, with its fade declared, enters with the clip', async () => {
    const clipEl = document.createElement('daw-clip') as any;
    clipEl.setAttribute('src', '/a.wav');
    clipEl.setAttribute('duration', '2');
    clipEl.setAttribute('fade-in', '0.5');
    clipEl.setAttribute('fade-out', '1');
    const warn = warnSpy();
    clipEl.fadeInType = OTHER_TYPE;
    clipEl.fadeOutType = DEFAULT_FADE_TYPE;
    expect(warn).not.toHaveBeenCalled();
    expect(clipEl.fadeInType).toBe(OTHER_TYPE);
    const trackEl = document.createElement('daw-track');
    trackEl.appendChild(clipEl);
    const { editor } = await mount('');
    editor.appendChild(trackEl);
    await tick(2);
    await settle(editor);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: OTHER_TYPE });
    // The default type on a fade that reads it changed nothing: no type.
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });
  });

  it('removing a type attribute, or setting null, takes the type off the fade and keeps its length', async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const fadeOut = clipOf(editor).fadeOut;
    clipEl.removeAttribute('fade-in-type');
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    expect(clipOf(editor).fadeOut).toBe(fadeOut);
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);

    clipEl.fadeOutType = null;
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });
    editor._arrangement.undo();
    editor.updateClip(clipEl.clipId, { fadeOutType: null });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1 });

    editor._arrangement.undo();
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'exponential' });
    editor._arrangement.undo();
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });

    // A null type where there is no fade asks for nothing and warns nothing.
    const warn = warnSpy();
    editor.updateClip(clipEl.clipId, { fadeIn: 0 });
    const tracks = editor._arrangement.getTracks();
    editor.updateClip(clipEl.clipId, { fadeInType: null });
    expect(editor._arrangement.getTracks()).toBe(tracks);
    expect(warn).not.toHaveBeenCalled();
  });

  it('an edit of other fields keeps both fades as they are, mixed types included', async () => {
    const { editor } = await mount(PLAIN_CLIP);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const id = clipEl.clipId;
    // Set through the arrangement, as the React editor or an app would.
    editor.arrangement.updateTrack(editor._arrangement.getTracks()[0].id, (t: any) => ({
      ...t,
      clips: t.clips.map((c: any) =>
        c.id === id
          ? {
              ...c,
              fadeIn: { duration: 0.25, type: 'sCurve' },
              fadeOut: { duration: 0.5, type: 'exponential' },
            }
          : c
      ),
    }));
    const fadeIn = clipOf(editor).fadeIn;
    const fadeOut = clipOf(editor).fadeOut;
    expect(clipEl.fadeInType).toBe('sCurve');
    expect(clipEl.fadeOutType).toBe('exponential');

    editor.updateClip(id, { gain: 0.5 });
    expect(clipOf(editor).gain).toBe(0.5);
    expect(clipOf(editor).fadeIn).toBe(fadeIn);
    expect(clipOf(editor).fadeOut).toBe(fadeOut);

    clipEl.start = 0.5;
    expect(clipOf(editor).start).toBe(0.5);
    expect(clipOf(editor).fadeIn).toBe(fadeIn);
    expect(clipOf(editor).fadeOut).toBe(fadeOut);

    clipEl.setAttribute('name', 'Renamed');
    clipEl.setAttribute('gain', '0.75');
    expect(clipOf(editor).gain).toBe(0.75);
    expect(clipOf(editor).fadeIn).toBe(fadeIn);
    expect(clipOf(editor).fadeOut).toBe(fadeOut);

    // A fade-in length change keeps the fade-in's own type and the fade-out.
    clipEl.setAttribute('fade-in', '0.3');
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.3, type: 'sCurve' });
    expect(clipOf(editor).fadeOut).toBe(fadeOut);

    editor._arrangement.trimClip(id, 'right', -0.25);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.3, type: 'sCurve' });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.5, type: 'exponential' });

    editor._arrangement.splitClip(id, 1);
    expect(clipOf(editor, 0).fadeIn).toEqual({ duration: 0.3, type: 'sCurve' });
    expect(clipOf(editor, 1).fadeOut).toEqual({ duration: 0.5, type: 'exponential' });
  });

  it('unknown fade types are refused with a warning and the previous value is kept', async () => {
    const warn = warnSpy();
    const { editor } = await mount(
      track(
        '<daw-clip src="/a.wav" duration="2" fade-in="0.5" fade-in-type="bogus" ' +
          'fade-out="1" fade-out-type="sCurve"></daw-clip>'
      )
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    // Declared: refused, so the fade enters with no type.
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5 });
    expect(warned(warn, 'fade-in-type the string "bogus" is invalid')).toBe(true);

    const tracks = editor._arrangement.getTracks();
    clipEl.setAttribute('fade-out-type', 'Linear');
    clipEl.fadeOutType = '';
    clipEl.fadeInType = undefined;
    expect(editor._arrangement.getTracks()).toBe(tracks);
    expect(clipEl.fadeOutType).toBe('sCurve');
    expect(warned(warn, 'fade-out-type the string "Linear" is invalid')).toBe(true);
    expect(warned(warn, 'fade-out-type the string "" is invalid')).toBe(true);

    // A method leaves the field out and applies the rest.
    editor.updateClip(clipEl.clipId, { fadeOutType: 'bogus' as never, gain: 0.5 });
    expect(clipOf(editor).gain).toBe(0.5);
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'sCurve' });
    expect(warned(warn, 'editor.updateClip fadeOutType the string "bogus" is invalid')).toBe(true);
  });

  it('an invalid fade length through updateClip is refused and changes nothing', async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    const tracks = editor._arrangement.getTracks();
    const warn = warnSpy();
    editor.updateClip(clipEl.clipId, { fadeOut: -1 });
    editor.updateClip(clipEl.clipId, { fadeOut: 'abc' as never });
    expect(editor._arrangement.getTracks()).toBe(tracks);
    expect(warned(warn, 'editor.updateClip fadeOut')).toBe(true);
    expect(clipEl.fadeOut).toBe(1);
  });

  it('clearing a fade on a clip still loading leaves no fade key, one undo step', async () => {
    const { editor, held } = await mount(CLIP_WITH_FADES, { hold: '/a.wav' });
    const clipEl = editor.querySelector('daw-clip') as any;
    editor.updateClip(clipEl.clipId, { fadeIn: 0 });
    let loading = clipOf(editor);
    expect(isLoadingClip(loading as never)).toBe(true);
    expect('fadeIn' in loading).toBe(false);
    expect(loading.fadeOut).toEqual({ duration: 1, type: 'exponential' });
    clipEl.fadeOut = 0;
    loading = clipOf(editor);
    expect('fadeOut' in loading).toBe(false);
    expect(clipEl.fadeIn).toBe(0);
    expect(clipEl.fadeOut).toBe(0);

    editor._arrangement.undo();
    expect(clipOf(editor).fadeOut).toEqual({ duration: 1, type: 'exponential' });
    editor._arrangement.undo();
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });

    held!.resolve();
    await settle(editor);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.5, type: 'sCurve' });
  });

  it('updateClip changes fades on a loading clip, one undo step, and its audio arrives with them', async () => {
    const { editor, held } = await mount(PLAIN_CLIP, { hold: '/a.wav' });
    const clipEl = editor.querySelector('daw-clip') as any;
    editor.updateClip(clipEl.clipId, {
      fadeIn: 0.25,
      fadeOut: 0.5,
      fadeInType: 'logarithmic',
      fadeOutType: 'sCurve',
    });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.25, type: 'logarithmic' });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.5, type: 'sCurve' });
    expect(clipEl.getAttribute('fade-in')).toBeNull();

    editor._arrangement.undo();
    expect(clipOf(editor).fadeIn).toBeUndefined();
    expect(clipOf(editor).fadeOut).toBeUndefined();
    editor._arrangement.redo();

    held!.resolve();
    await settle(editor);
    const loaded = clipOf(editor);
    expect(isLoadingClip(loaded as never)).toBe(false);
    expect(loaded.fadeIn).toEqual({ duration: 0.25, type: 'logarithmic' });
    expect(loaded.fadeOut).toEqual({ duration: 0.5, type: 'sCurve' });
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

    editor.updateClip(clipId, { fadeIn: 0.25, fadeOut: 0.5 });
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.25, type: 'sCurve' });
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.5, type: 'exponential' });
    expect(clipEl.getAttribute('fade-in')).toBe('0.5');
    const handed = updateTrack.mock.lastCall?.[1];
    expect(handed?.clips.find((c) => c.id === clipId)).toMatchObject({
      fadeIn: { duration: 0.25, type: 'sCurve' },
      fadeOut: { duration: 0.5, type: 'exponential' },
    });

    editor.updateClip(clipId, { fadeIn: 0 });
    expect('fadeIn' in clipOf(editor)).toBe(false);
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.5, type: 'exponential' });
    expect(clipEl.fadeIn).toBe(0);
    expect(clipEl.fadeInType).toBe(DEFAULT_FADE_TYPE);
  });

  it('editor.tracks reads the arrangement, for a clip with no element and one whose element differs', async () => {
    const { editor } = await mount(CLIP_WITH_FADES);
    await settle(editor);
    const trackId = editor._arrangement.getTracks()[0].id;
    const clipEl = editor.querySelector('daw-clip') as any;
    const id = await editor.addClip(trackId, {
      src: '/b.wav',
      start: 3,
      fadeOut: 0.5,
      fadeOutType: 'logarithmic',
    });
    await settle(editor);
    // The element's clip changed behind it, through the arrangement.
    editor.arrangement.updateTrack(trackId, (t: any) => ({
      ...t,
      clips: t.clips.map((c: any) =>
        c.id === clipEl.clipId ? { ...c, fadeIn: { duration: 0.1 }, fadeOut: undefined } : c
      ),
    }));
    const listed = editor.tracks[0].clips;
    expect(listed.find((c: any) => c.clipId === id)).toMatchObject({
      kind: 'drop',
      fadeIn: 0,
      fadeInType: DEFAULT_FADE_TYPE,
      fadeOut: 0.5,
      fadeOutType: 'logarithmic',
    });
    expect(listed.find((c: any) => c.clipId === clipEl.clipId)).toMatchObject({
      kind: 'dom',
      fadeIn: 0.1,
      fadeInType: DEFAULT_FADE_TYPE,
      fadeOut: 0,
      fadeOutType: DEFAULT_FADE_TYPE,
    });
    expect(clipEl.getAttribute('fade-in-type')).toBe('sCurve');
  });

  it('a waiting track lists its declared types', async () => {
    const { editor } = await mount('');
    const trackId = editor.addTrack({
      clips: [
        { src: '/a.wav', fadeIn: 0.5, fadeInType: 'sCurve' },
        { src: '/b.wav', start: 5, fadeOut: 0.5, fadeOutType: 'exponential' },
      ],
    });
    // Before the entry flush the track waits; a type not given lists as the default type.
    const listed = editor.tracks.find((t: any) => t.clips.length)?.clips;
    expect(listed[0]).toMatchObject({
      fadeIn: 0.5,
      fadeInType: 'sCurve',
      fadeOutType: DEFAULT_FADE_TYPE,
    });
    expect(listed[1]).toMatchObject({ fadeInType: DEFAULT_FADE_TYPE, fadeOutType: 'exponential' });
    await trackId;
  });

  it('stores fades on a MIDI clip, per fade, and updateClip changes them', async () => {
    const { editor } = await mount(
      '<daw-track name="M" kind="midi"><daw-clip duration="1" fade-in="0.25" ' +
        'fade-in-type="sCurve"></daw-clip></daw-track>'
    );
    await settle(editor);
    const clipEl = editor.querySelector('daw-clip') as any;
    clipEl.midiNotes = [{ midi: 60, name: 'C4', time: 0, duration: 0.5, velocity: 0.8 }];
    await tick(2);
    await settle(editor);
    expect(clipOf(editor).fadeIn).toEqual({ duration: 0.25, type: 'sCurve' });
    const fadeIn = clipOf(editor).fadeIn;
    editor.updateClip(clipEl.clipId, { fadeOut: 0.2, fadeOutType: 'exponential' });
    expect(clipOf(editor).fadeIn).toBe(fadeIn);
    expect(clipOf(editor).fadeOut).toEqual({ duration: 0.2, type: 'exponential' });
    editor.updateClip(clipEl.clipId, { fadeIn: 0 });
    expect('fadeIn' in clipOf(editor)).toBe(false);
  });
});

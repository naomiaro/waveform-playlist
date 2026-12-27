// What a held key does when something else happens. Escape, whichever modifiers are
// down, takes it back. The app changes the clip, not its place: the key goes on, the
// change stays, and each is an undo step of its own. As in React's
// `clipList.test.tsx`; the rule is engine's `isClipInPlace`.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import type { AudioClip } from '@waveform-playlist/core';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  // happy-dom keeps an element that left the page as the active one.
  (document.activeElement as HTMLElement | null)?.blur();
  document.body.replaceChildren();
  vi.restoreAllMocks();
});

const clipOf = (id: string, start: number, source = 3): AudioClip => ({
  ...createClipFromSeconds({ start, duration: 1, audioBuffer: makeAudioBuffer(source) }),
  id,
  name: id,
});
const trackOf = (...clips: AudioClip[]) => ({ ...createTrack({ name: 't', clips }), id: 't' });

/** Clip `a` of 1 s at 1 s and `b` at 4 s, at 480 samples a pixel: 100 px a second. */
async function mounted() {
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('clip-headers', '');
      e.setAttribute('samples-per-pixel', '480');
    },
  });
  editor.arrangement.addTrack(trackOf(clipOf('a', 1), clipOf('b', 4)));
  const settled = async () => {
    await tick(3);
    await editor.updateComplete;
  };
  await settled();
  editor.arrangement.clearHistory();
  const option = () => editor.shadowRoot.querySelector('[data-clip-option="a"]') as HTMLElement;
  option().focus();
  await settled();
  const edits = vi.fn();
  editor.addEventListener('daw-clip-move', edits);
  editor.addEventListener('daw-clip-trim', edits);
  const send = async (type: string, key: string, init: KeyboardEventInit = {}) => {
    const shiftKey = key === 'ArrowRight' || key === '}';
    option().dispatchEvent(
      new KeyboardEvent(type, { key, shiftKey, bubbles: true, composed: true, ...init })
    );
    await settled();
  };
  const clip = (): AudioClip =>
    editor.arrangement.getTracks()[0].clips.find(({ id }: AudioClip) => id === 'a');
  return {
    editor,
    edits,
    clip,
    settled,
    box: () => [option().style.left, option().style.width],
    down: (key: string, init?: KeyboardEventInit) => send('keydown', key, init),
    up: (key: string) => send('keyup', key),
    change: async (fields: Partial<AudioClip>) => {
      editor.arrangement.updateTrack('t', (t: { clips: AudioClip[] }) => ({
        ...t,
        clips: t.clips.map((c) => (c.id === 'a' ? { ...c, ...fields } : c)),
      }));
      await settled();
    },
    times: () => [clip().start, clip().duration],
  };
}

describe('<daw-editor>: Escape with the modifiers of the held key still down', () => {
  it.each([
    ['Alt', ']', { altKey: true }],
    ['Alt and Shift', 'ArrowRight', { altKey: true }],
    ['Shift', '}', {}],
  ])('takes the edit back: %s', async (_what, key, init) => {
    const { editor, box, down, up, times, edits } = await mounted();
    const passed = vi.fn((event: Event) => event.defaultPrevented);
    window.addEventListener('keydown', passed);
    // Nothing is held: it goes on to the page.
    await down('Escape', init);
    expect(passed).toHaveReturnedWith(false);
    await down(key, init);
    expect(box()).not.toEqual(['100px', '100px']);
    await down('Escape', init);
    window.removeEventListener('keydown', passed);
    expect(passed).toHaveBeenCalledTimes(1);
    expect(box()).toEqual(['100px', '100px']);
    await up(key);
    expect(edits).not.toHaveBeenCalled();
    expect(times()).toEqual([1, 1]);
    expect(editor.arrangement.canUndo).toBe(false);
  });

  it('goes on holding when Alt comes up before the key, and Escape then takes it back', async () => {
    const { box, down, up, edits } = await mounted();
    await down(']', { altKey: true });
    await up('Alt');
    expect(box()).toEqual(['110px', '90px']);
    expect(edits).not.toHaveBeenCalled();
    await down('Escape');
    await up(']');
    expect(box()).toEqual(['100px', '100px']);
    expect(edits).not.toHaveBeenCalled();
  });

  it('a remapped cancel key does it too, and Escape then does not', async () => {
    const { editor, box, down, up, edits } = await mounted();
    editor.clipShortcuts = { cancelEdit: { key: 'q' } };
    await down(']', { altKey: true });
    await down('Escape', { altKey: true });
    expect(box()).toEqual(['110px', '90px']);
    await down('q', { altKey: true });
    await up(']');
    expect(box()).toEqual(['100px', '100px']);
    expect(edits).not.toHaveBeenCalled();
  });
});

const audio = (seconds: number) => ({
  audioBuffer: makeAudioBuffer(seconds),
  sourceDuration: seconds,
});
const HOLDS = [
  ['a move', 'ArrowRight', ['102px', '100px'], [1.02, 1]],
  ['a trim of the end', '}', ['100px', '102px'], [1, 1.02]],
] as const;
const CHANGES = [
  ['its name', () => ({ name: 'other' })],
  ['its gain', () => ({ gain: 0.5 })],
  ['its audio', () => audio(3)],
  ['shorter audio', () => audio(1.5)],
] as const;

describe('<daw-editor>: the app changes the clip a key holds, in its place', () => {
  for (const [what, fieldsOf] of CHANGES) {
    it.each(HOLDS)(`${what}: %s goes on`, async (_what, key, drawn, moved) => {
      const { editor, clip, box, down, up, change, times, edits, settled } = await mounted();
      const old = clip();
      const fields = fieldsOf();
      const oldFields = Object.fromEntries(
        Object.keys(fields).map((name) => [name, old[name as keyof AudioClip]])
      );
      await down(key);
      await change(fields);
      await down(key, { repeat: true });
      expect(box()).toEqual(drawn);
      await up(key);
      expect(edits).toHaveBeenCalledTimes(1);
      const expectClip = (values: Partial<AudioClip>, at: readonly number[]) => {
        expect(clip()).toMatchObject(values);
        expect(times()).toEqual(at);
      };
      expectClip(fields, moved);
      // The app's change is a step of its own, and stays when the edit goes.
      editor.undo();
      expectClip(fields, [1, 1]);
      editor.undo();
      expectClip(oldFields, [1, 1]);
      expect(editor.arrangement.canUndo).toBe(false);
      editor.redo();
      expectClip(fields, [1, 1]);
      editor.redo();
      expectClip(fields, moved);
      await settled();
      expect(box()).toEqual(drawn);
    });

    it.each(HOLDS)(`${what}, and Escape: %s is taken back`, async (_what, key) => {
      const { clip, box, down, up, change, times, edits } = await mounted();
      const fields = fieldsOf();
      await down(key);
      await change(fields);
      await down('Escape');
      await up(key);
      expect(box()).toEqual(['100px', '100px']);
      expect(edits).not.toHaveBeenCalled();
      expect(clip()).toMatchObject(fields);
      expect(times()).toEqual([1, 1]);
    });
  }

  it('shorter audio, or a neighbour that comes closer, shortens what is held at once', async () => {
    const { editor, box, down, up, change, times, settled } = await mounted();
    for (let i = 0; i < 8; i++) await down('}', { altKey: true, repeat: i > 0 });
    expect(box()).toEqual(['100px', '180px']);
    await change(audio(1.5));
    expect(box()).toEqual(['100px', '150px']);
    editor.arrangement.moveClip('b', -1.7);
    await settled();
    expect(box()).toEqual(['100px', '130px']);
    await up('}');
    expect(times()).toEqual([1, 1.3]);
  });

  it('a setTracks() with the clip in its place: the edit is the one undo step', async () => {
    const { editor, down, up, times } = await mounted();
    editor.arrangement.moveClip('b', 1);
    await down('ArrowRight');
    editor.arrangement.setTracks([trackOf(clipOf('a', 1), clipOf('b', 4))]);
    await up('ArrowRight');
    expect(times()).toEqual([1.01, 1]);
    editor.undo();
    expect(times()).toEqual([1, 1]);
    expect(editor.arrangement.canUndo).toBe(false);
  });
});

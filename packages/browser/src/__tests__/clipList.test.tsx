// @vitest-environment jsdom
//
// The clips as one keyboard list (#1113): the roles and names, the one Tab stop,
// the keys of a focused clip, a held key as one undo step, and where the focus
// goes when its clip leaves. The rules are core's and engine's and are tested
// there; this is what the React view does with them.
import './jsdom-polyfills'; // must be first
import { describe, it, expect, vi, afterEach } from 'vitest';
import { act, cleanup, fireEvent } from '@testing-library/react';
import React, { Activity } from 'react';
import type { ArrangementTrack, AudioClip, ClipTrack } from '@waveform-playlist/core';
import { registerShortcutsFirst } from '@waveform-playlist/core';
import type { Arrangement } from '@waveform-playlist/engine';
import {
  adapterFactory,
  renderWithArrangement,
  type RenderWithArrangementOptions,
} from './helpers/arrangementProvider';
import {
  useDragGuardOptional,
  useEditorControls,
  useEngineRefs,
  usePlaybackControls,
  usePlaybackRefs,
  useSelectedClipId,
  useSelectedTrackId,
} from '../contexts/providerContexts';
import { fakeBuffer } from './helpers/engineHarness';
import { WaveformEditor } from '../components/Waveform';
import { WaveformRoot } from '../components/WaveformRoot';
import { WaveformTracks } from '../components/TrackRows';
import { ClipInteractionProvider } from '../components/ClipInteractionProvider';
import { ClipInteractionOptions } from '../contexts/ClipInteractionContext';

const clip = (id: string, start: number) =>
  ({
    id,
    name: id,
    start,
    duration: 1,
    offset: 1,
    sourceDuration: 3,
    gain: 1,
    waveformData: { sample_rate: 48000, duration: 3 } as AudioClip['waveformData'],
  }) satisfies AudioClip;

const track = (id: string, clips: AudioClip[]) =>
  ({
    id,
    name: `Track ${id}`,
    kind: 'audio',
    clips,
    muted: false,
    soloed: false,
    volume: 1,
    pan: 0,
  }) satisfies ClipTrack;

// 480 samples a pixel at 48000: a pixel is 0.01 s.
const PIXEL = 0.01;
const tracks = (): ArrangementTrack[] => [
  // Not in the order of the timeline: the list is.
  track('one', [clip('b', 4), clip('a', 1)]),
  track('empty', []),
  track('two', [clip('c', 4)]),
];

let selected: { clipId: string | null; trackId: string | null };
let editor: object;
let controls: ReturnType<typeof useEditorControls>;
let playback: ReturnType<typeof usePlaybackControls>;
let engineRefs: ReturnType<typeof useEngineRefs>;
let dragGuard: ReturnType<typeof useDragGuardOptional>;
const Probe: React.FC = () => {
  controls = useEditorControls();
  playback = usePlaybackControls();
  engineRefs = useEngineRefs();
  dragGuard = useDragGuardOptional();
  editor = usePlaybackRefs().currentTimeRef;
  selected = {
    clipId: useSelectedClipId().selectedClipId,
    trackId: useSelectedTrackId().selectedTrackId,
  };
  return null;
};

type InteractionProps = Omit<React.ComponentProps<typeof ClipInteractionProvider>, 'children'>;

async function mount({
  given = tracks(),
  interaction = {},
  view = <WaveformEditor />,
  zoomLevels = [480],
  ...options
}: {
  given?: ArrangementTrack[];
  interaction?: InteractionProps | null;
  view?: React.ReactElement;
  zoomLevels?: number[];
} & Pick<RenderWithArrangementOptions, 'createAdapter' | 'wrapper' | 'automaticScroll'> = {}) {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const rendered = renderWithArrangement(given, {
    ...options,
    samplesPerPixel: 480,
    zoomLevels,
    children: (
      <>
        <Probe />
        {interaction ? (
          <ClipInteractionProvider {...interaction}>{view}</ClipInteractionProvider>
        ) : (
          view
        )}
      </>
    ),
  });
  await act(async () => {});
  return rendered;
}

const list = () => document.querySelector<HTMLElement>('[role="listbox"][aria-label="Clips"]');
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const option = (id: string) => options().find((el) => el.dataset.clipOption === id)!;
const focused = () => (document.activeElement as HTMLElement).dataset.clipOption ?? null;
const focus = (id: string) => act(() => option(id).focus());

interface Key {
  code?: string;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
}
/** Goes to what has the focus, as a real key does. True when nobody took it. */
const down = (key: string, init: Key = {}) =>
  fireEvent.keyDown(document.activeElement!, { key, code: key, ...init });
const up = (key: string, init: Key = {}) =>
  fireEvent.keyUp(document.activeElement!, { key, code: key, ...init });
const press = (key: string, init: Key = {}) => {
  const untaken = down(key, init);
  up(key, init);
  return untaken;
};

afterEach(async () => {
  await act(async () => cleanup());
  vi.restoreAllMocks();
});

describe('the list', () => {
  it('has a group for each track with clips and an option for each clip, in time order', async () => {
    await mount();
    expect(list()).not.toBeNull();
    const groups = [...list()!.querySelectorAll('[role="group"]')];
    expect(groups.map((el) => el.getAttribute('aria-label'))).toEqual(['Track one', 'Track two']);
    expect(options().map((el) => el.getAttribute('aria-label'))).toEqual([
      'a 0:01.000–0:02.000',
      'b 0:04.000–0:05.000',
      'c 0:04.000–0:05.000',
    ]);
  });

  it('is not there while clips cannot be edited, nor with no clip', async () => {
    await mount({ interaction: null });
    expect(options()).toHaveLength(0);
    expect(document.querySelector('[role="listbox"]')).toBeNull();
    expect(document.querySelector('[data-track-row][role]')).toBeNull();
    await act(async () => cleanup());
    await mount({ given: [track('one', [])] });
    expect(document.querySelector('[role="listbox"]')).toBeNull();
  });

  it('has the name the app gives it; a blank one is the default', async () => {
    const named = (clipLabel: string) => (
      <WaveformRoot>
        <WaveformTracks clipLabel={clipLabel} />
      </WaveformRoot>
    );
    await mount({ view: named('Aufnahmen') });
    expect(document.querySelector('[role="listbox"]')!.getAttribute('aria-label')).toBe(
      'Aufnahmen'
    );
    await act(async () => cleanup());
    await mount({ view: named('  ') });
    expect(list()).not.toBeNull();
    await act(async () => cleanup());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount({ view: named(5 as never) });
    expect(list()).not.toBeNull();
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        '<WaveformTracks clipLabel> must be a string: 5 is replaced by Clips.'
      )
    );
    warn.mockRestore();
  });

  it('has one Tab stop: the first clip, the selected one, then the one selected last', async () => {
    await mount();
    const stops = () => options().filter((el) => el.tabIndex === 0);
    const stop = () => stops().map((el) => el.dataset.clipOption);
    expect(stop()).toEqual(['a']);
    act(() => controls.setSelectedClipId('c'));
    expect(stop()).toEqual(['c']);
    act(() => controls.setSelectedClipId(null));
    expect(stop()).toEqual(['c']);
  });

  it('holds a clip that is still loading, which cannot be moved', async () => {
    const loading = {
      ...track('one', []),
      clips: [{ id: 'l', name: 'Loading', src: 'never.wav', start: 2, duration: 1 }],
    } satisfies ArrangementTrack;
    const { arrangement } = await mount({ given: [loading] });
    expect(option('l').getAttribute('aria-label')).toBe('Loading 0:02.000–0:03.000');
    focus('l');
    // The step is nobody's, so the page's own shortcuts see it.
    expect(press('ArrowRight', { shiftKey: true })).toBe(true);
    expect(arrangement.getTracks()[0].clips[0].start).toBe(2);
  });
});

describe('the keys that choose a clip', () => {
  it('selects the clip that gets the focus, and its track', async () => {
    await mount();
    focus('c');
    expect(selected).toEqual({ clipId: 'c', trackId: 'two' });
    expect(option('c').getAttribute('aria-selected')).toBe('true');
    expect(option('a').getAttribute('aria-selected')).toBe('false');
    expect(option('c').querySelector('[data-selected-clip-mark]')).not.toBeNull();
  });

  it.each([
    ['ArrowRight', 'a', 'b'],
    ['ArrowRight', 'b', 'a'],
    ['ArrowLeft', 'a', 'b'],
    ['ArrowDown', 'a', 'c'],
    ['ArrowUp', 'c', 'b'],
    ['End', 'a', 'b'],
    ['Home', 'b', 'a'],
  ])('%s on %s goes to %s', async (key, from, to) => {
    await mount();
    focus(from);
    expect(press(key)).toBe(false);
    expect(focused()).toBe(to);
    expect(selected.clipId).toBe(to);
  });

  it('passes over a loading clip whose length is not known: it is not drawn', async () => {
    const loading = { id: 'l', name: 'l', src: 'l.wav', start: 2 };
    await mount({ given: [{ ...track('one', []), clips: [clip('a', 1), loading, clip('b', 4)] }] });
    expect(options()).toHaveLength(2);
    focus('a');
    press('ArrowRight');
    expect(focused()).toBe('b');
  });

  it('leaves a key to a listener of the page that took it, and keeps its own from the page', async () => {
    await mount();
    focus('a');
    const heard = vi.fn((event: KeyboardEvent) => event.preventDefault());
    document.addEventListener('keydown', heard);
    press('ArrowRight');
    expect(heard).not.toHaveBeenCalled();
    expect(focused()).toBe('b');
    document.removeEventListener('keydown', heard);
    document.addEventListener('keydown', heard, { capture: true });
    press('ArrowRight');
    document.removeEventListener('keydown', heard, { capture: true });
    expect(heard).toHaveBeenCalledOnce();
    expect(focused()).toBe('b');
  });

  it('leaves a key it has no use for to the page', async () => {
    await mount();
    focus('a');
    for (const key of [' ', 's', 'Escape']) expect(press(key), key).toBe(true);
  });

  it("lets the app's own shortcut have the key first", async () => {
    await mount();
    const remove = registerShortcutsFirst(editor, (event) => event.key === 'ArrowRight');
    focus('a');
    expect(press('ArrowRight')).toBe(true);
    expect(focused()).toBe('a');
    remove();
  });

  it('takes the keys the app maps in place of the defaults', async () => {
    await mount({ interaction: { shortcuts: { nextClip: { key: 'j' } } } });
    focus('a');
    press('ArrowRight');
    expect(focused()).toBe('a');
    press('j');
    expect(focused()).toBe('b');
  });
});

describe('the keys that move and trim', () => {
  const times = (arrangement: { getTracks(): readonly ArrangementTrack[] }, id: string) => {
    const found = arrangement
      .getTracks()
      .flatMap((t) => t.clips)
      .find((c) => c.id === id)!;
    return [found.start, found.duration].map((s) => Number((s ?? 0).toFixed(6)));
  };

  it.each([
    ['ArrowRight', { shiftKey: true }, [1 + PIXEL, 1]],
    ['ArrowLeft', { shiftKey: true }, [1 - PIXEL, 1]],
    ['ArrowRight', { shiftKey: true, altKey: true }, [1 + 10 * PIXEL, 1]],
    [']', {}, [1 + PIXEL, 1 - PIXEL]],
    ['[', {}, [1 - PIXEL, 1 + PIXEL]],
    ['}', { shiftKey: true }, [1, 1 + PIXEL]],
    ['{', { shiftKey: true }, [1, 1 - PIXEL]],
  ])('%s with %o', async (key, init, expected) => {
    const { arrangement } = await mount();
    focus('a');
    expect(press(key, init)).toBe(false);
    expect(times(arrangement, 'a')).toEqual(expected.map((s) => Number(s.toFixed(6))));
  });

  it('steps by the snap of the view', async () => {
    const { arrangement } = await mount({ interaction: { snap: 'second' } });
    focus('a');
    press('ArrowRight', { shiftKey: true });
    expect(times(arrangement, 'a')).toEqual([2, 1]);
  });

  it('makes one undo step of a held key, drawn while it is held', async () => {
    const { arrangement } = await mount();
    act(() => void arrangement.moveClip('c', 1));
    focus('a');
    const left = () => option('a').style.left;
    expect(left()).toBe('100px');
    down('ArrowRight', { shiftKey: true });
    down('ArrowRight', { shiftKey: true, repeat: true });
    down('ArrowRight', { shiftKey: true, repeat: true });
    expect(left()).toBe('103px');
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    // The spoken name is the clip's own, or a screen reader reads each step.
    expect(option('a').getAttribute('aria-label')).toBe('a 0:01.000–0:02.000');
    // Undo waits for the key, as it does for a drag.
    act(() => controls.undo());
    expect(times(arrangement, 'c')).toEqual([5, 1]);
    act(() => void up('ArrowRight', { shiftKey: true }));
    expect(times(arrangement, 'a')).toEqual([1.03, 1]);
    expect(option('a').getAttribute('aria-label')).toBe('a 0:01.030–0:02.030');
    expect(focused()).toBe('a');
    act(() => controls.undo());
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    expect(times(arrangement, 'c')).toEqual([5, 1]);
  });

  it('puts a held key back with Escape, which is then nobody’s again', async () => {
    const { arrangement } = await mount();
    focus('a');
    down('ArrowRight', { shiftKey: true });
    expect(press('Escape')).toBe(false);
    expect(option('a').style.left).toBe('100px');
    up('ArrowRight', { shiftKey: true });
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    expect(press('Escape')).toBe(true);
  });

  it.each([
    ['Alt', '[', { altKey: true }],
    ['Alt and Shift', 'ArrowRight', { altKey: true, shiftKey: true }],
    ['Shift', '}', { shiftKey: true }],
  ])('puts a held key back with Escape while %s is still down', async (_what, key, init) => {
    const { arrangement } = await mount();
    const box = () => [option('a').style.left, option('a').style.width];
    focus('a');
    // Nothing is held: it goes on to the page.
    expect(press('Escape', init)).toBe(true);
    down(key, init);
    expect(box()).not.toEqual(['100px', '100px']);
    expect(press('Escape', init)).toBe(false);
    expect(box()).toEqual(['100px', '100px']);
    up(key, init);
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    expect(arrangement.canUndo).toBe(false);
  });

  it('goes on holding when Alt comes up before the key, and Escape then puts it back', async () => {
    const { arrangement } = await mount();
    focus('a');
    down('Alt', { altKey: true });
    down('[', { altKey: true });
    up('Alt');
    expect(option('a').style.left).toBe('90px');
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    expect(press('Escape')).toBe(false);
    up('[');
    expect(option('a').style.left).toBe('100px');
    expect(times(arrangement, 'a')).toEqual([1, 1]);
  });

  it('puts a held key back with a remapped cancel key, whatever else is down', async () => {
    const { arrangement } = await mount({
      interaction: { shortcuts: { cancelEdit: { key: 'q' } } },
    });
    focus('a');
    const init = { altKey: true, shiftKey: true };
    down('ArrowRight', init);
    expect(press('Escape', init)).toBe(true);
    expect(option('a').style.left).toBe('110px');
    expect(press('Q', init)).toBe(false);
    up('ArrowRight', init);
    expect(times(arrangement, 'a')).toEqual([1, 1]);
  });

  describe('go on when the app changes the held clip in its place', () => {
    const change = (arrangement: Arrangement, fields: Partial<AudioClip>) =>
      act(() =>
        arrangement.updateTrack('one', (t) => ({
          ...t,
          clips: t.clips.map((c) => (c.id === 'a' ? ({ ...c, ...fields } as AudioClip) : c)),
        }))
      );
    const held = (arrangement: Arrangement) =>
      arrangement.getTracks()[0].clips.find(({ id }) => id === 'a') as AudioClip;
    const audio = (seconds: number) => ({
      audioBuffer: fakeBuffer(seconds),
      sourceDuration: seconds,
    });
    const HOLDS = [
      ['a move', 'ArrowRight', { shiftKey: true }, ['102px', '100px'], [1.02, 1]],
      ['a trim of the end', '}', { shiftKey: true }, ['100px', '102px'], [1, 1.02]],
    ] as const;
    const CHANGES = [
      ['its name', () => ({ name: 'other' })],
      ['its gain', () => ({ gain: 0.5 })],
      ['its audio', () => audio(3)],
      ['shorter audio', () => audio(2.5)],
    ] as const;
    const box = () => [option('a').style.left, option('a').style.width];

    for (const [what, fieldsOf] of CHANGES) {
      it.each(HOLDS)(`${what}: %s`, async (_what, key, init, drawn, moved) => {
        const { arrangement } = await mount();
        const old = held(arrangement);
        const fields = fieldsOf();
        const oldFields = Object.fromEntries(
          Object.keys(fields).map((name) => [name, old[name as keyof AudioClip]])
        );
        focus('a');
        down(key, init);
        change(arrangement, fields);
        down(key, { ...init, repeat: true });
        expect(box()).toEqual(drawn);
        act(() => void up(key, init));
        const expectClip = (values: Partial<AudioClip>, at: readonly number[]) => {
          const now = held(arrangement);
          const names = Object.keys(values) as (keyof AudioClip)[];
          expect(names.map((name) => now[name])).toEqual(names.map((name) => values[name]));
          expect(times(arrangement, 'a')).toEqual(at);
        };
        expectClip(fields, moved);
        // The app's change is a step of its own, and stays when the edit goes.
        act(() => controls.undo());
        expectClip(fields, [1, 1]);
        act(() => controls.undo());
        expectClip(oldFields, [1, 1]);
        expect(arrangement.canUndo).toBe(false);
        act(() => controls.redo());
        expectClip(fields, [1, 1]);
        act(() => controls.redo());
        expectClip(fields, moved);
      });

      it.each(HOLDS)(`${what}, and Escape: %s`, async (_what, key, init) => {
        const { arrangement } = await mount();
        focus('a');
        down(key, init);
        const fields = fieldsOf();
        change(arrangement, fields);
        press('Escape');
        up(key, init);
        expect(box()).toEqual(['100px', '100px']);
        expect(held(arrangement)).toMatchObject(fields);
        expect(times(arrangement, 'a')).toEqual([1, 1]);
      });
    }

    it('shorter audio, or a neighbour that comes closer, shortens what is held at once', async () => {
      const { arrangement } = await mount();
      focus('a');
      const larger = { shiftKey: true, altKey: true };
      for (let i = 0; i < 8; i++) down('}', { ...larger, repeat: i > 0 });
      expect(box()).toEqual(['100px', '180px']);
      change(arrangement, audio(2.5));
      expect(box()).toEqual(['100px', '150px']);
      act(() => void arrangement.moveClip('b', -1.7));
      expect(box()).toEqual(['100px', '130px']);
      act(() => void up('}', larger));
      expect(times(arrangement, 'a')).toEqual([1, 1.3]);
    });

    it('a setTracks() with the clip in its place: the edit is the one undo step', async () => {
      const { arrangement } = await mount();
      act(() => void arrangement.moveClip('c', 1));
      focus('a');
      down('ArrowRight', { shiftKey: true });
      act(() => arrangement.setTracks(tracks()));
      act(() => void up('ArrowRight', { shiftKey: true }));
      expect(times(arrangement, 'a')).toEqual([1.01, 1]);
      act(() => controls.undo());
      expect(times(arrangement, 'a')).toEqual([1, 1]);
      expect(arrangement.canUndo).toBe(false);
    });
  });

  it.each([
    ['a move', 'ArrowRight', { shiftKey: true }],
    ['a trim of the start', ']', {}],
    ['a trim of the end', '{', { shiftKey: true }],
  ])('a zoom ends %s that a key holds, as Escape does', async (_what, key, init) => {
    const { arrangement } = await mount({ zoomLevels: [480, 960] });
    focus('a');
    const box = () => [option('a').style.left, option('a').style.width];
    const [before] = [box()];
    down(key, init);
    expect(box()).not.toEqual(before);
    act(() => controls.zoomOut());
    expect(box()).toEqual(['50px', '50px']);
    down(key, { ...init, repeat: true });
    expect(box()).toEqual(['50px', '50px']);
    act(() => void up(key, init));
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    expect(arrangement.canUndo).toBe(false);
    // Pressed again it is a new edit, in steps of the new zoom.
    if (key === 'ArrowRight') {
      act(() => void press(key, init));
      expect(times(arrangement, 'a')).toEqual([1 + 2 * PIXEL, 1]);
    }
  });

  it.each([
    ['released', 'keyup'],
    ['that loses the focus', 'focusout'],
    ['pressed', 'keydown'],
  ])('a key %s before the zoom is drawn stores nothing', async (_what, type) => {
    const { arrangement } = await mount({ zoomLevels: [480, 960] });
    focus('a');
    const held = { shiftKey: true, bubbles: true, cancelable: true, key: 'ArrowRight' };
    const send = (type: string) =>
      document.activeElement!.dispatchEvent(new KeyboardEvent(type, { ...held, code: held.key }));
    if (type !== 'keydown') act(() => void send('keydown'));
    act(() => {
      controls.zoomOut();
      expect(option('a').style.width).toBe('100px');
      if (type === 'focusout') option('a').blur();
      else send(type);
    });
    expect([option('a').style.left, option('a').style.width]).toEqual(['50px', '50px']);
    if (type === 'keydown') act(() => void send('keyup'));
    expect(times(arrangement, 'a')).toEqual([1, 1]);
  });

  it('a zoom that is at its end already leaves the held key', async () => {
    const { arrangement } = await mount({ zoomLevels: [480, 960] });
    focus('a');
    down('ArrowRight', { shiftKey: true });
    act(() => controls.zoomIn());
    act(() => void up('ArrowRight', { shiftKey: true }));
    expect(times(arrangement, 'a')).toEqual([1 + PIXEL, 1]);
  });

  it('a tempo change ends the held key when it moves the clip, and not when it does not', async () => {
    const onBeat = (id: string, start: number) => ({ ...clip(id, start), startBeat: start * 2 });
    const { arrangement } = await mount({
      given: [{ ...track('one', [onBeat('a', 0), onBeat('b', 4)]), timebase: 'beats' }],
    });
    const tempo = (bpm: number) => act(() => engineRefs.playoutRef.current!.setTempo(bpm));
    focus('b');
    down('ArrowRight', { shiftKey: true });
    tempo(60);
    expect(option('b').style.left).toBe('800px');
    act(() => void up('ArrowRight', { shiftKey: true }));
    expect(times(arrangement, 'b')).toEqual([8, 1]);
    focus('a');
    down('ArrowRight', { shiftKey: true });
    tempo(90);
    act(() => void up('ArrowRight', { shiftKey: true }));
    expect(times(arrangement, 'a')).toEqual([PIXEL, 1]);
  });

  it('makes the edit when the focus leaves, and when a press begins', async () => {
    const { arrangement } = await mount();
    focus('a');
    down('ArrowRight', { shiftKey: true });
    act(() => option('a').blur());
    expect(times(arrangement, 'a')).toEqual([1.01, 1]);
    focus('a');
    down('ArrowRight', { shiftKey: true });
    fireEvent.pointerDown(option('a').querySelector('[data-clip-id]')!);
    expect(times(arrangement, 'a')).toEqual([1.02, 1]);
  });

  it('do nothing while a clip or a track is dragged, nor does Delete', async () => {
    const { arrangement } = await mount();
    focus('a');
    const end = dragGuard!.begin();
    press('ArrowRight', { shiftKey: true });
    press('Delete');
    expect(times(arrangement, 'a')).toEqual([1, 1]);
    end();
    press('ArrowRight', { shiftKey: true });
    expect(times(arrangement, 'a')).toEqual([1.01, 1]);
  });

  it('make their edit also when the adapter throws on it', async () => {
    const factory = adapterFactory();
    const { arrangement } = await mount({ createAdapter: factory.createAdapter });
    focus('a');
    factory.latest().updateTrack = () => {
      throw new Error('adapter');
    };
    down('ArrowRight', { shiftKey: true });
    // React reports what a handler throws on the window.
    const thrown = vi.fn((event: ErrorEvent) => event.preventDefault());
    window.addEventListener('error', thrown);
    up('ArrowRight', { shiftKey: true });
    window.removeEventListener('error', thrown);
    expect(thrown).not.toHaveBeenCalled();
    expect(times(arrangement, 'a')).toEqual([1.01, 1]);
  });

  it('let Undo work again when the view was hidden with a key held', async () => {
    let mode: 'visible' | 'hidden' = 'visible';
    const { arrangement, update } = await mount({
      wrapper: ({ children }) => <Activity mode={mode}>{children}</Activity>,
    });
    act(() => void arrangement.moveClip('c', 1));
    focus('a');
    down('ArrowRight', { shiftKey: true });
    for (const next of ['hidden', 'visible'] as const) {
      await act(async () => {
        mode = next;
        update({});
      });
    }
    act(() => controls.undo());
    expect(times(arrangement, 'c')).toEqual([4, 1]);
    expect(times(arrangement, 'a')).toEqual([1, 1]);
  });

  describe('take a held key back when it ends with nobody letting go', () => {
    let change: (next: { enabled?: boolean; shown?: boolean; mode?: 'visible' | 'hidden' }) => void;
    /** Two views of the one arrangement: `change` acts on the first. */
    const Switched: React.FC<{ second: boolean }> = ({ second }) => {
      const [state, setState] = React.useState({
        enabled: true,
        shown: true,
        mode: 'visible' as 'visible' | 'hidden',
      });
      change = (next) => act(() => setState((last) => ({ ...last, ...next })));
      return (
        <>
          <Activity mode={state.mode}>
            <ClipInteractionOptions enabled={state.enabled}>
              {state.shown && <WaveformEditor />}
            </ClipInteractionOptions>
          </Activity>
          {second && <WaveformEditor />}
        </>
      );
    };

    it.each([
      ['editing is switched off', { enabled: false }, { enabled: true }],
      ['the view is removed', { shown: false }, { shown: true }],
      ['the view is hidden', { mode: 'hidden' as const }, { mode: 'visible' as const }],
    ])('%s', async (_what, off, on) => {
      const { arrangement } = await mount({ view: <Switched second={false} /> });
      act(() => void arrangement.moveClip('c', 1));
      focus('a');
      down('ArrowRight', { shiftKey: true });
      expect(dragGuard!.active).toBe(true);
      change(off);
      expect(dragGuard!.active).toBe(false);
      change(on);
      expect(option('a').style.left).toBe('100px');
      up('ArrowRight', { shiftKey: true });
      expect(times(arrangement, 'a')).toEqual([1, 1]);
      act(() => controls.undo());
      expect(times(arrangement, 'c')).toEqual([4, 1]);
      focus('a');
      act(() => void press('ArrowRight', { shiftKey: true }));
      expect(times(arrangement, 'a')).toEqual([1.01, 1]);
    });

    it('but not when another view goes', async () => {
      const { arrangement } = await mount({ view: <Switched second /> });
      focus('a');
      act(() => void press('ArrowRight', { shiftKey: true }));
      const inSecond = options().filter((el) => el.dataset.clipOption === 'a')[1];
      act(() => inSecond.focus());
      down('ArrowRight', { shiftKey: true });
      change({ shown: false });
      expect(dragGuard!.active).toBe(true);
      act(() => void up('ArrowRight', { shiftKey: true }));
      expect(times(arrangement, 'a')).toEqual([1.02, 1]);
    });

    // A browser may take the focus from an element that the page's own style
    // hides, or leave it there until the key comes up. jsdom has no layout.
    it.each([
      ['the focus leaves the hidden view', () => act(() => option('a').blur())],
      ['the key comes up in it', () => act(() => void up('ArrowRight', { shiftKey: true }))],
    ])('%s', async (_what, end) => {
      const { arrangement } = await mount();
      focus('a');
      down('ArrowRight', { shiftKey: true });
      option('a').checkVisibility = () => false;
      end();
      expect(dragGuard!.active).toBe(false);
      expect(times(arrangement, 'a')).toEqual([1, 1]);
    });
  });

  // macOS sends no key-up for a key that is let go while Cmd is down.
  it('makes a held key when Cmd goes down', async () => {
    const { arrangement } = await mount();
    focus('a');
    down('ArrowRight', { shiftKey: true });
    down('Meta', { shiftKey: true, metaKey: true });
    expect(times(arrangement, 'a')).toEqual([1.01, 1]);
    expect(dragGuard!.active).toBe(false);
  });

  it('drops a held key when the view leaves the page', async () => {
    const { arrangement, unmount } = await mount();
    focus('a');
    down('ArrowRight', { shiftKey: true });
    act(() => unmount());
    expect(times(arrangement, 'a')).toEqual([1, 1]);
  });
});

describe('the view while a key moves or trims a clip', () => {
  /** jsdom lays nothing out: a view of 300 px, and each clip where its style has it. */
  function layOut() {
    const view = document.querySelector<HTMLElement>('[data-scroll-container]')!;
    Object.defineProperty(view, 'clientWidth', { value: 300, configurable: true });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement
    ) {
      const isClip = this.dataset.clipOption !== undefined;
      const left = isClip ? parseFloat(this.style.left) - view.scrollLeft : 0;
      return new DOMRect(left, 0, isClip ? parseFloat(this.style.width) : 0, 0);
    });
    return view;
  }

  it('scrolls with the clip once each step is drawn, and back to it after Escape', async () => {
    await mount();
    const view = layOut();
    focus('b');
    view.scrollLeft = 200;
    // b is at 400 to 500 px, the last of the view.
    down('ArrowRight', { shiftKey: true });
    expect([option('b').style.left, view.scrollLeft]).toEqual(['401px', 201]);
    down('ArrowRight', { shiftKey: true, repeat: true });
    expect(view.scrollLeft).toBe(202);
    view.scrollLeft = 900;
    down('Escape');
    expect([option('b').style.left, view.scrollLeft]).toEqual(['400px', 400]);
  });

  it('shows the clip where it was when a zoom ends the held key', async () => {
    await mount({ zoomLevels: [240, 480] });
    const view = layOut();
    focus('b');
    view.scrollLeft = 200;
    down('ArrowRight', { shiftKey: true });
    act(() => controls.zoomIn());
    const left = parseFloat(option('b').style.left);
    expect(left).toBe(800);
    expect(view.scrollLeft).toBeLessThanOrEqual(800);
    expect(view.scrollLeft).toBeGreaterThanOrEqual(1000 - 300);
  });

  it('keeps the edge that is trimmed in view, and shows a clip at its limit', async () => {
    await mount();
    const view = layOut();
    focus('b');
    view.scrollLeft = 450;
    down('[');
    expect(view.scrollLeft).toBe(399);
    up('[');
    // Two steps up to a, at 200 px, then no further.
    act(() => controls.undo());
    down('ArrowLeft', { shiftKey: true, altKey: true });
    for (let i = 0; i < 30; i++) down('ArrowLeft', { shiftKey: true, altKey: true, repeat: true });
    expect([option('b').style.left, view.scrollLeft]).toEqual(['200px', 200]);
    view.scrollLeft = 700;
    down('ArrowLeft', { shiftKey: true, altKey: true, repeat: true });
    expect(view.scrollLeft).toBe(200);
  });

  it('stays with the clip that got the focus when a held key is left', async () => {
    await mount();
    const view = layOut();
    focus('b');
    view.scrollLeft = 300;
    down('ArrowRight', { shiftKey: true });
    view.scrollLeft = 0;
    focus('a');
    expect(view.scrollLeft).toBe(0);
  });

  it('is the clip’s and not the playhead’s, with automatic scroll on, until the release', async () => {
    let frames: FrameRequestCallback[] = [];
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((draw) => frames.push(draw));
    const frame = () => {
      const due = frames;
      frames = [];
      act(() => due.forEach((draw) => draw(performance.now())));
    };
    await mount({ automaticScroll: true });
    const view = layOut();
    await act(async () => void (await playback.play(1)));
    frame();
    // The playhead is at 100 px: centred, the view is at its start.
    view.scrollLeft = 50;
    frame();
    expect(view.scrollLeft).toBe(0);
    const timeline = view.firstElementChild as HTMLElement;
    expect(timeline.style.translate).toBe('0px');
    focus('b');
    down('ArrowRight', { shiftKey: true });
    expect(view.scrollLeft).toBe(201);
    frame();
    expect(view.scrollLeft).toBe(201);
    // What automatic scroll adds to the position goes with it.
    expect(timeline.style.translate).toBe('');
    act(() => void up('ArrowRight', { shiftKey: true }));
    frame();
    expect(view.scrollLeft).toBe(0);
  });
});

describe('a clip that is removed with the focus on it', () => {
  it.each(['Delete', 'Backspace'])('%s removes it, and the next one is chosen', async (key) => {
    const { arrangement } = await mount();
    focus('a');
    expect(press(key)).toBe(false);
    expect(options().map((el) => el.dataset.clipOption)).toEqual(['b', 'c']);
    expect(focused()).toBe('b');
    expect(selected).toEqual({ clipId: 'b', trackId: 'one' });
    act(() => void arrangement.undo());
    expect(options()).toHaveLength(3);
    expect(focused()).toBe('b');
  });

  it('goes to a clip of another track when its own has none left', async () => {
    const { arrangement } = await mount();
    focus('c');
    act(() => arrangement.removeClip('c'));
    expect(focused()).toBe('b');
  });

  it('goes to a clip of the next track when its track is removed', async () => {
    const { arrangement } = await mount();
    focus('a');
    act(() => arrangement.removeTrack('one'));
    expect(focused()).toBe('c');
  });

  it('goes to the timeline when no clip is left', async () => {
    const { arrangement } = await mount({ given: [track('one', [clip('a', 1)])] });
    focus('a');
    act(() => arrangement.removeClip('a'));
    expect((document.activeElement as HTMLElement).getAttribute('role')).toBe('region');
  });

  it('leaves the focus alone when it was elsewhere', async () => {
    const { arrangement } = await mount();
    act(() => controls.setSelectedClipId('a'));
    act(() => arrangement.removeClip('a'));
    expect(document.activeElement).toBe(document.body);
    expect(selected.clipId).toBeNull();
  });

  it('stays on a clip that changes its place in the page', async () => {
    const { arrangement } = await mount();
    focus('a');
    act(() => void arrangement.moveClip('b', -3.999));
    act(() => {
      const [one] = arrangement.getTracks() as ClipTrack[];
      arrangement.updateTrack('one', () => ({
        ...one,
        clips: one.clips.map((c) => (c.id === 'a' ? { ...c, start: 8 } : c)),
      }));
    });
    expect(options()[1].dataset.clipOption).toBe('a');
    expect(focused()).toBe('a');
  });
});

describe('a press', () => {
  /** jsdom lays nothing out: the tracks area is at 0, the rows by their `top`. */
  const click = async (target: Element, seconds: number, trackId: string, to = seconds) => {
    const row = document.querySelector<HTMLElement>(`[data-track-row][data-track-id="${trackId}"]`);
    const clientY = parseFloat(row!.style.top) + 1;
    await act(async () => {
      fireEvent.mouseDown(target, { clientX: seconds / PIXEL, clientY });
    });
    await act(async () => {
      fireEvent.mouseMove(window, { clientX: to / PIXEL, clientY, buttons: 1 });
      fireEvent.mouseUp(window, { clientX: to / PIXEL, clientY });
    });
  };
  const overlay = () => {
    const area = document.querySelector<HTMLElement>('[data-waveform-tracks]')!.parentElement!;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 100000, 1000)
    );
    return [...area.children].find((el) => getComputedStyle(el).cursor === 'crosshair')!;
  };

  it('on a header or a trim handle focuses and selects the clip', async () => {
    await mount();
    fireEvent.mouseDown(option('c').querySelector('[data-clip-id]')!);
    expect(focused()).toBe('c');
    expect(selected).toEqual({ clipId: 'c', trackId: 'two' });
    fireEvent.mouseDown(option('a').querySelector('[data-boundary-edge]')!);
    expect(selected).toEqual({ clipId: 'a', trackId: 'one' });
  });

  it('on the header of the clip that has the focus selects it again', async () => {
    await mount();
    focus('a');
    act(() => controls.setSelectedTrackId('two'));
    expect(selected.clipId).toBeNull();
    const header = option('a').querySelector('[data-clip-id]')!;
    fireEvent.mouseDown(header, { button: 2 });
    expect(selected.clipId).toBeNull();
    fireEvent.mouseDown(header);
    expect(selected).toEqual({ clipId: 'a', trackId: 'one' });
  });

  it('where two clips touch selects the one that begins there', async () => {
    await mount({ given: [track('one', [clip('a', 1), clip('b', 2)])] });
    await click(overlay(), 2, 'one');
    expect(selected.clipId).toBe('b');
  });

  it("on a clip's body selects it, and one beside every clip selects none", async () => {
    await mount();
    await click(overlay(), 4.5, 'two');
    expect(selected).toEqual({ clipId: 'c', trackId: 'two' });
    await click(overlay(), 1.5, 'one');
    expect(selected).toEqual({ clipId: 'a', trackId: 'one' });
    await click(overlay(), 3, 'one');
    expect(selected).toEqual({ clipId: null, trackId: 'one' });
  });

  it('that draws a selection chooses the track alone', async () => {
    await mount();
    await click(overlay(), 4.2, 'two', 4.8);
    expect(selected).toEqual({ clipId: null, trackId: 'two' });
  });

  it('selects no clip while clips cannot be edited', async () => {
    await mount({ interaction: null });
    await click(overlay(), 4.5, 'two');
    expect(selected).toEqual({ clipId: null, trackId: 'two' });
  });
});

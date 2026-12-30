/**
 * The clips of `<daw-editor>` as one keyboard list (#1113), as React's
 * `<WaveformTracks>` has them (browser's `clipList.test.tsx` and
 * `selectedClip.test.tsx`): the list, its keys, the selected clip, and the
 * panel linked to it.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { FORCED_SYSTEM_COLORS, registerShortcutsFirst } from '@waveform-playlist/core';
import type { TrackClip } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawClipControlsElement } from '../elements/daw-clip-controls';
import { clipStyles } from '../styles/theme';
import {
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { evenBars, ticksZoom } from './helpers/even-bars';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-clip-controls');
});

const RATE = 48000;
/** A pixel is 10 ms. */
const SPP = 480;

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  // happy-dom keeps an element that left the page as the active one.
  (document.activeElement as HTMLElement | null)?.blur();
  document.body.replaceChildren();
  restoreFetch();
  vi.restoreAllMocks();
});

const clip = (name: string, start: number, duration = 1) =>
  `<daw-audio-clip name="${name}" src="/${name}.wav" start="${start}" duration="${duration}"></daw-audio-clip>`;
const track = (name: string, ...clips: string[]) =>
  `<daw-track name="${name}">${clips.join('')}</daw-track>`;
/** b before a in the page: the list is in the order of the timeline. */
const TRACKS =
  track('One', clip('b', 3), clip('a', 1)) + track('None') + track('Two', clip('c', 4));

type Adapter = ReturnType<typeof makeFakeAdapter>;

async function setup({
  html = TRACKS,
  fake = makeFakeAdapter({ sampleRate: RATE }),
  before = () => {},
  load = true,
}: {
  html?: string;
  fake?: Adapter;
  before?: (editor: DawEditorElement) => void;
  load?: boolean;
} = {}) {
  stubFetch(Object.fromEntries([...'abcdl'].map((name) => [`/${name}.wav`, 'ok' as const])));
  const editor = await mountEditor({
    adapter: fake.adapter,
    html,
    before: (each) => {
      stubPeakPipeline(each);
      each.interactiveClips = true;
      each.clipHeaders = true;
      each.samplesPerPixel = SPP;
      before(each);
    },
  });
  if (load) await settle(editor);
  await editor.updateComplete;
  const selected: unknown[] = [];
  for (const type of ['daw-track-select', 'daw-clip-select', 'daw-clip-move', 'daw-clip-trim']) {
    editor.addEventListener(type, (event) => {
      selected.push([type.slice(4), (event as CustomEvent).detail]);
    });
  }
  return { editor, arrangement: editor.arrangement, fake, events: selected };
}
type Mounted = Awaited<ReturnType<typeof setup>>;

const root = (editor: DawEditorElement) => editor.shadowRoot as ShadowRoot;
const list = (editor: DawEditorElement) =>
  root(editor).querySelector<HTMLElement>('[role=listbox]');
const options = (editor: DawEditorElement) => [
  ...root(editor).querySelectorAll<HTMLElement>('[role=option]'),
];
const labels = (editor: DawEditorElement) =>
  options(editor).map((each) => each.getAttribute('aria-label'));
/** The id of the clip of that name, as the arrangement holds it. */
const idOf = ({ arrangement }: Pick<Mounted, 'arrangement'>, name: string): string => {
  const found = arrangement.getTracks().flatMap((t) => t.clips.filter((c) => c.name === name));
  if (!found[0]) throw new Error('no clip ' + name);
  return found[0].id;
};
const trackIdOf = ({ arrangement }: Pick<Mounted, 'arrangement'>, name: string): string =>
  arrangement.getTracks().find((t) => t.name === name)?.id ?? '';
const nameOf = (mounted: Mounted, id: string | null | undefined): string | null =>
  mounted.arrangement
    .getTracks()
    .flatMap((t) => [...t.clips])
    .find((c) => c.id === id)?.name ?? null;
const option = (mounted: Mounted, name: string): HTMLElement => {
  const id = idOf(mounted, name);
  const found = options(mounted.editor).find((each) => each.dataset.clipOption === id);
  if (!found) throw new Error('no option ' + name);
  return found;
};
const focused = (mounted: Mounted): string | null =>
  nameOf(
    mounted,
    (root(mounted.editor).activeElement as HTMLElement | null)?.dataset.clipOption ?? null
  );
const chosen = (mounted: Mounted) => nameOf(mounted, mounted.editor.selectedClipId);
const times = (mounted: Mounted, name: string) => {
  const id = idOf(mounted, name);
  const found = mounted.arrangement.getTracks().flatMap((t) => t.clips.filter((c) => c.id === id));
  const { start = NaN, duration = NaN } = found[0];
  return [start, duration];
};

function send(
  mounted: Mounted,
  type: 'keydown' | 'keyup',
  key: string,
  init: KeyboardEventInit = {}
) {
  const target = root(mounted.editor).activeElement ?? mounted.editor;
  const event = new KeyboardEvent(type, {
    key,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
  target.dispatchEvent(event);
  return event;
}
const down = (mounted: Mounted, key: string, init?: KeyboardEventInit) =>
  send(mounted, 'keydown', key, init);
const up = (mounted: Mounted, key: string, init?: KeyboardEventInit) =>
  send(mounted, 'keyup', key, init);
async function press(mounted: Mounted, key: string, init?: KeyboardEventInit) {
  const event = down(mounted, key, init);
  up(mounted, key, init);
  await tick();
  await mounted.editor.updateComplete;
  return event;
}
async function focus(mounted: Mounted, name: string) {
  option(mounted, name).focus();
  await mounted.editor.updateComplete;
}

describe('the list', () => {
  it('has a group for each track with clips and an option for each clip, in time order', async () => {
    const { editor } = await setup();
    expect(list(editor)?.getAttribute('aria-label')).toBe('Clips');
    const groups = [...(list(editor)?.querySelectorAll('[role=group]') ?? [])];
    expect(groups.map((each) => each.getAttribute('aria-label'))).toEqual(['One', 'Two']);
    expect(labels(editor)).toEqual([
      'a 0:01.000–0:02.000',
      'b 0:03.000–0:04.000',
      'c 0:04.000–0:05.000',
    ]);
    for (const part of root(editor).querySelectorAll('.clip-header, .clip-boundary')) {
      expect(part.getAttribute('aria-hidden')).toBe('true');
    }
  });

  it('is not there while clips cannot be edited, nor with no clip', async () => {
    const { editor } = await setup();
    editor.interactiveClips = false;
    await editor.updateComplete;
    expect(list(editor)).toBeNull();
    expect(root(editor).querySelector('[role=option], .clip-container[tabindex]')).toBeNull();
    const empty = await setup({ html: track('None') });
    expect(list(empty.editor)).toBeNull();
  });

  it('has the name the page gives it; a blank one is the default', async () => {
    const { editor } = await setup();
    for (const [given, shown] of [
      ['Clips du titre', 'Clips du titre'],
      ['  ', 'Clips'],
    ]) {
      editor.setAttribute('clip-label', given);
      await editor.updateComplete;
      expect(list(editor)?.getAttribute('aria-label')).toBe(shown);
    }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (editor as any).clipLabel = 5;
    await editor.updateComplete;
    expect(list(editor)?.getAttribute('aria-label')).toBe('Clips');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('clipLabel must be a string'));
  });

  it('has one Tab stop: the first clip, the selected one, then the one selected last', async () => {
    const mounted = await setup();
    const { editor } = mounted;
    const stops = () =>
      options(editor)
        .filter((each) => each.tabIndex === 0)
        .map((each) => nameOf(mounted, each.dataset.clipOption));
    expect(stops()).toEqual(['a']);
    editor.selectedClipId = idOf(mounted, 'c');
    await editor.updateComplete;
    expect(stops()).toEqual(['c']);
    expect(options(editor).map((each) => each.getAttribute('aria-selected'))).toEqual([
      'false',
      'false',
      'true',
    ]);
    editor.selectedClipId = null;
    await editor.updateComplete;
    expect(stops()).toEqual(['c']);
  });

  it('holds a clip that is still loading, which cannot be moved, and not one that is not drawn', async () => {
    const fake = makeFakeAdapter({ sampleRate: RATE });
    fake.holdDecode('/l.wav');
    fake.holdDecode('/d.wav');
    const mounted = await setup({
      html: track(
        'One',
        clip('a', 1),
        clip('l', 3),
        '<daw-audio-clip name="d" src="/d.wav" start="8"></daw-audio-clip>'
      ),
      fake,
      load: false,
    });
    await tick(5);
    await mounted.editor.updateComplete;
    expect(labels(mounted.editor)).toEqual(['a 0:01.000–0:02.000', 'l 0:03.000–0:04.000']);
    await focus(mounted, 'l');
    await press(mounted, 'ArrowRight', { shiftKey: true });
    expect(times(mounted, 'l')).toEqual([3, 1]);
    await press(mounted, 'ArrowRight');
    expect(focused(mounted)).toBe('a');
  });
});

describe('the keys that choose a clip', () => {
  it('select the clip that gets the focus, and its track, with one event each', async () => {
    const mounted = await setup();
    const { editor, events } = mounted;
    await focus(mounted, 'a');
    const trackId = trackIdOf(mounted, 'One');
    expect(chosen(mounted)).toBe('a');
    expect(editor.selectedTrackId).toBe(trackId);
    await press(mounted, 'ArrowRight');
    expect(events).toEqual([
      ['track-select', { trackId }],
      ['clip-select', { trackId, clipId: idOf(mounted, 'a') }],
      ['clip-select', { trackId, clipId: idOf(mounted, 'b') }],
    ]);
  });

  it.each([
    ['ArrowRight', 'a', 'b'],
    ['ArrowRight', 'b', 'a'],
    ['ArrowLeft', 'a', 'b'],
    ['ArrowDown', 'a', 'c'],
    ['ArrowUp', 'c', 'b'],
    ['ArrowUp', 'a', 'a'],
    ['Home', 'b', 'a'],
    ['End', 'a', 'b'],
  ])('%s on %s goes to %s', async (key, from, to) => {
    const mounted = await setup();
    await focus(mounted, from);
    expect((await press(mounted, key)).defaultPrevented).toBe(true);
    expect(focused(mounted)).toBe(to);
  });

  it('leave a key a listener of the page took, and keep their own from the page', async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    const heard = vi.fn((event: Event) => event.preventDefault());
    document.addEventListener('keydown', heard);
    await press(mounted, 'ArrowRight');
    expect(heard).not.toHaveBeenCalled();
    await press(mounted, ' ');
    expect(heard).toHaveBeenCalledOnce();
    document.removeEventListener('keydown', heard);
    document.addEventListener('keydown', heard, { capture: true });
    await press(mounted, 'ArrowRight');
    document.removeEventListener('keydown', heard, { capture: true });
    expect(focused(mounted)).toBe('b');
  });

  it("let the page's own shortcut have the key first", async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    const unregister = registerShortcutsFirst(mounted.editor, () => true);
    await press(mounted, 'ArrowRight');
    unregister();
    expect(focused(mounted)).toBe('a');
  });

  it('are the ones the page maps in place of the defaults', async () => {
    const mounted = await setup({
      before: (editor) => {
        editor.clipShortcuts = { nextClip: { key: 'n' } };
      },
    });
    await focus(mounted, 'a');
    await press(mounted, 'ArrowRight');
    expect(focused(mounted)).toBe('a');
    await press(mounted, 'n');
    expect(focused(mounted)).toBe('b');
    mounted.editor.clipShortcuts = null;
    await press(mounted, 'ArrowRight');
    expect(focused(mounted)).toBe('a');
  });
});

describe('the keys that move and trim', () => {
  it.each([
    ['ArrowRight', { shiftKey: true }, [1.01, 1], 'clip-move', { delta: 0.01 }],
    ['ArrowLeft', { shiftKey: true }, [0.99, 1], 'clip-move', { delta: -0.01 }],
    [']', {}, [1.01, 0.99], 'clip-trim', { boundary: 'left', delta: 0.01 }],
    ['{', { shiftKey: true }, [1, 0.99], 'clip-trim', { boundary: 'right', delta: -0.01 }],
  ] as [string, KeyboardEventInit, number[], string, object][])(
    '%s makes one step, one undo step and one event',
    async (key, init, after, type, detail) => {
      const mounted = await setup();
      await focus(mounted, 'a');
      mounted.events.length = 0;
      await press(mounted, key, init);
      expect(times(mounted, 'a')).toEqual(after);
      expect(mounted.events).toEqual([
        [type, { trackId: trackIdOf(mounted, 'One'), clipId: idOf(mounted, 'a'), ...detail }],
      ]);
      mounted.editor.undo();
      expect(times(mounted, 'a')).toEqual([1, 1]);
      expect(mounted.arrangement.canUndo).toBe(false);
    }
  );

  it('step by the snap of the editor, and by a pixel of the beats ruler', async () => {
    const mounted = await setup();
    mounted.editor.snapTo = 'beat';
    await focus(mounted, 'b');
    await press(mounted, 'ArrowLeft', { shiftKey: true });
    expect(times(mounted, 'b')).toEqual([2.5, 1]);
    mounted.editor.snapTo = 'off';
    Object.assign(mounted.editor, evenBars());
    // 120 bpm at 960 ticks a beat: 24 ticks are 12.5 ms.
    mounted.editor.samplesPerPixel = ticksZoom(24);
    await mounted.editor.updateComplete;
    await press(mounted, 'ArrowRight', { shiftKey: true });
    expect(times(mounted, 'b')).toEqual([2.5125, 1]);
    // At another tempo a pixel is no whole number of samples.
    mounted.editor.bpm = 110;
    mounted.editor.samplesPerPixel = ticksZoom(1);
    await mounted.editor.updateComplete;
    const [before] = times(mounted, 'b');
    await press(mounted, 'ArrowRight', { shiftKey: true });
    expect(times(mounted, 'b')[0] - before).toBeCloseTo(60 / 110 / 960, 7);
    // Of the tempo where the clip is, not of the first one.
    mounted.arrangement.setMusicalTime({
      tempos: [
        { beat: 0, bpm: 120 },
        { beat: 2, bpm: 40 },
      ],
      meters: [],
    });
    await mounted.editor.updateComplete;
    const [slow] = times(mounted, 'b');
    expect(slow).toBeGreaterThan(1);
    await press(mounted, 'ArrowRight', { shiftKey: true });
    expect(times(mounted, 'b')[0] - slow).toBeCloseTo(60 / 40 / 960, 7);
  });

  it('make one undo step of a held key, drawn while it is held', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    arrangement.moveClip(idOf(mounted, 'c'), 1);
    await focus(mounted, 'a');
    mounted.events.length = 0;
    const left = () => option(mounted, 'a').style.left;
    down(mounted, 'ArrowRight', { shiftKey: true });
    down(mounted, 'ArrowRight', { shiftKey: true, repeat: true });
    await editor.updateComplete;
    expect(left()).toBe('102px');
    expect(option(mounted, 'a').getAttribute('aria-label')).toBe('a 0:01.000–0:02.000');
    expect(times(mounted, 'a')).toEqual([1, 1]);
    // Undo waits for the key, as it does for a drag.
    editor.undo();
    expect(times(mounted, 'c')).toEqual([5, 1]);
    up(mounted, 'ArrowRight', { shiftKey: true });
    await editor.updateComplete;
    expect(times(mounted, 'a')).toEqual([1.02, 1]);
    expect(left()).toBe('102px');
    expect(mounted.events).toHaveLength(1);
    editor.undo();
    expect(times(mounted, 'a')).toEqual([1, 1]);
    expect(times(mounted, 'c')).toEqual([5, 1]);
  });

  it('draw the peaks and the width of a held trim', async () => {
    const mounted = await setup();
    const reextract = vi.spyOn(mounted.editor, '_reextractClipPeaks');
    await focus(mounted, 'a');
    down(mounted, ']');
    await mounted.editor.updateComplete;
    const { left, width } = option(mounted, 'a').style;
    expect([left, width]).toEqual(['101px', '99px']);
    expect(reextract).toHaveBeenCalledWith(
      idOf(mounted, 'a'),
      expect.objectContaining({ start: 1.01, offset: 0.01, duration: 0.99 })
    );
    up(mounted, ']');
  });

  it('put a held key back with Escape, which is then nobody’s again', async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    down(mounted, 'ArrowRight', { shiftKey: true });
    expect(down(mounted, 'Escape').defaultPrevented).toBe(true);
    await mounted.editor.updateComplete;
    expect(option(mounted, 'a').style.left).toBe('100px');
    up(mounted, 'ArrowRight', { shiftKey: true });
    expect(times(mounted, 'a')).toEqual([1, 1]);
    expect(down(mounted, 'Escape').defaultPrevented).toBe(false);
  });

  it('draw a clip placed on a beat where the key has it', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    Object.assign(editor, evenBars());
    editor.samplesPerPixel = ticksZoom(24);
    // One second at 120 bpm.
    arrangement.setTracks(
      arrangement.getTracks().map((t) => ({
        ...t,
        clips: t.clips.map((c) => (c.name === 'a' ? ({ ...c, startBeat: 2 } as TrackClip) : c)),
      }))
    );
    await editor.updateComplete;
    await focus(mounted, 'a');
    expect(option(mounted, 'a').style.left).toBe('80px');
    down(mounted, 'ArrowRight', { shiftKey: true });
    await editor.updateComplete;
    expect(option(mounted, 'a').style.left).toBe('81px');
    up(mounted, 'ArrowRight', { shiftKey: true });
  });

  it('make the edit when the focus leaves, and when a press begins', async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    down(mounted, 'ArrowRight', { shiftKey: true });
    await focus(mounted, 'b');
    expect(times(mounted, 'a')).toEqual([1.01, 1]);
    await focus(mounted, 'a');
    down(mounted, 'ArrowRight', { shiftKey: true });
    option(mounted, 'a').dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true, button: 2 })
    );
    expect(times(mounted, 'a')).toEqual([1.02, 1]);
  });

  it('do nothing while a clip is dragged, nor do Delete and the panel', async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    startDrag(mounted, 'b', 5);
    await press(mounted, 'ArrowRight', { shiftKey: true });
    await press(mounted, 'Delete');
    mounted.editor._clipEditing.step(idOf(mounted, 'a'), 'moveLater');
    expect(times(mounted, 'a')).toEqual([1, 1]);
    endDrag(mounted, 'pointercancel');
    await focus(mounted, 'a');
    await press(mounted, 'ArrowRight', { shiftKey: true });
    expect(times(mounted, 'a')).toEqual([1.01, 1]);
  });

  it.each([
    ['ArrowRight', { shiftKey: true }, [1.01, 1], 'moving a clip'],
    [']', {}, [1.01, 0.99], 'trimming a clip'],
  ] as [string, KeyboardEventInit, number[], string][])(
    '%s makes its edit also when the adapter throws on it',
    async (key, init, after, during) => {
      const mounted = await setup();
      const errors = vi.fn();
      const report = vi.spyOn(console, 'error').mockImplementation(() => {});
      mounted.editor.addEventListener('daw-error', errors);
      mounted.fake.adapter.updateTrack = () => {
        throw new Error('adapter');
      };
      await focus(mounted, 'a');
      mounted.events.length = 0;
      await press(mounted, key, init);
      expect(times(mounted, 'a')).toEqual(after);
      expect(errors.mock.calls[0][0].detail.operation).toBe('adapter');
      expect([...warn.mock.calls, ...report.mock.calls].flat().join()).toContain(during);
      expect(mounted.events).toHaveLength(1);
    }
  );

  describe('take a held key back when it ends with nobody letting go', () => {
    // Chromium takes the focus from an element before it is removed or once it is
    // hidden, and tells it; Firefox and WebKit do not. happy-dom does neither.
    const focusout = (mounted: Mounted) =>
      option(mounted, 'a').dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    const hide = (mounted: Mounted) => {
      option(mounted, 'a').checkVisibility = () => false;
    };

    it.each<[string, (mounted: Mounted) => void]>([
      ['editing is switched off', ({ editor }) => (editor.interactiveClips = false)],
      ['the editor is removed', ({ editor }) => editor.remove()],
      [
        'the editor is removed, and the clip told that it lost the focus',
        (mounted) => {
          focusout(mounted);
          mounted.editor.remove();
        },
      ],
      [
        'the focus leaves the hidden editor',
        (mounted) => {
          hide(mounted);
          focusout(mounted);
        },
      ],
      [
        'the key comes up in the hidden editor',
        (mounted) => {
          hide(mounted);
          up(mounted, 'ArrowRight', { shiftKey: true });
        },
      ],
    ])('%s', async (_what, end) => {
      const mounted = await setup();
      const { editor, arrangement } = mounted;
      arrangement.moveClip(idOf(mounted, 'c'), 1);
      await focus(mounted, 'a');
      down(mounted, 'ArrowRight', { shiftKey: true });
      await editor.updateComplete;
      expect(editor._dragInProgress).toBe(true);
      end(mounted);
      await editor.updateComplete;
      expect(editor._dragInProgress).toBe(false);
      expect(times(mounted, 'a')).toEqual([1, 1]);
      expect(mounted.events).not.toContainEqual(['clip-move', expect.anything()]);
      editor.undo();
      expect(times(mounted, 'c')).toEqual([4, 1]);
    });

    it('but not for a redraw that moves the box, which may tell it that it lost the focus', async () => {
      const mounted = await setup();
      const { editor } = mounted;
      await focus(mounted, 'a');
      down(mounted, 'ArrowRight', { shiftKey: true });
      const render = editor.render.bind(editor);
      vi.spyOn(editor, 'render').mockImplementation(() => {
        focusout(mounted);
        return render();
      });
      editor.requestUpdate();
      await editor.updateComplete;
      await tick();
      expect(editor._dragInProgress).toBe(true);
      up(mounted, 'ArrowRight', { shiftKey: true });
      expect(times(mounted, 'a')).toEqual([1.01, 1]);
    });
  });

  it('make a held key’s edit when Cmd goes down, after which macOS says no key-up', async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    down(mounted, 'ArrowRight', { shiftKey: true });
    down(mounted, 'Meta', { shiftKey: true, metaKey: true });
    expect(times(mounted, 'a')).toEqual([1.01, 1]);
    expect(mounted.editor._dragInProgress).toBe(false);
  });

  it('drop a held key when the editor leaves the page, and when its arrangement is swapped', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    arrangement.moveClip(idOf(mounted, 'c'), 1);
    await focus(mounted, 'a');
    down(mounted, 'ArrowRight', { shiftKey: true });
    editor.arrangement = createArrangement();
    expect(editor._dragInProgress).toBe(false);
    editor.arrangement = arrangement;
    await editor.updateComplete;
    await focus(mounted, 'a');
    down(mounted, 'ArrowRight', { shiftKey: true });
    editor.remove();
    expect(times(mounted, 'a')).toEqual([1, 1]);
    editor.undo();
    expect(times(mounted, 'c')).toEqual([4, 1]);
  });
});

describe('the view while a key moves or trims a clip', () => {
  /** happy-dom lays nothing out: a view of 300 px, and each clip where its style has it. */
  function layOut({ editor }: Mounted) {
    const view = root(editor).querySelector<HTMLElement>('.scroll-area')!;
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
    const mounted = await setup();
    const view = layOut(mounted);
    await focus(mounted, 'c');
    view.scrollLeft = 200;
    // c is at 400 to 500 px, the last of the view.
    down(mounted, 'ArrowRight', { shiftKey: true });
    expect(view.scrollLeft).toBe(200);
    await mounted.editor.updateComplete;
    expect([option(mounted, 'c').style.left, view.scrollLeft]).toEqual(['401px', 201]);
    down(mounted, 'ArrowRight', { shiftKey: true, repeat: true });
    await mounted.editor.updateComplete;
    expect(view.scrollLeft).toBe(202);
    view.scrollLeft = 900;
    down(mounted, 'Escape');
    await mounted.editor.updateComplete;
    expect([option(mounted, 'c').style.left, view.scrollLeft]).toEqual(['400px', 400]);
  });

  it('keeps the edge that is trimmed in view, and shows a clip at its limit', async () => {
    const mounted = await setup();
    const view = layOut(mounted);
    await focus(mounted, 'b');
    view.scrollLeft = 350;
    down(mounted, ']');
    await mounted.editor.updateComplete;
    expect(view.scrollLeft).toBe(301);
    down(mounted, 'Escape');
    // Up to a, whose end is at 200 px, then no further.
    down(mounted, 'ArrowLeft', { shiftKey: true, altKey: true });
    for (let i = 0; i < 12; i++) {
      down(mounted, 'ArrowLeft', { shiftKey: true, altKey: true, repeat: true });
      await mounted.editor.updateComplete;
    }
    expect([option(mounted, 'b').style.left, view.scrollLeft]).toEqual(['200px', 200]);
    view.scrollLeft = 700;
    down(mounted, 'ArrowLeft', { shiftKey: true, altKey: true, repeat: true });
    await mounted.editor.updateComplete;
    expect(view.scrollLeft).toBe(200);
    up(mounted, 'ArrowLeft', { shiftKey: true, altKey: true });
  });

  it('stays with the clip that got the focus when a held key is left', async () => {
    const mounted = await setup();
    const view = layOut(mounted);
    await focus(mounted, 'c');
    view.scrollLeft = 300;
    down(mounted, 'ArrowRight', { shiftKey: true });
    await mounted.editor.updateComplete;
    view.scrollLeft = 0;
    await focus(mounted, 'a');
    expect(view.scrollLeft).toBe(0);
  });

  it('is drawn to the end of a clip that the key takes past the audio', async () => {
    const mounted = await setup();
    mounted.editor.snapTo = 'bar';
    await focus(mounted, 'c');
    down(mounted, 'ArrowRight', { shiftKey: true, altKey: true });
    await mounted.editor.updateComplete;
    const { left, width } = option(mounted, 'c').style;
    const drawn = root(mounted.editor).querySelector<HTMLElement>('.timeline')!.style.width;
    expect(parseFloat(left)).toBe(2400);
    expect(parseFloat(drawn)).toBeGreaterThanOrEqual(parseFloat(left) + parseFloat(width));
    up(mounted, 'ArrowRight', { shiftKey: true, altKey: true });
  });
});

describe('a clip that is removed with the focus on it', () => {
  it.each(['Delete', 'Backspace'])('%s removes it, and the next one is chosen', async (key) => {
    const mounted = await setup();
    await focus(mounted, 'a');
    mounted.events.length = 0;
    const next = { trackId: trackIdOf(mounted, 'One'), clipId: idOf(mounted, 'b') };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const draw = vi.spyOn(mounted.editor as any, 'render');
    await press(mounted, key);
    await mounted.editor.updateComplete;
    expect(labels(mounted.editor)).toHaveLength(2);
    expect(focused(mounted)).toBe('b');
    expect(chosen(mounted)).toBe('b');
    expect(mounted.events).toEqual([['clip-select', next]]);
    // Drawn once, with the next clip chosen already.
    expect(draw).toHaveBeenCalledTimes(1);
    mounted.editor.undo();
    expect(times(mounted, 'a')).toEqual([1, 1]);
  });

  it('takes a held move back first', async () => {
    const mounted = await setup();
    await focus(mounted, 'a');
    mounted.events.length = 0;
    down(mounted, 'ArrowRight', { shiftKey: true });
    down(mounted, 'Delete');
    up(mounted, 'ArrowRight', { shiftKey: true });
    expect(mounted.editor._dragInProgress).toBe(false);
    await tick(2);
    expect(mounted.events.map((each) => (each as unknown[])[0])).toEqual(['clip-select']);
    mounted.editor.undo();
    expect(times(mounted, 'a')).toEqual([1, 1]);
  });

  it('goes to a clip of another track when its own has none left, also with the track', async () => {
    for (const remove of [
      async (mounted: Mounted) => void (await press(mounted, 'Delete')),
      async (mounted: Mounted) => mounted.editor.removeTrack(trackIdOf(mounted, 'Two')),
    ]) {
      const mounted = await setup();
      await focus(mounted, 'c');
      await remove(mounted);
      await tick(2);
      await mounted.editor.updateComplete;
      expect(focused(mounted)).toBe('b');
      expect(mounted.editor.selectedTrackId).toBe(trackIdOf(mounted, 'One'));
    }
  });

  it('goes to the timeline when no clip is left', async () => {
    const mounted = await setup({ html: track('One', clip('a', 1)) });
    await focus(mounted, 'a');
    await press(mounted, 'Delete');
    const { activeElement } = root(mounted.editor);
    expect(activeElement?.classList.contains('scroll-area')).toBe(true);
  });

  it('leaves the focus alone when it was elsewhere', async () => {
    const mounted = await setup();
    mounted.editor.removeClip(idOf(mounted, 'a'));
    await tick(2);
    await mounted.editor.updateComplete;
    expect(document.activeElement).toBe(document.body);
    expect(mounted.editor.selectedClipId).toBeNull();
  });

  it('stays on a clip that changes its place in the page', async () => {
    const mounted = await setup({ html: track('One', clip('a', 1), clip('b', 3)) });
    await focus(mounted, 'a');
    mounted.arrangement.setTracks(
      mounted.arrangement.getTracks().map((t) => ({
        ...t,
        clips: t.clips.map((c) => (c.name === 'b' ? { ...c, start: 0 } : c)),
      }))
    );
    await mounted.editor.updateComplete;
    expect(labels(mounted.editor)[0]).toMatch(/^b/);
    expect(focused(mounted)).toBe('a');
  });
});

const timeline = ({ editor }: Mounted) => root(editor).querySelector('.timeline') as HTMLElement;
const pointer = (type: string, clientX: number, init: PointerEventInit = {}) =>
  new PointerEvent(type, {
    clientX,
    clientY: 10,
    pointerId: 1,
    isPrimary: true,
    bubbles: true,
    composed: true,
    cancelable: true,
    ...init,
  });
const headerOf = (mounted: Mounted, name: string) =>
  option(mounted, name).querySelector('.clip-header') as HTMLElement;
function startDrag(mounted: Mounted, name: string, by: number) {
  headerOf(mounted, name).dispatchEvent(pointer('pointerdown', 100));
  timeline(mounted).dispatchEvent(pointer('pointermove', 100 + by));
}
const endDrag = (mounted: Mounted, type = 'pointerup') =>
  timeline(mounted).dispatchEvent(pointer(type, 100));

/** Rows of 100 px below each other, in a timeline that is as wide as they are. */
function layOut(mounted: Mounted) {
  const rows = [...root(mounted.editor).querySelectorAll('.track-row')];
  const measure = Element.prototype.getBoundingClientRect;
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('timeline')) return new DOMRect(0, 0, 100_000, rows.length * 100);
    const at = rows.indexOf(this);
    return at < 0 ? measure.call(this) : new DOMRect(0, at * 100, 100_000, 100);
  });
}
/** A press and a release at `seconds` in the row of that index, `to` seconds for a drag. */
function pressAt(mounted: Mounted, seconds: number, row: number, to = seconds) {
  const clientY = row * 100 + 50;
  timeline(mounted).dispatchEvent(pointer('pointerdown', seconds * 100, { clientY }));
  if (to !== seconds) {
    timeline(mounted).dispatchEvent(pointer('pointermove', to * 100, { clientY }));
  }
  timeline(mounted).dispatchEvent(pointer('pointerup', to * 100, { clientY }));
}

describe('a press', () => {
  it('on a header or a trim handle focuses and selects the clip', async () => {
    const mounted = await setup();
    headerOf(mounted, 'a').dispatchEvent(pointer('pointerdown', 100));
    expect([focused(mounted), chosen(mounted)]).toEqual(['a', 'a']);
    endDrag(mounted);
    option(mounted, 'c').querySelector('.clip-boundary')!.dispatchEvent(pointer('pointerdown', 1));
    expect([focused(mounted), chosen(mounted)]).toEqual(['c', 'c']);
    endDrag(mounted);
    // The box has the focus already.
    mounted.editor.selectedTrackId = trackIdOf(mounted, 'One');
    expect(mounted.editor.selectedClipId).toBeNull();
    headerOf(mounted, 'c').dispatchEvent(pointer('pointerdown', 100));
    expect(chosen(mounted)).toBe('c');
  });

  it('of a finger that scrolls the timeline selects nothing, a tap and a held one do', async () => {
    const mounted = await setup({ before: (editor) => (editor.touchOptimized = true) });
    const finger = (type: string, x: number) => pointer(type, x, { pointerType: 'touch' });
    headerOf(mounted, 'a').dispatchEvent(finger('pointerdown', 100));
    timeline(mounted).dispatchEvent(finger('pointermove', 160));
    expect(chosen(mounted)).toBeNull();
    timeline(mounted).dispatchEvent(finger('pointercancel', 160));
    expect(chosen(mounted)).toBeNull();
    headerOf(mounted, 'a').dispatchEvent(finger('pointerdown', 100));
    timeline(mounted).dispatchEvent(finger('pointerup', 100));
    expect([focused(mounted), chosen(mounted)]).toEqual(['a', 'a']);
    vi.useFakeTimers();
    try {
      headerOf(mounted, 'c').dispatchEvent(finger('pointerdown', 100));
      vi.runOnlyPendingTimers();
      expect([focused(mounted), chosen(mounted)]).toEqual(['c', 'c']);
      timeline(mounted).dispatchEvent(finger('pointerup', 100));
    } finally {
      vi.useRealTimers();
    }
  });

  it("on a clip's body selects it, and one beside every clip selects none", async () => {
    const mounted = await setup({
      html: track('One', clip('a', 1), clip('b', 2)) + track('Two', clip('c', 4)),
    });
    layOut(mounted);
    pressAt(mounted, 1.5, 0);
    expect(chosen(mounted)).toBe('a');
    // Where two clips touch, the one that begins there.
    pressAt(mounted, 2, 0);
    expect(chosen(mounted)).toBe('b');
    pressAt(mounted, 5.5, 0);
    expect(mounted.editor.selectedClipId).toBeNull();
    expect(mounted.editor.selectedTrackId).toBe(trackIdOf(mounted, 'One'));
    pressAt(mounted, 4.5, 1);
    expect(chosen(mounted)).toBe('c');
    // The time of the press as it is: snapped, this one is at the next clip.
    mounted.editor.snapTo = 'beat';
    pressAt(mounted, 1.9, 0);
    expect(chosen(mounted)).toBe('a');
    // Below the rows.
    pressAt(mounted, 4.5, 2);
    expect(mounted.editor.selectedClipId).toBeNull();
  });

  it("on a clip's body selects it during a take too", async () => {
    const mounted = await setup();
    layOut(mounted);
    Object.defineProperty(mounted.editor, '_playheadHeld', { value: true });
    pressAt(mounted, 1.5, 0);
    expect(chosen(mounted)).toBe('a');
  });

  it('on the ruler leaves the selected clip', async () => {
    const mounted = await setup();
    layOut(mounted);
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    pressAt(mounted, 6, -1);
    expect(chosen(mounted)).toBe('a');
  });

  it('that draws a selection chooses the track alone', async () => {
    const mounted = await setup();
    layOut(mounted);
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    pressAt(mounted, 3.2, 0, 3.8);
    expect(chosen(mounted)).toBe('a');
    pressAt(mounted, 4.2, 2, 4.8);
    expect(mounted.editor.selectedClipId).toBeNull();
    expect(mounted.editor.selectedTrackId).toBe(trackIdOf(mounted, 'Two'));
  });

  it('selects no clip while clips cannot be edited, nor clears one', async () => {
    const mounted = await setup({ before: (editor) => (editor.interactiveClips = false) });
    layOut(mounted);
    pressAt(mounted, 1.5, 0);
    expect(mounted.editor.selectedClipId).toBeNull();
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    pressAt(mounted, 3.5, 0);
    expect(chosen(mounted)).toBe('a');
  });
});

describe('editor.selectedClipId', () => {
  it('is none at first, and choosing one chooses its track', async () => {
    const mounted = await setup();
    const { editor, events } = mounted;
    expect(editor.selectedClipId).toBeNull();
    const seen: unknown[] = [];
    editor.addEventListener('daw-track-select', () => seen.push(editor.selectedClipId));
    editor.selectedClipId = idOf(mounted, 'c');
    editor.selectedClipId = idOf(mounted, 'c');
    expect(editor.selectedTrackId).toBe(trackIdOf(mounted, 'Two'));
    expect(events.map((each) => (each as unknown[])[0])).toEqual(['track-select', 'clip-select']);
    expect(seen).toEqual([idOf(mounted, 'c')]);
  });

  it('is not announced when a listener has chosen another meanwhile', async () => {
    const mounted = await setup();
    const { editor, events } = mounted;
    editor.addEventListener('daw-track-select', () => (editor.selectedClipId = null));
    editor.selectedClipId = idOf(mounted, 'c');
    expect(events).toHaveLength(1);
  });

  it('is cleared by null with no event, and the track stays', async () => {
    const mounted = await setup();
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    mounted.events.length = 0;
    mounted.editor.selectedClipId = null;
    expect(mounted.editor.selectedClipId).toBeNull();
    expect(mounted.editor.selectedTrackId).toBe(trackIdOf(mounted, 'One'));
    expect(mounted.events).toEqual([]);
  });

  it('is cleared when another track is chosen, not when its own is', async () => {
    const mounted = await setup();
    const { editor } = mounted;
    editor.selectedClipId = idOf(mounted, 'a');
    editor.selectedTrackId = trackIdOf(mounted, 'One');
    expect(chosen(mounted)).toBe('a');
    editor.selectedTrackId = trackIdOf(mounted, 'Two');
    expect(editor.selectedClipId).toBeNull();
  });

  it('is cleared when the clip is removed, and an Undo does not choose it again', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    editor.selectedClipId = idOf(mounted, 'a');
    arrangement.moveClip(idOf(mounted, 'a'), 0.5);
    expect(chosen(mounted)).toBe('a');
    arrangement.removeClip(idOf(mounted, 'a'));
    expect(editor.selectedClipId).toBeNull();
    arrangement.undo();
    expect(editor.selectedClipId).toBeNull();
  });

  it('is cleared when the clip goes to another track, and with its track', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    const moved = idOf(mounted, 'a');
    editor.selectedClipId = moved;
    const [one, , two] = arrangement.getTracks();
    arrangement.setTracks([
      { ...one, clips: one.clips.filter((c) => c.id !== moved) },
      { ...two, clips: [...two.clips, ...one.clips.filter((c) => c.id === moved)] },
    ]);
    // A `setTracks` says nothing; the next change is looked at.
    arrangement.moveClip(idOf(mounted, 'c'), 1);
    expect(editor.selectedClipId).toBeNull();
    editor.selectedClipId = idOf(mounted, 'c');
    arrangement.removeTrack(two.id);
    expect(editor.selectedClipId).toBeNull();
  });

  it('stays on the focused clip that `setTracks` puts on another track, which is chosen with it', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    await focus(mounted, 'a');
    mounted.events.length = 0;
    const moved = idOf(mounted, 'a');
    const [one, , two] = arrangement.getTracks();
    arrangement.setTracks([
      { ...one, clips: one.clips.filter((c) => c.id !== moved) },
      { ...two, clips: [...one.clips.filter((c) => c.id === moved), ...two.clips] },
    ]);
    await editor.updateComplete;
    expect([focused(mounted), chosen(mounted)]).toEqual(['a', 'a']);
    expect(editor.selectedTrackId).toBe(two.id);
    expect(mounted.events).toEqual([
      ['track-select', { trackId: two.id }],
      ['clip-select', { trackId: two.id, clipId: moved }],
    ]);
    arrangement.moveClip(idOf(mounted, 'c'), 1);
    expect(chosen(mounted)).toBe('a');
  });

  it('stays while the app empties the tracks and sets them again', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    editor.selectedClipId = idOf(mounted, 'a');
    const tracks = arrangement.getTracks();
    arrangement.setTracks([]);
    arrangement.setTracks(tracks);
    expect(chosen(mounted)).toBe('a');
  });

  it('is cleared at a reconnect when the clip went meanwhile, and by a swap', async () => {
    const mounted = await setup();
    const { editor, arrangement } = mounted;
    editor.selectedClipId = idOf(mounted, 'a');
    editor.remove();
    arrangement.removeClip(idOf(mounted, 'a'));
    document.body.append(editor);
    await tick(2);
    expect(editor.selectedClipId).toBeNull();
    expect(editor.selectedTrackId).toBe(trackIdOf(mounted, 'One'));
    editor.selectedClipId = idOf(mounted, 'b');
    editor.arrangement = createArrangement();
    expect(editor.selectedClipId).toBeNull();
  });

  it('refuses an id that no track holds with a warning: what was chosen stays', async () => {
    const mounted = await setup();
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    mounted.editor.selectedClipId = 'nobody';
    expect(chosen(mounted)).toBe('a');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('selectedClipId: no clip "nobody"'));
  });

  it('is a later choice than the use of a track control that waits for its event', async () => {
    const mounted = await setup({
      html:
        track('One', clip('a', 1)) +
        '<daw-track name="Two"><div slot="controls"><input></div></daw-track>',
    });
    const { editor } = mounted;
    editor.selectedTrackId = trackIdOf(mounted, 'One');
    editor.querySelector('input')!.dispatchEvent(new Event('input', { bubbles: true }));
    const row = root(editor).querySelectorAll('.controls-row')[1];
    row.dispatchEvent(new Event('input'));
    editor.selectedClipId = idOf(mounted, 'a');
    await tick(5);
    expect(chosen(mounted)).toBe('a');
  });

  it('is nothing in an editor inside another, which draws no list either', async () => {
    const outer = await setup();
    const nested = document.createElement('daw-editor') as DawEditorElement;
    nested.interactiveClips = true;
    nested.arrangement = outer.arrangement;
    nested.selectedClipId = idOf(outer, 'a');
    outer.editor.append(nested);
    await nested.updateComplete;
    expect(list(nested)).toBeNull();
    expect(nested._selectedClip()).toBeNull();
  });
});

describe('the mark of the selected clip', () => {
  const css = clipStyles.cssText.replace(/\s+/g, ' ');
  it('is on the selected clip alone, loading or not', async () => {
    const mounted = await setup();
    const marks = () => root(mounted.editor).querySelectorAll('.selected-clip-mark');
    expect(marks()).toHaveLength(0);
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    await mounted.editor.updateComplete;
    expect(marks()).toHaveLength(1);
    expect(marks()[0].parentElement).toBe(option(mounted, 'a'));
    expect(marks()[0].getAttribute('aria-hidden')).toBe('true');
  });

  it("is a line in the clip indicator's colour, wider and in the selected track's system colour in forced colours", () => {
    expect(css).toMatch(
      /\.selected-clip-mark \{[^}]*inset: 2px 0;[^}]*pointer-events: none; border: 2px solid var\(--daw-selected-clip-indicator-color, var\(--daw-selected-track-indicator-color,/
    );
    const forced = css.slice(css.indexOf('@media (forced-colors: active) { .selected-clip-mark'));
    expect(forced).toMatch(
      new RegExp(
        `^[^{]*\\{ \\.selected-clip-mark \\{ forced-color-adjust: none; border: 4px solid ${FORCED_SYSTEM_COLORS.selectedTrack};`
      )
    );
  });

  it('has the focus ring inside it, not over it', () => {
    const ring = css.slice(css.indexOf('.clip-container:focus-visible::after {'));
    const insets = [...ring.matchAll(/inset: (\d+)px min\(\1px, 50% - [34]px\);/g)];
    // The track's line and the mark: 2 + 2, and 2 + 5 in forced colours.
    expect(insets.slice(0, 2).map((each) => each[1])).toEqual(['4', '7']);
    // The name moves off it.
    expect(css).toMatch(
      /\.clip-container:focus-visible \.clip-header span \{\s*transform: translateY\(4px\);/
    );
  });

  it('leaves presses on the body of a clip to the timeline', () => {
    expect(css).toContain('.clip-container[data-clip-option] { pointer-events: none; }');
    expect(css).toContain(
      '.clip-container[data-clip-option] > :is(.clip-header[data-interactive], .clip-boundary) { pointer-events: auto; }'
    );
  });
});

describe('<daw-clip-controls> of the editor', () => {
  async function withPanel() {
    const mounted = await setup();
    mounted.editor.id = 'editor';
    const panel = document.createElement('daw-clip-controls') as DawClipControlsElement;
    panel.for = 'editor';
    document.body.append(panel);
    await panel.updateComplete;
    const inPanel = (selector: string) => panel.shadowRoot!.querySelector<HTMLElement>(selector)!;
    const button = (name: string) =>
      [...panel.shadowRoot!.querySelectorAll('button')].find(
        (each) => each.textContent?.trim() === name
      )!;
    const clickOn = async (name: string) => {
      await panel.updateComplete;
      button(name).focus();
      button(name).click();
      await tick();
      await mounted.editor.updateComplete;
      await panel.updateComplete;
    };
    return { mounted, panel, inPanel, button, clickOn };
  }

  it('follows the selected clip and its times', async () => {
    const { mounted, panel, inPanel } = await withPanel();
    expect(inPanel('#name').textContent).toBe('No clip selected');
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    await panel.updateComplete;
    expect(inPanel('#name').textContent).toBe('a');
    mounted.arrangement.moveClip(idOf(mounted, 'a'), 0.5);
    await panel.updateComplete;
    expect((inPanel('#start') as HTMLInputElement).value).toBe('0:01.500');
    mounted.editor.selectedClipId = null;
    await panel.updateComplete;
    expect(inPanel('#name').textContent).toBe('No clip selected');
  });

  it('moves and trims it, one undo step and one event a press', async () => {
    const { mounted, clickOn } = await withPanel();
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    mounted.events.length = 0;
    await clickOn('Move later');
    await clickOn('Trim end earlier');
    expect(times(mounted, 'a')).toEqual([1.01, 0.99]);
    expect(mounted.events.map((each) => (each as unknown[])[0])).toEqual([
      'clip-move',
      'clip-trim',
    ]);
    mounted.editor.undo();
    expect(times(mounted, 'a')).toEqual([1.01, 1]);
  });

  describe('a typed time, left for another clip', () => {
    async function typed() {
      const given = await withPanel();
      const { mounted, panel, inPanel } = given;
      mounted.editor.selectedClipId = idOf(mounted, 'a');
      await panel.updateComplete;
      const input = inPanel('#start') as HTMLInputElement;
      input.focus();
      input.value = '1.5';
      input.dispatchEvent(new Event('input'));
      await panel.updateComplete;
      return { ...given, input };
    }

    it('moves the clip it was typed for, one undo step before the edit of the other', async () => {
      const { mounted, input } = await typed();
      input.dispatchEvent(new FocusEvent('blur', { relatedTarget: mounted.editor }));
      option(mounted, 'c').focus();
      mounted.arrangement.moveClip(idOf(mounted, 'c'), 1);
      await tick();
      expect(chosen(mounted)).toBe('c');
      expect([times(mounted, 'a')[0], times(mounted, 'c')[0]]).toEqual([1.5, 5]);
      mounted.editor.undo();
      expect([times(mounted, 'a')[0], times(mounted, 'c')[0]]).toEqual([1.5, 4]);
      mounted.editor.undo();
      expect(times(mounted, 'a')[0]).toBe(1);
      expect(mounted.arrangement.canUndo).toBe(false);
    });

    it('does nothing when that clip is gone in the same task', async () => {
      const { mounted, input } = await typed();
      const before = [times(mounted, 'b'), times(mounted, 'c')];
      input.dispatchEvent(new FocusEvent('blur'));
      mounted.arrangement.removeClip(idOf(mounted, 'a'));
      await tick();
      expect([times(mounted, 'b'), times(mounted, 'c')]).toEqual(before);
      mounted.editor.undo();
      expect(times(mounted, 'a')).toEqual([1, 1]);
      expect(mounted.arrangement.canUndo).toBe(false);
    });
  });

  it('removes the clip, keeps the focus and has no clip then', async () => {
    const { mounted, panel, clickOn, button } = await withPanel();
    mounted.editor.selectedClipId = idOf(mounted, 'a');
    await clickOn('Remove clip');
    expect(labels(mounted.editor)).toHaveLength(2);
    expect(mounted.editor.selectedClipId).toBeNull();
    expect(panel.shadowRoot!.activeElement).toBe(button('Remove clip'));
    mounted.editor.undo();
    expect(times(mounted, 'a')).toEqual([1, 1]);
  });

  it("takes the page's words", async () => {
    const { mounted, panel, button } = await withPanel();
    mounted.editor.clipControlsText = { removeClip: 'Supprimer' };
    await panel.updateComplete;
    expect(button('Supprimer')).toBeDefined();
  });
});

describe('a MIDI clip', () => {
  it('is trimmed by a key and by its handle, and its notes are drawn from the new start', async () => {
    const mounted = await setup({ html: '' });
    const { editor } = mounted;
    await editor.addTrack({
      name: 'Keys',
      midi: { notes: [{ midi: 60, name: 'C4', startBeat: 1, durationBeats: 3, velocity: 0.8 }] },
    });
    await editor.updateComplete;
    const name = mounted.arrangement.getTracks()[0].clips[0].name ?? '';
    const roll = () => option(mounted, name).querySelector('daw-piano-roll')!;
    /** The whole pixel the clip is drawn from, 0.01 s each, and where on the timeline its notes begin. */
    const drawn = () => {
      const left = parseFloat(option(mounted, name).style.left);
      return [left, expect.closeTo(left + roll().pixelAtBeat!(0), 6)];
    };
    const from = (left: number) => [left, 0];
    const step = 0.01;
    const [start, duration] = times(mounted, name);
    await focus(mounted, name);
    down(mounted, ']');
    await editor.updateComplete;
    expect(from(1)).toEqual(drawn());
    up(mounted, ']');
    expect(times(mounted, name)).toEqual([
      expect.closeTo(start + step, 5),
      expect.closeTo(duration - step, 5),
    ]);
    await editor.updateComplete;
    const handle = option(mounted, name).querySelector('[data-boundary-edge=left]')!;
    handle.dispatchEvent(pointer('pointerdown', 100));
    timeline(mounted).dispatchEvent(pointer('pointermove', 120));
    expect(from(21)).toEqual(drawn());
    expect(roll().length).toBe(parseFloat(option(mounted, name).style.width));
    timeline(mounted).dispatchEvent(pointer('pointercancel', 120));
    expect(from(1)).toEqual(drawn());
    handle.dispatchEvent(pointer('pointerdown', 100));
    timeline(mounted).dispatchEvent(pointer('pointermove', 120));
    timeline(mounted).dispatchEvent(pointer('pointerup', 120));
    expect(times(mounted, name)[0]).toBeCloseTo(start + step + 0.2, 5);
    await editor.updateComplete;
    const { length } = roll();
    const end = option(mounted, name).querySelector('[data-boundary-edge=right]')!;
    end.dispatchEvent(pointer('pointerdown', 200));
    timeline(mounted).dispatchEvent(pointer('pointermove', 180));
    expect(from(21)).toEqual(drawn());
    expect(roll().length).toBe(length - 20);
    timeline(mounted).dispatchEvent(pointer('pointercancel', 180));
  });

  it('moved over another tempo, by the pointer and by a key, is as wide as the release makes it', async () => {
    const mounted = await setup({ html: '' });
    const { editor } = mounted;
    const tempos = [
      { beat: 0, bpm: 120 },
      { beat: 2, bpm: 60 },
    ];
    mounted.arrangement.setMusicalTime({ tempos, meters: [] });
    await editor.addTrack({
      name: 'Keys',
      midi: { notes: [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 2, velocity: 0.8 }] },
    });
    await editor.updateComplete;
    const name = mounted.arrangement.getTracks()[0].clips[0].name ?? '';
    const drawn = () => {
      const box = option(mounted, name);
      const roll = box.querySelector('daw-piano-roll')!;
      const beats = [0, 1, 2].map((beat) => Math.round(roll.pixelAtBeat!(beat)));
      return { left: box.style.left, width: box.style.width, length: roll.length, beats };
    };
    expect(drawn()).toMatchObject({ width: '100px', beats: [0, 50, 100] });

    const header = option(mounted, name).querySelector('.clip-header')!;
    header.dispatchEvent(pointer('pointerdown', 10));
    timeline(mounted).dispatchEvent(pointer('pointermove', 60));
    const dragged = drawn();
    // Half a second later: a beat at 120 bpm, then one at 60.
    expect(dragged).toEqual({ left: '50px', width: '150px', length: 150, beats: [0, 50, 150] });
    timeline(mounted).dispatchEvent(pointer('pointerup', 60));
    await editor.updateComplete;
    expect(drawn()).toEqual(dragged);

    await focus(mounted, name);
    down(mounted, 'ArrowRight', { shiftKey: true });
    await editor.updateComplete;
    const held = drawn();
    expect(held).not.toEqual(dragged);
    up(mounted, 'ArrowRight');
    await editor.updateComplete;
    expect(drawn()).toEqual(held);
  });
});

// The zoom or the tempo changes while a key holds a move or a trim of a clip: it
// is taken back, as Escape does, when the clip's box is then another one.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createClipFromSeconds, createTrack } from '@waveform-playlist/core';
import {
  makeAudioBuffer,
  makeFakeAdapter,
  mountEditor,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import { temposOf } from './helpers/song-tempo';
import { evenBars, ticksZoom } from './helpers/even-bars';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Editor = any;
type Change = (editor: Editor) => void;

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

/** 120 bpm, and `later` from `from` seconds on. */
function setTempo(editor: Editor, later: number, from = 0.5) {
  editor.arrangement.setMusicalTime({ tempos: temposOf(120, [from * 2, later]), meters: [] });
}

/** A clip of 2 s from 0 s, at 4 ticks a pixel: 960 px wide at 120 bpm. */
async function mounted(before: Change = () => {}) {
  const editor: Editor = await mountEditor({
    adapter: makeFakeAdapter({ sampleRate: 48000 }).adapter,
    before: (e) => {
      stubPeakPipeline(e);
      e.setAttribute('interactive-clips', '');
      e.setAttribute('clip-headers', '');
    },
  });
  Object.assign(editor, { bpm: 120, ...evenBars(4) });
  before(editor);
  const clip = createClipFromSeconds({ start: 0, duration: 2, audioBuffer: makeAudioBuffer(3) });
  editor.arrangement.addTrack(createTrack({ name: 't', clips: [clip] }));
  const settled = async () => {
    await tick(3);
    await editor.updateComplete;
  };
  await settled();
  editor.arrangement.clearHistory();
  const option = () => editor.shadowRoot.querySelector('[role=option]') as HTMLElement;
  option().focus();
  await settled();
  const edits = vi.fn();
  editor.addEventListener('daw-clip-move', edits);
  editor.addEventListener('daw-clip-trim', edits);
  const send = async (type: string, key: string, init: KeyboardEventInit = {}) => {
    const shiftKey = key === 'ArrowRight' || key === '{';
    option().dispatchEvent(
      new KeyboardEvent(type, { key, shiftKey, bubbles: true, composed: true, ...init })
    );
    await settled();
  };
  return {
    editor,
    settled,
    edits,
    box: () => ({ left: option().style.left, width: option().style.width }),
    down: (key: string) => send('keydown', key),
    repeat: (key: string) => send('keydown', key, { repeat: true }),
    up: (key: string) => send('keyup', key),
    times: () => {
      const { start, duration } = editor.arrangement.getTracks()[0].clips[0];
      return [start, duration];
    },
  };
}

const KEYS = [
  ['a move', 'ArrowRight', { left: '1px', width: '960px' }],
  ['a trim of the start', ']', { left: '1px', width: '959px' }],
  ['a trim of the end', '{', { left: '0px', width: '959px' }],
] as const;

const CHANGES: ReadonlyArray<readonly [string, Change, Change, string]> = [
  ['a zoom on even bars', () => {}, (e) => (e.samplesPerPixel = ticksZoom(8)), '480px'],
  [
    'a zoom by samplesPerPixel, in time mode',
    (e) => Object.assign(e, { scaleMode: 'temporal', timelineAxis: 'time', samplesPerPixel: 100 }),
    (e) => (e.samplesPerPixel = 200),
    '480px',
  ],
  // As wide on both at 120 bpm.
  ['even time', () => {}, (e) => (e.timelineAxis = 'time'), '960px'],
  ['another bpm', () => {}, (e) => (e.bpm = 60), '480px'],
  ['another second tempo', (e) => setTempo(e, 120), (e) => setTempo(e, 60), '600px'],
];

describe('<daw-editor>: a key holds a clip', () => {
  for (const [name, before, change, width] of CHANGES) {
    it.each(KEYS)(`${name} takes back %s`, async (_what, key, held) => {
      const { editor, settled, box, edits, down, repeat, up, times } = await mounted(before);
      expect(box()).toEqual({ left: '0px', width: '960px' });
      await down(key);
      expect(box()).toEqual(held);
      change(editor);
      await settled();
      expect(box()).toEqual({ left: '0px', width });
      expect(editor._clips.isHeld).toBe(false);
      await repeat(key);
      await up(key);
      expect(box()).toEqual({ left: '0px', width });
      expect(edits).not.toHaveBeenCalled();
      expect(times()).toEqual([0, 2]);
      expect(editor.arrangement.canUndo).toBe(false);
      // Pressed again it is a new edit.
      await down(key);
      await up(key);
      expect(edits).toHaveBeenCalledTimes(1);
    });
  }

  it('also at its limit, where nothing is drawn', async () => {
    const { editor, settled, down, repeat, up, edits } = await mounted();
    await down('[');
    expect(editor._clips.edit).toBeNull();
    editor.samplesPerPixel = ticksZoom(8);
    await settled();
    expect(editor._clips.isHeld).toBe(false);
    await repeat('[');
    await up('[');
    expect(edits).not.toHaveBeenCalled();
  });

  it('also when the key repeats before the zoom is drawn', async () => {
    const { editor, box, edits, down, repeat, up } = await mounted();
    await down('ArrowRight');
    editor.samplesPerPixel = ticksZoom(8);
    await repeat('ArrowRight');
    expect(box()).toEqual({ left: '0px', width: '480px' });
    await up('ArrowRight');
    expect(edits).not.toHaveBeenCalled();
  });

  it('a zoom that changes nothing on the screen leaves the key', async () => {
    const { editor, settled, edits, down, up } = await mounted();
    await down('ArrowRight');
    editor.samplesPerPixel = ticksZoom(4);
    await settled();
    // The ruler of minutes over the same even bars.
    editor.scaleMode = 'temporal';
    await settled();
    // There and back before it is drawn.
    editor.samplesPerPixel = ticksZoom(8);
    editor.samplesPerPixel = ticksZoom(4);
    await settled();
    expect(editor._clips.isHeld).toBe(true);
    await up('ArrowRight');
    expect(edits).toHaveBeenCalledTimes(1);
  });

  it('a tempo change after the clip, and another meter, leave the key', async () => {
    const { editor, settled, edits, down, up } = await mounted((e) => setTempo(e, 120));
    await down(']');
    setTempo(editor, 60, 2);
    await settled();
    editor.timeSignature = [3, 4];
    await settled();
    expect(editor._clips.isHeld).toBe(true);
    await up(']');
    expect(edits).toHaveBeenCalledTimes(1);
  });

  it('in time mode, where the tempo moves nothing of the clip, the key goes on', async () => {
    const { editor, settled, down } = await mounted((e) => {
      setTempo(e, 120);
      Object.assign(e, { scaleMode: 'temporal', timelineAxis: 'time' });
    });
    await down('ArrowRight');
    setTempo(editor, 60);
    await settled();
    expect(editor._clips.isHeld).toBe(true);
  });

  it('a key pressed after a zoom is held to the new zoom', async () => {
    const { editor, settled, down, up, edits } = await mounted();
    await down('ArrowRight');
    await up('ArrowRight');
    editor.samplesPerPixel = ticksZoom(8);
    await settled();
    await down('ArrowRight');
    editor.requestUpdate();
    await settled();
    expect(editor._clips.isHeld).toBe(true);
    await up('ArrowRight');
    expect(edits).toHaveBeenCalledTimes(2);
  });
});

// The track of a take stays (maintainer, 2026-12-24): every way <daw-editor>
// has to remove a track. What an Undo does to a take is in
// daw-editor-take-transport.test.ts; the rule itself in engine's
// trackOfATake.test.ts, React's in the React package's.
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createTrack } from '@waveform-playlist/core';
import { createArrangement } from '@waveform-playlist/engine';
import { addFakeTake } from './helpers/fake-take';
import {
  makeAudioFile,
  makeFakeAdapter,
  mountEditor,
  restoreFetch,
  settle,
  stubFetch,
  stubPeakPipeline,
  tick,
} from './helpers/editor-harness';
import type { DawErrorDetail } from '../events';

beforeAll(async () => {
  await import('../index');
});
beforeEach(() => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  stubFetch({ '/a.wav': 'ok', '/b.wav': 'ok' });
});
afterEach(() => {
  document.body.innerHTML = '';
  restoreFetch();
  vi.restoreAllMocks();
});

const REFUSED = 'Cannot remove track "A": a take is being recorded onto it, or saved.';

async function setup() {
  const editor = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    before: (e) => void stubPeakPipeline(e),
    html: `<daw-track name="A"><daw-audio-clip src="/a.wav"></daw-audio-clip></daw-track>
      <daw-track name="B" src="/b.wav"></daw-track>`,
  });
  await settle(editor);
  const element = editor.querySelector('daw-track')!;
  const trackId = element.trackId;
  const errors: DawErrorDetail[] = [];
  editor.addEventListener('daw-error', (e) =>
    errors.push((e as CustomEvent<DawErrorDetail>).detail)
  );
  const removed: string[] = [];
  editor.addEventListener('daw-track-removed', (e) =>
    removed.push((e as CustomEvent<{ trackId: string }>).detail.trackId)
  );
  const names = () => editor.arrangement.getTracks().map((t) => t.name);
  return { editor, element, trackId, errors, removed, names };
}

describe('removeTrack()', () => {
  it('throws, and the element, the clips and what is cached stay', async () => {
    const s = await setup();
    const [clip] = s.editor.arrangement.getTracks()[0].clips;
    const take = addFakeTake(s.editor.arrangement, s.trackId);
    expect(() => s.editor.removeTrack(s.trackId)).toThrow(REFUSED);
    await tick(2);
    expect(s.element.isConnected).toBe(true);
    expect(s.names()).toEqual(['A', 'B']);
    expect(s.editor.arrangement.getTracks()[0].clips).toEqual([clip]);
    expect(s.editor._clipSources.has(clip.id)).toBe(true);
    expect([s.removed, s.errors]).toEqual([[], []]);

    take.end();
    s.editor.removeTrack(s.trackId);
    await tick(2);
    expect(s.names()).toEqual(['B']);
    expect(s.removed).toEqual([s.trackId]);
    // It was the user's edit, once.
    s.editor.arrangement.undo();
    expect(s.names()).toEqual(['A', 'B']);
  });

  it('a take on an arrangement this editor does not play holds nothing here', async () => {
    const s = await setup();
    const other = createArrangement({
      tracks: [{ ...createTrack({ name: 'Other' }), id: s.trackId }],
    });
    const take = addFakeTake(other, s.trackId);
    s.editor.removeTrack(s.trackId);
    await tick(2);
    expect(s.names()).toEqual(['B']);
    expect(other.getTracks()).toHaveLength(1);
    take.end();
  });

  it('another track, and one with no element', async () => {
    const s = await setup();
    const id = await s.editor.addTrack({ name: 'C' });
    addFakeTake(s.editor.arrangement, id);
    expect(() => s.editor.removeTrack(id)).toThrow('Cannot remove track "C"');
    s.editor.removeTrack(s.trackId);
    await tick(2);
    expect(s.names()).toEqual(['B', 'C']);
  });
});

describe('the Remove button', () => {
  it('is unavailable during the take, keeps the focus, and a press does nothing', async () => {
    const s = await setup();
    const button = document.createElement('daw-remove-track-button');
    Object.assign(button, { trackId: s.trackId, editor: s.editor });
    document.body.append(button);
    const inner = async () => {
      await tick(2);
      return button.shadowRoot!.querySelector('button')!;
    };
    expect((await inner()).getAttribute('aria-disabled')).not.toBe('true');
    (await inner()).focus();
    const take = addFakeTake(s.editor.arrangement, s.trackId);
    expect((await inner()).getAttribute('aria-disabled')).toBe('true');
    expect((await inner()).disabled).toBe(false);
    expect(button.shadowRoot!.activeElement).toBe(await inner());
    (await inner()).click();
    await tick(2);
    expect(s.names()).toEqual(['A', 'B']);
    take.end();
    expect((await inner()).getAttribute('aria-disabled')).not.toBe('true');
    (await inner()).click();
    await tick(2);
    expect(s.names()).toEqual(['B']);
  });

  it.each(['daw-remove-track-button', 'daw-mute-button'])(
    '<%s>: a press in the task that starts the take began on an unavailable button',
    async (tag) => {
      const s = await setup();
      const button = document.createElement(tag);
      Object.assign(button, { trackId: s.trackId, editor: s.editor });
      document.body.append(button);
      await tick(2);
      const inner = button.shadowRoot!.querySelector('button')!;
      const send = (type: string) => {
        const init = { bubbles: true, composed: true, detail: 1 };
        const id = { pointerId: 1, pointerType: 'touch' };
        inner.dispatchEvent(Object.assign(new MouseEvent(type, init), id));
      };
      // No redraw comes between.
      const take = addFakeTake(s.editor.arrangement, s.trackId);
      send('pointerdown');
      take.end();
      await tick(2);
      send('pointerup');
      send('click');
      await tick(2);
      expect(s.names()).toEqual(['A', 'B']);
      expect(s.editor.arrangement.getMixer().get(s.trackId)!.muted).toBe(false);
      send('click');
      await tick(2);
      const { muted } = s.editor.arrangement.getMixer().get(s.trackId) ?? { muted: true };
      expect(muted).toBe(true);
    }
  );

  it('is unavailable while the take is only starting', async () => {
    const s = await setup();
    const button = document.createElement('daw-remove-track-button');
    Object.assign(button, { trackId: s.trackId, editor: s.editor });
    document.body.append(button);
    const take = addFakeTake(s.editor.arrangement, s.trackId, 'starting');
    await tick(2);
    expect(s.editor.arrangement.recordingTrackIds.size).toBe(0);
    const inner = button.shadowRoot!.querySelector('button')!;
    expect(inner.getAttribute('aria-disabled')).toBe('true');
    take.end();
    await tick(2);
    expect(inner.getAttribute('aria-disabled')).not.toBe('true');
  });

  it.each(['own', 'played'] as const)(
    'with one id in both arrangements it follows removeTrack(), on the one played: a take on the %s',
    async (on) => {
      const s = await setup();
      const own = s.editor.arrangement;
      const played = createArrangement();
      s.editor.arrangement = played;
      // The app gives it a track of the page track's id later.
      played.addTrack({ ...createTrack({ name: 'Other' }), id: s.trackId });
      const take = addFakeTake(on === 'own' ? own : played, s.trackId);
      const button = document.createElement('daw-remove-track-button');
      Object.assign(button, { trackId: s.trackId, editor: s.editor });
      document.body.append(button);
      await tick(2);
      const inner = button.shadowRoot!.querySelector('button')!;
      if (on === 'played') {
        expect(inner.getAttribute('aria-disabled')).toBe('true');
        expect(() => s.editor.removeTrack(s.trackId)).toThrow('Cannot remove track "Other"');
        take.end();
        await tick(2);
      }
      expect(inner.getAttribute('aria-disabled')).not.toBe('true');
      inner.click();
      await tick(2);
      expect(played.getTracks()).toEqual([]);
      expect(own.getTracks().map((t) => t.name)).toEqual(['A', 'B']);
      take.end();
    }
  );
});

describe('a <daw-track> the page takes out during the take', () => {
  it('its own controls go with it, and the built-in ones are drawn', async () => {
    const s = await setup();
    const controls = document.createElement('div');
    controls.slot = 'controls';
    s.element.append(controls);
    await tick(2);
    const strips = () => s.editor.shadowRoot!.querySelectorAll('daw-track-controls').length;
    expect(strips()).toBe(1);
    addFakeTake(s.editor.arrangement, s.trackId);
    await tick(2); // the take's own redraw
    s.element.remove();
    await tick(2);
    expect(strips()).toBe(2);
  });

  it('its track and clips stay without it; a warning and one error event', async () => {
    const s = await setup();
    addFakeTake(s.editor.arrangement, s.trackId);
    s.element.remove();
    await tick(2);
    expect(s.names()).toEqual(['A', 'B']);
    expect(s.editor.arrangement.getTracks()[0].clips).toHaveLength(1);
    expect(s.errors).toHaveLength(1);
    expect(s.errors[0].operation).toBe('remove-track');
    expect((s.errors[0].error as Error).message).toContain(REFUSED);
    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(s.removed).toEqual([]);
    expect(s.editor.arrangement.canUndo).toBe(false);
  });

  it('is removed by removeTrack() once the take is over', async () => {
    const s = await setup();
    const take = addFakeTake(s.editor.arrangement, s.trackId);
    s.element.remove();
    await tick(2);
    take.end();
    s.editor.removeTrack(s.trackId);
    expect(s.names()).toEqual(['B']);
    expect(s.removed).toEqual([s.trackId]);
  });

  it('put back, it is the element of its track again', async () => {
    const s = await setup();
    const take = addFakeTake(s.editor.arrangement, s.trackId);
    s.element.remove();
    await tick(2);
    s.editor.append(s.element);
    await settle(s.editor);
    expect(s.names().sort()).toEqual(['A', 'B']);
    expect(s.editor.arrangement.getTracks().find((t) => t.name === 'A')!.clips).toHaveLength(1);
    s.element.name = 'A2';
    await tick(2);
    expect(s.names()).toContain('A2');
    take.end();
    s.element.remove();
    await tick(2);
    expect(s.names()).toEqual(['B']);
  });

  it('put back after the arrangement let the track go, it waits for the Undo that brings it back', async () => {
    const s = await setup();
    const own = s.editor.arrangement;
    const take = addFakeTake(own, s.trackId);
    s.element.remove();
    await tick(3);
    take.end();
    own.removeTrack(s.trackId);
    await tick(3);
    s.editor.append(s.element);
    await tick(4);
    // Not a second track: the one an Undo can bring back is still its own.
    expect(s.names()).toEqual(['B']);
    expect(own.canUndo).toBe(true);

    own.undo();
    await tick(3);
    expect(s.names()).toEqual(['A', 'B']);
    s.element.name = 'A2';
    expect(s.names()).toEqual(['A2', 'B']);
  });

  it('of the own arrangement, while the page has handed in another: it stays there', async () => {
    const s = await setup();
    const own = s.editor.arrangement;
    const take = addFakeTake(own, s.trackId);
    const played = createArrangement();
    s.editor.arrangement = played;
    // It gets another track of the same id later, with no take on it.
    played.addTrack({ ...createTrack({ name: 'Other' }), id: s.trackId });
    s.element.remove();
    await tick(2);
    expect(own.getTracks().map((t) => t.name)).toEqual(['A', 'B']);
    expect(s.errors.map((e) => e.operation)).toEqual(['remove-track']);
    take.end();
  });

  it("one removeTrack() took out just before the take began: the next removal is the page's own", async () => {
    const s = await setup();
    s.editor.removeTrack(s.trackId);
    const take = addFakeTake(s.editor.arrangement, s.trackId);
    await tick(2);
    expect(s.names()).toEqual(['A', 'B']);
    s.editor.append(s.element);
    await settle(s.editor);
    take.end();
    s.element.remove();
    await tick(2);
    expect(s.names()).toEqual(['B']);
    // A removal of the page is no undo step.
    expect(s.editor.arrangement.canUndo).toBe(false);
  });

  it('a copy of it is another track', async () => {
    const s = await setup();
    addFakeTake(s.editor.arrangement, s.trackId);
    const copy = s.element.cloneNode(true) as typeof s.element;
    s.element.remove();
    await tick(2);
    s.editor.append(copy);
    await settle(s.editor);
    expect(copy.trackId).not.toBe(s.trackId);
    expect(s.names()).toEqual(['A', 'B', 'A']);
  });

  it('moved, it does nothing', async () => {
    const s = await setup();
    addFakeTake(s.editor.arrangement, s.trackId);
    s.editor.append(s.element);
    await tick(2);
    expect(s.names().sort()).toEqual(['A', 'B']);
    expect(s.errors).toEqual([]);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('while the editor is out of the page: it stays, too', async () => {
    const s = await setup();
    addFakeTake(s.editor.arrangement, s.trackId);
    s.editor.remove();
    s.element.remove();
    document.body.append(s.editor);
    await settle(s.editor);
    expect(s.names()).toEqual(['A', 'B']);
    expect(s.errors.map((e) => e.operation)).toEqual(['remove-track']);
  });

  it('together with another: the other goes', async () => {
    const s = await setup();
    addFakeTake(s.editor.arrangement, s.trackId);
    s.editor.querySelectorAll('daw-track').forEach((el) => el.remove());
    await tick(2);
    expect(s.names()).toEqual(['A']);
  });
});

it('loadFiles() that is aborted leaves the file whose track has a take on it', async () => {
  const s = await setup();
  const abort = new AbortController();
  let release = () => {};
  const decode = s.editor.audioContext.decodeAudioData.bind(s.editor.audioContext);
  let calls = 0;
  s.editor.audioContext.decodeAudioData = vi.fn(async (data: ArrayBuffer) => {
    if (++calls === 2) await new Promise<void>((resolve) => (release = resolve));
    return decode(data);
  }) as never;
  const loading = s.editor
    .loadFiles([makeAudioFile('one.wav'), makeAudioFile('two.wav')], { signal: abort.signal })
    .catch((err: unknown) => err);
  await vi.waitFor(() => expect(calls).toBe(2));
  await tick(5);
  const one = s.editor.arrangement.getTracks().find((t) => t.name.startsWith('one'))!;
  addFakeTake(s.editor.arrangement, one.id);
  abort.abort();
  release();
  expect(await loading).toMatchObject({ name: 'AbortError' });
  await tick(5);
  expect(s.names().map((n) => n.split('.')[0])).toEqual(['A', 'B', 'one']);
});

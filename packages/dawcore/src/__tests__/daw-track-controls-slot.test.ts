/**
 * <daw-track> draws only its `slot="controls"` content (#484): an open shadow
 * root holding one slot, and a message to the editor when that slot's content
 * changes. happy-dom fires no `slotchange` for content present at a slot's
 * first render, so the "tells the editor" tests change content after the track
 * has rendered.
 */
import { describe, it, expect, vi, beforeAll, afterEach, beforeEach } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import { hasControlsContent } from '../interactions/controls-rows';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const KICK = '<daw-track id="kick" name="Kick" kind="midi"></daw-track>';

async function mounted(html = KICK): Promise<{ editor: Any; track: Any }> {
  const editor: Any = await mountEditor({ adapter: makeFakeAdapter().adapter, html });
  const track: Any = editor.querySelector('daw-track');
  await track.updateComplete;
  await tick(2);
  return { editor, track };
}

function child(slot?: string): HTMLElement {
  const el = document.createElement('span');
  if (slot) el.setAttribute('slot', slot);
  return el;
}

describe('<daw-track> controls slot', () => {
  it('a <daw-track> has an open shadow root holding one <slot name="controls"> and nothing else', async () => {
    const { track } = await mounted();
    const root: ShadowRoot = track.shadowRoot;
    expect(root).toBeTruthy();
    expect(root.children.length).toBe(1);
    expect(root.children[0].tagName).toBe('SLOT');
    expect(root.children[0].getAttribute('name')).toBe('controls');
  });

  it('hasControlsContent: false with no content, true with a slot="controls" child', async () => {
    const { track } = await mounted();
    expect(hasControlsContent(track)).toBe(false);
    track.appendChild(child('controls'));
    await tick(2);
    expect(hasControlsContent(track)).toBe(true);
  });

  it('hasControlsContent: false for a <daw-track> not rendered yet', () => {
    const track = document.createElement('daw-track');
    track.appendChild(child('controls'));
    expect(hasControlsContent(track)).toBe(false);
  });

  it('adding a slot="controls" child tells the editor', async () => {
    const { editor, track } = await mounted();
    const spy = vi.spyOn(editor, '_controlsContentChanged');
    track.appendChild(child('controls'));
    await tick(2);
    expect(spy).toHaveBeenCalledTimes(1);
  });

  it('removing the slot attribute tells the editor, and hasControlsContent turns false', async () => {
    const { editor, track } = await mounted();
    const el = child('controls');
    track.appendChild(el);
    await tick(2);
    expect(hasControlsContent(track)).toBe(true);
    const spy = vi.spyOn(editor, '_controlsContentChanged');
    el.removeAttribute('slot');
    await tick(2);
    expect(spy).toHaveBeenCalled();
    expect(hasControlsContent(track)).toBe(false);
  });

  it('<daw-audio-clip> children are still found by querySelectorAll and closest("daw-track")', async () => {
    const { track } = await mounted();
    const clip = document.createElement('daw-audio-clip');
    track.appendChild(clip);
    await tick(2);
    expect(track.querySelectorAll('daw-audio-clip').length).toBe(1);
    expect(clip.closest('daw-track')).toBe(track);
  });

  it('a property change still fires daw-track-update to the editor', async () => {
    const { editor, track } = await mounted();
    const heard: Any[] = [];
    editor.addEventListener('daw-track-update', (e: Any) => heard.push(e.detail));
    track.setAttribute('name', 'Renamed');
    await track.updateComplete;
    expect(heard.length).toBeGreaterThanOrEqual(1);
    expect(heard[0].trackId).toBe(track.trackId);
  });

  it('two slot="controls" children: both assigned to the track\'s slot, in DOM order', async () => {
    const { track } = await mounted();
    const a = child('controls');
    const b = child('controls');
    track.append(a, b);
    await tick(2);
    const assigned = track.shadowRoot.querySelector('slot').assignedElements();
    expect(assigned).toEqual([a, b]);
  });
});

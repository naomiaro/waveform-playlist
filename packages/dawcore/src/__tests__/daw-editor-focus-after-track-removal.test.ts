/**
 * #1115: a track that leaves with the focus in its strip passes it to the same
 * control of the next track. React's twin is `focusAfterTrackRemoval.test.tsx`
 * in `packages/react`. A custom row (`slot="controls"`) is tested in Chromium only
 * (`e2e/focus-after-removal.spec.ts`): happy-dom routes no event through a
 * manually assigned slot.
 */
import { describe, it, expect, vi, beforeAll, afterEach, beforeEach } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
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

const html = (...names: string[]) =>
  names.map((n) => `<daw-track id="${n}" name="${n}" kind="midi"></daw-track>`).join('');

async function drawn(editor: Any): Promise<void> {
  await tick(3);
  await editor.updateComplete;
  for (const strip of editor.shadowRoot.querySelectorAll('daw-track-controls')) {
    await strip.updateComplete;
    for (const control of strip.shadowRoot.querySelectorAll('*')) await control.updateComplete;
  }
}

async function mounted(...names: string[]): Promise<Any> {
  const editor = await mountEditor({ adapter: makeFakeAdapter().adapter, html: html(...names) });
  await drawn(editor);
  return editor;
}

const idOf = (editor: Any, name: string): string =>
  editor.tracks.find((t: Any) => t.name === name).trackId;
/** The inner control of the strip of the track `name`. */
const control = (editor: Any, name: string, tag: string): HTMLElement =>
  [...editor.shadowRoot.querySelectorAll('daw-track-controls')]
    .find((s: Any) => s.trackId === idOf(editor, name))
    .shadowRoot.querySelector(tag)
    .shadowRoot.querySelector('button, input');
function focused(): Element | null {
  let at = document.activeElement;
  while (at?.shadowRoot?.activeElement) at = at.shadowRoot.activeElement;
  return at;
}
const label = () => focused()?.getAttribute('aria-label');
const timeline = (editor: Any) => editor.shadowRoot.querySelector('.scroll-area');

describe('<daw-editor>: the focus after a track is removed', () => {
  it('goes to the same button of the next track, then the previous, then the timeline', async () => {
    const editor = await mounted('a', 'b', 'c');
    control(editor, 'b', 'daw-remove-track-button').focus();
    control(editor, 'b', 'daw-remove-track-button').click();
    await drawn(editor);
    expect(label()).toBe('Remove track c');
    focused()!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await drawn(editor);
    expect(label()).toBe('Remove track a');
    focused()!.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true }));
    await drawn(editor);
    expect(focused()).toBe(timeline(editor));
  });

  it('selects no track where it arrives; a later focus there does', async () => {
    const editor = await mounted('a', 'b');
    control(editor, 'a', 'daw-remove-track-button').focus();
    expect(editor.selectedTrackId).toBe(idOf(editor, 'a'));
    editor.removeTrack(idOf(editor, 'a'));
    await drawn(editor);
    expect(label()).toBe('Remove track b');
    expect(editor.selectedTrackId).toBeNull();
    control(editor, 'b', 'daw-mute-button').focus();
    expect(editor.selectedTrackId).toBe(idOf(editor, 'b'));
  });

  it.each(['daw-mute-button', 'daw-pan-slider'])(
    'keeps the control (%s) when the page removes the element, and through Undo and Redo',
    async (tag) => {
      const editor = await mounted('a', 'b', 'c');
      control(editor, 'a', tag).focus();
      editor.removeTrack(idOf(editor, 'a'));
      await drawn(editor);
      expect(focused()).toBe(control(editor, 'b', tag));
      editor.undo();
      await drawn(editor);
      control(editor, 'a', tag).focus();
      editor.redo();
      await drawn(editor);
      expect(focused()).toBe(control(editor, 'b', tag));
      editor.querySelector('#b').remove();
      await drawn(editor);
      expect(focused()).toBe(control(editor, 'c', tag));
    }
  );

  it('passes over tracks removed in the same task', async () => {
    const editor = await mounted('a', 'b', 'c', 'd');
    control(editor, 'b', 'daw-solo-button').focus();
    editor.querySelector('#c').remove();
    editor.querySelector('#b').remove();
    await drawn(editor);
    expect(label()).toBe('Solo, d');
  });

  it('goes to the timeline when another arrangement is handed in', async () => {
    const editor = await mounted('a', 'b');
    control(editor, 'a', 'daw-mute-button').focus();
    editor.arrangement = createArrangement({
      tracks: [{ id: 'x', name: 'x', kind: 'midi', clips: [] }] as Any,
    });
    await drawn(editor);
    expect(editor.tracks.map((t: Any) => t.name)).toEqual(['x']);
    expect(focused()).toBe(timeline(editor));
  });

  it('stays on a track that is moved', async () => {
    const editor = await mounted('a', 'b', 'c');
    const mute = control(editor, 'a', 'daw-mute-button');
    mute.focus();
    editor.reorderTrack(idOf(editor, 'a'), 2);
    await drawn(editor);
    expect(focused()).toBe(mute);
    editor.removeTrack(idOf(editor, 'a'));
    await drawn(editor);
    expect(label()).toBe('Mute, c');
  });

  it('is left alone when it is elsewhere, or nowhere', async () => {
    const editor = await mounted('a', 'b', 'c');
    const outside = document.body.appendChild(document.createElement('button'));
    control(editor, 'a', 'daw-mute-button').focus();
    outside.focus();
    editor.removeTrack(idOf(editor, 'a'));
    await drawn(editor);
    expect(focused()).toBe(outside);
    const mute = control(editor, 'b', 'daw-mute-button');
    mute.focus();
    mute.blur();
    await tick(1);
    editor.removeTrack(idOf(editor, 'b'));
    await drawn(editor);
    expect(document.activeElement).toBe(document.body);
  });

  // The browser runs both callbacks after the move, with the editor in the page.
  const moveInPage = (editor: Any) => {
    editor.disconnectedCallback();
    editor.connectedCallback();
  };

  it('stays with an editor moved with moveBefore(), which keeps the focus', async () => {
    const editor = await mounted('a', 'b');
    control(editor, 'a', 'daw-mute-button').focus();
    moveInPage(editor);
    await drawn(editor);
    editor.removeTrack(idOf(editor, 'a'));
    await drawn(editor);
    expect(label()).toBe('Mute, b');
  });

  it('is let go by an editor moved with append(), which loses the focus', async () => {
    const editor = await mounted('a', 'b');
    const mute = control(editor, 'a', 'daw-mute-button');
    mute.focus();
    // No `blur` reaches the rule: it learns of it from the disconnect only.
    window.addEventListener('blur', (e) => e.stopImmediatePropagation(), {
      capture: true,
      once: true,
    });
    mute.blur();
    moveInPage(editor);
    await drawn(editor);
    editor.removeTrack(idOf(editor, 'a'));
    await drawn(editor);
    expect(document.activeElement).toBe(document.body);
  });

  it('is let go when the editor leaves the page', async () => {
    const editor = await mounted('a', 'b');
    control(editor, 'a', 'daw-mute-button').focus();
    editor.remove();
    document.body.append(editor);
    await drawn(editor);
    expect(document.activeElement).toBe(document.body);
    editor.removeTrack(idOf(editor, 'a'));
    await drawn(editor);
    expect(document.activeElement).toBe(document.body);
  });

  it('removes one track with one held Enter', async () => {
    const editor = await mounted('a', 'b');
    const enter = (el: Element, repeat: boolean) =>
      el.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          repeat,
          bubbles: true,
          composed: true,
          cancelable: true,
        })
      );
    const remove = control(editor, 'a', 'daw-remove-track-button');
    remove.focus();
    expect(enter(remove, false)).toBe(true);
    expect(enter(remove, true)).toBe(false);
    remove.click();
    await drawn(editor);
    expect(label()).toBe('Remove track b');
    expect(enter(focused()!, true)).toBe(false);
    expect(enter(focused()!, false)).toBe(true);
  });
});

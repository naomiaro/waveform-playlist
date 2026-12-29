import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { probeListeners } from './helpers/listener-probe';
import { songTempo } from './helpers/song-tempo';
import '../elements/daw-annotation';
import '../elements/daw-annotation-track';
import '../elements/daw-annotation-list';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';
import type { DawAnnotationListElement } from '../elements/daw-annotation-list';
import { hostOwners } from '../annotations/track-registry';
import { trackOwner } from '../annotations/track-annotations';

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('<daw-annotation-list>', () => {
  let track: DawAnnotationTrackElement;
  let list: DawAnnotationListElement;

  beforeEach(async () => {
    track = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    track.id = 'lyrics';
    track.innerHTML =
      '<daw-annotation id="a" start="0" end="2.5">First line</daw-annotation>' +
      '<daw-annotation id="b" start="2.5" end="5">Second line</daw-annotation>';
    document.body.appendChild(track);
    list = document.createElement('daw-annotation-list') as DawAnnotationListElement;
    list.setAttribute('for', 'lyrics');
    document.body.appendChild(list);
    await flush();
    await list.updateComplete;
  });

  afterEach(() => {
    track.remove();
    list.remove();
  });

  it('follows the selected row by scrolling itself, and leaves the page alone', async () => {
    const page = vi.fn();
    const scrollTo = vi.fn();
    list.scrollTo = scrollTo;
    const row = list.shadowRoot!.querySelectorAll('.annotation-row')[1];
    row.scrollIntoView = page;
    row.getBoundingClientRect = () => ({ top: 300, height: 40 }) as DOMRect;
    list.getBoundingClientRect = () => ({ top: 0, height: 0 }) as DOMRect;
    track.activeAnnotationId = 'b';
    await flush();
    await list.updateComplete;
    expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 320, behavior: undefined });
    expect(page).not.toHaveBeenCalled();
  });

  it('renders one row per annotation with text and times', () => {
    const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('First line');
    expect(rows[0].textContent).toContain('0:00');
  });

  it('re-renders when an annotation attribute changes (dual-view sync)', async () => {
    const el = track.querySelector('#b') as HTMLElement & { end: number };
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    el.setAttribute('end', '9');
    await (el as unknown as { updateComplete: Promise<unknown> }).updateComplete;
    await flush();
    await list.updateComplete;
    const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
    expect(rows[1].textContent).toContain('0:09');
    expect(el.end).toBe(9);
  });

  it('re-renders when an annotation is added or removed', async () => {
    track.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="c" start="5" end="7">Third</daw-annotation>'
    );
    await flush();
    await list.updateComplete;
    expect(list.shadowRoot!.querySelectorAll('.annotation-row')).toHaveLength(3);
    track.querySelector('#c')!.remove();
    await flush();
    await list.updateComplete;
    expect(list.shadowRoot!.querySelectorAll('.annotation-row')).toHaveLength(2);
  });

  /** The list in an editor of which only what a click calls is there. */
  async function clickable() {
    const editor = document.createElement('daw-editor');
    document.body.appendChild(editor);
    editor.appendChild(track);
    const playAnnotation = vi.fn((_track: unknown, _annotation: { id: string }) => {});
    const refusePlay = vi.fn(() => false);
    Object.assign(editor, {
      _playAnnotation: playAnnotation,
      _refusePlayBeforeReady: refusePlay,
    });
    await flush();
    await list.updateComplete;
    const row = list.shadowRoot!.querySelectorAll('.annotation-row')[1] as HTMLElement;
    const text = row.querySelector('.annotation-row-text') as HTMLElement;
    return { editor, row, text, playAnnotation, refusePlay };
  }

  it('clicking a row selects it and plays it (#1272)', async () => {
    const { editor, row, playAnnotation } = await clickable();
    row.click();
    expect(track.activeAnnotationId).toBe('b');
    expect(playAnnotation.mock.calls.map(([, a]) => a.id)).toEqual(['b']);
    editor.remove();
  });

  it('a click before the editor can play does nothing, the selection included (#1272)', async () => {
    const { editor, row, playAnnotation, refusePlay } = await clickable();
    refusePlay.mockReturnValue(true);
    row.click();
    expect(track.activeAnnotationId).toBeNull();
    expect(playAnnotation).not.toHaveBeenCalled();
    editor.remove();
  });

  it('a click in a text plays its row, unless the text can be edited: it places the caret (#1272)', async () => {
    const { editor, row, text, playAnnotation } = await clickable();
    text.click();
    expect(playAnnotation).toHaveBeenCalledTimes(1);
    track.activeAnnotationId = null;

    track.editable = true;
    await track.updateComplete;
    await flush();
    await list.updateComplete;
    // A browser focuses the field before the click.
    text.dispatchEvent(new FocusEvent('focus', { bubbles: true }));
    text.click();
    expect(track.activeAnnotationId).toBeNull();
    expect(playAnnotation).toHaveBeenCalledTimes(1);

    // Beside the text the row of an editable track still plays.
    row.click();
    expect(track.activeAnnotationId).toBe('b');
    expect(playAnnotation).toHaveBeenCalledTimes(2);
    editor.remove();
  });

  it('a click that plays a row goes no further, and Ctrl+click on a Mac plays nothing', async () => {
    const { editor, row, playAnnotation } = await clickable();
    const heard = vi.fn();
    list.addEventListener('click', heard);
    row.click();
    expect(playAnnotation).toHaveBeenCalledTimes(1);
    expect(heard).not.toHaveBeenCalled();

    const platform = vi.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
    row.dispatchEvent(new MouseEvent('click', { bubbles: true, composed: true, ctrlKey: true }));
    expect(playAnnotation).toHaveBeenCalledTimes(1);
    platform.mockRestore();
    editor.remove();
  });

  it('highlights the active row on daw-annotation-select', async () => {
    track.activeAnnotationId = 'a';
    await list.updateComplete;
    const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
    expect(rows[0].classList.contains('active')).toBe(true);
    expect(rows[1].classList.contains('active')).toBe(false);
  });

  it('text is contenteditable only when the track is editable', async () => {
    let span = list.shadowRoot!.querySelector('.annotation-row-text') as HTMLElement;
    expect(span.getAttribute('contenteditable')).toBeNull();
    track.editable = true;
    await track.updateComplete;
    await flush();
    await list.updateComplete;
    span = list.shadowRoot!.querySelector('.annotation-row-text') as HTMLElement;
    expect(span.getAttribute('contenteditable')).toBe('true');
  });

  const makeEditable = async () => {
    track.editable = true;
    await track.updateComplete;
    await flush();
    await list.updateComplete;
  };
  const spanOf = () => list.shadowRoot!.querySelector('.annotation-row-text') as HTMLElement;

  it("a list edit changes the store and not the element's text", async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'Edited line';
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations[0].lines).toEqual(['Edited line']);
    expect(track.querySelector('#a')!.textContent).toBe('First line');
  });

  it('the page re-rendering the original text after a list edit does not undo it', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'Edited line';
    span.dispatchEvent(new FocusEvent('blur'));
    track.querySelector('#a')!.textContent = 'First line';
    await flush();
    await list.updateComplete;
    expect(track.annotations[0].lines).toEqual(['Edited line']);
    expect(spanOf().textContent).toBe('Edited line');
  });

  it('the list redraws on editable change', async () => {
    expect(spanOf().getAttribute('contenteditable')).toBeNull();
    await makeEditable();
    expect(spanOf().getAttribute('contenteditable')).toBe('true');
    track.editable = false;
    await track.updateComplete;
    await list.updateComplete;
    expect(spanOf().getAttribute('contenteditable')).toBeNull();
  });

  it('the active row follows track.activeAnnotationId', async () => {
    track.activeAnnotationId = 'b';
    await list.updateComplete;
    const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
    expect(rows[1].classList.contains('active')).toBe(true);
    track.activeAnnotationId = null;
    await list.updateComplete;
    expect(rows[1].classList.contains('active')).toBe(false);
  });

  it('an edit commits to the new id after a rename', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    track.querySelector('#a')!.setAttribute('id', 'a2');
    await flush();
    span.textContent = 'Renamed edit';
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations.find((x) => x.id === 'a2')!.lines).toEqual(['Renamed edit']);
  });

  it('an edit stays on its id when the ids are swapped (core rule, as focus and the selection)', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    const first = track.querySelector('#a')!;
    const second = track.querySelector('#b')!;
    first.setAttribute('id', 'b');
    second.setAttribute('id', 'a');
    await flush();
    span.textContent = 'Swapped edit';
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations.find((x) => x.id === 'a')!.lines).toEqual(['Swapped edit']);
    expect(track.annotations.find((x) => x.id === 'b')!.lines).not.toEqual(['Swapped edit']);
  });

  it('an edit commits to the new id after a rename in the same task as the blur', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'Renamed edit';
    // No read in between: the commit's own flush sees the rename.
    track.querySelector('#a')!.setAttribute('id', 'a2');
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations.find((x) => x.id === 'a2')!.lines).toEqual(['Renamed edit']);
  });

  it('an annotation removed mid-edit drops the edit and the reused row is not written', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'typed';
    track.querySelector('#a')!.remove();
    await flush();
    await list.updateComplete;
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations.map((x) => x.lines)).toEqual([['Second line']]);
  });

  it('ignores Enter and Escape in a text field during an IME composition (#1292)', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = '日本語';
    // None leaves the field: an app's modal would close on the Escape.
    const reachedCell = vi.fn();
    span.parentElement!.addEventListener('keydown', reachedCell);

    const enter = new KeyboardEvent('keydown', {
      key: 'Enter',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    span.dispatchEvent(enter);
    expect(enter.defaultPrevented).toBe(false);
    expect(track.annotations[0].lines).toEqual(['First line']);

    const escape = new KeyboardEvent('keydown', {
      key: 'Escape',
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    span.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(false);
    expect(span.textContent).toBe('日本語');

    const key229 = new KeyboardEvent('keydown', {
      key: 'Enter',
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(key229, 'keyCode', { value: 229 });
    span.dispatchEvent(key229);
    expect(key229.defaultPrevented).toBe(false);
    expect(reachedCell).not.toHaveBeenCalled();
    expect(track.annotations[0].lines).toEqual(['First line']);
  });

  it('an edit whose annotation is removed holds no id subscription after the removal', async () => {
    await makeEditable();
    const owner = trackOwner(track);
    const subscribe = owner.onIdsChanged.bind(owner);
    let held = 0;
    vi.spyOn(owner, 'onIdsChanged').mockImplementation((listener) => {
      held += 1;
      const stop = subscribe(listener);
      let stopped = false;
      return () => {
        if (!stopped) held -= 1;
        stopped = true;
        stop();
      };
    });
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    expect(held).toBe(1);
    track.querySelector('#a')!.remove();
    await flush();
    expect(held).toBe(0); // at the removal, not at the next blur
    span.dispatchEvent(new FocusEvent('blur'));
    expect(held).toBe(0);
  });

  it('a blur without text change keeps the lines of a multi-line annotation', async () => {
    track.querySelector('#a')!.textContent = 'L1\nL2';
    await flush();
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations[0].lines).toEqual(['L1', 'L2']);
  });

  it('a reconnected list is subscribed again', async () => {
    list.remove();
    document.body.appendChild(list);
    await list.updateComplete;
    track.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="c" start="5" end="7">Third</daw-annotation>'
    );
    await flush();
    await list.updateComplete;
    expect(list.shadowRoot!.querySelectorAll('.annotation-row')).toHaveLength(3);
  });

  it('an edit pending at disconnect still commits to its track', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'Late edit';
    list.remove();
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations[0].lines).toEqual(['Late edit']);
  });

  it('an edit pending at disconnect follows a rename in the same task as the blur', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'Late edit';
    list.remove();
    track.querySelector('#a')!.setAttribute('id', 'a2');
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations.find((x) => x.id === 'a2')!.lines).toEqual(['Late edit']);
  });

  it('an edit pending at disconnect follows a rename flushed a task before the blur', async () => {
    await makeEditable();
    const span = spanOf();
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'Late edit';
    list.remove();
    track.querySelector('#a')!.setAttribute('id', 'a2');
    await flush();
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.annotations.find((x) => x.id === 'a2')!.lines).toEqual(['Late edit']);
  });

  it('it stops watching on disconnect and on a retarget', async () => {
    const spy = vi.spyOn(list, 'requestUpdate');
    list.remove();
    spy.mockClear();
    track.activeAnnotationId = 'a';
    await flush();
    expect(spy).not.toHaveBeenCalled();
    document.body.appendChild(list);
    await list.updateComplete;
    list.setAttribute('for', 'nothing');
    await list.updateComplete;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    spy.mockClear();
    track.editable = true;
    await track.updateComplete;
    await flush();
    expect(spy).not.toHaveBeenCalled();
  });

  it('a track not upgraded yet renders no rows and does not throw', async () => {
    // A plain element with the track's tag: no owner, no `activeAnnotationId`.
    const owner = hostOwners.get(track)!;
    hostOwners.delete(track);
    Object.defineProperty(track, 'activeAnnotationId', { value: undefined, configurable: true });
    try {
      list.requestUpdate();
      await list.updateComplete;
      expect(list.shadowRoot!.querySelectorAll('.annotation-row')).toHaveLength(0);
    } finally {
      hostOwners.set(track, owner);
    }
  });

  it('a track without an owner at the first render is not subscribed and does not throw', async () => {
    const bare = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
    bare.id = 'bare';
    document.body.appendChild(bare);
    hostOwners.delete(bare);
    Object.defineProperty(bare, 'activeAnnotationId', { value: undefined, configurable: true });
    const bareList = document.createElement('daw-annotation-list') as DawAnnotationListElement;
    bareList.setAttribute('for', 'bare');
    document.body.appendChild(bareList);
    await bareList.updateComplete;
    expect(bareList.shadowRoot!.querySelectorAll('.annotation-row')).toHaveLength(0);
    bareList.remove();
    bare.remove();
  });

  it('rows are keyed by id: a reorder moves the row nodes with their ids', async () => {
    const before = new Map(
      [...list.shadowRoot!.querySelectorAll<HTMLElement>('.annotation-row-text')].map((n) => [
        n.dataset.id,
        n,
      ])
    );
    // A replaced element: one edge at a time, a cannot cross b (#960).
    const movedA = document.createElement('daw-annotation');
    movedA.id = 'a';
    movedA.setAttribute('start', '5');
    movedA.setAttribute('end', '6');
    movedA.textContent = 'First line';
    track.querySelector('#a')!.replaceWith(movedA);
    await flush();
    await list.updateComplete;
    const after = [...list.shadowRoot!.querySelectorAll<HTMLElement>('.annotation-row-text')];
    expect(after.map((n) => n.dataset.id)).toEqual(['b', 'a']);
    expect(after[0]).toBe(before.get('b'));
    expect(after[1]).toBe(before.get('a'));
  });

  it('renders empty and warns on unresolvable for target', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const orphan = document.createElement('daw-annotation-list') as DawAnnotationListElement;
    orphan.setAttribute('for', 'missing');
    document.body.appendChild(orphan);
    await flush();
    await orphan.updateComplete;
    expect(orphan.shadowRoot!.querySelectorAll('.annotation-row')).toHaveLength(0);
    expect(warn).toHaveBeenCalled();
    orphan.remove();
    warn.mockRestore();
  });

  it('cancelling an edit with Escape restores the original text and does not commit on the resulting blur', async () => {
    track.editable = true;
    await track.updateComplete;
    await flush();
    await list.updateComplete;
    const span = list.shadowRoot!.querySelector('.annotation-row-text') as HTMLElement;
    span.dispatchEvent(new FocusEvent('focus'));
    span.textContent = 'draft text';
    const escape = new KeyboardEvent('keydown', { key: 'Escape', cancelable: true });
    span.dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true); // the field used the key, as in React
    expect(span.textContent).toBe('First line');
    expect(track.querySelector('#a')!.textContent).toBe('First line');
    // A subsequent blur (e.g. focus moving elsewhere) must not commit 'draft text'.
    span.dispatchEvent(new FocusEvent('blur'));
    expect(track.querySelector('#a')!.textContent).toBe('First line');
  });

  it('empty-text rows keep a selectable presence (placeholder styling hook)', async () => {
    track.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="blank" start="5" end="6"></daw-annotation>'
    );
    await flush();
    await list.updateComplete;
    const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
    expect(rows).toHaveLength(3);
    const span = rows[2].querySelector('.annotation-row-text') as HTMLElement;
    expect(span.textContent).toBe(''); // :empty — the CSS ::before placeholder applies
    // Structural assertion for the placeholder rule (happy-dom doesn't compute
    // pseudo-elements — assert the stylesheet carries it).
    const cssText = String((list.constructor as typeof DawAnnotationListElement).styles);
    expect(cssText).toContain(':empty::before');
  });

  describe('playing highlight (daw-timeupdate)', () => {
    // Filtered by e.target === this.track?.closest('daw-editor') — the
    // track must be reparented under a stub editor and events dispatched
    // FROM that editor (bubbles: true), mirroring the daw-annotation-select
    // pattern used by the tests above.
    let editor: HTMLElement;

    beforeEach(async () => {
      editor = document.createElement('daw-editor');
      // Not the real element here: a stand-in that plays.
      Object.defineProperty(editor, 'isPlaying', { value: true, configurable: true });
      Object.defineProperty(editor, '_committedAnnotations', {
        value: (_track: unknown, list: unknown) => list,
        configurable: true,
      });
      document.body.appendChild(editor);
      editor.appendChild(track);
      await flush();
      await list.updateComplete;
    });

    afterEach(() => {
      editor.remove();
    });

    function dispatchTimeUpdate(time: number) {
      editor.dispatchEvent(
        new CustomEvent('daw-timeupdate', { detail: { time }, bubbles: true, composed: true })
      );
    }

    function dispatchStop() {
      editor.dispatchEvent(new CustomEvent('daw-stop', { bubbles: true, composed: true }));
    }

    it('highlights the row for the annotation the playhead is inside', async () => {
      dispatchTimeUpdate(3.5); // inside annotation b (2.5-5)
      await list.updateComplete;
      const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
      expect(rows[0].classList.contains('playing')).toBe(false);
      expect(rows[1].classList.contains('playing')).toBe(true);
    });

    it('follows the playing row by scrolling itself, and leaves the page alone', async () => {
      const page = vi.fn();
      const scrollTo = vi.fn();
      list.scrollTo = scrollTo;
      const row = list.shadowRoot!.querySelectorAll('.annotation-row')[1];
      row.scrollIntoView = page;
      row.getBoundingClientRect = () => ({ top: 300, height: 40 }) as DOMRect;
      list.getBoundingClientRect = () => ({ top: 0, height: 0 }) as DOMRect;
      // The focus was left in the row.
      row.querySelector<HTMLElement>('[role="gridcell"]')!.focus();
      dispatchTimeUpdate(3.5);
      await list.updateComplete;
      await flush();
      expect(scrollTo).toHaveBeenCalledExactlyOnceWith({ top: 320, behavior: undefined });
      expect(page).not.toHaveBeenCalled();
    });

    it('does not re-render for a second timeupdate inside the same annotation', async () => {
      dispatchTimeUpdate(3.5);
      await list.updateComplete;
      const spy = vi.spyOn(list, 'requestUpdate');
      dispatchTimeUpdate(3.6);
      expect(spy).not.toHaveBeenCalled();
      spy.mockRestore();
    });

    it('shows no playing row when the playhead is in a gap', async () => {
      dispatchTimeUpdate(3.5);
      await list.updateComplete;
      dispatchTimeUpdate(6); // past both annotations (b ends at 5)
      await list.updateComplete;
      const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
      expect(rows[0].classList.contains('playing')).toBe(false);
      expect(rows[1].classList.contains('playing')).toBe(false);
    });

    it('clears the playing highlight on daw-stop', async () => {
      dispatchTimeUpdate(3.5);
      await list.updateComplete;
      dispatchStop();
      await list.updateComplete;
      const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
      expect(rows[1].classList.contains('playing')).toBe(false);
    });

    it('active (selection) and playing coexist on the same row', async () => {
      track.activeAnnotationId = 'b';
      await list.updateComplete;
      dispatchTimeUpdate(3.5);
      await list.updateComplete;
      const rows = list.shadowRoot!.querySelectorAll('.annotation-row');
      expect(rows[1].classList.contains('active')).toBe(true);
      expect(rows[1].classList.contains('playing')).toBe(true);
    });

    it("the playing row's cell, and only it, has aria-current; daw-stop removes it", async () => {
      track.activeAnnotationId = 'a';
      dispatchTimeUpdate(3.5);
      await list.updateComplete;
      // On the cell, the element that takes focus (#723), as on the lane's box.
      const cells = list.shadowRoot!.querySelectorAll('.annotation-cell');
      expect(cells[0].hasAttribute('aria-current')).toBe(false);
      expect(cells[1].getAttribute('aria-current')).toBe('true');
      expect(list.shadowRoot!.querySelectorAll('[aria-current]')).toHaveLength(1);
      dispatchStop();
      await list.updateComplete;
      expect(list.shadowRoot!.querySelector('[aria-current]')).toBeNull();
    });
  });

  it('rounds the milliseconds into the seconds and minutes (#815)', async () => {
    track.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="c" start="59.9996" end="61.9999">Third line</daw-annotation>'
    );
    await flush();
    await list.updateComplete;
    const times = list.shadowRoot!.querySelectorAll('.annotation-row-times');
    expect(times[2].textContent).toContain('1:00.000 – 1:02.000');
    expect(times[2].textContent).not.toContain('.1000');
  });

  it('prints h:mm:ss.mmm from an hour, with hours that keep counting (#1141)', async () => {
    track.insertAdjacentHTML(
      'beforeend',
      '<daw-annotation id="h" start="3725.25" end="4194303.5">Long</daw-annotation>'
    );
    await flush();
    await list.updateComplete;
    const times = list.shadowRoot!.querySelectorAll('.annotation-row-times');
    expect(times[times.length - 1].textContent).toContain('1:02:05.250 – 1165:05:03.500');
  });

  describe('time-display="bars"', () => {
    const FOUR_FOUR = [{ beat: 0, numerator: 4, denominator: 4 }];

    it("time-display absent renders today's m:ss.mmm format (no change)", () => {
      const times = list.shadowRoot!.querySelectorAll('.annotation-row-times');
      expect(times[0].textContent).toContain('0:00.000 – 0:02.500');
      expect(times[1].textContent).toContain('0:02.500 – 0:05.000');
    });

    it("converts a beat-based annotation's edges to bar.beat via a host editor", async () => {
      const barsTrack = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      barsTrack.id = 'bars-beats';
      barsTrack.innerHTML =
        '<daw-annotation id="t" start-beat="4" end-beat="8">Beat-based</daw-annotation>';
      const editor = document.createElement('daw-editor');
      Object.assign(editor, {
        _songTempo: () => songTempo(60),
        _musicalTime: { tempos: [], meters: FOUR_FOUR },
      });
      document.body.appendChild(editor);
      editor.appendChild(barsTrack);

      const barsList = document.createElement('daw-annotation-list') as DawAnnotationListElement;
      barsList.setAttribute('for', 'bars-beats');
      barsList.setAttribute('time-display', 'bars');
      document.body.appendChild(barsList);
      await flush();
      await barsList.updateComplete;

      const times = barsList.shadowRoot!.querySelector('.annotation-row-times');
      expect(times!.textContent).toContain('2.1 – 3.1');

      editor.remove();
      barsList.remove();
    });

    it('converts a seconds-based annotation by the tempo of its editor', async () => {
      const barsTrack = document.createElement('daw-annotation-track') as DawAnnotationTrackElement;
      barsTrack.id = 'bars-seconds';
      barsTrack.innerHTML =
        '<daw-annotation id="s" start="4" end="8">Seconds-based</daw-annotation>';
      const editor = document.createElement('daw-editor');
      Object.assign(editor, {
        _songTempo: () => songTempo(120),
        _musicalTime: { tempos: [], meters: FOUR_FOUR },
      });
      document.body.appendChild(editor);
      editor.appendChild(barsTrack);

      const barsList = document.createElement('daw-annotation-list') as DawAnnotationListElement;
      barsList.setAttribute('for', 'bars-seconds');
      barsList.setAttribute('time-display', 'bars');
      document.body.appendChild(barsList);
      await flush();
      await barsList.updateComplete;

      // 4 s and 8 s at 120 bpm: beats 8 and 16.
      const times = barsList.shadowRoot!.querySelector('.annotation-row-times');
      expect(times!.textContent).toContain('3.1 – 5.1');

      editor.remove();
      barsList.remove();
    });

    it('falls back to time display and warns once when no host editor is resolvable', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const orphanTrack = document.createElement(
        'daw-annotation-track'
      ) as DawAnnotationTrackElement;
      orphanTrack.id = 'no-editor-lyrics';
      orphanTrack.innerHTML = '<daw-annotation id="n" start="1" end="3">No editor</daw-annotation>';
      document.body.appendChild(orphanTrack);

      const orphanList = document.createElement('daw-annotation-list') as DawAnnotationListElement;
      orphanList.setAttribute('for', 'no-editor-lyrics');
      orphanList.setAttribute('time-display', 'bars');
      document.body.appendChild(orphanList);
      await flush();
      await orphanList.updateComplete;

      const times = orphanList.shadowRoot!.querySelector('.annotation-row-times');
      expect(times!.textContent).toContain('0:01.000');
      expect(warn).toHaveBeenCalled();

      warn.mockClear();
      orphanTrack.insertAdjacentHTML(
        'beforeend',
        '<daw-annotation id="n2" start="5" end="6">Another</daw-annotation>'
      );
      await flush();
      await orphanList.updateComplete;
      expect(warn).not.toHaveBeenCalled();

      orphanTrack.remove();
      orphanList.remove();
      warn.mockRestore();
    });
  });
});

describe('<daw-annotation-list>: listeners of a connection (D8, #848)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.innerHTML = '';
  });

  it('its listeners go when it disconnects and come back on a reconnect', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = document.createElement('daw-annotation-list');
    const onDocument = probeListeners(document);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(3);
    el.remove();
    expect(onDocument.live()).toBe(0);
    document.body.appendChild(el);
    expect(onDocument.live()).toBe(3);
    el.remove();
    expect(onDocument.live()).toBe(0);
  });
});

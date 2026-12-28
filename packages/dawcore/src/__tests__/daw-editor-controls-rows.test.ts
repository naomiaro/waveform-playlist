/**
 * The editor's controls column (#484 PR 2): every track row is a
 * `.controls-row` wrapper holding the built-in strip, or a `<slot>` the editor
 * assigns a live `<daw-track>` with `slot="controls"` content to. The editor's
 * shadow root uses manual slot assignment, checked after every render.
 *
 * happy-dom 21's `assign()` only appends (a slot's earlier nodes are never
 * cleared) and does not throw for a Comment, so the tests spy on
 * `HTMLSlotElement.prototype.assign` and read the arguments of the LAST call
 * per slot, and `assignedNodes()` answers from them too, for the editor. "Not drawn" is checked in Chromium (e2e). happy-dom also does not
 * route events from a manually slotted node through its slot, so the
 * selection tests dispatch on the `.controls-row` itself.
 */
import { describe, it, expect, vi, beforeAll, afterEach, beforeEach } from 'vitest';
import type { MockInstance } from 'vitest';
import { createArrangement } from '@waveform-playlist/engine';
import {
  makeFakeAdapter,
  mountEditor,
  settle,
  stubFetch,
  stubPeakPipeline,
  stubTrackRowRects,
  tick,
} from './helpers/editor-harness';
import { assignEditorSlots } from '../interactions/controls-rows';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-track-grip');
});

let assignSpy: MockInstance;

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch should not be called')));
  assignSpy = vi.spyOn(HTMLSlotElement.prototype, 'assign');
  const ofHappyDom = HTMLSlotElement.prototype.assignedNodes;
  vi.spyOn(HTMLSlotElement.prototype, 'assignedNodes').mockImplementation(function (
    this: HTMLSlotElement,
    options
  ) {
    const [last] = callsOf(this).slice(-1);
    if (!last) return ofHappyDom.call(this, options);
    const { host } = this.getRootNode() as ShadowRoot;
    return last.filter((node) => node.parentNode === host);
  });
});

afterEach(() => {
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

const CONTENT = '<div slot="controls"><button class="fx">FX</button></div>';
const TRACKS = `
  <daw-track id="a" name="A" kind="midi">${CONTENT}</daw-track>
  <daw-track id="b" name="B" kind="midi"></daw-track>
`;

function callsOf(slot: Element): Node[][] {
  return assignSpy.mock.calls.filter((_, i) => assignSpy.mock.contexts[i] === slot) as Node[][];
}

/**
 * The arguments of the last `assign()` call on `slot`. Throws for a missing
 * slot or one never assigned, so a `not.toContain` cannot pass on nothing.
 */
function lastAssign(slot: Element | null | undefined): Node[] {
  if (!slot) throw new Error('lastAssign: no slot');
  const calls = callsOf(slot);
  if (calls.length === 0) throw new Error('lastAssign: the slot was never assigned');
  return calls[calls.length - 1];
}

/** Every node of the last `assign()` call of each slot in the editor's shadow root. */
function assignedAnywhere(editor: Any): Node[] {
  const slots = [...editor.shadowRoot.querySelectorAll('slot')] as Element[];
  const assigned = slots.flatMap((s) => callsOf(s).slice(-1).flat());
  if (callsOf(trailing(editor)!).length === 0) throw new Error('trailing never assigned');
  return assigned;
}

const rowOf = (editor: Any, id: string): HTMLElement | null =>
  editor.shadowRoot.querySelector(`.controls-row[data-track-id="${id}"]`);
const rowSlot = (editor: Any, id: string): HTMLSlotElement | null =>
  rowOf(editor, id)?.querySelector('slot') ?? null;
const trailing = (editor: Any): HTMLSlotElement | null =>
  editor.shadowRoot.querySelector('slot.trailing');
const hiddenSlot = (editor: Any): HTMLSlotElement | null =>
  editor.shadowRoot.querySelector('slot.hidden-tracks');
const stripOf = (editor: Any, id: string): Any =>
  [...editor.shadowRoot.querySelectorAll('daw-track-controls')].find(
    (s: Any) => s.trackId === id
  ) ?? null;

async function drawn(editor: Any): Promise<void> {
  for (const t of editor.querySelectorAll('daw-track')) await (t as Any).updateComplete;
  await tick(2);
  await editor.updateComplete;
}

async function mounted(
  html = TRACKS,
  adapter: Any = makeFakeAdapter().adapter
): Promise<{ editor: Any; a: Any; b: Any; A: string; B: string }> {
  const editor: Any = await mountEditor({ adapter, html });
  await drawn(editor);
  const a = editor.querySelector('#a');
  const b = editor.querySelector('#b');
  return { editor, a, b, A: a?.trackId as string, B: b?.trackId as string };
}

/** Past the timer that selects after an event of the page's own control. */
const afterTheEvent = () => new Promise((resolve) => setTimeout(resolve));

function controlsChild(): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('slot', 'controls');
  el.innerHTML = '<button>FX</button>';
  return el;
}

describe('assignEditorSlots', () => {
  function host() {
    const editor = document.createElement('div');
    const root = editor.attachShadow({ mode: 'open', slotAssignment: 'manual' });
    const row = document.createElement('slot');
    const rest = document.createElement('slot');
    const hide = document.createElement('slot');
    root.append(row, rest, hide);
    document.body.appendChild(editor);
    return { editor, row, rest, hide };
  }

  it('assignEditorSlots: each row slot gets its track; trailing gets the other Element and Text children', () => {
    const { editor, row, rest, hide } = host();
    const track = document.createElement('daw-track');
    const other = document.createElement('span');
    const text = document.createTextNode('words');
    editor.append(track, other, text);
    assignEditorSlots(editor, rest, hide, [[row, track]], new Set());
    expect(lastAssign(row)).toEqual([track]);
    expect(lastAssign(rest)).toEqual([other, text]);
    expect(callsOf(hide)).toEqual([]);
  });

  it('assignEditorSlots: no Comment among the trailing arguments', () => {
    const { editor, rest, hide } = host();
    const other = document.createElement('span');
    const comment = document.createComment('a note');
    editor.append(comment, other);
    assignEditorSlots(editor, rest, hide, [], new Set());
    expect(lastAssign(rest)).toEqual([other]);
  });

  it('assignEditorSlots: a hidden track goes to the hidden slot only', () => {
    const { editor, row, rest, hide } = host();
    const track = document.createElement('daw-track');
    const hiddenTrack = document.createElement('daw-track');
    const other = document.createElement('span');
    editor.append(track, hiddenTrack, other);
    assignEditorSlots(editor, rest, hide, [[row, track]], new Set([hiddenTrack]));
    expect(lastAssign(row)).toEqual([track]);
    expect(lastAssign(rest)).toEqual([other]);
    expect(lastAssign(hide)).toEqual([hiddenTrack]);
  });
});

describe('<daw-editor> controls rows (#484)', () => {
  it('a live track with controls content gets a slot row; lastAssign(its slot) is [trackA]; the other a strip', async () => {
    const { editor, a, A, B } = await mounted();
    expect(rowSlot(editor, A)).not.toBeNull();
    expect(lastAssign(rowSlot(editor, A))).toEqual([a]);
    expect(stripOf(editor, A)).toBeNull();
    expect(rowSlot(editor, B)).toBeNull();
    expect(stripOf(editor, B)).not.toBeNull();
    expect(stripOf(editor, B).parentElement).toBe(rowOf(editor, B));
  });

  it('every row is a .controls-row with part="controls-row", data-track-id and the track height', async () => {
    const { editor, A, B } = await mounted();
    const sr = editor.shadowRoot;
    const column = sr.querySelector('.controls-column');
    const rows = [...column.children] as HTMLElement[];
    const lanes = [...sr.querySelectorAll('.track-row')] as HTMLElement[];
    expect(rows.map((r) => r.className)).toEqual(['controls-row', 'controls-row']);
    expect(rows.map((r) => r.dataset.trackId)).toEqual([A, B]);
    rows.forEach((r, i) => {
      expect(r.getAttribute('part')).toBe('controls-row');
      expect(r.style.height).not.toBe('');
      expect(r.style.height).toBe(lanes[i].style.height);
    });
  });

  it('lastAssign(trailing) holds the other children, text nodes included, and not the custom-row track', async () => {
    const { editor, a, b } = await mounted();
    const expected = [...editor.childNodes].filter((n) => n !== a);
    expect(expected.some((n) => n.nodeType === Node.TEXT_NODE)).toBe(true);
    expect(expected).toContain(b);
    expect(lastAssign(trailing(editor))).toEqual(expected);
  });

  it('a child appended to the editor later is in lastAssign(trailing)', async () => {
    const { editor } = await mounted();
    const p = document.createElement('p');
    editor.appendChild(p);
    await tick(2);
    await editor.updateComplete;
    expect(lastAssign(trailing(editor))).toContain(p);
  });

  it('the same with a render-mode="spectrogram" track and an unchanged viewport', async () => {
    stubFetch({ '/s.wav': 'ok' });
    const editor: Any = await mountEditor({
      before: (e) => stubPeakPipeline(e),
      html: '<daw-track name="S" render-mode="spectrogram"><daw-audio-clip src="/s.wav" start="0" duration="1"></daw-audio-clip></daw-track>',
    });
    await settle(editor);
    await drawn(editor);
    // The early return in updated() is taken from here on: the viewport has
    // been handed to the spectrogram controller and does not change.
    expect(editor._spectrogramController).not.toBeNull();
    expect(editor._lastSpectrogramViewport).not.toBeNull();
    const p = document.createElement('p');
    editor.appendChild(p);
    await tick(2);
    await editor.updateComplete;
    expect(lastAssign(trailing(editor))).toContain(p);
  });

  it('an HTML comment among the children: nothing thrown, the rows render', async () => {
    const errors = vi.spyOn(console, 'error');
    const { editor, A, B } = await mounted('<!-- a note -->' + TRACKS);
    const comment = [...editor.childNodes].find((n: Node) => n.nodeType === Node.COMMENT_NODE);
    expect(comment).toBeTruthy();
    expect(rowSlot(editor, A)).not.toBeNull();
    expect(stripOf(editor, B)).not.toBeNull();
    expect(assignedAnywhere(editor)).not.toContain(comment);
    expect(errors).not.toHaveBeenCalled();
  });

  it('content added to a strip track switches its row; removing it switches back', async () => {
    const { editor, b, B } = await mounted();
    const content = controlsChild();
    b.appendChild(content);
    await drawn(editor);
    expect(stripOf(editor, B)).toBeNull();
    expect(lastAssign(rowSlot(editor, B))).toEqual([b]);
    expect(lastAssign(trailing(editor))).not.toContain(b);
    content.remove();
    await drawn(editor);
    expect(rowSlot(editor, B)).toBeNull();
    expect(stripOf(editor, B)).not.toBeNull();
    expect(lastAssign(trailing(editor))).toContain(b);
  });

  it('a render that changes no assignment calls no assign(): in WebKit one ends a slider drag', async () => {
    const { editor } = await mounted();
    const before = assignSpy.mock.calls.length;
    expect(before).toBeGreaterThan(0);
    editor.waveHeight = 120;
    await drawn(editor);
    expect(assignSpy.mock.calls.length).toBe(before);
    editor.append(document.createElement('span'));
    editor.requestUpdate();
    await drawn(editor);
    expect(lastAssign(trailing(editor))).toContain(editor.lastElementChild);
  });

  it('a row that switches kind keeps its wrapper element', async () => {
    const { editor, b, B } = await mounted();
    const wrapper = rowOf(editor, B);
    expect(stripOf(editor, B)?.parentElement).toBe(wrapper);
    const content = controlsChild();
    b.appendChild(content);
    await drawn(editor);
    expect(rowSlot(editor, B)).not.toBeNull();
    expect(rowOf(editor, B)).toBe(wrapper);
    content.remove();
    await drawn(editor);
    expect(stripOf(editor, B)).not.toBeNull();
    expect(rowOf(editor, B)).toBe(wrapper);
  });

  it('a strip row selects its track through the wrapper too', async () => {
    const { editor, A, B } = await mounted();
    editor.selectedTrackId = A;
    rowOf(editor, B)!.click();
    expect(editor.selectedTrackId).toBe(B);
  });

  it('content added and removed in the same task ends as a strip, nothing thrown', async () => {
    const errors = vi.spyOn(console, 'error');
    const { editor, b, B } = await mounted();
    const content = controlsChild();
    b.appendChild(content);
    content.remove();
    await drawn(editor);
    expect(rowSlot(editor, B)).toBeNull();
    expect(stripOf(editor, B)).not.toBeNull();
    expect(lastAssign(trailing(editor))).toContain(b);
    expect(errors).not.toHaveBeenCalled();
  });

  it('a waiting track (no adapter) with content: no row; in the hidden slot, not the trailing one', async () => {
    const { editor, a, b } = await mounted(TRACKS, null);
    expect(editor.shadowRoot.querySelectorAll('.controls-row')).toHaveLength(0);
    expect(lastAssign(trailing(editor))).not.toContain(a);
    expect(lastAssign(trailing(editor))).toContain(b);
    expect(lastAssign(hiddenSlot(editor))).toEqual([a]);
  });

  it('a detached track (its track removed through the arrangement) with content: no row; in the hidden slot, not the trailing one', async () => {
    const { editor, b } = await mounted('<daw-track id="b" name="B" kind="midi"></daw-track>');
    const late: Any = document.createElement('daw-track');
    late.setAttribute('kind', 'midi');
    late.appendChild(controlsChild());
    editor.appendChild(late);
    await tick(3);
    await drawn(editor);
    expect(rowSlot(editor, late.trackId)).not.toBeNull();
    // #994: a page track's arrival is no longer an undo step, so an Undo of
    // it no longer detaches the element; the app's removal through the
    // arrangement does (the element stays in the page).
    editor._arrangement.removeTrack(late.trackId);
    await drawn(editor);
    expect(editor._trackLinkState(late.trackId)).toBe('detached');
    expect(rowOf(editor, late.trackId)).toBeNull();
    expect(lastAssign(trailing(editor))).not.toContain(late);
    expect(lastAssign(trailing(editor))).toContain(b);
    expect(lastAssign(hiddenSlot(editor))).toEqual([late]);
  });

  it('a copy with new ids handed in: its track has a strip row; the page track is in the hidden slot only', async () => {
    const { editor, a, A } = await mounted();
    expect(rowSlot(editor, A)).not.toBeNull();
    const copy = createArrangement({
      tracks: editor.arrangement.getTracks().map((t: Any) => ({
        ...t,
        id: crypto.randomUUID(),
        clips: t.clips.map((c: Any) => ({ ...c, id: crypto.randomUUID() })),
      })),
    });
    const played =
      copy.getTracks()[editor.arrangement.getTracks().findIndex((t: Any) => t.id === A)].id;
    editor.arrangement = copy;
    await drawn(editor);
    expect(editor._trackLinkState(A)).toBe('detached');
    expect(rowSlot(editor, A)).toBeNull();
    expect(rowSlot(editor, played)).toBeNull();
    expect(stripOf(editor, played)).not.toBeNull();
    expect(lastAssign(trailing(editor))).not.toContain(a);
    expect(lastAssign(hiddenSlot(editor))).toEqual([a]);
  });

  it('editor.removeTrack() of a custom-row track, then Undo: a strip row, no error', async () => {
    const errors = vi.spyOn(console, 'error');
    const { editor, a } = await mounted();
    const id = a.trackId;
    // #994: the page's removal of a <daw-track> is no longer an undo step (an
    // Undo brought the track back without its element); editor.removeTrack()
    // removes the element and is one step, so its Undo does.
    editor.removeTrack(id);
    await drawn(editor);
    expect(rowOf(editor, id)).toBeNull();
    editor._arrangement.undo();
    await drawn(editor);
    expect(rowOf(editor, id)).not.toBeNull();
    expect(rowSlot(editor, id)).toBeNull();
    expect(stripOf(editor, id)).not.toBeNull();
    expect(errors).not.toHaveBeenCalled();
  });

  it('a custom-row track removed in the same task as a render: no warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, a, B } = await mounted();
    // A render is requested before the removal: it runs while the editor
    // still links the element, before the child observer has seen it go.
    editor.selectedTrackId = B;
    a.remove();
    await drawn(editor);
    // Moved out to another page element in the same task as a render.
    const { editor: other, a: a2 } = await mounted(
      '<daw-track id="a" name="A2" kind="midi">' + CONTENT + '</daw-track>'
    );
    const outside = document.createElement('div');
    document.body.appendChild(outside);
    other.waveHeight = 70;
    outside.appendChild(a2);
    await drawn(other);
    const nesting = warn.mock.calls.filter((c) => String(c[0]).includes('not a direct child'));
    expect(nesting).toEqual([]);
  });

  it('the element of a track an Undo brought back, inserted again: its row is custom', async () => {
    const { editor, a } = await mounted();
    const id = a.trackId;
    // #994: the page's removal is no longer an undo step; editor.removeTrack()
    // removes the element and is one, so its Undo brings the track back
    // without its element.
    editor.removeTrack(id);
    await drawn(editor);
    editor.undo();
    await drawn(editor);
    expect(stripOf(editor, id)).not.toBeNull();
    editor.prepend(a);
    await drawn(editor);
    expect(a.trackId).toBe(id);
    expect(stripOf(editor, id)).toBeNull();
    expect(lastAssign(rowSlot(editor, id))).toEqual([a]);
    expect(lastAssign(trailing(editor))).not.toContain(a);
  });

  it('editor.removeTrack(id) of a custom-row track: the element and the row go', async () => {
    const { editor, a, A, B } = await mounted();
    editor.removeTrack(A);
    await drawn(editor);
    expect(a.isConnected).toBe(false);
    expect(rowOf(editor, A)).toBeNull();
    expect(stripOf(editor, B)).not.toBeNull();
  });

  it('a <daw-track> inside a page <div> in the editor: a strip row and one warning', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { editor, a, A } = await mounted(`<div class="wrap">${TRACKS}</div>`);
    expect(stripOf(editor, A)).not.toBeNull();
    expect(rowSlot(editor, A)).toBeNull();
    // Draw again: the warning is given once.
    editor.requestUpdate();
    await editor.updateComplete;
    const nesting = warn.mock.calls.filter((c) => String(c[0]).includes('not a direct child'));
    expect(nesting).toHaveLength(1);
    expect(String(nesting[0][0])).toContain('"A"');
    expect(lastAssign(trailing(editor))).toContain(editor.querySelector('.wrap'));
    expect(a.parentElement).toBe(editor.querySelector('.wrap'));
  });

  it("a <daw-track-controls> in the content: the row is custom (a slot), not the editor's own strip; a click on the row selects", async () => {
    const { editor, a, A, B } = await mounted(`
      <daw-track id="a" name="A" kind="midi"><div slot="controls"><daw-track-controls style="height: 100%"></daw-track-controls></div></daw-track>
      <daw-track id="b" name="B" kind="midi"></daw-track>
    `);
    expect(a.querySelector('[slot="controls"] > daw-track-controls')).not.toBeNull();
    expect(lastAssign(rowSlot(editor, A))).toEqual([a]);
    expect(stripOf(editor, A)).toBeNull();
    editor.selectedTrackId = B;
    rowOf(editor, A)!.click();
    expect(editor.selectedTrackId).toBe(A);
  });

  it('a child appended while the editor is out of the document is in lastAssign(trailing) after re-append', async () => {
    // No controls content: a track's slot would fire slotchange on the
    // reconnect and request the render by itself.
    const { editor } = await mounted('<daw-track id="b" name="B" kind="midi"></daw-track>');
    editor.remove();
    const p = document.createElement('p');
    editor.appendChild(p);
    document.body.appendChild(editor);
    await editor.updateComplete;
    expect(lastAssign(trailing(editor))).toContain(p);
  });

  it('a click on a custom row selects its track, a focusin and an input too, a pointerdown not', async () => {
    const { editor, A, B } = await mounted();
    const row = rowOf(editor, A)!;
    editor.selectedTrackId = B;
    row.dispatchEvent(new Event('pointerdown', { bubbles: true, composed: true }));
    expect(editor.selectedTrackId).toBe(B);
    row.click();
    expect(editor.selectedTrackId).toBe(A);
    editor.selectedTrackId = B;
    // A button of the page's that stops its click: caught on the way down.
    const inner = row.appendChild(document.createElement('button'));
    inner.addEventListener('click', (e) => e.stopPropagation());
    inner.click();
    inner.remove();
    expect(editor.selectedTrackId).toBe(A);
    editor.selectedTrackId = B;
    row.dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    expect(editor.selectedTrackId).toBe(A);
    // A slider of the page's that stops its event.
    editor.selectedTrackId = B;
    const slider = row.appendChild(document.createElement('input'));
    slider.addEventListener('input', (e) => e.stopPropagation());
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    slider.remove();
    await afterTheEvent();
    expect(editor.selectedTrackId).toBe(A);
  });

  // A page that draws with React from a store renders at `daw-track-select`,
  // and React writes the old value back into a controlled input it renders.
  describe("a new value of the page's own control in a custom row", () => {
    async function withControl(type: string) {
      const { editor, A, B } = await mounted(
        TRACKS + `<daw-track id="c" name="C" kind="midi">${CONTENT}</daw-track>`
      );
      const C = editor.querySelector('#c').trackId as string;
      editor.selectedTrackId = B;
      const selected: string[] = [];
      editor.addEventListener('daw-track-select', (e: Any) => selected.push(e.detail.trackId));
      const control = document.createElement('input');
      control.type = type;
      rowOf(editor, A)!.append(control);
      return { editor, A, B, C, control, selected };
    }
    const input = (control: HTMLInputElement, value: string) => {
      control.value = value;
      control.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    };

    it.each(['range', 'checkbox', 'radio'])(
      'reaches the page before a render on the selection can undo it: %s',
      async (type) => {
        const { editor, A, control, selected } = await withControl(type);
        const key = type === 'range' ? 'value' : 'checked';
        let state: Any = control[key];
        editor.addEventListener('daw-track-select', () => ((control as Any)[key] = state));
        control.addEventListener(type === 'range' ? 'input' : 'click', () => {
          state = control[key];
        });
        if (type === 'range') input(control, '70');
        else control.click();
        await afterTheEvent();
        expect(control[key]).toBe(type === 'range' ? '70' : true);
        expect(selected).toEqual([A]);
      }
    );

    it('several values at once select once', async () => {
      const { A, control, selected } = await withControl('range');
      input(control, '20');
      input(control, '30');
      await afterTheEvent();
      input(control, '40');
      await afterTheEvent();
      expect(selected).toEqual([A]);
    });

    it('the track the page chose meanwhile stays, the one already selected included', async () => {
      const { editor, B, C, control, selected } = await withControl('range');
      control.addEventListener('input', () => (editor.selectedTrackId = B), { once: true });
      input(control, '20');
      await afterTheEvent();
      expect(editor.selectedTrackId).toBe(B);
      expect(selected).toEqual([]);
      input(control, '30');
      editor.selectedTrackId = C;
      await afterTheEvent();
      expect(editor.selectedTrackId).toBe(C);
      input(control, '40');
      editor.selectedTrackId = null;
      await afterTheEvent();
      expect(editor.selectedTrackId).toBeNull();
    });

    it('the last of two rows used in one task is selected', async () => {
      const { editor, A, B, control, selected } = await withControl('range');
      input(control, '20');
      rowOf(editor, B)!.click();
      await afterTheEvent();
      expect(editor.selectedTrackId).toBe(B);
      expect(selected).toEqual([]);
      expect(A).not.toBe(B);
    });

    it('the last of two controls that take a new value in one task is selected', async () => {
      const { editor, C, control, selected } = await withControl('range');
      const other = rowOf(editor, C)!.appendChild(document.createElement('input'));
      input(control, '20');
      input(other, '20');
      await afterTheEvent();
      expect(editor.selectedTrackId).toBe(C);
      expect(selected).toEqual([C]);
    });

    it('selects also when the handler removes the track that was selected', async () => {
      const { editor, A, B, control } = await withControl('range');
      input(control, '20');
      editor.removeTrack(B);
      await afterTheEvent();
      expect(editor.selectedTrackId).toBe(A);
    });

    it('nothing is selected after the track is removed', async () => {
      const { editor, A, control, selected } = await withControl('range');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      input(control, '20');
      editor.removeTrack(A);
      await afterTheEvent();
      expect(selected).toEqual([]);
      // As with the remove button: the press ends with nothing selected.
      expect(editor.selectedTrackId).toBeNull();
      expect(warn).not.toHaveBeenCalled();
    });

    it('the track is selected also after the editor is removed, as in React (#1039)', async () => {
      const { editor, A, control, selected } = await withControl('range');
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      input(control, '20');
      editor.remove();
      await afterTheEvent();
      expect(selected).toEqual([A]);
      expect(editor.selectedTrackId).toBe(A);
      expect(warn).not.toHaveBeenCalled();
    });

    it('a button of the page selects at once', async () => {
      const { editor, A } = await withControl('range');
      const button = rowOf(editor, A)!.appendChild(document.createElement('button'));
      button.click();
      expect(editor.selectedTrackId).toBe(A);
    });
  });
});

describe('<daw-editor> reorder drag over controls rows (#484)', () => {
  const GRIP_TRACKS = `
    <daw-track id="a" name="A" kind="midi"><div slot="controls" class="holder"><daw-track-grip></daw-track-grip><button class="fx">FX</button></div></daw-track>
    <daw-track id="b" name="B" kind="midi"></daw-track>
    <daw-track id="c" name="C" kind="midi"></daw-track>
  `;
  const down = (clientY: number) => new PointerEvent('pointerdown', { pointerId: 1, clientY });
  const move = (clientY: number) => new PointerEvent('pointermove', { pointerId: 1, clientY });
  const up = (clientY: number) => new PointerEvent('pointerup', { pointerId: 1, clientY });

  async function withGrip() {
    stubTrackRowRects();
    const m = await mounted(GRIP_TRACKS);
    m.editor.trackReordering = true;
    await m.editor.updateComplete;
    const inner = m.a.querySelector('daw-track-grip') as HTMLElement;
    const order = (): string[] =>
      [...m.editor.shadowRoot.querySelectorAll('.controls-row')].map((r: Any) => r.dataset.trackId);
    return { ...m, grip: inner, order };
  }

  it('a <daw-track-grip> in a custom row starts the drag; release past the next row reorders', async () => {
    const { editor, A, grip } = await withGrip();
    const reorder = vi.spyOn(editor, 'reorderTrack');
    editor._beginTrackReorder(A, down(20), grip);
    expect(editor._trackReorderDrag.isActive).toBe(false);
    grip.dispatchEvent(move(30));
    expect(editor._trackReorderDrag.isActive).toBe(true);
    expect(editor._trackReorderDrag.draggedTrack.order[0]).toBe(A);
    grip.dispatchEvent(move(70)); // past row 1's midpoint (60)
    grip.dispatchEvent(up(70));
    expect(reorder).toHaveBeenCalledWith(A, 1);
  });

  it('a drag selects its track when it moves, once, also when it is then cancelled', async () => {
    const { editor, A, B } = await withGrip();
    editor.selectedTrackId = A;
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    const strip = stripOf(editor, B);
    const moveThrough = (clientY: number) =>
      new PointerEvent('pointermove', { pointerId: 1, clientY, bubbles: true, composed: true });
    strip.dispatchEvent(moveThrough(58)); // a hover, no drag
    const press = down(60);
    vi.spyOn(press, 'composedPath').mockReturnValue([strip, rowOf(editor, B)!]);
    editor._beginTrackReorder(B, press, strip);
    strip.dispatchEvent(moveThrough(58));
    expect(seen).toEqual([]);
    strip.dispatchEvent(moveThrough(50));
    strip.dispatchEvent(moveThrough(40));
    strip.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
    expect(seen).toEqual([B]);
    expect(editor.selectedTrackId).toBe(B);
  });

  it('a drag by a grip outside the rows selects nothing', async () => {
    const { editor, A, B } = await withGrip();
    editor.selectedTrackId = A;
    const outside = document.body.appendChild(document.createElement('daw-track-grip'));
    editor._beginTrackReorder(B, down(60), outside);
    outside.dispatchEvent(
      new PointerEvent('pointermove', { pointerId: 1, clientY: 40, bubbles: true, composed: true })
    );
    expect(rowOf(editor, B)!.style.transform).toBe('translateY(-20px)');
    expect(editor.selectedTrackId).toBe(A);
    editor._trackReorderDrag.cancel();
    outside.remove();
  });

  it("another track's drag shifts the custom row (its wrapper's transform)", async () => {
    const { editor, A, B } = await withGrip();
    const strip = stripOf(editor, B);
    editor._beginTrackReorder(B, down(60), strip);
    strip.dispatchEvent(move(10)); // up past row 0's midpoint
    expect(rowOf(editor, A)!.style.transform).toBe('translateY(40px)');
    expect(rowOf(editor, B)!.style.transform).toBe('translateY(-50px)'); // follows the pointer
    strip.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1 }));
    expect(rowOf(editor, A)!.style.transform).toBe('');
  });

  it('the content of slot="controls" removed mid-drag of its own grip: cancelled, the next grab works', async () => {
    const { editor, a, B, grip, order } = await withGrip();
    const before = order();
    await (grip as Any).updateComplete;
    const button = grip.shadowRoot!.querySelector('button')!;
    button.dispatchEvent(
      new PointerEvent('pointerdown', {
        pointerId: 1,
        clientY: 20,
        bubbles: true,
        cancelable: true,
      })
    );
    grip.dispatchEvent(move(50));
    expect(editor._trackReorderDrag.isActive).toBe(true);
    a.querySelector('.holder').remove();
    expect(editor._trackReorderDrag.isActive).toBe(false);
    const rows = [...editor.shadowRoot.querySelectorAll('.controls-row')] as HTMLElement[];
    expect(rows.map((r) => r.style.transform)).toEqual(['', '', '']);
    expect(order()).toEqual(before);
    await drawn(editor);
    const strip = stripOf(editor, B);
    editor._beginTrackReorder(B, down(60), strip);
    strip.dispatchEvent(move(50));
    expect(editor._trackReorderDrag.isActive).toBe(true);
  });
});

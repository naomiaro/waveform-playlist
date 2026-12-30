/**
 * <daw-volume-slider> and <daw-pan-slider>: a range input linked to a track
 * (the base is tested in daw-track-buttons.test.ts), one undo step per
 * gesture, the readout and the spoken value by the word order (own
 * formatter, then the editor's strings, then English).
 */
import { describe, it, expect, vi, beforeAll, afterAll, afterEach, beforeEach } from 'vitest';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import { installCustomStates, unavailable } from './helpers/unavailable';

let customStates: ReturnType<typeof installCustomStates>;

beforeAll(async () => {
  customStates = installCustomStates();
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-volume-slider');
  await import('../elements/daw-pan-slider');
});

afterAll(() => {
  customStates.restore();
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

const KINDS = [
  {
    tag: 'daw-volume-slider',
    field: 'volume',
    key: 'volume',
    english: 'Volume',
    initial: 1,
    a: 0.8,
    b: 0.6,
  },
  { tag: 'daw-pan-slider', field: 'pan', key: 'pan', english: 'Pan', initial: 0, a: -0.2, b: 0.4 },
] as const;

async function kickEditor(): Promise<Any> {
  const editor: Any = await mountEditor({
    adapter: makeFakeAdapter().adapter,
    html: '<daw-track id="kick" name="Kick" kind="midi"></daw-track>',
  });
  editor.engine.clearHistory();
  return editor;
}

async function slider(tag: string, attrs: Record<string, string> = {}, content?: string) {
  const el = document.createElement(tag) as Any;
  for (const [name, value] of Object.entries(attrs)) el.setAttribute(name, value);
  if (content !== undefined) el.textContent = content;
  document.body.appendChild(el);
  await tick(2);
  await el.updateComplete;
  return el;
}

const input = (el: Any): HTMLInputElement => el.shadowRoot.querySelector('input');
const part = (el: Any, name: string): HTMLElement =>
  el.shadowRoot.querySelector(`[part="${name}"]`);

function move(el: Any, value: number): void {
  const range = input(el);
  range.value = String(value);
  range.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
}

async function redrawn(el: Any): Promise<void> {
  await tick(2);
  await el.updateComplete;
}

describe.each(KINDS)('<$tag>', ({ tag, field, key, english, initial, a, b }) => {
  it("input events share the slider's gesture: one drag is one undo step", async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    move(el, a);
    move(el, b);
    expect(editor.tracks[0][field]).toBe(b);
    editor.engine.undo();
    expect(editor.tracks[0][field]).toBe(initial);
    expect(editor.engine.canUndo).toBe(false);
  });

  it('a new drag after change is a new step', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    move(el, a);
    input(el).dispatchEvent(new Event('change'));
    move(el, b);
    editor.engine.undo();
    expect(editor.tracks[0][field]).toBe(a);
  });

  // Core's `followSliderTouch`; its rules are tested in core.
  it('a finger that scrolls leaves the value and no undo step, a tap sets it (#1293)', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const finger = (type: string, y: number) =>
      input(el).dispatchEvent(
        new PointerEvent(type, {
          pointerId: 5,
          pointerType: 'touch',
          isPrimary: true,
          clientX: 50,
          clientY: y,
          bubbles: true,
          composed: true,
        })
      );
    finger('pointerdown', 50);
    move(el, a);
    finger('pointercancel', 30);
    expect(input(el).value).toBe(String(initial));
    expect(editor.tracks[0][field]).toBe(initial);
    expect(editor.engine.canUndo).toBe(false);

    finger('pointerdown', 50);
    move(el, b);
    finger('pointerup', 50);
    expect(editor.tracks[0][field]).toBe(b);
  });

  it('a held key is one gesture, ended by its keyup', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const range = input(el);
    const key = (type: 'keydown' | 'keyup') =>
      range.dispatchEvent(new KeyboardEvent(type, { key: 'ArrowUp', bubbles: true }));
    key('keydown');
    move(el, a);
    range.dispatchEvent(new Event('change'));
    key('keydown');
    move(el, b);
    range.dispatchEvent(new Event('change'));
    key('keyup');
    move(el, initial);
    editor.engine.undo();
    expect(editor.tracks[0][field]).toBe(b);
    editor.engine.undo();
    expect(editor.tracks[0][field]).toBe(initial);
    expect(editor.engine.canUndo).toBe(false);
  });

  it('detaches on disconnect and attaches again on reconnect', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    move(el, a);
    el.remove();
    input(el).dispatchEvent(new Event('change')); // not listened to while disconnected
    document.body.appendChild(el);
    await redrawn(el);
    move(el, b); // still the first gesture
    input(el).dispatchEvent(new Event('change')); // listened to again: the gesture ends
    move(el, a);
    editor.engine.undo();
    expect(editor.tracks[0][field]).toBe(b);
    editor.engine.undo();
    expect(editor.tracks[0][field]).toBe(initial);
    expect(editor.engine.canUndo).toBe(false);
  });

  it(`spoken name "${english}, Kick"; content; label replaces it; ${key}Label from the editor`, async () => {
    const editor = await kickEditor();
    const plain = await slider(tag, { for: 'kick' });
    expect(input(plain).getAttribute('aria-label')).toBe(`${english}, Kick`);
    const given = await slider(tag, { for: 'kick' }, 'Lautstärke');
    expect(input(given).getAttribute('aria-label')).toBe('Lautstärke, Kick');
    expect(part(given, 'label').textContent).toBe('Lautstärke');
    const labelled = await slider(tag, { for: 'kick', label: 'Mine' }, 'Lautstärke');
    expect(input(labelled).getAttribute('aria-label')).toBe('Mine');
    editor.trackControlStrings = { [`${key}Label`]: (n: string) => `L(${n})` };
    await redrawn(plain);
    expect(input(plain).getAttribute('aria-label')).toBe('L(Kick)');
  });

  it('formatValue and formatValueText replace them; the editor formatters when unset', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const cap = key === 'volume' ? 'Volume' : 'Pan';
    editor.trackControlStrings = {
      [`format${cap}`]: () => 'editor readout',
      [`format${cap}Text`]: () => 'editor text',
    };
    await redrawn(el);
    expect(part(el, 'value').textContent).toBe('editor readout');
    expect(input(el).getAttribute('aria-valuetext')).toBe('editor text');
    el.formatValue = () => 'own readout';
    el.formatValueText = () => 'own text';
    await el.updateComplete;
    expect(part(el, 'value').textContent).toBe('own readout');
    expect(input(el).getAttribute('aria-valuetext')).toBe('own text');
  });

  it('formatValue alone: the readout is also spoken', async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = {
      [`format${key === 'volume' ? 'Volume' : 'Pan'}Text`]: () => 'x',
    };
    const el = await slider(tag, { for: 'kick' });
    el.formatValue = () => '-6 dB';
    await el.updateComplete;
    expect(part(el, 'value').textContent).toBe('-6 dB');
    expect(input(el).getAttribute('aria-valuetext')).toBe('-6 dB');
  });

  it('formatValueText alone: only the spoken value changes', async () => {
    await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const readout = part(el, 'value').textContent;
    el.formatValueText = () => 'spoken';
    await el.updateComplete;
    expect(part(el, 'value').textContent).toBe(readout);
    expect(input(el).getAttribute('aria-valuetext')).toBe('spoken');
  });

  it('a formatter that returns an empty or blank text gives the default, with no warning (#1109)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const readout = part(el, 'value').textContent;
    const spoken = input(el).getAttribute('aria-valuetext');
    el.formatValue = () => '';
    el.formatValueText = () => '   ';
    await el.updateComplete;
    expect(part(el, 'value').textContent).toBe(readout);
    expect(input(el).getAttribute('aria-valuetext')).toBe(spoken);
    expect(warn).not.toHaveBeenCalled();
  });

  it('a throwing formatValue falls back and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const english = part(el, 'value').textContent;
    el.formatValue = () => {
      throw new Error('bad');
    };
    await el.updateComplete;
    expect(part(el, 'value').textContent).toBe(english);
    editor.updateTrack(editor.tracks[0].trackId, { [field]: a });
    await redrawn(el);
    expect(input(el).getAttribute('aria-valuetext')).not.toBe('');
    expect(warn.mock.calls.filter((c) => /formatValue/.test(String(c[0])))).toHaveLength(1);
  });

  it('a formatValue that throws a different message each time warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    el.formatValue = (v: number) => {
      throw new Error('bad ' + v);
    };
    await el.updateComplete;
    for (const v of [a, b, initial]) {
      editor.updateTrack(editor.tracks[0].trackId, { [field]: v });
      await redrawn(el);
    }
    expect(warn.mock.calls.filter((c) => /formatValue/.test(String(c[0])))).toHaveLength(1);
  });

  it('a formatValue that is not a function falls back, warns once and still draws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const english = part(el, 'value').textContent;
    for (const bad of ['text', 5, {}]) {
      el.formatValue = bad;
      await el.updateComplete;
      expect(part(el, 'value').textContent).toBe(english);
    }
    expect(input(el).getAttribute('aria-valuetext')).toBeTruthy();
    expect(warn.mock.calls.filter((c) => /formatValue/.test(String(c[0]))).length).toBeGreaterThan(
      0
    );
  });

  it('follows undo: the input value changes', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    editor.updateTrack(editor.tracks[0].trackId, { [field]: a });
    await redrawn(el);
    expect(Number(input(el).value)).toBe(a);
    editor.engine.undo();
    await redrawn(el);
    expect(Number(input(el).value)).toBe(initial);
  });

  it('a refused change does not stay on the input', async () => {
    const editor = await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    vi.spyOn(editor, 'updateTrack').mockImplementation(() => {});
    move(el, 0.2);
    await el.updateComplete;
    expect(Number(input(el).value)).toBe(initial);
  });

  it('parts label, value, control', async () => {
    await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    expect(part(el, 'label').textContent).toBe(english);
    expect(part(el, 'value')).not.toBeNull();
    expect(part(el, 'control')).toBe(input(el));
  });

  it('unlinked: the keys a range takes, a pointer press and an input change nothing (#726)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await slider(tag);
    const range = input(el);
    const shown = range.value;
    for (const key of ['ArrowRight', 'ArrowUp', 'Home', 'End', 'PageUp', 'PageDown']) {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      range.dispatchEvent(event);
      expect(event.defaultPrevented, key).toBe(true);
    }
    // Tab still moves focus on: only the keys that move the value are taken.
    const tab = new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true });
    range.dispatchEvent(tab);
    expect(tab.defaultPrevented).toBe(false);
    const press = new Event('pointerdown', { bubbles: true, cancelable: true });
    range.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(true);
    range.value = '0.2';
    range.dispatchEvent(new Event('input', { bubbles: true }));
    await el.updateComplete;
    expect(range.value).toBe(shown);
  });

  it('unlinked: the thumb does not move under a resting finger (#1293)', async () => {
    const el = await slider(tag);
    const range = input(el);
    const shown = range.value;
    range.dispatchEvent(
      new PointerEvent('pointerdown', { pointerId: 5, pointerType: 'touch', isPrimary: true })
    );
    range.value = '0.2';
    range.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    await el.updateComplete;
    expect(range.value).toBe(shown);
  });

  it('unlinked: a press still focuses the range, as on an aria-disabled button (#726)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await slider(tag);
    const range = input(el);
    const press = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    range.dispatchEvent(press);
    // Prevented (no drag), and so the browser would not focus it: the
    // element does.
    expect(press.defaultPrevented).toBe(true);
    expect(el.shadowRoot!.activeElement).toBe(range);
  });

  it('linked: the keys and a pointer press are left to the range', async () => {
    await kickEditor();
    const el = await slider(tag, { for: 'kick' });
    const range = input(el);
    const key = new KeyboardEvent('keydown', {
      key: 'ArrowRight',
      bubbles: true,
      cancelable: true,
    });
    range.dispatchEvent(key);
    expect(key.defaultPrevented).toBe(false);
    const press = new Event('pointerdown', { bubbles: true, cancelable: true });
    range.dispatchEvent(press);
    expect(press.defaultPrevented).toBe(false);
  });

  it('unlinked: disabled, :state(unlinked)', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const el = await slider(tag);
    expect(unavailable(input(el))).toBe(true);
    expect(customStates.hasState(el, 'unlinked')).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('the English readouts', () => {
  it('readout and spoken value', async () => {
    const editor = await kickEditor();
    const id = editor.tracks[0].trackId;
    const vol = await slider('daw-volume-slider', { for: 'kick' });
    const pan = await slider('daw-pan-slider', { for: 'kick' });
    expect(part(vol, 'value').textContent).toBe('100%');
    expect(input(vol).getAttribute('aria-valuetext')).toBe('100%');
    const cases: [number, string, string][] = [
      [-0.3, 'L30', 'Left 30'],
      [0, 'C', 'Centre'],
      [0.25, 'R25', 'Right 25'],
    ];
    for (const [value, readout, text] of cases) {
      editor.updateTrack(id, { pan: value });
      await redrawn(pan);
      expect(part(pan, 'value').textContent).toBe(readout);
      expect(input(pan).getAttribute('aria-valuetext')).toBe(text);
    }
  });

  it('editor formatPan alone: its text is also spoken', async () => {
    const editor = await kickEditor();
    editor.trackControlStrings = { formatPan: (v: number) => `p${v}` };
    const pan = await slider('daw-pan-slider', { for: 'kick' });
    expect(part(pan, 'value').textContent).toBe('p0');
    expect(input(pan).getAttribute('aria-valuetext')).toBe('p0');
  });

  it('a throwing editor formatPanText falls back and warns once', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await kickEditor();
    editor.trackControlStrings = {
      formatPanText: () => {
        throw new Error('bad text');
      },
    };
    const pan = await slider('daw-pan-slider', { for: 'kick' });
    editor.updateTrack(editor.tracks[0].trackId, { pan: -0.3 });
    await redrawn(pan);
    expect(input(pan).getAttribute('aria-valuetext')).toBe('Left 30');
    expect(warn.mock.calls.filter((c) => /formatPanText/.test(String(c[0])))).toHaveLength(1);
  });

  it('a volume slider with no for and no trackId, outside any <daw-track>, is unlinked and silent', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await kickEditor();
    const el = await slider('daw-volume-slider');
    expect(customStates.hasState(el, 'unlinked')).toBe(true);
    expect(unavailable(input(el))).toBe(true);
    expect(warn).not.toHaveBeenCalled();
  });
});

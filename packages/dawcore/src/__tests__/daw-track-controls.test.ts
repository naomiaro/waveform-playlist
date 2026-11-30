import { describe, it, expect, beforeAll, afterEach, beforeEach, vi } from 'vitest';
import type { DawTrackControlsElement } from '../elements/daw-track-controls';
import { DEFAULT_TRACK_CONTROL_STRINGS } from '../elements/track-control-strings';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-clip');
  await import('../elements/daw-track-controls');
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

const TRACKS =
  '<daw-track id="kick" name="Kick" kind="midi"></daw-track>' +
  '<daw-track id="snare" name="Snare" kind="midi"></daw-track>';

async function editorWithStrips(attrs = ''): Promise<{ editor: Any; strips: Any[] }> {
  const editor: Any = await mountEditor({ adapter: makeFakeAdapter().adapter, html: TRACKS });
  if (attrs) editor.setAttribute(attrs, '');
  await vi.waitFor(() => expect(editor.tracks).toHaveLength(2));
  await editor.updateComplete;
  const strips = [...editor.shadowRoot.querySelectorAll('daw-track-controls')] as Any[];
  await settleStrips(strips);
  return { editor, strips };
}

async function settleStrips(strips: Any[]): Promise<void> {
  await tick(2);
  for (const strip of strips) {
    await strip.updateComplete;
    for (const el of strip.shadowRoot.querySelectorAll(
      'daw-mute-button, daw-solo-button, daw-volume-slider, daw-pan-slider'
    )) {
      await (el as Any).updateComplete;
    }
  }
}

const inStrip = (strip: Any, tag: string): Any => strip.shadowRoot.querySelector(tag);
const control = (el: Any): Any => el.shadowRoot.querySelector('[part="control"]');

describe('DawTrackControlsElement', () => {
  it('is registered as a custom element', () => {
    expect(customElements.get('daw-track-controls')).toBeDefined();
  });

  it('uses Shadow DOM', () => {
    const el = document.createElement('daw-track-controls') as Any;
    document.body.appendChild(el);
    expect(el.shadowRoot).toBeTruthy();
  });

  it('has default property values', () => {
    const el = document.createElement('daw-track-controls') as Any;
    expect(el.trackId).toBeNull();
    expect(el.trackName).toBe('');
    expect(el.editor).toBeNull();
    // The strip draws no mix of its own any more.
    expect('volume' in el).toBe(false);
    expect('recording' in el).toBe(false);
  });

  it('renders the four elements linked to its track, with no content', async () => {
    const { editor, strips } = await editorWithStrips();
    const kickId = editor.tracks[0].trackId;
    for (const tag of [
      'daw-mute-button',
      'daw-solo-button',
      'daw-volume-slider',
      'daw-pan-slider',
    ]) {
      const el = inStrip(strips[0], tag);
      expect(el, tag).not.toBeNull();
      expect(el.trackId).toBe(kickId);
      expect(el.editor).toBe(editor);
      expect(el.textContent).toBe('');
    }
    control(inStrip(strips[0], 'daw-mute-button')).click();
    expect(editor.tracks[0].muted).toBe(true);
    const volume = control(inStrip(strips[1], 'daw-volume-slider'));
    volume.value = '0.4';
    volume.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    expect(editor.tracks[1].volume).toBe(0.4);
  });

  it('Mute shows strings.mute and speaks muteLabel', async () => {
    const { editor, strips } = await editorWithStrips();
    editor.trackControlStrings = { mute: 'Stumm', muteLabel: (n: string) => `${n} stummschalten` };
    await settleStrips(strips);
    const mute = control(inStrip(strips[0], 'daw-mute-button'));
    expect(mute.textContent.trim()).toBe('Stumm');
    expect(mute.getAttribute('aria-label')).toBe('Kick stummschalten');
  });

  it('default strip speaks "Mute, Kick", not "M, Kick"', async () => {
    const { strips } = await editorWithStrips();
    const mute = control(inStrip(strips[0], 'daw-mute-button'));
    expect(mute.textContent.trim()).toBe('M');
    expect(mute.getAttribute('aria-label')).toBe('Mute, Kick');
    expect(control(inStrip(strips[1], 'daw-volume-slider')).getAttribute('aria-label')).toBe(
      'Volume, Snare'
    );
  });

  it('buttons named and titled with the track name; each symbol in a span aria-hidden', async () => {
    const { strips } = await editorWithStrips('track-reordering');
    await settleStrips(strips);
    const root = strips[0].shadowRoot;
    const cases: [string, string][] = [
      ['.remove-btn', 'Remove track Kick'],
      ['.grip', 'Drag to reorder track Kick'],
      ['.reorder-up', 'Move track up Kick'],
      ['.reorder-down', 'Move track down Kick'],
    ];
    for (const [selector, name] of cases) {
      const btn = root.querySelector(selector) as HTMLButtonElement;
      expect(btn.getAttribute('aria-label'), selector).toBe(name);
      expect(btn.title, selector).toBe(name);
      const symbol = btn.querySelector('span');
      expect(symbol?.getAttribute('aria-hidden'), selector).toBe('true');
      expect(btn.textContent!.trim()).toBe(symbol!.textContent!.trim());
    }
  });

  it('the strip buttons take their names from the strings', async () => {
    const { editor, strips } = await editorWithStrips('track-reordering');
    editor.trackControlStrings = {
      removeTrack: (n: string) => `Spur ${n} entfernen`,
      dragToReorder: (n: string) => `Spur ${n} ziehen`,
    };
    await editor.updateComplete;
    await settleStrips(strips);
    const root = strips[0].shadowRoot;
    expect(root.querySelector('.remove-btn').getAttribute('aria-label')).toBe(
      'Spur Kick entfernen'
    );
    expect(root.querySelector('.grip').title).toBe('Spur Kick ziehen');
  });

  it('pointerdown or focusin anywhere selects once through editor.selectedTrackId', async () => {
    const { editor, strips } = await editorWithStrips();
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    strips[1].shadowRoot
      .querySelector('.name')
      .dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    expect(editor.selectedTrackId).toBe(editor.tracks[1].trackId);
    control(inStrip(strips[0], 'daw-pan-slider')).dispatchEvent(
      new FocusEvent('focusin', { bubbles: true, composed: true })
    );
    expect(editor.selectedTrackId).toBe(editor.tracks[0].trackId);
    expect(seen).toEqual([editor.tracks[1].trackId, editor.tracks[0].trackId]);
  });

  it('no second select when already selected', async () => {
    const { editor, strips } = await editorWithStrips();
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    const down = () =>
      strips[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    down();
    down();
    strips[0].dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    expect(seen).toHaveLength(1);
  });

  it("the editor's exportparts and the strip's exportparts name every forwarded part", async () => {
    const { strips } = await editorWithStrips();
    const forwarded = [
      'volume-label',
      'volume-value',
      'volume-control',
      'pan-label',
      'pan-value',
      'pan-control',
      'mute-control',
      'solo-control',
    ];
    const pairs = (attr: string | null) =>
      (attr ?? '')
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
        .map((p) => p.split(':').map((s) => s.trim()));
    const editorParts = pairs(strips[0].getAttribute('exportparts'));
    expect(editorParts.map(([, to]) => to).sort()).toEqual(
      forwarded.map((p) => `track-controls-${p}`).sort()
    );
    expect(editorParts.map(([from]) => from).sort()).toEqual([...forwarded].sort());
    const fromStrip = [
      ...pairs(inStrip(strips[0], 'daw-volume-slider').getAttribute('exportparts')),
      ...pairs(inStrip(strips[0], 'daw-pan-slider').getAttribute('exportparts')),
      ...pairs(inStrip(strips[0], 'daw-mute-button').getAttribute('exportparts')),
      ...pairs(inStrip(strips[0], 'daw-solo-button').getAttribute('exportparts')),
    ];
    expect(fromStrip.map(([, to]) => to).sort()).toEqual([...forwarded].sort());
  });

  it('a new trackControlStrings object redraws every strip', async () => {
    const { editor, strips } = await editorWithStrips();
    editor.trackControlStrings = { volume: 'Lautstärke' };
    await settleStrips(strips);
    for (const strip of strips) {
      const label = inStrip(strip, 'daw-volume-slider').shadowRoot.querySelector('[part="label"]');
      expect(label.textContent).toBe('Lautstärke');
    }
  });

  it('the strip of a handed-in track that shares a page track id is enabled', async () => {
    const { editor } = await editorWithStrips();
    const { createArrangement } = await import('@waveform-playlist/engine');
    editor.arrangement = createArrangement({ tracks: editor.arrangement.getTracks() });
    await editor.updateComplete;
    const strips = [...editor.shadowRoot.querySelectorAll('daw-track-controls')] as Any[];
    await settleStrips(strips);
    expect(strips).toHaveLength(2);
    expect(control(inStrip(strips[0], 'daw-mute-button')).disabled).toBe(false);
    control(inStrip(strips[0], 'daw-mute-button')).click();
    expect(editor.tracks[0].muted).toBe(true);
  });

  it('no daw-track-control event is dispatched', async () => {
    const { editor, strips } = await editorWithStrips();
    const seen: Event[] = [];
    editor.addEventListener('daw-track-control', (e: Event) => seen.push(e));
    document.addEventListener('daw-track-control', (e: Event) => seen.push(e));
    control(inStrip(strips[0], 'daw-mute-button')).click();
    control(inStrip(strips[0], 'daw-solo-button')).click();
    const pan = control(inStrip(strips[0], 'daw-pan-slider'));
    pan.value = '0.3';
    pan.dispatchEvent(new Event('input', { bubbles: true, composed: true }));
    expect(seen).toHaveLength(0);
    expect(editor.tracks[0]).toMatchObject({ muted: true, soloed: true, pan: 0.3 });
  });

  it('the mute button is disabled while a take records onto the track', async () => {
    const { editor, strips } = await editorWithStrips();
    editor._arrangement.setTrackRecording(editor.tracks[0].trackId, true);
    await settleStrips(strips);
    const mute = control(inStrip(strips[0], 'daw-mute-button'));
    expect(mute.disabled).toBe(true);
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    editor._arrangement.setTrackRecording(editor.tracks[0].trackId, false);
    await settleStrips(strips);
    expect(mute.disabled).toBe(false);
  });

  it('displays volume percentage and pan as L/C/R', async () => {
    const { editor, strips } = await editorWithStrips();
    const id = editor.tracks[0].trackId;
    editor.updateTrack(id, { volume: 0.75, pan: -0.75 });
    await settleStrips(strips);
    const value = (tag: string) =>
      inStrip(strips[0], tag).shadowRoot.querySelector('[part="value"]').textContent;
    expect(value('daw-volume-slider')).toBe('75%');
    expect(value('daw-pan-slider')).toBe('L75');
  });

  it('dispatches daw-track-remove on remove click', async () => {
    const el = document.createElement('daw-track-controls') as Any;
    el.trackId = 'track-1';
    el.trackName = 'Kick';
    document.body.appendChild(el);
    await el.updateComplete;

    const events: CustomEvent[] = [];
    el.addEventListener('daw-track-remove', (e: CustomEvent) => events.push(e));

    el.shadowRoot.querySelector('.remove-btn').click();

    expect(events).toHaveLength(1);
    expect(events[0].detail).toEqual({ trackId: 'track-1' });
  });

  it('does not dispatch events without trackId', async () => {
    const el = document.createElement('daw-track-controls') as Any;
    document.body.appendChild(el);
    await el.updateComplete;

    const events: Event[] = [];
    el.addEventListener('daw-track-remove', (e: Event) => events.push(e));
    el.shadowRoot.querySelector('.remove-btn').click();

    expect(events).toHaveLength(0);
  });

  it('displays track name', async () => {
    const el = document.createElement('daw-track-controls') as Any;
    el.trackName = 'Kick';
    document.body.appendChild(el);
    await el.updateComplete;

    expect(el.shadowRoot.querySelector('.name').textContent).toBe('Kick');
  });

  it('displays "Untitled" when no track name', async () => {
    const el = document.createElement('daw-track-controls') as Any;
    document.body.appendChild(el);
    await el.updateComplete;

    expect(el.shadowRoot.querySelector('.name').textContent).toBe('Untitled');
  });

  it('displays the app word for no track name', async () => {
    const el = document.createElement('daw-track-controls') as Any;
    el.strings = { ...DEFAULT_TRACK_CONTROL_STRINGS, untitledTrack: 'Sans titre' };
    document.body.appendChild(el);
    await el.updateComplete;

    expect(el.shadowRoot.querySelector('.name').textContent).toBe('Sans titre');
  });

  describe('compact modes', () => {
    it('marks the slider rows with vol-row / pan-row classes', async () => {
      const el = document.createElement('daw-track-controls') as Any;
      document.body.appendChild(el);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('daw-volume-slider.vol-row')).not.toBeNull();
      expect(el.shadowRoot!.querySelector('daw-pan-slider.pan-row')).not.toBeNull();
    });

    it('declares size containment and container-query compact rules', () => {
      const ctor = customElements.get('daw-track-controls') as Any;
      const cssText = Array.isArray(ctor.styles)
        ? ctor.styles.map((s: Any) => s.cssText ?? String(s)).join('\n')
        : (ctor.styles.cssText ?? String(ctor.styles));
      expect(cssText).toMatch(/:host\s*\{[^}]*container-type:\s*size/);
      expect(cssText).toContain('@container (max-height: 76px)');
      expect(cssText).toContain('@container (max-height: 60px)');
    });

    it('lays the two sliders out on one subgrid and drops the capitals', () => {
      const ctor = customElements.get('daw-track-controls') as Any;
      const cssText = String(ctor.styles.cssText ?? ctor.styles);
      expect(cssText).toMatch(
        /grid-template-columns:\s*minmax\(50px,\s*max-content\)\s*minmax\(0,\s*1fr\)/
      );
      expect(cssText).toMatch(/grid-template-columns:\s*subgrid/);
      expect(cssText).not.toContain('uppercase');
    });
  });

  describe('reordering', () => {
    it('reorderable renders grip and move buttons; buttons dispatch daw-track-reorder', async () => {
      const el = document.createElement('daw-track-controls') as DawTrackControlsElement;
      el.trackId = 't1';
      el.reorderable = true;
      el.trackIndex = 1;
      el.trackCount = 3;
      document.body.appendChild(el);
      await el.updateComplete;
      const events: CustomEvent[] = [];
      el.addEventListener('daw-track-reorder', ((e: CustomEvent) => {
        events.push(e);
      }) as EventListener);
      const up = el.shadowRoot!.querySelector('.reorder-up') as HTMLButtonElement;
      const down = el.shadowRoot!.querySelector('.reorder-down') as HTMLButtonElement;
      up.click();
      down.click();
      expect(events.map((e) => e.detail)).toEqual([
        { trackId: 't1', fromIndex: 1, toIndex: 0 },
        { trackId: 't1', fromIndex: 1, toIndex: 2 },
      ]);
    });

    it('move up is disabled at index 0, move down at the last index', async () => {
      const el = document.createElement('daw-track-controls') as DawTrackControlsElement;
      el.trackId = 't1';
      el.reorderable = true;
      el.trackIndex = 0;
      el.trackCount = 3;
      document.body.appendChild(el);
      await el.updateComplete;

      let up = el.shadowRoot!.querySelector('.reorder-up') as HTMLButtonElement;
      let down = el.shadowRoot!.querySelector('.reorder-down') as HTMLButtonElement;
      expect(up.disabled).toBe(true);
      expect(down.disabled).toBe(false);

      el.trackIndex = 2;
      await el.updateComplete;
      up = el.shadowRoot!.querySelector('.reorder-up') as HTMLButtonElement;
      down = el.shadowRoot!.querySelector('.reorder-down') as HTMLButtonElement;
      expect(up.disabled).toBe(false);
      expect(down.disabled).toBe(true);
    });

    it('non-reorderable renders no grip/buttons', async () => {
      const el = document.createElement('daw-track-controls') as DawTrackControlsElement;
      el.trackId = 't1';
      document.body.appendChild(el);
      await el.updateComplete;

      expect(el.shadowRoot!.querySelector('.grip')).toBeNull();
      expect(el.shadowRoot!.querySelector('.reorder-up')).toBeNull();
      expect(el.shadowRoot!.querySelector('.reorder-down')).toBeNull();
    });
  });
});

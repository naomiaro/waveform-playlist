import { describe, it, expect, beforeAll, afterEach, beforeEach, vi } from 'vitest';
import { MIN_TARGET_SIZE, trackSliderMinHeights } from '@waveform-playlist/core';
import { makeFakeAdapter, mountEditor, tick } from './helpers/editor-harness';
import { addFakeTake } from './helpers/fake-take';
import { unavailable } from './helpers/unavailable';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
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

/** The eight elements a strip draws (the grip and the move buttons only while reorderable). */
const ELEMENTS = [
  'daw-track-grip',
  'daw-track-name',
  'daw-remove-track-button',
  'daw-mute-button',
  'daw-solo-button',
  'daw-move-track-button',
  'daw-volume-slider',
  'daw-pan-slider',
];

/** The three request events the strip dispatched until #484. */
const REMOVED_EVENTS = ['daw-track-remove', 'daw-track-reorder', 'daw-track-reorder-grab'];

async function editorWithStrips(
  attrs = '',
  html = TRACKS
): Promise<{ editor: Any; strips: Any[] }> {
  const editor: Any = await mountEditor({ adapter: makeFakeAdapter().adapter, html });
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
    for (const el of strip.shadowRoot.querySelectorAll(ELEMENTS.join(', '))) {
      await (el as Any).updateComplete;
    }
  }
}

const inStrip = (strip: Any, tag: string): Any => strip.shadowRoot.querySelector(tag);
const control = (el: Any): Any => el.shadowRoot.querySelector('[part="control"]');
const nameOf = (strip: Any): Any =>
  inStrip(strip, 'daw-track-name').shadowRoot.querySelector('span');
const moveButton = (strip: Any, direction: 'up' | 'down'): Any =>
  control(strip.shadowRoot.querySelector(`daw-move-track-button[direction="${direction}"]`));
const order = (editor: Any): string[] => editor.tracks.map((t: { name: string }) => t.name);
const stripOf = (editor: Any, name: string): Any =>
  [...editor.shadowRoot.querySelectorAll('daw-track-controls')].find(
    (s: Any) => s.trackId === editor.tracks.find((t: Any) => t.name === name).trackId
  );

/** Every event of the three removed types seen on the editor and the document. */
function watchRemovedEvents(editor: Any): Event[] {
  const seen: Event[] = [];
  for (const type of REMOVED_EVENTS) {
    editor.addEventListener(type, (e: Event) => seen.push(e));
    document.addEventListener(type, (e: Event) => seen.push(e));
  }
  return seen;
}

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
    expect(el.editor).toBeNull();
    expect(el.reorderable).toBe(false);
    // The strip keeps no copy of what its elements read from the editor (#484).
    for (const removed of ['trackName', 'trackIndex', 'trackCount', 'strings']) {
      expect(removed in el, removed).toBe(false);
    }
    // The strip draws no mix of its own any more.
    expect('volume' in el).toBe(false);
    expect('recording' in el).toBe(false);
  });

  it('renders the eight elements linked to its track, with no content', async () => {
    const { editor, strips } = await editorWithStrips('track-reordering');
    const kickId = editor.tracks[0].trackId;
    const tags = [...strips[0].shadowRoot.querySelectorAll('*')]
      .map((el: Element) => el.localName)
      .filter((tag: string) => tag.startsWith('daw-'));
    expect(tags).toEqual([...ELEMENTS.slice(0, 6), 'daw-move-track-button', ...ELEMENTS.slice(6)]);
    for (const el of strips[0].shadowRoot.querySelectorAll(ELEMENTS.join(', '))) {
      expect((el as Any).trackId, el.localName).toBe(kickId);
      expect((el as Any).editor, el.localName).toBe(editor);
      expect(el.textContent, el.localName).toBe('');
    }
    const moves = strips[0].shadowRoot.querySelectorAll('daw-move-track-button');
    expect([...moves].map((m: Any) => m.getAttribute('direction'))).toEqual(['up', 'down']);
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
      ['daw-remove-track-button', 'Remove track Kick'],
      ['daw-track-grip', 'Drag to reorder track Kick'],
      ['daw-move-track-button[direction="up"]', 'Move track up Kick'],
      ['daw-move-track-button[direction="down"]', 'Move track down Kick'],
    ];
    for (const [selector, name] of cases) {
      const btn = control(root.querySelector(selector)) as HTMLButtonElement;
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
    expect(control(inStrip(strips[0], 'daw-remove-track-button')).getAttribute('aria-label')).toBe(
      'Spur Kick entfernen'
    );
    expect(control(inStrip(strips[0], 'daw-track-grip')).title).toBe('Spur Kick ziehen');
  });

  it('a click or focusin anywhere selects once through editor.selectedTrackId', async () => {
    const { editor, strips } = await editorWithStrips();
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    nameOf(strips[1]).click();
    expect(editor.selectedTrackId).toBe(editor.tracks[1].trackId);
    control(inStrip(strips[0], 'daw-pan-slider')).dispatchEvent(
      new FocusEvent('focusin', { bubbles: true, composed: true })
    );
    expect(editor.selectedTrackId).toBe(editor.tracks[0].trackId);
    expect(seen).toEqual([editor.tracks[1].trackId, editor.tracks[0].trackId]);
  });

  it('a pointerdown selects nothing: the press can still be given up', async () => {
    const { editor, strips } = await editorWithStrips();
    control(inStrip(strips[1], 'daw-mute-button')).dispatchEvent(
      new PointerEvent('pointerdown', { bubbles: true, composed: true })
    );
    expect(editor.selectedTrackId).toBeNull();
  });

  // WebKit gives a pressed button no focus, so the click alone has to select,
  // also from a button that stops it on its way up.
  it('a click on an unavailable button selects, in the strip used alone too', async () => {
    const { editor, strips } = await editorWithStrips('track-reordering');
    const up = (strip: Any) => {
      const el = [...strip.shadowRoot.querySelectorAll('daw-move-track-button')].find(
        (button: Any) => button.direction === 'up'
      );
      return control(el);
    };
    expect(unavailable(up(strips[0]))).toBe(true);
    up(strips[0]).click();
    expect(editor.selectedTrackId).toBe(editor.tracks[0].trackId);

    const alone = document.createElement('daw-track-controls') as Any;
    alone.style.height = '128px';
    alone.trackId = editor.tracks[0].trackId;
    alone.editor = editor;
    alone.reorderable = true;
    document.body.appendChild(alone);
    await settleStrips([alone]);
    editor.selectedTrackId = null;
    expect(unavailable(up(alone))).toBe(true);
    up(alone).click();
    expect(editor.selectedTrackId).toBe(editor.tracks[0].trackId);
    // Focus and a slider's change too, with no editor row around the strip.
    const pan = control(inStrip(alone, 'daw-pan-slider'));
    for (const type of ['focusin', 'input']) {
      editor.selectedTrackId = null;
      pan.dispatchEvent(new Event(type, { bubbles: true, composed: true }));
      expect(editor.selectedTrackId, type).toBe(editor.tracks[0].trackId);
    }
    alone.remove();
  });

  it('a click on Remove selects its track, then removes it: nothing is selected', async () => {
    const { editor, strips } = await editorWithStrips();
    const [kick, snare] = editor.tracks.map((t: Any) => t.trackId);
    editor.selectedTrackId = kick;
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    control(inStrip(strips[1], 'daw-remove-track-button')).click();
    await vi.waitFor(() => expect(editor.tracks).toHaveLength(1));
    expect(seen).toEqual([snare]);
    expect(editor.selectedTrackId).toBeNull();
  });

  it('no second select when already selected', async () => {
    const { editor, strips } = await editorWithStrips();
    const seen: string[] = [];
    editor.addEventListener('daw-track-select', (e: CustomEvent) => seen.push(e.detail.trackId));
    strips[0].click();
    strips[0].click();
    strips[0].dispatchEvent(new FocusEvent('focusin', { bubbles: true, composed: true }));
    expect(seen).toHaveLength(1);
  });

  it("the editor's exportparts and the strip's exportparts name every forwarded part", async () => {
    const { strips } = await editorWithStrips('track-reordering');
    const forwarded = [
      'volume-label',
      'volume-value',
      'volume-control',
      'pan-label',
      'pan-value',
      'pan-control',
      'mute-control',
      'solo-control',
      'name',
      'remove-control',
      'grip-control',
      'move-up-control',
      'move-down-control',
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
    const fromStrip = [...strips[0].shadowRoot.querySelectorAll(ELEMENTS.join(', '))].flatMap(
      (el: Element) => pairs(el.getAttribute('exportparts'))
    );
    // `name` is forwarded under its own name (`exportparts="name"`).
    expect(fromStrip.map(([from, to]) => to ?? from).sort()).toEqual([...forwarded].sort());
    // Each forwarded name is a part the element has.
    for (const el of strips[0].shadowRoot.querySelectorAll(ELEMENTS.join(', '))) {
      for (const [from] of pairs(el.getAttribute('exportparts'))) {
        expect((el as Any).shadowRoot.querySelector(`[part~="${from}"]`), from).not.toBeNull();
      }
    }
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

  it('the strip of a track of a copy with new ids handed in is enabled', async () => {
    const { editor } = await editorWithStrips();
    const { createArrangement } = await import('@waveform-playlist/engine');
    editor.arrangement = createArrangement({
      tracks: editor.arrangement.getTracks().map((t: Any) => ({
        ...t,
        id: crypto.randomUUID(),
        clips: t.clips.map((c: Any) => ({ ...c, id: crypto.randomUUID() })),
      })),
    });
    await editor.updateComplete;
    const strips = [...editor.shadowRoot.querySelectorAll('daw-track-controls')] as Any[];
    await settleStrips(strips);
    expect(strips).toHaveLength(2);
    expect(nameOf(strips[0]).textContent).toBe('Kick');
    expect(unavailable(control(inStrip(strips[0], 'daw-remove-track-button')))).toBe(false);
    expect(unavailable(control(inStrip(strips[0], 'daw-mute-button')))).toBe(false);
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
    const take = addFakeTake(editor._arrangement, editor.tracks[0].trackId);
    await settleStrips(strips);
    const mute = control(inStrip(strips[0], 'daw-mute-button'));
    expect(unavailable(mute)).toBe(true);
    expect(mute.getAttribute('aria-pressed')).toBe('true');
    take.end();
    await settleStrips(strips);
    expect(unavailable(mute)).toBe(false);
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

  it('the remove button removes its track; no daw-track-remove is dispatched', async () => {
    const { editor, strips } = await editorWithStrips();
    const seen = watchRemovedEvents(editor);
    control(inStrip(strips[0], 'daw-remove-track-button')).click();
    // removeTrack() removes the <daw-track>; the editor's MutationObserver removes the track.
    await vi.waitFor(() => expect(order(editor)).toEqual(['Snare']));
    expect(editor.querySelector('#kick')).toBeNull();
    expect(seen).toHaveLength(0);
  });

  it('unlinked (no trackId), the strip draws no name and its buttons do nothing', async () => {
    const el = document.createElement('daw-track-controls') as Any;
    el.style.height = '128px';
    el.reorderable = true;
    document.body.appendChild(el);
    await settleStrips([el]);
    const seen = watchRemovedEvents(el);
    expect(nameOf(el).textContent).toBe('');
    for (const tag of ['daw-remove-track-button', 'daw-move-track-button', 'daw-track-grip']) {
      const btn = control(inStrip(el, tag));
      expect(unavailable(btn), tag).toBe(true);
      btn.click();
      btn.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, composed: true }));
    }
    expect(seen).toHaveLength(0);
  });

  it('displays track name', async () => {
    const { strips } = await editorWithStrips();
    expect(nameOf(strips[0]).textContent).toBe('Kick');
    expect(nameOf(strips[1]).textContent).toBe('Snare');
  });

  it('displays "Untitled" when no track name', async () => {
    const { strips } = await editorWithStrips(
      '',
      '<daw-track id="nameless" kind="midi"></daw-track>' +
        '<daw-track id="snare" name="Snare" kind="midi"></daw-track>'
    );
    expect(nameOf(strips[0]).textContent).toBe('Untitled');
  });

  it('displays the app word for no track name', async () => {
    const { editor, strips } = await editorWithStrips(
      '',
      '<daw-track id="nameless" kind="midi"></daw-track>' +
        '<daw-track id="snare" name="Snare" kind="midi"></daw-track>'
    );
    editor.trackControlStrings = { untitledTrack: 'Sans titre' };
    await settleStrips(strips);
    expect(nameOf(strips[0]).textContent).toBe('Sans titre');
  });

  it('a rename redraws the name', async () => {
    const { editor, strips } = await editorWithStrips();
    editor.updateTrack(editor.tracks[0].trackId, { name: 'Kick 2' });
    await settleStrips(strips);
    expect(nameOf(strips[0]).textContent).toBe('Kick 2');
  });

  describe('compact modes', () => {
    it('marks the slider rows with vol-row / pan-row classes', async () => {
      const el = document.createElement('daw-track-controls') as Any;
      document.body.appendChild(el);
      await el.updateComplete;
      expect(el.shadowRoot!.querySelector('daw-volume-slider.vol-row')).not.toBeNull();
      expect(el.shadowRoot!.querySelector('daw-pan-slider.pan-row')).not.toBeNull();
    });

    describe('a slider is held from the press to the release', () => {
      const SLIDERS = [
        ['daw-volume-slider', 'volume'],
        ['daw-pan-slider', 'pan'],
      ] as const;
      /** Pointer 1 is the primary one, as the first finger or the mouse is. */
      const send = (
        type: string,
        target: EventTarget,
        pointerId = 1,
        isPrimary = pointerId === 1
      ) =>
        target.dispatchEvent(
          Object.assign(new Event(type, { bubbles: true, composed: true }), {
            pointerId,
            isPrimary,
          })
        );
      const mountStrip = async () => {
        const el = document.createElement('daw-track-controls') as Any;
        document.body.appendChild(el);
        await el.updateComplete;
        return el;
      };
      const held = async (el: Any): Promise<string[]> => {
        await el.updateComplete;
        return SLIDERS.filter(([tag]) => inStrip(el, tag).classList.contains('held')).map(
          ([, name]) => name
        );
      };

      it.each(SLIDERS)('%s, until the pointer ends anywhere on the page', async (tag, name) => {
        const el = await mountStrip();
        for (const end of ['pointerup', 'pointercancel']) {
          expect(await held(el)).toEqual([]);
          send('pointerdown', inStrip(el, tag));
          expect(await held(el)).toEqual([name]);
          send(end, document.body);
          expect(await held(el)).toEqual([]);
        }
      });

      it('a second finger ends no hold of the first', async () => {
        const el = await mountStrip();
        send('pointerdown', inStrip(el, 'daw-pan-slider'), 1);
        send('pointerdown', inStrip(el, 'daw-volume-slider'), 2);
        expect(await held(el)).toEqual(['volume', 'pan']);
        send('pointerup', document.body, 2);
        expect(await held(el)).toEqual(['pan']);
        send('pointerup', document.body, 1);
        expect(await held(el)).toEqual([]);
      });

      it('a release the page stops ends the hold', async () => {
        const el = await mountStrip();
        const stop = (event: Event) => event.stopPropagation();
        for (const end of ['pointerup', 'pointercancel']) {
          document.body.addEventListener(end, stop, { once: true });
          send('pointerdown', inStrip(el, 'daw-pan-slider'));
          expect(await held(el)).toEqual(['pan']);
          send(end, document.body);
          expect(await held(el)).toEqual([]);
        }
      });

      it.each([
        ['daw-volume-slider', ['volume']],
        ['daw-mute-button', []],
      ])('a press whose release never came ends at the next one, on %s', async (tag, expected) => {
        const el = await mountStrip();
        send('pointerdown', inStrip(el, 'daw-pan-slider'), 1);
        expect(await held(el)).toEqual(['pan']);
        // A finger gets a new id with each press, so the first is never released.
        send('pointerdown', inStrip(el, tag), 3, true);
        expect(await held(el)).toEqual(expected);
      });

      it('a strip moved into another document follows the releases there, not here', async () => {
        const el = await mountStrip();
        const other = document.implementation.createHTMLDocument();
        // Browsers change `ownerDocument`, then disconnect, then connect again;
        // happy-dom disconnects first and does not connect again.
        Object.defineProperty(el, 'ownerDocument', { value: other });
        el.remove();
        document.body.appendChild(el);
        for (const end of ['pointerup', 'pointercancel']) {
          send('pointerdown', inStrip(el, 'daw-pan-slider'));
          send(end, document.body);
          expect(await held(el)).toEqual(['pan']);
          send(end, other.body);
          expect(await held(el)).toEqual([]);
        }
      });

      it('a press with no slider held, and its release, draw nothing', async () => {
        const el = await mountStrip();
        send('pointerdown', inStrip(el, 'daw-mute-button'));
        send('pointerup', document.body);
        expect(el.isUpdatePending).toBe(false);
      });

      it('a strip taken out of the page holds nothing and listens to nothing', async () => {
        const added = vi.spyOn(document, 'addEventListener');
        const removed = vi.spyOn(document, 'removeEventListener');
        const ends = (spy: Any) =>
          spy.mock.calls.filter(([type]: [string]) => /^pointer(up|cancel)$/.test(type));
        const el = await mountStrip();
        send('pointerdown', inStrip(el, 'daw-pan-slider'));
        expect(await held(el)).toEqual(['pan']);
        el.remove();
        expect(ends(added)).toHaveLength(2);
        expect(ends(removed)).toEqual(ends(added));
        document.body.appendChild(el);
        expect(await held(el)).toEqual([]);
      });

      it('the compact rules leave out a held slider and one with the focus', () => {
        const cssText = String((customElements.get('daw-track-controls') as Any).styles.cssText);
        for (const row of ['vol-row', 'pan-row']) {
          expect(cssText).toContain(`.${row}:not(:focus-within, .held)`);
        }
      });
    });

    it('declares size containment and container-query compact rules', () => {
      const ctor = customElements.get('daw-track-controls') as Any;
      const cssText = Array.isArray(ctor.styles)
        ? ctor.styles.map((s: Any) => s.cssText ?? String(s)).join('\n')
        : (ctor.styles.cssText ?? String(ctor.styles));
      expect(cssText).toMatch(/:host\s*\{[^}]*container-type:\s*size/);
      // Core's rule, with the two rows of the name and the buttons; less the
      // row's 1px line, and half a pixel for the rounding of a zoomed browser.
      const { pan, volume } = trackSliderMinHeights(2 * MIN_TARGET_SIZE);
      expect(cssText).toContain(`@container (height < ${pan - 1.5}px)`);
      expect(cssText).toContain(`@container (height < ${volume - 1.5}px)`);
    });

    it('lays the two sliders out on one subgrid and drops the capitals', () => {
      const ctor = customElements.get('daw-track-controls') as Any;
      const cssText = String(ctor.styles.cssText ?? ctor.styles);
      expect(cssText).toMatch(
        /grid-template-columns:\s*minmax\(50px,\s*max-content\)\s*minmax\(24px,\s*1fr\)/
      );
      expect(cssText).toMatch(/grid-template-columns:\s*subgrid/);
      expect(cssText).not.toContain('uppercase');
    });
  });

  describe('reordering', () => {
    it('reorderable renders grip and move buttons; the move buttons change the order', async () => {
      const { editor } = await editorWithStrips('track-reordering');
      const seen = watchRemovedEvents(editor);
      moveButton(stripOf(editor, 'Kick'), 'down').click();
      expect(order(editor)).toEqual(['Snare', 'Kick']);
      await settleStrips([...editor.shadowRoot.querySelectorAll('daw-track-controls')]);
      moveButton(stripOf(editor, 'Kick'), 'up').click();
      expect(order(editor)).toEqual(['Kick', 'Snare']);
      expect(seen).toHaveLength(0);
    });

    it('move up is disabled at index 0, move down at the last index', async () => {
      const { editor, strips } = await editorWithStrips('track-reordering');
      expect(unavailable(moveButton(strips[0], 'up'))).toBe(true);
      expect(unavailable(moveButton(strips[0], 'down'))).toBe(false);
      expect(unavailable(moveButton(strips[1], 'up'))).toBe(false);
      expect(unavailable(moveButton(strips[1], 'down'))).toBe(true);

      editor.reorderTrack(editor.tracks[0].trackId, 1);
      await settleStrips(strips);
      const kick = stripOf(editor, 'Kick');
      expect(unavailable(moveButton(kick, 'up'))).toBe(false);
      expect(unavailable(moveButton(kick, 'down'))).toBe(true);
    });

    it("the grip's pointerdown begins the editor's reorder drag of its track", async () => {
      const { editor, strips } = await editorWithStrips('track-reordering');
      const seen = watchRemovedEvents(editor);
      const begin = vi.spyOn(editor, '_beginTrackReorder');
      const grip = inStrip(strips[1], 'daw-track-grip');
      const e = new PointerEvent('pointerdown', {
        pointerId: 1,
        clientY: 10,
        bubbles: true,
        composed: true,
        cancelable: true,
      });
      control(grip).dispatchEvent(e);
      expect(begin).toHaveBeenCalledTimes(1);
      expect(begin).toHaveBeenCalledWith(editor.tracks[1].trackId, e, grip);
      expect(e.defaultPrevented).toBe(true);
      expect(seen).toHaveLength(0);
    });

    it('no daw-track-remove, daw-track-reorder or daw-track-reorder-grab on any click', async () => {
      const { editor, strips } = await editorWithStrips('track-reordering');
      const seen = watchRemovedEvents(editor);
      for (const btn of strips[1].shadowRoot.querySelectorAll(ELEMENTS.join(', '))) {
        const inner = control(btn);
        if (!inner || inner.localName !== 'button') continue;
        inner.dispatchEvent(
          new PointerEvent('pointerdown', { bubbles: true, composed: true, cancelable: true })
        );
        inner.click();
      }
      expect(seen).toHaveLength(0);
    });

    it('non-reorderable renders no grip/buttons', async () => {
      const { strips } = await editorWithStrips();
      expect(inStrip(strips[0], 'daw-track-grip')).toBeNull();
      expect(inStrip(strips[0], 'daw-move-track-button')).toBeNull();
      expect(inStrip(strips[0], 'daw-track-name')).not.toBeNull();
      expect(inStrip(strips[0], 'daw-remove-track-button')).not.toBeNull();
    });

    it('turning track-reordering on and off draws and drops the grip and move buttons', async () => {
      const { editor, strips } = await editorWithStrips();
      editor.setAttribute('track-reordering', '');
      await editor.updateComplete;
      await settleStrips(strips);
      expect(inStrip(strips[0], 'daw-track-grip')).not.toBeNull();
      expect(strips[0].shadowRoot.querySelectorAll('daw-move-track-button')).toHaveLength(2);
      editor.removeAttribute('track-reordering');
      await editor.updateComplete;
      await settleStrips(strips);
      expect(inStrip(strips[0], 'daw-track-grip')).toBeNull();
      expect(inStrip(strips[0], 'daw-move-track-button')).toBeNull();
    });
  });
});

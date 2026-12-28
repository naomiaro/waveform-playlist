import { describe, it, expect, beforeAll, vi, beforeEach, afterEach } from 'vitest';
import '../index'; // registers all elements
import type { DawEditorElement } from '../elements/daw-editor';
import type { DawAnnotationTrackElement } from '../elements/daw-annotation-track';

beforeAll(async () => {
  await import('../elements/daw-editor');
  await import('../elements/daw-track');
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-midi-clip');
  await import('../elements/daw-piano-roll');
  await import('../elements/daw-ruler');
  await import('../elements/daw-grid');
});

beforeEach(() => {
  vi.stubGlobal('devicePixelRatio', 1);
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('no fetch in layout tests')));
  // happy-dom canvas getContext returns null — ruler/grid/piano-roll drawing needs a mock.
  const mockCtx = {
    clearRect: vi.fn(),
    resetTransform: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    clip: vi.fn(),
    rect: vi.fn(),
    scale: vi.fn(),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    setLineDash: vi.fn(),
    stroke: vi.fn(),
    fill: vi.fn(),
    fillText: vi.fn(),
    roundRect: vi.fn(),
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    font: '',
    textBaseline: '',
    globalAlpha: 1,
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(
    mockCtx as unknown as CanvasRenderingContext2D
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeMockAdapter() {
  const ctx = {
    sampleRate: 48000,
    state: 'suspended' as AudioContextState,
    destination: {} as AudioDestinationNode,
    resume: vi.fn().mockResolvedValue(undefined),
    decodeAudioData: vi.fn(),
    close: vi.fn().mockResolvedValue(undefined),
  };
  return {
    audioContext: ctx as unknown as AudioContext,
    ppqn: 960,
    setTracks: vi.fn(),
    updateTrack: vi.fn(),
    setMusicalTime: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    stop: vi.fn(),
    seek: vi.fn(),
    getCurrentTime: vi.fn().mockReturnValue(0),
    init: vi.fn().mockResolvedValue(undefined),
    dispose: vi.fn(),
    isPlaying: vi.fn().mockReturnValue(false),
  };
}

const NOTES = [{ midi: 60, name: 'C4', startBeat: 0, durationBeats: 1, velocity: 0.8 }];

async function makeEditor(trackCount = 1, attrs: Record<string, string> = {}) {
  const editor = document.createElement('daw-editor') as DawEditorElement;
  editor.adapter = makeMockAdapter() as unknown as DawEditorElement['adapter'];
  for (const [k, v] of Object.entries(attrs)) editor.setAttribute(k, v);
  document.body.appendChild(editor);
  for (let i = 0; i < trackCount; i++) {
    await editor.addTrack({ name: `T${i}`, midi: { notes: NOTES } });
  }
  await editor.updateComplete;
  return editor;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

const ONE_BOX = '<daw-annotation start="0" end="1">x</daw-annotation>';

async function addAnnotationTracks(
  editor: DawEditorElement,
  attrs: string[]
): Promise<DawAnnotationTrackElement[]> {
  editor.innerHTML += attrs
    .map((a) => `<daw-annotation-track ${a}>${ONE_BOX}</daw-annotation-track>`)
    .join('');
  await flush();
  await editor.updateComplete;
  return Array.from(editor.querySelectorAll<DawAnnotationTrackElement>('daw-annotation-track'));
}

/** Wait for a track's own update, then the editor render it asks for. */
async function settle(editor: DawEditorElement, track: DawAnnotationTrackElement): Promise<void> {
  await track.updateComplete;
  await editor.updateComplete;
}

function lanes(editor: DawEditorElement): HTMLElement[] {
  return Array.from(editor.shadowRoot!.querySelectorAll('.annotation-lane'));
}

function spacers(editor: DawEditorElement): HTMLElement[] {
  return Array.from(editor.shadowRoot!.querySelectorAll('.annotation-lane-spacer'));
}

/**
 * `parent.moveBefore(track, next)` (happy-dom has none): the same records for
 * an observer, and `connectedMoveCallback` in place of the connect, whose mark
 * is taken back. The real one: e2e/dawcore-annotation-lane-move.spec.ts.
 */
function moveBefore(parent: HTMLElement, track: HTMLElement, next: Node | null): void {
  const el = track as any;
  const { _isConnectedAnew } = el;
  parent.insertBefore(track, next);
  Object.assign(el, { _isConnectedAnew });
  el.connectedMoveCallback();
}

describe('<daw-annotation-track height>', () => {
  it('draws the lane and its controls-column spacer at the declared height', async () => {
    const editor = await makeEditor();
    await addAnnotationTracks(editor, ['height="48"']);
    expect(lanes(editor)[0].style.height).toBe('48px');
    expect(spacers(editor)[0].style.height).toBe('48px');
    editor.remove();
  });

  it('draws 32 px without the attribute, and writes no height attribute', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['']);
    expect(track.height).toBe(32);
    expect(track.hasAttribute('height')).toBe(false);
    expect(lanes(editor)[0].style.height).toBe('32px');
    expect(spacers(editor)[0].style.height).toBe('32px');
    editor.remove();
  });

  it('gives each lane its own height', async () => {
    const editor = await makeEditor();
    await addAnnotationTracks(editor, ['height="20"', '', 'height="60"']);
    expect(lanes(editor).map((l) => l.style.height)).toEqual(['20px', '32px', '60px']);
    expect(spacers(editor).map((s) => s.style.height)).toEqual(['20px', '32px', '60px']);
    editor.remove();
  });

  it('keeps lane and spacer order in DOM order after reordering annotation tracks (#979)', async () => {
    const editor = await makeEditor();
    const [first, second] = await addAnnotationTracks(editor, ['height="20"', 'height="60"']);
    expect(lanes(editor).map((l) => l.style.height)).toEqual(['20px', '60px']);
    expect(spacers(editor).map((s) => s.style.height)).toEqual(['20px', '60px']);

    // Reorder DOM: move the 60px track before the 20px track.
    editor.insertBefore(second, first);
    await flush();
    await flush();
    await editor.updateComplete;

    expect(lanes(editor).map((l) => l.style.height)).toEqual(['60px', '20px']);
    expect(spacers(editor).map((s) => s.style.height)).toEqual(['60px', '20px']);
    editor.remove();
  });

  it('keeps the lane of a track moved with moveBefore(), and makes a new one at insertBefore()', async () => {
    const editor = await makeEditor();
    const [first, second] = await addAnnotationTracks(editor, ['height="20"', 'height="60"']);
    const lane = lanes(editor)[0];
    const draw = async () => {
      await flush();
      await flush();
      await editor.updateComplete;
      return lanes(editor).map((l) => l.style.height);
    };
    moveBefore(editor, first, null);
    expect(await draw()).toEqual(['60px', '20px']);
    expect(lanes(editor)[1]).toBe(lane);
    // Out and back in one task, a moveBefore() after it or not.
    editor.insertBefore(first, second);
    moveBefore(editor, first, null);
    expect(await draw()).toEqual(['60px', '20px']);
    expect(lanes(editor)[1]).not.toBe(lane);
    editor.remove();
  });

  it('draws the new order of tracks in a page element of the editor', async () => {
    const editor = await makeEditor();
    const [first, second] = await addAnnotationTracks(editor, ['height="20"', 'height="60"']);
    const wrapper = document.createElement('div');
    editor.append(wrapper);
    wrapper.append(first, second);
    await flush();
    await flush();
    await editor.updateComplete;
    moveBefore(wrapper, second, first);
    await flush();
    await flush();
    await editor.updateComplete;
    expect(lanes(editor).map((l) => l.style.height)).toEqual(['60px', '20px']);
    editor.remove();
  });

  it('draws the lanes in DOM order after several moves in one task', async () => {
    const editor = await makeEditor();
    const [a, b, c] = await addAnnotationTracks(editor, [
      'height="20"',
      'height="40"',
      'height="60"',
    ]);
    editor.insertBefore(c, a);
    editor.insertBefore(b, a);
    await flush();
    await flush();
    await editor.updateComplete;
    expect(lanes(editor).map((l) => l.style.height)).toEqual(['60px', '40px', '20px']);
    expect(spacers(editor).map((s) => s.style.height)).toEqual(['60px', '40px', '20px']);
    editor.remove();
  });

  it('draws the lanes in DOM order when a listener of a new track moves another', async () => {
    const editor = await makeEditor();
    const [, moved] = await addAnnotationTracks(editor, [
      'height="20"',
      'height="40"',
      'height="60"',
    ]);
    const added = document.createElement('daw-annotation-track');
    added.setAttribute('height', '80');
    added.addEventListener('daw-annotation-track-connected', () => editor.append(moved), {
      once: true,
    });
    editor.append(added);
    await flush();
    await flush();
    await editor.updateComplete;
    expect(lanes(editor).map((l) => l.style.height)).toEqual(['20px', '60px', '80px', '40px']);
    editor.remove();
  });

  it('offsets the beats grid by the sum of the lane heights', async () => {
    const editor = await makeEditor(1, { 'scale-mode': 'beats', grid: '' });
    await addAnnotationTracks(editor, ['height="20"', '', 'height="60"']);
    const grid = editor.shadowRoot!.querySelector('daw-grid') as HTMLElement;
    expect(grid.style.top).toBe(20 + 32 + 60 + 'px');
    editor.remove();
  });

  it('counts an invalid lane as 32 in the beats-grid offset', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor(1, { 'scale-mode': 'beats', grid: '' });
    await addAnnotationTracks(editor, ['height="20"', 'height="abc"']);
    const grid = editor.shadowRoot!.querySelector('daw-grid') as HTMLElement;
    expect(grid.style.top).toBe(20 + 32 + 'px');
    editor.remove();
  });

  it('follows a height attribute changed after the track connected', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['']);
    track.setAttribute('height', '50');
    await settle(editor, track);
    expect(lanes(editor)[0].style.height).toBe('50px');
    expect(spacers(editor)[0].style.height).toBe('50px');
    editor.remove();
  });

  it('follows a height property set: the lane redraws and the attribute is written, as canvas.height does', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['']);
    track.height = 44;
    await settle(editor, track);
    expect(track.getAttribute('height')).toBe('44');
    expect(lanes(editor)[0].style.height).toBe('44px');
    editor.remove();
  });

  it('goes back to 32 when the attribute is removed', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['height="50"']);
    track.removeAttribute('height');
    await settle(editor, track);
    expect(track.height).toBe(32);
    // A set from the attribute is never reflected back: it stays removed.
    expect(track.hasAttribute('height')).toBe(false);
    expect(lanes(editor)[0].style.height).toBe('32px');
    editor.remove();
  });

  it.each(['0', '-5', 'abc', '', 'Infinity', '0x20'])(
    'draws 32 px and warns for height="%s"',
    async (value) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await makeEditor();
      await addAnnotationTracks(editor, [`height="${value}"`]);
      expect(lanes(editor)[0].style.height).toBe('32px');
      expect(spacers(editor)[0].style.height).toBe('32px');
      const heightWarnings = warn.mock.calls.filter((c) => String(c[0]).includes('height'));
      expect(heightWarnings).toHaveLength(1);
      expect(String(heightWarnings[0][0])).toContain('32');
      expect(String(heightWarnings[0][0])).toContain(
        'not a whole number of pixels from 1 to 2147483647'
      );
      // The value as the page wrote it, not the parsed NaN or 0.
      expect(String(heightWarnings[0][0])).toContain(`height "${value}"`);
      editor.remove();
    }
  );

  it.each(['abc', '0', '-5', '', '0x20'])(
    'reports the drawn height for height="%s", as canvas.height does, and keeps the text',
    async (value) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await makeEditor();
      const [track] = await addAnnotationTracks(editor, [`height="${value}"`]);
      expect(track.height).toBe(32);
      expect(track.getAttribute('height')).toBe(value);
      editor.remove();
    }
  );

  it('an invalid property set reports and draws 32, and writes the drawn value', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['height="60"']);
    track.height = NaN;
    await settle(editor, track);
    expect(track.height).toBe(32);
    expect(track.getAttribute('height')).toBe('32');
    expect(lanes(editor)[0].style.height).toBe('32px');
    editor.remove();
  });

  it('every property set writes the drawn value, as canvas.height does', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor();
    const [first, second, third] = await addAnnotationTracks(editor, [
      'height="abc"',
      'height="40px"',
      '',
    ]);
    first.height = 0; // 32 drawn before and after
    second.height = 40; // 40 drawn before and after
    third.height = NaN; // no attribute; 32 drawn before and after
    await settle(editor, third);
    expect(first.getAttribute('height')).toBe('32');
    expect(second.getAttribute('height')).toBe('40');
    expect(third.getAttribute('height')).toBe('32');
    editor.remove();
  });

  it.each(['2147483648', '99999999999', '9'.repeat(400)])(
    'above 2147483647 draws 32 and warns, as canvas falls back to its default (%s)',
    async (text) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await makeEditor();
      const [track] = await addAnnotationTracks(editor, [`height="${text}"`]);
      expect(track.height).toBe(32);
      expect(lanes(editor)[0].style.height).toBe('32px');
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('height'))).toHaveLength(1);
      editor.remove();
    }
  );

  it('the largest height is 2147483647, and a huge number set from JavaScript draws and writes 32', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['height="2147483647"']);
    expect(track.height).toBe(2147483647);
    track.height = 1e300;
    await settle(editor, track);
    expect(track.height).toBe(32);
    expect(track.getAttribute('height')).toBe('32');
    editor.remove();
  });

  it('setting null draws 32 and writes height="32"', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['height="60"']);
    (track as unknown as { height: number | null }).height = null;
    await settle(editor, track);
    expect(track.height).toBe(32);
    expect(track.getAttribute('height')).toBe('32');
    editor.remove();
  });

  it('null or undefined goes back to 32 without a warning, as removing the attribute does', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['height="60"']);
    (track as unknown as { height: number | null }).height = null;
    await settle(editor, track);
    expect(track.height).toBe(32);
    expect(lanes(editor)[0].style.height).toBe('32px');
    (track as unknown as { height: number | undefined }).height = undefined;
    await settle(editor, track);
    expect(track.height).toBe(32);
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('height'))).toHaveLength(0);
    editor.remove();
  });

  it('warns once per element, however many invalid values it is given', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor();
    const [first, second] = await addAnnotationTracks(editor, ['height="0"', 'height="-1"']);
    first.setAttribute('height', 'abc');
    await settle(editor, first);
    first.height = NaN;
    await settle(editor, first);
    second.setAttribute('height', 'x');
    await settle(editor, second);
    const heightWarnings = warn.mock.calls.filter((c) => String(c[0]).includes('height'));
    expect(heightWarnings).toHaveLength(2);
    editor.remove();
  });

  it('does not warn for a valid height', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const editor = await makeEditor();
    await addAnnotationTracks(editor, ['height="40"']);
    expect(lanes(editor)[0].style.height).toBe('40px');
    expect(warn.mock.calls.filter((c) => String(c[0]).includes('height'))).toHaveLength(0);
    editor.remove();
  });

  // HTML's rules for parsing integers, as <canvas height> reads its attribute
  // (each row checked against canvas.height in Chromium): leading whitespace,
  // an optional sign, then the leading digits, as whole pixels.
  const READINGS: [string, number][] = [
    ['40px', 40],
    ['12.5', 12],
    ['1e2', 1],
    [' +40', 40],
    ['40 ', 40],
  ];
  it.each(READINGS)(
    'reads height="%s" as %i px, as canvas does, without a warning',
    async (text, px) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const editor = await makeEditor();
      const [track] = await addAnnotationTracks(editor, [`height="${text}"`]);
      expect(track.height).toBe(px);
      expect(lanes(editor)[0].style.height).toBe(px + 'px');
      expect(warn.mock.calls.filter((c) => String(c[0]).includes('height'))).toHaveLength(0);
      editor.remove();
    }
  );

  it('a number set from JavaScript is cut to whole pixels; a string is read as the attribute is', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['']);
    track.height = 12.9;
    await settle(editor, track);
    expect(track.height).toBe(12);
    expect(lanes(editor)[0].style.height).toBe('12px');
    (track as unknown as { height: string }).height = '40px';
    await settle(editor, track);
    expect(track.height).toBe(40);
    expect(lanes(editor)[0].style.height).toBe('40px');
    editor.remove();
  });
});

describe('<daw-annotation-track> attributes changed after it connected reach the editor', () => {
  it('name: the controls-column spacer shows the new name', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['name="A"']);
    track.setAttribute('name', 'B');
    await settle(editor, track);
    expect(editor.shadowRoot!.querySelector('.annotation-lane-name')!.textContent).toBe('B');
    editor.remove();
  });

  it('box-label: the box drops its text for "none"', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['']);
    expect(editor.shadowRoot!.querySelector('.annotation-box-text')!.textContent).toBe('x');
    track.setAttribute('box-label', 'none');
    await settle(editor, track);
    expect(editor.shadowRoot!.querySelector('.annotation-box-text')!.textContent).toBe('');
    editor.remove();
  });

  it('editable: the box gets its edge handles, and loses them again', async () => {
    const editor = await makeEditor();
    const [track] = await addAnnotationTracks(editor, ['']);
    expect(editor.shadowRoot!.querySelectorAll('.annotation-boundary')).toHaveLength(0);
    track.editable = true;
    await settle(editor, track);
    expect(editor.shadowRoot!.querySelectorAll('.annotation-boundary')).toHaveLength(2);
    track.removeAttribute('editable');
    await settle(editor, track);
    expect(editor.shadowRoot!.querySelectorAll('.annotation-boundary')).toHaveLength(0);
    editor.remove();
  });
});

describe('the empty beats grid (#1054)', () => {
  let resized: (() => void) | null = null;

  class FakeResizeObserver {
    constructor(callback: () => void) {
      resized = callback;
    }
    observe() {}
    disconnect() {}
  }

  function setAreaHeight(editor: DawEditorElement, height: number): void {
    const area = editor.shadowRoot!.querySelector('.scroll-area')!;
    Object.defineProperty(area, 'clientHeight', { configurable: true, value: height });
  }

  const gridHeight = (editor: DawEditorElement) =>
    (editor.shadowRoot!.querySelector('daw-grid') as HTMLElement & { height: number }).height;

  it('is sized from the height the resize observer reported, not from a layout read at render', async () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const editor = await makeEditor(0, { 'scale-mode': 'beats', grid: '' });
    const [track] = await addAnnotationTracks(editor, ['']);
    // The viewport controller attaches to the scroll area on the next frame.
    await new Promise((resolve) => requestAnimationFrame(resolve));
    setAreaHeight(editor, 200);
    resized!();
    await editor.updateComplete;
    expect(gridHeight(editor)).toBe(200 - 32);

    // The area has a new height in layout and the observer has not reported it
    // yet (it reports once per frame): a render in between draws from the
    // reported height, so the report that follows finds a real change.
    setAreaHeight(editor, 300);
    track.setAttribute('height', '40');
    await settle(editor, track);
    expect(gridHeight(editor)).toBe(200 - 40);

    resized!();
    await editor.updateComplete;
    expect(gridHeight(editor)).toBe(300 - 40);
    editor.remove();
  });

  it('reads the area itself until the controller has measured it', async () => {
    // The controller attaches and measures on the next frame: hold that frame back.
    vi.stubGlobal('requestAnimationFrame', vi.fn());
    const editor = await makeEditor(0, { 'scale-mode': 'beats', grid: '' });
    // The first render has no scroll area to read yet.
    expect(gridHeight(editor)).toBe(200);
    setAreaHeight(editor, 400);
    await addAnnotationTracks(editor, ['']);
    expect(gridHeight(editor)).toBe(400 - 32);
    editor.remove();
  });

  it('is drawn again from the height measured at the attach', async () => {
    // Hold the frame of the attach back, and run it by hand.
    const frames: FrameRequestCallback[] = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) =>
      frames.push(callback)
    );
    const editor = await makeEditor(0, { 'scale-mode': 'beats', grid: '' });
    setAreaHeight(editor, 400);
    await addAnnotationTracks(editor, ['']);
    expect(gridHeight(editor)).toBe(400 - 32);
    // The layout moves on with no render; the attach measures it and renders.
    setAreaHeight(editor, 300);
    frames.splice(0).forEach((frame) => frame(0));
    await editor.updateComplete;
    expect(gridHeight(editor)).toBe(300 - 32);
    editor.remove();
  });

  it('reads the area itself again after a disconnect, until it is measured again', async () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const editor = await makeEditor(0, { 'scale-mode': 'beats', grid: '' });
    const [track] = await addAnnotationTracks(editor, ['']);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    setAreaHeight(editor, 200);
    resized!();
    await editor.updateComplete;
    expect(gridHeight(editor)).toBe(200 - 32);

    vi.stubGlobal('requestAnimationFrame', vi.fn());
    editor.remove();
    document.body.appendChild(editor);
    setAreaHeight(editor, 500);
    track.setAttribute('height', '40');
    await settle(editor, track);
    expect(gridHeight(editor)).toBe(500 - 40);
    editor.remove();
  });

  it('is drawn from a height reported while no grid was drawn', async () => {
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    const editor = await makeEditor(0);
    await addAnnotationTracks(editor, ['']);
    await new Promise((resolve) => requestAnimationFrame(resolve));
    await editor.updateComplete;
    expect(editor.shadowRoot!.querySelector('daw-grid')).toBeNull();
    setAreaHeight(editor, 500);
    resized!();
    editor.setAttribute('scale-mode', 'beats');
    editor.setAttribute('grid', '');
    await editor.updateComplete;
    expect(gridHeight(editor)).toBe(500 - 32);
    editor.remove();
  });
});

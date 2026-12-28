import { describe, it, expect, beforeAll } from 'vitest';

beforeAll(async () => {
  await import('../elements/daw-audio-clip');
  await import('../elements/daw-track');
  await import('../elements/daw-editor');
  await import('../elements/daw-ruler');
});

function setupEditor(opts: { viewportWidth?: number } = {}) {
  const editor = document.createElement('daw-editor') as any;
  editor.adapter = { audioContext: { state: 'running', sampleRate: 48000 } };
  document.body.appendChild(editor);
  // Stub viewport's containerWidth — bypasses async ResizeObserver attach
  editor._viewport.containerWidth = opts.viewportWidth ?? 800;
  return editor;
}

describe('the removed attributes (#851)', () => {
  it('indefinite-playback and fill-viewport are no properties of the editor', () => {
    const editor = document.createElement('daw-editor') as any;
    expect('indefinitePlayback' in editor).toBe(false);
    expect('fillViewport' in editor).toBe(false);
  });
});

describe('_totalWidth: the endless timeline (temporal mode, #851)', () => {
  it('runs two widths past the visible right edge when the audio is shorter', () => {
    const editor = setupEditor({ viewportWidth: 800 });
    editor._duration = 4; // natural = 188px; right edge 800 px: three widths
    expect(editor._totalWidth).toBe(2400);
    editor.remove();
  });

  it('uses natural width when it exceeds the endless end', () => {
    const editor = setupEditor({ viewportWidth: 800 });
    editor._duration = 60; // 60s × 48000 / 1024 = 2812.5 → 2813px
    expect(editor._totalWidth).toBe(2813);
    editor.remove();
  });

  it('returns the natural width while no viewport width is known', () => {
    const editor = setupEditor({ viewportWidth: 0 });
    editor._duration = 0;
    expect(editor._totalWidth).toBe(0);
    editor._duration = 4;
    expect(editor._totalWidth).toBe(188);
    // A playhead far out does not draw an endless part without a width.
    editor._followPlayheadReach(40);
    expect(editor._totalWidth).toBe(188);
    editor.remove();
  });

  it('fills and runs past the viewport when duration is 0', () => {
    const editor = setupEditor({ viewportWidth: 1200 });
    editor._duration = 0;
    expect(editor._totalWidth).toBe(3600);
    editor.remove();
  });

  it('grows a step when the scroll position crosses one, and shrinks back', () => {
    const editor = setupEditor({ viewportWidth: 800 });
    editor._duration = 4;
    editor._viewport._lastScrollLeft = 700; // right edge 1500 px: same step
    expect(editor._totalWidth).toBe(2400);
    editor._viewport._lastScrollLeft = 1700; // right edge 2500 px: floor 3, five widths
    expect(editor._totalWidth).toBe(4000);
    editor._viewport._lastScrollLeft = 0;
    expect(editor._totalWidth).toBe(2400);
    editor.remove();
  });

  it('runs past the playhead it is told of', () => {
    const editor = setupEditor({ viewportWidth: 800 });
    editor._duration = 4;
    editor._followPlayheadReach(40); // 1875 px: floor 2, four widths
    expect(editor._totalWidth).toBe(3200);
    editor.remove();
  });

  it('in beats mode is 32 bars wide at least', () => {
    const editor = setupEditor({ viewportWidth: 800 });
    editor.scaleMode = 'beats';
    editor._duration = 0;
    // 128 beats of 960 ticks, 24 to a pixel.
    expect(editor._totalWidth).toBe(5120);
    editor.remove();
  });

  it('in beats mode runs past the 32-bar floor in pixels of the beat scale', () => {
    const editor = setupEditor({ viewportWidth: 20000 });
    editor.scaleMode = 'beats';
    editor._duration = 0;
    const [num] = editor.timeSignature;
    const floor = Math.ceil((32 * num * 960) / editor.ticksPerPixel);
    expect(editor._totalWidth).toBe(Math.max(floor, 60000));
    editor.remove();
  });

  it("in beats mode follows the playhead on the beat scale, at the editor's tempo", () => {
    const editor = setupEditor({ viewportWidth: 800 });
    editor.scaleMode = 'beats';
    editor.bpm = 60; // one beat a second: a tick is 1/960 s
    editor._duration = 0;
    const [num] = editor.timeSignature;
    const tpp = editor.ticksPerPixel;
    const floor = Math.ceil((32 * num * 960) / tpp);
    // The playhead 2000 px of the beat scale past the 32-bar floor.
    const playheadPx = floor + 2000;
    editor._followPlayheadReach((playheadPx * tpp) / 960);
    expect(editor._totalWidth).toBe((Math.floor(playheadPx / 800) + 2) * 800);
    editor.remove();
  });
});

describe('the editor always fills its area (#851)', () => {
  it('renders an empty controls column and the playhead with no tracks', async () => {
    const editor = setupEditor({ viewportWidth: 800 });
    await editor.updateComplete;
    const col = editor.shadowRoot.querySelector('.controls-column');
    expect(col).not.toBeNull();
    // Empty state has no <daw-track-controls> children
    expect(col.querySelectorAll('daw-track-controls').length).toBe(0);
    expect(editor.shadowRoot.querySelector('daw-playhead')).not.toBeNull();
    editor.remove();
  });
});

describe('daw-ruler effective duration', () => {
  it('falls back to totalWidth-derived duration when natural duration is 0', () => {
    const ruler = document.createElement('daw-ruler') as any;
    ruler.duration = 0;
    ruler.totalWidth = 2400; // 2400 * 1024 / 48000 = 51.2s
    ruler.samplesPerPixel = 1024;
    ruler.sampleRate = 48000;
    ruler.willUpdate();
    // Ticks are computed for an empty editor with totalWidth
    expect(ruler._widthX).toBe(2400);
    expect(ruler._ticks.length).toBeGreaterThan(0);
  });

  it('covers the larger of natural duration and totalWidth-derived duration', () => {
    const ruler = document.createElement('daw-ruler') as any;
    // Natural = 4s but totalWidth represents 25.6s — ruler should cover 25.6s.
    ruler.duration = 4;
    ruler.totalWidth = 1200; // 1200 * 1024 / 48000 = 25.6s
    ruler.samplesPerPixel = 1024;
    ruler.sampleRate = 48000;
    ruler.willUpdate();
    expect(ruler._widthX).toBe(1200);
  });

  it('uses natural duration when it exceeds totalWidth-derived', () => {
    const ruler = document.createElement('daw-ruler') as any;
    ruler.duration = 60; // 60s
    ruler.totalWidth = 200; // 200 * 1024 / 48000 = 4.27s
    ruler.samplesPerPixel = 1024;
    ruler.sampleRate = 48000;
    ruler.willUpdate();
    // 60 s at 1024 samples per pixel is 2812.5 px
    expect(ruler._widthX).toBe(2813);
  });

  it('has no ticks when both duration and totalWidth are 0', () => {
    const ruler = document.createElement('daw-ruler') as any;
    ruler.duration = 0;
    ruler.totalWidth = 0;
    ruler.samplesPerPixel = 1024;
    ruler.sampleRate = 48000;
    ruler.willUpdate();
    expect(ruler._widthX).toBe(0);
    expect(ruler._ticks).toEqual([]);
  });
});

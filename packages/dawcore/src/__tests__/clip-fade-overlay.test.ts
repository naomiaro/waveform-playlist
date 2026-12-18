/**
 * #1267: a clip's fade drawings, the counterpart of React's `FadeOverlay`:
 * one `<svg>` per fade, at the lengths the players play them (core's
 * `clipFadeLengths`), the fade-in on the clip's left edge and the fade-out on
 * its right edge, below the header, with core's `fadeCurvePaths`.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render } from 'lit';
import { fadeCurvePaths } from '@waveform-playlist/core';
import {
  previewClipFades,
  renderClipFades,
  restoreClipFades,
  type FadePixelScale,
} from '../interactions/clip-fade-overlay';

/** 100 px a second in time mode. */
const TIME: FadePixelScale = {
  scaleMode: 'temporal',
  ticksPerPixel: 24,
  effectiveSampleRate: 48000,
  renderSamplesPerPixel: 480,
  _secondsToTicks: (s) => s * 1920,
};

let containers: HTMLElement[] = [];
afterEach(() => {
  for (const c of containers.splice(0)) c.remove();
});

function draw(
  clip: Parameters<typeof renderClipFades>[1],
  scale: FadePixelScale = TIME,
  top = 20,
  height = 80
): HTMLElement {
  const container = document.createElement('div');
  document.body.appendChild(container);
  containers.push(container);
  render(renderClipFades(scale, clip, top, height), container);
  return container;
}

const drawing = (c: HTMLElement, side: 'in' | 'out') =>
  c.querySelector<SVGElement>(`svg.clip-fade[data-fade="${side}"]`);

describe('renderClipFades', () => {
  it('draws a fade at the width React draws it, wherever the clip starts (core clipFadePixelWidths)', () => {
    // 1 s at 44100 Hz and 100 samples a pixel is 441 px. Measured as the
    // difference of 16.9 and 15.9 on the timeline, it is a step of the double
    // under 1 s, and its floor 440.
    const scale: FadePixelScale = {
      ...TIME,
      effectiveSampleRate: 44100,
      renderSamplesPerPixel: 100,
    };
    const c = draw(
      { start: 15.9, duration: 5, fadeIn: { duration: 1 }, fadeOut: { duration: 1 } },
      scale
    );
    expect(drawing(c, 'in')!.style.width).toBe('441px');
    expect(drawing(c, 'out')!.style.width).toBe('441px');
  });

  it('draws one svg per fade, anchored to its edge, below the header, the height of the channels', () => {
    const c = draw({ start: 3, duration: 4, fadeIn: { duration: 1 }, fadeOut: { duration: 1.5 } });
    const fadeIn = drawing(c, 'in')!;
    const fadeOut = drawing(c, 'out')!;
    expect(fadeIn.style.left).toBe('0px');
    expect(fadeIn.style.right).toBe('');
    expect(fadeIn.style.width).toBe('100px');
    expect(fadeOut.style.right).toBe('0px');
    expect(fadeOut.style.left).toBe('');
    expect(fadeOut.style.width).toBe('150px');
    for (const svg of [fadeIn, fadeOut]) {
      expect(svg.style.top).toBe('20px');
      expect(svg.style.height).toBe('80px');
      expect(svg.getAttribute('aria-hidden')).toBe('true');
      expect(svg.getAttribute('preserveAspectRatio')).toBe('none');
    }
    expect(fadeOut.getAttribute('viewBox')).toBe('0 0 150 100');
  });

  it("draws core's fadeCurvePaths: the area and the line, at the fade's type and the clip's gain", () => {
    const c = draw({
      start: 0,
      duration: 4,
      gain: 0.5,
      fadeOut: { duration: 1, type: 'exponential' },
    });
    const svg = drawing(c, 'out')!;
    const paths = fadeCurvePaths({
      width: 100,
      height: 100,
      side: 'fadeOut',
      type: 'exponential',
      gain: 0.5,
    });
    expect(svg.querySelector('.fade-area')!.getAttribute('d')).toBe(paths.area);
    expect(svg.querySelector('.fade-curve')!.getAttribute('d')).toBe(paths.curve);
  });

  it('shortens fades that together run longer than the clip, so they meet', () => {
    // 3 s + 1 s on a 2 s clip: 1.5 s and 0.5 s.
    const c = draw({ start: 0, duration: 2, fadeIn: { duration: 3 }, fadeOut: { duration: 1 } });
    expect(drawing(c, 'in')!.style.width).toBe('150px');
    expect(drawing(c, 'out')!.style.width).toBe('50px');
  });

  it('draws nothing for a clip with no fades, a fade under 1 px, or no channel height', () => {
    expect(draw({ start: 0, duration: 2 }).querySelector('svg')).toBeNull();
    expect(
      draw({ start: 0, duration: 2, fadeIn: { duration: 0.005 } }).querySelector('svg')
    ).toBeNull();
    expect(
      draw({ start: 0, duration: 2, fadeIn: { duration: 1 } }, TIME, 0, 0).querySelector('svg')
    ).toBeNull();
  });

  it("in beats mode, places the curve's points by the tempo (xAt) and the width by the ticks", () => {
    // Tempo doubles after 1 s: ticks run twice as fast from there.
    const toTicks = (s: number) => (s <= 1 ? s * 960 : 960 + (s - 1) * 1920);
    const scale: FadePixelScale = {
      ...TIME,
      scaleMode: 'beats',
      ticksPerPixel: 9.6,
      _secondsToTicks: toTicks,
    };
    const c = draw({ start: 0, duration: 4, fadeIn: { duration: 2, type: 'linear' } }, scale);
    const svg = drawing(c, 'in')!;
    // 0 → 2 s is 2880 ticks, 300 px.
    expect(svg.style.width).toBe('300px');
    const curve = svg.querySelector('.fade-curve')!.getAttribute('d')!;
    // Half the fade's time (1 s, gain 0.5) is a third of the way across (960 of 2880 ticks).
    expect(curve).toContain(' L 100,50 ');
  });
});

describe('the trim preview of the fade drawings', () => {
  it('keeps fades that fit, shortens them for a clip shorter than both, and restores them', () => {
    const fades = { fadeIn: { duration: 1 }, fadeOut: { duration: 1 } };
    const c = draw({ start: 0, duration: 4, ...fades });
    previewClipFades(c, TIME, fades, 0, 3);
    expect(drawing(c, 'in')!.style.width).toBe('100px');
    expect(drawing(c, 'out')!.style.width).toBe('100px');
    previewClipFades(c, TIME, fades, 0, 1);
    expect(drawing(c, 'in')!.style.width).toBe('50px');
    expect(drawing(c, 'out')!.style.width).toBe('50px');
    // The fade-out stays on the right edge: only its width changes.
    expect(drawing(c, 'out')!.style.right).toBe('0px');
    restoreClipFades(c);
    expect(drawing(c, 'in')!.style.width).toBe('100px');
    expect(drawing(c, 'out')!.style.width).toBe('100px');
  });

  it('hides a drawing whose width falls under 1 px, and shows it again on restore', () => {
    const fades = { fadeIn: { duration: 1 } };
    const c = draw({ start: 0, duration: 4, ...fades });
    previewClipFades(c, TIME, fades, 0, 0.005);
    expect(drawing(c, 'in')!.style.display).toBe('none');
    restoreClipFades(c);
    expect(drawing(c, 'in')!.style.display).toBe('');
  });
});

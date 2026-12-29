import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, cleanup } from '@testing-library/react';
import { SAMPLE_LINE_STYLE } from '@waveform-playlist/core';
import { Channel, type ChannelProps } from '../components/Channel';
import { SmartChannel } from '../components/SmartChannel';

// At the closest zooms each peak is one sample, and a bar from its min to its
// max has no height: the samples are drawn as a line (core's `sampleLine`).

/** Records what is drawn, with the state it is drawn in. */
function createCtx() {
  const calls: {
    op: string;
    args: number[];
    composite: string;
    paint: unknown;
    line: Record<string, unknown>;
  }[] = [];
  const saved: Record<string, unknown>[] = [];
  const ctx: Record<string, unknown> = {
    globalCompositeOperation: 'source-over',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
  };
  const record = (op: string, paint: () => unknown) => {
    ctx[op] = (...args: number[]) =>
      calls.push({
        op,
        args,
        composite: String(ctx.globalCompositeOperation),
        paint: paint(),
        line: { lineWidth: ctx.lineWidth, lineJoin: ctx.lineJoin, lineCap: ctx.lineCap },
      });
  };
  for (const op of ['fillRect', 'fill', 'clearRect']) record(op, () => ctx.fillStyle);
  for (const op of ['stroke', 'moveTo', 'lineTo', 'beginPath']) record(op, () => ctx.strokeStyle);
  for (const op of ['resetTransform', 'scale', 'rect', 'roundRect']) ctx[op] = vi.fn();
  ctx.createLinearGradient = () => ({ gradient: true, addColorStop: vi.fn() });
  ctx.save = () => saved.push({ ...ctx });
  ctx.restore = () => Object.assign(ctx, saved.pop());
  return { ctx, calls, of: (op: string) => calls.filter((c) => c.op === op) };
}

const pairs = (...levels: number[]) =>
  new Int16Array(levels.flatMap((l) => [l * 32768, l * 32768]));

const props: ChannelProps = {
  index: 0,
  data: pairs(0, 0.5, -0.5, 0),
  bits: 16,
  length: 4,
  waveHeight: 80,
  waveOutlineColor: 'outline',
  waveFillColor: 'fill',
  lineSamplesPerPixel: 1,
};

let drawn: ReturnType<typeof createCtx>[];

beforeEach(() => {
  drawn = [];
  const byCanvas = new WeakMap<HTMLCanvasElement, ReturnType<typeof createCtx>>();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement
  ) {
    let made = byCanvas.get(this);
    if (!made) {
      made = createCtx();
      byCanvas.set(this, made);
      drawn.push(made);
    }
    return made.ctx as unknown as CanvasRenderingContext2D;
  } as never);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const points = (d: ReturnType<typeof createCtx>) =>
  d.calls.filter((c) => c.op === 'moveTo' || c.op === 'lineTo').map((c) => c.args);

const last = <T,>(items: T[]): T => items[items.length - 1];

describe('Channel at the closest zooms', () => {
  it("strokes a line through the samples in the wave's colour in the normal mode", () => {
    render(<Channel {...props} drawMode="normal" />);
    expect(points(drawn[0])).toEqual([
      [0, 40],
      [1, 20],
      [2, 60],
      [3, 40],
      [4, 40],
    ]);
    expect(drawn[0].of('stroke')).toMatchObject([{ paint: 'fill', composite: 'source-over' }]);
    expect(drawn[0].of('fillRect')).toEqual([]);
    expect(drawn[0].of('stroke')[0].line).toEqual(SAMPLE_LINE_STYLE);
  });

  it('cuts the line out of the painted canvas in the inverted mode, and leaves the canvas state', () => {
    render(<Channel {...props} drawMode="inverted" />);
    expect(drawn[0].of('fillRect')).toMatchObject([
      { args: [0, 0, 4, 80], paint: 'outline', composite: 'source-over' },
    ]);
    // Opaque: a see-through wave colour would leave part of the canvas on the line.
    expect(drawn[0].of('stroke')).toMatchObject([{ composite: 'destination-out', paint: '#000' }]);
    expect(drawn[0].ctx.globalCompositeOperation).toBe('source-over');
  });

  it('strokes a gradient, and applies the gain', () => {
    const gradient = { type: 'linear', direction: 'vertical', stops: [] } as never;
    render(<Channel {...props} drawMode="normal" waveFillColor={gradient} gain={0.5} />);
    expect(drawn[0].of('stroke')[0].paint).toMatchObject({ gradient: true });
    expect(points(drawn[0])[1]).toEqual([1, 30]);
  });

  it('is the line whatever the bars are', () => {
    render(<Channel {...props} drawMode="normal" barWidth={3} barGap={1} roundedBars />);
    expect(points(drawn[0])).toHaveLength(5);
    expect(drawn[0].of('fill')).toEqual([]);
  });

  it('goes over the edge of a canvas from both sides', () => {
    const data = new Int16Array(4000 * 2);
    render(
      <Channel {...props} drawMode="normal" data={data} length={2000} lineSamplesPerPixel={2} />
    );
    expect(drawn).toHaveLength(2);
    const xs = drawn.map((d) => points(d).map(([x]) => x));
    expect(Math.max(...xs[0])).toBeGreaterThan(1002);
    expect(Math.min(...xs[1])).toBeLessThan(-2);
    expect(xs[1]).toContain(0.5);
  });

  it('draws again when only the zoom of the line changes', () => {
    const { rerender } = render(<Channel {...props} drawMode="normal" />);
    rerender(<Channel {...props} drawMode="normal" lineSamplesPerPixel={0.5} />);
    expect(drawn[0].of('stroke')).toHaveLength(2);
    expect(last(points(drawn[0]))).toEqual([8, 40]);
  });

  it('draws bars without it, one sample per pixel or not', () => {
    render(<Channel {...props} drawMode="normal" lineSamplesPerPixel={undefined} />);
    expect(drawn[0].of('stroke')).toEqual([]);
    expect(drawn[0].of('fillRect')).toHaveLength(4);
  });

  it('reaches the channel through SmartChannel', () => {
    render(
      <SmartChannel index={0} data={props.data} bits={16} length={4} lineSamplesPerPixel={1} />
    );
    expect(drawn[0].of('stroke')).toHaveLength(1);
  });
});

describe('Channel in segments', () => {
  // Four pixels: two of one peak each, then one peak over the other two.
  const stretches = [
    { start: 0, end: 2, pixelStart: 0, pixelEnd: 2 },
    { start: 2, end: 3, pixelStart: 2, pixelEnd: 4 },
  ];
  const levels = new Int16Array([0.25, 0.5, 1].flatMap((l) => [-l * 32768, l * 32767]));
  const bars = { ...props, data: levels, lineSamplesPerPixel: undefined, segments: stretches };

  it('draws under each pixel the peaks of its stretch', () => {
    render(<Channel {...bars} drawMode="normal" />);
    const rects = drawn[0].of('fillRect').map(({ args }) => args);
    expect(rects.map(([x]) => x)).toEqual([0, 1, 2, 3]);
    expect(rects.map(([, , , height]) => Math.round(height))).toEqual([20, 40, 80, 80]);
  });

  it('draws again when only the segments change', () => {
    const { rerender } = render(<Channel {...bars} drawMode="normal" />);
    const before = drawn[0].of('fillRect').length;
    rerender(<Channel {...bars} drawMode="normal" segments={[...stretches]} />);
    expect(drawn[0].of('fillRect')).toHaveLength(2 * before);
  });

  // Four samples to a pixel, then one.
  const samples = {
    ...props,
    data: pairs(0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5, 0, 0.5, 0),
    segments: [
      { start: 0, end: 8, pixelStart: 0, pixelEnd: 2 },
      { start: 8, end: 10, pixelStart: 2, pixelEnd: 4 },
    ],
  };

  it('draws a line only where the samples are close enough', () => {
    render(<Channel {...samples} drawMode="normal" />);
    const xs = drawn[0].of('fillRect').map(({ args }) => args[0]);
    expect(xs.every((x) => x < 2)).toBe(true);
    expect(points(drawn[0])).toEqual([
      [2, 40],
      [3, 20],
      [4, 40],
    ]);
  });

  it.each([false, true])('cuts the line out of what is painted there, rounded: %s', (rounded) => {
    render(<Channel {...samples} drawMode="inverted" roundedBars={rounded} />);
    const { calls, of } = drawn[0];
    expect(of('stroke')).toMatchObject([{ composite: 'destination-out', paint: '#000' }]);
    const painted = of(rounded ? 'fill' : 'fillRect');
    if (!rounded) {
      expect(painted.map(({ args }) => args).slice(-2)).toEqual([
        [2, 0, 1, 80],
        [3, 0, 1, 80],
      ]);
    }
    expect(calls.lastIndexOf(last(painted))).toBeLessThan(calls.indexOf(of('stroke')[0]));
  });

  it('reaches the channel through SmartChannel', () => {
    render(<SmartChannel index={0} data={levels} bits={16} length={4} segments={stretches} />);
    expect(drawn[0].of('fillRect').some(({ args }) => args[0] === 3)).toBe(true);
  });
});

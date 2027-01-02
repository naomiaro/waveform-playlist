import { describe, expect, it, vi } from 'vitest';
import { DrawOrder, type DrawJob } from '../drawOrder';

// A view of 900 px whose overscan reaches 1350 px beside it.
const screen = { scrollLeft: 0, clientWidth: 900 } as HTMLElement;
const container = () => screen;

function makeJob(left: number, chunks: number) {
  const place = vi.fn(() => left);
  const ids = Array.from({ length: chunks }, (_, i) => `c-ch0-chunk${i}`);
  const waiting = new Set(ids.keys());
  const job: DrawJob = {
    chunks: { canvasIds: ids, canvasWidths: ids.map(() => 1000) },
    isWaiting: (index) => waiting.has(index),
    left: place,
    container,
  };
  return { job, place, waiting };
}

type Made = ReturnType<typeof makeJob>;
const begin = (order: DrawOrder<DrawJob>, made: Made[]) => {
  const draw = order.next()!;
  const { waiting } = made.find(({ job }) => job === draw.job)!;
  for (const index of draw.group) waiting.delete(index);
};

describe('DrawOrder (#1031)', () => {
  it('looks where the clips are once for each change, not for each draw', () => {
    const made = Array.from({ length: 40 }, () => makeJob(0, 1));
    let places = {};
    const order = new DrawOrder(
      made.map(({ job }) => job),
      () => places
    );
    for (let i = 0; i < 40; i++) begin(order, made);
    expect(order.next()).toBeNull();
    expect(made.every(({ place }) => place.mock.calls.length === 1)).toBe(true);
    places = {};
    order.next();
    expect(made.every(({ place }) => place.mock.calls.length === 2)).toBe(true);
  });

  it.each([
    ['scrolled', { scrollLeft: 3000 }],
    ['made wider', { clientWidth: 3500 }],
  ])('looks again when the view was %s', (_, change) => {
    const view = { scrollLeft: 0, clientWidth: 900 } as HTMLElement;
    const { job } = makeJob(3000, 1);
    const order = new DrawOrder([{ ...job, container: () => view }], () => null);
    expect(order.next()?.tier).toBe('remainingIndices');
    Object.assign(view, change);
    expect(order.next()?.tier).toBe('viewportIndices');
  });

  it('a draw of what is on screen holds it up only when it reaches past the overscan', () => {
    const { job } = makeJob(0, 4);
    const order = new DrawOrder([job], () => null);
    const draw = (group: number[]) => ({ job, group, tier: 'viewportIndices' as const });
    expect(order.holdsUpScreen(draw([0, 1, 2]))).toBe(false);
    expect(order.holdsUpScreen(draw([0, 1, 2, 3]))).toBe(true);
  });
});

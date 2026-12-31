import { describe, expect, it, vi } from 'vitest';
import { DrawOrder, type DrawJob } from '../drawOrder';

// A view of 900 px whose overscan reaches 1350 px beside it.
const screen = { scrollLeft: 0, clientWidth: 900 } as HTMLElement;
const container = () => screen;

function makeJob(left: number, chunks: number) {
  const place = vi.fn(() => left);
  const ids = Array.from({ length: chunks }, (_, i) => `c-ch0-chunk${i}`);
  const job: DrawJob = {
    chunks: { canvasIds: ids, canvasWidths: ids.map(() => 1000) },
    waiting: new Set(ids.keys()),
    left: place,
    container,
  };
  return { job, place };
}

const begin = (order: DrawOrder<DrawJob>) => {
  const draw = order.next()!;
  for (const index of draw.group) draw.job.waiting.delete(index);
  return draw;
};

describe('DrawOrder (#1031)', () => {
  it('looks where the clips are once for each change, not for each draw', () => {
    const made = Array.from({ length: 40 }, () => makeJob(0, 1));
    let places = {};
    const order = new DrawOrder(new Set(made.map(({ job }) => job)), () => places);
    for (let i = 0; i < 40; i++) begin(order);
    expect(order.next()).toBeNull();
    expect(made.every(({ place }) => place.mock.calls.length === 1)).toBe(true);
    places = {};
    order.next();
    expect(made.every(({ place }) => place.mock.calls.length === 2)).toBe(true);
  });

  it('a draw that was put back is next again', () => {
    const { job } = makeJob(0, 1);
    const order = new DrawOrder(new Set([job]), () => null);
    const draw = begin(order);
    expect(order.next()).toBeNull();
    order.putBack(draw);
    expect(order.next()).toEqual(draw);
  });

  it('a draw of what is on screen holds it up only when it reaches past the overscan', () => {
    const { job } = makeJob(0, 4);
    const order = new DrawOrder(new Set([job]), () => null);
    const draw = (group: number[]) => ({ job, group, tier: 'viewportIndices' as const });
    expect(order.holdsUpScreen(draw([0, 1, 2]))).toBe(false);
    expect(order.holdsUpScreen(draw([0, 1, 2, 3]))).toBe(true);
  });
});

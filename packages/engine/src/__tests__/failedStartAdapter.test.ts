// What an adapter holds after an engine that failed to start on it: the lists it
// was handed are not the app's own, so the next build replaces them; what the app
// set on it stays.
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createClipFromSeconds,
  createTrack,
  type MusicalTime,
  type TempoChange,
} from '@waveform-playlist/core';
import { createArrangement, type Arrangement } from '../arrangement';
import { EditorEngine } from '../EditorEngine';
import type { EditorEngineOptions } from '../types';
import { mapAdapter, type MapAdapter } from './helpers/mapAdapter';

const single = (bpm: number): MusicalTime => ({ tempos: [{ tick: 0, bpm }], meters: [] });
const meter = (numerator: number) => [{ tick: 0, numerator, denominator: 4 }];
const SEVERAL: TempoChange[] = [
  { tick: 0, bpm: 90 },
  { tick: 1165, bpm: 60 },
];

/** An arrangement with a clip on beat 4, left at `time`. */
function leftAt(time: MusicalTime): Arrangement {
  const arrangement = createArrangement();
  const adapter = mapAdapter(time);
  const engine = new EditorEngine({ adapter, arrangement });
  const start = adapter.ticksToSeconds(3840);
  const clip = createClipFromSeconds({ start, duration: 1, sourceDuration: 9 });
  arrangement.setTracks([createTrack({ name: 't', clips: [clip] })]);
  engine.dispose();
  return arrangement;
}
const startOf = (arrangement: Arrangement) => arrangement.getTracks()[0].clips[0].start;

type Broken = 'setTempo' | 'setTracks' | 'musicalTime';
/** Fails one start on `adapter`: `method` throws, `first` runs before it does. */
function failOnce(
  adapter: MapAdapter,
  method: Broken,
  options: EditorEngineOptions,
  first: (...given: never[]) => void = () => {}
): void {
  const own = Object.getOwnPropertyDescriptor(adapter, method)!;
  const boom = (...given: unknown[]) => {
    first(...(given as never[]));
    throw new Error('down');
  };
  Object.defineProperty(
    adapter,
    method,
    method === 'musicalTime'
      ? { configurable: true, get: own.get, set: boom }
      : { configurable: true, value: boom }
  );
  expect(() => new EditorEngine({ ...options, adapter })).toThrow('down');
  Object.defineProperty(adapter, method, own);
}

/** One tempo at a time, and nothing to read a list from; `isMute`: nor does it convert. */
function plain(adapter: MapAdapter, isMute = false): MapAdapter {
  const hidden = ['musicalTime'];
  if (isMute) hidden.push('ticksToSeconds', 'secondsToTicks', 'secondsToTicksExact');
  for (const key of hidden) {
    Object.defineProperty(adapter, key, { configurable: true, value: undefined });
  }
  return adapter;
}

afterEach(() => vi.restoreAllMocks());

describe.each(['setTempo', 'setTracks'] as const)('after a start that %s failed', (method) => {
  const options = (arrangement: Arrangement) => ({
    arrangement,
    ...(method === 'setTempo' && { bpm: 100 }),
  });

  it('another arrangement is played at its own tempo and time signature', () => {
    const adapter = mapAdapter();
    failOnce(adapter, method, options(leftAt({ ...single(90), meters: meter(3) })));
    const arrangement = leftAt({ ...single(150), meters: meter(5) });
    const start = startOf(arrangement);
    const engine = new EditorEngine({ adapter, arrangement });
    expect(engine.getState().bpm).toBe(150);
    expect(adapter.musicalTime).toEqual({ ...single(150), meters: meter(5) });
    expect(startOf(arrangement)).toBe(start);
  });

  it('what the app set on the adapter stays, and only that', () => {
    const adapter = mapAdapter(single(75));
    failOnce(adapter, method, options(leftAt({ ...single(90), meters: meter(3) })));
    expect(adapter.musicalTime).toEqual({ ...single(75), meters: meter(3) });
    const arrangement = leftAt({ ...single(150), meters: meter(5) });
    const engine = new EditorEngine({ adapter, arrangement });
    expect(engine.getState().bpm).toBe(75);
    expect(adapter.musicalTime).toEqual({ ...single(75), meters: meter(5) });
  });

  it('the same for a time signature of the app', () => {
    const adapter = mapAdapter({ meters: meter(7) });
    failOnce(adapter, method, options(leftAt({ ...single(90), meters: meter(3) })));
    const engine = new EditorEngine({
      adapter,
      arrangement: leftAt({ ...single(150), meters: meter(5) }),
    });
    expect(engine.getState().bpm).toBe(150);
    expect(adapter.musicalTime.meters).toEqual(meter(7));
  });

  it('what the app sets on the adapter after it stays too', () => {
    const adapter = mapAdapter();
    failOnce(adapter, method, options(leftAt(single(90))));
    adapter.musicalTime = single(75);
    const engine = new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
    expect(engine.getState().bpm).toBe(75);
  });

  it('it stays through a second start that fails', () => {
    const adapter = mapAdapter(single(75));
    failOnce(adapter, method, options(leftAt(single(90))));
    failOnce(adapter, method, options(leftAt(single(110))));
    new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
    expect(adapter.musicalTime.tempos).toEqual(single(75).tempos);
  });

  it('a coarse adapter tried again does not round the tempos for the next one', () => {
    const arrangement = leftAt({ tempos: SEVERAL, meters: [] });
    const coarse = mapAdapter({}, 100);
    // Several tempos refuse a bpm: here the start fails as they are handed over.
    if (method === 'setTempo') {
      failOnce(coarse, 'musicalTime', { arrangement });
    } else failOnce(coarse, method, { arrangement });
    new EditorEngine({ adapter: coarse, arrangement }).dispose();
    const next = mapAdapter();
    new EditorEngine({ adapter: next, arrangement });
    expect(next.musicalTime.tempos).toEqual(SEVERAL);
  });
});

it('an adapter kept from another arrangement has nothing of its own after a start that fails', () => {
  const adapter = mapAdapter();
  const kept = new EditorEngine({ adapter, arrangement: leftAt(single(90)) });
  kept.dispose({ keepAdapter: true });
  failOnce(adapter, 'musicalTime', { arrangement: leftAt(single(110)) });
  const engine = new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
  expect(engine.getState().bpm).toBe(150);
});

it('an app that changes one list after a failed start makes both its own', () => {
  const adapter = mapAdapter();
  failOnce(adapter, 'setTempo', {
    arrangement: leftAt({ ...single(90), meters: meter(3) }),
    bpm: 100,
  });
  adapter.setTempo(75);
  const arrangement = leftAt({ ...single(150), meters: meter(5) });
  new EditorEngine({ adapter, arrangement });
  expect(adapter.musicalTime).toEqual({ ...single(75), meters: meter(3) });
});

it('an adapter that took the first of several tempos and threw gets all of them again', () => {
  const adapter = mapAdapter();
  const arrangement = leftAt({ tempos: SEVERAL, meters: meter(3) });
  let time = adapter.musicalTime;
  Object.defineProperty(adapter, 'musicalTime', {
    configurable: true,
    get: () => time,
    set: (next: MusicalTime) => {
      time = next;
    },
  });
  failOnce(adapter, 'musicalTime', { arrangement }, (next: MusicalTime) => {
    time = { tempos: next.tempos.slice(0, 1), meters: [] };
  });
  expect(adapter.musicalTime.tempos).toHaveLength(1);
  new EditorEngine({ adapter, arrangement });
  expect(adapter.musicalTime).toEqual({ tempos: SEVERAL, meters: meter(3) });
});

it('a bpm the adapter took before it threw is not the tempo of the next arrangement', () => {
  const adapter = mapAdapter();
  const take = adapter.setTempo;
  failOnce(adapter, 'setTempo', { arrangement: leftAt(single(90)), bpm: 100 }, (bpm: number) =>
    take(bpm)
  );
  expect(adapter.musicalTime.tempos).toEqual(single(100).tempos);
  const engine = new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
  expect(engine.getState().bpm).toBe(150);
});

describe('an adapter without `musicalTime`', () => {
  it.each([false, true])('is told the tempo of the next arrangement (mute: %s)', (isMute) => {
    for (const next of [150, 120]) {
      const adapter = plain(mapAdapter(), isMute);
      const take = adapter.setTempo;
      // It took the 90 it was handed, and threw.
      failOnce(adapter, 'setTempo', { arrangement: leftAt(single(90)) }, (bpm: number) =>
        take(bpm)
      );
      const told = vi.spyOn(adapter, 'setTempo');
      const engine = new EditorEngine({ adapter, arrangement: leftAt(single(next)) });
      expect(told).toHaveBeenCalledWith(next);
      expect(engine.getState().bpm).toBe(next);
    }
  });

  it.each(['setTempo', 'setTracks'] as const)(
    'keeps a tempo the app set on it when %s fails, also twice',
    (method) => {
      const adapter = plain(mapAdapter(single(75)));
      const bpm = method === 'setTempo' ? 100 : undefined;
      for (const left of [90, 110]) {
        failOnce(adapter, method, { arrangement: leftAt(single(left)), bpm });
      }
      const engine = new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
      expect(engine.getState().bpm).toBe(75);
    }
  );

  it('kept from an arrangement, it has none of its own after a start that fails', () => {
    const adapter = plain(mapAdapter());
    const kept = new EditorEngine({ adapter, arrangement: leftAt(single(90)) });
    kept.dispose({ keepAdapter: true });
    failOnce(adapter, 'setTempo', { arrangement: leftAt(single(110)) });
    const engine = new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
    expect(engine.getState().bpm).toBe(150);
  });

  it('plays an arrangement no engine has played at the tempo the engine says', () => {
    const adapter = plain(mapAdapter(), true);
    const take = adapter.setTempo;
    failOnce(adapter, 'setTempo', { arrangement: leftAt(single(90)) }, (bpm: number) => take(bpm));
    const told = vi.spyOn(adapter, 'setTempo');
    const engine = new EditorEngine({ adapter, arrangement: createArrangement() });
    expect(engine.getState().bpm).toBe(120);
    expect(told).toHaveBeenCalledWith(120);
  });
});

it('the error is the one that failed the start, also when the adapter cannot convert', () => {
  const adapter = plain(mapAdapter());
  let isDown = false;
  const convert = adapter.ticksToSeconds;
  adapter.ticksToSeconds = (tick) => {
    if (isDown) throw new Error('converter');
    return convert(tick);
  };
  failOnce(adapter, 'setTempo', { arrangement: leftAt(single(90)) }, () => {
    isDown = true;
  });
});

it('tracks that fail: the arrangement no longer follows that adapter', () => {
  const adapter = mapAdapter();
  const arrangement = leftAt(single(90));
  failOnce(adapter, 'setTracks', { arrangement });
  new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
  const next = mapAdapter();
  new EditorEngine({ adapter: next, arrangement });
  expect(next.musicalTime.tempos).toEqual(single(90).tempos);
});

describe('an adapter that changes its own list in place', () => {
  const inPlace = (own: Partial<MusicalTime> = {}) => {
    const adapter = mapAdapter(own);
    const tempos = adapter.musicalTime.tempos.map((tempo) => ({ ...tempo }));
    adapter.musicalTime = { tempos, meters: [] };
    adapter.setTempo = (bpm) => {
      Object.assign(tempos[0], { bpm });
      return true;
    };
    return adapter;
  };

  it('hands on the tempo that was set on it last', () => {
    const adapter = inPlace(single(75));
    const arrangement = createArrangement();
    const engine = new EditorEngine({ adapter, arrangement });
    engine.dispose({ keepAdapter: true });
    const again = new EditorEngine({ adapter, arrangement });
    again.setTempo(130);
    again.dispose();
    const next = mapAdapter();
    new EditorEngine({ adapter: next, arrangement });
    expect(next.musicalTime.tempos).toEqual(single(130).tempos);
  });

  it('a bpm it took before it threw is not taken for the one of the app', () => {
    const adapter = inPlace(single(75));
    const take = adapter.setTempo;
    failOnce(adapter, 'setTempo', { arrangement: leftAt(single(90)), bpm: 100 }, (bpm: number) =>
      take(bpm)
    );
    const engine = new EditorEngine({ adapter, arrangement: leftAt(single(150)) });
    expect(engine.getState().bpm).toBe(150);
  });
});

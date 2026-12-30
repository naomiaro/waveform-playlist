/**
 * An annotation's times are from 0 to less than the clip-time limit (#1141):
 * the store refuses a time below 0 or at or past CLIP_TIME_LIMIT_SECONDS, as
 * clips are refused, and a beat that is below 0.
 */
import { describe, it, expect } from 'vitest';
import { createAnnotationStore, updateAnnotationsIfValid } from '../annotations/store';
import {
  annotationEntryProblem,
  annotationListProblem,
  annotationProblemMessage,
  isAnnotationTime,
} from '../annotations/listRules';
import { CLIP_TIME_LIMIT_SECONDS, CLIP_TIME_LIMIT_UNITS, clipTimeSeconds } from '../clipTime';
import { updateAnnotationBoundaries } from '../annotations/boundaries';
import { formatAnnotationTime } from '../annotations/formatTime';
import { formatRulerTime } from '../utils/timeRuler';
import type { AnnotationData } from '../types';

const sec = (id: string, start: number, end: number): AnnotationData => ({
  id,
  start,
  end,
  lines: [id],
});
const beat = (id: string, startBeat: number, endBeat: number, start = 0, end = 0) => ({
  ...sec(id, start, end),
  startBeat,
  endBeat,
});
const PREFIX = '[waveform-playlist] Invalid annotations: ';
const LIMIT = CLIP_TIME_LIMIT_SECONDS;
// A double a hair below the limit whose grid unit is the limit's.
const ONTO_LIMIT = LIMIT - 1e-9;

describe('isAnnotationTime', () => {
  it('accepts a finite time from 0 to less than the limit on the clip-time grid', () => {
    for (const t of [0, -0, 0.001, 1.5, 3600, LIMIT - 1]) expect(isAnnotationTime(t)).toBe(true);
  });

  it('refuses a negative time, one at or past the limit, a non-finite value and a non-number', () => {
    for (const t of [-1, -1e-12, LIMIT, ONTO_LIMIT, 1e300, NaN, Infinity, -Infinity, '1', null]) {
      expect(isAnnotationTime(t)).toBe(false);
    }
  });
});

describe('isAnnotationTime is a boolean, not a type guard', () => {
  it('leaves a number a number where it is false (checked by the package typecheck)', () => {
    // As a guard (`seconds is number`) the false branch would narrow `t` to
    // `never`, and `t.toFixed` would not compile.
    const describeTime = (t: number) => (isAnnotationTime(t) ? 'in range' : `out: ${t.toFixed(1)}`);
    expect(describeTime(-1)).toBe('out: -1.0');
    expect(describeTime(1)).toBe('in range');
  });
});

describe('the store refuses an annotation time out of range (#1141)', () => {
  it('a negative start or end throws a TypeError naming the field and the value', () => {
    expect(() => createAnnotationStore([sec('a', -1, 1)])).toThrow(
      new TypeError(
        PREFIX +
          `annotation "a" has a start of -1; an annotation's times must be from 0 to less than ${LIMIT} seconds (2^22, about 48 days).`
      )
    );
    expect(() => createAnnotationStore([sec('a', 0, -0.5)])).toThrow(/has an end of -0.5;/);
  });

  it('a time at or past the limit throws, also a hair below that rounds to it on the grid', () => {
    expect(() => createAnnotationStore([sec('a', 0, LIMIT)])).toThrow(
      new TypeError(
        PREFIX +
          `annotation "a" has an end of ${LIMIT}; an annotation's times must be from 0 to less than ${LIMIT} seconds (2^22, about 48 days).`
      )
    );
    expect(() => createAnnotationStore([sec('a', 0, 1e300)])).toThrow(/has an end of 1e\+300;/);
    expect(() => createAnnotationStore([sec('a', 0, ONTO_LIMIT)])).toThrow(
      `has an end of ${ONTO_LIMIT}, which is ${LIMIT} on the clip-time grid;`
    );
    expect(createAnnotationStore([sec('a', 0, LIMIT - 1)]).getAnnotations()).toHaveLength(1);
  });

  it('a beat-based annotation: a beat below 0 throws, and so do its seconds out of range', () => {
    expect(() => createAnnotationStore([beat('a', -5, 10)])).toThrow(
      new TypeError(
        PREFIX + 'annotation "a" has a startBeat of -5; beats must be 0 or more and less than 2^32.'
      )
    );
    expect(() => createAnnotationStore([beat('a', 0, -1)])).toThrow(/has an endBeat of -1;/);
    expect(() => createAnnotationStore([beat('a', 0, 10, -1, 1)])).toThrow(/has a start of -1;/);
    expect(() => createAnnotationStore([beat('a', 0, 2 ** 32, 0, 1)])).toThrow(/has an endBeat of/);
  });

  it('is checked before the other rules of an annotation', () => {
    // Ends before it starts too: the time out of range is named.
    expect(() => createAnnotationStore([sec('a', 5, -1)])).toThrow(/has an end of -1;/);
  });

  it('set and update throw the same way and change nothing', () => {
    const store = createAnnotationStore([sec('a', 0, 1)]);
    const before = store.getAnnotations();
    expect(() => store.set([sec('b', 0, LIMIT)])).toThrow(TypeError);
    expect(() => store.update((c) => [...c, sec('b', 2, 1e300)])).toThrow(TypeError);
    expect(store.getAnnotations()).toBe(before);
  });
});

describe('an editor edit out of range is refused, not thrown (#1141)', () => {
  it('updateAnnotationsIfValid returns the problem and changes nothing', () => {
    const store = createAnnotationStore([sec('a', 0, 1)]);
    const before = store.getAnnotations();
    const problem = updateAnnotationsIfValid(store, () => [sec('a', -0.25, 1)]);
    expect(problem).toEqual({ rule: 'outOfRange', annotation: sec('a', -0.25, 1), field: 'start' });
    expect(store.getAnnotations()).toBe(before);
  });

  it('a value that is not a finite number is left to the shape check', () => {
    expect(annotationEntryProblem([], sec('a', NaN, 1))).toBeNull();
    expect(annotationEntryProblem([], sec('a', 0, Infinity))).toBeNull();
    expect(() => createAnnotationStore([sec('a', NaN, 1)])).toThrow(/needs numeric start and end/);
  });

  it('a beat that is not a finite number is left to the shape check too', () => {
    for (const bad of [-Infinity, NaN, Infinity, '-5']) {
      const startBad = { ...beat('a', 0, 960), startBeat: bad as number };
      const endBad = { ...beat('a', 0, 960), endBeat: bad as number };
      expect(annotationEntryProblem([], startBad)?.rule).not.toBe('outOfRange');
      expect(annotationEntryProblem([], endBad)?.rule).not.toBe('outOfRange');
      expect(() => createAnnotationStore([startBad])).toThrow(
        /startBeat or endBeat that is not a number/
      );
    }
    expect(annotationEntryProblem([], beat('a', -1, 960))).toMatchObject({ field: 'startBeat' });
  });

  it('annotationEntryProblem reports it before endsBeforeStart and before mixed', () => {
    // Ends before it starts too.
    expect(annotationEntryProblem([], sec('a', 5, -1))).toEqual({
      rule: 'outOfRange',
      annotation: sec('a', 5, -1),
      field: 'end',
    });
    // Of the other kind than the held list too.
    expect(annotationEntryProblem([sec('a', 0, 1)], beat('b', -1, 960))).toMatchObject({
      rule: 'outOfRange',
      field: 'startBeat',
    });
  });

  it('annotationListProblem judges each annotation in order, the range first for each', () => {
    // b and c overlap before d is reached: the list's first problem is theirs.
    expect(
      annotationListProblem([sec('b', 0, 5), sec('c', 1, 2), sec('d', 6, LIMIT)])
    ).toMatchObject({ rule: 'overlap' });
    expect(annotationListProblem([sec('b', 0, 5), sec('d', 6, LIMIT)])).toMatchObject({
      rule: 'outOfRange',
      field: 'end',
    });
  });

  it('annotationEntryProblem and annotationListProblem report it', () => {
    expect(annotationEntryProblem([sec('a', 0, 1)], sec('b', 2, LIMIT))).toMatchObject({
      rule: 'outOfRange',
      field: 'end',
    });
    expect(annotationListProblem([sec('a', 0, 1), beat('b', -1, 2)])).toMatchObject({
      rule: 'outOfRange',
      field: 'startBeat',
    });
    expect(
      annotationProblemMessage({ rule: 'outOfRange', annotation: sec('b', 2, 1e300), field: 'end' })
    ).toBe(
      `annotation "b" has an end of 1e+300; an annotation's times must be from 0 to less than ${LIMIT} seconds (2^22, about 48 days).`
    );
  });
});

describe('the boundary edits stop an end at the limit, as clip edits do (#1141)', () => {
  const LATEST = clipTimeSeconds(CLIP_TIME_LIMIT_UNITS - 1);
  const moveEnd = (
    list: AnnotationData[],
    newTime: number,
    duration = Infinity,
    endLimit?: number
  ) =>
    updateAnnotationBoundaries(
      {
        annotationIndex: 0,
        newTime,
        isDraggingStart: false,
        annotations: list,
        duration,
        linkEndpoints: false,
      },
      endLimit === undefined ? {} : { endLimit }
    );

  it('a seconds-based end stops at the last time below the limit, one the store takes', () => {
    const [moved] = moveEnd([sec('a', LIMIT - 10, LIMIT - 5)], 1e300);
    expect(moved.end).toBe(LATEST);
    expect(isAnnotationTime(moved.end)).toBe(true);
    expect(createAnnotationStore([moved]).getAnnotations()[0].end).toBe(LATEST);
  });

  it('a shorter duration still stops it first, and a time below the limit is left alone', () => {
    expect(moveEnd([sec('a', 0, 1)], 1e300, 20)[0].end).toBe(20);
    expect(moveEnd([sec('a', 0, 1)], LIMIT - 2)[0].end).toBe(LIMIT - 2);
  });

  it('an annotation shorter than the minimum at the limit stays inside it, as one at 0 does (#748)', () => {
    // Starts within the minimum duration (0.1 s) of the limit.
    const [moved] = moveEnd([sec('z', LIMIT - 0.05, LIMIT - 0.01)], LIMIT + 100);
    expect(moved.end).toBe(LATEST);
    expect(createAnnotationStore([moved]).getAnnotations()[0].end).toBe(LATEST);
    // A move to the left keeps it inside too.
    expect(moveEnd([sec('z', LIMIT - 0.05, LIMIT - 0.01)], LIMIT - 0.02)[0].end).toBe(LATEST);
  });

  it('an end never goes below its start, also for a start a hair above the last grid time', () => {
    // The next double above LATEST, on the same grid unit: the store takes it.
    const ABOVE = 4194303.999999997;
    expect(ABOVE).toBeGreaterThan(LATEST);
    expect(isAnnotationTime(ABOVE)).toBe(true);
    for (const newTime of [LIMIT + 5, 0, ABOVE]) {
      const [moved] = moveEnd([sec('z', ABOVE, ABOVE)], newTime);
      expect(moved.end).toBe(ABOVE);
    }
  });

  it('a start moved toward the limit stops the minimum before its end', () => {
    const [moved] = updateAnnotationBoundaries({
      annotationIndex: 0,
      newTime: LIMIT + 5,
      isDraggingStart: true,
      annotations: [sec('a', LIMIT - 10, LATEST)],
      duration: Infinity,
      linkEndpoints: false,
    });
    expect(moved.start).toBe(LATEST - 0.1);
    expect(createAnnotationStore([moved]).getAnnotations()).toHaveLength(1);
  });

  it('endLimit: Infinity (a run in beats) has no limit of its own', () => {
    expect(moveEnd([sec('a', 0, 1)], 1e12, Infinity, Infinity)[0].end).toBe(1e12);
  });
});

describe('formatAnnotationTime: the time both annotation lists print (#1141)', () => {
  it('m:ss.mmm below an hour, h:mm:ss.mmm from an hour, with hours that keep counting', () => {
    expect(formatAnnotationTime(0)).toBe('0:00.000');
    expect(formatAnnotationTime(61.25)).toBe('1:01.250');
    expect(formatAnnotationTime(59.9996)).toBe('1:00.000');
    expect(formatAnnotationTime(3599.9996)).toBe('1:00:00.000');
    expect(formatAnnotationTime(3725.25)).toBe('1:02:05.250');
    expect(formatAnnotationTime(LIMIT - 0.5)).toBe('1165:05:03.500');
  });

  it("is the time ruler's formatter at three digits for every time of 0 or more", () => {
    for (const t of [0.0075, 1.0085, 12.3456, 7322.0004, 1.08e21]) {
      expect(formatAnnotationTime(t)).toBe(formatRulerTime(t, 3));
    }
  });

  it('prints digits, never exponent notation, for a time past the limit', () => {
    expect(formatAnnotationTime(1.08e21)).toBe('300000000000000000:00:00.000');
  });

  it('prints a negative, NaN or infinite time as 0:00.000', () => {
    for (const t of [-0.5, -Infinity, NaN, Infinity])
      expect(formatAnnotationTime(t)).toBe('0:00.000');
  });
});

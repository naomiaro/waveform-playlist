import { describe, it, expect } from 'vitest';
import { resumesAnnotationPlay } from '../annotations/resume';
import type { AnnotationPlayResume } from '../annotations/resume';

const annotation = { start: 2, end: 5 };
const resume = (changes: Partial<AnnotationPlayResume> = {}): AnnotationPlayResume => ({
  pausedAnnotation: annotation,
  start: 3,
  cursor: 3,
  hasEnd: false,
  continuousPlay: false,
  ...changes,
});

describe('resumesAnnotationPlay', () => {
  it('an open-ended play from the cursor inside the paused annotation carries on with it', () => {
    expect(resumesAnnotationPlay(resume())).toBe(true);
  });

  it('includes the start and excludes the end of the annotation', () => {
    expect(resumesAnnotationPlay(resume({ start: 2, cursor: 2 }))).toBe(true);
    expect(resumesAnnotationPlay(resume({ start: 5, cursor: 5 }))).toBe(false);
    expect(resumesAnnotationPlay(resume({ start: 1.999, cursor: 1.999 }))).toBe(false);
  });

  it('nothing paused (or the annotation is gone): a plain play', () => {
    expect(resumesAnnotationPlay(resume({ pausedAnnotation: undefined }))).toBe(false);
  });

  it('a play with an end of its own is plain', () => {
    expect(resumesAnnotationPlay(resume({ hasEnd: true }))).toBe(false);
  });

  it('continuous play on is plain', () => {
    expect(resumesAnnotationPlay(resume({ continuousPlay: true }))).toBe(false);
  });

  it('a play from another position than the cursor is plain, also inside the annotation', () => {
    expect(resumesAnnotationPlay(resume({ start: 4 }))).toBe(false);
  });

  it('reads the annotation as it is now: moved away from the cursor, plain', () => {
    expect(resumesAnnotationPlay(resume({ pausedAnnotation: { start: 3.5, end: 6 } }))).toBe(false);
  });
});

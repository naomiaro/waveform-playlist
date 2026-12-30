import { describe, it, expect } from 'vitest';
import { DEFAULT_TIMELINE_LABEL, timelineLabel, timelineTabIndex } from '../timelineArea';
import * as core from '../index';

const box = (scrollWidth: number, clientWidth: number, scrollHeight = 100, clientHeight = 100) => ({
  scrollWidth,
  clientWidth,
  scrollHeight,
  clientHeight,
});

describe('timeline area', () => {
  it('is exported from the package entry', () => {
    expect(core.DEFAULT_TIMELINE_LABEL).toBe('Timeline');
    expect(core.timelineLabel).toBe(timelineLabel);
    expect(core.timelineTabIndex).toBe(timelineTabIndex);
  });

  it('is a Tab stop while its content is wider than the area', () => {
    expect(timelineTabIndex(box(2000, 800))).toBe(0);
    expect(timelineTabIndex(box(801, 800))).toBe(0);
  });

  it('is a Tab stop while its content is taller than the area', () => {
    expect(timelineTabIndex(box(800, 800, 401, 400))).toBe(0);
  });

  it('is not a Tab stop while everything fits, and stays focusable (-1)', () => {
    expect(timelineTabIndex(box(800, 800))).toBe(-1);
    expect(timelineTabIndex(box(600, 800, 300, 400))).toBe(-1);
    // An area that is not laid out (display: none, not connected) measures 0.
    expect(timelineTabIndex(box(0, 0, 0, 0))).toBe(-1);
  });

  it('names the area with the page text, trimmed, else Timeline', () => {
    expect(DEFAULT_TIMELINE_LABEL).toBe('Timeline');
    expect(timelineLabel('  Takes  ')).toBe('Takes');
    expect(timelineLabel(undefined)).toBe('Timeline');
    expect(timelineLabel(null)).toBe('Timeline');
    expect(timelineLabel('')).toBe('Timeline');
    expect(timelineLabel('   ')).toBe('Timeline');
    expect(timelineLabel(42)).toBe('Timeline');
  });
});

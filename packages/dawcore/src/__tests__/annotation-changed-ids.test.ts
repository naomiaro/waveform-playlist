import { describe, it, expect } from 'vitest';
import type { AnnotationData } from '@waveform-playlist/core';
import { changedIds } from '../annotations/changed-ids';

const a = (id: string, extra: Partial<AnnotationData> = {}): AnnotationData => ({
  id,
  start: 0,
  end: 1,
  lines: ['x'],
  ...extra,
});

describe('changedIds', () => {
  it('values compared, not identity', () => {
    expect(changedIds([a('1'), a('2')], [a('1'), a('2')])).toEqual([]);
  });

  it('lines compared element-wise', () => {
    expect(changedIds([a('1', { lines: ['a', 'b'] })], [a('1', { lines: ['a', 'c'] })])).toEqual([
      '1',
    ]);
    expect(changedIds([a('1', { lines: ['a'] })], [a('1', { lines: ['a', 'b'] })])).toEqual(['1']);
  });

  it('a lone tick change counts', () => {
    expect(changedIds([a('1', { startBeat: 1 / 960 })], [a('1', { startBeat: 2 / 960 })])).toEqual([
      '1',
    ]);
    expect(changedIds([a('1')], [a('1', { endBeat: 4 / 960 })])).toEqual(['1']);
    expect(changedIds([a('1')], [a('1', { startBeat: undefined })])).toEqual([]);
  });

  it('ids only in one list are not changed', () => {
    expect(changedIds([a('1')], [a('2')])).toEqual([]);
    expect(changedIds([a('1'), a('2')], [a('3', { start: 5 }), a('2', { start: 9 })])).toEqual([
      '2',
    ]);
  });

  it('a lone end change counts', () => {
    expect(changedIds([a('1')], [a('1', { end: 2 })])).toEqual(['1']);
  });

  it('lists ids in next order', () => {
    expect(changedIds([a('1'), a('2')], [a('2', { start: 5 }), a('1', { start: 5 })])).toEqual([
      '2',
      '1',
    ]);
  });
});

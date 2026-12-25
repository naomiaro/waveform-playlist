import { describe, it, expect } from 'vitest';
import { selectedTrackAfterAbsence } from '../selectedTrackAbsence';

const holds =
  (...ids: string[]) =>
  (id: string) =>
    ids.includes(id);

describe('selectedTrackAfterAbsence', () => {
  it('is null when the track went meanwhile', () => {
    expect(selectedTrackAfterAbsence('b', true, holds('a'))).toBeNull();
  });

  it('keeps an id whose track is there', () => {
    expect(selectedTrackAfterAbsence('b', true, holds('a', 'b'))).toBe('b');
  });

  it('keeps an id that had no track before', () => {
    expect(selectedTrackAfterAbsence('b', false, holds('a'))).toBe('b');
  });

  it('is null when nothing was selected', () => {
    expect(selectedTrackAfterAbsence(null, false, holds('a'))).toBeNull();
  });
});

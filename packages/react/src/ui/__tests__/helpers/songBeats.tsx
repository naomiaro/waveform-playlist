import React, { useMemo } from 'react';
import { BeatsAndBarsProvider, type ScaleMode } from '../../contexts/BeatsAndBars';
import { MusicalTimeContext } from '../../contexts/MusicalTime';

/** The ruler of a song of one tempo and one time signature. */
export function SongBeats({
  bpm,
  timeSignature: [numerator, denominator] = [4, 4],
  scaleMode,
  children,
}: {
  bpm: number;
  timeSignature?: [number, number];
  scaleMode?: ScaleMode;
  children: React.ReactNode;
}) {
  // One object while nothing changes: a new one draws the ruler again.
  const song = useMemo(
    () => ({ tempos: [{ beat: 0, bpm }], meters: [{ beat: 0, numerator, denominator }] }),
    [bpm, numerator, denominator]
  );
  return (
    <MusicalTimeContext value={song}>
      <BeatsAndBarsProvider scaleMode={scaleMode}>{children}</BeatsAndBarsProvider>
    </MusicalTimeContext>
  );
}

import { beatsAxis, timeAxis, type MusicalTime, type TimelineAxis } from '@waveform-playlist/core';
import '../../beats-axis';

/** Ticks to a beat in the tests' numbers. */
const TICKS_PER_BEAT = 960;

/** `samples-per-pixel` for a beat of 960 ticks over `ticksPerPixel` of them to a pixel. */
export const ticksZoom = (ticksPerPixel: number, rate = 48000): number =>
  (ticksPerPixel * 0.5 * rate) / TICKS_PER_BEAT;

/** An editor that draws bars evenly and shows them, at a beat of 960 / `ticksPerPixel` pixels. */
export const evenBars = (ticksPerPixel = 24, rate = 48000) => ({
  scaleMode: 'beats' as const,
  timelineAxis: 'beats' as const,
  samplesPerPixel: ticksZoom(ticksPerPixel, rate),
});

const FOUR_FOUR = [{ beat: 0, numerator: 4, denominator: 4 }];

/** What a ruler or a grid is given: a song at one zoom. */
export function drawnSong({
  bpm = 120,
  tempos = [{ beat: 0, bpm }],
  meters = FOUR_FOUR,
  timebase = 'beats',
  sampleRate = 48000,
  ticksPerPixel = 24,
  samplesPerPixel = ticksZoom(ticksPerPixel, sampleRate),
}: {
  bpm?: number;
  tempos?: MusicalTime['tempos'];
  meters?: MusicalTime['meters'];
  timebase?: TimelineAxis['timebase'];
  sampleRate?: number;
  ticksPerPixel?: number;
  samplesPerPixel?: number;
} = {}): { axis: TimelineAxis; musicalTime: MusicalTime } {
  const kind = timebase === 'beats' ? beatsAxis : timeAxis;
  return {
    axis: kind.create({ tempos, sampleRate, samplesPerPixel }),
    musicalTime: { tempos, meters },
  };
}

/** The same for the fake editor of an interaction's test. */
export function drawnHost(song: Parameters<typeof drawnSong>[0] = {}) {
  const { axis, musicalTime } = drawnSong(song);
  return { _axis: axis, _musicalTime: musicalTime };
}

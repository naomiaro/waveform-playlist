/**
 * A timeline that spaces beats evenly. Only an app that asks for even bars has this
 * file and `tempoSteps.ts` in its bundle: no other source file may import them.
 */
import { BEAT_UNITS_PER_QUARTER, beatOfUnits, beatUnits } from './beatTime';
import type { TempoChange } from './musicalTime';
import { tempoOf, type SongTempo } from './tempoMap';
import { segmentsBetween, TempoSteps } from './tempoSteps';
import type { PlacedClip, TimelineAxisKind } from './timelineAxis';

/** The tempo the zoom is given for: a beat is half a second of `samplesPerPixel`. */
const SECONDS_PER_BEAT = 60 / 120;

/** Where each song's tempo changes, one for all the clips and views that draw it. */
const stepsOf = new WeakMap<readonly TempoChange[], TempoSteps>();

function stepsFor(tempos: readonly TempoChange[], song: SongTempo): TempoSteps {
  const known = stepsOf.get(tempos);
  if (known) return known;
  const steps = new TempoSteps((units) => song.beatToSeconds(beatOfUnits(units)));
  stepsOf.set(tempos, steps);
  return steps;
}

/** Beats are spaced evenly: bars are as wide at every tempo, and a sound is as wide as its beats. */
export const beatsAxis: TimelineAxisKind = {
  timebase: 'beats',
  create({ tempos, sampleRate, samplesPerPixel }) {
    const song = tempoOf({ tempos });
    const pixelsPerBeat = (SECONDS_PER_BEAT * sampleRate) / samplesPerPixel;
    const unitsPerPixel = BEAT_UNITS_PER_QUARTER / pixelsPerBeat;
    // On the grid first, as the lines of the ruler are: a clip on a line is drawn on its pixel.
    const pixelAtBeat = (beat: number) => beatUnits(beat) / unitsPerPixel;
    const beatAtPixel = (pixel: number) => pixel / pixelsPerBeat;
    const unitsOf = ({ start, duration }: PlacedClip) =>
      [start, start + duration].map((seconds) => beatUnits(song.secondsToBeat(seconds)));
    return {
      sampleRate,
      samplesPerPixel,
      timebase: 'beats',
      pixelAtSeconds: (seconds) => pixelAtBeat(song.secondsToBeat(seconds)),
      secondsAtPixel: (pixel) => song.beatToSeconds(beatAtPixel(pixel)),
      pixelAtBeat,
      beatAtPixel,
      clipBox(clip) {
        const [left, right] = unitsOf(clip).map((units) => Math.round(units / unitsPerPixel));
        return { left, width: right - left };
      },
      clipSegments(clip, positionAt = (seconds) => seconds, length = clip.duration) {
        if (tempos.length < 2) return undefined;
        const [from, to] = unitsOf(clip);
        const steps = stepsFor(tempos, song);
        steps.refresh(unitsPerPixel);
        const points = steps.edges(from, to).map(({ units, seconds }) => ({
          pixel: (units - from) / unitsPerPixel,
          position: positionAt(seconds - clip.start),
        }));
        return segmentsBetween(points, length);
      },
    };
  },
};

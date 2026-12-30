import { computeMusicalTicks, songGrid } from '@waveform-playlist/core';
import type {
  MeterEntry,
  MusicalTickData,
  MusicalTickParams,
  MusicalTime,
  SongGrid,
  TimelineAxis,
} from '@waveform-playlist/core';

const grids = new WeakMap<TimelineAxis, { of: MusicalTime; grid: SongGrid }>();

/** The grid of a song on an axis, the same one while both are: the ruler, the grid and the snap share it. */
export function songGridOf(musicalTime: MusicalTime, axis: TimelineAxis): SongGrid {
  const known = grids.get(axis);
  const { tempos, meters } = musicalTime;
  if (known?.of.tempos === tempos && known.of.meters === meters) return known.grid;
  const grid = songGrid(musicalTime, axis);
  grids.set(axis, { of: musicalTime, grid });
  return grid;
}

let cachedParams: MusicalTickParams | null = null;
let cachedResult: MusicalTickData | null = null;

function meterEntriesMatch(a: readonly MeterEntry[], b: readonly MeterEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].tick !== b[i].tick ||
      a[i].numerator !== b[i].numerator ||
      a[i].denominator !== b[i].denominator
    )
      return false;
  }
  return true;
}

function paramsMatch(a: MusicalTickParams, b: MusicalTickParams): boolean {
  return (
    a.ticksPerPixel === b.ticksPerPixel &&
    a.startPixel === b.startPixel &&
    a.endPixel === b.endPixel &&
    meterEntriesMatch(a.meterEntries, b.meterEntries) &&
    (a.ppqn ?? 960) === (b.ppqn ?? 960) &&
    a.labelCharWidth === b.labelCharWidth &&
    // By identity: two functions cannot be compared by what they return.
    a.pixelOf === b.pixelOf &&
    a.axis === b.axis
  );
}

export function getCachedMusicalTicks(params: MusicalTickParams): MusicalTickData {
  if (cachedParams && cachedResult && paramsMatch(cachedParams, params)) {
    return cachedResult;
  }
  cachedResult = computeMusicalTicks(params);
  cachedParams = {
    ...params,
    meterEntries: params.meterEntries.map((e: MeterEntry) => ({ ...e })),
  };
  return cachedResult;
}

export function clearMusicalTickCache(): void {
  cachedParams = null;
  cachedResult = null;
}

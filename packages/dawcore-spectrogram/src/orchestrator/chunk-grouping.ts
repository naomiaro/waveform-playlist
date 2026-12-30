import type { ClipId } from '@waveform-playlist/core';

export interface ChunkLike {
  chunkIndex: number;
}

export interface RenderableChunkLike extends ChunkLike {
  clipId: ClipId;
  channelIndex: number;
}

/**
 * Group a list of chunks into runs of contiguous chunk indices.
 *
 * Sorts input first (input may be non-monotonic from viewport classification).
 * Returns groups in ascending chunk-index order.
 *
 * Without this, computing FFT for chunks [10, 14, 15, 11] would compute a
 * single FFT spanning chunks 10–15 (~96K frames / 4.5s of audio) instead of
 * two smaller FFTs (10–11, 14–15) totaling ~32K frames.
 */
export function groupContiguousChunks<T extends ChunkLike>(chunks: T[]): T[][] {
  if (chunks.length === 0) return [];

  const sorted = [...chunks].sort((a, b) => a.chunkIndex - b.chunkIndex);
  const groups: T[][] = [];
  let current: T[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1].chunkIndex;
    const curr = sorted[i].chunkIndex;
    if (curr === prev + 1) {
      current.push(sorted[i]);
    } else {
      groups.push(current);
      current = [sorted[i]];
    }
  }
  groups.push(current);
  return groups;
}

/**
 * Group render canvases into runs of contiguous chunk indices, partitioned by
 * `(clipId, channelIndex)` first.
 *
 * A track's canvases span multiple channels (one <daw-spectrogram> per channel,
 * chunk indices shared) and multiple clips (chunk indices restart at 0 per
 * clip). Grouping by chunk index alone interleaves them — e.g. stereo
 * [ch0k0, ch1k0, ch0k1, ch1k1] yields the mixed group [ch1k0, ch0k1], which
 * renderGroup then routes to a single channel's worker with a single clip's
 * FFT data (issue #553).
 */
export function groupRenderableChunks<T extends RenderableChunkLike>(chunks: T[]): T[][] {
  const partitions = new Map<string, T[]>();
  for (const chunk of chunks) {
    const key = chunk.clipId + ' ' + chunk.channelIndex;
    const list = partitions.get(key) ?? [];
    list.push(chunk);
    partitions.set(key, list);
  }

  const groups: T[][] = [];
  for (const partition of partitions.values()) {
    groups.push(...groupContiguousChunks(partition));
  }
  return groups;
}

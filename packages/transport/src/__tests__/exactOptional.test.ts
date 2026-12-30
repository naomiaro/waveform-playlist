import { join } from 'node:path';
import { expect, it } from 'vitest';
import { exactOptionalErrors } from '../../../../scripts/build/exact-optional-check.mjs';

const src = join(import.meta.dirname, '..');

// An app with `exactOptionalPropertyTypes` refuses a `?: number` that is undefined.
it('the native adapter is a PlayoutAdapter there, and takes latencies that are not given', () => {
  const errors = exactOptionalErrors(
    src,
    `import type { PlayoutAdapter } from '@waveform-playlist/engine';
    import type { NativePlayoutAdapter, NativePlayoutAdapterOptions } from './adapter';
    export const plays = (adapter: NativePlayoutAdapter): PlayoutAdapter => adapter;
    export const clear = (adapter: NativePlayoutAdapter) => {
      adapter.outputLatency = undefined;
      adapter.roundTripLatency = undefined;
    };
    export const options: NativePlayoutAdapterOptions = {
      outputLatency: undefined, roundTripLatency: undefined,
    };`
  );
  expect(errors).toEqual([]);
}, 60_000);

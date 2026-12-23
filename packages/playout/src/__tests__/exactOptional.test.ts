import { join } from 'node:path';
import { expect, it } from 'vitest';
import { exactOptionalErrors } from '../../../../scripts/build/exact-optional-check.mjs';

const src = join(import.meta.dirname, '..');

// An app with `exactOptionalPropertyTypes` refuses a `?: number` that is undefined.
it('the Tone.js adapter is a PlayoutAdapter there, and takes latencies that are not given', () => {
  const errors = exactOptionalErrors(
    src,
    `import type { PlayoutAdapter } from '@waveform-playlist/engine';
    import type { ToneAdapter, ToneAdapterOptions } from './TonePlayoutAdapter';
    export const plays = (adapter: ToneAdapter): PlayoutAdapter => adapter;
    export const clear = (adapter: ToneAdapter) => {
      adapter.outputLatency = undefined;
      adapter.roundTripLatency = undefined;
    };
    export const options: ToneAdapterOptions = { outputLatency: undefined, roundTripLatency: undefined };
    export const custom: Partial<PlayoutAdapter> = {
      outputLatency: undefined, roundTripLatency: undefined, contextOutputLatency: undefined,
    };`
  );
  expect(errors).toEqual([]);
}, 60_000);

it('the check has the option on: undefined for an optional member is refused', () => {
  const errors = exactOptionalErrors(src, 'export const a: { b?: number } = { b: undefined };');
  expect(errors).toEqual([expect.stringMatching(/^TS2375: .*exactOptionalPropertyTypes/)]);
}, 60_000);

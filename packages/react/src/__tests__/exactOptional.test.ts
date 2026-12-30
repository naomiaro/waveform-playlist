import { join } from 'node:path';
import { expect, it } from 'vitest';
import { exactOptionalErrors } from '../../../../scripts/build/exact-optional-check.mjs';

const src = join(import.meta.dirname, '..');

// An app with `exactOptionalPropertyTypes` refuses a `?: number` that is undefined.
it('useToneAdapter takes latencies and a ppqn that are not given there', () => {
  const errors = exactOptionalErrors(
    src,
    `import type { UseToneAdapterOptions } from './playout/useToneAdapter';
    export const options: UseToneAdapterOptions = {
      outputLatency: undefined, roundTripLatency: undefined, ppqn: undefined,
    };`
  );
  expect(errors).toEqual([]);
}, 60_000);

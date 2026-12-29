// The two entries of the package are built apart, so each has its own copy of the
// registry's module: what one leaves, the other finds.
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { beatsAxis } from '@waveform-playlist/core';
import { afterEach, expect, it, vi } from 'vitest';

const copy = () => {
  vi.resetModules();
  return import('../utils/beats-axis-registry');
};

afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[Symbol.for('@dawcore/components/beats-axis')];
});

it('even bars registered by one copy are found by another, in either order', async () => {
  const editors = await copy();
  const entry = await copy();
  expect(entry).not.toBe(editors);
  const told = vi.fn();
  const notTold = vi.fn();
  editors.whenBeatsAxis(told);
  editors.whenBeatsAxis(notTold)();
  expect(editors.registeredBeatsAxis()).toBeNull();
  entry.registerBeatsAxis(beatsAxis);
  entry.registerBeatsAxis({ ...beatsAxis });
  expect(editors.registeredBeatsAxis()).toBe(beatsAxis);
  expect((await copy()).registeredBeatsAxis()).toBe(beatsAxis);
  expect(told).toHaveBeenCalledTimes(1);
  expect(notTold).not.toHaveBeenCalled();
});

it('the build does not split: a split CommonJS file keeps `import.meta` and does not load', () => {
  const config = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), '../../tsup.config.ts'),
    'utf8'
  );
  expect(config).toMatch(/^ {2}splitting: false,$/m);
});

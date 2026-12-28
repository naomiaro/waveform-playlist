// Each place where a page can still say a tick reaches core's warning.
import { beforeEach, expect, it, vi } from 'vitest';

const warnOfOldTicks = vi.hoisted(() => vi.fn());
vi.mock('@waveform-playlist/core', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@waveform-playlist/core')>()),
  warnOfOldTicks,
}));

import type { DawAnnotationElement } from '../elements/daw-annotation';
import '../elements/daw-annotation';

beforeEach(() => warnOfOldTicks.mockClear());

it.each([
  ['start-tick', 'startTick'],
  ['end-tick', 'endTick'],
])('%s, and %s set from code', (attribute, field) => {
  const written = document.createElement('daw-annotation') as DawAnnotationElement;
  written.setAttribute(attribute, '3840');
  written.toAnnotationData();
  expect(warnOfOldTicks.mock.lastCall?.[0]).toMatchObject({ [field]: '3840' });

  const set = document.createElement('daw-annotation') as DawAnnotationElement;
  Object.assign(set, { [field]: 960 });
  set.toAnnotationData();
  expect(warnOfOldTicks.mock.lastCall?.[0]).toMatchObject({ [field]: 960 });
});

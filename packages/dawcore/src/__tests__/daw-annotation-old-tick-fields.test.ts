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
  const el = document.createElement('daw-annotation') as DawAnnotationElement;
  el.setAttribute(attribute, '3840');
  expect(warnOfOldTicks.mock.calls).toEqual([[{ [field]: '3840' }, 'annotation']]);
  el.removeAttribute(attribute);
  expect(warnOfOldTicks).toHaveBeenLastCalledWith({ [field]: null }, 'annotation');
  Object.assign(el, { [field]: 960 });
  expect(warnOfOldTicks).toHaveBeenLastCalledWith({ [field]: 960 }, 'annotation');
  expect('startTick' in el.toAnnotationData()).toBe(false);
});

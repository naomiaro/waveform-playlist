import { vi } from 'vitest';

/**
 * Gives every `WaveformFrame` scroll area (`[data-scroll-container]`) a
 * `clientWidth`, as a browser would: jsdom lays nothing out and answers 0.
 *
 * The scroll viewport measures the scroll area when the frame mounts, so with
 * jsdom's 0 nothing would be visible and the store would ask for a frame to
 * announce the new width. The default is the width the store starts from
 * (`window.innerWidth`), so the first measurement changes nothing. Other
 * elements keep jsdom's answer. Undone by `vi.restoreAllMocks()`.
 */
export function giveScrollAreasAWidth(width: number = window.innerWidth): void {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth')?.get;
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockImplementation(function (
    this: HTMLElement
  ) {
    if (this.hasAttribute('data-scroll-container')) return width;
    return original ? original.call(this) : 0;
  });
}

import { html, render } from 'lit';
import { repeat } from 'lit/directives/repeat.js';
import type { Announcement, Announcer } from '@waveform-playlist/core';

const messages = (held: readonly Announcement[]) =>
  repeat(
    held,
    ({ id }) => id,
    ({ text }) => html`<div>${text}</div>`
  );

/**
 * The editor's two live regions (WCAG 4.1.3), as an element its template holds
 * from the first render, empty: a region that arrives with its text is not
 * read. Drawn on their own, so that a message does not render the editor. Each
 * message is an element that is added, so the same words twice are read twice,
 * and only what is added is read (`aria-atomic`).
 */
export function announcementRegions(announcer: Announcer): HTMLElement {
  const element = document.createElement('div');
  element.className = 'announcements';
  const draw = () => {
    const { polite, assertive } = announcer.regions.getSnapshot();
    render(
      html`<div aria-live="polite" aria-atomic="false" aria-relevant="additions">
          ${messages(polite)}
        </div>
        <div aria-live="assertive" aria-atomic="false" aria-relevant="additions">
          ${messages(assertive)}
        </div>`,
      element
    );
  };
  announcer.regions.subscribe(draw);
  draw();
  return element;
}

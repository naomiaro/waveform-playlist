import React, { useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { createAnnouncer } from '@waveform-playlist/core';
import type { Announcement, AnnouncementText, Announcer } from '@waveform-playlist/core';
import { ScreenReaderOnly } from '@waveform-playlist/ui-components';
import { warnOnce } from '../components/partWarnings';

/** The one announcer of a provider. It reads the `announcementText` of the latest commit. */
export function useAnnouncer(text: Partial<AnnouncementText> | undefined): Announcer {
  const textRef = useRef(text);
  useLayoutEffect(() => {
    textRef.current = text;
  });
  const [announcer] = useState(() =>
    createAnnouncer({
      text: () => textRef.current,
      onTextProblem: (name, detail) => {
        try {
          if (process.env.NODE_ENV !== 'production') {
            warnOnce(
              `announcementText.${name} ${detail}; the default is used.`,
              `announcement-text:${name}`
            );
          }
        } catch {
          // No `process` (no bundler): a production page.
        }
      },
    })
  );
  return announcer;
}

const messages = (held: readonly Announcement[]) =>
  held.map(({ id, text }) => <div key={id}>{text}</div>);

/**
 * The provider's two live regions (WCAG 4.1.3). In the page from the first
 * render, empty: a region that arrives with its text is not read. Each message
 * is an element that is added, so the same words twice are read twice, and
 * only what is added is read (`aria-atomic`). Drawn where the provider is, not
 * moved to the end of the page: in an open dialog, only what is inside it is
 * read, and the language is that of the page around it.
 */
export const AnnouncementRegions: React.FC<{ announcer: Announcer }> = ({ announcer }) => {
  const { subscribe, getSnapshot } = announcer.regions;
  const { polite, assertive } = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return (
    <ScreenReaderOnly as="div" data-announcements="">
      <div aria-live="polite" aria-atomic="false" aria-relevant="additions">
        {messages(polite)}
      </div>
      <div aria-live="assertive" aria-atomic="false" aria-relevant="additions">
        {messages(assertive)}
      </div>
    </ScreenReaderOnly>
  );
};

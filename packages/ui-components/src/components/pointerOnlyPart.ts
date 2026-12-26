import type { MouseEvent } from 'react';
import { isMainButtonPress } from '@waveform-playlist/core';

/**
 * A part of a clip that is dragged (its header, a trim handle) is for the
 * pointer only: the clip's box is what the keyboard and a screen reader reach
 * (#1113), and the panel does the same edits with buttons. Written before
 * dnd-kit reads the element: its Accessibility plugin adds a button role, a
 * Tab stop, a role description and keyboard instructions only where the
 * attribute is missing, and it is on under a drag provider that keeps
 * dnd-kit's default plugins (an app's own, or none at all; #1112).
 */
export const POINTER_ONLY = {
  tabIndex: -1,
  role: 'none',
  'aria-roledescription': '',
  'aria-describedby': '',
} as const;

/**
 * A press on such a part puts the focus on the clip's box, not on the part,
 * where a screen reader would lose it. With no box to take it (a clip that is
 * no option) the focus stays where it was. dnd-kit starts its drag from
 * `pointerdown`, which this does not touch.
 */
export const focusClipBox = (event: MouseEvent<HTMLElement>) => {
  event.preventDefault();
  if (!isMainButtonPress(event)) return;
  const box = event.currentTarget.closest<HTMLElement>('[data-clip-option]');
  box?.focus({ preventScroll: true });
};

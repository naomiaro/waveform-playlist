/**
 * Loading Badge
 *
 * The example pages' loading text, drawn as a small badge over a corner of
 * the editor (or of a box the page chooses, see `placement`). It takes no
 * layout space, so its appearing and
 * disappearing moves nothing on the page: a layout change that moves the
 * editor during a clip drag leaves the dragged clip behind until the release.
 *
 * Put the editor inside `<LoadingBadgeFrame>` (its positioning parent) and
 * the badge next to it. The status region stays mounted and the badge is
 * rendered into it only while `active`, so a screen reader announces the
 * text when it appears and when it changes. The badge takes no pointer
 * input: a press or a drag under it reaches the waveform.
 */

import React from 'react';
import styled from 'styled-components';

/**
 * Where the badge sits in its frame.
 * - `editor` (default): the frame wraps an editor with a timescale. Below the
 *   default 30 px timescale and the 22 px clip header of the first track, so
 *   the badge covers neither: it sits over the first track's waveform.
 * - `editor-no-timescale`: the frame wraps an editor with no timescale and no
 *   clip headers: the top-right corner of the first track's waveform.
 * - `box-corner`: the top-right corner of a padded box (16 px padding).
 */
export type LoadingBadgePlacement = 'editor' | 'editor-no-timescale' | 'box-corner';

const PLACEMENTS: Record<LoadingBadgePlacement, React.CSSProperties> = {
  editor: { top: '60px', right: '8px' },
  'editor-no-timescale': { top: '8px', right: '8px' },
  'box-corner': { top: '10px', right: '12px' },
};

/** Above the waveform, playhead and selection layers of the editor. */
const BADGE_Z_INDEX = 110;

export const LoadingBadgeFrame = styled.div`
  position: relative;
`;

const Region = styled.div`
  position: absolute;
  z-index: ${BADGE_Z_INDEX};
  pointer-events: none;
`;

const Badge = styled.span`
  display: inline-block;
  padding: 0.125rem 0.5rem;
  border: 1px solid var(--ifm-color-emphasis-300, #dadde1);
  border-radius: 0.25rem;
  background: var(--ifm-background-surface-color, #ffffff);
  color: var(--ifm-color-emphasis-800, #444950);
  font-family: 'Courier New', monospace;
  font-size: 0.8rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
`;

interface LoadingBadgeProps {
  /** Whether something is loading: the badge is drawn only then. */
  active: boolean;
  /** Where in its frame the badge sits. Default `editor`. */
  placement?: LoadingBadgePlacement;
  children: React.ReactNode;
}

/** How long the empty status region is on the page before the badge is drawn. */
const REGION_SETTLE_MS = 100;

/**
 * Render it unconditionally, outside any condition that mounts the editor,
 * so the status region exists before its text does.
 *
 * The badge is drawn only once the empty region has been on the page for a
 * moment: a page that starts loading at its first render would otherwise add
 * the region with its text already in it, and a status region that arrives
 * with its text is not announced. A later render of the same frame is not
 * enough, the browser can hand both changes to the screen reader as one.
 */
export const LoadingBadge: React.FC<LoadingBadgeProps> = ({
  active,
  placement = 'editor',
  children,
}) => {
  const [regionMounted, setRegionMounted] = React.useState(false);
  React.useEffect(() => {
    const timer = setTimeout(() => setRegionMounted(true), REGION_SETTLE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <Region role="status" style={PLACEMENTS[placement]}>
      {regionMounted && active ? <Badge>{children}</Badge> : null}
    </Region>
  );
};

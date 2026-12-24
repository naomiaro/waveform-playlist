import { PureComponent, type RefObject } from 'react';
import { createRowFocus, type RowFocus } from '@waveform-playlist/core';

/** Where the focus is in one controls column, shared by its slots. */
export interface ColumnFocus {
  readonly rows: RowFocus;
  /** True while the focus of a removed track is put on another one's control. */
  isMoving: boolean;
  /** The track whose slot a reorder drag moves in the page, outside React. */
  draggedTrackId: string | null;
}

export function createColumnFocus(): ColumnFocus {
  const columnFocus: ColumnFocus = {
    rows: createRowFocus((id) => id === columnFocus.draggedTrackId),
    isMoving: false,
    draggedTrackId: null,
  };
  return columnFocus;
}

export interface FocusAfterTrackRemovalProps {
  /** The tracks drawn, the same array until they change. */
  tracks: ReadonlyArray<{ readonly id: string }>;
  columnFocus: ColumnFocus;
  /** The element that holds the slots. */
  columnRef: RefObject<HTMLElement | null>;
  /** The scroll area of the view, for when no track is left. */
  getTimeline: (() => HTMLElement | null) | undefined;
}

const idsOf = (tracks: FocusAfterTrackRemovalProps['tracks']) => tracks.map(({ id }) => id);

/**
 * Draws nothing. When a track leaves with the focus in its panel (its own
 * button, an Undo, the app), the focus goes to the same control of the next
 * track (core's `createRowFocus`, #1115), and no longer to `<body>`.
 *
 * A class: `getSnapshotBeforeUpdate` is the one place that sees the page as it
 * is just before React takes the slot out. An effect's cleanup also runs for
 * StrictMode and a hidden `<Activity>`, which remove no track.
 */
export class FocusAfterTrackRemoval extends PureComponent<FocusAfterTrackRemovalProps> {
  getSnapshotBeforeUpdate(previous: FocusAfterTrackRemovalProps): boolean {
    return previous.tracks !== this.props.tracks && this.props.columnFocus.rows.isHeld();
  }

  componentDidUpdate(
    previous: FocusAfterTrackRemovalProps,
    _state: unknown,
    wasInColumn: boolean
  ): void {
    if (!wasInColumn) return;
    const { tracks, columnFocus, columnRef, getTimeline } = this.props;
    const slots = [...(columnRef.current?.children ?? [])];
    const slotOf = (id: string) =>
      slots.find((slot) =>
        [...slot.children].some((body) => (body as HTMLElement).dataset.trackControls === id)
      );
    columnFocus.isMoving = true;
    try {
      columnFocus.rows.move(idsOf(previous.tracks), idsOf(tracks), slotOf, getTimeline?.());
    } finally {
      columnFocus.isMoving = false;
    }
  }

  render() {
    return null;
  }
}

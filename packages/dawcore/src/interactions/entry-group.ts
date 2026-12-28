import type { Arrangement } from '@waveform-playlist/engine';

/** The queued tracks of one call (a drop, `loadFiles()`, `loadMidi()`), which enter together. */
export interface EntryGroup {
  /** They are one undo step (#994), unless `false`: the page's own content. */
  readonly undoable?: boolean;
  /** Called before the first of them enters, in the same transaction. When it throws, none enters. */
  readonly beforeEntry?: (arrangement: Arrangement) => void;
}

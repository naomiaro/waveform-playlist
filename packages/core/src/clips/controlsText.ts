import { readableText } from '../trackControlText';

/**
 * The words of the panel that edits the selected clip without a drag, the same
 * in both editors (React's `<ClipControls text>`, dawcore's
 * `editor.clipControlsText`). Each button shows its whole name, so a
 * voice-control user can say what they see.
 */
export interface ClipControlsText {
  /** The spoken name of the panel. */
  readonly label: string;
  /** Shown in the place of the clip's name while no clip is selected. */
  readonly noClip: string;
  /** Shown and spoken for a clip and a track with an empty name. */
  readonly untitledTrack: string;
  /** The field of the clip's start: typing there moves the clip. */
  readonly start: string;
  /** The field of the clip's length: typing there trims its end. */
  readonly length: string;
  /** Shown and spoken below a field whose text is not a time. */
  readonly notATime: string;
  readonly moveEarlier: string;
  readonly moveLater: string;
  readonly trimStartEarlier: string;
  readonly trimStartLater: string;
  readonly trimEndEarlier: string;
  readonly trimEndLater: string;
  readonly removeClip: string;
}

/** The English defaults of {@link ClipControlsText}. */
export const DEFAULT_CLIP_CONTROLS_TEXT: ClipControlsText = Object.freeze({
  label: 'Selected clip',
  noClip: 'No clip selected',
  untitledTrack: 'Untitled',
  start: 'Start',
  length: 'Length',
  notATime: 'Not a time. Write it like 1:23.500',
  moveEarlier: 'Move earlier',
  moveLater: 'Move later',
  trimStartEarlier: 'Trim start earlier',
  trimStartLater: 'Trim start later',
  trimEndEarlier: 'Trim end earlier',
  trimEndLater: 'Trim end later',
  removeClip: 'Remove clip',
});

/**
 * An app's words over the English ones. A text that is blank, left out or (from
 * plain JavaScript) not a string is said in English: a control needs a name.
 */
export function clipControlsText(given?: Partial<ClipControlsText> | null): ClipControlsText {
  const names = Object.keys(DEFAULT_CLIP_CONTROLS_TEXT) as (keyof ClipControlsText)[];
  const texts = names.map((name) => {
    const text: unknown = given?.[name];
    const shown = typeof text === 'string' ? readableText(text) : undefined;
    return [name, shown ?? DEFAULT_CLIP_CONTROLS_TEXT[name]];
  });
  return Object.fromEntries(texts) as ClipControlsText;
}

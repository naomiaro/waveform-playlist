import { LitElement, css } from 'lit';
import { property } from 'lit/decorators.js';
import {
  createAnnouncer,
  type AnnounceOptions,
  type AnnouncementText,
} from '@waveform-playlist/core';
import { announcementRegions } from '../interactions/announcement-regions';
import { warnOnce } from '../utils/transport-capability';

/** For the `static styles` of each element that extends `AnnouncingElement`. */
export const announcementStyles = css`
  /* For a screen reader only: not display: none, which removes it for that too. */
  .announcements {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
`;

/**
 * An element that tells a screen reader what happened (`<daw-editor>`,
 * `<daw-player>`): one announcer of core's, its two live regions, and what a
 * page sets and calls. `render()` draws `_announcementRegions`.
 */
export abstract class AnnouncingElement extends LitElement {
  /** @internal What the element says to a screen reader. */
  readonly _announcements = createAnnouncer({
    text: () => this._announcementTextValue,
    onTextProblem: (name, detail) =>
      warnOnce(this, '[dawcore] announcementText.' + name + ' ' + detail + '; the default is used'),
  });
  protected readonly _announcementRegions = announcementRegions(this._announcements);

  /**
   * The words announced to a screen reader when something happened that is not
   * where the focus is: a pause, a stop, audio that loaded or failed to, and in
   * `<daw-editor>` an edit, an undo, a finished export (core's
   * `AnnouncementText`). A key left out is said in English; a function that
   * returns `''` silences its message. Read for each message.
   */
  @property({ attribute: false, noAccessor: true })
  get announcementText(): Partial<AnnouncementText> | undefined {
    return this._announcementTextValue;
  }
  set announcementText(value: Partial<AnnouncementText> | undefined) {
    this._announcementTextValue = value;
  }
  private _announcementTextValue: Partial<AnnouncementText> | undefined = undefined;

  /**
   * Say a message to a screen reader through the element's live regions.
   * `assertive` interrupts what is being read: for failures only.
   */
  announce(message: string, options?: AnnounceOptions): void {
    this._announcements.announce(message, options);
  }
}

import { html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { ignoreHeldEnter } from '@waveform-playlist/core';
import { DawTransportButton } from './daw-transport-button';
import { TransportStateController } from '../controllers/transport-state-controller';

/**
 * One button for Play and Pause (#726). Its label names what a press does:
 * the `play` slot ("Play") while stopped or paused, the `pause` slot
 * ("Pause") while playing and while a play waits for the audio, which a press
 * then cancels; no `aria-pressed`. Play is the Space shortcut's
 * play (`togglePlayPause()`): the highlighted selection, else from the cursor;
 * a target without that method gets `play()`. During a take, one that is
 * starting included, it shows the `pause` slot and is unavailable: a take
 * cannot be paused, and `<daw-stop-button>` ends it (#1294). It is unavailable
 * too while a press would not play (the target's `canPlay` is false: a
 * `<daw-editor>` before its first ready, #1203). Unavailable, the inner
 * button gets `aria-disabled="true"`, keeps focus, ignores a press, and the
 * click stops at it. A target without `canPlay` counts as able to play. A held
 * Enter presses it once, as the shortcuts ignore a held key.
 *
 * ```html
 * <daw-play-pause-button>
 *   <span slot="play">Lecture</span>
 *   <span slot="pause">Pause</span>
 * </daw-play-pause-button>
 * ```
 */
@customElement('daw-play-pause-button')
export class DawPlayPauseButtonElement extends DawTransportButton {
  private readonly _transport = new TransportStateController(this, () => this.target);

  constructor() {
    super();
    this.addEventListener('keydown', ignoreHeldEnter, { capture: true });
  }

  protected override get _unavailable(): boolean {
    const { recording, canPlay } = this._transport.state;
    return super._unavailable || recording || (!this._isPausable && !canPlay);
  }

  /** Something plays, or was asked to and waits for the audio: a press pauses it. */
  private get _isPausable(): boolean {
    const { phase, starting } = this._transport.state;
    return phase === 'playing' || starting;
  }

  /** Names what a press does. */
  private _label() {
    const { recording } = this._transport.state;
    if (recording || this._isPausable) return html`<slot name="pause">Pause</slot>`;
    return html`<slot name="play">Play</slot>`;
  }

  render() {
    return html`
      <button
        part="button"
        aria-disabled=${this._unavailable ? 'true' : nothing}
        @click=${this._onClick}
      >
        ${this._label()}
      </button>
    `;
  }

  private _onClick() {
    const target = this.target;
    if (!target) {
      console.warn(
        '[dawcore] <daw-play-pause-button> has no target. Check <daw-transport for="..."> references a valid <daw-editor> id.'
      );
      return;
    }
    // The target's own getters decide where it has them (a press does what
    // the target is ready for); a duck-typed target without them is read from
    // its events.
    const state = this._transport.state;
    const playing =
      (typeof target.isPlaying === 'boolean' ? target.isPlaying : state.phase === 'playing') ||
      (typeof target.isStarting === 'boolean' ? target.isStarting : state.starting);
    // A take that no event told of: with an arrangement its takes say it.
    if (!target.arrangement && target.isRecording === true) return;
    if (playing) {
      target.pause();
    } else if (typeof target.togglePlayPause === 'function') {
      // As Space: an editor plays its highlighted selection, else from the cursor.
      target.togglePlayPause();
    } else {
      target.play();
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-play-pause-button': DawPlayPauseButtonElement;
  }
}

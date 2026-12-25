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
 * a target without that method gets `play()`. During a take, which cannot be
 * paused, it shows the `stop` slot ("Stop"): a press ends and saves the take
 * and stops playback, as `<daw-stop-button>` does, and cancels one that is
 * still starting (#1294). While a press would not play (the target's `canPlay` is false: a
 * `<daw-editor>` before its first ready, #1203) it is unavailable: the inner
 * button gets `aria-disabled="true"`, keeps focus, ignores a press, and the
 * click stops at it. A target without `canPlay` counts as able to play. A held
 * Enter presses it once, as the shortcuts ignore a held key.
 *
 * ```html
 * <daw-play-pause-button>
 *   <span slot="play">Lecture</span>
 *   <span slot="pause">Pause</span>
 *   <span slot="stop">Arrêt</span>
 * </daw-play-pause-button>
 * ```
 */
@customElement('daw-play-pause-button')
export class DawPlayPauseButtonElement extends DawTransportButton {
  private readonly _transport = new TransportStateController(this, () => this.target);

  constructor() {
    super();
    this.addEventListener('keydown', ignoreHeldEnter);
  }

  protected override get _unavailable(): boolean {
    // Only a press that would play waits for `canPlay`.
    const { recording, canPlay } = this._transport.state;
    return super._unavailable || (!recording && !this._isPausable && !canPlay);
  }

  /** Something plays, or was asked to and waits for the audio: a press pauses it. */
  private get _isPausable(): boolean {
    const { phase, starting } = this._transport.state;
    return phase === 'playing' || starting;
  }

  /** Names what a press does. */
  private _label() {
    const { recording } = this._transport.state;
    if (recording) return html`<slot name="stop">Stop</slot>`;
    if (this._isPausable) return html`<slot name="pause">Pause</slot>`;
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

  private _onClick(event: Event) {
    // Follow a swapped target, and an editor given another arrangement, before
    // deciding (a key press brings no pointerenter).
    this._transport.sync();
    this._transport.refreshCanPlay();
    if (this._unavailable) {
      event.stopPropagation();
      return;
    }
    const target = this.target;
    if (!target) {
      console.warn(
        '[dawcore] <daw-play-pause-button> has no target. Check <daw-transport for="..."> references a valid <daw-editor> id.'
      );
      return;
    }
    // Make sure the state listeners exist for a target found only now
    // (a programmatic click that no render preceded).
    this._transport.sync();
    // The target's own getters decide where it has them (a press does what
    // the target is ready for); a duck-typed target without them is read from
    // its events.
    const state = this._transport.state;
    const playing =
      (typeof target.isPlaying === 'boolean' ? target.isPlaying : state.phase === 'playing') ||
      (typeof target.isStarting === 'boolean' ? target.isStarting : state.starting);
    // With an arrangement its takes say it; else the target's own getter, as below.
    if (state.recording || (!target.arrangement && target.isRecording === true)) {
      target.stop();
    } else if (playing) {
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

import { html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { DawTransportButton } from './daw-transport-button';
import { TransportStateController } from '../controllers/transport-state-controller';

/**
 * One button for Play and Pause (#726). Its label names what a press does:
 * the `play` slot ("Play") while stopped or paused, the `pause` slot
 * ("Pause") while playing; no `aria-pressed`. Play is the Space shortcut's
 * play (`togglePlayPause()`): the highlighted selection, else from the cursor;
 * a target without that method gets `play()`. During a recording it pauses
 * and resumes the take (`togglePauseRecording`), and a paused take shows
 * "Play". While a press would not play (the target's `canPlay` is false: a
 * `<daw-editor>` before its first ready, #1203) it is unavailable: the inner
 * button gets `aria-disabled="true"`, keeps focus, ignores a press, and the
 * click stops at it. A target without `canPlay` counts as able to play.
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

  /** True when a press pauses (playing, or a take that is not paused). */
  private get _pausing(): boolean {
    const { phase, recording, recordingPaused } = this._transport.state;
    return recording ? !recordingPaused : phase === 'playing';
  }

  protected override get _unavailable(): boolean {
    // A take (paused or not) is paused and resumed whatever the playlist's
    // ready: only a press that would play waits for `canPlay`.
    const { recording, canPlay } = this._transport.state;
    return super._unavailable || (!recording && !this._pausing && !canPlay);
  }

  render() {
    return html`
      <button
        part="button"
        aria-disabled=${this._unavailable ? 'true' : nothing}
        @click=${this._onClick}
      >
        ${this._pausing
          ? html`<slot name="pause">Pause</slot>`
          : html`<slot name="play">Play</slot>`}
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
    const recording =
      typeof target.isRecording === 'boolean' ? target.isRecording : state.recording;
    const playing =
      typeof target.isPlaying === 'boolean' ? target.isPlaying : state.phase === 'playing';
    if (recording && typeof target.togglePauseRecording === 'function') {
      // Mid-recording, pause the TAKE: pausing only the transport would leave
      // the worklet capturing. The recording events update the label.
      target.togglePauseRecording();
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

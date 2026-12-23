import { html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { DawTransportButton } from './daw-transport-button';
import { TransportStateController } from '../controllers/transport-state-controller';

/**
 * Stops playback, and a recording (#726: available while playing, while
 * paused, while a play waits for the audio and during a recording). While stopped it is unavailable: the inner
 * button gets `aria-disabled="true"`, keeps focus, ignores a press, and the
 * click stops at it, as a disabled button's does.
 */
@customElement('daw-stop-button')
export class DawStopButtonElement extends DawTransportButton {
  private readonly _transport = new TransportStateController(this, () => this.target);

  protected override get _unavailable(): boolean {
    const { phase, starting, recording } = this._transport.state;
    return phase === 'stopped' && !starting && !recording;
  }

  render() {
    return html`
      <button
        part="button"
        aria-disabled=${this._unavailable ? 'true' : nothing}
        @click=${this._onClick}
      >
        <slot>Stop</slot>
      </button>
    `;
  }

  private _onClick(event: Event) {
    // The target may have been swapped since the last render (a replaced
    // editor, a new `for`), and a key press brings no pointerenter: follow
    // it before deciding (#726).
    this._transport.sync();
    if (this._unavailable) {
      event.stopPropagation();
      return;
    }
    const target = this.target;
    if (!target) {
      console.warn(
        '[dawcore] <daw-stop-button> has no target. Check <daw-transport for="..."> references a valid <daw-editor> id.'
      );
      return;
    }
    // The editor's stop() ends a running take too (#1294).
    try {
      target.stop();
    } catch (err) {
      console.warn('[dawcore] stop failed: ' + String(err));
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-stop-button': DawStopButtonElement;
  }
}

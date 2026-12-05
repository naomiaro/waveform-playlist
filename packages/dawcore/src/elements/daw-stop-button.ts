import { html, nothing } from 'lit';
import { customElement } from 'lit/decorators.js';
import { DawTransportButton } from './daw-transport-button';
import { TransportStateController } from '../controllers/transport-state-controller';

/**
 * Stops playback, and a recording (#726: available while playing, while
 * paused and during a recording). While stopped it is unavailable: the inner
 * button gets `aria-disabled="true"`, keeps focus, ignores a press, and the
 * click stops at it, as a disabled button's does.
 */
@customElement('daw-stop-button')
export class DawStopButtonElement extends DawTransportButton {
  private readonly _transport = new TransportStateController(this, () => this.target);

  protected override get _unavailable(): boolean {
    const { phase, recording } = this._transport.state;
    return phase === 'stopped' && !recording;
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
    // When recording: await stopRecording (which awaits the worklet's
    // done ack) BEFORE calling editor.stop(). Calling stop() in parallel
    // disrupts the audio thread mid-handshake — engine.stop() can pause
    // worklet rendering, which prevents the done message from arriving.
    // ALWAYS run stop() afterward (even if stopRecording rejected), so the
    // engine cleans up; wrap stop() in try/catch since it's synchronous
    // void and can throw.
    if (target.isRecording) {
      target
        .stopRecording()
        .catch((err: unknown) => {
          console.warn('[dawcore] stopRecording failed: ' + String(err));
        })
        .then(() => {
          try {
            target.stop();
          } catch (err) {
            console.warn('[dawcore] stop after stopRecording failed: ' + String(err));
          }
        });
    } else {
      try {
        target.stop();
      } catch (err) {
        console.warn('[dawcore] stop failed: ' + String(err));
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-stop-button': DawStopButtonElement;
  }
}

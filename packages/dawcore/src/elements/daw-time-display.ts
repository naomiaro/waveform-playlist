import { LitElement, html, css } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { TransportTargetController } from '../controllers/transport-target-controller';
import { targetUndetermined, warnOnce } from '../utils/transport-capability';
import { formatDisplayTime, timeFormatOf } from '../utils/time-display-format';
import { themeVar } from '../styles/theme';

/** Shown until a target gives a time. */
const NO_TIME = '--:--:--';

/**
 * Formatted playback time readout for <daw-transport>.
 *
 * Shows the target's `currentTime` in the target's `timeFormat`, and follows
 * its bubbled `daw-timeupdate` / `daw-time-format-change` events — works with
 * any target that dispatches them (<daw-editor>, <daw-player>).
 *
 * Accessibility: role="timer" (#1109, as React's `AudioPosition`), which is
 * not live: not announced every frame; screen reader users query on demand.
 */
@customElement('daw-time-display')
export class DawTimeDisplayElement extends LitElement {
  /** The time last heard or read from `_timedTarget`; null while there is none. */
  private _time: number | null = null;
  private _timedTarget: HTMLElement | null = null;
  @state() private _text = NO_TIME;

  static styles = css`
    span {
      display: inline-block;
      font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
      font-variant-numeric: tabular-nums;
      color: ${themeVar('--daw-controls-text')};
      background: ${themeVar('--daw-controls-background')};
      border: 1px solid currentColor;
      padding: 4px 8px;
    }
  `;

  private readonly _link = new TransportTargetController(this, {
    on: {
      'daw-timeupdate': (event) => this._show(event.detail.time),
      'daw-time-format-change': () => this._show(this._heardFrom(this._link.target)),
    },
    onTarget: (target, cause) => {
      const time = (target as { currentTime?: unknown } | null)?.currentTime;
      // A target without `currentTime` said its time in an event: that one stands.
      this._show(typeof time === 'number' ? time : this._heardFrom(target));
      if (this._time !== null) return;
      // No press can say what is wrong: a readout is not a control.
      if (!target) {
        if (cause === 'connect') this._link.require();
      } else if (!targetUndetermined(target)) {
        warnOnce(
          this,
          '[dawcore] <daw-time-display>: its transport target has no currentTime. ' +
            'The time shows from the first daw-timeupdate the target sends.'
        );
      }
    },
  });

  /** The time shown, when it is `target`'s: that of another element is never shown for it. */
  private _heardFrom(target: HTMLElement | null): number | null {
    return target === this._timedTarget ? this._time : null;
  }

  /** Only a text that differs asks for a redraw: most frames change none in a coarse format. */
  private _show(time: number | null) {
    const { target } = this._link;
    this._time = time;
    this._timedTarget = target;
    this._text = time === null ? NO_TIME : formatDisplayTime(time, timeFormatOf(target));
  }

  render() {
    return html`<span role="timer" aria-label="Playback time">${this._text}</span>`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-time-display': DawTimeDisplayElement;
  }
}

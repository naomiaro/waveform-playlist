import { LitElement, css, unsafeCSS } from 'lit';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import type { PropertyValues } from 'lit';
import { TransportTargetController } from '../controllers/transport-target-controller';
import { ignoreUnavailablePresses } from '../interactions/unavailable-presses';
import { setCustomState } from '../interactions/element-links';
import { themeVar } from '../styles/theme';
import {
  FILLED_CONTROL_RING,
  UNAVAILABLE_TRANSPORT_OPACITY,
  UNAVAILABLE_TRANSPORT_PERCENT,
} from '../styles/track-button-look';

/**
 * Base class for transport button elements: `TransportTargetController` for
 * the target, and the look and the presses of an unavailable button.
 * Subclasses declare `requiredTargetMethods` (duck-typed, #474) and render
 * `aria-disabled` from `_unavailable`: with a target that lacks the methods the
 * control keeps focus and ignores a press (#726), with a one-time console
 * warning.
 */
export class DawTransportButton extends LitElement {
  /** Methods the transport target must implement for this control to be
   *  enabled. Empty = works with any target. */
  protected static requiredTargetMethods: readonly string[] = [];

  private readonly _link = new TransportTargetController(this, {
    requires: (this.constructor as typeof DawTransportButton).requiredTargetMethods,
  });

  protected get target(): any {
    return this._link.target;
  }

  /** The target for a press, or `null` after the warning that there is none. */
  protected _requireTarget(): any {
    return this._link.require();
  }

  /**
   * True while the control is unavailable: its inner button carries
   * `aria-disabled="true"` and the host `:state(unavailable)` (#726; CSS takes
   * no attribute selector after `::part()`). By default, a target without the
   * required methods.
   */
  protected get _unavailable(): boolean {
    return !this._link.supported;
  }

  // Guarded: happy-dom and older browsers have no attachInternals.
  private _internals: ElementInternals | null = this.attachInternals?.() ?? null;

  constructor() {
    super();
    ignoreUnavailablePresses(this, () => {
      this.requestUpdate();
      this.performUpdate();
    });
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    setCustomState(this._internals, 'unavailable', this._unavailable);
  }

  static styles: import('lit').CSSResultGroup = css`
    button {
      cursor: pointer;
      background: ${themeVar('--daw-controls-background')};
      color: ${themeVar('--daw-controls-text')};
      border: 1px solid currentColor;
      padding: 4px 8px;
      font: inherit;
    }
    ${FILLED_CONTROL_RING}
    /* The hover dims the colour (the border is currentColor), not the
       opacity, which would fade the focus ring of a focused button under the
       pointer. */
    button:hover:not([aria-disabled='true']) {
      color: color-mix(in srgb, ${themeVar('--daw-controls-text')} 80%, transparent);
    }
    /* Dimmed through the colour (the border is currentColor), not the
       opacity, which would fade the focus ring of an unavailable button. */
    button:disabled,
    button[aria-disabled='true'] {
      color: color-mix(
        in srgb,
        ${themeVar('--daw-controls-text')} ${UNAVAILABLE_TRANSPORT_PERCENT},
        transparent
      );
      cursor: default;
    }
    /* The page's content slotted into an unavailable button is dimmed by an
       opacity of its own, which leaves the button's ring and border alone. It
       takes the button's full colour, so content in currentColor is not
       dimmed twice. */
    button:disabled ::slotted(*),
    button[aria-disabled='true'] ::slotted(*) {
      color: ${themeVar('--daw-controls-text')};
      opacity: ${UNAVAILABLE_TRANSPORT_OPACITY};
    }
    /* Forced colours replace the dimmed colour: GrayText, as a disabled
       native control is drawn. !important: a page's own ::part(button) colour
       would be forced to that of an available button. */
    @media ${unsafeCSS(FORCED_COLORS_QUERY)} {
      button:disabled,
      button[aria-disabled='true'] {
        color: GrayText !important;
      }
      /* GrayText is the dimming here: the slotted content's opacity is lifted. */
      button:disabled ::slotted(*),
      button[aria-disabled='true'] ::slotted(*) {
        color: GrayText;
        opacity: 1;
      }
    }
  `;
}

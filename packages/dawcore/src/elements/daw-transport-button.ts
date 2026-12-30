import { LitElement, css, unsafeCSS } from 'lit';
import { FORCED_COLORS_QUERY } from '@waveform-playlist/core';
import type { PropertyValues } from 'lit';
import {
  resolveTransportTarget,
  targetSupports,
  targetUndetermined,
  warnNoTargetOnce,
  warnUnsupportedOnce,
} from '../utils/transport-capability';
import { ignoreUnavailablePresses } from '../interactions/unavailable-presses';
import { setCustomState } from '../interactions/element-links';
import { themeVar } from '../styles/theme';
import {
  FILLED_CONTROL_RING,
  UNAVAILABLE_TRANSPORT_OPACITY,
  UNAVAILABLE_TRANSPORT_PERCENT,
} from '../styles/track-button-look';

/**
 * Base class for transport button elements.
 * Finds target via closest <daw-transport>. Capability detection is
 * duck-typed (#474): subclasses declare requiredTargetMethods and render
 * `aria-disabled` from `!this.targetSupported`; targets lacking the methods
 * get an unavailable control (it keeps focus and ignores a press, #726) and a
 * one-time console warning on interaction.
 */
export class DawTransportButton extends LitElement {
  /** Methods the transport target must implement for this control to be
   *  enabled. Empty = works with any target. */
  protected static requiredTargetMethods: readonly string[] = [];

  protected get target(): any {
    return resolveTransportTarget(this);
  }

  private get _requiredMethods(): readonly string[] {
    return (this.constructor as typeof DawTransportButton).requiredTargetMethods;
  }

  /**
   * False when this control declares requirements its target doesn't meet.
   * An undetermined target (missing, or a not-yet-upgraded custom element)
   * gets the benefit of the doubt and stays enabled — click-time resolution
   * warns if it's still unusable.
   */
  protected get targetSupported(): boolean {
    const required = this._requiredMethods;
    if (required.length === 0) return true;
    const target = this.target;
    if (targetUndetermined(target)) return true;
    return targetSupports(target, required);
  }

  /**
   * True while the control is unavailable: its inner button carries
   * `aria-disabled="true"` and the host `:state(unavailable)` (#726; CSS takes
   * no attribute selector after `::part()`). By default, a target without the
   * required methods.
   */
  protected get _unavailable(): boolean {
    return !this.targetSupported;
  }

  // Guarded: happy-dom and older browsers have no attachInternals.
  private _internals: ElementInternals | null = this.attachInternals?.() ?? null;

  constructor() {
    super();
    ignoreUnavailablePresses(this, (press) => {
      this.requestUpdate();
      this.performUpdate();
      this._explain(press);
    });
  }

  protected updated(changed: PropertyValues): void {
    super.updated(changed);
    setCustomState(this._internals, 'unavailable', this._unavailable);
  }

  /** The host's capability listeners, one controller per connection. */
  private _capabilityListeners: AbortController | null = null;

  connectedCallback() {
    super.connectedCallback();
    this._capabilityListeners?.abort();
    this._capabilityListeners = new AbortController();
    const { signal } = this._capabilityListeners;
    // A target that became resolvable since the last render should
    // re-evaluate before the click lands; focus does the same for a keyboard
    // user, who brings no pointer (#726).
    this.addEventListener('pointerenter', this._onCapabilityPointerEnter, { signal });
    this.addEventListener('focusin', this._onCapabilityPointerEnter, { signal });
    // The transport `for` id resolves after connect (target may upgrade
    // later) — re-render once it's resolvable so disabled state is accurate.
    requestAnimationFrame(() => {
      if (!this.isConnected) return;
      this.requestUpdate();
    });
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    this._capabilityListeners?.abort();
    this._capabilityListeners = null;
  }

  private _onCapabilityPointerEnter = () => {
    this.requestUpdate();
  };

  /** An unsupported control says so once, on the first press of any kind: its
   *  click is stopped before a handler of the control hears it. */
  private _explain(press: Event): void {
    if (press.type === 'keydown' && ![' ', 'Enter'].includes((press as KeyboardEvent).key)) return;
    const target = this.target;
    if (!target) {
      // A control with requirements stays enabled when the target is missing
      // (benefit of the doubt) — without this warn, a bad <daw-transport for>
      // id would be silent. Controls with no requirements warn in their own
      // click handlers instead.
      if (this._requiredMethods.length > 0) {
        warnNoTargetOnce(this);
      }
      return;
    }
    if (!this.targetSupported) {
      warnUnsupportedOnce(this, this._requiredMethods);
    }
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

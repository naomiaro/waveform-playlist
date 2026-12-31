import type { ReactiveController, ReactiveControllerHost } from 'lit';
import type { DawTransportElement } from '../elements/daw-transport';
import type { DawEventMap } from '../events';
import {
  resolveTransportTarget,
  targetSupports,
  targetUndetermined,
  warnNoTargetOnce,
  warnUnsupportedOnce,
} from '../utils/transport-capability';

const PRESSES = ['pointerdown', 'keydown', 'click'] as const;

/**
 * Why the target is handed over: `'connect'`, one frame after the control
 * connected, or `'change'`, another element (or none) is the target now.
 */
export type TransportTargetCause = 'connect' | 'change';

export interface TransportTargetOptions {
  /** The methods the target needs for the control to act. Left out: any target will do. */
  requires?: readonly string[];
  /** Events of the target, wherever it is in the page, and what each does. */
  on?: { readonly [K in keyof DawEventMap]?: (event: DawEventMap[K]) => void };
  /** For a control that has to start from the new target; a redraw is asked for anyway. */
  onTarget?: (target: HTMLElement | null, cause: TransportTargetCause) => void;
}

/**
 * A control's link to the target of its `<daw-transport>`: which element it
 * is, whether it can do what the control needs, and one warning when a press
 * can do nothing. For a button, a select, an input and a readout alike.
 *
 * The control keeps no copy of what the target says: it reads the target when
 * it draws, and redraws when the target changes, when an event named in `on`
 * asks for it, and before a pointer or the focus reaches it (a duck-typed
 * target can change without an event).
 */
export class TransportTargetController implements ReactiveController {
  private readonly _requires: readonly string[];
  /** What ends with this connection of the control. */
  private _connection: AbortController | null = null;

  constructor(
    private readonly _host: ReactiveControllerHost & HTMLElement,
    private readonly _options: TransportTargetOptions = {}
  ) {
    this._requires = _options.requires ?? [];
    // For the element's life, and first: a press that is stopped is explained too.
    for (const type of PRESSES) {
      _host.addEventListener(type, (press) => this._explain(press), { capture: true });
    }
    _host.addController(this);
  }

  /** The target now; `null` without one. Looked up at each read, never kept. */
  get target(): HTMLElement | null {
    return resolveTransportTarget(this._host);
  }

  /**
   * False when the target lacks a method the control needs. A target that
   * cannot be judged yet (missing, or not upgraded) counts as able: a press
   * says what is wrong if it stays so.
   */
  get supported(): boolean {
    if (this._requires.length === 0) return true;
    const { target } = this;
    return targetUndetermined(target) || targetSupports(target, this._requires);
  }

  /** The target for a request, or `null` after the one warning that there is none. */
  require(): HTMLElement | null {
    const { target } = this;
    if (!target) warnNoTargetOnce(this._host);
    return target;
  }

  hostConnected(): void {
    this._connection?.abort();
    this._connection = new AbortController();
    const { signal } = this._connection;
    const redraw = () => this._host.requestUpdate();
    this._host.addEventListener('pointerenter', redraw, { signal });
    this._host.addEventListener('focusin', redraw, { signal });
    for (const [type, hear] of Object.entries(this._options.on ?? {})) {
      // On the document, so that a target that comes later is heard as well.
      document.addEventListener(
        type,
        (event) => {
          if (event.target === this.target) (hear as (event: Event) => void)(event);
        },
        { signal }
      );
    }
    // Upgraded by now: the package entry defines <daw-transport> before its controls.
    const transport = this._host.closest('daw-transport') as DawTransportElement | null;
    transport?._subscribeTarget?.(() => this._handOver('change'), signal);
    // The target can come after the control in the page, and upgrade after it.
    const frame = requestAnimationFrame(() => this._handOver('connect'));
    signal.addEventListener('abort', () => cancelAnimationFrame(frame));
  }

  hostDisconnected(): void {
    this._connection?.abort();
    this._connection = null;
  }

  private _handOver(cause: TransportTargetCause): void {
    this._options.onTarget?.(this.target, cause);
    this._host.requestUpdate();
  }

  /** Says once why a press does nothing. */
  private _explain(press: Event): void {
    if (press.type === 'keydown' && ![' ', 'Enter'].includes((press as KeyboardEvent).key)) return;
    if (this.require() && !this.supported) warnUnsupportedOnce(this._host, this._requires);
  }
}

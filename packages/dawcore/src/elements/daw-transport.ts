import { LitElement } from 'lit';
import type { PropertyValues } from 'lit';
import { customElement, property } from 'lit/decorators.js';
import { targetUndetermined } from '../utils/transport-capability';
import { watchTree } from '../utils/tree-watch';

@customElement('daw-transport')
export class DawTransportElement extends LitElement {
  @property() for = '';

  private readonly _targetListeners = new Set<() => void>();
  /** The target the controls know of, to tell them of another one only. */
  private _knownTarget: HTMLElement | null = null;
  /** Ends the watch and the waits of the current connection. */
  private _connection: AbortController | null = null;

  get target(): HTMLElement | null {
    return this.for ? document.getElementById(this.for) : null;
  }

  // Light DOM — button children stay in consumer's DOM.
  // No render() needed; light DOM elements don't use <slot>.
  createRenderRoot() {
    return this;
  }

  /**
   * @internal For the controls inside: `listener` runs when `target` is
   * another element, or none, and when the target upgrades.
   */
  _subscribeTarget(listener: () => void, signal: AbortSignal): void {
    this._targetListeners.add(listener);
    signal.addEventListener('abort', () => this._targetListeners.delete(listener));
  }

  override connectedCallback(): void {
    super.connectedCallback();
    this._connection?.abort();
    this._connection = new AbortController();
    // The target can come later, be replaced, or get its id later.
    const unwatch = watchTree(document, () => this._checkTarget());
    this._connection.signal.addEventListener('abort', unwatch);
    // Not told: each control reads the target itself after it connects.
    this._knownTarget = this.target;
    this._awaitUpgrade();
  }

  override disconnectedCallback(): void {
    super.disconnectedCallback();
    this._connection?.abort();
    this._connection = null;
  }

  protected override updated(changed: PropertyValues): void {
    super.updated(changed);
    if (changed.has('for')) this._checkTarget();
  }

  private _checkTarget(): void {
    const { target } = this;
    if (!this._connection || target === this._knownTarget) return;
    this._knownTarget = target;
    this._tell();
    this._awaitUpgrade();
  }

  private _awaitUpgrade(): void {
    const target = this._knownTarget;
    const signal = this._connection?.signal;
    if (!target || !signal || !targetUndetermined(target)) return;
    customElements.whenDefined(target.localName).then(
      () => {
        if (!signal.aborted && this._knownTarget === target) this._tell();
      },
      () => {
        // Not a valid element name: nothing will upgrade it.
      }
    );
  }

  private _tell(): void {
    for (const listener of [...this._targetListeners]) listener();
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'daw-transport': DawTransportElement;
  }
}

/**
 * The playout adapter's errors the engine told the editor of (`adaptererror`),
 * until each is reported. An editor method reports the error of its own edit
 * itself, in its own order with the edit's events, and takes it out of here
 * (`claim`); what is left at the end of the task has nobody else to report it:
 * audio that arrived by itself (#1237), an `editor.arrangement` call of the
 * page's, a change made from inside a listener (#1255). So each error is
 * reported once.
 */
export class AdapterErrorInbox {
  private _waiting: readonly unknown[] = [];
  private _report: (error: unknown) => void;

  constructor(report: (error: unknown) => void) {
    this._report = report;
  }

  /** The engine's `adaptererror`. */
  heard(error: unknown): void {
    if (this._waiting.length === 0) queueMicrotask(() => this._flush());
    this._waiting = [...this._waiting, error];
  }

  /** The caller reports this error itself (every entry of it: an adapter can throw one object twice). */
  claim(error: unknown): void {
    this._waiting = this._waiting.filter((waiting) => !Object.is(waiting, error));
  }

  private _flush(): void {
    const left = this._waiting;
    this._waiting = [];
    for (const error of left) this._report(error);
  }
}

/** One error the playout adapter threw, and what the editor was doing then. */
interface WaitingError {
  readonly error: unknown;
  readonly during: string;
}

/** An edit of the editor's own that runs now, and the errors heard since it began. */
interface RunningEdit {
  readonly during: string;
  heard: readonly unknown[];
}

/**
 * The errors of the editor's own playout adapter (the engine's `adaptererror`),
 * one for each change it threw on, until each is reported. The only source of
 * the editor's `daw-error` with `operation: 'adapter'`: what an arrangement
 * call throws can be the adapter of another editor on the same arrangement.
 *
 * An edit of the editor's own runs in `during` and calls `flush` where its
 * report belongs among its events: every waiting error goes out, in the order
 * the adapter threw them. Errors no edit flushes go out in a microtask: audio
 * that arrived by itself (#1237), a call the page makes on
 * `editor.arrangement`, a change such a call's listener makes (#1255).
 */
export class AdapterErrorInbox {
  private _waiting: readonly WaitingError[] = [];
  private _running: readonly RunningEdit[] = [];
  private _report: (error: unknown, during: string) => void;

  constructor(report: (error: unknown, during: string) => void) {
    this._report = report;
  }

  /** The engine's `adaptererror`. */
  heard(error: unknown): void {
    for (const edit of this._running) edit.heard = [...edit.heard, error];
    const edit = this._running[this._running.length - 1];
    const during = edit?.during ?? 'a change of the arrangement was applied';
    this._waiting = [...this._waiting, { error, during }];
    queueMicrotask(() => this.flush());
  }

  /** Run one edit; returns the errors the editor's adapter threw meanwhile. */
  during(during: string, edit: () => void): readonly unknown[] {
    const running: RunningEdit = { during, heard: [] };
    const outer = this._running;
    this._running = [...outer, running];
    try {
      edit();
    } finally {
      this._running = outer;
    }
    return running.heard;
  }

  /**
   * Report every waiting error. Inside an edit that still runs (a listener of
   * it made another one) they wait for that edit's own flush. One at a time:
   * a `daw-error` listener that edits reports the rest first, then its own.
   */
  flush(): void {
    if (this._running.length > 0) return;
    for (let next = this._waiting[0]; next; next = this._waiting[0]) {
      this._waiting = this._waiting.slice(1);
      this._report(next.error, next.during);
    }
  }
}

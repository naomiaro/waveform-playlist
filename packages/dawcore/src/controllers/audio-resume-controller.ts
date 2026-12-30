import { needsResume } from '@waveform-playlist/core';
import type { ReactiveController, ReactiveControllerHost } from 'lit';

export interface AudioResumeHost extends ReactiveControllerHost, HTMLElement {
  /** Returns the AudioContext to resume on user gesture */
  readonly audioContext: AudioContext;
}

export class AudioResumeController implements ReactiveController {
  private _host: AudioResumeHost;
  private _target: EventTarget | null = null;
  /** The gesture listeners on `_target`: one controller per attach. */
  private _listeners: AbortController | null = null;
  private _attached = false;
  private _generation = 0;

  /** CSS selector, or 'document'. When undefined, controller is inert. */
  target?: string;

  constructor(host: AudioResumeHost) {
    this._host = host;
    host.addController(this);
  }

  hostConnected() {
    // Defer to next frame so Lit's willUpdate() can set `target` from
    // the host's attribute before we read it. Same pattern as ViewportController.
    const gen = ++this._generation;
    requestAnimationFrame(() => {
      if (gen !== this._generation) return; // stale callback from previous connect
      if (!this._host.isConnected || this._attached || this.target === undefined) return;

      let resolvedTarget: EventTarget | null;
      try {
        resolvedTarget = this._resolveTarget();
      } catch (err) {
        console.warn(
          '[dawcore] AudioResumeController: failed to resolve target "' +
            this.target +
            '": ' +
            String(err)
        );
        return;
      }
      if (!resolvedTarget) return;

      this._target = resolvedTarget;
      this._attached = true;
      this._listeners = new AbortController();
      const { signal } = this._listeners;
      resolvedTarget.addEventListener('pointerdown', this._onGesture, {
        once: true,
        capture: true,
        signal,
      });
      resolvedTarget.addEventListener('keydown', this._onGesture, {
        once: true,
        capture: true,
        signal,
      });
    });
  }

  hostDisconnected() {
    // A frame still pending from the last connect attaches nothing: the
    // next connect may not come (an editor refused inside another, #1226).
    this._generation++;
    this._removeListeners();
    this._attached = false;
  }

  private _onGesture = () => {
    let ctx: AudioContext;
    try {
      ctx = this._host.audioContext;
    } catch (err) {
      if (err instanceof Error && err.message.includes('No PlayoutAdapter set')) {
        // No adapter set yet — nothing to resume. Will be resumed on first play().
        this._removeListeners();
        return;
      }
      console.warn(
        '[dawcore] AudioResumeController: unexpected error accessing audioContext: ' + String(err)
      );
      this._removeListeners();
      return;
    }
    if (ctx.state === 'closed') {
      console.warn('[dawcore] AudioResumeController: AudioContext is closed, cannot resume.');
    } else if (needsResume(ctx)) {
      ctx.resume().catch((err) => {
        console.warn(
          '[dawcore] AudioResumeController: eager resume failed, will retry on play: ' + String(err)
        );
      });
    }
    // The fired listener was removed by { once: true }; this removes the other.
    this._removeListeners();
  };

  private _resolveTarget(): EventTarget | null {
    const t = this.target;
    if (t === undefined) return null;
    if (t === '') return this._host;
    if (t === 'document') return document;

    const el = document.querySelector(t);
    if (!el) {
      console.warn(
        '[dawcore] AudioResumeController: target "' +
          t +
          '" not found in DOM at attach time, falling back to host element. ' +
          'Ensure the target exists before <daw-editor> connects.'
      );
      return this._host;
    }
    return el;
  }

  private _removeListeners() {
    if (!this._target) return;
    this._listeners?.abort();
    this._listeners = null;
    this._target = null;
  }
}

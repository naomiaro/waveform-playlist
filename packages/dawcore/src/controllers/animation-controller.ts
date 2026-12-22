import type { ReactiveController, ReactiveControllerHost } from 'lit';

export class AnimationController implements ReactiveController {
  private _rafId: number | null = null;
  /** The loop that runs; another one, or none, once it was stopped. */
  private _loop: (() => void) | null = null;

  constructor(host: ReactiveControllerHost) {
    host.addController(this);
  }

  start(callback: () => void) {
    this.stop();
    const loop = () => {
      if (this._loop !== loop) return;
      callback();
      // The callback may have stopped the loop (the editor's stop of a play
      // with an end fires from inside a frame) or started it again (a
      // `daw-timeupdate` listener that seeks). Rescheduling then would leave a
      // loop that runs while nothing plays, or a second one beside the new.
      if (this._loop === loop) this._rafId = requestAnimationFrame(loop);
    };
    this._loop = loop;
    this._rafId = requestAnimationFrame(loop);
  }

  stop() {
    if (this._rafId !== null) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    this._loop = null;
  }

  hostConnected() {}

  hostDisconnected() {
    this.stop();
  }
}

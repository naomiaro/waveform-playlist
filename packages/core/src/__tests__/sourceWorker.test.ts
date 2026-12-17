import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startSourceWorker, workerErrorText } from '../workers/sourceWorker';

/** A Worker that delivers events as the browser does, and records terminate(). */
class FakeWorker extends EventTarget {
  static instances: FakeWorker[] = [];
  static refuse = false;
  terminated = false;
  constructor(readonly url: string) {
    super();
    if (FakeWorker.refuse) throw new Error('refused by CSP');
    FakeWorker.instances.push(this);
  }
  terminate(): void {
    this.terminated = true;
  }
}

let revoke: ReturnType<typeof vi.fn>;

beforeEach(() => {
  FakeWorker.instances = [];
  FakeWorker.refuse = false;
  vi.stubGlobal('Worker', FakeWorker);
  revoke = vi.fn();
  vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:script'), revokeObjectURL: revoke });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('startSourceWorker: the blob URL lives until the worker answers, fails or ends', () => {
  it('starts the worker from a blob URL of the source and keeps the URL after the constructor', () => {
    const started = startSourceWorker('self.onmessage = () => {};');
    expect(FakeWorker.instances[0].url).toBe('blob:script');
    expect(started.worker).toBe(FakeWorker.instances[0]);
    // The engine may fetch the script after the constructor returns.
    expect(revoke).not.toHaveBeenCalled();
  });

  it("revokes the URL at the worker's first message, once", () => {
    const { worker } = startSourceWorker('');
    worker.dispatchEvent(new Event('message'));
    expect(revoke).toHaveBeenCalledWith('blob:script');
    worker.dispatchEvent(new Event('message'));
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('revokes the URL when the worker fails', () => {
    const { worker } = startSourceWorker('');
    worker.dispatchEvent(new Event('error'));
    expect(revoke).toHaveBeenCalledWith('blob:script');
  });

  it('revokes the URL on a messageerror', () => {
    const { worker } = startSourceWorker('');
    worker.dispatchEvent(new Event('messageerror'));
    expect(revoke).toHaveBeenCalledWith('blob:script');
  });

  it('terminate() ends the worker and revokes a URL still held', () => {
    const started = startSourceWorker('');
    started.terminate();
    expect(FakeWorker.instances[0].terminated).toBe(true);
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('terminate() after the first message does not revoke the URL again', () => {
    const started = startSourceWorker('');
    started.worker.dispatchEvent(new Event('message'));
    started.terminate();
    expect(revoke).toHaveBeenCalledTimes(1);
  });

  it('a refused worker throws, and its URL is revoked', () => {
    FakeWorker.refuse = true;
    expect(() => startSourceWorker('')).toThrow('refused by CSP');
    expect(revoke).toHaveBeenCalledWith('blob:script');
  });
});

describe('workerErrorText', () => {
  it('names the event, the message and the place', () => {
    expect(workerErrorText({ type: 'error', message: 'boom', filename: 'w.js', lineno: 3 })).toBe(
      'worker error: boom at w.js:3'
    );
  });

  it('names an answer that could not be read', () => {
    expect(workerErrorText({ type: 'messageerror' })).toBe(
      'worker messageerror: an answer that could not be read'
    );
  });

  it('says so when the engine gives no message', () => {
    expect(workerErrorText({ type: 'error' })).toBe(
      'worker error: no message (its script may not have loaded)'
    );
  });
});

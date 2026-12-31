import { describe, it, expect, vi, afterEach } from 'vitest';
import '../index';
import { callListeners } from '../utils/listeners';
import type { DawEditorElement } from '../elements/daw-editor';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const error = new Error('broken');
const broken = () => {
  throw error;
};

describe('callListeners', () => {
  it('writes an error to the console where there is no reportError', () => {
    vi.stubGlobal('reportError', undefined);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const other = vi.fn();
    callListeners(new Set([broken, other]));
    expect(log.mock.calls).toEqual([[error]]);
    expect(other).toHaveBeenCalledTimes(1);
  });

  it('a clip panel that throws does not stop the others of its editor', () => {
    const report = vi.fn();
    vi.stubGlobal('reportError', report);
    const editor = document.createElement('daw-editor') as DawEditorElement;
    const other = vi.fn();
    const ends = [editor._subscribeClipControls(broken), editor._subscribeClipControls(other)];
    (editor as unknown as { _notifyClipControls(): void })._notifyClipControls();
    ends.forEach((end) => end());
    expect(report.mock.calls).toEqual([[error]]);
    expect(other).toHaveBeenCalledTimes(1);
  });
});

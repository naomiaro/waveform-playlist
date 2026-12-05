import { describe, it, expect, vi, afterEach } from 'vitest';
import { callReadyCallback } from '../providerInternals/callReadyCallback';

describe('callReadyCallback', () => {
  afterEach(() => vi.restoreAllMocks());

  it('calls onReady and nothing else when it returns', () => {
    const onReady = vi.fn();
    const onError = vi.fn();
    callReadyCallback(onReady, onError);
    expect(onReady).toHaveBeenCalledTimes(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('passes a value with no text to onError as an Error', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const onError = vi.fn();
    callReadyCallback(() => {
      throw Object.create(null);
    }, onError);
    expect(onError).toHaveBeenCalledTimes(1);
    expect((onError.mock.calls[0][0] as Error).message).toBe('a value with no text');
  });

  it('a throw from onError is logged and goes no further', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() =>
      callReadyCallback(
        () => {
          throw new Error('ready bug');
        },
        () => {
          throw new Error('error bug');
        }
      )
    ).not.toThrow();
    expect(consoleError).toHaveBeenCalledWith(
      '[waveform-playlist] The onError callback threw:',
      expect.objectContaining({ message: 'error bug' })
    );
  });
});

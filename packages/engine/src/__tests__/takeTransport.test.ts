/** What Play, Pause and Stop do to a running take (#1294), for both editors. */
import { describe, expect, it, vi } from 'vitest';
import { TakeTransport } from '../takeTransport';
import type { RecordingTake } from '../arrangement/takes';
import { fakeTake } from './helpers/fakeTake';

function setup(fakes: ReturnType<typeof fakeTake>[], isPlaying: boolean) {
  const state = { playing: isPlaying };
  const host = {
    // As the arrangement: a take that is stopping is not listed.
    takes: (): readonly RecordingTake[] =>
      fakes.map((f) => f.take).filter((t) => t.phase.getSnapshot() !== 'stopping'),
    isPlaying: () => state.playing,
    play: vi.fn(() => {
      state.playing = true;
    }),
    pause: vi.fn(() => {
      state.playing = false;
    }),
    stop: vi.fn(() => {
      state.playing = false;
    }),
  };
  return { transport: new TakeTransport(host), host, state };
}

const phase = (fake: ReturnType<typeof fakeTake>) => fake.phase.getSnapshot();

describe('TakeTransport', () => {
  it('without a take every method leaves the call to the caller', () => {
    const { transport, host } = setup([], true);
    expect(transport.toggle()).toBe(false);
    expect(transport.pause()).toBe(false);
    expect(transport.resume()).toBe(false);
    expect(transport.stop()).toBe(false);
    expect(host.pause).not.toHaveBeenCalled();
    expect(host.stop).not.toHaveBeenCalled();
  });

  it('overdub: toggle pauses the take and playback, and the next resumes both', () => {
    const take = fakeTake('A');
    const { transport, host, state } = setup([take], true);
    expect(transport.toggle()).toBe(true);
    expect(phase(take)).toBe('paused');
    expect(state.playing).toBe(false);
    expect(transport.toggle()).toBe(true);
    expect(phase(take)).toBe('recording');
    expect(host.play).toHaveBeenCalledTimes(1);
  });

  it('a take alone: toggle pauses and resumes the take, and playback stays at rest', () => {
    const take = fakeTake('A');
    const { transport, host } = setup([take], false);
    transport.toggle();
    expect(phase(take)).toBe('paused');
    expect(host.pause).not.toHaveBeenCalled();
    transport.toggle();
    expect(phase(take)).toBe('recording');
    expect(host.play).not.toHaveBeenCalled();
  });

  it('a pause while paused keeps what is to be resumed', () => {
    const take = fakeTake('A');
    const { transport, host } = setup([take], true);
    transport.pause();
    transport.pause();
    transport.resume();
    expect(host.play).toHaveBeenCalledTimes(1);
  });

  it('resume with nothing paused leaves the play to the caller (an overdub starts so)', () => {
    for (const initial of ['starting', 'recording'] as const) {
      const { transport } = setup([fakeTake('A', initial)], false);
      expect(transport.resume()).toBe(false);
    }
  });

  it('a take resumed on its own: playback is not started by the next pause and resume', () => {
    const take = fakeTake('A');
    const { transport, host } = setup([take], true);
    transport.pause();
    take.resume(); // resumeRecording()
    transport.toggle();
    expect(phase(take)).toBe('paused');
    transport.toggle();
    expect(phase(take)).toBe('recording');
    expect(host.play).not.toHaveBeenCalled();
  });

  it('a take paused on its own while playback runs: toggle resumes the take and playback goes on', () => {
    const take = fakeTake('A');
    const { transport, host } = setup([take], true);
    take.pause(); // pauseRecording()
    transport.toggle();
    expect(phase(take)).toBe('recording');
    expect(host.pause).not.toHaveBeenCalled();
    expect(host.play).not.toHaveBeenCalled();
  });

  it('a paused take that ends elsewhere leaves nothing for the next take', () => {
    const first = fakeTake('A');
    const second = fakeTake('A');
    const fakes = [first];
    const { transport, host } = setup(fakes, true);
    transport.pause();
    void first.take.stop();
    fakes.splice(0, 1, second);
    second.take.pause();
    transport.resume();
    expect(phase(second)).toBe('recording');
    expect(host.play).not.toHaveBeenCalled();
  });

  it('starting: toggle at rest is the caller’s play; during playback it holds the take', () => {
    const take = fakeTake('A', 'starting');
    const { transport, host, state } = setup([take], false);
    expect(transport.toggle()).toBe(false);
    state.playing = true;
    expect(transport.toggle()).toBe(true);
    expect(take.pause).toHaveBeenCalledTimes(1);
    expect(state.playing).toBe(false);
    // Again, still starting: both go on.
    expect(transport.toggle()).toBe(true);
    expect(take.resume).toHaveBeenCalledTimes(1);
    expect(host.play).toHaveBeenCalledTimes(1);
  });

  it('starting and held: the start that settles paused is resumed with playback', () => {
    const take = fakeTake('A', 'starting');
    const { transport, host } = setup([take], true);
    transport.pause();
    take.publish('paused');
    transport.toggle();
    expect(phase(take)).toBe('recording');
    expect(host.play).toHaveBeenCalledTimes(1);
  });

  it('stop ends the take first and then playback, in any phase', () => {
    for (const initial of ['starting', 'recording', 'paused'] as const) {
      const take = fakeTake('A', initial);
      const { transport, host } = setup([take], true);
      expect(transport.stop()).toBe(true);
      expect(take.stop).toHaveBeenCalledTimes(1);
      expect(host.stop).toHaveBeenCalledTimes(1);
      expect(take.stop.mock.invocationCallOrder[0]).toBeLessThan(
        host.stop.mock.invocationCallOrder[0]!
      );
    }
  });

  it('once the take is stopping every method leaves the call to the caller', () => {
    const { transport } = setup([fakeTake('A', 'stopping')], true);
    expect(transport.toggle()).toBe(false);
    expect(transport.pause()).toBe(false);
    expect(transport.stop()).toBe(false);
  });

  it('acts on every take', () => {
    const takes = [fakeTake('A'), fakeTake('B')];
    const { transport } = setup(takes, true);
    transport.toggle();
    expect(takes.map(phase)).toEqual(['paused', 'paused']);
    transport.toggle();
    expect(takes.map(phase)).toEqual(['recording', 'recording']);
    transport.stop();
    expect(takes.map(phase)).toEqual(['stopping', 'stopping']);
  });

  it('a call made by the host from inside a call is the host’s own', () => {
    const take = fakeTake('A');
    const { transport, host, state } = setup([take], true);
    const nested: boolean[] = [];
    host.pause.mockImplementation(() => {
      nested.push(transport.pause());
      state.playing = false;
    });
    transport.pause();
    expect(nested).toEqual([false]);
    transport.resume();
    expect(host.play).toHaveBeenCalledTimes(1);
  });

  it('a stop that rejects is reported and playback still stops', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const take = fakeTake('A');
    take.take.stop = () => Promise.reject(new Error('lost'));
    const { transport, host } = setup([take], true);
    transport.stop();
    await Promise.resolve();
    await Promise.resolve();
    expect(host.stop).toHaveBeenCalledTimes(1);
    expect(warn.mock.calls.flat().join(' ')).toContain('lost');
    warn.mockRestore();
  });
});

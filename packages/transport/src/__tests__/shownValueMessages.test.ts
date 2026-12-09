/**
 * The transport's messages name a refused value with core's `shownValue`
 * (#1156): a string that holds a number is named as a string, not as the
 * number it holds. One case per message a string can reach.
 */
import { describe, expect, it, vi } from 'vitest';
import { TempoMap } from '../timeline/tempo-map';
import { MeterMap } from '../timeline/meter-map';
import { quantizeTick } from '../timeline/quantize';
import { Clock } from '../core/clock';
import { Timer } from '../core/timer';
import { assertValidLoopRange } from '../core/loop-range';
import { createDefaultClickSounds } from '../audio/click-sounds';
import { Transport } from '../transport';

function mockContext(sampleRate: unknown = 48000): AudioContext {
  return {
    sampleRate,
    currentTime: 0,
    state: 'running',
    createGain: vi.fn(() => ({
      gain: { value: 1, setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn() },
      connect: vi.fn(),
      disconnect: vi.fn(),
    })),
    createChannelSplitter: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createChannelMerger: vi.fn(() => ({ connect: vi.fn(), disconnect: vi.fn() })),
    createBufferSource: vi.fn(() => ({
      buffer: null,
      connect: vi.fn(),
      disconnect: vi.fn(),
      start: vi.fn(),
      stop: vi.fn(),
      addEventListener: vi.fn(),
    })),
    createBuffer: vi.fn((channels: number, length: number, rate: number) => ({
      duration: length / rate,
      length,
      sampleRate: rate,
      numberOfChannels: channels,
      getChannelData: vi.fn(() => new Float32Array(length)),
    })),
    destination: { connect: vi.fn() },
  } as unknown as AudioContext;
}

const S = (text: string) => `the string "${text}"`;

describe("the transport's messages name a refused string as a string", () => {
  it('TempoMap: ppqn, bpm, tick, seconds and curve slope', () => {
    expect(() => new TempoMap('960' as never)).toThrow(`got ${S('960')}`);
    const map = new TempoMap(960, 120);
    expect(() => map.withTempo('120' as never, 0 as never)).toThrow(`got ${S('120')}`);
    expect(() => map.withTempo(120, '0' as never)).toThrow(`got ${S('0')}`);
    expect(() => map.ticksToSeconds('2' as never)).toThrow(`got ${S('2')}`);
    expect(() =>
      map.withTempo(140, 3840 as never, {
        interpolation: { type: 'curve', slope: '0.5' as never },
      })
    ).toThrow(`got ${S('0.5')}`);
  });

  it('MeterMap: bar and atTick', () => {
    const meter = new MeterMap(960);
    expect(() => meter.barToTick('0' as never)).toThrow(`got ${S('0')}`);
    expect(() => meter.setMeter(4, 4, '-1' as never)).toThrow(`got ${S('-1')}`);
  });

  it('quantizeTick: tick, subdivision, mode and strength', () => {
    const meter = new MeterMap(960);
    const beat = { ticks: 240 };
    expect(() => quantizeTick(meter, '2' as never, beat)).toThrow(`got ${S('2')}`);
    expect(() => quantizeTick(meter, 0, 'beats' as never)).toThrow(`got ${S('beats')}`);
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    expect(() => quantizeTick(meter, 0, cyclic as never)).toThrow('got a value of type object');
    expect(() => quantizeTick(meter, 0, { toJSON: () => undefined } as never)).toThrow(
      'got a value of type object'
    );
    expect(() => quantizeTick(meter, 0, beat, { mode: 'up' as never })).toThrow(`got ${S('up')}`);
    expect(() => quantizeTick(meter, 0, beat, { strength: '0.5' as never })).toThrow(
      `got ${S('0.5')}`
    );
  });

  it('Clock: the context rate and seekTo', () => {
    expect(() => new Clock(mockContext('48000'))).toThrow(`got ${S('48000')}`);
    expect(() => new Clock(mockContext()).seekTo('2' as never)).toThrow(`got ${S('2')}`);
  });

  it('Timer: intervalMs', () => {
    expect(() => new Timer(() => {}, { intervalMs: '5' as never })).toThrow(`got ${S('5')}`);
  });

  it('loop range: non-finite values', () => {
    expect(() => assertValidLoopRange('setLoop', true, '1' as never, '2' as never, 'tick')).toThrow(
      `(${S('1')}, ${S('2')})`
    );
  });

  it('click sounds: the frequencies', () => {
    expect(() =>
      createDefaultClickSounds(mockContext(), { accentFrequency: '0' as never })
    ).toThrow(`got ${S('0')}`);
    expect(() =>
      createDefaultClickSounds(mockContext(), { normalFrequency: '-1' as never })
    ).toThrow(`got ${S('-1')}`);
  });

  it('Transport: the context rate and the options', () => {
    expect(() => new Transport(mockContext('48000'))).toThrow(`got ${S('48000')}`);
    const options = (extra: object) => () => new Transport(mockContext(), extra as never);
    expect(options({ sampleRate: '48000' })).toThrow(`got ${S('48000')}`);
    expect(options({ tempo: '120' })).toThrow(`got ${S('120')}`);
    expect(options({ schedulerLookahead: '0' })).toThrow(`got ${S('0')}`);
    expect(options({ timerIntervalMs: '0' })).toThrow(`got ${S('0')}`);
    expect(options({ accentFrequency: '1000' })).toThrow(`got ${S('1000')}`);
    expect(options({ normalFrequency: '800' })).toThrow(`got ${S('800')}`);
  });

  it('Transport: play and seek', () => {
    const transport = new Transport(mockContext());
    expect(() => transport.seek('2' as never)).toThrow(`got ${S('2')}`);
    expect(() => transport.play('2' as never)).toThrow(`got ${S('2')}`);
  });
});

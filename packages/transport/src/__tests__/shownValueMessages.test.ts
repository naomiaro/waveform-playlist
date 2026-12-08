/**
 * The transport's messages name a refused value with core's `shownValue`
 * (#1156): a string that holds a number is named as a string.
 */
import { describe, expect, it } from 'vitest';
import { TempoMap } from '../timeline/tempo-map';
import { MeterMap } from '../timeline/meter-map';

describe("the transport's messages name a refused string as a string", () => {
  it('TempoMap: ppqn, bpm, tick and seconds', () => {
    expect(() => new TempoMap('960' as never)).toThrow('got the string "960"');
    const map = new TempoMap(960, 120);
    expect(() => map.withTempo('120' as never, 0 as never)).toThrow('got the string "120"');
    expect(() => map.withTempo(120, '0' as never)).toThrow('got the string "0"');
    expect(() => map.ticksToSeconds('2' as never)).toThrow('got the string "2"');
  });

  it('MeterMap: bar', () => {
    const meter = new MeterMap(960);
    expect(() => meter.barToTick('0' as never)).toThrow('got the string "0"');
  });
});

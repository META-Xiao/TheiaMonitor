import { describe, it, expect, beforeEach } from 'vitest';
import { ResourceFrameProcessor, ResourceDataStore, ProcessedResourceData } from '../resource-processor';
import { FrameParser } from '../parser';
import { ResourceFrame } from '../protocol';
import { evalExpr } from '../../stores/resourceSlots';

function makeFrame(resData: Uint8Array): ResourceFrame {
  return { type: 'RESOURCE', length: resData.length, resData, checksum: 0 };
}

describe('ResourceFrameProcessor', () => {
  let processor: ResourceFrameProcessor;

  beforeEach(() => {
    processor = new ResourceFrameProcessor();
  });

  // 默认 preset: CPU(u8) + RAM(u16) + ROM(u16) + Speed(i16) + Servo(i16) = 9B
  it('should parse resData into res[] according to default slots', () => {
    const resData = new Uint8Array([
      50,           // CPU = 50 (u8)
      0x56, 0x78,   // RAM = 0x5678 = 22136 (u16)
      0x12, 0x34,   // ROM = 0x1234 = 4660 (u16)
      0x00, 0x64,   // Speed = 100 (i16)
      0x00, 0xC8,   // Servo = 200 (i16)
    ]);

    const processed = processor.process(makeFrame(resData));

    expect(processed.res).toHaveLength(5);
    expect(processed.res[0]).toBe(50);    // CPU
    expect(processed.res[1]).toBe(0x5678); // RAM
    expect(processed.res[2]).toBe(0x1234); // ROM
    expect(processed.res[3]).toBe(100);   // Speed
    expect(processed.res[4]).toBe(200);   // Servo
    expect(processed.values.slice(4)).toEqual([20, NaN, NaN, NaN, NaN]);
    expect(processed.timestamp).toBeGreaterThan(0);
  });

  it('should handle negative i16 values', () => {
    const resData = new Uint8Array([
      50, 0x12, 0x34, 0x56, 0x78,
      0xFF, 0x9C,   // Speed = -100 (i16)
      0x00, 0xC8,
    ]);

    const processed = processor.process(makeFrame(resData));
    expect(processed.res[3]).toBe(-100);
  });

  it.each([-45, 0, 45])('maps a legacy angle of %d° to Yaw only', (angle) => {
    const data = new Uint8Array(9);
    new DataView(data.buffer).setInt16(7, angle * 10);
    expect(processor.process(makeFrame(data)).values.slice(4)).toEqual([angle, NaN, NaN, NaN, NaN]);
  });

  it('maps legacy Pitch and Roll without reporting either as a wheel speed', () => {
    const encoded = Uint8Array.of(
      0xEE, 0x00, 0x0D, 0x19, 0x04, 0x00, 0x08, 0x00, 0x03,
      0xE8, 0xFF, 0x9C, 0x00, 0xFA, 0xFF, 0xCE, 0x6D,
    );
    const [decoded] = new FrameParser().parse(encoded);
    expect(decoded).toMatchObject({ type: 'RESOURCE', length: 13 });
    const data = processor.process(decoded as ResourceFrame);
    expect(data.values.slice(3)).toEqual([1, -10, NaN, NaN, 25, -5]);
  });

  it('decodes the complete protocol example with signed wheel speeds and all three axes', () => {
    const encoded = Uint8Array.of(
      0xEE, 0x00, 0x11, 0x19, 0x04, 0x00, 0x08, 0x00, 0x00, 0xFA,
      0xFF, 0x9C, 0x03, 0xE8, 0xFE, 0x0C, 0x00, 0xFA, 0xFF, 0xCE, 0x75,
    );
    const [decoded] = new FrameParser().parse(encoded);
    expect(decoded).toMatchObject({ type: 'RESOURCE', length: 17 });
    const data = processor.process(decoded as ResourceFrame);
    expect(data.res.slice(4)).toEqual([-100, 1000, -500, 250, -50]);
    expect(data.values.slice(3)).toEqual([0.25, -10, 1, -0.5, 25, -5]);
  });

  it('should handle edge values 0 and max', () => {
    const resData = new Uint8Array([
      0,            // CPU = 0
      0xFF, 0xFF,   // RAM = 65535
      0, 0,         // ROM = 0
      0x7F, 0xFF,   // Speed = 32767
      0x80, 0x00,   // Servo = -32768
    ]);

    const processed = processor.process(makeFrame(resData));
    expect(processed.res[0]).toBe(0);
    expect(processed.res[1]).toBe(65535);
    expect(processed.res[2]).toBe(0);
    expect(processed.res[3]).toBe(32767);
    expect(processed.res[4]).toBe(-32768);
  });

  it('should stop parsing when resData is shorter than total slot bytes', () => {
    const resData = new Uint8Array([50, 0x12]); // only 2 bytes, slots need 9

    const processed = processor.process(makeFrame(resData));
    expect(processed.res.length).toBeLessThan(5);
  });
});

describe('resource expressions', () => {
  it('supports a configured center offset and documented bit operations', () => {
    expect(evalExpr('(res[0] - 1500) / 10', [1350])).toBe(-15);
    expect(evalExpr('(res[0] << 8) | res[1]', [0x12, 0x34])).toBe(0x1234);
    expect(evalExpr('(RAM_TOTAL - res[0]) / RAM_TOTAL * 100', [12288])).toBe(50);
  });

  it('rejects missing fields and code that is not a numeric formula', () => {
    expect(evalExpr('res[4] | 0', [0])).toBeNaN();
    expect(evalExpr('res[0].constructor(1)', [0])).toBeNaN();
  });
});

describe('ResourceDataStore', () => {
  let store: ResourceDataStore;

  beforeEach(() => {
    store = new ResourceDataStore(10);
  });

  function makeData(cpu: number): ProcessedResourceData {
    return { res: [cpu, 0, 0, 0, 0], values: [cpu, 0, 0, 0, 0], timestamp: Date.now() };
  }

  it('should store and retrieve current data', () => {
    const data = makeData(50);
    store.storeData(data);
    expect(store.getBufferSize()).toBe(1);
    expect(store.getCurrentData()?.res[0]).toBe(50);
  });

  it('should get all data', () => {
    store.storeData(makeData(40));
    store.storeData(makeData(60));
    expect(store.getAllData()).toHaveLength(2);
  });

  it('should limit buffer size', () => {
    for (let i = 0; i < 15; i++) store.storeData(makeData(i));
    expect(store.getBufferSize()).toBe(10);
  });

  it('should filter data since timestamp', () => {
    const now = Date.now();
    store.storeData({ res: [50], values: [50], timestamp: now - 1000 });
    store.storeData({ res: [60], values: [60], timestamp: now });
    expect(store.getDataSince(now - 500)).toHaveLength(1);
  });

  it('should clear all data', () => {
    store.storeData(makeData(50));
    store.clear();
    expect(store.getBufferSize()).toBe(0);
    expect(store.getCurrentData()).toBeNull();
  });

  it('should calculate buffer utilization', () => {
    store.storeData(makeData(50));
    expect(store.getBufferUtilization()).toBe(10); // 1/10 * 100
  });
});

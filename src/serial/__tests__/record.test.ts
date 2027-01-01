import { afterEach, describe, expect, it, vi } from 'vitest';
import { RecordController } from '../record';
import type { TelemetrySerialManager } from '../manager';

function mockSerialManager() {
  const handlers = new Set<(data: Uint8Array) => void>();
  const serialManager = {
    onRawData(handler: (data: Uint8Array) => void) {
      handlers.add(handler);
      return () => handlers.delete(handler);
    },
  } as unknown as TelemetrySerialManager;
  return { serialManager, handlers };
}

afterEach(() => vi.restoreAllMocks());

describe('RecordController', () => {
  it('limits byte-count updates while recording and flushes state changes immediately', () => {
    const { serialManager, handlers } = mockSerialManager();
    let now = 1000;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const byteCounts: number[] = [];
    const controller = new RecordController(serialManager);
    controller.setEvents({ onByteCount: bytes => byteCounts.push(bytes) });

    controller.start();
    const [handler] = handlers;
    handler(Uint8Array.of(1));
    handler(Uint8Array.of(2));
    expect(byteCounts).toEqual([0]);

    now += 150;
    handler(Uint8Array.of(3));
    expect(byteCounts).toEqual([0, 3]);

    controller.pause();
    expect(byteCounts).toEqual([0, 3, 3]);
    expect(handlers.size).toBe(0);
  });

  it('unsubscribes raw data on pause and stop and resubscribes on resume', () => {
    const { serialManager, handlers } = mockSerialManager();
    const controller = new RecordController(serialManager);

    controller.start();
    expect(handlers.size).toBe(1);
    controller.pause();
    expect(handlers.size).toBe(0);
    controller.resume();
    expect(handlers.size).toBe(1);
    controller.stop();
    expect(handlers.size).toBe(0);
  });
});

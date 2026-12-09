import { afterEach, describe, expect, it, vi } from 'vitest';

const legacySlots = [
  { label: 'CPU', type: 'u8', expr: 'res[0]' },
  { label: 'RAM', type: 'u16', expr: 'res[1]' },
  { label: 'ROM', type: 'u16', expr: 'res[2]' },
  { label: 'Speed', type: 'i16', expr: 'res[3] / 1000' },
  { label: 'Servo', type: 'i16', expr: '(res[4] - 100) / 10' },
].map((slot, id) => ({ ...slot, id, unit: '', enabled: true, chart: 'line' }));

function savedLayout(slots: object[], length: number) {
  const storage = new Map([
    ['tv_resource_slots_ver', '9'],
    ['tv_resource_slots', JSON.stringify(slots)],
    ['tv_resource_frame_data_length', String(length)],
  ]);
  vi.resetModules();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  return storage;
}

afterEach(() => vi.unstubAllGlobals());

describe('saved resource layout upgrade', () => {
  it('extends the legacy layout and retains the configured Yaw calibration', async () => {
    const storage = savedLayout(legacySlots, 9);
    const { resourceSlots, frameDataLength, totalBytes } = await import('../resourceSlots');
    expect(resourceSlots.slice(4).map(({ label, type, expr }) => [label, type, expr])).toEqual([
      ['Yaw', 'i16', '(res[4] - 100) / 10'],
      ['Pitch', 'i16', 'res[5] / 10'],
      ['Roll', 'i16', 'res[6] / 10'],
    ]);
    expect(frameDataLength.value).toBe(13);
    expect(totalBytes()).toBe(13);
    expect(storage.get('tv_resource_frame_data_length')).toBe('13');
  });

  it('preserves a custom wire layout', async () => {
    const custom = [{ ...legacySlots[0], label: 'Temperature' }];
    savedLayout(custom, 1);
    const { resourceSlots, frameDataLength } = await import('../resourceSlots');
    expect(resourceSlots).toEqual(custom);
    expect(frameDataLength.value).toBe(1);
  });
});

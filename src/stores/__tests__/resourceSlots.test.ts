import { afterEach, describe, expect, it, vi } from 'vitest';

const legacySlots = [
  { label: 'CPU', type: 'u8', expr: 'res[0]' },
  { label: 'RAM', type: 'u16', expr: 'res[1]' },
  { label: 'ROM', type: 'u16', expr: 'res[2]' },
  { label: 'Speed', type: 'i16', expr: 'res[3] / 1000' },
  { label: 'Servo', type: 'i16', expr: '(res[4] - 100) / 10' },
].map((slot, id) => ({ ...slot, id, unit: '', enabled: true, chart: 'line' }));

function savedLayout(slots: object[], length: number, version = '9') {
  const storage = new Map([
    ['tv_resource_slots_ver', version],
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
      ['SpeedL', 'i16', 'res[5] / 1000'],
      ['SpeedR', 'i16', 'res[6] / 1000'],
      ['Pitch', 'i16', 'res[7] / 10'],
      ['Roll', 'i16', 'res[8] / 10'],
    ]);
    expect(frameDataLength.value).toBe(17);
    expect(totalBytes()).toBe(17);
    expect(storage.get('tv_resource_frame_data_length')).toBe('17');
  });

  it('migrates the saved three-axis layout and remaps existing calibration formulas', async () => {
    const slots = [
      ...legacySlots.slice(0, 4),
      { ...legacySlots[4], label: 'Yaw' },
      { ...legacySlots[4], id: 5, label: 'Pitch', expr: '(res[5] + 25) / 10', enabled: false },
      { ...legacySlots[4], id: 6, label: 'Roll', expr: 'res[6] / 10' },
    ];
    savedLayout(slots, 13, '10');
    const { AXLE_SPEED_EXPRESSION, frameDataLength, resourceSlots } = await import('../resourceSlots');
    expect(frameDataLength.value).toBe(17);
    expect(resourceSlots[3].expr).toBe(AXLE_SPEED_EXPRESSION);
    expect(resourceSlots[7]).toMatchObject({ id: 7, label: 'Pitch', expr: '(res[7] + 25) / 10', enabled: false });
    expect(resourceSlots[8]).toMatchObject({ id: 8, label: 'Roll', expr: 'res[8] / 10' });
  });

  it('preserves a custom wire layout', async () => {
    const custom = [{ ...legacySlots[0], label: 'Temperature' }];
    savedLayout(custom, 1);
    const { resourceSlots, frameDataLength } = await import('../resourceSlots');
    expect(resourceSlots).toEqual(custom);
    expect(frameDataLength.value).toBe(1);
  });
});

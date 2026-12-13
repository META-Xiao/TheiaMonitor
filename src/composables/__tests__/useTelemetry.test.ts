import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { expect, it } from 'vitest';
import { serialManager, useTelemetry } from '../useTelemetry';

it('displays independent attitude and signed wheel samples with the axle midpoint speed', async () => {
  let telemetry!: ReturnType<typeof useTelemetry>;
  await renderToString(createSSRApp({
    setup() {
      telemetry = useTelemetry();
      return () => null;
    },
  }));

  const payload = Uint8Array.of(25, 4, 0, 8, 0, 3, 232, 255, 156, 3, 232, 254, 12, 0, 250, 255, 206);
  function emitResource(resData: Uint8Array) {
    serialManager.emit({ type: 'FRAME', frame: { type: 'RESOURCE', length: resData.length, resData, checksum: 0 } });
  }

  emitResource(payload);
  expect(telemetry.yawDeg.value).toBe(-10);
  expect(telemetry.overviewCards.value.find(card => card.id === 'attitude')?.attitude)
    .toEqual({ yaw: -10, pitch: 25, roll: -5 });
  expect(telemetry.wheelSpeeds.value).toEqual({ left: [1], right: [-0.5] });
  expect(telemetry.axleSpeedPoints.value).toEqual([0.25]);
  expect(telemetry.speedMs.value).toBe('0.25');

  const spin = payload.slice();
  new DataView(spin.buffer).setInt16(11, -1000);
  emitResource(spin);
  expect(telemetry.axleSpeedPoints.value).toEqual([0.25, 0]);
  expect(telemetry.speedMs.value).toBe('0.00');

  emitResource(payload.subarray(0, 9));
  expect(telemetry.yawDeg.value).toBe(-10);
  expect(telemetry.wheelSpeeds.value).toEqual({ left: [], right: [] });
  expect(telemetry.axleSpeedPoints.value).toEqual([]);
  expect(telemetry.speedMs.value).toBe('1.00');
});

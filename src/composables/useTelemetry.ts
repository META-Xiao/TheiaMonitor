import { ref, computed, onMounted, onUnmounted } from 'vue';
import { conn } from '../stores/connection';
import { resourceSlots } from '../stores/resourceSlots';
import { TelemetrySerialManager } from '../serial/manager';
import { ResourceManager } from '../serial/resource-manager';
import { LogProcessManager } from '../serial/log-manager';
import { ImageProcessManager } from '../serial/image-manager';
import { LEGACY_ATTITUDE_RESOURCE_LENGTH, VEHICLE_RESOURCE_LENGTH } from '../serial/protocol';
import { startFrontendMock } from '../serial/__tests__/frontend-mock';

const HISTORY = 12;
const ATTITUDE_AXES = ['yaw', 'pitch', 'roll'] as const;
export type AttitudeAngles = Record<typeof ATTITUDE_AXES[number], number | null>;
const hasYawResourceLayout = computed(() => {
  const types = resourceSlots.slice(0, 5).map(slot => slot.type).join(',');
  const angleLabel = resourceSlots[4]?.label.trim().toLowerCase();
  return types === 'u8,u16,u16,i16,i16' && (angleLabel === 'yaw' || angleLabel === 'servo');
});
// The 13-byte attitude and wheel-speed payloads have the same wire length.
const hasVehicleResourceLayout = computed(() => {
  const types = resourceSlots.map(slot => slot.type).join(',');
  return hasYawResourceLayout.value && types === 'u8,u16,u16,i16,i16,i16,i16' &&
    resourceSlots[5].label.trim().toLowerCase() === 'speedl' &&
    resourceSlots[6].label.trim().toLowerCase() === 'speedr';
});

export const serialManager = new TelemetrySerialManager();

/** TCP 连接 (WiFi SPI 模块) */
export async function connectTcp(ip: string, port: number) {
  await serialManager.connectTcp(ip, port);
}

const resourceManager = new ResourceManager();
const logManager = new LogProcessManager(serialManager);
const imageManager = new ImageProcessManager(serialManager);
const wheelSpeeds = ref<{ left: number[]; right: number[] }>({ left: [], right: [] });
const axleSpeedPoints = computed(() => {
  const { left, right } = wheelSpeeds.value;
  return left.map((speed, index) => (speed + right[index]) / 2);
});
const yawDeg = ref<number | null>(null);
let hasWheelResourceFrame = false;
resourceManager.attach(serialManager);

function recordWheelSpeeds(left: number, right: number) {
  wheelSpeeds.value = {
    left: [...wheelSpeeds.value.left.slice(1 - HISTORY), left],
    right: [...wheelSpeeds.value.right.slice(1 - HISTORY), right],
  };
}

serialManager.on((event) => {
  if (event.type === 'CONNECTED') {
    conn.connected = true;
    conn.connectedAt = Date.now();
    conn.mcuName = (event.info?.deviceName as string) || 'Serial';
    conn.transport = (event.info?.transport as 'serial' | 'tcp') || 'serial';
  } else if (event.type === 'DISCONNECTED') {
    conn.connected = false;
    conn.mcuName = '';
    conn.portLabel = '';
    conn.connectedAt = null;
    conn.transport = 'serial';
    wheelSpeeds.value = { left: [], right: [] };
    yawDeg.value = null;
    hasWheelResourceFrame = false;
    resourceManager.clear();
    imageManager.clear();
    imageFps.value = 0;
    current.value = null;
    slotPoints.value = [];
    romPoints.value = [];
    networkPoints.value = [];
    networkRxKbps.value = null;
    _rxBytes = 0;
    _rxLastTs = 0;
  }
});

const current = ref(resourceManager.getCurrentData());
const mcuLogs = ref<string[]>([]);
const cliOutput = ref<string>('');
const cliRunning = ref(false);  // true = MCU 正在执行命令（收到 END 前）
const imageFps = ref(0);
// slotPoints[i] = 对应 resourceSlots[i] 的历史数据点
const slotPoints = ref<number[][]>([]);
const romPoints = ref<number[]>([]);
const networkPoints = ref<number[]>([]);
const networkRxKbps = ref<number | null>(null);

function clearMcuLogs() {
  logManager.clear();
  mcuLogs.value = [];
}

function pushPoint(arr: number[][], i: number, v: number) {
  if (!arr[i]) arr[i] = [];
  arr[i] = [...arr[i].slice(-(HISTORY - 1)), v];
}

let _rxBytes = 0, _rxLastTs = 0;
function trackRxBytes(bytes: number) {
  const now = Date.now();
  if (_rxLastTs === 0) _rxLastTs = now;
  _rxBytes += bytes;
  const dt = (now - _rxLastTs) / 1000;
  if (dt >= 1) {
    networkRxKbps.value = Math.round(_rxBytes / dt * 10) / 10;
    _rxBytes = 0;
    _rxLastTs = now;
    networkPoints.value = [...networkPoints.value.slice(-(HISTORY - 1)), networkRxKbps.value / 1024];
  }
}

let refCount = 0;
let stopMock: (() => void) | undefined;

serialManager.on((event) => {
  if (event.type !== 'FRAME') return;
  const f = event.frame;
  if (f.type === 'IMAGE') {
    trackRxBytes(9 + f.payload.length);  // 0xCC(1)+Len(2)+Frame(2)+W(1)+H(1)+Fmt(1)+payload+CS(1)
  } else if (f.type === 'LOG') {
    trackRxBytes(4 + f.length);
  } else if (f.type === 'RESOURCE') {
    trackRxBytes(f.length + 4);
    current.value = resourceManager.getCurrentData();
    const d = current.value;
    const combined = f.resData.byteLength === VEHICLE_RESOURCE_LENGTH;
    const vehicleData = combined ? new DataView(f.resData.buffer, f.resData.byteOffset, f.resData.byteLength) : null;
    const rawYaw = vehicleData ? vehicleData.getInt16(7) : hasYawResourceLayout.value ? d?.res[4] : undefined;
    if (rawYaw !== undefined) {
      const yaw = (rawYaw % 3600) / 10;
      yawDeg.value = yaw > 180 ? yaw - 360 : yaw < -180 ? yaw + 360 : yaw;
    } else {
      yawDeg.value = null;
    }
    const legacyWheels = hasVehicleResourceLayout.value && f.resData.byteLength === LEGACY_ATTITUDE_RESOURCE_LENGTH;
    if (vehicleData) recordWheelSpeeds(vehicleData.getInt16(9) / 1000, vehicleData.getInt16(11) / 1000);
    else if (legacyWheels && d) recordWheelSpeeds(d.res[5] / 1000, d.res[6] / 1000);
    else if (hasWheelResourceFrame) wheelSpeeds.value = { left: [], right: [] };
    hasWheelResourceFrame = combined || legacyWheels;
    if (d) {
      const pts = [...slotPoints.value];
      d.values.forEach((v, i) => pushPoint(pts, i, v));
      // romPoints: (ROM_TOTAL - res[1]) / ROM_TOTAL * 100
      const romFree = d.res[1] ?? 0;
      romPoints.value = [...romPoints.value.slice(-(HISTORY - 1)), Math.round((32768 - romFree) / 32768 * 100)];
      slotPoints.value = pts;
    }
  }
});

imageManager.on((event) => {
  if (event.type === 'STATS_UPDATED') imageFps.value = event.stats.currentFps;
});
logManager.on((event) => {
  if (event.type !== 'LOG_RECEIVED') return;
  mcuLogs.value = [...mcuLogs.value, event.entry.text];
  // Older firmware reports measured wheel speeds through the log instead.
  if (hasWheelResourceFrame) return;
  const samples = event.entry.text.matchAll(/^Speed L=(-?\d+\.\d+) R=(-?\d+\.\d+) m\/s\r?$/gm);
  for (const [, left, right] of samples) {
    const leftSpeed = Number(left);
    const rightSpeed = Number(right);
    if (!Number.isFinite(leftSpeed) || !Number.isFinite(rightSpeed)) continue;
    recordWheelSpeeds(leftSpeed, rightSpeed);
  }
});
serialManager.on((event) => {
  if (event.type === 'FRAME' && event.frame.type === 'CLI') {
    const f = event.frame;
    if (f.text.startsWith('rc ')) return;
    cliOutput.value += f.text;
    cliRunning.value = (f.flags & 0x01) === 0; // CONT=0x00 → running, END=0x01 → done
  }
});

export function useTelemetry() {
  const hasSignal = computed(() => current.value !== null);

  function readSlot(slotIdx: number): number | null {
    const data = current.value;
    if (!data || slotIdx >= data.res.length) return null;
    const value = data.values[slotIdx];
    return Number.isFinite(value) ? value : null;
  }

  // 按 slot id 取当前值
  const slotValue = (slotIdx: number) => computed(() => readSlot(slotIdx));

  // 兼容旧仪表盘：按默认槽顺序取值
  const cpuVal    = slotValue(0);
  const ramVal    = computed(() => {
    const v = current.value?.res[2];
    return v !== undefined ? Math.round((2560 - v) / 2560 * 100) : null;
  });
  const speedMs   = computed(() => {
    const v = slotValue(3).value;
    return v !== null ? v.toFixed(2) : null;
  });
  const romVal = computed(() => {
    if (!hasSignal.value) return null;
    const romFree = current.value!.res[1] ?? 0;
    return Math.round((32768 - romFree) / 32768 * 100);
  });

  const cpuPoints   = computed(() => slotPoints.value[0] ?? []);
  const ramPoints   = computed(() => slotPoints.value[2] ?? []);
  const speedPoints = computed(() => slotPoints.value[3] ?? []);

  const networkRxLabel = computed(() => {
    if (networkRxKbps.value === null) return 'No Signal';
    const bps = networkRxKbps.value;
    return bps >= 1024 ? `${(bps / 1024).toFixed(1)} KB/s` : `${Math.round(bps)} B/s`;
  });

  const SLOT_COLORS = ['#242424', '#20b8a6', '#c7d54f', '#f59e0b', '#a78bfa', '#6366f1', '#ec4899'];

  const overviewCards = computed(() => {
    const NS = 'No Signal';
    type Card = { id: string; label: string; value: string; color: string; points: number[]; max: number; isServo: boolean; angle: number | null; attitude?: AttitudeAngles; chartType: 'line' | 'delta' };
    const cards: Card[] = resourceSlots.map(slot => {
      const raw = readSlot(slot.id);
      const display = raw !== null
        ? `${Number.isInteger(raw) ? raw : raw.toFixed(2)}${slot.unit ? ' ' + slot.unit : ''}`
        : NS;
      return {
        id: `slot_${slot.id}`,
        label: slot.label,
        value: display,
        color: SLOT_COLORS[slot.id % SLOT_COLORS.length],
        points: slotPoints.value[slot.id] ?? [],
        max: 100,
        isServo: slot.label.toLowerCase().includes('servo'),
        angle: raw,
        chartType: slot.chart === 'delta' ? 'delta' : 'line' as 'line' | 'delta',
      };
    });

    const axisCards = ATTITUDE_AXES.map(axis => cards.find(card => card.label.trim().toLowerCase() === axis));
    const firstAxisIndex = cards.findIndex(card => axisCards.includes(card));
    if (firstAxisIndex !== -1) {
      const [yaw, pitch, roll] = axisCards;
      const attitude = { yaw: yaw?.angle ?? null, pitch: pitch?.angle ?? null, roll: roll?.angle ?? null };
      const firstAxis = cards[firstAxisIndex];
      for (let index = cards.length - 1; index >= 0; index--) {
        if (axisCards.includes(cards[index])) cards.splice(index, 1);
      }
      cards.splice(firstAxisIndex, 0, { ...firstAxis, id: 'attitude', label: 'Attitude', attitude });
    }

    cards.push({
      id: 'network', label: 'Network RX',
      value: networkRxLabel.value,
      color: '#6366f1',
      points: networkPoints.value, max: 500, isServo: false, angle: null, chartType: 'line',
    });

    return cards;
  });

  onMounted(() => {
    if (refCount++ === 0) {
      logManager.start();
      imageManager.start();
      /* 模拟数据仅在网页的 front 模式启用。 */
      if (import.meta.env.MODE === 'front') {
        stopMock = startFrontendMock(serialManager);
      }
    }
  });

  onUnmounted(() => {
    if (--refCount === 0) {
      logManager.stop();
      imageManager.stop();
      stopMock?.();
      stopMock = undefined;
    }
  });

  return {
    serialManager, resourceManager, imageManager,
    current, mcuLogs, clearMcuLogs, cliOutput, cliRunning, imageFps, wheelSpeeds, axleSpeedPoints, yawDeg,
    slotPoints, networkPoints, networkRxKbps, networkRxLabel,
    resourceSlots, overviewCards,
    hasSignal, cpuVal, ramVal, romVal, speedMs,
    cpuPoints, ramPoints, romPoints, speedPoints,
    slotValue,
  };
}

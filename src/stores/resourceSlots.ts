import { reactive, ref, watch } from 'vue';
import { envContext } from './envVars';
import { evaluateResourceExpression } from './resourceExpression';

export type SlotType = 'u8' | 'u16' | 'i16' | 'u32' | 'i32' | 'u64' | 'i64';

export interface ResourceSlot {
  id: number;
  label: string;
  type: SlotType;
  expr: string;
  unit: string;
  chart: 'line' | 'delta';
  enabled: boolean;
}

export const SLOT_BYTES: Record<SlotType, number> = {
  u8: 1, u16: 2, i16: 2, u32: 4, i32: 4, u64: 8, i64: 8,
};

const DEFAULT_SLOTS: ResourceSlot[] = [
  { id: 0, label: 'CPU',      type: 'u8',  expr: 'res[0]',                              unit: '%',   chart: 'line',  enabled: true  },
  { id: 1, label: 'RAM', type: 'u16', expr: '(RAM_TOTAL-res[1])/RAM_TOTAL*100',    unit: '%',   chart: 'line',  enabled: true  },
  { id: 2, label: 'ROM', type: 'u16', expr: '(ROM_TOTAL-res[2])/ROM_TOTAL*100',    unit: '%',   chart: 'line',  enabled: true  },
  { id: 3, label: 'Speed',    type: 'i16', expr: 'res[3]/1000.0',                       unit: 'm/s', chart: 'line',  enabled: true  },
  { id: 4, label: 'Yaw',      type: 'i16', expr: 'res[4] / 10', unit: '°', chart: 'delta', enabled: true },
  { id: 5, label: 'Pitch',    type: 'i16', expr: 'res[5] / 10', unit: '°', chart: 'delta', enabled: true },
  { id: 6, label: 'Roll',     type: 'i16', expr: 'res[6] / 10', unit: '°', chart: 'delta', enabled: true },
];

const LEGACY_FRAME_DATA_LENGTH = 9;
const DEFAULT_FRAME_DATA_LENGTH = DEFAULT_SLOTS.reduce((size, slot) => size + SLOT_BYTES[slot.type], 0);

const STORAGE_KEY = 'tv_resource_slots';
const STORAGE_VERSION = '10';
const VERSION_KEY = 'tv_resource_slots_ver';
const LENGTH_KEY = 'tv_resource_frame_data_length';

function load(): { slots: ResourceSlot[]; length: number } {
  try {
    const version = localStorage.getItem(VERSION_KEY);
    if (version !== STORAGE_VERSION && version !== '9') {
      localStorage.removeItem(STORAGE_KEY);
      localStorage.removeItem(LENGTH_KEY);
      localStorage.setItem(VERSION_KEY, STORAGE_VERSION);
    }
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const slots: ResourceSlot[] = JSON.parse(raw);
      const storedLength = Number(localStorage.getItem(LENGTH_KEY));
      let length = storedLength || (version === '9' ? LEGACY_FRAME_DATA_LENGTH : DEFAULT_FRAME_DATA_LENGTH);
      if (version === '9') {
        const legacyDefaultLayout = length === LEGACY_FRAME_DATA_LENGTH && slots.length === 5 &&
          slots.every((slot, index) =>
            slot.id === index && slot.type === DEFAULT_SLOTS[index].type &&
            slot.label.toLowerCase() === (index === 4 ? 'servo' : DEFAULT_SLOTS[index].label.toLowerCase()),
          );
        if (legacyDefaultLayout) {
          slots[4].label = 'Yaw';
          slots.push(...DEFAULT_SLOTS.slice(5).map(slot => ({ ...slot })));
          length = DEFAULT_FRAME_DATA_LENGTH;
        }
        localStorage.setItem(STORAGE_KEY, JSON.stringify(slots));
        localStorage.setItem(LENGTH_KEY, String(length));
        localStorage.setItem(VERSION_KEY, STORAGE_VERSION);
      }
      return { slots, length };
    }
    if (version === '9') localStorage.setItem(VERSION_KEY, STORAGE_VERSION);
  } catch {}
  return { slots: DEFAULT_SLOTS.map(slot => ({ ...slot })), length: DEFAULT_FRAME_DATA_LENGTH };
}

const saved = load();
export const resourceSlots = reactive(saved.slots);
export const frameDataLength = ref(saved.length);

watch(resourceSlots, () => {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(resourceSlots));
}, { deep: true });

watch(frameDataLength, (v) => {
  localStorage.setItem(LENGTH_KEY, String(v));
});

/** Reassign sequential ids and update res[N] references in expressions. */
export function reindexSlots(): void {
  const oldToNew = new Map<number, number>();
  resourceSlots.forEach((slot, i) => {
    oldToNew.set(slot.id, i);
    slot.id = i;
  });
  for (const slot of resourceSlots) {
    slot.expr = slot.expr.replace(/res\[(\d+)\]/g, (_m, n: string) => {
      const oldId = parseInt(n, 10);
      const newId = oldToNew.get(oldId);
      return newId !== undefined ? `res[${newId}]` : _m;
    });
  }
}

export function totalBytes(): number {
  return resourceSlots.reduce((s, slot) => s + SLOT_BYTES[slot.type], 0);
}

export function evalExpr(expr: string, res: number[]): number {
  return evaluateResourceExpression(expr, res, envContext());
}

export function resetToDefault() {
  resourceSlots.splice(0, resourceSlots.length, ...DEFAULT_SLOTS.map(s => ({ ...s })));
  frameDataLength.value = DEFAULT_FRAME_DATA_LENGTH;
  localStorage.setItem(VERSION_KEY, STORAGE_VERSION);
}

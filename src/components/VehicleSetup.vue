<template>
  <details class="vehicle-setup" :open="!compact">
    <summary>Vehicle Setup</summary>
    <div class="setup-body">
      <form v-if="profile" class="setup-form" @submit.prevent="apply">
        <strong>{{ profile.model === 'differential' ? 'Differential' : 'Servo steering' }}</strong>
        <fieldset :disabled="disabled">
          <label>
            <span>Speed limit (m/s)</span>
            <input v-model.number="speed" type="number" min="0.001" :max="profile.maxSpeed / 1000" step="0.001" required />
          </label>
          <label v-if="profile.model === 'differential'">
            <span>Turn radius R (m)</span>
            <input v-model.number="radius" type="number" :min="profile.minRadius / 1000" :max="profile.maxRadius / 1000" step="0.001" required />
          </label>
          <template v-else>
            <label>
              <span>Max left turn (°)</span>
              <input v-model.number="left" type="number" min="0.001" :max="profile.maxLeft / 1000" step="0.001" required />
            </label>
            <label>
              <span>Max right turn (°)</span>
              <input v-model.number="right" type="number" min="0.001" :max="profile.maxRight / 1000" step="0.001" required />
            </label>
          </template>
        </fieldset>
        <dl class="geometry">
          <template v-if="profile.model === 'differential'">
            <dt>Track width</dt><dd>{{ profile.track / 1000 }} m</dd>
          </template>
          <template v-else>
            <dt>Wheelbase</dt><dd>{{ profile.wheelbase / 1000 }} m</dd>
            <dt>Est. radius L/R</dt><dd>{{ servoRadii }}</dd>
          </template>
        </dl>
        <div class="setup-actions">
          <button type="submit" :disabled="disabled || !changed">Apply</button>
          <button type="button" :disabled="disabled" aria-label="Read vehicle settings" title="Read vehicle settings" @click="$emit('read')">
            <Icon icon="lucide:refresh-cw" />
          </button>
        </div>
      </form>
      <template v-else-if="connected && !busy">
        <button type="button" :disabled="disabled" @click="$emit('read')">Read settings</button>
      </template>
      <p v-if="busy || message || !connected" class="setup-status" role="status">
        {{ busy ? 'Waiting for vehicle…' : message || 'Remote serial disconnected' }}
      </p>
    </div>
  </details>
</template>

<script setup lang="ts">
import { Icon } from '@iconify/vue';
import { computed, ref, watch } from 'vue';
import { validSettings, type VehicleProfile, type VehicleSettings } from '../serial/remote-profile';

const props = defineProps<{
  compact: boolean;
  connected: boolean;
  disabled: boolean;
  busy: boolean;
  message: string;
  profile: VehicleProfile | null;
}>();
const emit = defineEmits<{ read: []; apply: [settings: VehicleSettings] }>();
const speed = ref<number | string>('');
const radius = ref<number | string>('');
const left = ref<number | string>('');
const right = ref<number | string>('');

watch(() => props.profile, profile => {
  if (!profile) return;
  speed.value = profile.speed / 1000;
  if (profile.model === 'differential') radius.value = profile.radius / 1000;
  else {
    left.value = profile.left / 1000;
    right.value = profile.right / 1000;
  }
}, { immediate: true });

const wire = (value: number | string) => typeof value === 'number' ? Math.round(value * 1000) : 0;
const draft = computed<VehicleSettings>(() => props.profile?.model === 'servo'
  ? { model: 'servo', speed: wire(speed.value), left: wire(left.value), right: wire(right.value) }
  : { model: 'differential', speed: wire(speed.value), radius: wire(radius.value) });

const changed = computed(() => {
  const profile = props.profile;
  const settings = draft.value;
  if (!profile || !validSettings(profile, settings)) return false;
  if (profile.speed !== settings.speed) return true;
  if (profile.model === 'differential' && settings.model === 'differential') return profile.radius !== settings.radius;
  return profile.model === 'servo' && settings.model === 'servo' && (profile.left !== settings.left || profile.right !== settings.right);
});

const servoRadii = computed(() => {
  const profile = props.profile;
  if (profile?.model !== 'servo') return '';
  const estimate = (angle: number) => (profile.wheelbase / 1000 / Math.tan(angle * Math.PI / 180000)).toFixed(2);
  return `${estimate(profile.left)} / ${estimate(profile.right)} m`;
});

function apply() {
  if (!props.disabled && changed.value) emit('apply', draft.value);
}
</script>

<style scoped>
.vehicle-setup { min-width: 0; font-size: 12px; color: var(--text); }
summary { padding: 7px 0; font-weight: 700; cursor: pointer; }
.setup-body, .setup-form, fieldset, label { display: grid; gap: 6px; min-width: 0; }
.setup-body { padding-bottom: 9px; }
fieldset { margin: 0; padding: 0; border: 0; }
fieldset:disabled { opacity: .65; }
label { gap: 3px; }
input, button {
  min-width: 0;
  min-height: 29px;
  padding: 4px 7px;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: var(--surface-alt);
  color: inherit;
  font: inherit;
}
button { cursor: pointer; }
button:disabled { cursor: default; opacity: .5; }
.setup-actions { display: flex; gap: 5px; }
.setup-actions button:last-child { display: inline-grid; place-items: center; }
.geometry { display: grid; gap: 2px; color: var(--text-muted); }
.geometry dd { margin: 0 0 3px; color: var(--text); }
.setup-status { margin: 0; color: var(--text-muted); overflow-wrap: anywhere; }

@media (max-width: 640px), (pointer: coarse) {
  .vehicle-setup { position: relative; }
  summary { padding: 8px 5px; }
  .setup-body {
    position: absolute;
    z-index: 4;
    bottom: calc(100% + 4px);
    left: 0;
    width: min(230px, 82vw);
    max-height: 60dvh;
    overflow: auto;
    padding: 9px;
    border: 1px solid var(--card-border);
    border-radius: 8px;
    background: var(--card-bg);
    box-shadow: var(--card-shadow);
    backdrop-filter: blur(20px);
  }
  input { font-size: 16px; }
}
</style>

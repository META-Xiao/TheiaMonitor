<template>
  <div class="attitude-heading">Attitude</div>
  <div class="yaw-scale" aria-hidden="true">
    <div class="yaw-track">
      <span
        v-for="tick in yawTicks"
        :key="tick.angle"
        class="yaw-tick"
        :class="{ 'yaw-zero': tick.angle === 0 }"
        :style="{ left: `${yawPercent(tick.angle)}%` }"
      >{{ tick.label }}</span>
      <span
        v-if="yawPosition !== null"
        class="yaw-slider"
        :class="{ 'yaw-wrap': yawWraps }"
        :style="{ left: `${yawPosition}%` }"
      />
    </div>
  </div>
  <div class="attitude-stage" :class="{ 'has-signal': hasSignal }" aria-hidden="true">
    <div class="attitude-horizon" :style="horizonStyle" />
    <div class="aircraft-marker">⌃</div>
  </div>
  <dl class="attitude-readings">
    <div>
      <dt>Yaw</dt>
      <dd>{{ formatAngle(angles.yaw) }}</dd>
    </div>
    <div>
      <dt>Pitch</dt>
      <dd>{{ formatAngle(angles.pitch) }}</dd>
    </div>
    <div>
      <dt>Roll</dt>
      <dd>{{ formatAngle(angles.roll) }}</dd>
    </div>
  </dl>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import type { AttitudeAngles } from '../composables/useTelemetry';

const props = defineProps<{ angles: AttitudeAngles }>();
const yawTicks = [
  { angle: -180, label: '−180°' },
  { angle: -90, label: '−90°' },
  { angle: 0, label: '0°' },
  { angle: 90, label: '+90°' },
  { angle: 180, label: '+180°' },
];
const yawWraps = ref(false);
const rollRotation = ref(0);
const hasSignal = computed(() => Object.values(props.angles).some(angle => angle !== null));

function yawPercent(angle: number): number {
  return (angle + 180) / 3.6;
}

const yawPosition = computed(() => {
  const yaw = props.angles.yaw;
  if (yaw === null) return null;
  const wrapped = ((yaw % 360 + 540) % 360) - 180;
  return yawPercent(wrapped === -180 && yaw > 0 ? 180 : wrapped);
});

// A heading across the seam belongs at the other endpoint immediately.
watch(yawPosition, (position, previous) => {
  yawWraps.value = position !== null && previous !== null && Math.abs(position - previous) > 50;
});

// Keep the turn continuous when an angle wraps from +180° to -180°.
function nearestRotation(previous: number, target: number): number {
  const delta = (target - previous) % 360;
  return previous + ((delta + 540) % 360 - 180);
}

watch(() => props.angles.roll, angle => {
  rollRotation.value = nearestRotation(rollRotation.value, angle ?? 0);
}, { immediate: true });

const horizonStyle = computed(() => {
  const pitch = Math.max(-90, Math.min(90, props.angles.pitch ?? 0));
  return {
    transform: `translate(-50%, -50%) rotate(${-rollRotation.value}deg) translateY(${pitch / 1.8}cqh)`,
  };
});

function formatAngle(angle: number | null): string {
  return angle === null ? '--' : `${angle.toFixed(1)}°`;
}
</script>

<style scoped>
.attitude-heading {
  color: var(--text-dim);
  font-size: 11px;
  font-weight: 900;
}
.yaw-scale {
  position: relative;
  flex: 0 0 22px;
  margin-top: 3px;
}
.yaw-track {
  position: absolute;
  top: 13px;
  left: 11px;
  right: 11px;
  height: 1px;
  background: var(--text-dim);
}
.yaw-tick {
  position: absolute;
  top: -13px;
  color: var(--text-dim);
  font-size: 8px;
  font-weight: 700;
  line-height: 9px;
  transform: translateX(-50%);
  white-space: nowrap;
}
.yaw-tick::after {
  content: '';
  position: absolute;
  top: 10px;
  left: 50%;
  width: 1px;
  height: 4px;
  background: currentColor;
}
.yaw-zero { color: var(--text); }
.yaw-zero::after {
  top: 9px;
  height: 5px;
}
.yaw-slider {
  position: absolute;
  top: 2px;
  width: 10px;
  height: 7px;
  transform: translateX(-50%);
  background: #80daf5;
  clip-path: polygon(50% 0, 100% 100%, 0 100%);
  transition: left 180ms ease-out;
}
.yaw-slider.yaw-wrap { transition: none; }
.attitude-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  container-type: size;
  margin: 3px 0 5px;
  overflow: hidden;
  border-radius: 9px;
  background: #edf1ec;
  opacity: 0.55;
}
.attitude-stage.has-signal { opacity: 1; }
.attitude-horizon {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 250cqmax;
  aspect-ratio: 1;
  background: linear-gradient(
    #88c7ef 0 calc(50% - 1px),
    #fff calc(50% - 1px) calc(50% + 1px),
    #d9b06a calc(50% + 1px)
  );
  transition: transform 220ms ease-out;
}
.aircraft-marker {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  color: #242424;
  font-size: 34px;
  font-weight: 900;
  line-height: 1;
  text-shadow: 0 1px 0 #fff;
}
.attitude-readings {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 2px;
  margin: 0;
  text-align: center;
}
.attitude-readings dt {
  color: var(--text-dim);
  font-size: 9px;
  font-weight: 700;
}
.attitude-readings dd {
  margin: 0;
  color: var(--text);
  font-size: 10px;
  font-weight: 800;
  line-height: 1.25;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
@media (prefers-reduced-motion: reduce) {
  .attitude-horizon,
  .yaw-slider { transition: none; }
}
</style>

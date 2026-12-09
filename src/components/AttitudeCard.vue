<template>
  <div class="attitude-heading">Attitude</div>
  <div class="attitude-axes">
    <div v-for="axis in axes" :key="axis.name" class="attitude-axis">
      <span>{{ axis.name }}</span>
      <span
        class="axis-indicator"
        :class="[axis.kind, { 'has-signal': axis.angle !== null }]"
        aria-hidden="true"
      >
        <i :style="{ transform: axis.transform }" />
      </span>
      <b>{{ axis.angle === null ? '--' : `${axis.angle.toFixed(1)}°` }}</b>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import type { AttitudeAngles } from '../composables/useTelemetry';

const props = defineProps<{ angles: AttitudeAngles }>();
const axes = computed(() => {
  const { yaw, pitch, roll } = props.angles;
  const pitchOffset = Math.max(-90, Math.min(90, pitch ?? 0)) / 15;
  return [
    { name: 'Yaw', kind: 'yaw', angle: yaw, transform: `rotate(${yaw ?? 0}deg)` },
    { name: 'Pitch', kind: 'pitch', angle: pitch, transform: `translateY(${pitchOffset}px)` },
    { name: 'Roll', kind: 'roll', angle: roll, transform: `rotate(${-(roll ?? 0)}deg)` },
  ];
});
</script>

<style scoped>
.attitude-heading {
  color: var(--text-dim);
  font-size: 11px;
  font-weight: 900;
}
.attitude-axes {
  display: grid;
  gap: 3px;
  margin-top: 6px;
}
.attitude-axis {
  display: grid;
  grid-template-columns: 1fr 20px minmax(48px, auto);
  align-items: center;
  gap: 3px;
  color: var(--text-dim);
  font-size: 10px;
  font-weight: 700;
}
.attitude-axis b {
  color: var(--text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.axis-indicator {
  position: relative;
  width: 20px;
  height: 16px;
  overflow: hidden;
  border-radius: 5px;
  background: #e6eae6;
  opacity: 0.5;
}
.axis-indicator.has-signal { opacity: 1; }
.axis-indicator i {
  position: absolute;
  inset: 0;
  transition: transform 0.25s ease;
}
.axis-indicator.yaw i::before {
  content: '';
  position: absolute;
  inset: 2px 6px;
  background: #234c68;
  clip-path: polygon(50% 0, 100% 100%, 50% 76%, 0 100%);
}
.axis-indicator.pitch i,
.axis-indicator.roll i {
  inset: -8px;
  background: linear-gradient(#88c7ef 0 48%, #fff 48% 52%, #d9b06a 52%);
}
@media (prefers-reduced-motion: reduce) {
  .axis-indicator i { transition: none; }
}
</style>

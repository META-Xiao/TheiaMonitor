<template>
  <div class="attitude-heading">Attitude</div>
  <div class="attitude-stage" :class="{ 'has-signal': hasSignal }" aria-hidden="true">
    <div class="attitude-grid" />
    <div class="attitude-camera">
      <div class="aircraft" :style="aircraftStyle">
        <div class="aircraft-wings" />
        <div class="aircraft-tail" />
        <div class="aircraft-body" />
        <div class="aircraft-canopy" />
        <div class="aircraft-fin" />
      </div>
    </div>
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
const yawRotation = ref(0);
const rollRotation = ref(0);
const hasSignal = computed(() => Object.values(props.angles).some(angle => angle !== null));

// Keep the turn continuous when an angle wraps from +180° to -180°.
function nearestRotation(previous: number, target: number): number {
  const delta = (target - previous) % 360;
  return previous + ((delta + 540) % 360 - 180);
}

watch(() => props.angles.yaw, angle => {
  yawRotation.value = nearestRotation(yawRotation.value, angle ?? 0);
}, { immediate: true });
watch(() => props.angles.roll, angle => {
  rollRotation.value = nearestRotation(rollRotation.value, angle ?? 0);
}, { immediate: true });

const aircraftStyle = computed(() => ({
  transform: `rotateZ(${yawRotation.value}deg) rotateX(${-(props.angles.pitch ?? 0)}deg) rotateY(${rollRotation.value}deg)`,
}));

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
.attitude-stage {
  position: relative;
  flex: 1;
  min-height: 0;
  margin: 5px 0;
  overflow: hidden;
  border-radius: 9px;
  background: radial-gradient(ellipse at center, #29475d, #142536);
  perspective: 230px;
  opacity: 0.55;
}
.attitude-stage.has-signal { opacity: 1; }
.attitude-grid {
  position: absolute;
  inset: -35% -25%;
  transform: translateY(27%) rotateX(54deg);
  background-image:
    linear-gradient(#9ac8eb35 1px, transparent 1px),
    linear-gradient(90deg, #9ac8eb35 1px, transparent 1px);
  background-size: 13px 13px;
  background-position: center;
  mask-image: radial-gradient(ellipse, black 20%, transparent 65%);
}
.attitude-camera {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  transform: rotateX(32deg);
  transform-style: preserve-3d;
}
.aircraft {
  position: relative;
  width: min(66%, 92px);
  height: 83%;
  transform-style: preserve-3d;
  transition: transform 220ms ease-out;
}
.aircraft > div { position: absolute; }
.aircraft-wings {
  inset: 33% 1% 24%;
  background: linear-gradient(180deg, #a9ecff 18%, #58aee0 77%, #367cae);
  clip-path: polygon(50% 0, 99% 63%, 100% 100%, 50% 71%, 0 100%, 1% 63%);
}
.aircraft-tail {
  inset: 72% 25% 7%;
  background: #6dbde8;
  clip-path: polygon(50% 0, 98% 71%, 100% 100%, 50% 74%, 0 100%, 2% 71%);
}
.aircraft-body {
  inset: 0 41% 2%;
  border-radius: 48% 48% 35% 35% / 28% 28% 57% 57%;
  background: linear-gradient(90deg, #76adc8, #f3fcff 47%, #c6e9f6 68%, #77b3cb);
  transform: translateZ(2px);
}
.aircraft-canopy {
  inset: 19% 44% 53%;
  border-radius: 45% 45% 35% 35%;
  background: linear-gradient(165deg, #12314b, #387aa8 75%, #7ecceb);
  transform: translateZ(3px);
}
.aircraft-fin {
  inset: 69% calc(50% - 7px) 5%;
  transform: rotateY(-90deg);
  clip-path: polygon(50% 0, 100% 68%, 90% 100%, 50% 100%);
  background: #9ad9f5;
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
  .aircraft { transition: none; }
}
</style>

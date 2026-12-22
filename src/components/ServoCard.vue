<template>
  <div class="mini-head">
    <span>{{ label }}</span><b>{{ angle === null ? '--' : `${angle.toFixed(1)}°` }}</b>
  </div>
  <div class="attitude">
    <div class="sky" :style="{ transform: `translate(-50%, -50%) rotate(${visualDeg}deg)` }">
      <i />
    </div>
    <div class="aircraft">⌃</div>
    <div class="ticks">
      <span>-45</span><span>0</span><span>45</span>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ label: string; angle: number | null }>();
const visualDeg = computed(() => Math.max(-45, Math.min(45, props.angle ?? 0)));
</script>

<style scoped>
.mini-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text-dim);
  font-size: 11px;
  font-weight: 900;
}
.mini-head b {
  min-width: 8ch;
  color: var(--text);
  text-align: right;
  white-space: nowrap;
  font: 700 15px "JetBrains Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.attitude {
  position: relative;
  container-type: size;
  height: calc(100% - 30px);
  margin-top: 10px;
  border-radius: 16px;
  overflow: hidden;
  background: #edf1ec;
}
.sky {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 142cqmax;
  aspect-ratio: 1;
  background: linear-gradient(#88c7ef 0 49%, #fff 49% 51%, #d9b06a 51%);
  transition: transform 0.45s ease;
}
.sky i {
  position: absolute;
  left: 50%; top: 50%;
  width: 160%; height: 1px;
  background: rgba(255,255,255,0.9);
  transform: translate(-50%, -50%);
}
.aircraft {
  position: absolute;
  left: 50%; top: 50%;
  transform: translate(-50%, -50%);
  font-size: 38px;
  font-weight: 900;
  color: #242424;
  text-shadow: 0 1px 0 #fff;
}
.ticks {
  position: absolute;
  left: 12px; right: 12px; bottom: 8px;
  display: flex;
  justify-content: space-between;
  color: rgba(36,36,36,0.54);
  font-size: 10px;
  font-weight: 900;
}
</style>

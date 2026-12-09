<template>
  <svg class="yaw-indicator" viewBox="0 0 48 14" aria-hidden="true">
    <path class="track" d="M3 7H45 M3 5v4 M24 4v6 M45 5v4" />
    <circle v-if="marker !== null" :cx="marker" cy="7" r="2.8" />
  </svg>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const props = defineProps<{ angle: number | null }>();
const marker = computed(() => {
  if (props.angle === null) return null;
  return 24 + props.angle / 180 * 21;
});
</script>

<style scoped>
.yaw-indicator { width: 48px; height: 14px; filter: drop-shadow(0 1px 1px #0c1016); }
.track { fill: none; stroke: #b4c3ce; stroke-width: 1; }
circle { fill: #ffd28d; }
</style>

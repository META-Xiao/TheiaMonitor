<template>
  <div class="card-head">
    <span>{{ label }}</span><b>{{ value }}</b>
  </div>
  <slot>
    <svg :viewBox="`0 0 ${viewW} ${viewH}`" preserveAspectRatio="none" class="card-chart">
      <template v-if="points.length >= 2">
        <path class="card-area" :d="areaPath(points, viewW, viewH, chartMax, chartType === 'delta', chartMin)" />
        <path class="card-line" :d="chartType === 'delta' ? smoothPath(points, viewW, viewH, chartMax, chartMin) : linePath(points, viewW, viewH, chartMax, chartMin)" :style="color ? { stroke: color } : {}" />
      </template>
    </svg>
  </slot>
</template>

<script setup lang="ts">
import { computed } from 'vue';
import { useChartPath } from '../composables/useChartPath';

const props = withDefaults(defineProps<{
  label: string
  value: string
  color?: string
  points: number[]
  max?: number
  min?: number
  padding?: number
  viewW?: number
  viewH?: number
  chartType?: 'line' | 'delta'
  autoScale?: boolean
}>(), { max: 100, min: 0, padding: 9, viewW: 220, viewH: 88, chartType: 'line', autoScale: false });

const { linePath, smoothPath, areaPath } = useChartPath(props.padding);

function niceStep(value: number): number {
  const rough = Math.max(value / 4, Number.EPSILON);
  const magnitude = 10 ** Math.floor(Math.log10(rough));
  const fraction = rough / magnitude;
  const factor = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return factor * magnitude;
}

const chartMax = computed(() => {
  if (!props.autoScale) return props.max;
  const peak = Math.max(0, ...props.points.filter(Number.isFinite).map(Math.abs));
  const step = niceStep(peak || 1);
  return Math.max(step, Math.ceil(peak / step) * step);
});
const chartMin = computed(() => props.autoScale ? -chartMax.value : props.min);
</script>

<style scoped>
.card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text-dim);
  font-size: 11px;
  font-weight: 900;
}
.card-head b {
  min-width: 8ch;
  color: var(--text);
  text-align: right;
  white-space: nowrap;
  font: 700 15px "JetBrains Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
}
.card-chart {
  width: 100%;
  flex: 1;
  min-height: 0;
  margin-top: 8px;
}
.card-area { fill: rgba(214, 232, 115, 0.28); }
.card-line { fill: none; stroke: #c7d54f; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
</style>

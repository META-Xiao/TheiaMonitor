type Metric = { values: number[]; total: number; maximum: number };

const metrics = new Map<string, Metric>();
let flushTimer: ReturnType<typeof setInterval> | null = null;
let context = 'idle';
const enabled = (() => {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('perfStats') === '1'
      || window.localStorage.getItem('theia-monitor.perfStats') === '1';
  } catch {
    return new URLSearchParams(window.location.search).get('perfStats') === '1';
  }
})();

export function performanceStatsEnabled(): boolean {
  return enabled;
}

export function setPerformanceContext(value: string): void {
  if (enabled) context = value;
}

export function getPerformanceContext(): string {
  return context;
}

export function recordPerformanceSample(name: string, value: number): void {
  if (!enabled || !Number.isFinite(value)) return;
  const key = `${context} · ${name}`;
  let metric = metrics.get(key);
  if (!metric) {
    metric = { values: [], total: 0, maximum: value };
    metrics.set(key, metric);
  }
  metric.values.push(value);
  metric.total += value;
  metric.maximum = Math.max(metric.maximum, value);
  if (!flushTimer) flushTimer = setInterval(flushPerformanceStats, 5000);
}

export function flushPerformanceStats(): void {
  if (!enabled) return;
  if (metrics.size === 0) {
    if (flushTimer) clearInterval(flushTimer);
    flushTimer = null;
    return;
  }
  const rows = Array.from(metrics, ([metric, values]) => {
    const sorted = [...values.values].sort((a, b) => a - b);
    const percentile = (fraction: number) => sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ?? 0;
    return {
      metric,
      samples: sorted.length,
      average: Number((values.total / sorted.length).toFixed(2)),
      p50: Number(percentile(0.5).toFixed(2)),
      p90: Number(percentile(0.9).toFixed(2)),
      max: Number(values.maximum.toFixed(2)),
    };
  });
  console.groupCollapsed('[Theia perf] 5s window');
  console.table(rows);
  console.groupEnd();
  metrics.clear();
}

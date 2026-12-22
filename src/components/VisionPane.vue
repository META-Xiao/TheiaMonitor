<template>
  <div class="vision-pane" :class="{ embedded, fill, frameless }" :style="frameless ? { '--stream-ratio': streamRatio } : undefined">
    <div v-if="!frameless" class="pane-head">
      <span>{{ title }}</span>
      <div v-if="showFps" class="pane-actions"><b class="pane-fps">{{ fps > 0 ? fps.toFixed(1) + ' FPS' : '-- FPS' }}</b></div>
    </div>
    <div class="canvas-wrap">
      <div class="canvas-frame" :class="{ live: hasSignal }">
        <canvas v-show="!frameless || hasSignal" ref="canvasEl" width="188" height="120" />
        <div v-if="!hasSignal" class="no-signal">NO SIGNAL</div>
        <slot name="overlay" />
      </div>
    </div>
    <div v-if="!frameless" class="vision-foot">
      <span class="source-size">{{ imageSize.w > 0 ? `Source ${imageSize.w}×${imageSize.h}` : 'Source --×--' }}</span>
      <div class="vision-controls">
        <button class="ctrl-btn" @click="feedPaused = !feedPaused" :title="feedPaused ? 'Resume feed' : 'Pause feed'">
          <Icon :icon="feedPaused ? 'lucide:play' : 'lucide:pause-circle'" />
        </button>
        <button class="ctrl-btn" @click="takeScreenshot" title="Screenshot">
          <Icon icon="lucide:camera" />
        </button>
        <VideoRecordControls v-if="showRecording" :has-signal="hasSignal" />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, ref } from 'vue';
import { Icon } from '@iconify/vue';
import VideoRecordControls from './VideoRecordControls.vue';

const props = withDefaults(defineProps<{
  fps: number;
  imageSize: { w: number; h: number };
  title?: string;
  embedded?: boolean;
  fill?: boolean;
  frameless?: boolean;
  hasSignal?: boolean;
  showFps?: boolean;
  showRecording?: boolean;
}>(), { title: 'Vision stream', embedded: false, fill: false, frameless: false, hasSignal: true, showFps: true, showRecording: true });

const canvasEl = ref<HTMLCanvasElement>();
const feedPaused = ref(false);
const streamRatio = computed(() => {
  const { w, h } = props.imageSize;
  return w > 0 && h > 0 ? w / h : 188 / 120;
});

function takeScreenshot() {
  const c = canvasEl.value;
  if (!c) return;
  const a = document.createElement('a');
  const now = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  a.download = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}-${pad(now.getHours())}-${pad(now.getMinutes())}-${pad(now.getSeconds())}.png`;
  a.href = c.toDataURL('image/png');
  a.click();
}

defineExpose({
  canvas: canvasEl,
  isPaused: feedPaused,
});
</script>

<style scoped>
.vision-pane {
  position: relative;
  min-width: 0;
  height: 720px;
  border-radius: 26px;
  overflow: hidden;
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  box-shadow: var(--card-shadow);
  backdrop-filter: blur(22px);
}

.pane-head,
.vision-foot {
  position: absolute;
  z-index: 2;
  left: 16px;
  right: 16px;
  display: flex;
  justify-content: space-between;
  align-items: center;
  color: var(--text-muted);
  font-size: 12px;
  font-weight: 900;
}
.pane-head { top: 14px; }
.vision-foot { bottom: 12px; }
.pane-fps,
.source-size {
  display: inline-block;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.pane-fps { min-width: 8ch; text-align: right; }
.source-size { min-width: 15ch; }

.canvas-wrap {
  position: absolute;
  inset: 58px 16px 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  background:
    linear-gradient(rgba(36, 36, 36, 0.04) 1px, transparent 1px),
    linear-gradient(90deg, rgba(36, 36, 36, 0.04) 1px, transparent 1px);
  background-size: 24px 24px;
  border-radius: 32px;
  overflow: hidden;
}
.canvas-wrap canvas {
  width: 100%;
  height: 100%;
  object-fit: contain;
  image-rendering: pixelated;
  border-radius: 20px;
  filter: saturate(0.95);
}

.vision-controls {
  display: flex;
  gap: 8px;
}
.vision-controls :deep(.ctrl-btn) {
  width: 36px;
  height: 36px;
  border-radius: 999px;
  border: 1px solid var(--card-border);
  background: var(--card-bg);
  backdrop-filter: blur(12px);
  color: var(--text);
  display: grid;
  place-items: center;
  cursor: pointer;
  font-size: 16px;
  transition: background 150ms, color 150ms;
}
.vision-controls :deep(.ctrl-btn:hover) { background: var(--surface); }
.vision-controls :deep(.ctrl-btn.recording) { color: #f59e0b; }
.vision-controls :deep(.ctrl-btn.stop) { color: #ef4444; }

.pane-actions { display: flex; align-items: center; gap: 10px; }
.no-signal { position: absolute; inset: 0; display: grid; place-items: center; color: var(--text-dim); font: 700 13px "JetBrains Mono", monospace; letter-spacing: .15em; }
.vision-pane.embedded { height: auto; min-height: 420px; border: 0; border-radius: 0; background: transparent; box-shadow: none; backdrop-filter: none; }
.embedded .canvas-wrap { inset: 58px 12px 64px; border-radius: 12px; }
.embedded canvas { border-radius: 0; }
.fill .canvas-wrap canvas { object-fit: fill; }
.fill.embedded .canvas-wrap { inset: 42px 4px 48px; }
.embedded .vision-foot { flex-wrap: wrap; gap: 8px; font-size: 10px; }
.embedded .vision-controls :deep(.ctrl-btn) { width: 28px; height: 28px; font-size: 14px; }
.embedded .vision-controls { gap: 5px; }

@media (max-width: 1280px) {
  .vision-pane { height: 420px; }
}
@media (max-width: 760px) {
  .vision-pane { height: 320px; }
}
@media (max-width: 640px) { .vision-pane { height: 280px; } }

.canvas-frame { display: contents; }
.vision-pane.frameless {
  border: 0;
  border-radius: 0;
  background: transparent;
  box-shadow: none;
  backdrop-filter: none;
}
.frameless .canvas-wrap {
  inset: 0;
  container-type: size;
  background: transparent;
  border-radius: 0;
}
.frameless .canvas-frame {
  --feather: clamp(5px, 2cqw, 22px);
  --edge-x: linear-gradient(to right, transparent, #000 var(--feather), #000 calc(100% - var(--feather)), transparent);
  --edge-y: linear-gradient(to bottom, transparent, #000 var(--feather), #000 calc(100% - var(--feather)), transparent);
  position: relative;
  display: block;
  width: min(100cqw, calc(100cqh * var(--stream-ratio)));
  aspect-ratio: var(--stream-ratio);
  border-radius: clamp(12px, 2.5cqw, 26px);
  overflow: hidden;
  isolation: isolate;
}
.frameless canvas {
  display: block;
  border-radius: inherit;
  filter: none;
  mask: var(--edge-x), var(--edge-y);
  mask-composite: intersect;
}
.frameless .canvas-frame.live::after {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  content: '';
  pointer-events: none;
  backdrop-filter: blur(5px);
  background: rgba(224, 239, 255, .07);
  mask: linear-gradient(#000, #000), var(--edge-x), var(--edge-y);
  mask-composite: subtract, intersect;
}
</style>

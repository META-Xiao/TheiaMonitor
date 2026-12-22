<template>
  <main class="vision-page">
    <PageHeading subtitle="Perspective image workspace" title="Vision" />
    <section class="workbench">
      <article class="stream-card">
        <header class="stream-toolbar">
          <b>{{ fps > 0 ? fps.toFixed(1) + ' FPS' : '-- FPS' }}</b>
        </header>
        <VisionPane ref="sourcePane" embedded :show-fps="false" :fps="fps" :image-size="sourceSize" :has-signal="!!frame" />
        <VisionPane ref="outputPane" class="ipm-pane" embedded fill title="IPM" :show-fps="false" :show-recording="false"
          :fps="fps" :image-size="outputSize" :has-signal="!!frame && !!ipmView" />
      </article>
      <aside class="resource-card" aria-label="Vision resources" />
    </section>
  </main>
</template>

<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { visionRecordingKey } from '../composables/useVisionRecording';
import PageHeading from '../components/PageHeading.vue';
import VisionPane from '../components/VisionPane.vue';
import type { ProcessedImageData } from '../serial/image-processor';
import { getIpmView, ipmMatrix, ipmEnabled, ipmNearLateralCorrection, ipmSourceRegion, ipmSmoothing, ipmViewScale, showCodec7Overlay } from '../stores/vision';
import { renderVisionFrame } from '../utils/visionFrame';
import { performanceStatsEnabled, recordPerformanceSample } from '../serial/performanceStats';

type IpmView = NonNullable<ReturnType<typeof getIpmView>>;
const props = withDefaults(defineProps<{ frame: ProcessedImageData | null; fps?: number; active?: boolean }>(), { fps: 0, active: true });
const sourcePane = ref<InstanceType<typeof VisionPane>>();
const outputPane = ref<InstanceType<typeof VisionPane>>();
const ipmView = shallowRef<ReturnType<typeof getIpmView>>(null);
const videoRecording = inject(visionRecordingKey);
videoRecording?.setSources(() => ({ source: sourcePane.value?.canvas,
  ipm: ipmView.value ? outputPane.value?.canvas : undefined }));
const sourceSize = computed(() => ({ w: props.frame?.width ?? 188, h: props.frame?.height ?? 120 }));
const outputSize = computed(() => ({ w: ipmView.value?.width ?? 0, h: ipmView.value?.height ?? 0 }));
let renderFrameId = 0;

watch([ipmMatrix, ipmEnabled, ipmViewScale, sourceSize], () => {
  ipmView.value = ipmEnabled.value ? getIpmView(ipmMatrix.value, sourceSize.value.w, sourceSize.value.h) : null;
}, { immediate: true });

const canvasImages = new WeakMap<HTMLCanvasElement, ImageData>();
function draw(canvas: HTMLCanvasElement | undefined, frame: ProcessedImageData | null,
  view?: IpmView, width = 188, height = 120) {
  if (!canvas) return;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return;
  if (!frame) {
    context.clearRect(0, 0, width, height);
    return;
  }

  let image = canvasImages.get(canvas);
  if (!image || image.width !== width || image.height !== height) {
    image = new ImageData(new Uint8ClampedArray(width * height * 4), width, height);
    canvasImages.set(canvas, image);
  }
  const measure = performanceStatsEnabled();
  const renderStartedAt = measure ? performance.now() : 0;
  renderVisionFrame(frame, ipmMatrix.value, view, view ? ipmSmoothing.value : true,
    showCodec7Overlay.value, image.data, ipmNearLateralCorrection.value, ipmSourceRegion.value);
  if (measure) {
    recordPerformanceSample(view ? 'vision.ipm-render.ms' : 'vision.source-render.ms', performance.now() - renderStartedAt);
  }
  const putStartedAt = measure ? performance.now() : 0;
  context.putImageData(image, 0, 0);
  if (measure) recordPerformanceSample('vision.put-image-data.ms', performance.now() - putStartedAt);
}

function render() {
  renderFrameId = 0;
  if (!props.active) return;
  const frame = props.frame;
  if (!sourcePane.value?.isPaused || !frame) {
    draw(sourcePane.value?.canvas, frame, undefined, sourceSize.value.w, sourceSize.value.h);
  }
  const view = ipmView.value;
  if (frame && view) {
    if (outputPane.value?.isPaused) return;
    draw(outputPane.value?.canvas, frame, view, view.width, view.height);
  } else draw(outputPane.value?.canvas, null);
}

function queueRender() {
  if (!props.active) {
    cancelAnimationFrame(renderFrameId);
    renderFrameId = 0;
    return;
  }
  if (renderFrameId) return;
  renderFrameId = requestAnimationFrame(render);
}

watch([() => props.frame, () => props.active, ipmView, ipmMatrix, ipmNearLateralCorrection, ipmSourceRegion, ipmSmoothing, showCodec7Overlay, () => sourcePane.value?.isPaused,
  () => outputPane.value?.isPaused], queueRender, { flush: 'post' });
onMounted(queueRender);
onBeforeUnmount(() => cancelAnimationFrame(renderFrameId));
</script>

<style scoped>
.vision-page { display: flex; flex-direction: column; gap: 18px; height: calc(100vh - 58px); padding: 0 28px var(--page-bottom-space, 36px); color: var(--text); }
.workbench { flex: 1; min-height: 420px; display: grid; grid-template-columns: minmax(0, 1fr) clamp(200px, 18vw, 280px); gap: 18px; }
.stream-card, .resource-card { min-width: 0; overflow: hidden; border: 1px solid var(--card-border); border-radius: 26px; background: var(--card-bg); box-shadow: var(--card-shadow); backdrop-filter: blur(22px); }
.stream-card { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); padding: 8px; grid-template-rows: auto minmax(0, 1fr); }
.stream-toolbar { grid-column: 1 / -1; display: flex; align-items: center; justify-content: flex-end; padding: 6px 16px 0; color: var(--text-muted); font-size: 12px; }
.ipm-pane { border-left: 1px solid var(--card-border); }
@media (max-width: 1100px) { .workbench { grid-template-columns: minmax(0, 1fr) 180px; } }
@media (max-width: 800px) { .vision-page { height: auto; min-height: calc(100vh - 58px); padding: 0 14px var(--page-bottom-space, 36px); } .workbench { grid-template-columns: minmax(0, 1fr); } .stream-card { grid-template-columns: minmax(0, 1fr); } .ipm-pane { border-left: 0; border-top: 1px solid var(--card-border); } .resource-card { min-height: 180px; } }
</style>

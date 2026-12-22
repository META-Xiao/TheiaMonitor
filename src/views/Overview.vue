<template>
  <div class="page" :class="{ 'remote-page-active': activeTab === REMOTE_TAB }" @click="closePopups">
    <nav class="nav">
      <b class="logo" @click="cliOpen = !cliOpen" title="Toggle CLI (Ctrl+J)"><img src="/img/Simple_logo.svg" class="logo-img" alt="logo" /></b>
      <div class="tabs">
        <button
          v-for="(tab, i) in tabs"
          :key="tab"
          :class="{ on: activeTab === i }"
          @click="activeTab = i"
        >
          {{ tab }}
        </button>
      </div>
      <AvatarMenu
        ref="avatarRef"
        :replay-ctrl="replayCtrl"
        :record-ctrl="recordCtrl"
        :replay-state="replayState"
        :replay-current="replayCurrent"
        :replay-total="replayTotal"
        :record-state="recordState"
        :uptime="uptime"
        @connect="connectActive"
        @disconnect="disconnectActive"
      />
    </nav>

    <div v-if="connectionError" class="connection-error" role="alert">
      <span>{{ connectionError }}</span>
      <button aria-label="Dismiss connection error" @click="connectionError = ''">×</button>
    </div>

    <main v-show="activeTab === 0" class="main">
      <p class="hello">{{ greeting }}, Trace Vector!</p>
      <h1>Theia Monitor</h1>

      <section class="content-layout">
        <div class="left-column">
          <section class="telemetry-card">
            <section class="telemetry-zone" @click="tzPickerOpen = false">
              <div
                v-for="card in visibleOverviewCards"
                :key="card.id"
                class="mini-card resource-card tz-card"
              >
                <AttitudeCard v-if="card.attitude" :angles="card.attitude" />
                <ServoCard v-else-if="card.isServo"
                  :label="card.label.toLowerCase() === 'servo' ? 'Servo attitude' : card.label"
                  :angle="card.angle" />
                <SensorCard v-else
                  :label="card.label"
                  :value="card.value"
                  :color="card.color"
                  :points="card.points"
                  :max="card.max"
                  :chart-type="card.chartType"
                  :auto-scale="card.label.trim().toLowerCase() === 'speed'"
                />
                <button class="tz-remove" @click.stop="removeOverviewCard(card.id)"><Icon icon="lucide:x" /></button>
              </div>
              <button
                v-if="visibleOverviewCards.length < 6 && hiddenSlotCards.length"
                class="mini-card resource-card tz-add-btn"
                @click.stop="openTzPicker"
                ref="tzAddBtnEl"
              >
                <Icon icon="lucide:plus" /><span>Add</span>
              </button>
              <Teleport to="body">
                <div v-if="tzPickerOpen" class="tz-picker" :style="tzPickerStyle" @click.stop>
                  <button v-for="c in hiddenSlotCards" :key="c.id" @click="addOverviewCard(c.id)">{{ c.label }}</button>
                </div>
              </Teleport>
            </section>

            <aside class="mcu-card">
              <LogCard title="MCU output" :logs="mcuLogs" :status="connectionStatus" @clear="clearMcuLogs" />
            </aside>
          </section>

          <section class="binout-card">
            <BinOutputSimple ref="binOutputRef" :status="connectionStatus" />
          </section>
        </div>

        <VisionPane class="overview-vision" ref="visionPaneRef" :fps="imageFps" :image-size="imageSize" :has-signal="!!latestImage" />
      </section>

    </main>

    <InversePerspectiveView v-show="activeTab === 1" :active="activeTab === 1" :frame="latestImage" :fps="imageFps" />
    <RemoteControlView
      v-if="activeTab === REMOTE_TAB"
      ref="remoteControlRef"
      :fps="imageFps"
      :image-size="imageSize"
      :has-signal="!!latestImage"
      :telemetry-status="remoteVideoStatus"
      :keyboard-enabled="!cliOpen"
    />
    <HexView v-show="activeTab === HEX_TAB" />
    <SettingsView ref="settingsView" v-show="activeTab === SETTINGS_TAB" />

    <div
      v-if="isReplayActive"
      class="page-replay-controls"
      :class="{ 'is-hidden': replayControlsHidden }"
      @pointerenter="onReplayControlsPointerEnter"
    >
      <button
        ref="replayRevealTrigger"
        class="replay-reveal-trigger"
        type="button"
        title="Show replay controls"
        aria-label="Show replay controls"
        @click.stop="showReplayControls(true)"
      >
        <span aria-hidden="true" />
      </button>
      <ReplayControls
        class="page-replay-panel"
        :inert="replayControlsHidden ? true : undefined"
        :aria-hidden="replayControlsHidden || undefined"
        :state="replayState"
        :current="replayCurrent"
        :total="replayTotal"
        :speed="replayCtrl.speed"
        :show-overlay-toggle="showReplayOverlayToggle"
        :overlay-enabled="showCodec7Overlay"
        @play="replayPlay"
        @pause="replayPause"
        @step-back="replayStepBack"
        @step-forward="replayStepForward"
        @seek="replaySeek"
        @speed-change="replayCtrl.speed = $event"
        @toggle-overlay="showCodec7Overlay = $event"
        @close="hideReplayControls"
      />
    </div>

    <!-- 移动端底部导航 -->
    <nav class="bottom-nav">
      <b class="logo-m" @click="cliOpen = !cliOpen"><img src="/img/Simple_logo.svg" class="logo-img" alt="logo" /></b>
      <div class="bottom-tabs">
        <button
          v-for="(tab, i) in tabs"
          :key="tab"
          :class="{ on: activeTab === i }"
          :aria-label="tab"
          @click="onBottomTab(i)"
          @mouseenter="i === SETTINGS_TAB ? onSettingsHover() : undefined"
        >
          <span class="tab-icon"><Icon :icon="tabIcons[i]" /></span>
          <span class="tab-label">{{ i === REMOTE_TAB ? "Remote" : tab }}</span>
        </button>
      </div>
      <AvatarMenu
        ref="avatarMobileRef"
        mobile
        :replay-ctrl="replayCtrl"
        :record-ctrl="recordCtrl"
        :replay-state="replayState"
        :replay-current="replayCurrent"
        :replay-total="replayTotal"
        :record-state="recordState"
        :uptime="uptime"
        @connect="connectActive"
        @disconnect="disconnectActive"
      />
    </nav>

    <CliPanel v-model:open="cliOpen" />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, provide, ref, shallowRef, watch } from "vue";
import { Icon } from "@iconify/vue";
import SettingsView from "./SettingsView.vue";
import HexView from "./HexView.vue";
import RemoteControlView from "./RemoteControlView.vue";
import InversePerspectiveView from "./InversePerspectiveView.vue";
import { ipmMatrix, ipmNearLateralCorrection, ipmSourceRegion, showCodec7Overlay } from "../stores/vision";
import { renderVisionFrame } from "../utils/visionFrame";
import LogCard from "../components/LogCard.vue";
import AvatarMenu from "../components/AvatarMenu.vue";
import CliPanel from "../components/CliPanel.vue";
import { useVisionRecording, visionRecordingKey } from "../composables/useVisionRecording";
import VisionPane from "../components/VisionPane.vue";
import ReplayControls from "../components/ReplayControls.vue";
import BinOutputSimple from "../components/BinOutputSimple.vue";
import SensorCard from "../components/SensorCard.vue";
import ServoCard from "../components/ServoCard.vue";
import AttitudeCard from "../components/AttitudeCard.vue";
import { useTelemetry } from "../composables/useTelemetry";
import { conn } from "../stores/connection";
import { ReplayController } from "../serial/replay";
import type { ReplayState } from "../serial/replay";
import { RecordController } from "../serial/record";
import type { RecordState } from "../serial/record";
import type { ProcessedImageData } from "../serial/image-processor";
import { Codec } from "../serial/protocol";
import { serialManager as _sm } from "../composables/useTelemetry";
import { performanceStatsEnabled, recordPerformanceSample } from "../serial/performanceStats";

const videoRecording = useVisionRecording();
provide(visionRecordingKey, videoRecording);

const replayCtrl = new ReplayController(_sm);
const replayState = ref<ReplayState>('idle');
const replayCurrent = ref(0);
const replayTotal = ref(0);
const replayCodec7Detected = ref(false);
const replayControlsHidden = ref(false);
const replayRevealTrigger = ref<HTMLButtonElement>();

replayCtrl.setEvents({
  onStateChange(s) {
    replayState.value = s;
    if (s === 'loading' || s === 'ready' || s === 'idle') replayCodec7Detected.value = false;
    if (s === 'loading' || s === 'idle') replayControlsHidden.value = false;
  },
  onProgress(cur, total) {
    replayCurrent.value = cur;
    replayTotal.value = total;
  },
});

// ── Recording ──
const recordCtrl = new RecordController(_sm);
const recordState = ref<RecordState>('idle');
const recordBytes = ref(0);
recordCtrl.setEvents({
  onStateChange(s) {
    recordState.value = s;
  },
  onByteCount(n) {
    recordBytes.value = n;
  },
});

const {
  mcuLogs, clearMcuLogs, imageFps, imageManager, serialManager,
  overviewCards,
} = useTelemetry();

// telemetry-zone add/remove — shownIds controls display only, independent of slot.enabled
const overviewIds = computed(() => overviewCards.value.map(card => card.id).join(','));
const shownIds = ref(overviewCards.value
  .filter(card => !['speedl', 'speedr'].includes(card.label.trim().toLowerCase()))
  .map(card => card.id));

// keep shownIds in sync when slots are deleted
watch(overviewIds, ids => {
  const existing = new Set(ids.split(','));
  shownIds.value = shownIds.value.filter(id => existing.has(id));
});

const hiddenSlotCards = computed(() =>
  overviewCards.value.filter(card => !shownIds.value.includes(card.id))
);

function removeOverviewCard(id: string) {
  shownIds.value = shownIds.value.filter(x => x !== id);
}

function addOverviewCard(id: string) {
  if (shownIds.value.length >= 6) return;
  shownIds.value = [...shownIds.value, id];
  tzPickerOpen.value = false;
}

const tzPickerOpen = ref(false);
const tzAddBtnEl = ref<HTMLElement>();
const tzPickerStyle = ref({});

const visibleOverviewCards = computed(() =>
  overviewCards.value.filter(c => shownIds.value.includes(c.id))
);

function openTzPicker() {
  tzPickerOpen.value = true;
  if (tzAddBtnEl.value) {
    const r = tzAddBtnEl.value.getBoundingClientRect();
    tzPickerStyle.value = { top: `${r.bottom + 6}px`, left: `${r.left}px`, minWidth: `${r.width}px` };
  }
}

const REMOTE_TAB = 2;
const HEX_TAB = 3;
const SETTINGS_TAB = 4;
const tabs = ["Overview", "Vision", "Remote Control", "Hex", "Settings"];
const tabIcons = ["lucide:layout-dashboard", "lucide:scan-line", "lucide:gamepad-2", "lucide:file-code", "lucide:settings"];
const requestedTab = new URLSearchParams(window.location.search).get('tab');
const activeTab = ref(requestedTab === 'remote' ? REMOTE_TAB : requestedTab === 'vision' ? 1 : 0);
const settingsView = ref<InstanceType<typeof SettingsView>>();

const cliOpen = ref(false);

const onKey = (e: KeyboardEvent) => {
  if (e.ctrlKey && e.key === "j") { e.preventDefault(); cliOpen.value = !cliOpen.value; }
  if (!isReplayActive.value || isEditableTarget(e.target)) return;
  if (e.code === 'Space') {
    e.preventDefault();
    replayToggle();
  } else if (e.code === 'ArrowLeft' || e.key === 'Left') {
    e.preventDefault();
    replayStepBack();
  } else if (e.code === 'ArrowRight' || e.key === 'Right') {
    e.preventDefault();
    replayStepForward();
  }
};

function isEditableTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  return !!element?.closest('input, textarea, select, button, [contenteditable="true"]');
}

function hideReplayControls(event: MouseEvent) {
  replayControlsHidden.value = true;
  if (event.detail === 0) {
    void nextTick(() => replayRevealTrigger.value?.focus({ preventScroll: true }));
  }
}

function onReplayControlsPointerEnter(event: PointerEvent) {
  if (event.pointerType !== 'touch' && replayControlsHidden.value) showReplayControls();
}

function showReplayControls(focusControls = false) {
  replayControlsHidden.value = false;
  if (focusControls) {
    void nextTick(() => replayRevealTrigger.value?.parentElement
      ?.querySelector<HTMLButtonElement>('.replay-close')?.focus({ preventScroll: true }));
  }
}

function replayPlay() {
  if (replayState.value === 'finished') replayCtrl.replay();
  else replayCtrl.play();
}

function replayPause() { replayCtrl.pause(); }

function replayStepBack() {
  if (replayState.value === 'playing') replayCtrl.pause();
  replayCtrl.stepBackward();
}

function replayStepForward() {
  if (replayState.value === 'playing') replayCtrl.pause();
  replayCtrl.stepForward();
}

function replaySeek(index: number) { replayCtrl.seek(index); }

function replayToggle() {
  if (replayState.value === 'playing') replayPause();
  else replayPlay();
}

const isReplayActive = computed(() => replayState.value !== 'idle' && replayState.value !== 'loading');
const showReplayOverlayToggle = computed(() => isReplayActive.value && replayCodec7Detected.value);

const connectionStatus = computed<'offline' | 'live' | 'replay'>(() => {
  if (isReplayActive.value) return 'replay';
  if (conn.connected) return 'live';
  return 'offline';
});

const tcpDeviceConnected = ref(serialManager.isVehicleWritable());
const remoteVideoStatus = computed(() => {
  if (connectionStatus.value === 'live' && conn.transport === 'tcp' && !tcpDeviceConnected.value) return 'waiting';
  return connectionStatus.value;
});

const now = ref(Date.now());
let nowTimer: ReturnType<typeof setInterval> | null = null;
const uptime = computed(() => {
  if (!conn.connectedAt) return "";
  const s = Math.floor((now.value - conn.connectedAt) / 1000);
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return h ? `${h}h ${m}m` : m ? `${m}m ${sec}s` : `${sec}s`;
});

const greeting = computed(() => {
  const h = new Date(now.value).getHours();
  if (h < 12) return 'Good morning';
  if (h < 18) return 'Good afternoon';
  return 'Good evening';
});

const avatarRef = ref<InstanceType<typeof AvatarMenu>>();
const avatarMobileRef = ref<InstanceType<typeof AvatarMenu>>();

function closePopups() {
  avatarRef.value?.closePopups();
  avatarMobileRef.value?.closePopups();
}

const connectionError = ref('');

async function connectActive(channel: string, baud: number, wifiEndpoint: string) {
  connectionError.value = '';
  console.log('[Overview] connectActive:', channel, baud, wifiEndpoint);
  try {
    if (channel === "wifi") {
      const [ip, portStr] = wifiEndpoint.split(':');
      const port = Number(portStr || '8086');
      if (!Number.isInteger(port) || port < 1024 || port > 65535)
        throw new Error('TCP port must be an integer from 1024 to 65535.');
      console.log('[Overview] wifi connect to', ip, port);
      await serialManager.connectTcp(ip, port);
      console.log('[Overview] wifi connect OK');
      conn.portLabel = `WIFI ${wifiEndpoint}`;
    } else {
      await serialManager.selectPort();
      await serialManager.connectSerial(baud);
      conn.portLabel = channel === "usb_cdc"
        ? `USB-CDC ${baud}`
        : `UART ${baud}`;
    }
  } catch (error) {
    connectionError.value = error instanceof Error ? error.message : String(error);
    console.error("[Overview] Connect failed:", error);
  }
}

async function disconnectActive() {
  try {
    if (serialManager.isConnected()) {
      await serialManager.disconnect();
    } else {
      conn.connected = false;
      conn.connectedAt = null;
      conn.mcuName = "";
      conn.portLabel = "";
    }
  } catch (error) {
    console.error("Disconnect failed:", error);
  }
}

const onSettingsHover = () => {
  activeTab.value = SETTINGS_TAB;
  settingsView.value?.openSheet();
};
const onBottomTab = (i: number) => {
  if (i === SETTINGS_TAB && window.innerWidth <= 640) {
    activeTab.value = SETTINGS_TAB;
    settingsView.value?.openSheet();
  } else {
    activeTab.value = i;
  }
};

const visionPaneRef = ref<InstanceType<typeof VisionPane>>();
const remoteControlRef = ref<InstanceType<typeof RemoteControlView>>();
const visibleVisionPane = computed(() => {
  if (activeTab.value === REMOTE_TAB) return remoteControlRef.value?.visionPane;
  if (activeTab.value === 0) return visionPaneRef.value;
  return undefined;
});
const latestImage = shallowRef<ProcessedImageData | null>(imageManager.getCurrentImage());
const imageSize = computed(() => ({ w: latestImage.value?.width ?? 0, h: latestImage.value?.height ?? 0 }));
let unsubImage: (() => void) | null = null;

// At most one latest-frame draw per browser paint, even when chunks arrive in a burst.
let renderFrameId = 0;
const canvasImages = new WeakMap<HTMLCanvasElement, ImageData>();
function renderLatestVisionFrame() {
  renderFrameId = 0;
  const frame = latestImage.value;
  const pane = visibleVisionPane.value;
  const canvas = pane?.canvas;
  if (!frame || !canvas || pane?.isPaused) return;

  const { width, height } = frame;
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  let image = canvasImages.get(canvas);
  if (!image || image.width !== width || image.height !== height) {
    image = new ImageData(new Uint8ClampedArray(width * height * 4), width, height);
    canvasImages.set(canvas, image);
  }

  const measure = performanceStatsEnabled();
  const renderStartedAt = measure ? performance.now() : 0;
  renderVisionFrame(frame, ipmMatrix.value, undefined, true, showCodec7Overlay.value, image.data, ipmNearLateralCorrection.value, ipmSourceRegion.value);
  if (measure) {
    recordPerformanceSample('overview.frame-age.ms', performance.now() - frame.timestamp);
    recordPerformanceSample('overview.render.ms', performance.now() - renderStartedAt);
  }
  const context = canvas.getContext('2d');
  if (!context) return;
  const putStartedAt = measure ? performance.now() : 0;
  context.putImageData(image, 0, 0);
  if (measure) {
    recordPerformanceSample('overview.put-image-data.ms', performance.now() - putStartedAt);
    recordPerformanceSample('overview.rendered-frame.count', 1);
  }
}

function queueVisionRender() {
  const pane = visibleVisionPane.value;
  if (!latestImage.value || !pane?.canvas || pane.isPaused || renderFrameId) return;
  renderFrameId = requestAnimationFrame(renderLatestVisionFrame);
}

watch([latestImage, ipmMatrix, ipmNearLateralCorrection, ipmSourceRegion, showCodec7Overlay, () => visibleVisionPane.value?.canvas, () => visibleVisionPane.value?.isPaused], queueVisionRender,
  { immediate: true, flush: 'post' });
onUnmounted(() => cancelAnimationFrame(renderFrameId));

console.log('%c' + [
"████████ ██   ██ ███████ ██  █████                         ",
"   ██    ██   ██ ██      ██ ██   ██                        ",
"   ██    ███████ █████   ██ ███████                        ",
"   ██    ██   ██ ██      ██ ██   ██                        ",
"   ██    ██   ██ ███████ ██ ██   ██                        ",
"                                                            ",
"                                                            ",
"███    ███  ██████  ███    ██ ██ ████████  ██████  ██████  ",
"████  ████ ██    ██ ████   ██ ██    ██    ██    ██ ██   ██ ",
"██ ████ ██ ██    ██ ██ ██  ██ ██    ██    ██    ██ ██████  ",
"██  ██  ██ ██    ██ ██  ██ ██ ██    ██    ██    ██ ██   ██ ",
"██      ██  ██████  ██   ████ ██    ██     ██████  ██   ██ ",
"                                                            ",
].join('\n') + '%c  v0.1.0  |  serial ready', 'color:#20b8a6;font-weight:bold', 'color:#94a3b8');

const binOutputRef = ref<InstanceType<typeof BinOutputSimple>>();
let unsubRaw: (() => void) | null = null;
let unsubReplayFrames: (() => void) | null = null;

onMounted(() => {
  window.addEventListener("keydown", onKey);
  nowTimer = setInterval(() => { now.value = Date.now(); }, 1000);
  unsubImage = imageManager.on((event) => {
    if (event.type === 'IMAGE_RECEIVED') {
      if (performanceStatsEnabled()) recordPerformanceSample('overview.image-events.count', 1);
      latestImage.value = event.data;
    }
  });
  unsubRaw = serialManager.onRawData((data) => {
    binOutputRef.value?.pushRawData(data);
  });
  // Replay mode: feed parsed frames to BinOutput (live mode uses raw path above)
  unsubReplayFrames = serialManager.on((event) => {
    if (event.type === 'FRAME') {
      if (isReplayActive.value) {
        if (event.frame.type === 'IMAGE' && event.frame.codec === Codec.CoordinateBoundary) {
          replayCodec7Detected.value = true;
        }
        binOutputRef.value?.pushFrame(event.frame);
      }
    } else if (event.type === 'PEER_CHANGED' || event.type === 'CONNECTED' || event.type === 'DISCONNECTED') {
      tcpDeviceConnected.value = serialManager.isVehicleWritable();
    }
  });
});
onUnmounted(() => {
  videoRecording.dispose();
  window.removeEventListener("keydown", onKey);
  if (nowTimer) clearInterval(nowTimer);
  unsubImage?.();
  unsubRaw?.();
  unsubReplayFrames?.();
});
</script>

<style scoped>
.connection-error {
  display: flex;
  align-items: center;
  gap: 12px;
  margin: 12px 20px;
  padding: 10px 14px;
  border: 1px solid #ef4444;
  border-radius: 10px;
  color: var(--text);
  background: var(--card-bg);
  font-size: 13px;
}
.connection-error span { flex: 1; }
.connection-error button { border: 0; background: transparent; color: inherit; font-size: 20px; cursor: pointer; }

.page {
  --page-bottom-space: 36px;
  --bottom-nav-height: 64px;
  height: 100vh;
  overflow-y: auto;
  overflow-x: hidden;
  color: var(--text);
  font-family: Inter, "Segoe UI", "Microsoft YaHei", sans-serif;
  background: var(--bg);
}
@media (orientation: landscape) {
  .page { --page-bottom-space: 10px; }
  .page.remote-page-active { display: flex; flex-direction: column; height: 100dvh; }
  .remote-page-active > .nav, .remote-page-active > .connection-error { flex-shrink: 0; }
}
/* ── 顶部导航过渡 ── */
.nav {
  height: 58px;
  padding: 10px 28px;
  display: flex;
  align-items: center;
  gap: 22px;
  transition:
    transform 300ms cubic-bezier(0.4, 0, 0.2, 1),
    opacity 300ms ease;
}
.logo {
  font-size: 24px;
}
.logo-img {
  width: 28px;
  height: 28px;
  object-fit: contain;
  display: block;
}
.tabs {
  display: flex;
  gap: 6px;
  padding: 5px;
  border-radius: 999px;
  background: var(--nav-tab-bg);
  backdrop-filter: blur(18px);
  transition: background 200ms;
}
.tabs button {
  border: 0;
  border-radius: 999px;
  padding: 10px clamp(11px, 2vw, 22px);
  white-space: nowrap;
  background: transparent;
  color: var(--text-muted);
  font-weight: 800;
  cursor: pointer;
  transition:
    background 200ms,
    color 200ms,
    box-shadow 200ms;
}
.tabs button.on {
  color: var(--text);
  background: var(--nav-tab-active);
  box-shadow: 0 10px 28px rgba(142, 155, 70, 0.18);
}

/* ── 底部导航（移动端） ── */
.bottom-nav {
  display: none;
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 200;
  height: var(--bottom-nav-height);
  padding: 0 20px;
  align-items: center;
  background: var(--card-bg);
  border-top: 1px solid var(--card-border);
  backdrop-filter: blur(24px);
  transform: translateY(100%);
  transition: transform 350ms cubic-bezier(0.4, 0, 0.2, 1);
}
.logo-m {
  font-size: 22px;
  flex-shrink: 0;
}
.bottom-tabs {
  display: flex;
  flex: 1;
  justify-content: center;
  gap: 4px;
}
.bottom-tabs button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 6px 18px;
  border: 0;
  border-radius: 14px;
  background: transparent;
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 800;
  cursor: pointer;
  transition:
    background 200ms,
    color 200ms,
    transform 150ms;
}
.bottom-tabs button.on {
  color: #20b8a6;
  background: rgba(32, 184, 166, 0.12);
}
.bottom-tabs button:active {
  transform: scale(0.92);
}
.tab-icon {
  font-size: 18px;
  line-height: 1;
}
.tab-label {
  font-size: 10px;
}
.main {
  position: relative;
  padding: 0 28px var(--page-bottom-space, 36px);
}
.page-replay-controls {
  position: fixed;
  z-index: 300;
  left: 50%;
  bottom: 0;
  width: min(570px, calc(100vw - 32px));
  height: 32px;
  transform: translateX(-50%);
  pointer-events: none;
}
.replay-reveal-trigger {
  position: absolute;
  inset: 0;
  display: grid;
  place-items: center;
  width: 100%;
  padding: 0;
  border: 0;
  border-radius: 6px 6px 0 0;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
}
.replay-reveal-trigger span {
  width: 40px;
  height: 5px;
  border-radius: 999px;
  background: var(--text-muted);
  opacity: 0;
}
.replay-reveal-trigger:focus-visible { outline: 2px solid #20b8a6; outline-offset: -2px; }
.replay-reveal-trigger:focus-visible span { opacity: 1; }
.page-replay-panel {
  position: absolute;
  left: 0;
  bottom: 0;
  transform: translateY(100%);
  opacity: 0;
  visibility: hidden;
  pointer-events: none;
  transition: opacity 180ms ease, transform 180ms ease;
}
.page-replay-controls.is-hidden .page-replay-panel {
  visibility: hidden;
  opacity: 0;
  transform: translateY(100%);
  transition: none;
}
.page-replay-controls:not(.is-hidden):hover .page-replay-panel,
.page-replay-controls:not(.is-hidden):focus-within .page-replay-panel {
  transform: translateY(0);
  opacity: 1;
  visibility: visible;
  pointer-events: auto;
}
@media (hover: none), (pointer: coarse) {
  .page-replay-controls { height: 44px; }
  .page-replay-controls:not(.is-hidden) .page-replay-panel {
    transform: translateY(0);
    opacity: 1;
    visibility: visible;
    pointer-events: auto;
  }
  .page-replay-controls.is-hidden .replay-reveal-trigger span { opacity: 0.65; }
}
@media (max-width: 640px) and (hover: none), (max-width: 640px) and (pointer: coarse) {
  .page-replay-controls.is-hidden { bottom: var(--bottom-nav-height); }
}
.hello {
  margin: 0 0 8px;
  color: var(--text-muted);
  font-size: 14px;
  font-weight: 800;
}
h1 {
  margin: 0 0 22px;
  font-size: clamp(32px, 4vw, 48px);
  line-height: 1.04;
  letter-spacing: -0.045em;
}
.content-layout {
  display: grid;
  grid-template-columns: minmax(560px, 44%) minmax(620px, 1fr);
  gap: 18px;
  align-items: start;
}
.left-column {
  display: grid;
  gap: 24px;
}
.telemetry-card {
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  box-shadow: var(--card-shadow);
  backdrop-filter: blur(22px);
}
.telemetry-card {
  height: auto;
  min-height: 400px;
  border-radius: 26px;
  padding: 18px;
  display: grid;
  grid-template-columns: minmax(300px, 38%) minmax(0, 1fr);
  gap: 16px;
  overflow: hidden;
}
.telemetry-zone {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
  align-content: start;
  min-width: 0;
}
.resource-card,
.speed-card,
.attitude-card,
.network-card {
  height: 150px;
  max-height: 150px;
}
.mini-card,
.mcu-card {
  min-height: 0;
  border-radius: 16px;
  background: var(--surface);
  overflow: hidden;
  display: flex;
  flex-direction: column;
}
.resource-card {
  padding: 12px;
}
.tz-card { position: relative; }
.tz-remove {
  position: absolute;
  top: 5px; right: 5px;
  width: 18px; height: 18px;
  border: none; border-radius: 999px;
  background: transparent; color: var(--text-dim);
  display: grid; place-items: center;
  cursor: pointer; font-size: 11px;
  opacity: 0; transition: opacity 150ms;
}
.tz-card:hover .tz-remove { opacity: 1; }
.tz-add-btn {
  display: flex; flex-direction: column;
  align-items: center; justify-content: center;
  gap: 4px; font-size: 12px; font-weight: 700;
  border: 1.5px dashed var(--card-border);
  background: transparent; color: var(--text-muted);
  cursor: pointer; transition: background 150ms;
}
.tz-add-btn:hover { background: var(--surface); }
.tz-picker {
  position: fixed;
  background: var(--card-bg);
  border: 1px solid var(--card-border);
  border-radius: 12px;
  box-shadow: var(--card-shadow);
  backdrop-filter: blur(20px);
  z-index: 500; overflow: hidden;
}
.tz-picker button {
  display: block; width: 100%;
  padding: 9px 14px; text-align: left;
  border: none; background: transparent;
  color: var(--text); font-size: 13px; font-weight: 700;
  cursor: pointer; transition: background 150ms;
}
.tz-picker button:hover { background: var(--surface); }
.mini-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  color: var(--text-dim);
  font-size: 11px;
  font-weight: 900;
}
.mini-head b {
  color: var(--text);
  font-size: 15px;
}
.speed-card {
  height: 204px;
  padding: 14px;
  display: flex;
  flex-direction: column;
}
.attitude-card {
  aspect-ratio: 1/1;
  margin-top: auto;
  padding: 14px;
}
.mcu-card {
  padding: 14px;
  display: flex;
  flex-direction: column;
  min-height: 0;
  max-height: 524px;
}
.empty {
  min-height: calc(100vh - 68px);
  display: grid;
  place-items: center;
  font-size: 28px;
  font-weight: 900;
}
@media (1040px < width <= 1360px) {
  .main {
    padding: 0 22px var(--page-bottom-space, 36px);
  }
  .content-layout {
    grid-template-columns: minmax(0, 0.9fr) minmax(0, 1.1fr);
    gap: 14px;
  }
  .left-column {
    gap: 16px;
  }
  .telemetry-card {
    padding: 14px;
    grid-template-columns: minmax(250px, 48%) minmax(0, 1fr);
    gap: 12px;
  }
  .telemetry-zone {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
  }
  .resource-card {
    height: 128px;
    padding: 10px;
  }
  .mcu-card {
    padding: 12px;
    max-height: 400px;
  }
  .content-layout > .overview-vision {
    height: auto;
    min-height: 420px;
    align-self: stretch;
  }
}

@media (max-width: 1040px) {
  .content-layout {
    grid-template-columns: 1fr;
    transition: grid-template-columns 300ms ease;
  }
  .telemetry-card {
    height: auto;
    grid-template-columns: 340px 1fr;
  }
  .telemetry-zone {
    display: grid;
    grid-template-columns: 1fr 1fr;
    grid-template-rows: auto auto;
    gap: 8px;
    align-content: start;
  }
  .resource-column {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .motion-column {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .resource-card {
    height: 150px;
    max-height: 150px;
    flex-shrink: 0;
  }
  .resource-card .mini-chart {
    min-height: 48px;
  }
  .speed-card,
  .attitude-card,
  .network-card {
    height: 150px;
    max-height: 150px;
    max-width: none;
    flex-shrink: 0;
  }
  .speed-chart {
    height: 80px;
  }
  .mcu-card {
    height: auto;
  }
}

@media (max-width: 760px) {
  .nav {
    padding: 12px;
  }
  .tabs {
    overflow: auto;
  }
  .main {
    padding: 6px 14px var(--page-bottom-space, 36px);
  }
  .telemetry-zone {
    grid-template-columns: 1fr;
  }
  .motion-stack {
    padding-top: 0;
  }
  .telemetry-card {
    padding: 12px;
  }
}

/* ── 移动端：底部导航接管 ── */
@media (max-width: 640px) {
  .page { --page-bottom-space: 12px; }
  /* 顶部 nav 滑出 */
  .nav {
    transform: translateY(-100%);
    opacity: 0;
    pointer-events: none;
    position: absolute;
  }

  /* 底部 nav 滑入 */
  .bottom-nav {
    display: flex;
    gap: 6px;
    padding-inline: 10px;
    transform: translateY(0);
  }
  .bottom-tabs { gap: 0; min-width: 0; }
  .bottom-tabs button { flex: 1; min-width: 0; padding-inline: 2px; }

  /* 页面内容留出底部空间 */
  .page {
    padding-bottom: var(--bottom-nav-height);
  }
  .main {
    padding: 16px 14px var(--page-bottom-space, 12px);
  }
  .page-replay-controls { width: calc(100vw - 20px); }
  .empty {
    min-height: calc(100vh - 64px);
  }

  /* 卡片适配 */
  .telemetry-card {
    height: auto;
    grid-template-columns: 1fr;
    padding: 12px;
  }
  /* telemetry-zone 变两列 */
  .telemetry-zone {
    grid-template-columns: 1fr 1fr;
    display: grid;
    gap: 10px;
  }
  /* 第一列：CPU RAM ROM 三行 */
  .resource-column {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .resource-card {
    height: 120px;
    max-height: 120px;
  }
  .resource-card .mini-chart {
    min-height: 48px;
  }
  /* 第二列：Network Speed Servo 三行 */
  .motion-column {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .network-card {
    height: 120px;
    max-height: 120px;
  }
  .speed-card {
    height: 120px;
    max-height: 120px;
  }
  .speed-chart {
    height: 60px;
  }
  .attitude-card {
    height: 120px;
    max-height: 120px;
    margin-top: 0;
  }
  .mcu-card {
    height: 280px;
  }
  h1 {
    font-size: clamp(24px, 7vw, 36px);
  }
}

@media (max-width: 640px), (pointer: coarse) {
  .page { --page-bottom-space: 12px; }
}
@media (orientation: landscape) {
  .page { --page-bottom-space: 10px; }
}
@media (orientation: landscape) and (max-height: 480px) and (max-width: 640px),
       (orientation: landscape) and (max-height: 480px) and (pointer: coarse) {
  .page { --page-bottom-space: 7px; }
}

.logo {
  cursor: pointer;
  user-select: none;
}
</style>

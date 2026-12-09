<template>
  <main ref="remoteView" class="remote-view" tabindex="-1" @focusout="onRemoteFocusOut">
    <header class="remote-header">
      <PageHeading subtitle="Vehicle control" title="Remote Control" />
    </header>

    <div class="cockpit">
      <VehicleSetup
        class="setup-panel"
        :compact="isTouchLayout"
        :connected="!!serialName"
        :busy="profileBusy"
        :disabled="!serialName || serialBusy || profileBusy"
        :message="profileMessage"
        :profile="vehicleProfile"
        @read="readVehicleProfile()"
        @apply="applyVehicleProfile"
      />
      <VisionPane
        ref="visionPane"
        class="remote-vision"
        frameless
        :fps="fps"
        :image-size="imageSize"
        :has-signal="hasSignal"
      >
        <template #overlay>
          <span class="stream-fps">{{ fps > 0 ? `${fps.toFixed(1)} FPS` : MISSING_VALUE }}</span>
          <dl v-if="compactTelemetry" class="stream-hud" aria-label="Live telemetry">
            <div v-for="metric in hudMetrics" :key="metric.label">
              <dt>{{ metric.label }}</dt>
              <dd>{{ metric.value }}</dd>
              <svg v-if="metric.trend" class="hud-trend" viewBox="0 0 48 14" aria-hidden="true">
                <path :d="metric.trend" :stroke="metric.color" />
              </svg>
              <YawIndicator v-else-if="metric.label === 'Yaw'" :angle="yawDeg" />
            </div>
          </dl>
        </template>
      </VisionPane>

      <div class="control-panel">
        <aside v-if="!isTouchLayout" class="keyboard-guide" aria-label="Keyboard controls">
          <section v-for="group in keyGroups" :key="group.title" class="key-group">
            <h2>{{ group.title }}</h2>
            <div v-for="key in group.keys" :key="key.code" class="key-row">
              <kbd :class="{ held: pressedKeys.has(key.code) }">{{ key.label }}</kbd>
              <span>{{ key.action }}</span>
            </div>
          </section>
          <div class="key-row key-brake">
            <kbd :class="{ held: pressedKeys.has('Space') }">Space</kbd>
            <span>Brake</span>
          </div>
        </aside>
        <div class="link-status" aria-label="Connection status">
          <div class="link-row"><span>Video link</span><b>{{ videoStatus }}</b></div>
          <button type="button" class="link-row" aria-haspopup="dialog" @click="showSerialSetup">
            <span>Remote serial</span><b>{{ serialBusy ? 'Working…' : serialName ? 'Connected' : 'Offline' }}</b>
          </button>
        </div>
        <button
          type="button"
          class="remote-switch"
          role="switch"
          :aria-checked="remoteEnabled"
          :disabled="serialBusy || profileBusy"
          @click="toggleRemote"
        >
          <span>{{ remoteStatus === 'arming' ? 'Arming…' : 'Enable remote' }}</span>
          <span class="switch-track" aria-hidden="true"></span>
        </button>
        <p v-if="remoteMessage" class="remote-message" role="status">{{ remoteMessage }}</p>
      </div>

      <template v-if="isTouchLayout">
          <div class="touch-controls steering-controls side-left">
            <div
              class="steering-wheel"
              :class="{ held: steeringPointer !== null || steeringAngle !== 0 }"
              :style="{ '--steering-rotation': `${steeringAngle}deg` }"
              role="slider"
              :tabindex="remoteEnabled ? 0 : -1"
              :aria-disabled="!remoteEnabled"
              aria-label="Steering wheel"
              :aria-valuemin="-STEERING_LIMIT"
              :aria-valuemax="STEERING_LIMIT"
              :aria-valuenow="Math.round(steeringAngle)"
              @pointerdown="startSteering"
              @pointermove="moveSteering"
              @pointerup="endSteering"
              @pointercancel="endSteering"
              @lostpointercapture="endSteering"
              @keydown="steerWithKey"
              @keyup.left="releaseSteeringKey"
              @keyup.right="releaseSteeringKey"
              @blur="releaseSteeringKey"
            >
              <span class="wheel-rim" aria-hidden="true"><span class="wheel-hub"></span></span>
            </div>
          </div>
          <div class="touch-controls pedals side-right" role="group" aria-label="Pedals">
            <button
              v-for="pedal in pedalControls"
              :key="pedal.id"
              type="button"
              :class="['touch-button', 'pedal', pedal.id, { held: isTouchHeld(pedal.id) }]"
              :disabled="!remoteEnabled"
              :aria-pressed="isTouchHeld(pedal.id)"
              v-on="holdEvents(pedal.id)"
            >{{ pedal.label }}</button>
          </div>
      </template>

      <div v-if="!compactTelemetry" class="metrics">
        <section class="wheel-grid" aria-label="Wheel speeds">
          <div v-for="wheel in wheelCards" :key="wheel.label" class="metric-card wheel-card">
            <SensorCard
              :label="wheel.label"
              :value="wheel.value"
              :points="wheel.points"
              :color="wheel.color"
              :min="-wheelRange"
              :max="wheelRange"
            />
          </div>
        </section>

        <section class="resource-grid" aria-label="Vehicle resources">
          <div class="metric-card">
            <SensorCard label="Speed" :value="axleSpeedLabel" :points="axleSpeedPoints" :min="-wheelRange" :max="wheelRange" />
          </div>
          <div v-for="card in remoteResourceCards" :key="card.id" class="metric-card">
            <SensorCard v-bind="card" />
          </div>
          <div class="metric-card">
            <SensorCard label="Yaw" :value="yawLabel" :points="[]">
              <YawIndicator class="yaw-card-track" :angle="yawDeg" />
            </SensorCard>
          </div>
        </section>
      </div>
    </div>
    <RemoteSerialDialog
      v-if="serialSetupOpen"
      :baud-rate="serialBaud"
      :connected="serialName"
      :busy="serialBusy"
      :message="serialMessage"
      :supported="serialSupported"
      @connect="connectRemoteSerial"
      @disconnect="disconnectRemoteSerial"
      @close="closeSerialSetup"
    />
  </main>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import PageHeading from '../components/PageHeading.vue';
import RemoteSerialDialog from '../components/RemoteSerialDialog.vue';
import SensorCard from '../components/SensorCard.vue';
import YawIndicator from '../components/YawIndicator.vue';
import VehicleSetup from '../components/VehicleSetup.vue';
import VisionPane from '../components/VisionPane.vue';
import { useTelemetry } from '../composables/useTelemetry';
import { REMOTE_MAX_TARGET, REMOTE_TIMEOUT_MS, RemoteSession, type RemoteInput, type RemoteStatus } from '../serial/remote-control';
import { RemoteProfileClient, RemoteProfileRejected, type VehicleProfile, type VehicleSettings } from '../serial/remote-profile';
import { RemoteSerialLink } from '../serial/remote-serial';
import { SerialPortManager } from '../serial/port';
import { useChartPath } from '../composables/useChartPath';

const props = defineProps<{
  fps: number;
  imageSize: { w: number; h: number };
  hasSignal: boolean;
  telemetryStatus: 'offline' | 'waiting' | 'live' | 'replay';
  keyboardEnabled: boolean;
}>();

const remoteView = ref<HTMLElement>();
const visionPane = ref<InstanceType<typeof VisionPane>>();
defineExpose({ visionPane });

const MISSING_VALUE = '—';
const { cpuVal, cpuPoints, networkPoints, networkRxLabel, overviewCards, wheelSpeeds, axleSpeedPoints, yawDeg } = useTelemetry();
const remoteResourceCards = computed(() => overviewCards.value
  .filter(card => !card.isServo && !card.attitude && !['yaw', 'speed', 'speedl', 'speedr'].includes(card.label.trim().toLowerCase()))
  .map(card => card.value === 'No Signal'
    ? { ...card, value: MISSING_VALUE, points: [] }
    : { ...card, points: card.points.filter(Number.isFinite) }));
const yawLabel = computed(() => yawDeg.value === null ? MISSING_VALUE : `${yawDeg.value.toFixed(1)} °`);
const { linePath } = useChartPath(2);
const wheelCards = computed(() => [
  { label: 'Left wheel speed', hudLabel: 'SpeedL', color: '#20b8a6', points: wheelSpeeds.value.left },
  { label: 'Right wheel speed', hudLabel: 'SpeedR', color: '#818cf8', points: wheelSpeeds.value.right },
].map(wheel => ({
  ...wheel,
  value: wheel.points.length ? `${wheel.points[wheel.points.length - 1].toFixed(2)} m/s` : MISSING_VALUE,
})));
const wheelRange = computed(() => 1.1 * Math.max(0.1, ...wheelCards.value.flatMap(wheel => wheel.points.map(Math.abs))));
const axleSpeedLabel = computed(() => {
  const points = axleSpeedPoints.value;
  const latest = points[points.length - 1];
  return latest === undefined ? MISSING_VALUE : `${latest.toFixed(2)} m/s`;
});

function metricTrend(points: number[]) {
  const samples = points.filter(Number.isFinite);
  if (samples.length < 2) return '';
  const min = Math.min(...samples);
  const max = Math.max(...samples);
  const margin = max === min ? 1 : (max - min) * 0.1;
  return linePath(samples, 48, 14, max + margin, min - margin);
}

type HudMetric = { label: string; value: string; trend?: string; color?: string };
const hudMetrics = computed<HudMetric[]>(() => {
  const cpu = cpuVal.value;
  const showTrends = !isTouchLayout.value;
  const metrics: HudMetric[] = [
    { label: 'CPU', value: cpu !== null ? `${cpu} %` : MISSING_VALUE,
      color: '#f6d27a', trend: showTrends && cpu !== null ? metricTrend(cpuPoints.value) : '' },
    ...[...wheelCards.value].reverse().map(wheel => ({
      label: wheel.hudLabel,
      value: wheel.value,
      color: wheel.color,
      trend: showTrends ? metricTrend(wheel.points) : '',
    })),
    { label: 'Speed', value: axleSpeedLabel.value,
      color: '#a5eb82', trend: showTrends ? metricTrend(axleSpeedPoints.value) : '' },
    { label: 'Net RX', value: networkRxLabel.value === 'No Signal' ? MISSING_VALUE : networkRxLabel.value,
      color: '#9db7ff', trend: showTrends ? metricTrend(networkPoints.value) : '' },
  ];
  if (showTrends) {
    for (const card of remoteResourceCards.value) {
      const label = card.label.toLowerCase();
      if (card.id === 'network' || label === 'cpu') continue;
      metrics.push({
        label: card.label,
        value: card.value,
        color: '#a5eb82',
      });
    }
    metrics.push({ label: 'Yaw', value: yawLabel.value });
  }
  return metrics;
});

const keyGroups = [
  { title: 'Drive', keys: [
    { code: 'KeyW', label: 'W', action: 'Forward' },
    { code: 'KeyS', label: 'S', action: 'Reverse' },
  ] },
  { title: 'Steering', keys: [
    { code: 'KeyA', label: 'A', action: 'Left' },
    { code: 'KeyD', label: 'D', action: 'Right' },
  ] },
];
const remoteStatus = ref<RemoteStatus>('off');
const remoteMessage = ref('');
const remoteEnabled = computed(() => remoteStatus.value === 'active');
const videoStatus = computed(() => ({ offline: 'Offline', waiting: 'Waiting', live: 'Connected', replay: 'Replay' })[props.telemetryStatus]);
const serialSupported = SerialPortManager.isSupported();
const serialSetupOpen = ref(false);
const serialBusy = ref(false);
const serialName = ref('');
const serialBaud = ref(115200);
const serialMessage = ref('');
const vehicleProfile = ref<VehicleProfile | null>(null);
const profileBusy = ref(false);
const profileMessage = ref('');
const PROFILE_BUSY_RETRIES = 3;
const PROFILE_BUSY_RETRY_MS = 250;
let linkGeneration = 0;
let disposed = false;
const relevantKeys = new Set(['Space', ...keyGroups.flatMap(group => group.keys.map(key => key.code))]);
const pressedKeys = reactive(new Set<string>());
const touchLayout = window.matchMedia('(max-width: 640px), (pointer: coarse)');
const isTouchLayout = ref(touchLayout.matches);
const landscapeLayout = window.matchMedia('(orientation: landscape)');
const isLandscape = ref(landscapeLayout.matches);
const compactTelemetry = computed(() => isTouchLayout.value || isLandscape.value);
const pedalControls = [{ id: 'throttle', label: 'Throttle' }, { id: 'brake', label: 'Brake' }];
const heldTouches = reactive(new Map<number, string>());
const STEERING_LIMIT = 90;
const steeringAngle = ref(0);
const steeringPointer = ref<number | null>(null);
let previousWheelAngle: number | null = null;
let brakeLock = false;

function isHeld(control: string): boolean {
  return pressedKeys.has(control) || isTouchHeld(control);
}

function axis(positive: string, negative: string): number {
  return Number(isHeld(positive)) - Number(isHeld(negative));
}

function readInput(): RemoteInput {
  if (isHeld('brake') || isHeld('Space')) {
    brakeLock = true;
    return { throttle: 0, steering: 0, brake: true };
  }
  if (brakeLock) {
    brakeLock = pressedKeys.size > 0 || heldTouches.size > 0 || steeringPointer.value !== null || steeringAngle.value !== 0;
    return { throttle: 0, steering: 0 };
  }
  const throttle = isTouchLayout.value ? Number(isTouchHeld('throttle')) : axis('KeyW', 'KeyS');
  // The wheel rotates clockwise when steering right.
  const steering = isTouchLayout.value ? -steeringAngle.value / STEERING_LIMIT : axis('KeyA', 'KeyD');
  return { throttle: throttle * REMOTE_MAX_TARGET, steering: steering * REMOTE_MAX_TARGET };
}

const remoteSession = new RemoteSession(
  bytes => remoteSerial.write(bytes),
  () => remoteSerial.connected,
  readInput,
  (status, message) => {
    clearInputs();
    remoteStatus.value = status;
    remoteMessage.value = message ?? '';
  },
);

const profileClient = new RemoteProfileClient(bytes => remoteSerial.write(bytes));
const remoteSerial = new RemoteSerialLink(
  frame => {
    profileClient.acceptReply(frame.text, frame.flags);
    remoteSession.acceptReply(frame.text, frame.flags);
  },
  message => {
    serialName.value = '';
    remoteSession.resetLink(message);
    clearVehicleProfile();
    serialMessage.value = message;
  },
);

function handleKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) {
    exitRemote();
    return;
  }
  if (!remoteEnabled.value || !props.keyboardEnabled || isTouchLayout.value || !relevantKeys.has(event.code)) return;
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  if (event.target instanceof HTMLElement) {
    if (isTextEntry(event.target)) { exitRemote(); return; }
    if (event.code === 'Space' && event.target.closest('button, a[href], input')) return;
  }
  event.preventDefault();
  if (!event.repeat && !pressedKeys.has(event.code)) {
    pressedKeys.add(event.code);
    remoteSession.refresh();
  }
}

function handleKeyup(event: KeyboardEvent) {
  if (pressedKeys.delete(event.code)) remoteSession.refresh();
}

function holdEvents(control: string) {
  return {
    pointerdown(event: PointerEvent) {
      if (!remoteEnabled.value || event.button !== 0 || !(event.currentTarget instanceof HTMLButtonElement)) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      heldTouches.set(event.pointerId, control);
      remoteSession.refresh();
    },
    pointerup: releaseTouch,
    pointercancel: releaseTouch,
    lostpointercapture: releaseTouch,
  };
}

function releaseTouch(event: PointerEvent) {
  if (heldTouches.delete(event.pointerId)) remoteSession.refresh();
}

function isTouchHeld(control: string) {
  return [...heldTouches.values()].includes(control);
}

function wheelPointerAngle(event: PointerEvent, wheel: HTMLElement) {
  const bounds = wheel.getBoundingClientRect();
  const x = event.clientX - bounds.left - bounds.width / 2;
  const y = event.clientY - bounds.top - bounds.height / 2;
  // Ignore movement near the hub, where small finger movements can make the angle jump.
  if (Math.hypot(x, y) < bounds.width * 0.14) return null;
  return Math.atan2(y, x) * 180 / Math.PI;
}

function startSteering(event: PointerEvent) {
  if (!remoteEnabled.value || event.button !== 0 || steeringPointer.value !== null || !(event.currentTarget instanceof HTMLElement)) return;
  const wheel = event.currentTarget;
  wheel.setPointerCapture(event.pointerId);
  steeringPointer.value = event.pointerId;
  previousWheelAngle = wheelPointerAngle(event, wheel);
}

function moveSteering(event: PointerEvent) {
  if (event.pointerId !== steeringPointer.value || !(event.currentTarget instanceof HTMLElement)) return;
  const angle = wheelPointerAngle(event, event.currentTarget);
  if (angle !== null && previousWheelAngle !== null) {
    const turn = (angle - previousWheelAngle + 540) % 360 - 180;
    setSteeringAngle(steeringAngle.value + turn);
  }
  previousWheelAngle = angle;
}

function endSteering(event: PointerEvent) {
  if (event.pointerId !== steeringPointer.value) return;
  centerSteering();
  remoteSession.refresh();
}

function setSteeringAngle(angle: number) {
  steeringAngle.value = Math.max(-STEERING_LIMIT, Math.min(STEERING_LIMIT, angle));
  remoteSession.refresh();
}

function steerWithKey(event: KeyboardEvent) {
  if (!remoteEnabled.value || steeringPointer.value !== null || !['ArrowLeft', 'ArrowRight', 'Home'].includes(event.key)) return;
  event.preventDefault();
  setSteeringAngle(event.key === 'Home' ? 0 : steeringAngle.value + (event.key === 'ArrowLeft' ? -15 : 15));
}

function releaseSteeringKey() {
  if (steeringPointer.value === null) setSteeringAngle(0);
}

function centerSteering() {
  steeringPointer.value = null;
  previousWheelAngle = null;
  steeringAngle.value = 0;
}

function clearInputs() {
  pressedKeys.clear();
  heldTouches.clear();
  centerSteering();
  brakeLock = false;
}

function toggleRemote() {
  if (remoteStatus.value !== 'off') { exitRemote(); return; }
  if (serialBusy.value || profileBusy.value || profileClient.isWriting) return;
  if (!remoteSerial.connected) { showSerialSetup(); return; }
  if (!props.keyboardEnabled) {
    remoteMessage.value = 'Close the CLI before enabling remote control.';
    return;
  }
  if (!vehicleProfile.value) {
    remoteMessage.value = 'Read Vehicle Setup before enabling remote control.';
    return;
  }
  if (!isTouchLayout.value) remoteView.value?.focus({ preventScroll: true });
  remoteSession.arm();
}

function clearVehicleProfile() {
  linkGeneration++;
  profileClient.cancel('Remote serial disconnected.');
  vehicleProfile.value = null;
  profileBusy.value = false;
  profileMessage.value = '';
}

function readVehicleProfile() {
  return updateVehicleProfile(() => profileClient.getProfile());
}

function applyVehicleProfile(settings: VehicleSettings) {
  const profile = vehicleProfile.value;
  if (profile) void updateVehicleProfile(() => profileClient.setProfile(profile, settings), true);
}

async function updateVehicleProfile(request: () => Promise<VehicleProfile>, applying = false) {
  if (!remoteSerial.connected || serialBusy.value || profileBusy.value) return;
  const generation = linkGeneration;
  profileBusy.value = true;
  profileMessage.value = '';
  exitRemote();
  try {
    const idle = await waitForRemoteWrites();
    if (generation !== linkGeneration) return;
    if (!idle || profileClient.isWriting) {
      profileMessage.value = 'Serial write in progress. Try again shortly.';
      return;
    }
    const profile = await requestVehicleProfile(request, generation, applying ? PROFILE_BUSY_RETRIES : 0);
    if (!profile || generation !== linkGeneration) return;
    vehicleProfile.value = profile;
    remoteMessage.value = '';
    profileMessage.value = applying ? 'Settings applied.' : '';
  } catch (error) {
    if (generation !== linkGeneration) return;
    if (!applying || !(error instanceof RemoteProfileRejected)) vehicleProfile.value = null;
    profileMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    if (generation === linkGeneration) profileBusy.value = false;
  }
}

async function requestVehicleProfile(request: () => Promise<VehicleProfile>, generation: number, retries: number) {
  while (generation === linkGeneration) {
    try {
      return await request();
    } catch (error) {
      if (!(error instanceof RemoteProfileRejected) || error.reason !== 'busy' || retries === 0) throw error;
      retries--;
      await new Promise<void>(resolve => setTimeout(resolve, PROFILE_BUSY_RETRY_MS));
      if (profileClient.isWriting) throw error;
    }
  }
  return null;
}

function showSerialSetup() {
  exitRemote();
  serialMessage.value = '';
  serialSetupOpen.value = true;
}

function closeSerialSetup() {
  serialSetupOpen.value = false;
  if (serialBusy.value && !serialName.value) void remoteSerial.close().catch(() => {});
}

async function connectRemoteSerial(baud: number) {
  if (serialBusy.value || !Number.isInteger(baud) || baud < 1200 || baud > 4000000) return;
  serialBusy.value = true;
  serialBaud.value = baud;
  serialMessage.value = '';
  try {
    const name = await remoteSerial.open(baud);
    if (disposed || !serialSetupOpen.value || !remoteSerial.connected) {
      await remoteSerial.close();
      return;
    }
    serialName.value = `${name} · ${baud} bps`;
    remoteMessage.value = '';
    serialSetupOpen.value = false;
  } catch (error) {
    if (serialSetupOpen.value) serialMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    serialBusy.value = false;
  }
  if (serialName.value) void readVehicleProfile();
}

async function disconnectRemoteSerial() {
  exitRemote();
  clearVehicleProfile();
  serialBusy.value = true;
  try {
    await waitForRemoteWrites();
    await remoteSerial.close();
  } catch (error) {
    if (!disposed) serialMessage.value = error instanceof Error ? error.message : String(error);
  } finally {
    serialName.value = '';
    serialBusy.value = false;
  }
}

async function waitForRemoteWrites(): Promise<boolean> {
  if (!remoteSession.isWriting) return true;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([remoteSession.whenIdle().then(() => true), new Promise<boolean>(resolve => {
      timeout = setTimeout(() => resolve(false), REMOTE_TIMEOUT_MS);
    })]);
  } finally {
    clearTimeout(timeout);
  }
}

function exitRemote() {
  if (remoteStatus.value !== 'off') remoteSession.stop();
}

function onVisibilityChange() {
  if (document.hidden) exitRemote();
}

function isTextEntry(target: HTMLElement): boolean {
  return target.isContentEditable || !!target.closest('input:not([type=radio]), textarea, select');
}

function onFocusIn(event: FocusEvent) {
  if (event.target instanceof HTMLElement && isTextEntry(event.target)) exitRemote();
}

function onRemoteFocusOut(event: FocusEvent) {
  if (isTouchLayout.value) return;
  const next = event.relatedTarget;
  if (!(next instanceof Node) || !remoteView.value?.contains(next)) exitRemote();
}

function updateTouchLayout(event: MediaQueryListEvent) {
  isTouchLayout.value = event.matches;
  exitRemote();
}

function updateLandscapeLayout(event: MediaQueryListEvent) {
  isLandscape.value = event.matches;
}

watch(() => props.keyboardEnabled, exitRemote, { flush: 'sync' });
onMounted(() => {
  remoteView.value?.focus({ preventScroll: true });
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('keyup', handleKeyup);
  window.addEventListener('blur', exitRemote);
  window.addEventListener('pagehide', exitRemote);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('compositionstart', exitRemote);
  document.addEventListener('focusin', onFocusIn);
  touchLayout.addEventListener('change', updateTouchLayout);
  landscapeLayout.addEventListener('change', updateLandscapeLayout);
});
onUnmounted(() => {
  disposed = true;
  void disconnectRemoteSerial();
  window.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('keyup', handleKeyup);
  window.removeEventListener('blur', exitRemote);
  window.removeEventListener('pagehide', exitRemote);
  document.removeEventListener('visibilitychange', onVisibilityChange);
  document.removeEventListener('compositionstart', exitRemote);
  document.removeEventListener('focusin', onFocusIn);
  touchLayout.removeEventListener('change', updateTouchLayout);
  landscapeLayout.removeEventListener('change', updateLandscapeLayout);
});
</script>

<style scoped>
.remote-view {
  padding: 0 28px 36px;
}
.remote-view:focus { outline: none; }
.remote-header {
  display: flex;
  align-items: end;
  justify-content: space-between;
  gap: 14px;
  flex-shrink: 0;
  margin-bottom: 18px;
}
.cockpit {
  display: grid;
  grid-template-columns: clamp(120px, 13vw, 210px) minmax(0, 1fr) clamp(120px, 13vw, 210px);
  grid-template-areas: 'setup vision control' 'setup metrics control';
  gap: 12px;
  align-items: center;
}
.setup-panel { grid-area: setup; align-self: start; max-height: 100%; overflow: auto; }
.cockpit .remote-vision {
  grid-area: vision;
  width: 100%;
  height: auto;
  max-height: clamp(300px, 59vh, 780px);
  aspect-ratio: var(--stream-ratio);
}
.side-left { grid-area: left; }
.side-right { grid-area: right; }
.metric-card {
  min-width: 0;
  border: 1px solid var(--card-border);
  border-radius: 16px;
  background: var(--card-bg);
}
.control-panel {
  grid-area: control;
  display: grid;
  grid-template-rows: minmax(0, 1fr) auto auto;
  place-self: end;
  max-block-size: 100%;
  gap: 6px;
}
.keyboard-guide {
  display: grid;
  min-block-size: 0;
  overflow-y: auto;
  gap: 13px;
  padding: 12px;
  border-radius: 10px;
  background: var(--nav-tab-bg);
}
.link-status { display: grid; gap: 2px; font-size: 10px; }
.link-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 5px;
  padding: 3px 5px;
  color: var(--text-muted);
}
.link-row b { color: var(--text); }
button.link-row {
  border: 0;
  border-radius: 6px;
  background: var(--nav-tab-bg);
  font: inherit;
  cursor: pointer;
}
.remote-switch {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: 36px;
  padding: 6px 8px;
  border: 0;
  border-radius: 10px;
  background: var(--nav-tab-bg);
  color: var(--text);
  font: 700 11px 'JetBrains Mono', monospace;
  cursor: pointer;
}
.remote-switch:disabled { opacity: .55; cursor: default; }
.remote-message { margin: 0; color: var(--text-muted); font-size: 11px; }
.remote-switch:focus-visible { outline: 2px solid #168373; outline-offset: 2px; }
.switch-track {
  display: flex;
  align-items: center;
  flex: none;
  width: 28px;
  height: 16px;
  padding: 2px;
  border-radius: 999px;
  background: var(--text-muted);
  color: var(--surface-alt);
}
.switch-track::after {
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: currentColor;
  content: '';
}
.remote-switch[aria-checked='true'] .switch-track {
  justify-content: end;
  background: #168373;
  color: #fff;
}
.key-group h2 { margin-bottom: 6px; color: var(--text); font-size: 11px; }
.key-row { display: flex; align-items: center; gap: 9px; font-size: 12px; font-weight: 700; }
.key-row + .key-row { margin-top: 4px; }
.key-brake { padding-top: 5px; border-top: 1px solid var(--card-border); }
kbd {
  display: grid;
  place-items: center;
  min-width: 29px;
  min-height: 28px;
  padding: 0 8px;
  border: 1px solid color-mix(in srgb, var(--text) 18%, transparent);
  border-bottom-width: 3px;
  border-radius: 8px;
  background: var(--surface-alt);
  font: 700 13px 'JetBrains Mono', monospace;
}
kbd.held { background: #a8e5d7; color: #123c35; border-color: #409988; }
.stream-hud, .stream-fps {
  position: absolute;
  z-index: 1;
  top: clamp(8px, 2.5%, 16px);
  color: #f4faf8;
  text-shadow: 0 1px 2px #0c1016, 0 0 4px #0c1016;
  font: 700 11px/1.35 'JetBrains Mono', monospace;
  pointer-events: none;
}
.stream-hud {
  left: clamp(8px, 2%, 24px);
  display: grid;
  grid-template-columns: max-content max-content;
  gap: 2px 8px;
}
.stream-hud:has(.hud-trend, .yaw-indicator) { grid-template-columns: max-content max-content 48px; }
.stream-hud > div { display: grid; grid-template-columns: subgrid; grid-column: 1 / -1; align-items: center; }
.stream-hud dt { color: #a5ebcc; }
.stream-fps { right: clamp(8px, 2%, 24px); }
.stream-hud dd { white-space: nowrap; }
.hud-trend { flex: none; width: 48px; height: 14px; margin-left: auto; filter: drop-shadow(0 1px 1px #0c1016); }
.hud-trend path { fill: none; stroke-width: 1.25; stroke-linejoin: round; stroke-linecap: round; }
.metrics { grid-area: metrics; min-width: 0; display: grid; gap: 12px; }
.wheel-grid, .resource-grid { display: grid; gap: 10px; }
.wheel-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.resource-grid { grid-template-columns: repeat(auto-fit, minmax(145px, 1fr)); }
.metric-card { display: flex; flex-direction: column; height: 105px; padding: 11px 13px; overflow: hidden; }
.yaw-card-track { width: 100%; height: 48px; margin-block: auto; }
.wheel-card { height: 114px; }
.wheel-card :deep(.card-head b) { white-space: nowrap; font: 700 clamp(13px, 1.8vw, 23px) 'JetBrains Mono', monospace; }
.wheel-card :deep(.card-area) { fill: transparent; }

@media (max-width: 640px), (pointer: coarse) {
  .remote-view {
    --remote-nav-height: 58px;
    min-height: calc(100dvh - var(--remote-nav-height));
    display: flex;
    flex-direction: column;
    padding-bottom: 12px;
  }
  .remote-header { flex-wrap: wrap; row-gap: 8px; }
  .cockpit {
    flex: 1;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    grid-template-rows: minmax(140px, 1fr) auto auto;
    grid-template-areas: 'vision vision' 'left right' 'setup control';
    align-items: stretch;
    gap: 10px;
  }
  .cockpit .remote-vision { max-height: none; min-height: 140px; aspect-ratio: auto; }
  .stream-hud, .stream-fps { font-size: 10px; }
  .control-panel { grid-template-rows: auto; }
  .remote-switch { min-height: 44px; }
  .setup-panel { align-self: end; overflow: visible; }
}

.touch-controls { min-width: 0; align-self: end; }
.steering-controls { justify-self: start; }
.steering-wheel, .touch-button {
  touch-action: none;
  user-select: none;
  -webkit-touch-callout: none;
}
.steering-wheel {
  display: grid;
  place-items: center;
  width: clamp(72px, min(30vw, 19dvh), 132px);
  aspect-ratio: 1;
  padding: 3px;
  border-radius: 50%;
  cursor: grab;
}
.steering-wheel.held { cursor: grabbing; }
.steering-wheel[aria-disabled='true'], .touch-button:disabled { opacity: .5; cursor: default; }
.wheel-rim {
  position: relative;
  display: grid;
  place-items: center;
  width: 100%;
  aspect-ratio: 1;
  border: clamp(8px, 2.8vw, 14px) solid color-mix(in srgb, var(--text) 47%, var(--surface-alt));
  border-radius: 50%;
  background: linear-gradient(var(--text-muted), var(--text-muted)) center / 100% 9px no-repeat;
  transform: rotate(var(--steering-rotation));
  transition: transform 160ms ease-out;
}
.steering-wheel.held .wheel-rim { border-color: #64c4b1; transition: none; }
.wheel-hub {
  position: relative;
  z-index: 1;
  width: 30%;
  aspect-ratio: 1;
  border-radius: 50%;
  background: var(--surface-alt);
  box-shadow: 0 0 0 5px var(--text-muted);
}
.wheel-rim::after {
  position: absolute;
  inset: 49% auto 0;
  width: 9px;
  background: var(--text-muted);
  content: '';
}
.pedals { display: flex; align-items: end; justify-content: end; gap: clamp(6px, 2vw, 12px); }
.touch-button {
  display: grid;
  place-items: center;
  min-width: 44px;
  min-height: 44px;
  padding: 4px;
  border: 0;
  border-radius: 12px;
  background: var(--surface-alt);
  color: var(--text);
  font-size: 11px;
  font-weight: 800;
  cursor: pointer;
}
.pedal {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 6px;
  width: clamp(48px, 15vw, 68px);
  height: clamp(44px, 9dvh, 66px);
}
.pedal::before {
  width: 58%;
  height: 18px;
  background: repeating-linear-gradient(to bottom, currentColor 0 2px, transparent 2px 6px);
  opacity: .7;
  content: '';
}
.pedal.throttle { width: clamp(56px, 18vw, 86px); height: clamp(60px, 13dvh, 102px); }
.pedal.throttle::before { height: 24px; }
.touch-button.held { background: #a8e5d7; color: #123c35; }
.brake { color: var(--log-err-text); }
.brake.held { background: #ffc4bf; color: #632e29; }

@media (max-width: 800px) {
  .remote-view { padding-inline: 14px; }
}

@media (max-width: 640px) {
  .remote-view { --remote-nav-height: 64px; }
}

@media (orientation: landscape) {
  .remote-view { flex: 1; min-height: 0; display: flex; flex-direction: column; padding-bottom: 10px; }
  .remote-header { margin-bottom: clamp(6px, 1.8vh, 18px); }
  .cockpit { flex: 1; min-height: 0; grid-template-rows: minmax(0, 1fr); grid-template-areas: 'setup vision control'; }
  .cockpit .remote-vision { height: 100%; min-height: 0; max-height: none; aspect-ratio: auto; }
}

@media (orientation: landscape) and (max-height: 480px) {
  .keyboard-guide { gap: 6px; padding: 7px; }
  .key-group h2 { margin-bottom: 3px; }
  .key-row + .key-row { margin-top: 2px; }
  .keyboard-guide kbd { min-height: 22px; }
  .stream-hud, .stream-fps { font-size: 10px; }
}

@media (orientation: landscape) and (max-width: 640px), (orientation: landscape) and (pointer: coarse) {
  .cockpit {
    grid-template-rows: minmax(0, 1fr) auto auto;
    grid-template-areas: 'vision vision' 'left right' 'setup control';
  }
}

@media (max-width: 640px) and (max-height: 480px), (pointer: coarse) and (max-height: 480px) {
  .remote-view { padding-bottom: 7px; }
  .cockpit { gap: 6px; }
  .pedal { gap: 3px; }
  .pedal::before { height: 12px; }
  .pedal.throttle::before { height: 18px; }
}
</style>

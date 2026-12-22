<template>
  <div ref="rootEl" class="replay-controls" @click.stop>
    <button
      class="replay-close"
      type="button"
      title="Hide replay controls"
      aria-label="Hide replay controls"
      @click="hideControls"
    >
      <span aria-hidden="true">×</span>
    </button>
    <input
      class="replay-progress"
      type="range"
      min="0"
      :max="Math.max(total, 1)"
      :value="current"
      :disabled="!total"
      aria-label="Replay progress"
      @input="onSeek"
    />
    <div class="replay-toolbar">
      <span class="replay-count" :style="{ width: frameCountWidth }">{{ current }} / {{ total }}</span>
      <div class="replay-buttons">
        <button type="button" title="Previous frame" aria-label="Previous frame" @click="$emit('step-back')">
          <Icon icon="lucide:skip-back" />
        </button>
        <button
          type="button"
          class="replay-main-button"
          :title="state === 'playing' ? 'Pause replay' : 'Play replay'"
          :aria-label="state === 'playing' ? 'Pause replay' : 'Play replay'"
          @click="$emit(state === 'playing' ? 'pause' : 'play')"
        >
          <Icon :icon="state === 'playing' ? 'lucide:pause' : 'lucide:play'" />
        </button>
        <button type="button" title="Next frame" aria-label="Next frame" @click="$emit('step-forward')">
          <Icon icon="lucide:skip-forward" />
        </button>
      </div>
      <div class="replay-options">
        <label class="replay-speed-control">
          <span>Speed</span>
          <span class="speed-select-wrap">
            <button
              ref="speedTrigger"
              class="speed-select-trigger"
              type="button"
              aria-label="Replay speed"
              aria-haspopup="listbox"
              :aria-expanded="speedMenuOpen"
              @click="toggleSpeedMenu"
              @keydown.down.prevent="openSpeedMenu"
              @keydown.up.prevent="openSpeedMenu"
            >
              {{ speed }}×
              <Icon icon="lucide:chevron-down" />
            </button>
            <div
              v-if="speedMenuOpen"
              ref="speedMenu"
              class="speed-menu"
              role="listbox"
              aria-label="Replay speed options"
              tabindex="-1"
              @keydown="onSpeedMenuKeydown"
            >
              <button
                v-for="option in speedOptions"
                :key="option"
                type="button"
                role="option"
                :aria-selected="speed === option"
                :class="{ selected: speed === option }"
                @click="chooseSpeed(option)"
              >{{ option }}×</button>
            </div>
          </span>
        </label>
        <label v-if="showOverlayToggle" class="replay-overlay-control">
          <span>Edges</span>
          <span
            class="replay-overlay-toggle"
            :class="{ on: overlayEnabled }"
            role="switch"
            :aria-checked="overlayEnabled"
          >
            <input :checked="overlayEnabled" type="checkbox" aria-label="Codec 7 track edges" @change="$emit('toggle-overlay', !overlayEnabled)" />
            <span class="replay-overlay-thumb" />
          </span>
        </label>
        <span class="replay-state">{{ stateLabel }}</span>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref } from 'vue';
import { Icon } from '@iconify/vue';
import type { ReplayState } from '../serial/replay';

const props = defineProps<{
  state: ReplayState;
  current: number;
  total: number;
  speed: number;
  showOverlayToggle?: boolean;
  overlayEnabled?: boolean;
}>();

const emit = defineEmits<{
  play: [];
  pause: [];
  'step-back': [];
  'step-forward': [];
  seek: [index: number];
  'speed-change': [speed: number];
  'toggle-overlay': [enabled: boolean];
  close: [event: MouseEvent];
}>();

const speedOptions = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 4];
const rootEl = ref<HTMLElement>();
const speedTrigger = ref<HTMLButtonElement>();
const speedMenu = ref<HTMLElement>();
const speedMenuOpen = ref(false);

// The current frame changes frequently; reserve space from the stable total instead.
const frameCountWidth = computed(() => `${Math.max(String(Math.max(props.total, 1)).length, 1) * 2 + 3}ch`);

const stateLabel = computed(() => {
  if (props.state === 'playing') return 'Playing';
  if (props.state === 'finished') return 'Finished';
  return 'Paused';
});

function onSeek(event: Event) {
  const input = event.target as HTMLInputElement;
  const index = Number(input.value);
  if (Number.isFinite(index)) {
    emit('seek', index);
  }
}

function closeSpeedMenu(restoreFocus = false) {
  speedMenuOpen.value = false;
  if (restoreFocus) nextTick(() => speedTrigger.value?.focus());
}

async function openSpeedMenu() {
  speedMenuOpen.value = true;
  await nextTick();
  const selected = speedMenu.value?.querySelector<HTMLButtonElement>('[aria-selected="true"]');
  (selected ?? speedMenu.value?.querySelector('button'))?.focus();
}

function toggleSpeedMenu() {
  if (speedMenuOpen.value) closeSpeedMenu();
  else void openSpeedMenu();
}

function chooseSpeed(speed: number) {
  emit('speed-change', speed);
  closeSpeedMenu(true);
}

function onSpeedMenuKeydown(event: KeyboardEvent) {
  const options = Array.from(speedMenu.value?.querySelectorAll<HTMLButtonElement>('button') ?? []);
  const index = options.indexOf(document.activeElement as HTMLButtonElement);
  if (event.key === 'Escape') {
    event.preventDefault();
    closeSpeedMenu(true);
  } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    const next = event.key === 'Home' ? 0
      : event.key === 'End' ? options.length - 1
      : (index + (event.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    options[next]?.focus();
  }
}

function hideControls(event: MouseEvent) {
  closeSpeedMenu();
  emit('close', event);
}

function onDocumentPointerDown(event: PointerEvent) {
  if (event.target instanceof Node && !rootEl.value?.contains(event.target)) closeSpeedMenu();
}

onMounted(() => document.addEventListener('pointerdown', onDocumentPointerDown));
onUnmounted(() => document.removeEventListener('pointerdown', onDocumentPointerDown));
</script>

<style scoped>
.replay-controls {
  position: relative;
  box-sizing: border-box;
  width: 100%;
  padding: 10px 14px 12px;
  border: 1px solid var(--card-border);
  border-bottom: 0;
  border-radius: 16px 16px 0 0;
  background: rgba(35, 41, 58, 0.74);
  box-shadow: 0 -10px 34px rgba(12, 18, 30, 0.22);
  backdrop-filter: blur(18px) saturate(1.15);
  color: var(--text);
}
.replay-close {
  position: absolute;
  top: 3px;
  right: 5px;
  display: grid;
  place-items: center;
  width: 22px;
  height: 22px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--text-muted);
  font-size: 20px;
  font-weight: 400;
  line-height: 1;
  opacity: 0;
  cursor: pointer;
  transition: background 150ms ease, color 150ms ease, opacity 150ms ease;
}
.replay-controls:hover .replay-close,
.replay-controls:focus-within .replay-close {
  opacity: 1;
}
.replay-close:hover { background: var(--surface); color: var(--text); }
.replay-close:focus-visible { outline: 2px solid #20b8a6; outline-offset: 1px; }
.replay-progress {
  display: block;
  width: calc(100% - 24px);
  height: 4px;
  margin: 0 0 9px;
  accent-color: #20b8a6;
  cursor: pointer;
}
.replay-toolbar {
  display: grid;
  grid-template-columns: auto 112px minmax(0, 1fr);
  align-items: center;
  gap: 10px;
}
.replay-count,
.replay-state {
  display: inline-block;
  flex: 0 0 auto;
  color: var(--text-muted);
  font: 700 10px "JetBrains Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.replay-count { text-align: left; }
.replay-state { width: 8ch; text-align: right; }
.replay-options {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 10px;
  min-width: 0;
}
.replay-speed-control,
.replay-overlay-control {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--text-muted);
  font-size: 10px;
  font-weight: 800;
  white-space: nowrap;
}
.speed-select-wrap { position: relative; display: inline-flex; }
.speed-select-trigger {
  box-sizing: border-box;
  width: 66px;
  min-width: 66px;
  max-width: 66px;
  flex: 0 0 66px;
  height: 25px;
  display: inline-flex;
  align-items: center;
  justify-content: space-between;
  gap: 5px;
  padding: 4px 6px;
  border: 1px solid var(--card-border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
  font: 800 10px Inter, "Segoe UI", sans-serif;
  cursor: pointer;
}
.speed-select-trigger:focus-visible { outline: 1px solid #20b8a6; outline-offset: 1px; }
.speed-select-trigger svg { width: 12px; height: 12px; color: var(--text-muted); }
.speed-menu {
  position: absolute;
  z-index: 20;
  left: 0;
  bottom: calc(100% + 7px);
  width: 66px;
  max-height: 190px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--card-border);
  border-radius: 8px;
  background: var(--card-bg);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.3);
  backdrop-filter: blur(18px);
}
.speed-menu button {
  display: block;
  width: 100%;
  min-height: 25px;
  padding: 4px 7px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text);
  text-align: left;
  font: 700 10px "JetBrains Mono", Consolas, monospace;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}
.speed-menu button:hover,
.speed-menu button:focus-visible { outline: none; background: rgba(32, 184, 166, 0.18); }
.speed-menu button.selected { background: #20b8a6; color: #fff; }
.replay-overlay-toggle {
  position: relative;
  display: inline-block;
  width: 30px;
  height: 16px;
  border-radius: 999px;
  background: var(--surface);
  transition: background 150ms ease;
}
.replay-overlay-toggle.on { background: #20b8a6; }
.replay-overlay-toggle input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
}
.replay-overlay-thumb {
  position: absolute;
  top: 3px;
  left: 3px;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.25);
  transition: transform 150ms ease;
}
.replay-overlay-toggle.on .replay-overlay-thumb { transform: translateX(14px); }
.replay-buttons {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 112px;
}
.replay-buttons button {
  display: grid;
  place-items: center;
  width: 30px;
  height: 30px;
  padding: 0;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
  transition: background 150ms, color 150ms, transform 120ms;
}
.replay-buttons button:hover { background: var(--surface); color: var(--text); }
.replay-buttons button:active { transform: scale(.92); }
.replay-buttons svg { width: 16px; height: 16px; }
.replay-buttons .replay-main-button {
  width: 36px;
  height: 36px;
  background: #20b8a6;
  color: white;
}
.replay-buttons .replay-main-button:hover { background: #26c9b5; color: white; }
@media (hover: none), (pointer: coarse) {
  .replay-close { opacity: 1; }
}
@media (max-width: 640px) {
  .replay-toolbar { grid-template-columns: 1fr auto; }
  .replay-count { display: none; }
  .replay-options { grid-column: 1 / -1; justify-content: space-between; }
}
</style>

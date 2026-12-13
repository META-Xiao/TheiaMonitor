<template>
  <dialog ref="panel" class="serial-dialog" aria-labelledby="remote-serial-title" @close="$emit('close')">
    <form class="serial-form" @submit.prevent="$emit('connect', baud)">
      <h2 id="remote-serial-title">Remote serial</h2>
      <p v-if="connected" class="serial-status">{{ connected }}</p>
      <template v-else>
        <label for="remote-serial-baud">Baud rate (bps)</label>
        <input id="remote-serial-baud" v-model.number="baud" type="number" min="1200" max="4000000" step="1" required :disabled="busy || !supported" />
        <p class="serial-status">8 data bits · No parity · 1 stop bit</p>
        <p v-if="!supported" class="serial-status">Use Theia Monitor desktop or a browser with Web Serial to select a port.</p>
      </template>
      <p v-if="message" class="serial-status" role="status">{{ message }}</p>
      <div class="serial-actions">
        <button type="button" @click="panel?.close()">{{ connected ? 'Close' : 'Cancel' }}</button>
        <button v-if="connected" type="button" class="primary" :disabled="busy" @click="$emit('disconnect')">Disconnect</button>
        <button v-else type="submit" class="primary" :disabled="busy || !supported">{{ busy ? 'Opening…' : 'Select COM port' }}</button>
      </div>
    </form>
  </dialog>
</template>

<script setup lang="ts">
import { onMounted, ref } from 'vue';

const props = defineProps<{ baudRate: number; connected: string; busy: boolean; message: string; supported: boolean }>();
defineEmits<{ close: []; connect: [baud: number]; disconnect: [] }>();
const panel = ref<HTMLDialogElement>();
const baud = ref(props.baudRate);
onMounted(() => panel.value?.showModal());
</script>

<style scoped>
.serial-dialog {
  box-sizing: border-box;
  width: min(330px, calc(100% - 24px));
  padding: 14px;
  border: 1px solid var(--card-border);
  border-radius: 14px;
  background: var(--card-bg);
  box-shadow: var(--card-shadow);
  backdrop-filter: blur(20px);
  color: var(--text);
}
.serial-dialog::backdrop { background: rgba(12, 16, 22, .36); }
.serial-form { display: grid; gap: 9px; font-size: 13px; }
.serial-form h2 { margin: 0 0 4px; font-size: 15px; }
.serial-status { margin: 0; color: var(--text-muted); font-size: 12px; }
.serial-form label { font-weight: 700; }
.serial-form input, .serial-actions button {
  min-height: 36px;
  padding: 6px 10px;
  border: 1px solid var(--card-border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
}
.serial-actions { display: flex; flex-wrap: wrap; justify-content: end; gap: 8px; margin-top: 4px; }
.serial-actions button { font-weight: 800; cursor: pointer; }
.serial-actions .primary { background: var(--text); color: var(--card-bg); }
.serial-actions button:disabled { opacity: .55; cursor: default; }
</style>

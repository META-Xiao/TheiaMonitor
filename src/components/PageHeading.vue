<template>
  <div class="page-heading">
    <p>{{ subtitle }}</p>
    <h1>{{ title }}</h1>
  </div>
</template>

<script setup lang="ts">
defineProps<{ subtitle: string; title: string }>();
</script>

<style scoped>
.page-heading { flex-shrink: 0; }
p { margin: 0 0 8px; color: var(--text-muted); font-size: 14px; font-weight: 800; }
h1 { margin: 0; font-size: clamp(32px, 4vw, 48px); line-height: 1.04; letter-spacing: -.045em; }
</style>

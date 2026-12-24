<script setup lang="ts">
import type { DemoViewMeta } from '@/config/demos'

const { view } = defineProps<{
  view: DemoViewMeta
}>()
</script>

<template>
  <div class="placeholder-stage">
    <div class="placeholder-card">
      <span class="placeholder-badge">阶段开发中</span>
      <h3 class="placeholder-title">{{ view.title }}</h3>
      <p class="placeholder-ref">对应教材：{{ view.textbookRefs }}</p>
      <p class="placeholder-desc">{{ view.summary }}</p>
      <p class="placeholder-detail">{{ view.detail }}</p>
    </div>
  </div>
</template>

<style scoped>
.placeholder-stage {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background: radial-gradient(circle at 50% 35%, #162642 0%, #0b1322 72%);
}

.placeholder-card {
  max-width: 360px;
  width: 100%;
  background: rgba(17, 28, 48, 0.92);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.placeholder-badge {
  align-self: flex-start;
  font-size: 11px;
  font-weight: 600;
  color: #fde68a;
  background: rgba(245, 158, 11, 0.16);
  border: 1px solid rgba(245, 158, 11, 0.45);
  border-radius: var(--radius-pill);
  padding: 2px 9px;
}

.placeholder-title {
  margin: 2px 0 0;
  font-size: 17px;
  color: var(--text-primary);
}

.placeholder-ref {
  margin: 0;
  font-size: 12px;
  color: var(--accent);
}

.placeholder-desc {
  margin: 2px 0 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-primary);
}

.placeholder-detail {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--text-secondary);
}
</style>

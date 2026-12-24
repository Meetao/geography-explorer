<script setup lang="ts">
import { shallowRef, watch } from 'vue'

const {
  title,
  textbookRefs,
  summary,
  detail,
  liveNote = '',
  extraDetail = '',
} = defineProps<{
  title: string
  textbookRefs: string
  summary: string
  detail: string
  liveNote?: string
  extraDetail?: string
}>()

const expanded = shallowRef(false)

// 切换视图时默认恢复收成一行，保持画面清爽
watch(
  () => title,
  () => {
    expanded.value = false
  },
)
</script>

<template>
  <section class="explain-bar" :class="{ 'is-expanded': expanded }" aria-label="课本要点说明">
    <!-- 默认态：单行精炼动态要点 + 展开开关 -->
    <button
      type="button"
      class="explain-summary-trigger"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <span class="pulse-dot" aria-hidden="true" />
      <span class="single-line-text">{{ liveNote || summary }}</span>
      <span class="expand-pill">
        <span>{{ expanded ? '收起' : '详解' }}</span>
        <svg
          class="chevron-icon"
          :class="{ 'is-rotated': expanded }"
          viewBox="0 0 16 16"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M4.5 6.25L8 9.75L11.5 6.25"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
    </button>

    <!-- 展开态：课本图号、当前高亮精讲与教材原理解析 -->
    <div v-if="expanded" class="explain-drawer">
      <div class="drawer-head">
        <strong class="drawer-title">{{ title }}</strong>
        <span class="ref-chip">{{ textbookRefs }}</span>
      </div>

      <p v-if="liveNote" class="drawer-live">{{ liveNote }}</p>

      <p v-if="extraDetail" class="drawer-extra">{{ extraDetail }}</p>

      <p class="drawer-summary">{{ summary }}</p>
      <p class="drawer-detail">{{ detail }}</p>
    </div>
  </section>
</template>

<style scoped>
.explain-bar {
  flex: 0 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--border-subtle);
  background: rgba(8, 14, 26, 0.56);
}

.explain-summary-trigger {
  flex-shrink: 0;
  width: 100%;
  height: calc(40px + env(safe-area-inset-bottom));
  padding: 0 12px env(safe-area-inset-bottom);
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  text-align: left;
  transition: background-color 0.15s ease;
}

.explain-summary-trigger:hover {
  background: rgba(148, 163, 184, 0.06);
}

.pulse-dot {
  width: 7px;
  height: 7px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--accent-warm);
  box-shadow: 0 0 8px rgba(245, 158, 11, 0.6);
}

.single-line-text {
  flex: 1;
  min-width: 0;
  font-size: 12.5px;
  line-height: 1.35;
  color: var(--accent-warm-text);
  font-weight: 500;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.explain-bar.is-expanded .single-line-text {
  color: var(--text-secondary);
}

.expand-pill {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-strong);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 11.5px;
  font-weight: 500;
}

.chevron-icon {
  width: 13px;
  height: 13px;
  transition: transform 0.18s ease;
}

.chevron-icon.is-rotated {
  transform: rotate(180deg);
}

.explain-drawer {
  flex: 1 1 auto;
  min-height: 0;
  padding: 2px 14px max(12px, env(safe-area-inset-bottom));
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: min(220px, 38dvh);
  overflow-y: auto;
  overscroll-behavior: contain;
}

.drawer-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px dashed var(--border-subtle);
}

.drawer-title {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-primary);
}

.ref-chip {
  flex-shrink: 0;
  font-size: 10.5px;
  color: var(--accent);
  background: var(--accent-soft);
  border: 1px solid var(--accent-border);
  padding: 2px 7px;
  border-radius: var(--radius-pill);
}

.drawer-live {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--accent-warm-text);
  font-weight: 500;
}

.drawer-extra {
  margin: 0;
  padding: 6px 9px;
  border-radius: var(--radius-xs);
  background: var(--bg-surface);
  border-left: 2.5px solid var(--accent);
  font-size: 12px;
  line-height: 1.5;
  color: var(--text-primary);
}

.drawer-summary {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: var(--text-primary);
}

.drawer-detail {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.55;
  color: var(--text-secondary);
}
</style>

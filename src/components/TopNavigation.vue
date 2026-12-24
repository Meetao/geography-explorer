<script setup lang="ts">
import type { DemoViewId, DemoViewMeta, ThemeId, ThemeMeta } from '@/config/demos'

const {
  themes,
  activeThemeId,
  views,
  activeViewId,
} = defineProps<{
  themes: readonly ThemeMeta[]
  activeThemeId: ThemeId
  views: readonly DemoViewMeta[]
  activeViewId: DemoViewId
}>()

const emit = defineEmits<{
  selectTheme: [themeId: ThemeId]
  selectView: [viewId: DemoViewId]
}>()
</script>

<template>
  <header class="top-nav">
    <div class="nav-inner">
      <nav class="theme-segment" aria-label="演示主题切换">
        <button
          v-for="theme in themes"
          :key="theme.id"
          type="button"
          class="theme-btn"
          :class="{ 'is-active': theme.id === activeThemeId }"
          :aria-pressed="theme.id === activeThemeId"
          @click="emit('selectTheme', theme.id)"
        >
          <!-- 地球与经纬网 -->
          <svg
            v-if="theme.id === 'globe-grid'"
            class="theme-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.5" />
            <ellipse cx="10" cy="10" rx="3.4" ry="7.5" stroke="currentColor" stroke-width="1.3" />
            <line x1="2.7" y1="10" x2="17.3" y2="10" stroke="currentColor" stroke-width="1.3" />
          </svg>
          <!-- 地球的运动 -->
          <svg
            v-else-if="theme.id === 'earth-motion'"
            class="theme-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="3.2" fill="currentColor" />
            <ellipse
              cx="10"
              cy="10"
              rx="8"
              ry="4.2"
              transform="rotate(-22 10 10)"
              stroke="currentColor"
              stroke-width="1.4"
            />
            <circle cx="16.4" cy="7.2" r="1.6" fill="currentColor" />
          </svg>
          <!-- 地图的阅读 -->
          <svg
            v-else-if="theme.id === 'map-reading'"
            class="theme-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7.5" stroke="currentColor" stroke-width="1.5" />
            <polygon points="10,4.5 12.2,10 10,9 7.8,10" fill="currentColor" />
            <polygon points="10,15.5 12.2,10 10,11 7.8,10" stroke="currentColor" stroke-width="1.1" />
          </svg>
          <!-- 地形与等高线 -->
          <svg
            v-else
            class="theme-icon"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M2.5 15.5L7.6 6.2L11.2 12L13.8 8.4L17.5 15.5H2.5Z"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linejoin="round"
            />
          </svg>
          <span class="theme-label">{{ theme.shortTitle }}</span>
        </button>
      </nav>

      <span class="nav-divider" aria-hidden="true" />

      <div class="view-tabs" role="tablist" aria-label="演示视图切换">
        <button
          v-for="view in views"
          :key="view.id"
          type="button"
          role="tab"
          class="view-pill"
          :class="{ 'is-active': view.id === activeViewId }"
          :aria-selected="view.id === activeViewId"
          @click="emit('selectView', view.id)"
        >
          {{ view.shortTitle }}
        </button>
      </div>
    </div>
  </header>
</template>

<style scoped>
.top-nav {
  flex-shrink: 0;
  z-index: 20;
  background: var(--bg-panel);
  border-bottom: 1px solid var(--border-subtle);
  padding: max(8px, env(safe-area-inset-top)) 12px 8px;
}

.nav-inner {
  display: flex;
  flex-direction: column;
  gap: 7px;
}

.theme-segment {
  display: flex;
  align-items: stretch;
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-sm);
  background: var(--bg-segmented);
  border: 1px solid var(--border-subtle);
  overflow-x: auto;
  scrollbar-width: none;
}

.theme-segment::-webkit-scrollbar {
  display: none;
}

.theme-btn {
  flex: 1 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
  transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.theme-btn:hover:not(.is-active) {
  color: var(--text-primary);
  background: rgba(148, 163, 184, 0.08);
}

.theme-btn.is-active {
  background: var(--bg-surface-hover);
  color: var(--text-primary);
  border-color: var(--border-strong);
  box-shadow: 0 2px 6px rgba(2, 6, 18, 0.35), inset 0 1px 0 var(--border-highlight);
}

.theme-btn.is-active .theme-icon {
  color: var(--accent);
}

.theme-icon {
  width: 14px;
  height: 14px;
  flex-shrink: 0;
  opacity: 0.9;
}

.theme-label {
  white-space: nowrap;
}

.nav-divider {
  display: none;
}

.view-tabs {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}

.view-tabs::-webkit-scrollbar {
  display: none;
}

.view-pill {
  flex-shrink: 0;
  min-height: 30px;
  padding: 3px 12px;
  border-radius: var(--radius-pill);
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  transition: background-color 0.16s ease, color 0.16s ease, border-color 0.16s ease;
}

.view-pill:hover:not(.is-active) {
  color: var(--text-primary);
  background: rgba(148, 163, 184, 0.08);
}

.view-pill.is-active {
  background: var(--accent-soft);
  color: #e0f2fe;
  border-color: var(--accent-border);
  font-weight: 600;
}

/* 桌面 / 宽屏 / 手机横屏：合并为单行悬浮感顶栏，释放垂直空间 */
@media (min-width: 820px), (orientation: landscape) and (min-width: 600px) {
  .top-nav {
    padding: 8px 14px;
  }

  .nav-inner {
    flex-direction: row;
    align-items: center;
    gap: 10px;
  }

  .theme-segment {
    display: inline-flex;
    flex-shrink: 0;
  }

  .theme-btn {
    padding: 4px 11px;
  }

  .nav-divider {
    display: block;
    width: 1px;
    height: 20px;
    flex-shrink: 0;
    background: var(--border-strong);
  }

  .view-tabs {
    flex: 1;
    min-width: 0;
  }
}

@media (orientation: landscape) and (min-width: 600px) and (max-height: 500px) {
  .top-nav {
    padding: 5px 10px;
  }

  .theme-btn {
    min-height: 28px;
    padding: 2px 8px;
  }

  .theme-icon {
    display: none;
  }
}

@media (max-width: 480px) {
  .theme-btn {
    padding: 4px 8px;
  }

  .theme-icon {
    display: none;
  }
}
</style>

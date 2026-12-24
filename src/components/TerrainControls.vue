<script setup lang="ts">
import { computed } from 'vue'
import {
  FIVE_LANDFORMS,
  MOUNTAIN_PARTS,
  MOUNTAIN_SLICE_MAX,
  getTerrainElevationRange,
  type LandformId,
  type MountainPartId,
  type TerrainPoint,
} from '@/geo/terrain'

export type TerrainDisplayMode = '3d' | '2d'

const {
  viewId,
  displayMode,
  showContours,
  sliceEnabled,
  sliceElevation,
  highlightPartId,
  highlightLandformId,
  comparePointsEnabled,
} = defineProps<{
  viewId: 'contour-parts' | 'hypsometric-landforms' | 'terrain-profile'
  displayMode: TerrainDisplayMode
  showContours: boolean
  sliceEnabled: boolean
  sliceElevation: number
  highlightPartId: MountainPartId | null
  highlightLandformId: LandformId | null
  comparePointsEnabled: boolean
}>()

const emit = defineEmits<{
  setDisplayMode: [mode: TerrainDisplayMode]
  toggleContours: []
  toggleSlice: []
  setSliceElevation: [elev: number]
  selectPart: [id: MountainPartId | null]
  selectLandform: [id: LandformId | null]
  toggleComparePoints: []
  selectProfilePreset: [a: TerrainPoint, b: TerrainPoint]
}>()

const PROFILE_PRESETS: readonly { label: string; a: TerrainPoint; b: TerrainPoint }[] = [
  { label: '东西向 · 双峰陡崖', a: { x: -0.9, z: -0.04 }, b: { x: 0.9, z: -0.04 } },
  { label: '南北向 · 主峰海湾', a: { x: 0.34, z: -0.88 }, b: { x: 0.34, z: 0.88 } },
  { label: '斜切 · 山脊与山谷', a: { x: -0.85, z: -0.6 }, b: { x: 0.55, z: 0.72 } },
]

const mountainMaxElev = Math.round(getTerrainElevationRange('mountain-parts', 64).max)
const isSliceAbovePeak = computed(() => sliceElevation > mountainMaxElev)

function handleSliceInput(e: Event): void {
  const target = e.target as HTMLInputElement
  emit('setSliceElevation', Number(target.value))
}
</script>

<template>
  <div class="controls-body">
    <!-- 视图 ⑨：海拔、等高线与山体部位 -->
    <template v-if="viewId === 'contour-parts'">
      <div class="segmented" role="group" aria-label="三维与平面模式切换">
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-on': displayMode === '3d' }"
          @click="emit('setDisplayMode', '3d')"
        >
          3D 立体山体
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-on': displayMode === '2d' }"
          @click="emit('setDisplayMode', '2d')"
        >
          等高线平面图
        </button>
      </div>

      <div class="toggle-grid" :class="displayMode === '3d' ? 'is-three' : 'is-two'">
        <button
          v-if="displayMode === '3d'"
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': showContours }"
          @click="emit('toggleContours')"
        >
          <i class="status-dot" />
          <span>等高线</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': comparePointsEnabled }"
          @click="emit('toggleComparePoints')"
        >
          <i class="status-dot" />
          <span>甲乙高差</span>
        </button>

        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': sliceEnabled }"
          @click="emit('toggleSlice')"
        >
          <i class="status-dot" />
          <span>水平切面</span>
        </button>
      </div>

      <div v-if="sliceEnabled" class="slider-col">
        <div class="slider-meta">
          <span>水平切面海拔{{ isSliceAbovePeak ? '（高于山峰·无交线）' : '' }}</span>
          <strong class="tabular-num is-warm-num">{{ sliceElevation }} m</strong>
        </div>
        <input
          type="range"
          class="geo-slider is-warm"
          min="0"
          :max="MOUNTAIN_SLICE_MAX"
          step="25"
          :value="sliceElevation"
          aria-label="水平切面海拔"
          @input="handleSliceInput"
        />
      </div>

      <div class="pill-row" aria-label="四类山体部位">
        <button
          v-for="part in MOUNTAIN_PARTS"
          :key="part.id"
          type="button"
          class="preset-pill"
          :class="{ 'is-on': highlightPartId === part.id }"
          @click="emit('selectPart', highlightPartId === part.id ? null : part.id)"
        >
          {{ part.name }}
        </button>
      </div>
    </template>

    <!-- 视图 ⑩：分层设色与五种陆地地形 -->
    <template v-else-if="viewId === 'hypsometric-landforms'">
      <div class="segmented" role="group" aria-label="三维与分层设色平面切换">
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-on': displayMode === '3d' }"
          @click="emit('setDisplayMode', '3d')"
        >
          3D 立体地形
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-on': displayMode === '2d' }"
          @click="emit('setDisplayMode', '2d')"
        >
          分层设色图
        </button>
      </div>

      <div class="pill-row is-five" aria-label="五种陆地地形">
        <button
          v-for="lf in FIVE_LANDFORMS"
          :key="lf.id"
          type="button"
          class="preset-pill"
          :class="{ 'is-on': highlightLandformId === lf.id }"
          @click="emit('selectLandform', highlightLandformId === lf.id ? null : lf.id)"
        >
          {{ lf.name }}
        </button>
      </div>
    </template>

    <!-- 视图 ⑪：地形剖面图 -->
    <template v-else>
      <div class="section-label">快捷剖切线（也可直接在上方地形图拖拽 A / B 端点）</div>
      <div class="pill-scroll" aria-label="预设剖切线">
        <button
          v-for="preset in PROFILE_PRESETS"
          :key="preset.label"
          type="button"
          class="preset-pill"
          @click="emit('selectProfilePreset', preset.a, preset.b)"
        >
          {{ preset.label }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.controls-body {
  padding: 10px 12px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.section-label {
  font-size: 11px;
  color: var(--text-muted);
}

.segmented {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 3px;
  padding: 3px;
  border-radius: var(--radius-sm);
  background: var(--bg-segmented);
  border: 1px solid var(--border-subtle);
}

.seg-btn {
  min-height: 34px;
  padding: 4px 8px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.seg-btn.is-on {
  background: var(--bg-surface-hover);
  color: var(--text-primary);
  border-color: var(--border-strong);
  font-weight: 600;
  box-shadow: 0 2px 6px rgba(2, 6, 18, 0.35);
}

.toggle-grid.is-two {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.toggle-grid.is-three {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.toggle-grid.is-three .toggle-chip {
  padding: 4px 5px;
  gap: 4px;
  font-size: 11.5px;
}

.toggle-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 34px;
  padding: 4px 8px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
}

.toggle-chip.is-on {
  background: var(--accent-soft);
  color: #e0f2fe;
  border-color: var(--accent-border);
  font-weight: 600;
}

.status-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: rgba(148, 163, 184, 0.38);
}

.toggle-chip.is-on .status-dot {
  background: var(--accent);
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.75);
}

.slider-col {
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.slider-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  font-size: 11.5px;
  color: var(--text-secondary);
}

.is-warm-num {
  color: var(--accent-warm-text);
  font-size: 12.5px;
  min-width: 5.5ch;
  text-align: right;
}

.pill-row {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}

.pill-row.is-five {
  grid-template-columns: repeat(5, minmax(0, 1fr));
}

.pill-row .preset-pill {
  padding: 4px 4px;
  white-space: nowrap;
}

.pill-scroll {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  scrollbar-width: none;
}

.pill-scroll::-webkit-scrollbar {
  display: none;
}

.preset-pill {
  flex-shrink: 0;
  min-height: 34px;
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12px;
  text-align: center;
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.preset-pill:hover:not(.is-on) {
  background: var(--bg-surface-hover);
}

.preset-pill.is-on {
  border-color: rgba(251, 113, 133, 0.65);
  background: var(--accent-rose-soft);
  color: #fecdd3;
  font-weight: 600;
}
</style>

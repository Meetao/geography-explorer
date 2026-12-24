<script setup lang="ts">
import {
  CAMPUS_LEGEND,
  SCALE_COMPARE_LEVELS,
  type LegendCategoryId,
  type ScaleLevelId,
} from '@/geo/mapMath'

const {
  mode,
  rotationDeg,
  activeCategory,
  measureMode,
  measureFromId,
  measureToId,
  scaleLevelId,
} = defineProps<{
  mode: 'campus-map' | 'scale-compare'
  rotationDeg: number
  activeCategory: LegendCategoryId | null
  measureMode: boolean
  measureFromId: string
  measureToId: string
  scaleLevelId: ScaleLevelId
}>()

const emit = defineEmits<{
  setRotation: [deg: number]
  selectCategory: [category: LegendCategoryId | null]
  toggleMeasureMode: []
  setMeasurePair: [fromId: string, toId: string]
  selectScaleLevel: [levelId: ScaleLevelId]
}>()

const QUICK_PAIRS: readonly { label: string; fromId: string; toId: string }[] = [
  { label: '大门 → 图书馆', fromId: 'gate', toId: 'library' },
  { label: '大门 → 运动场', fromId: 'gate', toId: 'stadium' },
  { label: '教学楼 → 实验楼', fromId: 'main-teaching', toId: 'lab' },
  { label: '宿舍楼 → 游泳馆', fromId: 'dorm-nw', toId: 'pool' },
]

const LEGEND_SHORT_LABEL: Record<LegendCategoryId, string> = {
  building: '教学建筑',
  sports: '运动场馆',
  green: '校园绿地',
  road: '道路通道',
  water: '河流湖泊',
  gate: '校园大门',
}

function handleRotationInput(e: Event): void {
  const target = e.target as HTMLInputElement
  emit('setRotation', Number(target.value))
}
</script>

<template>
  <div class="controls-body">
    <!-- 视图 ⑦：校园地图与三要素 -->
    <template v-if="mode === 'campus-map'">
      <div class="rotation-block">
        <div class="slider-meta">
          <span>旋转地图</span>
          <strong class="tabular-num">{{ Math.round(rotationDeg) }}°</strong>
        </div>
        <div class="rotation-row">
          <input
            type="range"
            class="geo-slider"
            min="0"
            max="360"
            step="5"
            :value="rotationDeg"
            aria-label="地图旋转角度"
            @input="handleRotationInput"
          />
          <div class="angle-seg" role="group" aria-label="快捷角度">
            <button
              v-for="deg in [0, 90, 180]"
              :key="deg"
              type="button"
              class="angle-btn tabular-num"
              :class="{ 'is-on': Math.round(rotationDeg) === deg }"
              @click="emit('setRotation', deg)"
            >
              {{ deg }}°
            </button>
          </div>
        </div>
      </div>

      <!-- 两点量算：开关与快捷地标对收在一排 -->
      <div class="measure-row">
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': measureMode }"
          @click="emit('toggleMeasureMode')"
        >
          <i class="status-dot" />
          <span>方位测距</span>
        </button>

        <div v-if="measureMode" class="pill-scroll">
          <button
            v-for="pair in QUICK_PAIRS"
            :key="pair.label"
            type="button"
            class="preset-pill"
            :class="{ 'is-on': measureFromId === pair.fromId && measureToId === pair.toId }"
            @click="emit('setMeasurePair', pair.fromId, pair.toId)"
          >
            {{ pair.label }}
          </button>
        </div>
      </div>

      <!-- 紧凑 3×2 单行图例筛选格，彻底杜绝多行折字与滚动条 -->
      <div class="legend-grid" aria-label="地图图例筛选">
        <button
          v-for="item in CAMPUS_LEGEND"
          :key="item.id"
          type="button"
          class="legend-btn"
          :class="{ 'is-on': activeCategory === item.id }"
          @click="emit('selectCategory', activeCategory === item.id ? null : item.id)"
        >
          <i
            class="legend-swatch"
            :style="{ backgroundColor: item.color, borderColor: item.stroke ?? item.color }"
          />
          <span>{{ LEGEND_SHORT_LABEL[item.id] }}</span>
        </button>
      </div>
    </template>

    <!-- 视图 ⑧：同图幅三档比例尺对比 -->
    <template v-else>
      <div class="level-segmented" role="group" aria-label="比例尺档位切换">
        <button
          v-for="lvl in SCALE_COMPARE_LEVELS"
          :key="lvl.id"
          type="button"
          class="level-btn"
          :class="{ 'is-on': scaleLevelId === lvl.id }"
          @click="emit('selectScaleLevel', lvl.id)"
        >
          <span class="level-name">{{ lvl.shortLabel }}</span>
          <span class="level-rank">{{ lvl.scaleRankText }}</span>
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

.rotation-block {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rotation-row {
  display: flex;
  align-items: center;
  gap: 8px;
}

.slider-meta {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 11.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.slider-meta strong {
  color: var(--text-primary);
  font-size: 12.5px;
  white-space: nowrap;
  min-width: 4ch;
  text-align: right;
}

.angle-seg {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--radius-xs);
  background: var(--bg-segmented);
  border: 1px solid var(--border-subtle);
  flex-shrink: 0;
}

.angle-btn {
  min-height: 26px;
  min-width: 32px;
  padding: 0 5px;
  border: 0;
  border-radius: 5px;
  background: transparent;
  color: var(--text-secondary);
  font-size: 11px;
  font-weight: 500;
  white-space: nowrap;
}

.angle-btn.is-on {
  background: var(--accent-soft);
  color: var(--accent);
  font-weight: 600;
}

.measure-row {
  display: flex;
  align-items: center;
  gap: 7px;
}

.toggle-chip {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 4px 9px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 11.5px;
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

.pill-scroll {
  flex: 1;
  min-width: 0;
  display: flex;
  gap: 5px;
  overflow-x: auto;
  scrollbar-width: none;
}

.pill-scroll::-webkit-scrollbar {
  display: none;
}

.preset-pill {
  flex-shrink: 0;
  min-height: 32px;
  padding: 3px 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 11.5px;
  white-space: nowrap;
}

.preset-pill.is-on {
  border-color: rgba(245, 158, 11, 0.65);
  background: var(--accent-warm-soft);
  color: var(--accent-warm-text);
  font-weight: 600;
}

.legend-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.legend-btn {
  min-height: 30px;
  padding: 4px 6px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-secondary);
  font-size: 11px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  white-space: nowrap;
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.legend-btn:hover:not(.is-on) {
  color: var(--text-primary);
  background: var(--bg-surface-hover);
}

.legend-btn.is-on {
  border-color: rgba(245, 158, 11, 0.65);
  background: var(--accent-warm-soft);
  color: var(--accent-warm-text);
  font-weight: 600;
}

.legend-swatch {
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  border-radius: 3px;
  border: 1px solid transparent;
}

.level-segmented {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 3px;
  border-radius: var(--radius-sm);
  background: var(--bg-segmented);
  border: 1px solid var(--border-subtle);
}

.level-btn {
  min-height: 48px;
  padding: 5px 6px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 2px;
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.level-btn.is-on {
  background: var(--bg-surface-hover);
  border-color: var(--accent-border);
  box-shadow: 0 2px 6px rgba(2, 6, 18, 0.35);
}

.level-name {
  font-size: 12.5px;
  font-weight: 700;
  color: var(--text-primary);
}

.level-rank {
  font-size: 10.5px;
  color: var(--text-secondary);
}

.level-btn.is-on .level-rank {
  color: var(--accent);
}
</style>

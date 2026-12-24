<script setup lang="ts">
import { computed } from 'vue'
import { TEXTBOOK_PLACES, type PlacePreset } from '@/geo/coordinates'
import {
  FIVE_ZONES,
  SOLAR_TERMS,
  getOrbitSnapshot,
  type ClimateZoneId,
  type SolarTermPreset,
} from '@/geo/seasons'
import type { EarthSceneState, HemisphereMode } from '@/three/EarthStageManager'

const { state } = defineProps<{
  state: EarthSceneState
}>()

const emit = defineEmits<{
  toggleAxis: []
  toggleGraticule: []
  toggleLatBands: []
  toggleContinentsOceans: []
  toggleMajorCountries: []
  setHemisphereMode: [mode: HemisphereMode]
  toggleComparePrime: []
  selectPlace: [place: PlacePreset]
  setUtcHours: [hours: number]
  togglePlay: []
  toggleRotationArrows: []
  toggleCityComparison: []
  setYearProgress: [progress: number]
  selectSolarTerm: [term: SolarTermPreset]
  toggleOrbitPlay: []
  selectZone: [zoneId: ClimateZoneId | null]
}>()

const utcLabel = computed(() => {
  const totalMin = Math.round((((state.utcHours % 24) + 24) % 24) * 60) % (24 * 60)
  const hh = String(Math.floor(totalMin / 60)).padStart(2, '0')
  const mm = String(totalMin % 60).padStart(2, '0')
  return `${hh}:${mm}`
})

const orbitSnap = computed(() => getOrbitSnapshot(state.yearProgress))

const TERM_SHORT_DATE: Record<SolarTermPreset['id'], string> = {
  'vernal-equinox': '3/21',
  'summer-solstice': '6/22',
  'autumnal-equinox': '9/23',
  'winter-solstice': '12/22',
}

function handleUtcSliderInput(e: Event): void {
  const target = e.target as HTMLInputElement
  emit('setUtcHours', Number(target.value))
}

function handleYearSliderInput(e: Event): void {
  const target = e.target as HTMLInputElement
  emit('setYearProgress', Number(target.value))
}

function isNearTerm(term: SolarTermPreset): boolean {
  const d = Math.min(
    Math.abs(orbitSnap.value.yearProgress - term.yearProgress),
    1 - Math.abs(orbitSnap.value.yearProgress - term.yearProgress),
  )
  return d < 0.016
}
</script>

<template>
  <div class="controls-body">
    <!-- 视图 ①：地球仪与经纬线 -->
    <template v-if="state.mode === 'globe-lines'">
      <div class="section-label">图层显示</div>
      <div class="toggle-grid">
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showAxis }"
          @click="emit('toggleAxis')"
        >
          <i class="status-dot" />
          <span>地轴两极</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showGraticule }"
          @click="emit('toggleGraticule')"
        >
          <i class="status-dot" />
          <span>经纬网</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showLatBands }"
          @click="emit('toggleLatBands')"
        >
          <i class="status-dot" />
          <span>纬度带</span>
        </button>
      </div>
      <div class="toggle-grid is-two">
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showContinentsOceans }"
          @click="emit('toggleContinentsOceans')"
        >
          <i class="status-dot" />
          <span>七大洲四大洋</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showMajorCountries }"
          @click="emit('toggleMajorCountries')"
        >
          <i class="status-dot" />
          <span>主要国家</span>
        </button>
      </div>
    </template>

    <!-- 视图 ②：半球划分 -->
    <template v-else-if="state.mode === 'hemispheres'">
      <div class="segmented" role="group" aria-label="半球划分方式">
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-on': state.hemisphereMode === 'north-south' }"
          @click="emit('setHemisphereMode', 'north-south')"
        >
          南北半球
        </button>
        <button
          type="button"
          class="seg-btn"
          :class="{ 'is-on': state.hemisphereMode === 'east-west' }"
          @click="emit('setHemisphereMode', 'east-west')"
        >
          东西半球
        </button>
      </div>

      <button
        v-if="state.hemisphereMode === 'east-west'"
        type="button"
        class="toggle-chip is-full"
        :class="{ 'is-on': state.comparePrimeMeridian }"
        @click="emit('toggleComparePrime')"
      >
        <i class="status-dot" />
        <span>对照 0° / 180° 经线圈</span>
      </button>

      <div class="toggle-grid is-two">
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showContinentsOceans }"
          @click="emit('toggleContinentsOceans')"
        >
          <i class="status-dot" />
          <span>七大洲四大洋</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showMajorCountries }"
          @click="emit('toggleMajorCountries')"
        >
          <i class="status-dot" />
          <span>主要国家</span>
        </button>
      </div>
    </template>

    <!-- 视图 ③：经纬网定位 -->
    <template v-else-if="state.mode === 'grid-locator'">
      <div class="section-label">轻点地球任意位置，或直达教材示例点</div>
      <div class="pill-scroll" aria-label="教材示例坐标">
        <button
          v-for="place in TEXTBOOK_PLACES"
          :key="place.id"
          type="button"
          class="preset-pill"
          :class="{ 'is-on': state.selectedLabel === place.name }"
          @click="emit('selectPlace', place)"
        >
          <svg class="pin-ico" viewBox="0 0 14 14" fill="none" aria-hidden="true">
            <path
              d="M7 12.2S11 8.5 11 5.6A4 4 0 1 0 3 5.6C3 8.5 7 12.2 7 12.2Z"
              stroke="currentColor"
              stroke-width="1.3"
            />
            <circle cx="7" cy="5.6" r="1.2" fill="currentColor" />
          </svg>
          <span>{{ place.name }}</span>
        </button>
      </div>
      <div class="toggle-grid is-two">
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showContinentsOceans }"
          @click="emit('toggleContinentsOceans')"
        >
          <i class="status-dot" />
          <span>七大洲四大洋</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showMajorCountries }"
          @click="emit('toggleMajorCountries')"
        >
          <i class="status-dot" />
          <span>主要国家</span>
        </button>
      </div>
    </template>

    <!-- 视图 ④：自转与昼夜交替 -->
    <template v-else-if="state.mode === 'rotation-day-night'">
      <div class="player-row">
        <button
          type="button"
          class="play-circle"
          :class="{ 'is-playing': state.isPlaying }"
          :aria-label="state.isPlaying ? '暂停自转' : '播放自转'"
          @click="emit('togglePlay')"
        >
          <svg v-if="state.isPlaying" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="3.5" y="3" width="3.2" height="10" rx="1" />
            <rect x="9.3" y="3" width="3.2" height="10" rx="1" />
          </svg>
          <svg v-else viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M4.5 3.1L12.8 8L4.5 12.9V3.1Z" />
          </svg>
        </button>

        <div class="slider-col">
          <div class="slider-meta">
            <span>自转时刻（0° 经线）</span>
            <strong class="tabular-num">{{ utcLabel }}</strong>
          </div>
          <input
            type="range"
            class="geo-slider"
            min="0"
            max="24"
            step="0.1"
            :value="state.utcHours"
            aria-label="一天自转进度"
            @input="handleUtcSliderInput"
          />
        </div>
      </div>

      <div class="toggle-grid is-two">
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showRotationArrows }"
          @click="emit('toggleRotationArrows')"
        >
          <i class="status-dot" />
          <span>自转箭头</span>
        </button>
        <button
          type="button"
          class="toggle-chip"
          :class="{ 'is-on': state.showCityComparison }"
          @click="emit('toggleCityComparison')"
        >
          <i class="status-dot" />
          <span>城市对比</span>
        </button>
      </div>
    </template>

    <!-- 视图 ⑤：公转与四季变化 -->
    <template v-else-if="state.mode === 'revolution-seasons'">
      <div class="player-row">
        <button
          type="button"
          class="play-circle"
          :class="{ 'is-playing': state.isOrbitPlaying }"
          :aria-label="state.isOrbitPlaying ? '暂停公转' : '播放公转'"
          @click="emit('toggleOrbitPlay')"
        >
          <svg v-if="state.isOrbitPlaying" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <rect x="3.5" y="3" width="3.2" height="10" rx="1" />
            <rect x="9.3" y="3" width="3.2" height="10" rx="1" />
          </svg>
          <svg v-else viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
            <path d="M4.5 3.1L12.8 8L4.5 12.9V3.1Z" />
          </svg>
        </button>

        <div class="slider-col">
          <div class="slider-meta">
            <span>一年公转轨道</span>
            <strong class="tabular-num">约 {{ orbitSnap.approxDate }}</strong>
          </div>
          <input
            type="range"
            class="geo-slider is-warm"
            min="0"
            max="1"
            step="0.002"
            :value="state.yearProgress"
            aria-label="一年公转进度"
            @input="handleYearSliderInput"
          />
        </div>
      </div>

      <!-- 二分二至轨道刻度节点 -->
      <div class="term-ticks" role="group" aria-label="二分二至节气">
        <button
          v-for="term in SOLAR_TERMS"
          :key="term.id"
          type="button"
          class="term-tick"
          :class="{ 'is-on': isNearTerm(term) }"
          @click="emit('selectSolarTerm', term)"
        >
          <span class="term-name">{{ term.name }}</span>
          <span class="term-date tabular-num">{{ TERM_SHORT_DATE[term.id] }}</span>
        </button>
      </div>
    </template>

    <!-- 视图 ⑥：地球上的五带 -->
    <template v-else-if="state.mode === 'five-zones'">
      <div class="section-label">轻点地球表面或选择热量带高亮观察</div>
      <div class="pill-scroll" aria-label="五带选择">
        <button
          type="button"
          class="preset-pill"
          :class="{ 'is-on': state.selectedZoneId === null }"
          @click="emit('selectZone', null)"
        >
          全部五带
        </button>
        <button
          v-for="zone in FIVE_ZONES"
          :key="zone.id"
          type="button"
          class="preset-pill"
          :class="{ 'is-on': state.selectedZoneId === zone.id }"
          @click="emit('selectZone', zone.id)"
        >
          <i class="swatch-dot" :style="{ backgroundColor: zone.cssColor }" />
          <span>{{ zone.name }}</span>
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
  letter-spacing: 0.02em;
}

/* 分段互斥切换器 */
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

/* 带指示灯的开关芯片 */
.toggle-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.toggle-grid.is-two {
  grid-template-columns: repeat(2, minmax(0, 1fr));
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
  transition: background-color 0.15s ease, color 0.15s ease, border-color 0.15s ease;
}

.toggle-chip.is-full {
  width: 100%;
  justify-content: flex-start;
  padding: 6px 12px;
}

.toggle-chip:hover:not(.is-on) {
  color: var(--text-primary);
  background: var(--bg-surface-hover);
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
  flex-shrink: 0;
  border-radius: 50%;
  background: rgba(148, 163, 184, 0.38);
  transition: background-color 0.15s ease, box-shadow 0.15s ease;
}

.toggle-chip.is-on .status-dot {
  background: var(--accent);
  box-shadow: 0 0 8px rgba(56, 189, 248, 0.75);
}

/* 地点 / 五带胶囊滚动行 */
.pill-scroll {
  display: flex;
  gap: 6px;
  overflow-x: auto;
  padding-bottom: 2px;
  scrollbar-width: none;
}

.pill-scroll::-webkit-scrollbar {
  display: none;
}

.preset-pill {
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 34px;
  padding: 4px 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-primary);
  font-size: 12px;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.preset-pill:hover:not(.is-on) {
  background: var(--bg-surface-hover);
}

.preset-pill.is-on {
  border-color: rgba(245, 158, 11, 0.65);
  background: var(--accent-warm-soft);
  color: var(--accent-warm-text);
  font-weight: 600;
}

.pin-ico {
  width: 13px;
  height: 13px;
  opacity: 0.8;
}

.swatch-dot {
  display: inline-block;
  width: 8px;
  height: 8px;
  border-radius: 50%;
}

/* 播放 + 定制滑块行 */
.player-row {
  display: flex;
  align-items: center;
  gap: 11px;
}

.play-circle {
  flex-shrink: 0;
  width: 40px;
  height: 40px;
  border-radius: 50%;
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition: transform 0.12s ease, background-color 0.15s ease, border-color 0.15s ease;
}

.play-circle:active {
  transform: scale(0.94);
}

.play-circle svg {
  width: 16px;
  height: 16px;
}

.play-circle.is-playing {
  background: var(--accent-warm-soft);
  border-color: rgba(245, 158, 11, 0.65);
  color: var(--accent-warm-text);
}

.slider-col {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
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
  min-width: 5.5ch;
  text-align: right;
}

/* 二分二至轨道刻度 */
.term-ticks {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 5px;
}

.term-tick {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  padding: 5px 4px;
  border-radius: var(--radius-xs);
  border: 1px solid var(--border-subtle);
  background: var(--bg-surface);
  color: var(--text-secondary);
  white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}

.term-tick:hover:not(.is-on) {
  background: var(--bg-surface-hover);
  color: var(--text-primary);
}

.term-tick.is-on {
  border-color: rgba(245, 158, 11, 0.65);
  background: var(--accent-warm-soft);
  color: var(--accent-warm-text);
}

.term-name {
  font-size: 12px;
  font-weight: 600;
}

.term-date {
  font-size: 10px;
  opacity: 0.78;
}
</style>

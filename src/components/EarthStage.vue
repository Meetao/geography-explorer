<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, useTemplateRef, watch } from 'vue'
import {
  DAY_NIGHT_CITIES,
  formatLat,
  formatLon,
  getEastWestHemisphere,
  getLatitudeBand,
  getNorthSouthHemisphere,
  getPlaceDayNightStatus,
  type GeoCoord,
} from '@/geo/coordinates'
import { getOrbitSnapshot, type ClimateZoneId } from '@/geo/seasons'
import {
  HYPSOMETRIC_BANDS,
  getHypsometricBand,
  getRelativeHeight,
  getTerrainElevation,
  type TerrainPoint,
} from '@/geo/terrain'
import {
  EarthStageManager,
  type CameraPreset,
  type EarthSceneState,
  type RevolutionViewMode,
} from '@/three/EarthStageManager'

const { state, active = true } = defineProps<{
  state: EarthSceneState
  active?: boolean
}>()

const emit = defineEmits<{
  pickCoord: [coord: GeoCoord]
  pickZone: [zoneId: ClimateZoneId]
  pickTerrainFeature: [featureId: string]
  pickTerrainPoint: [point: TerrainPoint]
  syncUtc: [utcHours: number]
  syncYearProgress: [yearProgress: number]
  setRevolutionView: [view: RevolutionViewMode]
}>()

const hostRef = useTemplateRef<HTMLDivElement>('stageHost')
const textureState = shallowRef<'loading' | 'ready' | 'fallback'>('loading')
const contextLost = shallowRef(false)
const initError = shallowRef<string | null>(null)
const hypsoCollapsed = shallowRef(false)

let manager: EarthStageManager | null = null

const coordHud = computed(() => {
  const { lat, lon } = state.selectedCoord
  return {
    latText: formatLat(lat),
    lonText: formatLon(lon),
    ns: getNorthSouthHemisphere(lat),
    ew: getEastWestHemisphere(lon),
    band: getLatitudeBand(lat),
  }
})

const beijingStatus = computed(() =>
  getPlaceDayNightStatus(DAY_NIGHT_CITIES.beijing.lat, DAY_NIGHT_CITIES.beijing.lon, state.utcHours),
)

const newyorkStatus = computed(() =>
  getPlaceDayNightStatus(DAY_NIGHT_CITIES.newyork.lat, DAY_NIGHT_CITIES.newyork.lon, state.utcHours),
)

const orbitSnap = computed(() => getOrbitSnapshot(state.yearProgress))

const isTerrain3D = computed(
  () => state.mode === 'terrain-mountain-3d' || state.mode === 'terrain-landforms-3d',
)

const terrainCompareHud = computed(() => {
  if (state.mode !== 'terrain-mountain-3d' || !state.terrainPointA || !state.terrainPointB) {
    return null
  }
  const hA = Math.round(getTerrainElevation('mountain-parts', state.terrainPointA.x, state.terrainPointA.z))
  const hB = Math.round(getTerrainElevation('mountain-parts', state.terrainPointB.x, state.terrainPointB.z))
  return {
    hA,
    hB,
    rel: Math.round(getRelativeHeight(hA, hB)),
  }
})

const terrainPickedHud = computed(() => {
  if (!isTerrain3D.value || !state.terrainPickedPoint) return null
  const modelId = state.mode === 'terrain-mountain-3d' ? 'mountain-parts' : 'five-landforms'
  const elev = Math.round(
    getTerrainElevation(modelId, state.terrainPickedPoint.x, state.terrainPickedPoint.z),
  )
  const band = modelId === 'five-landforms' ? getHypsometricBand(elev) : null
  return { elev, band }
})

function initManager(): void {
  const el = hostRef.value
  if (!el) return
  initError.value = null
  try {
    manager?.dispose()
    manager = new EarthStageManager(el, state, {
      onPickCoord: (coord) => emit('pickCoord', coord),
      onPickZone: (zoneId) => emit('pickZone', zoneId),
      onPickTerrainFeature: (fid) => emit('pickTerrainFeature', fid),
      onPickTerrainPoint: (pt) => emit('pickTerrainPoint', pt),
      onSyncUtc: (hours) => emit('syncUtc', hours),
      onSyncYearProgress: (progress) => emit('syncYearProgress', progress),
      onTextureStateChange: (s) => {
        textureState.value = s
      },
      onContextLost: (lost) => {
        contextLost.value = lost
      },
    })
    // 新建 WebGL 上下文成功后必须清除旧实例残留的 contextLost 状态，确保错误遮罩立即消失
    contextLost.value = false
    manager.setSuspended(!active)
  } catch (err) {
    initError.value = err instanceof Error ? err.message : '三维地球初始化失败'
  }
}

onMounted(() => {
  initManager()
})

onUnmounted(() => {
  manager?.dispose()
  manager = null
})

watch(
  () => active,
  (isActive) => {
    manager?.setSuspended(!isActive)
  },
)

// 父级通过 computed 输出不可变场景快照（所有嵌套坐标均展开生成新对象），直接监听快照引用即可零遗漏同步
watch(
  () => state,
  (next) => {
    manager?.applyState(next)
  },
)

function focusOnLatLon(lat: number, lon: number, distance = 2.95): void {
  manager?.focusOnLatLon(lat, lon, distance, true)
}

function setCameraPreset(preset: CameraPreset): void {
  manager?.setCameraPreset(preset, true)
}

function resetView(): void {
  manager?.resetView()
}

function retryTexture(): void {
  manager?.loadEarthTexture()
}

defineExpose({
  focusOnLatLon,
  setCameraPreset,
  resetView,
})
</script>

<template>
  <div class="earth-stage-wrapper">
    <div ref="stageHost" class="earth-stage-host" />

    <!-- 左上角轻 HUD：把原本堆在底部的实时读数提升为精致画布铭牌 -->
    <div v-if="textureState === 'ready' || isTerrain3D" class="stage-hud-left">
      <!-- ① 经纬网低中高纬图例 -->
      <div v-if="state.mode === 'globe-lines' && state.showLatBands" class="hud-card hud-legend">
        <span class="legend-item"><i class="swatch is-low" />低纬 0°–30°</span>
        <span class="legend-item"><i class="swatch is-mid" />中纬 30°–60°</span>
        <span class="legend-item"><i class="swatch is-high" />高纬 60°–90°</span>
      </div>

      <!-- ③ 经纬网定位坐标铭牌 -->
      <div v-else-if="state.mode === 'grid-locator'" class="hud-card hud-coord">
        <div class="hud-coord-top">
          <span class="hud-place">{{ state.selectedLabel ?? '地表点选坐标' }}</span>
          <span class="hud-band">{{ coordHud.band }}</span>
        </div>
        <div class="hud-coord-nums tabular-num">
          {{ coordHud.latText }} · {{ coordHud.lonText }}
        </div>
        <div class="hud-coord-meta">
          <span>{{ coordHud.ns }}</span>
          <i class="meta-sep" />
          <span>{{ coordHud.ew }}</span>
        </div>
      </div>

      <!-- ④ 自转昼夜：北京 vs 纽约实时昼夜胶囊 -->
      <div
        v-else-if="state.mode === 'rotation-day-night' && state.showCityComparison"
        class="hud-cities"
      >
        <div class="hud-city-pill" :class="beijingStatus.isDay ? 'is-day' : 'is-night'">
          <span class="city-icon" aria-hidden="true">{{ beijingStatus.isDay ? '☀' : '☾' }}</span>
          <div class="city-info">
            <span class="city-title">北京 <small>116°E</small></span>
            <strong class="city-time tabular-num">
              {{ beijingStatus.formattedTime }} · {{ beijingStatus.periodLabel }}
            </strong>
          </div>
        </div>
        <div class="hud-city-pill" :class="newyorkStatus.isDay ? 'is-day' : 'is-night'">
          <span class="city-icon" aria-hidden="true">{{ newyorkStatus.isDay ? '☀' : '☾' }}</span>
          <div class="city-info">
            <span class="city-title">纽约 <small>74°W</small></span>
            <strong class="city-time tabular-num">
              {{ newyorkStatus.formattedTime }} · {{ newyorkStatus.periodLabel }}
            </strong>
          </div>
        </div>
      </div>

      <!-- ⑤ 公转四季：节气 + 直射点 + 季节铭牌 -->
      <div v-else-if="state.mode === 'revolution-seasons'" class="hud-card hud-orbit">
        <div class="hud-orbit-row">
          <strong class="hud-term">
            {{ orbitSnap.termShortLabel }}
          </strong>
          <span class="hud-subsolar tabular-num">直射 {{ formatLat(orbitSnap.subsolarLat, 1) }}</span>
        </div>
        <div class="hud-orbit-seasons">
          <span>北半球 <b>{{ orbitSnap.northSeason }}</b></span>
          <i class="meta-sep" />
          <span>南半球 <b>{{ orbitSnap.southSeason }}</b></span>
        </div>
      </div>

      <!-- ⑨ 3D 综合山体：甲乙相对高度或点击拾取海拔实时铭牌 -->
      <div v-else-if="state.mode === 'terrain-mountain-3d'" class="hud-card hud-terrain-pick">
        <template v-if="terrainCompareHud">
          <div class="hud-terrain-row tabular-num">
            <span>甲 <b class="is-a">{{ terrainCompareHud.hA }}m</b></span>
            <i class="meta-sep" />
            <span>乙 <b class="is-b">{{ terrainCompareHud.hB }}m</b></span>
          </div>
          <div class="hud-terrain-sub tabular-num">
            相对高度 <strong>{{ terrainCompareHud.rel }}m</strong> · 点山体改选甲乙
          </div>
        </template>
        <template v-else-if="terrainPickedHud">
          <div class="hud-terrain-row tabular-num">
            <span>地表拾取海拔</span>
            <strong>{{ terrainPickedHud.elev }}m</strong>
          </div>
          <div class="hud-terrain-sub">轻点 3D 山体或黄色标点查看部位</div>
        </template>
        <template v-else>
          <div class="hud-terrain-sub">轻点 3D 山体任意位置拾取海拔</div>
        </template>
      </div>

      <!-- ⑩ 3D 分层设色：常驻教材风格紧凑高度表（支持一键收折避免小屏遮挡） + 地表拾取海拔 -->
      <div
        v-else-if="state.mode === 'terrain-landforms-3d'"
        class="hud-card hud-hypso"
        :class="{ 'is-collapsed': hypsoCollapsed }"
      >
        <button
          type="button"
          class="hud-hypso-head"
          :aria-expanded="!hypsoCollapsed"
          @click="hypsoCollapsed = !hypsoCollapsed"
        >
          <span class="hud-hypso-title">高度表（米）</span>
          <span v-if="terrainPickedHud" class="hud-hypso-pick tabular-num">
            测点 {{ terrainPickedHud.elev }}m
          </span>
          <span class="hud-hypso-toggle">{{ hypsoCollapsed ? '展开' : '收起' }}</span>
        </button>
        <div v-if="!hypsoCollapsed" class="hud-hypso-grid">
          <div v-for="band in HYPSOMETRIC_BANDS" :key="band.label" class="hud-hypso-item">
            <i class="hud-hypso-swatch" :style="{ backgroundColor: band.color }" />
            <span class="tabular-num">{{ band.label.replace(/（.*）/, '') }}</span>
          </div>
        </div>
      </div>
    </div>

    <!-- 右上角浮动工具条：视角预设 + 复位，与底部图层开关彻底分家 -->
    <div class="stage-floating-actions">
      <div v-if="state.mode === 'rotation-day-night'" class="floating-group" role="group" aria-label="观察视角">
        <button type="button" class="group-btn" @click="setCameraPreset('day-night-side')">侧视</button>
        <button type="button" class="group-btn" @click="setCameraPreset('north-pole')">北极</button>
        <button type="button" class="group-btn" @click="setCameraPreset('south-pole')">南极</button>
      </div>

      <div v-else-if="state.mode === 'revolution-seasons'" class="floating-group" role="group" aria-label="公转视角">
        <button
          type="button"
          class="group-btn"
          :class="{ 'is-active': state.revolutionView === 'overview' }"
          @click="emit('setRevolutionView', 'overview')"
        >
          全景
        </button>
        <button
          type="button"
          class="group-btn"
          :class="{ 'is-active': state.revolutionView === 'closeup' }"
          @click="emit('setRevolutionView', 'closeup')"
        >
          特写
        </button>
      </div>

      <button type="button" class="floating-icon-btn" title="复位视角" aria-label="复位视角" @click="resetView">
        <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
          <path
            d="M3.5 9A5.5 5.5 0 1 1 5.1 12.9M3.5 13V9.5H7"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
        <span class="reset-label">复位</span>
      </button>
    </div>

    <!-- 左下角极简示意注记 -->
    <div v-if="state.mode === 'revolution-seasons'" class="schematic-badge">
      示意模型：尺寸与轨道非真实比例 · 二分二至均指北半球
    </div>
    <div v-else-if="state.mode === 'terrain-mountain-3d'" class="schematic-badge">
      海平面 0m · 垂直夸张 1.8× · 水平跨度 4km
    </div>
    <div v-else-if="state.mode === 'terrain-landforms-3d'" class="schematic-badge">
      高度表着色 · 垂直夸张 2.2×
    </div>

    <div v-if="textureState === 'loading'" class="stage-toast" role="status">
      正在加载自然地貌地球底图…
    </div>

    <div v-if="textureState === 'fallback'" class="stage-toast is-warn" role="status">
      <span>底图加载失败，已切换网格示意</span>
      <button type="button" class="toast-retry" @click="retryTexture">重试</button>
    </div>

    <div v-if="contextLost || initError" class="stage-error-overlay" role="alert">
      <p class="error-title">{{ initError ?? '三维画面上下文已中断' }}</p>
      <p class="error-sub">下方仍可阅读本图教材说明，也可点按重试恢复画面。</p>
      <button type="button" class="retry-btn" @click="initManager">重新加载画面</button>
    </div>
  </div>
</template>

<style scoped>
.earth-stage-wrapper {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg-stage);
  touch-action: none;
}

.earth-stage-host {
  width: 100%;
  height: 100%;
  touch-action: none;
}

.stage-hud-left {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 3;
  max-width: calc(100% - 140px);
  pointer-events: none;
}

.hud-card {
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  padding: 8px 11px;
  box-shadow: var(--shadow-soft);
}

.hud-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 10px;
  font-size: 11px;
  color: var(--text-primary);
}

.legend-item {
  display: inline-flex;
  align-items: center;
  gap: 5px;
}

.swatch {
  display: inline-block;
  width: 9px;
  height: 9px;
  border-radius: 3px;
}

.swatch.is-low {
  background: #f59e0b;
}

.swatch.is-mid {
  background: #22c55e;
}

.swatch.is-high {
  background: #38bdf8;
}

.hud-coord {
  display: flex;
  flex-direction: column;
  gap: 3px;
  width: 224px;
}

.hud-coord-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  white-space: nowrap;
}

.hud-place {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--accent-warm-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.hud-band {
  flex-shrink: 0;
  font-size: 10px;
  padding: 1px 6px;
  border-radius: var(--radius-pill);
  background: var(--accent-soft);
  color: var(--accent);
  white-space: nowrap;
}

.hud-coord-nums {
  font-size: 14.5px;
  font-weight: 700;
  letter-spacing: 0.01em;
  color: var(--text-primary);
  white-space: nowrap;
}

.hud-coord-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 11px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.meta-sep {
  width: 3px;
  height: 3px;
  flex-shrink: 0;
  border-radius: 50%;
  background: var(--text-muted);
}

.hud-cities {
  display: flex;
  flex-direction: column;
  gap: 6px;
  width: 214px;
}

.hud-city-pill {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border-radius: var(--radius-sm);
  background: var(--bg-hud);
  border: 1px solid var(--border-subtle);
  box-shadow: var(--shadow-soft);
}

.hud-city-pill.is-day {
  border-color: rgba(251, 191, 36, 0.42);
}

.hud-city-pill.is-day .city-icon {
  color: #fbbf24;
}

.hud-city-pill.is-night {
  border-color: rgba(96, 165, 250, 0.32);
}

.hud-city-pill.is-night .city-icon {
  color: #93c5fd;
}

.city-icon {
  width: 16px;
  text-align: center;
  flex-shrink: 0;
  font-size: 15px;
  line-height: 1;
}

.city-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 1px;
}

.city-title {
  font-size: 10.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.city-title small {
  opacity: 0.75;
}

.city-time {
  font-size: 12px;
  color: var(--text-primary);
  white-space: nowrap;
}

.hud-orbit {
  width: 224px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.hud-orbit-row {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  white-space: nowrap;
}

.hud-term {
  font-size: 13px;
  color: var(--accent-warm-text);
  white-space: nowrap;
}

.hud-subsolar {
  font-size: 11.5px;
  color: var(--accent);
  font-weight: 600;
  white-space: nowrap;
}

.hud-orbit-seasons {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 11.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.hud-orbit-seasons b {
  color: var(--text-primary);
  font-weight: 600;
}

.hud-terrain-pick {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 204px;
}

.hud-terrain-row {
  display: flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--text-primary);
  white-space: nowrap;
}

.hud-terrain-row .is-a {
  color: #fca5a5;
}

.hud-terrain-row .is-b {
  color: #93c5fd;
}

.hud-terrain-sub {
  font-size: 10.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.hud-terrain-sub strong {
  color: var(--accent-warm-text);
}

.hud-hypso {
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 5px;
  width: 196px;
  pointer-events: auto;
}

.hud-hypso.is-collapsed {
  width: auto;
}

.hud-hypso-head {
  width: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  text-align: left;
  cursor: pointer;
}

.hud-hypso-title {
  font-size: 11px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}

.hud-hypso-pick {
  font-size: 10.5px;
  font-weight: 600;
  color: var(--accent-warm-text);
  white-space: nowrap;
}

.hud-hypso-toggle {
  font-size: 10px;
  color: var(--accent);
  white-space: nowrap;
}

.hud-hypso-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 2px 6px;
}

.hud-hypso-item {
  display: flex;
  align-items: center;
  gap: 4px;
  font-size: 9.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.hud-hypso-swatch {
  width: 8px;
  height: 8px;
  flex-shrink: 0;
  border-radius: 2px;
  border: 1px solid rgba(15, 23, 42, 0.45);
}

/* 右上角浮动工具组 */
.stage-floating-actions {
  position: absolute;
  top: 12px;
  right: 12px;
  display: flex;
  align-items: center;
  gap: 6px;
  z-index: 4;
}

.floating-group {
  display: inline-flex;
  padding: 2px;
  border-radius: var(--radius-pill);
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-soft);
}

.group-btn {
  min-height: 30px;
  padding: 0 10px;
  border: 0;
  border-radius: var(--radius-pill);
  background: transparent;
  color: var(--text-secondary);
  font-size: 11.5px;
  font-weight: 600;
  transition: background-color 0.15s ease, color 0.15s ease;
}

.group-btn:hover {
  color: var(--text-primary);
}

.group-btn.is-active {
  background: var(--accent-soft);
  color: var(--accent);
}

.floating-icon-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 34px;
  padding: 0 11px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-strong);
  background: var(--bg-hud);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  box-shadow: var(--shadow-soft);
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.floating-icon-btn:hover {
  background: var(--bg-surface-hover);
  border-color: var(--accent-border);
}

.floating-icon-btn svg {
  width: 14px;
  height: 14px;
}

.schematic-badge {
  position: absolute;
  left: 12px;
  bottom: 12px;
  max-width: calc(100% - 24px);
  z-index: 2;
  padding: 4px 9px;
  border-radius: var(--radius-pill);
  background: rgba(7, 13, 25, 0.72);
  border: 1px solid var(--border-subtle);
  font-size: 10.5px;
  color: var(--text-secondary);
  pointer-events: none;
}

.stage-toast {
  position: absolute;
  left: 12px;
  top: 12px;
  z-index: 5;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 7px 12px;
  border-radius: var(--radius-pill);
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  font-size: 12px;
  color: var(--text-secondary);
  box-shadow: var(--shadow-soft);
}

.stage-toast.is-warn {
  border-color: rgba(245, 158, 11, 0.5);
  color: var(--accent-warm-text);
}

.toast-retry {
  padding: 2px 9px;
  border-radius: var(--radius-pill);
  border: 1px solid rgba(252, 211, 77, 0.55);
  background: transparent;
  color: var(--accent-warm-text);
  font-size: 11px;
}

.stage-error-overlay {
  position: absolute;
  inset: 0;
  z-index: 6;
  background: rgba(7, 13, 25, 0.94);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  padding: 24px;
  gap: 8px;
}

.error-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: #fca5a5;
}

.error-sub {
  margin: 0;
  font-size: 12.5px;
  color: var(--text-secondary);
}

.retry-btn {
  margin-top: 6px;
  min-height: 42px;
  padding: 0 18px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--accent-border);
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 13px;
  font-weight: 600;
}

@media (max-width: 480px) {
  .stage-hud-left {
    top: 52px;
    max-width: calc(100% - 24px);
  }

  .reset-label {
    display: none;
  }

  .floating-icon-btn {
    padding: 0 9px;
  }
}
</style>

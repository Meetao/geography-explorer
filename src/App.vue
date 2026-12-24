<script setup lang="ts">
import { computed, reactive, shallowRef, useTemplateRef } from 'vue'
import CampusMapStage from '@/components/CampusMapStage.vue'
import EarthControls from '@/components/EarthControls.vue'
import EarthStage from '@/components/EarthStage.vue'
import ExplanationCard from '@/components/ExplanationCard.vue'
import MapControls from '@/components/MapControls.vue'
import ScaleCompareStage from '@/components/ScaleCompareStage.vue'
import TerrainContourSvg from '@/components/TerrainContourSvg.vue'
import TerrainControls, { type TerrainDisplayMode } from '@/components/TerrainControls.vue'
import TerrainProfileStage from '@/components/TerrainProfileStage.vue'
import TopNavigation from '@/components/TopNavigation.vue'
import { useViewportDisplay } from '@/composables/useViewportDisplay'
import {
  THEMES,
  getViewMeta,
  getViewsByTheme,
  type DemoViewId,
  type ThemeId,
} from '@/config/demos'
import {
  DAY_NIGHT_CITIES,
  TEXTBOOK_PLACES,
  formatLat,
  formatLon,
  getEastWestHemisphere,
  getLonDirectionLabel,
  getNorthSouthHemisphere,
  getPlaceDayNightStatus,
  type GeoCoord,
  type PlacePreset,
} from '@/geo/coordinates'
import {
  CAMPUS_LANDMARKS,
  CAMPUS_LEGEND,
  SCALE_COMPARE_LEVELS,
  getGeographicDirection,
  getRealDistanceMeters,
  type CampusLandmark,
  type LegendCategoryId,
  type ScaleLevelId,
} from '@/geo/mapMath'
import {
  FIVE_ZONES,
  getOrbitSnapshot,
  type ClimateZoneId,
  type SolarTermPreset,
} from '@/geo/seasons'
import {
  FIVE_LANDFORMS,
  MOUNTAIN_PARTS,
  getRelativeHeight,
  getTerrainElevation,
  type LandformId,
  type MountainPartId,
  type TerrainPoint,
} from '@/geo/terrain'
import type {
  EarthMode,
  EarthSceneState,
  HemisphereMode,
  RevolutionViewMode,
} from '@/three/EarthStageManager'

const activeThemeId = shallowRef<ThemeId>('globe-grid')
const activeViewId = shallowRef<DemoViewId>('globe-lines')
/** 探索控制面板折叠态（宽屏收成右下角小胶囊，手机竖屏收起控件仅留单行要点条） */
const controlsCollapsed = shallowRef(false)

const {
  isNativeFullscreen,
  isImmersive,
  isLandscapeLocked,
  showLandscapeBtn,
  hintMessage,
  toggleFullscreen,
  toggleLandscape,
  exitImmersive,
} = useViewportDisplay()

const earthStageRef = useTemplateRef<InstanceType<typeof EarthStage>>('earthStage')

const earthState = reactive<EarthSceneState>({
  mode: 'globe-lines',
  showAxis: true,
  showGraticule: true,
  showLatBands: false,
  showContinentsOceans: true,
  showMajorCountries: false,
  hemisphereMode: 'north-south',
  comparePrimeMeridian: false,
  selectedCoord: {
    lat: TEXTBOOK_PLACES[0].lat,
    lon: TEXTBOOK_PLACES[0].lon,
  },
  selectedLabel: TEXTBOOK_PLACES[0].name,
  utcHours: 14,
  isPlaying: false,
  showRotationArrows: true,
  showCityComparison: true,
  yearProgress: 0.25,
  isOrbitPlaying: false,
  revolutionView: 'overview',
  selectedZoneId: null,
  terrainShowContours: true,
  terrainSliceElevation: null,
  terrainHighlightId: null,
})

const mapState = reactive<{
  rotationDeg: number
  zoom: number
  activeCategory: LegendCategoryId | null
  measureMode: boolean
  measureFromId: string
  measureToId: string
  measurePickStep: 'from' | 'to'
  scaleLevelId: ScaleLevelId
}>({
  rotationDeg: 0,
  zoom: 1,
  activeCategory: null,
  measureMode: true,
  measureFromId: 'gate',
  measureToId: 'library',
  measurePickStep: 'to',
  scaleLevelId: 'district',
})

const terrainState = reactive<{
  displayMode: TerrainDisplayMode
  showContours3D: boolean
  sliceEnabled: boolean
  sliceElevation: number
  highlightPartId: MountainPartId | null
  highlightLandformId: LandformId | null
  comparePointsEnabled: boolean
  pointA: TerrainPoint
  pointB: TerrainPoint
  pickStep: 'A' | 'B'
  profileA: TerrainPoint
  profileB: TerrainPoint
}>({
  displayMode: '3d',
  showContours3D: true,
  sliceEnabled: false,
  sliceElevation: 300,
  highlightPartId: 'peak',
  highlightLandformId: 'plateau',
  comparePointsEnabled: true,
  pointA: { x: 0.34, z: -0.04 },
  pointB: { x: -0.02, z: 0.44 },
  pickStep: 'B',
  profileA: { x: -0.9, z: -0.04 },
  profileB: { x: 0.9, z: -0.04 },
})

const EARTH_ONLY_MODES: ReadonlySet<DemoViewId> = new Set([
  'globe-lines',
  'hemispheres',
  'grid-locator',
  'rotation-day-night',
  'revolution-seasons',
  'five-zones',
])

const activeViews = computed(() => getViewsByTheme(activeThemeId.value))
const currentViewMeta = computed(() => getViewMeta(activeViewId.value))
/** 悬浮卡片标题栏使用的短页码徽标（完整图号在展开“详解”抽屉中展示） */
const shortPageRef = computed(() => {
  const m = currentViewMeta.value.textbookRefs.match(/P\d+(?:—\d+)?/)
  return m ? `课本 ${m[0]}` : currentViewMeta.value.textbookRefs
})
const isEarthOnlyView = computed(() => EARTH_ONLY_MODES.has(activeViewId.value))
const isMapView = computed(
  () => activeViewId.value === 'campus-map' || activeViewId.value === 'scale-compare',
)
const isTerrainView = computed(
  () =>
    activeViewId.value === 'contour-parts' ||
    activeViewId.value === 'hypsometric-landforms' ||
    activeViewId.value === 'terrain-profile',
)

/** 是否需要挂载/激活单 WebGLRenderer 画布（地球 6 视图 + 地形 ⑨⑩ 的 3D 立体态） */
const isWebGLActive = computed(() => {
  if (isEarthOnlyView.value) return true
  if (
    (activeViewId.value === 'contour-parts' || activeViewId.value === 'hypsometric-landforms') &&
    terrainState.displayMode === '3d'
  ) {
    return true
  }
  return false
})

function syncTerrainToWebGL(): void {
  if (activeViewId.value === 'contour-parts' && terrainState.displayMode === '3d') {
    earthState.mode = 'terrain-mountain-3d'
    earthState.terrainShowContours = terrainState.showContours3D
    earthState.terrainSliceElevation = terrainState.sliceEnabled
      ? terrainState.sliceElevation
      : null
    earthState.terrainHighlightId = terrainState.highlightPartId
  } else if (
    activeViewId.value === 'hypsometric-landforms' &&
    terrainState.displayMode === '3d'
  ) {
    earthState.mode = 'terrain-landforms-3d'
    earthState.terrainShowContours = true
    earthState.terrainSliceElevation = null
    earthState.terrainHighlightId = terrainState.highlightLandformId
  }
}

/** 底部默认单行展示的精炼实时洞察 */
const liveNote = computed(() => {
  if (isEarthOnlyView.value) {
    switch (earthState.mode) {
      case 'globe-lines':
        if (earthState.showLatBands) {
          return '已叠加低（0°–30°）、中（30°–60°）、高（60°–90°）纬度带。'
        }
        return '拖动旋转地球：橙线 0° 赤道，黄线 0° 本初子午线。'

      case 'hemispheres':
        if (earthState.hemisphereMode === 'north-south') {
          return '赤道以北为北半球（橙），以南为南半球（蓝）。'
        }
        return earthState.comparePrimeMeridian
          ? '红线 0°/180° 切过欧非陆地；黄线 20°W/160°E 主要经海洋。'
          : '东半球（绿）20°W 向东至 160°E；西半球（紫）160°E 向东至 20°W。'

      case 'grid-locator': {
        const { lat, lon } = earthState.selectedCoord
        const prefix = earthState.selectedLabel ? `${earthState.selectedLabel} · ` : ''
        const ns = getNorthSouthHemisphere(lat)
        const ew = getEastWestHemisphere(lon)
        const lonDir = getLonDirectionLabel(lon)
        const crossTip =
          (lonDir === '西经' && ew === '东半球') || (lonDir === '东经' && ew === '西半球')
            ? `（虽为${lonDir}但在${ew}）`
            : ''
        return `${prefix}${formatLat(lat)}，${formatLon(lon)} · ${ns}、${ew}${crossTip}`
      }

      case 'rotation-day-night': {
        const bj = getPlaceDayNightStatus(
          DAY_NIGHT_CITIES.beijing.lat,
          DAY_NIGHT_CITIES.beijing.lon,
          earthState.utcHours,
        )
        const ny = getPlaceDayNightStatus(
          DAY_NIGHT_CITIES.newyork.lat,
          DAY_NIGHT_CITIES.newyork.lon,
          earthState.utcHours,
        )
        return `北京 ${bj.formattedTime} ${bj.isDay ? '白昼' : '黑夜'} ｜ 纽约 ${ny.formattedTime} ${ny.isDay ? '白昼' : '黑夜'}`
      }

      case 'revolution-seasons': {
        const snap = getOrbitSnapshot(earthState.yearProgress)
        const termPrefix = snap.nearTermName ? snap.nearTermName.split('（')[0] : `约 ${snap.approxDate}`
        return `${termPrefix} · 直射 ${formatLat(snap.subsolarLat, 1)} · 北${snap.northSeason}南${snap.southSeason}`
      }

      case 'five-zones': {
        const zone = FIVE_ZONES.find((z) => z.id === earthState.selectedZoneId)
        if (!zone) {
          return '轻点地球或下方标签，可单独高亮热带、温带或寒带。'
        }
        return `${zone.name}（${zone.rangeLabel}）：${zone.climateFeature}。`
      }
    }
  }

  if (activeViewId.value === 'campus-map') {
    if (mapState.activeCategory) {
      const legend = CAMPUS_LEGEND.find((l) => l.id === mapState.activeCategory)
      if (legend) return `已高亮【${legend.label}】：${legend.description}`
    }
    if (mapState.measureMode) {
      const from = CAMPUS_LANDMARKS.find((l) => l.id === mapState.measureFromId) ?? CAMPUS_LANDMARKS[12]
      const to = CAMPUS_LANDMARKS.find((l) => l.id === mapState.measureToId) ?? CAMPUS_LANDMARKS[2]
      const dir = getGeographicDirection(from.center, to.center)
      const dist = Math.round(getRealDistanceMeters(from.center, to.center))
      return `${to.name}在${from.name}${dir}方 · 约 ${dist}m`
    }
    return '旋转地图观察指向标，缩放看比例尺联动，点图上建筑高亮图例。'
  }

  if (activeViewId.value === 'scale-compare') {
    const lvl =
      SCALE_COMPARE_LEVELS.find((l) => l.id === mapState.scaleLevelId) ?? SCALE_COMPARE_LEVELS[0]
    return `${lvl.title}（${lvl.scaleRankText}）：${lvl.useCaseTip}`
  }

  if (activeViewId.value === 'contour-parts') {
    if (terrainState.sliceEnabled) {
      return `水平切面 ${terrainState.sliceElevation}m：亮黄交线即该海拔等高线（东侧陡崖最密）。`
    }
    const part = MOUNTAIN_PARTS.find((p) => p.id === terrainState.highlightPartId)
    if (part) {
      const h = Math.round(getTerrainElevation('mountain-parts', part.point.x, part.point.z))
      return `${part.name}（约 ${h}m）：${part.rule}。`
    }
    const hA = Math.round(getTerrainElevation('mountain-parts', terrainState.pointA.x, terrainState.pointA.z))
    const hB = Math.round(getTerrainElevation('mountain-parts', terrainState.pointB.x, terrainState.pointB.z))
    return `甲乙相对高度约 ${Math.round(getRelativeHeight(hA, hB))}m（以海平面 0m 为海拔基准）。`
  }

  if (activeViewId.value === 'hypsometric-landforms') {
    const lf = FIVE_LANDFORMS.find((l) => l.id === terrainState.highlightLandformId)
    if (lf) {
      const h = Math.round(getTerrainElevation('five-landforms', lf.point.x, lf.point.z))
      return `${lf.name}（约 ${h}m）：${lf.rule}。`
    }
    return '切换 3D 与分层设色平面图，对照高度表判读五种陆地地形。'
  }

  if (activeViewId.value === 'terrain-profile') {
    return '拖拽红点 A / 蓝点 B 移动剖切线，观察红虚线投射出的地形剖面。'
  }

  return ''
})

/** 展开“详解”时显示的当前高亮项精准判读，避免在控件区重复堆信息卡片 */
const extraDetail = computed(() => {
  if (activeViewId.value === 'five-zones' && earthState.selectedZoneId) {
    const zone = FIVE_ZONES.find((z) => z.id === earthState.selectedZoneId)
    if (zone) {
      return `${zone.name}（${zone.rangeLabel}）｜光照：${zone.sunlightFeature}；冷热：${zone.climateFeature}。`
    }
  }
  if (activeViewId.value === 'contour-parts' && terrainState.highlightPartId) {
    const part = MOUNTAIN_PARTS.find((p) => p.id === terrainState.highlightPartId)
    if (part) return `${part.name}判读：${part.detail}`
  }
  if (activeViewId.value === 'hypsometric-landforms' && terrainState.highlightLandformId) {
    const lf = FIVE_LANDFORMS.find((l) => l.id === terrainState.highlightLandformId)
    if (lf) return `${lf.name}特征：${lf.detail}`
  }
  return ''
})

function handleSelectTheme(themeId: ThemeId): void {
  activeThemeId.value = themeId
  const targetTheme = THEMES.find((t) => t.id === themeId)
  if (!targetTheme) return
  handleSelectView(targetTheme.defaultViewId)
}

function handleSelectView(viewId: DemoViewId): void {
  activeViewId.value = viewId
  if (viewId !== 'rotation-day-night') {
    earthState.isPlaying = false
  }
  if (viewId !== 'revolution-seasons') {
    earthState.isOrbitPlaying = false
  }
  if (EARTH_ONLY_MODES.has(viewId)) {
    earthState.mode = viewId as EarthMode
  } else {
    syncTerrainToWebGL()
  }
}

function handleSetHemisphereMode(mode: HemisphereMode): void {
  earthState.hemisphereMode = mode
  if (mode === 'east-west') {
    earthStageRef.value?.focusOnLatLon(15, -20, 3.15)
  } else {
    earthStageRef.value?.focusOnLatLon(15, 25, 3.15)
  }
}

function handlePickCoord(coord: GeoCoord): void {
  earthState.selectedCoord = coord
  earthState.selectedLabel = null
}

function handleSelectPlace(place: PlacePreset): void {
  earthState.selectedCoord = { lat: place.lat, lon: place.lon }
  earthState.selectedLabel = place.name
  earthStageRef.value?.focusOnLatLon(place.lat, place.lon, 2.85)
}

function handleSetUtcHours(hours: number): void {
  earthState.isPlaying = false
  earthState.utcHours = ((hours % 24) + 24) % 24
}

function handleSyncUtc(utcHours: number): void {
  earthState.utcHours = ((utcHours % 24) + 24) % 24
}

function handleSetYearProgress(progress: number): void {
  earthState.isOrbitPlaying = false
  earthState.yearProgress = ((progress % 1) + 1) % 1
}

function handleSyncYearProgress(progress: number): void {
  earthState.yearProgress = ((progress % 1) + 1) % 1
}

function handleSelectSolarTerm(term: SolarTermPreset): void {
  earthState.isOrbitPlaying = false
  earthState.yearProgress = term.yearProgress
}

function handleSetRevolutionView(view: RevolutionViewMode): void {
  earthState.revolutionView = view
}

function handleSelectZone(zoneId: ClimateZoneId | null): void {
  earthState.selectedZoneId = zoneId
  if (zoneId) {
    const zone = FIVE_ZONES.find((z) => z.id === zoneId)
    if (zone) {
      const midLat = (zone.latMin + zone.latMax) / 2
      earthStageRef.value?.focusOnLatLon(midLat, 95, 3.2)
    }
  }
}

function handlePickCampusLandmark(landmark: CampusLandmark): void {
  if (mapState.measureMode) {
    if (mapState.measurePickStep === 'from') {
      mapState.measureFromId = landmark.id
      mapState.measurePickStep = 'to'
    } else if (landmark.id !== mapState.measureFromId) {
      mapState.measureToId = landmark.id
      mapState.measurePickStep = 'from'
    }
  } else {
    mapState.activeCategory =
      mapState.activeCategory === landmark.category ? null : landmark.category
  }
}

function handleResetCampusMap(): void {
  mapState.rotationDeg = 0
  mapState.zoom = 1
  mapState.activeCategory = null
}

function handleSetTerrainDisplayMode(mode: TerrainDisplayMode): void {
  terrainState.displayMode = mode
  syncTerrainToWebGL()
}

function handleToggleTerrainContours(): void {
  terrainState.showContours3D = !terrainState.showContours3D
  syncTerrainToWebGL()
}

function handleToggleTerrainSlice(): void {
  terrainState.sliceEnabled = !terrainState.sliceEnabled
  syncTerrainToWebGL()
}

function handleSetTerrainSliceElevation(elev: number): void {
  terrainState.sliceElevation = elev
  syncTerrainToWebGL()
}

function handleSelectMountainPart(id: MountainPartId | null): void {
  terrainState.highlightPartId = id
  syncTerrainToWebGL()
}

function handleSelectLandform(id: LandformId | null): void {
  terrainState.highlightLandformId = id
  syncTerrainToWebGL()
}

function handlePickContourPoint(pt: TerrainPoint): void {
  if (terrainState.pickStep === 'A') {
    terrainState.pointA = pt
    terrainState.pickStep = 'B'
  } else {
    terrainState.pointB = pt
    terrainState.pickStep = 'A'
  }
}
</script>

<template>
  <div class="app-shell" :class="{ 'is-immersive': isImmersive }">
    <TopNavigation
      v-show="!isImmersive"
      :themes="THEMES"
      :active-theme-id="activeThemeId"
      :views="activeViews"
      :active-view-id="activeViewId"
      :is-fullscreen="isNativeFullscreen || isImmersive"
      :is-landscape-locked="isLandscapeLocked"
      :show-landscape-btn="showLandscapeBtn"
      @select-theme="handleSelectTheme"
      @select-view="handleSelectView"
      @toggle-fullscreen="toggleFullscreen"
      @toggle-landscape="toggleLandscape"
    />

    <!-- 沉浸全画幅模式下的顶部正中退出胶囊（避开左上 HUD 与右上视角复位按钮） -->
    <button
      v-if="isImmersive"
      type="button"
      class="immersive-exit-btn"
      aria-label="退出全屏"
      @click="exitImmersive"
    >
      <svg viewBox="0 0 18 18" fill="none" aria-hidden="true">
        <path
          d="M6.8 3V6.8H3M11.2 3V6.8H15M6.8 15V11.2H3M11.2 15V11.2H15"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span>退出全屏</span>
    </button>

    <!-- 浏览器不支持代码锁横屏时的柔和轻提示 -->
    <div v-if="hintMessage" class="viewport-hint" role="status">
      {{ hintMessage }}
    </div>

    <div class="workspace" :class="{ 'is-dock-collapsed': controlsCollapsed || isImmersive }">
      <main class="stage-pane" :class="{ 'is-2d-stage': !isWebGLActive }">
        <!-- 单 WebGLRenderer 复用于全部 6 个地球视图 + 2 个 3D 立体地形视图 -->
        <EarthStage
          v-show="isWebGLActive"
          ref="earthStage"
          :state="earthState"
          :active="isWebGLActive"
          @pick-coord="handlePickCoord"
          @pick-zone="handleSelectZone"
          @sync-utc="handleSyncUtc"
          @sync-year-progress="handleSyncYearProgress"
          @set-revolution-view="handleSetRevolutionView"
        />

        <!-- 主题 3：2D SVG 地图视图 -->
        <CampusMapStage
          v-if="activeViewId === 'campus-map'"
          :rotation-deg="mapState.rotationDeg"
          :zoom="mapState.zoom"
          :active-category="mapState.activeCategory"
          :measure-mode="mapState.measureMode"
          :measure-from-id="mapState.measureFromId"
          :measure-to-id="mapState.measureToId"
          @update-zoom="(z) => (mapState.zoom = z)"
          @select-category="(c) => (mapState.activeCategory = c)"
          @pick-landmark="handlePickCampusLandmark"
          @reset-all="handleResetCampusMap"
        />

        <ScaleCompareStage
          v-else-if="activeViewId === 'scale-compare'"
          :active-level-id="mapState.scaleLevelId"
        />

        <!-- 主题 4：等高线 / 分层设色平面图与 AB 剖面图 -->
        <TerrainContourSvg
          v-else-if="activeViewId === 'contour-parts' && terrainState.displayMode === '2d'"
          model-id="mountain-parts"
          :highlight-id="terrainState.highlightPartId"
          :slice-elevation="terrainState.sliceEnabled ? terrainState.sliceElevation : null"
          :point-a="terrainState.comparePointsEnabled ? terrainState.pointA : null"
          :point-b="terrainState.comparePointsEnabled ? terrainState.pointB : null"
          :enable-point-pick="terrainState.comparePointsEnabled"
          @select-feature="(id) => handleSelectMountainPart(id as MountainPartId)"
          @pick-point="handlePickContourPoint"
        />

        <TerrainContourSvg
          v-else-if="activeViewId === 'hypsometric-landforms' && terrainState.displayMode === '2d'"
          model-id="five-landforms"
          :highlight-id="terrainState.highlightLandformId"
          @select-feature="(id) => handleSelectLandform(id as LandformId)"
        />

        <TerrainProfileStage
          v-else-if="activeViewId === 'terrain-profile'"
          :point-a="terrainState.profileA"
          :point-b="terrainState.profileB"
          @update-endpoints="
            (a, b) => {
              terrainState.profileA = a
              terrainState.profileB = b
            }
          "
        />
      </main>

      <!-- 探索控制层：手机竖屏为圆角底部可折叠托盘，桌面/宽屏为右下角悬浮精致卡片 -->
      <aside v-show="!isImmersive" class="dock-pane" :class="{ 'is-collapsed': controlsCollapsed }">
        <button
          type="button"
          class="dock-handle-bar"
          :aria-expanded="!controlsCollapsed"
          :aria-label="controlsCollapsed ? '展开控制面板' : '收起控制面板'"
          @click="controlsCollapsed = !controlsCollapsed"
        >
          <span class="mobile-grabber" aria-hidden="true" />
          <span class="dock-title-group">
            <strong class="dock-title">{{ currentViewMeta.shortTitle }}</strong>
            <span class="dock-ref">{{ shortPageRef }}</span>
          </span>
          <span class="dock-collapse-icon" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none">
              <path
                d="M4.5 6.5L8 10L11.5 6.5"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
            </svg>
          </span>
        </button>

        <div v-show="!controlsCollapsed" class="dock-controls-slot">
          <EarthControls
            v-if="isEarthOnlyView"
            :state="earthState"
            @toggle-axis="earthState.showAxis = !earthState.showAxis"
            @toggle-graticule="earthState.showGraticule = !earthState.showGraticule"
            @toggle-lat-bands="earthState.showLatBands = !earthState.showLatBands"
            @toggle-continents-oceans="earthState.showContinentsOceans = !earthState.showContinentsOceans"
            @toggle-major-countries="earthState.showMajorCountries = !earthState.showMajorCountries"
            @set-hemisphere-mode="handleSetHemisphereMode"
            @toggle-compare-prime="earthState.comparePrimeMeridian = !earthState.comparePrimeMeridian"
            @select-place="handleSelectPlace"
            @set-utc-hours="handleSetUtcHours"
            @toggle-play="earthState.isPlaying = !earthState.isPlaying"
            @toggle-rotation-arrows="earthState.showRotationArrows = !earthState.showRotationArrows"
            @toggle-city-comparison="earthState.showCityComparison = !earthState.showCityComparison"
            @set-year-progress="handleSetYearProgress"
            @select-solar-term="handleSelectSolarTerm"
            @toggle-orbit-play="earthState.isOrbitPlaying = !earthState.isOrbitPlaying"
            @select-zone="handleSelectZone"
          />

          <MapControls
            v-else-if="isMapView"
            :mode="activeViewId === 'scale-compare' ? 'scale-compare' : 'campus-map'"
            :rotation-deg="mapState.rotationDeg"
            :active-category="mapState.activeCategory"
            :measure-mode="mapState.measureMode"
            :measure-from-id="mapState.measureFromId"
            :measure-to-id="mapState.measureToId"
            :scale-level-id="mapState.scaleLevelId"
            @set-rotation="(d) => (mapState.rotationDeg = d)"
            @select-category="(c) => (mapState.activeCategory = c)"
            @toggle-measure-mode="mapState.measureMode = !mapState.measureMode"
            @set-measure-pair="
              (f, t) => {
                mapState.measureFromId = f
                mapState.measureToId = t
                mapState.measurePickStep = 'to'
              }
            "
            @select-scale-level="(id) => (mapState.scaleLevelId = id)"
          />

          <TerrainControls
            v-else-if="isTerrainView"
            :view-id="activeViewId as 'contour-parts' | 'hypsometric-landforms' | 'terrain-profile'"
            :display-mode="terrainState.displayMode"
            :show-contours="terrainState.showContours3D"
            :slice-enabled="terrainState.sliceEnabled"
            :slice-elevation="terrainState.sliceElevation"
            :highlight-part-id="terrainState.highlightPartId"
            :highlight-landform-id="terrainState.highlightLandformId"
            :compare-points-enabled="terrainState.comparePointsEnabled"
            @set-display-mode="handleSetTerrainDisplayMode"
            @toggle-contours="handleToggleTerrainContours"
            @toggle-slice="handleToggleTerrainSlice"
            @set-slice-elevation="handleSetTerrainSliceElevation"
            @select-part="handleSelectMountainPart"
            @select-landform="handleSelectLandform"
            @toggle-compare-points="terrainState.comparePointsEnabled = !terrainState.comparePointsEnabled"
            @select-profile-preset="
              (a, b) => {
                terrainState.profileA = a
                terrainState.profileB = b
              }
            "
          />
        </div>

        <ExplanationCard
          :title="currentViewMeta.title"
          :textbook-refs="currentViewMeta.textbookRefs"
          :summary="currentViewMeta.summary"
          :detail="currentViewMeta.detail"
          :live-note="liveNote"
          :extra-detail="extraDetail"
        />
      </aside>
    </div>
  </div>
</template>

<style scoped>
.app-shell {
  position: relative;
  width: 100%;
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--bg-page);
}

.immersive-exit-btn {
  position: fixed;
  top: max(10px, env(safe-area-inset-top));
  left: 50%;
  transform: translateX(-50%);
  z-index: 30;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-height: 32px;
  padding: 0 12px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-strong);
  background: var(--bg-hud);
  color: var(--text-primary);
  font-size: 12px;
  font-weight: 600;
  box-shadow: var(--shadow-soft);
  white-space: nowrap;
}

.immersive-exit-btn svg {
  width: 14px;
  height: 14px;
  color: var(--accent);
}

.viewport-hint {
  position: fixed;
  top: calc(max(10px, env(safe-area-inset-top)) + 44px);
  left: 50%;
  transform: translateX(-50%);
  z-index: 35;
  max-width: calc(100vw - 24px);
  padding: 7px 14px;
  border-radius: var(--radius-pill);
  border: 1px solid rgba(245, 158, 11, 0.5);
  background: var(--bg-hud);
  color: var(--accent-warm-text);
  font-size: 12px;
  font-weight: 500;
  box-shadow: var(--shadow-float);
  white-space: nowrap;
  pointer-events: none;
}

.workspace {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  --dock-safe-right: 0px;
}

.stage-pane {
  position: relative;
  flex: 1;
  min-height: 240px;
  min-width: 0;
}

/* 手机竖屏：圆角上拉托盘风格，画布做绝对主角 */
.dock-pane {
  flex-shrink: 0;
  z-index: 12;
  background: var(--bg-panel);
  border-top: 1px solid var(--border-strong);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  box-shadow: 0 -8px 28px rgba(2, 6, 18, 0.5), inset 0 1px 0 var(--border-highlight);
  overflow: hidden;
  margin-top: -12px;
}

.dock-handle-bar {
  width: 100%;
  padding: 6px 14px 2px;
  border: 0;
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
}

.mobile-grabber {
  width: 36px;
  height: 4px;
  border-radius: 999px;
  background: rgba(148, 163, 184, 0.34);
}

.dock-title-group,
.dock-collapse-icon {
  display: none;
}

.dock-controls-slot {
  max-height: 36vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}

/* 桌面 / 宽屏 / 手机横屏：全画幅沉浸舞台 + 右下角悬浮精致探索卡片 */
@media (min-width: 820px), (orientation: landscape) and (min-width: 600px) {
  .workspace {
    display: block;
    --dock-safe-right: 360px;
  }

  .workspace.is-dock-collapsed {
    --dock-safe-right: 0px;
  }

  .stage-pane {
    width: 100%;
    height: 100%;
  }

  .dock-pane {
    position: absolute;
    right: 16px;
    bottom: 16px;
    width: 336px;
    margin-top: 0;
    max-height: calc(100% - 76px);
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-strong);
    border-radius: var(--radius-lg);
    box-shadow: var(--shadow-float);
    transition: width 0.2s ease;
  }

  .dock-pane.is-collapsed {
    width: 284px;
  }

  .dock-handle-bar {
    flex-direction: row;
    justify-content: space-between;
    align-items: center;
    padding: 9px 12px;
    border-bottom: 1px solid var(--border-subtle);
  }

  .dock-pane.is-collapsed .dock-handle-bar {
    border-bottom: 0;
  }

  .mobile-grabber {
    display: none;
  }

  .dock-title-group {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
  }

  .dock-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-primary);
    white-space: nowrap;
  }

  .dock-ref {
    font-size: 10.5px;
    color: var(--accent);
    background: var(--accent-soft);
    padding: 1px 7px;
    border-radius: var(--radius-pill);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .dock-collapse-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    border-radius: 50%;
    background: var(--bg-surface);
    color: var(--text-secondary);
    transition: transform 0.2s ease, color 0.15s ease;
  }

  .dock-handle-bar:hover .dock-collapse-icon {
    color: var(--text-primary);
  }

  .dock-pane.is-collapsed .dock-collapse-icon {
    transform: rotate(180deg);
  }

  .dock-collapse-icon svg {
    width: 14px;
    height: 14px;
  }

  .dock-controls-slot {
    max-height: 46vh;
  }
}

/* 手机矮横屏适度收窄右侧悬浮卡至 296px，既保证 3 列单行按钮不换行，也给左侧舞台留足空间 */
@media (orientation: landscape) and (min-width: 600px) and (max-height: 500px) {
  .workspace {
    --dock-safe-right: 312px;
  }

  .dock-pane {
    right: 10px;
    bottom: 10px;
    width: 296px;
    max-height: calc(100% - 20px);
  }

  .dock-pane.is-collapsed {
    width: 248px;
  }
}
</style>

<script setup lang="ts">
import { computed, shallowRef, useTemplateRef } from 'vue'
import CampusMapStage from '@/components/CampusMapStage.vue'
import EarthControls from '@/components/EarthControls.vue'
import EarthStage from '@/components/EarthStage.vue'
import ExplanationCard from '@/components/ExplanationCard.vue'
import MapControls from '@/components/MapControls.vue'
import ScaleCompareStage from '@/components/ScaleCompareStage.vue'
import TerrainContourSvg from '@/components/TerrainContourSvg.vue'
import TerrainControls from '@/components/TerrainControls.vue'
import TerrainProfileStage from '@/components/TerrainProfileStage.vue'
import TopNavigation from '@/components/TopNavigation.vue'
import { useCampusMap } from '@/composables/useCampusMap'
import { useEarthDemo } from '@/composables/useEarthDemo'
import { useTerrainDemo } from '@/composables/useTerrainDemo'
import { useViewportDisplay } from '@/composables/useViewportDisplay'
import {
  THEMES,
  getViewMeta,
  getViewsByTheme,
  type DemoViewId,
  type ThemeId,
} from '@/config/demos'
import type { LandformId, MountainPartId } from '@/geo/terrain'
import type { EarthMode, EarthSceneState } from '@/three/EarthStageManager'

const EARTH_ONLY_MODES: ReadonlySet<DemoViewId> = new Set([
  'globe-lines',
  'hemispheres',
  'grid-locator',
  'rotation-day-night',
  'revolution-seasons',
  'five-zones',
])

const activeThemeId = shallowRef<ThemeId>('globe-grid')
const activeViewId = shallowRef<DemoViewId>('globe-lines')
/** 记录最近一次有效的 WebGL 视图模式，切到 2D 挂起态时不触发无意义的 3D 模式重切 */
const lastWebGLMode = shallowRef<EarthMode>('globe-lines')
/** 探索控制面板折叠态（宽屏收成右下角小胶囊，手机竖屏收起控件仅留单行要点条） */
const controlsCollapsed = shallowRef(false)

const earthStageRef = useTemplateRef<InstanceType<typeof EarthStage>>('earthStage')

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

const earthDemo = useEarthDemo(() => earthStageRef.value)
const { earth } = earthDemo
const campusMap = useCampusMap()
const { mapState } = campusMap
const terrainDemo = useTerrainDemo()
const { terrainState } = terrainDemo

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

/** 是否需要激活单 WebGLRenderer 画布（地球 6 视图 + 地形 ⑨⑩ 的 3D 立体态） */
const isWebGLActive = computed(() => {
  if (isEarthOnlyView.value) return true
  return (
    (activeViewId.value === 'contour-parts' || activeViewId.value === 'hypsometric-landforms') &&
    terrainState.displayMode === '3d'
  )
})

/**
 * 统一派生给单 WebGLRenderer（EarthStage）与 EarthControls 的场景状态：
 * 由当前视图、地球业务状态和地形业务状态自动计算，彻底消除手动同步函数遗漏风险。
 */
const webglSceneState = computed<EarthSceneState>(() => {
  let mode: EarthMode = lastWebGLMode.value
  if (isEarthOnlyView.value) {
    mode = activeViewId.value as EarthMode
  } else if (activeViewId.value === 'contour-parts' && terrainState.displayMode === '3d') {
    mode = 'terrain-mountain-3d'
  } else if (activeViewId.value === 'hypsometric-landforms' && terrainState.displayMode === '3d') {
    mode = 'terrain-landforms-3d'
  }

  const isMountain3D = mode === 'terrain-mountain-3d'
  const isLandforms3D = mode === 'terrain-landforms-3d'

  return {
    mode,
    showAxis: earth.showAxis,
    showGraticule: earth.showGraticule,
    showLatBands: earth.showLatBands,
    showContinentsOceans: earth.showContinentsOceans,
    showMajorCountries: earth.showMajorCountries,
    hemisphereMode: earth.hemisphereMode,
    comparePrimeMeridian: earth.comparePrimeMeridian,
    selectedCoord: { lat: earth.selectedCoord.lat, lon: earth.selectedCoord.lon },
    selectedLabel: earth.selectedLabel,
    utcHours: earth.utcHours,
    isPlaying: earth.isPlaying,
    showRotationArrows: earth.showRotationArrows,
    showCityComparison: earth.showCityComparison,
    yearProgress: earth.yearProgress,
    isOrbitPlaying: earth.isOrbitPlaying,
    revolutionView: earth.revolutionView,
    selectedZoneId: earth.selectedZoneId,
    terrainShowContours: isLandforms3D ? true : terrainState.showContours3D,
    terrainSliceElevation:
      isMountain3D && terrainState.sliceEnabled ? terrainState.sliceElevation : null,
    terrainHighlightId: isMountain3D
      ? terrainState.highlightPartId
      : isLandforms3D
        ? terrainState.highlightLandformId
        : null,
    terrainPointA:
      isMountain3D && terrainState.comparePointsEnabled
        ? { x: terrainState.pointA.x, z: terrainState.pointA.z }
        : null,
    terrainPointB:
      isMountain3D && terrainState.comparePointsEnabled
        ? { x: terrainState.pointB.x, z: terrainState.pointB.z }
        : null,
    terrainPickedPoint: isMountain3D
      ? terrainState.comparePointsEnabled
        ? null
        : terrainState.pickedPoint
          ? { x: terrainState.pickedPoint.x, z: terrainState.pickedPoint.z }
          : null
      : isLandforms3D && terrainState.pickedPoint
        ? { x: terrainState.pickedPoint.x, z: terrainState.pickedPoint.z }
        : null,
  }
})

/** 底部默认单行展示的精炼实时洞察 */
const liveNote = computed(() => {
  if (isEarthOnlyView.value) return earthDemo.getLiveNote(activeViewId.value)
  if (isMapView.value) return campusMap.getLiveNote(activeViewId.value)
  if (isTerrainView.value) return terrainDemo.getLiveNote(activeViewId.value)
  return ''
})

/** 展开“详解”时显示的当前高亮项精准判读 */
const extraDetail = computed(() => {
  if (isEarthOnlyView.value) return earthDemo.getExtraDetail(activeViewId.value)
  if (isTerrainView.value) return terrainDemo.getExtraDetail(activeViewId.value)
  return ''
})

function handleSelectTheme(themeId: ThemeId): void {
  activeThemeId.value = themeId
  const targetTheme = THEMES.find((t) => t.id === themeId)
  if (targetTheme) handleSelectView(targetTheme.defaultViewId)
}

function handleSelectView(viewId: DemoViewId): void {
  activeViewId.value = viewId
  terrainDemo.clearPickedPoint()
  earthDemo.pauseAnimationsOnViewChange(viewId)
  if (EARTH_ONLY_MODES.has(viewId)) {
    lastWebGLMode.value = viewId as EarthMode
  } else if (viewId === 'contour-parts') {
    lastWebGLMode.value = 'terrain-mountain-3d'
  } else if (viewId === 'hypsometric-landforms') {
    lastWebGLMode.value = 'terrain-landforms-3d'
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
          :state="webglSceneState"
          :active="isWebGLActive"
          @pick-coord="earthDemo.pickCoord"
          @pick-zone="earthDemo.selectZone"
          @pick-terrain-feature="(fid) => terrainDemo.pickFeature3D(activeViewId, fid)"
          @pick-terrain-point="(pt) => terrainDemo.pickPoint3D(activeViewId, pt)"
          @sync-utc="earthDemo.syncUtc"
          @sync-year-progress="earthDemo.syncYearProgress"
          @set-revolution-view="earthDemo.setRevolutionView"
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
          @pick-landmark="campusMap.pickLandmark"
          @reset-all="campusMap.resetAll"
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
          @select-feature="(id) => terrainDemo.selectMountainPart(id as MountainPartId)"
          @pick-point="terrainDemo.pickContourPoint"
        />

        <TerrainContourSvg
          v-else-if="activeViewId === 'hypsometric-landforms' && terrainState.displayMode === '2d'"
          model-id="five-landforms"
          :highlight-id="terrainState.highlightLandformId"
          @select-feature="(id) => terrainDemo.selectLandform(id as LandformId)"
        />

        <TerrainProfileStage
          v-else-if="activeViewId === 'terrain-profile'"
          :point-a="terrainState.profileA"
          :point-b="terrainState.profileB"
          @update-endpoints="terrainDemo.setProfileEndpoints"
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
            :state="webglSceneState"
            @toggle-axis="earth.showAxis = !earth.showAxis"
            @toggle-graticule="earth.showGraticule = !earth.showGraticule"
            @toggle-lat-bands="earth.showLatBands = !earth.showLatBands"
            @toggle-continents-oceans="earth.showContinentsOceans = !earth.showContinentsOceans"
            @toggle-major-countries="earth.showMajorCountries = !earth.showMajorCountries"
            @set-hemisphere-mode="earthDemo.setHemisphereMode"
            @toggle-compare-prime="earth.comparePrimeMeridian = !earth.comparePrimeMeridian"
            @select-place="earthDemo.selectPlace"
            @set-utc-hours="earthDemo.setUtcHours"
            @toggle-play="earth.isPlaying = !earth.isPlaying"
            @toggle-rotation-arrows="earth.showRotationArrows = !earth.showRotationArrows"
            @toggle-city-comparison="earth.showCityComparison = !earth.showCityComparison"
            @set-year-progress="earthDemo.setYearProgress"
            @select-solar-term="earthDemo.selectSolarTerm"
            @toggle-orbit-play="earth.isOrbitPlaying = !earth.isOrbitPlaying"
            @select-zone="earthDemo.selectZone"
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
            @set-measure-pair="campusMap.setMeasurePair"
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
            @set-display-mode="(m) => (terrainState.displayMode = m)"
            @toggle-contours="terrainState.showContours3D = !terrainState.showContours3D"
            @toggle-slice="terrainState.sliceEnabled = !terrainState.sliceEnabled"
            @set-slice-elevation="(e) => (terrainState.sliceElevation = e)"
            @select-part="terrainDemo.selectMountainPart"
            @select-landform="terrainDemo.selectLandform"
            @toggle-compare-points="terrainState.comparePointsEnabled = !terrainState.comparePointsEnabled"
            @select-profile-preset="terrainDemo.setProfileEndpoints"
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
  min-height: 180px;
  min-width: 0;
}

/* 手机竖屏：圆角上拉托盘风格，整体限高并采用纵向 flex 分配控件区与详解抽屉，防止小屏展开详解被裁切 */
.dock-pane {
  flex-shrink: 0;
  z-index: 12;
  display: flex;
  flex-direction: column;
  max-height: calc(100% - 170px);
  background: var(--bg-panel);
  border-top: 1px solid var(--border-strong);
  border-radius: var(--radius-lg) var(--radius-lg) 0 0;
  box-shadow: 0 -8px 28px rgba(2, 6, 18, 0.5), inset 0 1px 0 var(--border-highlight);
  overflow: hidden;
  margin-top: -12px;
}

.dock-handle-bar {
  flex-shrink: 0;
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
  flex: 0 1 auto;
  min-height: 0;
  max-height: 34dvh;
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

import { reactive } from 'vue'
import type { TerrainDisplayMode } from '@/components/TerrainControls.vue'
import type { DemoViewId } from '@/config/demos'
import {
  FIVE_LANDFORMS,
  MOUNTAIN_PARTS,
  getHypsometricBand,
  getRelativeHeight,
  getTerrainElevation,
  getTerrainElevationRange,
  type LandformId,
  type MountainPartId,
  type TerrainPoint,
} from '@/geo/terrain'

export interface TerrainDemoState {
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
  pickedPoint: TerrainPoint | null
  profileA: TerrainPoint
  profileB: TerrainPoint
}

/**
 * 主题四（地形与等高线：山体部位、分层设色五种地形与 AB 剖面）状态与交互逻辑。
 *
 * 3D WebGL 渲染参数由 App.vue 从本状态直接派生（computed），无需在各回调中手动调用同步函数。
 */
export function useTerrainDemo() {
  const mountainMaxElev = Math.round(getTerrainElevationRange('mountain-parts', 64).max)

  const terrainState = reactive<TerrainDemoState>({
    displayMode: '3d',
    showContours3D: true,
    sliceEnabled: false,
    sliceElevation: 300,
    highlightPartId: 'peak',
    highlightLandformId: 'plateau',
    comparePointsEnabled: true,
    pointA: { x: 0.34, z: -0.04 },
    pointB: { x: -0.02, z: 0.28 },
    pickStep: 'B',
    pickedPoint: null,
    profileA: { x: -0.9, z: -0.04 },
    profileB: { x: 0.9, z: -0.04 },
  })

  function clearPickedPoint(): void {
    terrainState.pickedPoint = null
  }

  function selectMountainPart(id: MountainPartId | null): void {
    terrainState.highlightPartId = id
    terrainState.pickedPoint = null
  }

  function selectLandform(id: LandformId | null): void {
    terrainState.highlightLandformId = id
    terrainState.pickedPoint = null
  }

  function pickContourPoint(pt: TerrainPoint): void {
    if (terrainState.pickStep === 'A') {
      terrainState.pointA = pt
      terrainState.pickStep = 'B'
    } else {
      terrainState.pointB = pt
      terrainState.pickStep = 'A'
    }
  }

  function pickFeature3D(viewId: DemoViewId, featureId: string): void {
    if (viewId === 'contour-parts') {
      selectMountainPart(featureId as MountainPartId)
    } else if (viewId === 'hypsometric-landforms') {
      selectLandform(featureId as LandformId)
    }
  }

  function pickPoint3D(viewId: DemoViewId, pt: TerrainPoint): void {
    if (viewId === 'contour-parts') {
      if (terrainState.comparePointsEnabled) {
        pickContourPoint(pt)
      } else {
        terrainState.pickedPoint = pt
        terrainState.highlightPartId = null
      }
    } else if (viewId === 'hypsometric-landforms') {
      terrainState.pickedPoint = pt
    }
  }

  function setProfileEndpoints(a: TerrainPoint, b: TerrainPoint): void {
    terrainState.profileA = a
    terrainState.profileB = b
  }

  function getLiveNote(viewId: DemoViewId): string {
    if (viewId === 'contour-parts') {
      if (terrainState.sliceEnabled) {
        if (terrainState.sliceElevation > mountainMaxElev) {
          return `当前切面 ${terrainState.sliceElevation}m 高于山峰（约 ${mountainMaxElev}m），无等高线交线。`
        }
        return `水平切面 ${terrainState.sliceElevation}m：亮黄交线即该海拔等高线（东侧陡崖最密）。`
      }
      if (
        terrainState.displayMode === '3d' &&
        !terrainState.comparePointsEnabled &&
        terrainState.pickedPoint
      ) {
        const h = Math.round(
          getTerrainElevation('mountain-parts', terrainState.pickedPoint.x, terrainState.pickedPoint.z),
        )
        return `地表拾取点海拔约 ${h}m（以海平面 0m 为海拔基准）。`
      }
      const part = MOUNTAIN_PARTS.find((p) => p.id === terrainState.highlightPartId)
      if (part) {
        const h = Math.round(getTerrainElevation('mountain-parts', part.point.x, part.point.z))
        return `${part.name}（约 ${h}m）：${part.rule}。`
      }
      if (terrainState.comparePointsEnabled) {
        const hA = Math.round(
          getTerrainElevation('mountain-parts', terrainState.pointA.x, terrainState.pointA.z),
        )
        const hB = Math.round(
          getTerrainElevation('mountain-parts', terrainState.pointB.x, terrainState.pointB.z),
        )
        return `甲乙相对高度约 ${Math.round(getRelativeHeight(hA, hB))}m（以海平面 0m 为海拔基准）。`
      }
      if (terrainState.displayMode === '3d') {
        return '轻点 3D 山体任意位置拾取海拔，或点选山体部位、开启「甲乙高差」。'
      }
      return '观察等高线疏密与弯曲形态，点选山体部位或开启「甲乙高差」测相对高度。'
    }

    if (viewId === 'hypsometric-landforms') {
      if (terrainState.displayMode === '3d' && terrainState.pickedPoint) {
        const h = Math.round(
          getTerrainElevation('five-landforms', terrainState.pickedPoint.x, terrainState.pickedPoint.z),
        )
        const band = getHypsometricBand(h)
        return `测点海拔约 ${h}m · 对应高度表 ${band.label}。`
      }
      const lf = FIVE_LANDFORMS.find((l) => l.id === terrainState.highlightLandformId)
      if (lf) {
        const h = Math.round(getTerrainElevation('five-landforms', lf.point.x, lf.point.z))
        return `${lf.name}（约 ${h}m）：${lf.rule}。`
      }
      return '切换 3D 与分层设色平面图，对照高度表判读五种陆地地形。'
    }

    if (viewId === 'terrain-profile') {
      return '拖拽红点 A / 蓝点 B 移动剖切线，观察红虚线投射出的地形剖面。'
    }

    return ''
  }

  function getExtraDetail(viewId: DemoViewId): string {
    if (viewId === 'contour-parts' && terrainState.highlightPartId) {
      const part = MOUNTAIN_PARTS.find((p) => p.id === terrainState.highlightPartId)
      if (part) return `${part.name}判读：${part.detail}`
    }
    if (viewId === 'hypsometric-landforms' && terrainState.highlightLandformId) {
      const lf = FIVE_LANDFORMS.find((l) => l.id === terrainState.highlightLandformId)
      if (lf) return `${lf.name}特征：${lf.detail}`
    }
    return ''
  }

  return {
    terrainState,
    clearPickedPoint,
    selectMountainPart,
    selectLandform,
    pickContourPoint,
    pickFeature3D,
    pickPoint3D,
    setProfileEndpoints,
    getLiveNote,
    getExtraDetail,
  }
}

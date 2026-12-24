import { reactive } from 'vue'
import type { DemoViewId } from '@/config/demos'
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

export interface CampusMapState {
  rotationDeg: number
  zoom: number
  activeCategory: LegendCategoryId | null
  measureMode: boolean
  measureFromId: string
  measureToId: string
  measurePickStep: 'from' | 'to'
  scaleLevelId: ScaleLevelId
}

/**
 * 主题三（地图的阅读：校园三要素与同图幅比例尺对比）状态与交互逻辑。
 */
export function useCampusMap() {
  const mapState = reactive<CampusMapState>({
    rotationDeg: 0,
    zoom: 1,
    activeCategory: null,
    measureMode: true,
    measureFromId: 'gate',
    measureToId: 'library',
    measurePickStep: 'to',
    scaleLevelId: 'district',
  })

  function pickLandmark(landmark: CampusLandmark): void {
    if (mapState.measureMode) {
      if (mapState.measurePickStep === 'from') {
        if (landmark.id === mapState.measureToId) return
        mapState.measureFromId = landmark.id
        mapState.measurePickStep = 'to'
      } else {
        if (landmark.id === mapState.measureFromId) return
        mapState.measureToId = landmark.id
        mapState.measurePickStep = 'from'
      }
    } else {
      mapState.activeCategory =
        mapState.activeCategory === landmark.category ? null : landmark.category
    }
  }

  function setMeasurePair(fromId: string, toId: string): void {
    if (fromId === toId) return
    mapState.measureFromId = fromId
    mapState.measureToId = toId
    mapState.measurePickStep = 'to'
  }

  function resetAll(): void {
    mapState.rotationDeg = 0
    mapState.zoom = 1
    mapState.activeCategory = null
  }

  function getLiveNote(viewId: DemoViewId): string {
    if (viewId === 'campus-map') {
      if (mapState.activeCategory) {
        const legend = CAMPUS_LEGEND.find((l) => l.id === mapState.activeCategory)
        if (legend) return `已高亮【${legend.label}】：${legend.description}`
      }
      if (mapState.measureMode) {
        const from =
          CAMPUS_LANDMARKS.find((l) => l.id === mapState.measureFromId) ?? CAMPUS_LANDMARKS[12]
        const to =
          CAMPUS_LANDMARKS.find((l) => l.id === mapState.measureToId) ?? CAMPUS_LANDMARKS[2]
        const dir = getGeographicDirection(from.center, to.center)
        if (dir === '同一点') {
          return `${from.name}起点与终点重合，请点选另一地标测距。`
        }
        const dist = Math.round(getRealDistanceMeters(from.center, to.center))
        return `${to.name}在${from.name}${dir}方 · 约 ${dist}m`
      }
      return '旋转地图观察指向标，缩放看比例尺联动，点图上建筑高亮图例。'
    }

    if (viewId === 'scale-compare') {
      const lvl =
        SCALE_COMPARE_LEVELS.find((l) => l.id === mapState.scaleLevelId) ?? SCALE_COMPARE_LEVELS[0]
      return `${lvl.title}（${lvl.scaleRankText}）：${lvl.useCaseTip}`
    }

    return ''
  }

  return {
    mapState,
    pickLandmark,
    setMeasurePair,
    resetAll,
    getLiveNote,
  }
}

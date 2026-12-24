import { reactive } from 'vue'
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
  FIVE_ZONES,
  getOrbitSnapshot,
  type ClimateZoneId,
  type SolarTermPreset,
} from '@/geo/seasons'
import type { DemoViewId } from '@/config/demos'
import type { HemisphereMode, RevolutionViewMode } from '@/three/EarthStageManager'

export interface EarthDemoState {
  showAxis: boolean
  showGraticule: boolean
  showLatBands: boolean
  showContinentsOceans: boolean
  showMajorCountries: boolean
  hemisphereMode: HemisphereMode
  comparePrimeMeridian: boolean
  selectedCoord: GeoCoord
  selectedLabel: string | null
  utcHours: number
  isPlaying: boolean
  showRotationArrows: boolean
  showCityComparison: boolean
  yearProgress: number
  isOrbitPlaying: boolean
  revolutionView: RevolutionViewMode
  selectedZoneId: ClimateZoneId | null
}

export interface EarthFocusHandler {
  focusOnLatLon: (lat: number, lon: number, distance?: number) => void
}

/**
 * 主题一（地球与经纬网）与主题二（地球的运动）状态、交互逻辑与实时教材解读。
 */
export function useEarthDemo(getFocusTarget: () => EarthFocusHandler | null) {
  const earth = reactive<EarthDemoState>({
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
  })

  function pauseAnimationsOnViewChange(viewId: DemoViewId): void {
    if (viewId !== 'rotation-day-night') earth.isPlaying = false
    if (viewId !== 'revolution-seasons') earth.isOrbitPlaying = false
  }

  function setHemisphereMode(mode: HemisphereMode): void {
    earth.hemisphereMode = mode
    getFocusTarget()?.focusOnLatLon(15, mode === 'east-west' ? -20 : 25, 3.15)
  }

  function pickCoord(coord: GeoCoord): void {
    earth.selectedCoord = coord
    earth.selectedLabel = null
  }

  function selectPlace(place: PlacePreset): void {
    earth.selectedCoord = { lat: place.lat, lon: place.lon }
    earth.selectedLabel = place.name
    getFocusTarget()?.focusOnLatLon(place.lat, place.lon, 2.85)
  }

  function setUtcHours(hours: number): void {
    earth.isPlaying = false
    earth.utcHours = ((hours % 24) + 24) % 24
  }

  function syncUtc(hours: number): void {
    earth.utcHours = ((hours % 24) + 24) % 24
  }

  function setYearProgress(progress: number): void {
    earth.isOrbitPlaying = false
    earth.yearProgress = ((progress % 1) + 1) % 1
  }

  function syncYearProgress(progress: number): void {
    earth.yearProgress = ((progress % 1) + 1) % 1
  }

  function selectSolarTerm(term: SolarTermPreset): void {
    earth.isOrbitPlaying = false
    earth.yearProgress = term.yearProgress
  }

  function setRevolutionView(view: RevolutionViewMode): void {
    earth.revolutionView = view
  }

  function selectZone(zoneId: ClimateZoneId | null): void {
    earth.selectedZoneId = zoneId
    if (zoneId) {
      const zone = FIVE_ZONES.find((z) => z.id === zoneId)
      if (zone) {
        const midLat = (zone.latMin + zone.latMax) / 2
        getFocusTarget()?.focusOnLatLon(midLat, 95, 3.2)
      }
    }
  }

  function getLiveNote(viewId: DemoViewId): string {
    switch (viewId) {
      case 'globe-lines':
        if (earth.showLatBands) {
          return '已叠加低（0°–30°）、中（30°–60°）、高（60°–90°）纬度带。'
        }
        return '拖动旋转地球：橙线 0° 赤道，黄线 0° 本初子午线。'

      case 'hemispheres':
        if (earth.hemisphereMode === 'north-south') {
          return '赤道以北为北半球（橙），以南为南半球（蓝）。'
        }
        return earth.comparePrimeMeridian
          ? '红线 0°/180° 切过欧非陆地；黄线 20°W/160°E 主要经海洋。'
          : '东半球（绿）20°W 向东至 160°E；西半球（紫）160°E 向东至 20°W。'

      case 'grid-locator': {
        const { lat, lon } = earth.selectedCoord
        const prefix = earth.selectedLabel ? `${earth.selectedLabel} · ` : ''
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
          earth.utcHours,
        )
        const ny = getPlaceDayNightStatus(
          DAY_NIGHT_CITIES.newyork.lat,
          DAY_NIGHT_CITIES.newyork.lon,
          earth.utcHours,
        )
        return `北京 ${bj.formattedTime} ${bj.isDay ? '白昼' : '黑夜'} ｜ 纽约 ${ny.formattedTime} ${ny.isDay ? '白昼' : '黑夜'}`
      }

      case 'revolution-seasons': {
        const snap = getOrbitSnapshot(earth.yearProgress)
        return `${snap.termShortLabel} · 直射 ${formatLat(snap.subsolarLat, 1)} · 北${snap.northSeason}南${snap.southSeason}`
      }

      case 'five-zones': {
        const zone = FIVE_ZONES.find((z) => z.id === earth.selectedZoneId)
        if (!zone) {
          return '轻点地球或下方标签，可单独高亮热带、温带或寒带。'
        }
        return `${zone.name}（${zone.rangeLabel}）：${zone.climateFeature}。`
      }

      default:
        return ''
    }
  }

  function getExtraDetail(viewId: DemoViewId): string {
    if (viewId === 'five-zones' && earth.selectedZoneId) {
      const zone = FIVE_ZONES.find((z) => z.id === earth.selectedZoneId)
      if (zone) {
        return `${zone.name}（${zone.rangeLabel}）｜光照：${zone.sunlightFeature}；冷热：${zone.climateFeature}。`
      }
    }
    return ''
  }

  return {
    earth,
    pauseAnimationsOnViewChange,
    setHemisphereMode,
    pickCoord,
    selectPlace,
    setUtcHours,
    syncUtc,
    setYearProgress,
    syncYearProgress,
    selectSolarTerm,
    setRevolutionView,
    selectZone,
    getLiveNote,
    getExtraDetail,
  }
}

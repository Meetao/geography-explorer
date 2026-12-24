import { describe, expect, it } from 'vitest'
import {
  FIVE_LANDFORMS,
  MIN_PROFILE_ENDPOINT_SPAN,
  MOUNTAIN_CONTOUR_INTERVAL,
  MOUNTAIN_CONTOUR_LEVELS,
  MOUNTAIN_PARTS,
  MOUNTAIN_SLICE_MAX,
  clampProfileEndpoint,
  extractContourLevels,
  findProfileContourCrossings,
  formatProfileScaleRelation,
  getHypsometricBand,
  getRelativeHeight,
  getTerrainElevation,
  getTerrainElevationRange,
  sampleTerrainProfile,
} from './terrain'

describe('地形与等高线同源引擎 Golden Cases', () => {
  it('海拔与相对高度满足 相对高度 = |H甲 - H乙|，且主峰约 580m、山谷位于正海拔陆地', () => {
    const peak = MOUNTAIN_PARTS.find((p) => p.id === 'peak')!.point
    const valley = MOUNTAIN_PARTS.find((p) => p.id === 'valley')!.point
    const hPeak = getTerrainElevation('mountain-parts', peak.x, peak.z)
    const hValley = getTerrainElevation('mountain-parts', valley.x, valley.z)
    // 主峰校准后贴近教材说明约 580m，山谷位于陆地正海拔（绝不落入海洋区）
    expect(hPeak).toBeGreaterThan(565)
    expect(hPeak).toBeLessThan(595)
    expect(hValley).toBeGreaterThan(50)
    expect(hValley).toBeLessThan(240)
    expect(getRelativeHeight(hPeak, hValley)).toBeCloseTo(Math.abs(hPeak - hValley), 6)
  })

  it('四类山体部位的几何与坡度特征符合教材 P25 图 1.36', () => {
    const peak = MOUNTAIN_PARTS.find((p) => p.id === 'peak')!.point
    const ridge = MOUNTAIN_PARTS.find((p) => p.id === 'ridge')!.point
    const valley = MOUNTAIN_PARTS.find((p) => p.id === 'valley')!.point
    const cliff = MOUNTAIN_PARTS.find((p) => p.id === 'cliff')!.point

    // 1. 山峰高于四周
    const peakH = getTerrainElevation('mountain-parts', peak.x, peak.z)
    expect(peakH).toBeGreaterThan(getTerrainElevation('mountain-parts', peak.x + 0.15, peak.z))
    expect(peakH).toBeGreaterThan(getTerrainElevation('mountain-parts', peak.x - 0.15, peak.z))
    expect(peakH).toBeGreaterThan(getTerrainElevation('mountain-parts', peak.x, peak.z + 0.15))

    // 2. 山脊高于其垂直两侧（沿垂直于西北-东南脊线方向两侧走海拔更低）
    const ridgeH = getTerrainElevation('mountain-parts', ridge.x, ridge.z)
    expect(ridgeH).toBeGreaterThan(getTerrainElevation('mountain-parts', ridge.x + 0.12, ridge.z - 0.12))
    expect(ridgeH).toBeGreaterThan(getTerrainElevation('mountain-parts', ridge.x - 0.12, ridge.z + 0.12))

    // 3. 山谷低于其东西两侧
    const valleyH = getTerrainElevation('mountain-parts', valley.x, valley.z)
    expect(valleyH).toBeLessThan(getTerrainElevation('mountain-parts', valley.x - 0.18, valley.z))
    expect(valleyH).toBeLessThan(getTerrainElevation('mountain-parts', valley.x + 0.18, valley.z))

    // 4. 陡崖处水平梯度显著大于西侧缓坡
    const cliffSlope = Math.abs(
      getTerrainElevation('mountain-parts', cliff.x + 0.05, cliff.z) -
        getTerrainElevation('mountain-parts', cliff.x - 0.05, cliff.z),
    )
    const gentleSlope = Math.abs(
      getTerrainElevation('mountain-parts', -0.45, 0.04) -
        getTerrainElevation('mountain-parts', -0.55, 0.04),
    )
    expect(cliffSlope).toBeGreaterThan(gentleSlope * 2.5)
  })

  it('五种陆地地形海拔范围符合教材 P26—27 图 1.42 定义', () => {
    const getH = (id: string) => {
      const pt = FIVE_LANDFORMS.find((l) => l.id === id)!.point
      return getTerrainElevation('five-landforms', pt.x, pt.z)
    }
    const plateauH = getH('plateau')
    const mountainH = getH('mountain')
    const basinCenterH = getH('basin')
    const plainH = getH('plain')
    const hillH = getH('hill')

    expect(plateauH).toBeGreaterThan(500)
    expect(mountainH).toBeGreaterThan(4500)
    expect(plainH).toBeGreaterThan(0)
    expect(plainH).toBeLessThan(200)
    expect(hillH).toBeGreaterThan(200)
    expect(hillH).toBeLessThan(500)

    // 盆地四周显著高于盆地中心
    const basinPt = FIVE_LANDFORMS.find((l) => l.id === 'basin')!.point
    const rimH = getTerrainElevation('five-landforms', basinPt.x, basinPt.z + 0.26)
    expect(rimH).toBeGreaterThan(basinCenterH + 600)

    // 高度表着色：平原在 0—200m 绿带，雪峰在 5000m 以上
    expect(getHypsometricBand(plainH).label).toContain('0 — 200')
    expect(getHypsometricBand(mountainH).label).toContain('5000')
  })

  it('等高线与 AB 地形剖面同源一致，最高点落在所穿最高等高线区间内', () => {
    const levels = [-100, 0, 100, 200, 300, 400, 500]
    const contours = extractContourLevels('mountain-parts', levels, 48)
    for (const c of contours) {
      expect(c.segments.length).toBeGreaterThan(0)
    }

    // 穿过东主峰的水平剖切线
    const samples = sampleTerrainProfile('mountain-parts', { x: -0.9, z: -0.04 }, { x: 0.9, z: -0.04 }, 100)
    const crossings = findProfileContourCrossings(samples, levels)
    const maxSample = Math.max(...samples.map((s) => s.elevation))
    const maxCrossed = Math.max(...crossings.map((c) => c.elevation))

    expect(maxCrossed).toBe(500)
    expect(maxSample).toBeGreaterThanOrEqual(maxCrossed)
    expect(maxSample).toBeLessThan(maxCrossed + 100)
  })

  it('综合山体陆地等高线严格满足 50m 等高距（含 50m 与 550m），高于山顶切面返回空交线', () => {
    const landLevels = MOUNTAIN_CONTOUR_LEVELS.filter((v) => v >= 0)
    expect(landLevels).toContain(50)
    expect(landLevels).toContain(550)
    for (let i = 1; i < landLevels.length; i++) {
      expect(landLevels[i] - landLevels[i - 1]).toBe(MOUNTAIN_CONTOUR_INTERVAL)
    }

    const range = getTerrainElevationRange('mountain-parts', 64)
    expect(range.max).toBeGreaterThan(565)
    expect(range.max).toBeLessThan(MOUNTAIN_SLICE_MAX)

    const extracted = extractContourLevels('mountain-parts', [50, 550, MOUNTAIN_SLICE_MAX], 64)
    expect(extracted[0].segments.length).toBeGreaterThan(0) // 50m 等高线存在
    expect(extracted[1].segments.length).toBeGreaterThan(0) // 550m 峰顶闭合圈存在
    expect(extracted[2].segments.length).toBe(0) // 600m 高于山顶，无交线
  })

  it('地形剖面端点拖动限制最小间距且垂直比例文案正确区分夸张、等比、压缩与零长度', () => {
    // 拖动至另一端点完全重合时，自动保持至少 MIN_PROFILE_ENDPOINT_SPAN 间距
    const anchor = { x: 0.2, z: -0.1 }
    const clampedSame = clampProfileEndpoint(anchor, anchor)
    expect(Math.hypot(clampedSame.x - anchor.x, clampedSame.z - anchor.z)).toBeGreaterThanOrEqual(
      MIN_PROFILE_ENDPOINT_SPAN - 0.005,
    )

    // 锚点紧贴画布角落时，依然保证分离且不越界 [-0.92, 0.92]
    const corner = { x: 0.92, z: 0.92 }
    const clampedCorner = clampProfileEndpoint({ x: 0.95, z: 0.95 }, corner)
    expect(Math.abs(clampedCorner.x)).toBeLessThanOrEqual(0.92)
    expect(Math.abs(clampedCorner.z)).toBeLessThanOrEqual(0.92)
    expect(Math.hypot(clampedCorner.x - corner.x, clampedCorner.z - corner.z)).toBeGreaterThanOrEqual(
      MIN_PROFILE_ENDPOINT_SPAN - 0.005,
    )

    // 垂直比例文案（对应 TerrainProfileStage plotW=270, plotH=118, elevSpan=800）
    const plotW = 270
    const plotH = 118
    const elevSpan = 800

    const zero = formatProfileScaleRelation(0, plotW, plotH, elevSpan)
    expect(zero.kind).toBe('zero')
    expect(zero.label).toBe('请拉开 A、B 端点')

    const exag = formatProfileScaleRelation(3600, plotW, plotH, elevSpan)
    expect(exag.kind).toBe('exaggerated')
    expect(exag.label).toBe('垂直夸张 2.0×')

    const equal = formatProfileScaleRelation(1830, plotW, plotH, elevSpan)
    expect(equal.kind).toBe('equal')
    expect(equal.label).toBe('水平与垂直等比例')

    const compMid = formatProfileScaleRelation(600, plotW, plotH, elevSpan)
    expect(compMid.kind).toBe('compressed')
    expect(compMid.label).toBe('垂直压缩 0.33×')

    const compTiny = formatProfileScaleRelation(60, plotW, plotH, elevSpan)
    expect(compTiny.kind).toBe('compressed')
    expect(compTiny.label).toBe('垂直压缩 0.033×')
    expect(compTiny.label).not.toContain('0.0×')
  })
})

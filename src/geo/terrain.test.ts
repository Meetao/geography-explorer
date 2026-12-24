import { describe, expect, it } from 'vitest'
import {
  FIVE_LANDFORMS,
  MOUNTAIN_PARTS,
  extractContourLevels,
  findProfileContourCrossings,
  getHypsometricBand,
  getRelativeHeight,
  getTerrainElevation,
  sampleTerrainProfile,
} from './terrain'

describe('地形与等高线同源引擎 Golden Cases', () => {
  it('海拔与相对高度满足 相对高度 = |H甲 - H乙|', () => {
    const hPeak = getTerrainElevation('mountain-parts', 0.34, -0.04)
    const hValley = getTerrainElevation('mountain-parts', -0.02, 0.44)
    expect(hPeak).toBeGreaterThan(500)
    expect(hValley).toBeLessThan(260)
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
})

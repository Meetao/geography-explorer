import { describe, expect, it } from 'vitest'
import {
  AXIAL_TILT_DEG,
  POLAR_CIRCLE_DEG,
  SOLAR_TERMS,
  getClimateZoneByLat,
  getOrbitSnapshot,
} from './seasons'

describe('公转四季与五带教材 Golden Cases', () => {
  it('二分二至的太阳直射点、日期口径、南北半球季节与极昼极夜准确无误', () => {
    // 春分（0.00）：直射赤道 0°，3月21日，北春南秋
    const vernal = getOrbitSnapshot(0)
    expect(vernal.subsolarLat).toBeCloseTo(0, 5)
    expect(vernal.approxDate).toBe('3月21日')
    expect(vernal.exactTermId).toBe('vernal-equinox')
    expect(vernal.isExactTerm).toBe(true)
    expect(vernal.northSeason).toBe('春季')
    expect(vernal.southSeason).toBe('秋季')

    // 夏至（0.25）：直射 23.5°N，6月22日，北极圈极昼、南极圈极夜，北夏南冬
    const summer = getOrbitSnapshot(0.25)
    expect(summer.subsolarLat).toBeCloseTo(AXIAL_TILT_DEG, 5)
    expect(summer.approxDate).toBe('6月22日')
    expect(summer.exactTermId).toBe('summer-solstice')
    expect(summer.isExactTerm).toBe(true)
    expect(summer.northSeason).toBe('夏季')
    expect(summer.southSeason).toBe('冬季')
    expect(summer.polarNote).toContain('北极圈内出现极昼')
    expect(summer.polarNote).toContain('南极圈内出现极夜')

    // 秋分（0.50）：直射赤道 0°，9月23日，北秋南春
    const autumn = getOrbitSnapshot(0.5)
    expect(autumn.subsolarLat).toBeCloseTo(0, 5)
    expect(autumn.approxDate).toBe('9月23日')
    expect(autumn.exactTermId).toBe('autumnal-equinox')
    expect(autumn.isExactTerm).toBe(true)
    expect(autumn.northSeason).toBe('秋季')
    expect(autumn.southSeason).toBe('春季')

    // 冬至（0.75）：直射 23.5°S，12月22日，南极圈极昼、北极圈极夜，北冬南夏
    const winter = getOrbitSnapshot(0.75)
    expect(winter.subsolarLat).toBeCloseTo(-AXIAL_TILT_DEG, 5)
    expect(winter.approxDate).toBe('12月22日')
    expect(winter.exactTermId).toBe('winter-solstice')
    expect(winter.isExactTerm).toBe(true)
    expect(winter.northSeason).toBe('冬季')
    expect(winter.southSeason).toBe('夏季')
    expect(winter.polarNote).toContain('南极圈内出现极昼')
    expect(winter.polarNote).toContain('北极圈内出现极夜')

    // 校验所有节气按钮的锚定日期与进度条读数完全一致
    for (const term of SOLAR_TERMS) {
      const snap = getOrbitSnapshot(term.yearProgress)
      expect(snap.approxDate).toBe(term.anchorDate)
      expect(snap.exactTermId).toBe(term.id)
    }

    // 紧邻节气的一格步长（±0.002）必须与 approxDate 一致且标记为“节气前后”，绝不出现“春分 · 3月21日 vs 3月22日”矛盾
    const boundaryCases: readonly [number, string][] = [
      [0.002, '春分前后'],
      [0.248, '夏至前后'],
      [0.252, '夏至前后'],
      [0.498, '秋分前后'],
      [0.502, '秋分前后'],
      [0.748, '冬至前后'],
      [0.752, '冬至前后'],
    ]
    for (const [progress, expectedPrefix] of boundaryCases) {
      const snap = getOrbitSnapshot(progress)
      expect(snap.isExactTerm).toBe(false)
      expect(snap.exactTermId).toBeNull()
      expect(snap.nearTermName).toContain(expectedPrefix)
      expect(snap.termShortLabel).toContain(expectedPrefix)
      expect(snap.termShortLabel).toContain(snap.approxDate)
    }
  })

  it('公转方向为自西向东（北极上空俯视逆时针：春分-Z -> 夏至-X -> 秋分+Z -> 冬至+X）', () => {
    const p0 = getOrbitSnapshot(0).orbitUnitPos
    const p1 = getOrbitSnapshot(0.25).orbitUnitPos
    const p2 = getOrbitSnapshot(0.5).orbitUnitPos
    const p3 = getOrbitSnapshot(0.75).orbitUnitPos

    expect(p0.z).toBeCloseTo(-1, 5)
    expect(p1.x).toBeCloseTo(-1, 5)
    expect(p2.z).toBeCloseTo(1, 5)
    expect(p3.x).toBeCloseTo(1, 5)
  })

  it('五带划分严格使用 23.5° 与 66.5° 边界（教材 P14 图 1.19）', () => {
    expect(getClimateZoneByLat(0).id).toBe('torrid')
    expect(getClimateZoneByLat(AXIAL_TILT_DEG).id).toBe('torrid')
    expect(getClimateZoneByLat(-AXIAL_TILT_DEG).id).toBe('torrid')

    // 北京（39.9°N）在北温带，澳大利亚中南部（33.9°S）在南温带
    expect(getClimateZoneByLat(39.9).id).toBe('north-temperate')
    expect(getClimateZoneByLat(-33.9).id).toBe('south-temperate')

    expect(getClimateZoneByLat(POLAR_CIRCLE_DEG).id).toBe('north-frigid')
    expect(getClimateZoneByLat(-POLAR_CIRCLE_DEG).id).toBe('south-frigid')
    expect(getClimateZoneByLat(80).id).toBe('north-frigid')
    expect(getClimateZoneByLat(-80).id).toBe('south-frigid')
  })
})

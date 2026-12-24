import { describe, expect, it } from 'vitest'
import {
  AXIAL_TILT_DEG,
  POLAR_CIRCLE_DEG,
  getClimateZoneByLat,
  getOrbitSnapshot,
} from './seasons'

describe('公转四季与五带教材 Golden Cases', () => {
  it('二分二至的太阳直射点、南北半球季节与极昼极夜准确无误', () => {
    // 春分（0.00）：直射赤道 0°，北春南秋
    const vernal = getOrbitSnapshot(0)
    expect(vernal.subsolarLat).toBeCloseTo(0, 5)
    expect(vernal.northSeason).toBe('春季')
    expect(vernal.southSeason).toBe('秋季')

    // 夏至（0.25）：直射 23.5°N，北极圈极昼、南极圈极夜，北夏南冬
    const summer = getOrbitSnapshot(0.25)
    expect(summer.subsolarLat).toBeCloseTo(AXIAL_TILT_DEG, 5)
    expect(summer.northSeason).toBe('夏季')
    expect(summer.southSeason).toBe('冬季')
    expect(summer.polarNote).toContain('北极圈内出现极昼')
    expect(summer.polarNote).toContain('南极圈内出现极夜')

    // 秋分（0.50）：直射赤道 0°，北秋南春
    const autumn = getOrbitSnapshot(0.5)
    expect(autumn.subsolarLat).toBeCloseTo(0, 5)
    expect(autumn.northSeason).toBe('秋季')
    expect(autumn.southSeason).toBe('春季')

    // 冬至（0.75）：直射 23.5°S，南极圈极昼、北极圈极夜，北冬南夏
    const winter = getOrbitSnapshot(0.75)
    expect(winter.subsolarLat).toBeCloseTo(-AXIAL_TILT_DEG, 5)
    expect(winter.northSeason).toBe('冬季')
    expect(winter.southSeason).toBe('夏季')
    expect(winter.polarNote).toContain('南极圈内出现极昼')
    expect(winter.polarNote).toContain('北极圈内出现极夜')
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

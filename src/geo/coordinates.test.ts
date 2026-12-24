import { describe, expect, it } from 'vitest'
import {
  DAY_NIGHT_CITIES,
  getDaylightDot,
  getEastWestHemisphere,
  getLatitudeBand,
  getLonDirectionLabel,
  getNorthSouthHemisphere,
  getPlaceDayNightStatus,
  latLonToVec3,
  vec3ToLatLon,
} from './coordinates'

describe('球面坐标与教材 Golden Cases', () => {
  it('latLonToVec3 与 vec3ToLatLon 互逆且对齐 SphereGeometry 基准轴', () => {
    // (0°, 0°) 本初子午线与赤道交点应落在 +X（对应 SphereGeometry UV u=0.5, v=0.5 几内亚湾）
    const origin = latLonToVec3(0, 0, 1)
    expect(origin.x).toBeCloseTo(1, 6)
    expect(origin.y).toBeCloseTo(0, 6)
    expect(origin.z).toBeCloseTo(0, 6)

    // 90°E 在赤道应落在 -Z，90°W 落在 +Z，确保绕 +Y 正向旋转为自西向东
    const east90 = latLonToVec3(0, 90, 1)
    expect(east90.z).toBeCloseTo(-1, 6)
    const west90 = latLonToVec3(0, -90, 1)
    expect(west90.z).toBeCloseTo(1, 6)

    // 课本典型坐标往返精度校验
    const samples = [
      { lat: 11.7, lon: 135.0 }, // 台风“梅花”
      { lat: 39, lon: 117 }, // 天津
      { lat: 31, lon: 121 }, // 上海
      { lat: 40.7, lon: -74 }, // 纽约
      { lat: -33.9, lon: 151.2 }, // 悉尼
    ]
    for (const s of samples) {
      const back = vec3ToLatLon(latLonToVec3(s.lat, s.lon, 2.5))
      expect(back.lat).toBeCloseTo(s.lat, 5)
      expect(back.lon).toBeCloseTo(s.lon, 5)
    }
  })

  it('准确区分东西经度与东西半球（20°W 与 160°E 分界）', () => {
    // Golden Case 2：10°W 属西经，但属东半球
    expect(getLonDirectionLabel(-10)).toBe('西经')
    expect(getEastWestHemisphere(-10)).toBe('东半球')

    // Golden Case 2：170°E 属东经，但属西半球
    expect(getLonDirectionLabel(170)).toBe('东经')
    expect(getEastWestHemisphere(170)).toBe('西半球')

    // 常规东半球与西半球点
    expect(getEastWestHemisphere(117)).toBe('东半球')
    expect(getEastWestHemisphere(-74)).toBe('西半球')
    expect(getEastWestHemisphere(-20)).toBe('东西半球分界线')
    expect(getEastWestHemisphere(160)).toBe('东西半球分界线')
  })

  it('准确划分南北半球与低中高纬度带', () => {
    expect(getNorthSouthHemisphere(39)).toBe('北半球')
    expect(getNorthSouthHemisphere(-33.9)).toBe('南半球')
    expect(getNorthSouthHemisphere(0)).toBe('赤道')

    expect(getLatitudeBand(11.7)).toBe('低纬度')
    expect(getLatitudeBand(39)).toBe('中纬度')
    expect(getLatitudeBand(-75)).toBe('高纬度')
  })

  it('自转昼夜模型符合教材 P13 图 1.17（北京晚上时纽约为上午白天）', () => {
    // UTC 14:00 -> 北京（116.4°E）约 21:46 晚上，纽约（74°W）约 09:04 上午
    const utcHours = 14
    const bj = getPlaceDayNightStatus(
      DAY_NIGHT_CITIES.beijing.lat,
      DAY_NIGHT_CITIES.beijing.lon,
      utcHours,
    )
    const ny = getPlaceDayNightStatus(
      DAY_NIGHT_CITIES.newyork.lat,
      DAY_NIGHT_CITIES.newyork.lon,
      utcHours,
    )

    expect(bj.isDay).toBe(false)
    expect(bj.periodLabel).toContain('晚上')
    expect(ny.isDay).toBe(true)
    expect(ny.periodLabel).toContain('上午')

    // 验证地球自西向东自转：较东的地点先迎来日出（0° 在 UTC 6:00 日出，15°E 此时已在白天）
    expect(getDaylightDot(0, 0, 6)).toBeCloseTo(0, 6)
    expect(getDaylightDot(0, 15, 6)).toBeGreaterThan(0)
    expect(getDaylightDot(0, -15, 6)).toBeLessThan(0)
  })
})

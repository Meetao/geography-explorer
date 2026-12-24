import { describe, expect, it } from 'vitest'
import {
  CONTINENT_BOUNDARIES,
  FOUR_OCEANS,
  MAJOR_COUNTRIES,
  OCEAN_BOUNDARIES,
  SEVEN_CONTINENTS,
  buildSphericalDashedSegments,
  decodeLandRings,
} from '@/geo/worldFeatures'

describe('worldFeatures — 七大洲、四大洋、自然陆地轮廓与主要国家位置', () => {
  it('包含完整七大洲与教材口径四大洋', () => {
    expect(SEVEN_CONTINENTS).toHaveLength(7)
    expect(FOUR_OCEANS.map((o) => o.name)).toEqual(['太平洋', '大西洋', '印度洋', '北冰洋'])
  })

  it('大洲与大洋标注坐标及主要国家坐标均在合法经纬度范围内且彼此无重叠', () => {
    const all = [...SEVEN_CONTINENTS, ...FOUR_OCEANS, ...MAJOR_COUNTRIES]
    for (const p of all) {
      expect(p.lat).toBeGreaterThanOrEqual(-90)
      expect(p.lat).toBeLessThanOrEqual(90)
      expect(p.lon).toBeGreaterThanOrEqual(-180)
      expect(p.lon).toBeLessThanOrEqual(180)
    }
    const isoSet = new Set(MAJOR_COUNTRIES.map((c) => c.isoA2))
    expect(isoSet.size).toBe(MAJOR_COUNTRIES.length)
    expect(isoSet.has('CN')).toBe(true)
    const asia = SEVEN_CONTINENTS.find((c) => c.id === 'asia')!
    const china = MAJOR_COUNTRIES.find((c) => c.id === 'china')!
    expect(Math.hypot(asia.lat - china.lat, asia.lon - china.lon)).toBeGreaterThan(10)

    const oceania = SEVEN_CONTINENTS.find((c) => c.id === 'oceania')!
    const australia = MAJOR_COUNTRIES.find((c) => c.id === 'australia')!
    expect(Math.hypot(oceania.lat - australia.lat, oceania.lon - australia.lon)).toBeGreaterThan(10)
  })

  it('Natural Earth 110m 纯自然陆地轮廓完整解码且消除所有日界线飞线', () => {
    const rings = decodeLandRings()
    expect(rings.length).toBeGreaterThanOrEqual(125)
    expect(rings.filter((r) => r.isAntarcticaWrap)).toHaveLength(1)

    // 确认展开后的每个环相邻点经度差都不超过 180°（杜绝跨图横线）
    for (const ring of rings) {
      for (let i = 1; i < ring.points.length; i++) {
        expect(Math.abs(ring.points[i][0] - ring.points[i - 1][0])).toBeLessThanOrEqual(180)
      }
    }
  })

  it('球面虚线插值所有顶点均精确贴合指定半径球面', () => {
    const radius = 1.012
    const verts = buildSphericalDashedSegments(
      [...CONTINENT_BOUNDARIES, ...OCEAN_BOUNDARIES],
      radius,
    )
    expect(verts.length).toBeGreaterThan(0)
    expect(verts.length % 6).toBe(0)
    for (let i = 0; i < verts.length; i += 3) {
      const r = Math.hypot(verts[i], verts[i + 1], verts[i + 2])
      expect(r).toBeCloseTo(radius, 5)
    }
  })
})

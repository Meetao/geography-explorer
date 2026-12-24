import { latLonToVec3, type Vec3 } from '@/geo/coordinates'
import landTopoRaw from '@/geo/land-110m.json'

export type ContinentId =
  | 'asia'
  | 'europe'
  | 'africa'
  | 'north-america'
  | 'south-america'
  | 'oceania'
  | 'antarctica'

export type OceanId = 'pacific' | 'atlantic' | 'indian' | 'arctic'

export interface WorldLabelPoint {
  id: string
  name: string
  lat: number
  lon: number
}

export interface ContinentMeta extends WorldLabelPoint {
  id: ContinentId
  /** 主视觉色（用于填充、轮廓与对应文字标签边框） */
  accentHex: string
  fillRgba: string
  strokeRgba: string
}

export interface OceanMeta extends WorldLabelPoint {
  id: OceanId
  accentHex: string
  tintRgba: string
}

export interface MajorCountryMeta extends WorldLabelPoint {
  /** ISO 3166-1 alpha-2 代码，用于与 world-zh.json 精确匹配 */
  isoA2: string
  accentHex: string
  fillRgba: string
}

export interface WorldBoundaryPolyline {
  id: string
  name: string
  kind: 'continent' | 'ocean'
  /** 按顺序列出的经纬度控制点 [lat, lon]，渲染时做球面大圆插值贴合球面 */
  points: readonly (readonly [number, number])[]
}

export interface DecodedLandRing {
  /** 连续展开后的 [lon, lat] 点列，相邻两点经度差恒 <= 180°（绝不产生横穿地图的飞线） */
  points: readonly (readonly [number, number])[]
  /** 是否为环绕南极的南极大陆外环（渲染时沿 lat = -90° 底边无缝闭合） */
  isAntarcticaWrap: boolean
  minLon: number
  maxLon: number
}

/** 人教版七年级上册第二章：七大洲中心标注位置与区分色系 */
export const SEVEN_CONTINENTS: readonly ContinentMeta[] = [
  {
    id: 'asia',
    name: '亚洲',
    lat: 46,
    lon: 88,
    accentHex: '#f59e0b',
    fillRgba: 'rgba(245, 158, 11, 0.58)',
    strokeRgba: 'rgba(254, 240, 138, 0.96)',
  },
  {
    id: 'europe',
    name: '欧洲',
    lat: 55,
    lon: 22,
    accentHex: '#818cf8',
    fillRgba: 'rgba(129, 140, 248, 0.62)',
    strokeRgba: 'rgba(224, 231, 255, 0.96)',
  },
  {
    id: 'africa',
    name: '非洲',
    lat: 8,
    lon: 21,
    accentHex: '#fb7185',
    fillRgba: 'rgba(251, 113, 133, 0.56)',
    strokeRgba: 'rgba(255, 228, 230, 0.96)',
  },
  {
    id: 'north-america',
    name: '北美洲',
    lat: 47,
    lon: -101,
    accentHex: '#34d399',
    fillRgba: 'rgba(52, 211, 153, 0.56)',
    strokeRgba: 'rgba(209, 250, 229, 0.96)',
  },
  {
    id: 'south-america',
    name: '南美洲',
    lat: -19,
    lon: -61,
    accentHex: '#a3e635',
    fillRgba: 'rgba(163, 230, 53, 0.55)',
    strokeRgba: 'rgba(236, 252, 203, 0.96)',
  },
  {
    id: 'oceania',
    name: '大洋洲',
    lat: -16,
    lon: 158,
    accentHex: '#fb923c',
    fillRgba: 'rgba(251, 146, 60, 0.60)',
    strokeRgba: 'rgba(255, 237, 213, 0.96)',
  },
  {
    id: 'antarctica',
    name: '南极洲',
    lat: -82,
    lon: 10,
    accentHex: '#e0f2fe',
    fillRgba: 'rgba(224, 242, 254, 0.66)',
    strokeRgba: 'rgba(255, 255, 255, 0.98)',
  },
] as const

/** 人教版七年级上册第二章：四大洋标注位置与高辨识度海域色系（拉开蓝/紫靛/翡翠青/冰白对比） */
export const FOUR_OCEANS: readonly OceanMeta[] = [
  { id: 'pacific', name: '太平洋', lat: 4, lon: -155, accentHex: '#38bdf8', tintRgba: 'rgba(14, 165, 233, 0.34)' },
  { id: 'atlantic', name: '大西洋', lat: 8, lon: -34, accentHex: '#a78bfa', tintRgba: 'rgba(139, 92, 246, 0.38)' },
  { id: 'indian', name: '印度洋', lat: -18, lon: 76, accentHex: '#2dd4bf', tintRgba: 'rgba(20, 184, 166, 0.40)' },
  { id: 'arctic', name: '北冰洋', lat: 84, lon: 155, accentHex: '#e0f2fe', tintRgba: 'rgba(224, 242, 254, 0.44)' },
] as const

/**
 * 七大洲自然地理分界区域多边形 [lon, lat]（按绘层顺序覆盖在纯自然陆地蒙版内部）：
 * 严格沿教材的乌拉尔山—乌拉尔河—里海—大高加索山—黑海—土耳其海峡、苏伊士运河、
 * 直布罗陀海峡、巴拿马运河、白令海峡与帝汶海切分，纯自然大洲归属、不含任何政治国界。
 */
export const CONTINENT_REGION_POLYGONS: readonly {
  id: ContinentId
  polygons: readonly (readonly (readonly [number, number])[])[]
}[] = [
  {
    // 亚洲作为底色覆盖全球剩余东半球陆地（含西伯利亚、中国、日本、东南亚、南亚、西亚、西奈半岛及楚科奇）
    id: 'asia',
    polygons: [
      [
        [-180, -90],
        [180, -90],
        [180, 90],
        [-180, 90],
      ],
    ],
  },
  {
    // 欧洲：西包冰岛与大不列颠，东沿乌拉尔山—乌拉尔河—里海—大高加索—黑海—土耳其海峡
    id: 'europe',
    polygons: [
      [
        [-25, 63],
        [-25, 86],
        [66, 86],
        [62.5, 68.5],
        [59.5, 62.0],
        [59.0, 55.0],
        [58.0, 51.0],
        [51.8, 47.0],
        [50.0, 42.5],
        [49.5, 40.5],
        [42.5, 43.2],
        [35.0, 42.4],
        [29.0, 41.1],
        [26.2, 40.0],
        [26.8, 35.5],
        [14.5, 35.6],
        [4.0, 36.5],
        [-5.6, 36.0],
        [-12.0, 36.0],
        [-12.0, 62.0],
      ],
    ],
  },
  {
    // 非洲：北沿直布罗陀海峡—地中海—苏伊士运河—红海—曼德海峡，东包马达加斯加
    id: 'africa',
    polygons: [
      [
        [-28, -60],
        [62, -60],
        [62, 12.2],
        [43.3, 12.6],
        [39.0, 20.0],
        [35.8, 25.5],
        [32.5, 29.9],
        [32.3, 31.3],
        [31.5, 33.5],
        [25.5, 34.5],
        [14.5, 35.6],
        [4.0, 36.5],
        [-5.6, 36.0],
        [-28, 36.0],
      ],
    ],
  },
  {
    // 北美洲：西止白令海峡 -168.9°（把楚科奇东端留给亚洲），东包格陵兰（避开冰岛），南至巴拿马运河与加勒比海
    id: 'north-america',
    polygons: [
      [
        [-168.9, 50.0],
        [-168.9, 86.0],
        [-10.0, 86.0],
        [-12.0, 68.0],
        [-25.5, 63.0],
        [-45.0, 45.0],
        [-58.0, 12.0],
        [-65.0, 13.5],
        [-75.5, 11.5],
        [-78.2, 8.8],
        [-79.5, 8.9],
        [-80.2, 8.2],
        [-120.0, 5.0],
        [-168.9, 15.0],
      ],
    ],
  },
  {
    // 南美洲：巴拿马运河与加勒比海南缘以南至德雷克海峡（-60°）
    id: 'south-america',
    polygons: [
      [
        [-96.0, -60.0],
        [-28.0, -60.0],
        [-28.0, 12.0],
        [-58.0, 12.0],
        [-65.0, 13.5],
        [-75.5, 11.5],
        [-78.2, 8.8],
        [-79.5, 8.9],
        [-80.2, 8.2],
        [-96.0, 5.0],
      ],
    ],
  },
  {
    // 大洋洲：澳大利亚、新几内亚、新西兰及太平洋南/中西部岛群（避开马来群岛主体）
    id: 'oceania',
    polygons: [
      [
        [108.0, -60.0],
        [180.0, -60.0],
        [180.0, 18.0],
        [130.0, 18.0],
        [129.5, 2.5],
        [131.5, -4.5],
        [127.5, -10.5],
        [108.0, -11.5],
      ],
      [
        [-180.0, -60.0],
        [-122.0, -60.0],
        [-122.0, 15.0],
        [-180.0, 15.0],
      ],
    ],
  },
  {
    // 南极洲：60°S 以南全部陆地与冰架
    id: 'antarctica',
    polygons: [
      [
        [-180, -90],
        [180, -90],
        [180, -60],
        [-180, -60],
      ],
    ],
  },
] as const

/** 四大洋海域轻着色多边形 [lon, lat]（按 20°E / 147°E / 67.3°W / 66.2°N 自然分界） */
export const OCEAN_REGION_POLYGONS: readonly {
  id: OceanId
  polygons: readonly (readonly (readonly [number, number])[])[]
}[] = [
  {
    // 太平洋作为广域海洋底色
    id: 'pacific',
    polygons: [
      [
        [-180, -90],
        [180, -90],
        [180, 90],
        [-180, 90],
      ],
    ],
  },
  {
    // 大西洋：美洲以东、欧非以西（南至南极洲，东至 20°E 好望角，西至 67.3°W 合恩角）
    id: 'atlantic',
    polygons: [
      [
        [-67.3, -90],
        [20.0, -90],
        [20.0, 36.0],
        [36.0, 36.0],
        [36.0, 44.0],
        [12.0, 66.2],
        [-75.0, 66.2],
        [-98.0, 30.0],
        [-80.0, 9.0],
        [-67.3, -55.0],
      ],
    ],
  },
  {
    // 印度洋：20°E 好望角以东至 147°E 塔斯马尼亚，北至亚洲南缘
    id: 'indian',
    polygons: [
      [
        [20.0, -90],
        [147.0, -90],
        [147.0, -40.0],
        [128.0, -10.0],
        [105.0, 8.0],
        [100.0, 30.0],
        [32.0, 32.0],
        [20.0, 10.0],
      ],
    ],
  },
  {
    // 北冰洋：北极圈以北海域
    id: 'arctic',
    polygons: [
      [
        [-180, 66.2],
        [180, 66.2],
        [180, 90],
        [-180, 90],
      ],
    ],
  },
] as const

/** 大洲经典自然分界线（人教版七年级上册 P35 图 2.7 考点） */
export const CONTINENT_BOUNDARIES: readonly WorldBoundaryPolyline[] = [
  {
    id: 'asia-europe',
    name: '亚欧分界（乌拉尔山—里海—大高加索山—土耳其海峡）',
    kind: 'continent',
    points: [
      [68.5, 62.5],
      [62.0, 59.5],
      [55.0, 59.0],
      [51.0, 58.0],
      [47.0, 51.8],
      [42.5, 50.0],
      [40.5, 49.5],
      [43.2, 42.5],
      [42.4, 35.0],
      [41.1, 29.0],
      [40.0, 26.2],
    ],
  },
  {
    id: 'asia-africa',
    name: '亚非分界（苏伊士运河—红海）',
    kind: 'continent',
    points: [
      [31.3, 32.3],
      [29.9, 32.5],
      [25.5, 35.8],
      [20.0, 39.0],
      [12.6, 43.3],
    ],
  },
  {
    id: 'europe-africa',
    name: '欧非分界（直布罗陀海峡—地中海）',
    kind: 'continent',
    points: [
      [36.0, -5.6],
      [36.5, 4.0],
      [35.6, 14.5],
      [34.5, 25.5],
      [33.5, 31.5],
    ],
  },
  {
    id: 'americas',
    name: '南北美洲分界（巴拿马运河）',
    kind: 'continent',
    points: [
      [11.2, -80.4],
      [9.4, -79.9],
      [8.9, -79.5],
      [7.2, -78.8],
    ],
  },
  {
    id: 'asia-north-america',
    name: '亚北美分界（白令海峡）',
    kind: 'continent',
    points: [
      [69.5, -169.0],
      [65.7, -168.9],
      [62.0, -170.5],
    ],
  },
  {
    id: 'south-america-antarctica',
    name: '南美与南极洲分界（德雷克海峡）',
    kind: 'continent',
    points: [
      [-58.5, -72.0],
      [-59.2, -65.0],
      [-58.5, -58.0],
    ],
  },
  {
    id: 'asia-oceania',
    name: '亚洲与大洋洲海域分界示意',
    kind: 'continent',
    points: [
      [2.5, 129.5],
      [-4.5, 131.5],
      [-10.5, 127.5],
    ],
  },
] as const

/** 四大洋自然分界经线/海峡示意（淡青虚线，辅助判读海域归属） */
export const OCEAN_BOUNDARIES: readonly WorldBoundaryPolyline[] = [
  {
    id: 'atlantic-indian',
    name: '大西洋与印度洋分界（20°E 厄加勒斯角南延）',
    kind: 'ocean',
    points: [
      [-34.8, 20.0],
      [-52.0, 20.0],
      [-70.0, 20.0],
    ],
  },
  {
    id: 'indian-pacific',
    name: '印度洋与太平洋分界（147°E 塔斯马尼亚南延）',
    kind: 'ocean',
    points: [
      [-43.6, 147.0],
      [-56.0, 147.0],
      [-67.0, 147.0],
    ],
  },
  {
    id: 'pacific-atlantic',
    name: '太平洋与大西洋分界（67.3°W 合恩角南延）',
    kind: 'ocean',
    points: [
      [-55.9, -67.3],
      [-60.5, -67.3],
      [-64.5, -67.3],
    ],
  },
  {
    id: 'arctic-atlantic',
    name: '北冰洋与大西洋海域分界示意',
    kind: 'ocean',
    points: [
      [66.2, -25.0],
      [66.2, -8.0],
      [66.2, 12.0],
    ],
  },
] as const

/** 课本高频主要国家位置与区分色系（邻国配色错开，配合合规世界国界 GeoJSON 渲染轮廓与填充） */
export const MAJOR_COUNTRIES: readonly MajorCountryMeta[] = [
  { id: 'china', isoA2: 'CN', name: '中国', lat: 34.0, lon: 104.0, accentHex: '#fb7185', fillRgba: 'rgba(244, 63, 94, 0.50)' },
  { id: 'russia', isoA2: 'RU', name: '俄罗斯', lat: 62.0, lon: 96.0, accentHex: '#38bdf8', fillRgba: 'rgba(56, 189, 248, 0.42)' },
  { id: 'india', isoA2: 'IN', name: '印度', lat: 22.0, lon: 79.0, accentHex: '#fbbf24', fillRgba: 'rgba(245, 158, 11, 0.48)' },
  { id: 'japan', isoA2: 'JP', name: '日本', lat: 36.5, lon: 139.0, accentHex: '#f472b6', fillRgba: 'rgba(244, 114, 182, 0.55)' },
  { id: 'indonesia', isoA2: 'ID', name: '印度尼西亚', lat: -2.0, lon: 114.0, accentHex: '#4ade80', fillRgba: 'rgba(34, 197, 94, 0.48)' },
  { id: 'saudi-arabia', isoA2: 'SA', name: '沙特阿拉伯', lat: 24.0, lon: 45.0, accentHex: '#eab308', fillRgba: 'rgba(234, 179, 8, 0.46)' },
  { id: 'uk', isoA2: 'GB', name: '英国', lat: 54.0, lon: -2.0, accentHex: '#c084fc', fillRgba: 'rgba(168, 85, 247, 0.52)' },
  { id: 'france', isoA2: 'FR', name: '法国', lat: 46.5, lon: 2.5, accentHex: '#60a5fa', fillRgba: 'rgba(59, 130, 246, 0.50)' },
  { id: 'germany', isoA2: 'DE', name: '德国', lat: 51.0, lon: 10.5, accentHex: '#fb923c', fillRgba: 'rgba(249, 115, 22, 0.50)' },
  { id: 'egypt', isoA2: 'EG', name: '埃及', lat: 26.5, lon: 30.0, accentHex: '#facc15', fillRgba: 'rgba(250, 204, 21, 0.48)' },
  { id: 'nigeria', isoA2: 'NG', name: '尼日利亚', lat: 9.5, lon: 8.0, accentHex: '#34d399', fillRgba: 'rgba(16, 185, 129, 0.48)' },
  { id: 'south-africa', isoA2: 'ZA', name: '南非', lat: -29.0, lon: 24.5, accentHex: '#f472b6', fillRgba: 'rgba(236, 72, 153, 0.48)' },
  { id: 'canada', isoA2: 'CA', name: '加拿大', lat: 58.0, lon: -107.0, accentHex: '#fb7185', fillRgba: 'rgba(244, 63, 94, 0.44)' },
  { id: 'usa', isoA2: 'US', name: '美国', lat: 38.5, lon: -98.0, accentHex: '#38bdf8', fillRgba: 'rgba(14, 165, 233, 0.46)' },
  { id: 'mexico', isoA2: 'MX', name: '墨西哥', lat: 23.0, lon: -102.0, accentHex: '#4ade80', fillRgba: 'rgba(34, 197, 94, 0.48)' },
  { id: 'brazil', isoA2: 'BR', name: '巴西', lat: -10.5, lon: -51.5, accentHex: '#a3e635', fillRgba: 'rgba(132, 204, 22, 0.46)' },
  { id: 'argentina', isoA2: 'AR', name: '阿根廷', lat: -36.0, lon: -65.0, accentHex: '#22d3ee', fillRgba: 'rgba(6, 182, 212, 0.46)' },
  { id: 'australia', isoA2: 'AU', name: '澳大利亚', lat: -25.5, lon: 133.5, accentHex: '#fb923c', fillRgba: 'rgba(249, 115, 22, 0.48)' },
  { id: 'new-zealand', isoA2: 'NZ', name: '新西兰', lat: -42.0, lon: 173.0, accentHex: '#2dd4bf', fillRgba: 'rgba(20, 184, 166, 0.55)' },
] as const

interface RawLandTopo {
  transform: { scale: [number, number]; translate: [number, number] }
  arcs: number[][][]
  objects: {
    land: {
      geometries: { type: string; arcs: number[][][] }[]
    }
  }
}

let cachedLandRings: DecodedLandRing[] | null = null

/**
 * 零依赖解码 Natural Earth 110m 纯自然陆地 TopoJSON，并对跨 ±180° 日界线的环做经度连续展开，
 * 确保在等距圆柱投影 Canvas 上零飞线、南极大陆无缝闭合到 90°S。
 */
export function decodeLandRings(): readonly DecodedLandRing[] {
  if (cachedLandRings) return cachedLandRings

  const topo = landTopoRaw as unknown as RawLandTopo
  const [sx, sy] = topo.transform.scale
  const [tx, ty] = topo.transform.translate

  const decodedArcs: [number, number][][] = topo.arcs.map((arc) => {
    let x = 0
    let y = 0
    return arc.map(([dx, dy]) => {
      x += dx
      y += dy
      return [tx + x * sx, ty + y * sy]
    })
  })

  const rings: DecodedLandRing[] = []
  const multiPoly = topo.objects.land.geometries[0]

  for (const poly of multiPoly.arcs) {
    for (const ringArcIds of poly) {
      const rawPts: [number, number][] = []
      for (const arcId of ringArcIds) {
        const arc = arcId >= 0 ? decodedArcs[arcId] : [...decodedArcs[~arcId]].reverse()
        for (let i = rawPts.length > 0 ? 1 : 0; i < arc.length; i++) {
          rawPts.push(arc[i])
        }
      }
      if (rawPts.length < 3) continue

      // 对南极洲环特殊判定：所有点纬度 < -60° 且跨经度超过 300°
      let maxLat = -90
      for (const p of rawPts) {
        if (p[1] > maxLat) maxLat = p[1]
      }

      if (maxLat < -60 && rawPts.length > 100) {
        // 南极洲主海岸线：去掉最后回绕到 -180° 的闭合跳点，按原经度顺序展开后沿南极点闭合
        const openPts = rawPts.slice(0, rawPts.length - 1)
        let minLon = Infinity
        let maxLon = -Infinity
        for (const p of openPts) {
          if (p[0] < minLon) minLon = p[0]
          if (p[0] > maxLon) maxLon = p[0]
        }
        rings.push({
          points: openPts,
          isAntarcticaWrap: true,
          minLon,
          maxLon,
        })
        continue
      }

      // 其余陆地与跨 ±180° 环：做经度连续展开（相邻两点跳变 > 180° 时补偿 ±360°）
      const unwrapped: [number, number][] = [[rawPts[0][0], rawPts[0][1]]]
      let offset = 0
      let minLon = rawPts[0][0]
      let maxLon = rawPts[0][0]

      for (let i = 1; i < rawPts.length; i++) {
        const prevRawLon = rawPts[i - 1][0]
        const currRawLon = rawPts[i][0]
        const delta = currRawLon - prevRawLon
        if (delta > 180) offset -= 360
        else if (delta < -180) offset += 360
        const lon = currRawLon + offset
        const lat = rawPts[i][1]
        if (lon < minLon) minLon = lon
        if (lon > maxLon) maxLon = lon
        unwrapped.push([lon, lat])
      }

      rings.push({
        points: unwrapped,
        isAntarcticaWrap: false,
        minLon,
        maxLon,
      })
    }
  }

  cachedLandRings = rings
  return rings
}

/**
 * 将经纬度折线按球面大圆（归一化线性插值）切分为虚线段顶点的平面浮点数组，
 * 可一次性合批交给单个 THREE.LineSegments 渲染，减少 WebGL draw call。
 */
export function buildSphericalDashedSegments(
  polylines: readonly WorldBoundaryPolyline[],
  radius: number,
  stepDeg = 2.2,
): number[] {
  const vertices: number[] = []
  for (const poly of polylines) {
    for (let i = 0; i < poly.points.length - 1; i++) {
      const [lat1, lon1] = poly.points[i]
      const [lat2, lon2] = poly.points[i + 1]
      const p1 = latLonToVec3(lat1, lon1, 1)
      const p2 = latLonToVec3(lat2, lon2, 1)
      const dot = Math.max(-1, Math.min(1, p1.x * p2.x + p1.y * p2.y + p1.z * p2.z))
      const angleDeg = (Math.acos(dot) * 180) / Math.PI
      const subSteps = Math.max(2, Math.ceil(angleDeg / stepDeg))

      for (let s = 0; s < subSteps; s++) {
        // 交替留白形成均匀的球面虚线（每 2 段画 1 段）
        if (s % 2 === 1) continue
        const a = slerpUnit(p1, p2, s / subSteps, radius)
        const b = slerpUnit(p1, p2, (s + 1) / subSteps, radius)
        vertices.push(a.x, a.y, a.z, b.x, b.y, b.z)
      }
    }
  }
  return vertices
}

function slerpUnit(p1: Vec3, p2: Vec3, t: number, radius: number): Vec3 {
  const x = p1.x + (p2.x - p1.x) * t
  const y = p1.y + (p2.y - p1.y) * t
  const z = p1.z + (p2.z - p1.z) * t
  const len = Math.hypot(x, y, z) || 1
  return { x: (x / len) * radius, y: (y / len) * radius, z: (z / len) * radius }
}

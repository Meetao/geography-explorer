/**
 * 程序化地形高度场、Marching Squares 等高线提取与地形剖面采样引擎。
 *
 * 唯一数据源约定（ADR 0002）：
 * - 立体 3D 地形网格、2D 等高线、分层设色着色与 AB 线地形剖面均读取同一个 getElevation(x, z)，
 *   保证同一坐标 (x, z) ∈ [-1, 1]² 在所有表现形式下的海拔读数 100% 一致。
 * - 坐标方向：x ∈ [-1, 1] 从西到东，z ∈ [-1, 1] 从北到南（与平面地图 +x 东、+y 南一致）。
 */

export type TerrainModelId = 'mountain-parts' | 'five-landforms'

export interface TerrainPoint {
  /** 归一化平面坐标 [-1, 1]，-1 西 -> +1 东 */
  x: number
  /** 归一化平面坐标 [-1, 1]，-1 北 -> +1 南 */
  z: number
}

export interface ContourSegment {
  x1: number
  z1: number
  x2: number
  z2: number
}

export interface ContourLevel {
  elevation: number
  isBathymetry: boolean
  segments: ContourSegment[]
}

export interface ProfileSample {
  /** 沿 AB 线的进度 [0, 1] */
  t: number
  /** 沿 AB 线的实地水平距离（米） */
  distanceMeters: number
  x: number
  z: number
  elevation: number
}

export interface ProfileCrossing {
  t: number
  distanceMeters: number
  elevation: number
}

export type MountainPartId = 'peak' | 'ridge' | 'valley' | 'cliff'

export interface MountainPartMeta {
  id: MountainPartId
  name: string
  point: TerrainPoint
  rule: string
  detail: string
}

export type LandformId = 'plateau' | 'mountain' | 'basin' | 'plain' | 'hill'

export interface LandformMeta {
  id: LandformId
  name: string
  point: TerrainPoint
  rule: string
  detail: string
}

export interface HypsometricBand {
  min: number
  max: number
  label: string
  color: string
  rgb: [number, number, number]
}

/** 模型水平物理跨度（米），用于计算垂直夸张倍数与剖面水平距离 */
export const TERRAIN_SPAN_METERS: Record<TerrainModelId, number> = {
  'mountain-parts': 4000, // 4 km × 4 km，海拔 -200m ~ 580m
  'five-landforms': 40000, // 40 km × 40 km，海拔 -600m ~ 5200m
}

/** 教材 P27 图 1.42 风格高度表（单位：米） */
export const HYPSOMETRIC_BANDS: readonly HypsometricBand[] = [
  { min: 5000, max: 9000, label: '5000 以上（雪被）', color: '#f1f5f9', rgb: [241, 245, 249] },
  { min: 3000, max: 5000, label: '3000 — 5000', color: '#c46b3b', rgb: [196, 107, 59] },
  { min: 2000, max: 3000, label: '2000 — 3000', color: '#df8c4e', rgb: [223, 140, 78] },
  { min: 1000, max: 2000, label: '1000 — 2000', color: '#f0b673', rgb: [240, 182, 115] },
  { min: 500, max: 1000, label: '500 — 1000', color: '#f4d998', rgb: [244, 217, 152] },
  { min: 200, max: 500, label: '200 — 500', color: '#d7e39c', rgb: [215, 227, 156] },
  { min: 0, max: 200, label: '0 — 200', color: '#7fc26d', rgb: [127, 194, 109] },
  { min: -200, max: 0, label: '-200 — 0（浅海）', color: '#7cc6f2', rgb: [124, 198, 242] },
  { min: -2000, max: -200, label: '-200 以下（海洋）', color: '#3b95d6', rgb: [59, 149, 214] },
] as const

/** 视图 ⑨ 综合山体（教材 P25 图 1.36）的四类山体部位 */
export const MOUNTAIN_PARTS: readonly MountainPartMeta[] = [
  {
    id: 'peak',
    name: '山峰',
    point: { x: 0.34, z: -0.04 },
    rule: '等高线闭合，数值从中间向四周逐渐降低',
    detail: '东侧主峰海拔约 580 米，西侧另有一座约 450 米的次峰，两峰顶端等高线均呈闭合环状且内高外低。',
  },
  {
    id: 'ridge',
    name: '山脊',
    point: { x: -0.58, z: -0.34 },
    rule: '等高线的弯曲部分向低处凸出',
    detail: '从西侧山峰向西北延伸的山梁地带，沿山脊连线地势高于两侧，等高线朝低海拔方向突出。',
  },
  {
    id: 'valley',
    name: '山谷',
    point: { x: -0.02, z: 0.44 },
    rule: '等高线的弯曲部分向高处凸出',
    detail: '两峰南侧之间向下切入的凹槽，两侧高中间低，水流容易在此汇集成小溪，等高线朝高海拔方向弯曲。',
  },
  {
    id: 'cliff',
    name: '陡崖',
    point: { x: 0.56, z: -0.04 },
    rule: '多条等高线高度密集甚至重叠',
    detail: '东主峰东侧坡面突然陡落，短水平距离内海拔骤降 200 多米，等高线紧紧挤在一起（西侧缓坡则稀疏）。',
  },
] as const

/** 视图 ⑩ 五种陆地地形（教材 P26—27 图 1.42） */
export const FIVE_LANDFORMS: readonly LandformMeta[] = [
  {
    id: 'plateau',
    name: '高原',
    point: { x: -0.56, z: -0.52 },
    rule: '海拔在 500 米以上，面积较大，外围较陡、内部起伏和缓',
    detail: '模型西北部呈现大片海拔约 1400—1700 米的宽广台地，边缘陡降，顶部平坦开阔。',
  },
  {
    id: 'mountain',
    name: '山地',
    point: { x: 0.08, z: -0.56 },
    rule: '海拔在 500 米以上，具有耸立的山峰、陡峭的山坡',
    detail: '模型中北部山峰高耸至 5000 米以上（顶带白色雪被），山坡陡峻，高度表呈橙棕至深棕色。',
  },
  {
    id: 'basin',
    name: '盆地',
    point: { x: 0.62, z: -0.36 },
    rule: '四周高，中间低',
    detail: '模型东北部四周环绕较高山岭（1200—1800 米），中间明显凹陷低平（约 300—450 米），形似盆状。',
  },
  {
    id: 'plain',
    name: '平原',
    point: { x: -0.04, z: 0.34 },
    rule: '海拔一般在 200 米以下，宽广平坦',
    detail: '模型中南部紧邻海洋，海拔约 40—150 米，地势宽广低平，在分层设色图上呈翠绿色（0—200 米）。',
  },
  {
    id: 'hill',
    name: '丘陵',
    point: { x: -0.58, z: 0.56 },
    rule: '海拔在 500 米以下，地势起伏较大',
    detail: '模型西南部由若干海拔 260—440 米的圆润小山包组成，相对高度较小但有明显坡度起伏。',
  },
] as const

function gauss2D(
  x: number,
  z: number,
  cx: number,
  cz: number,
  sx: number,
  sz: number,
): number {
  const dx = (x - cx) / sx
  const dz = (z - cz) / sz
  return Math.exp(-0.5 * (dx * dx + dz * dz))
}

function sigmoid(v: number): number {
  return 1 / (1 + Math.exp(-v))
}

/**
 * 综合山体高度场（单位：米，范围约 -200m ~ +585m）。
 * 同步服务于视图 ⑨（海拔/等高线/四类山体部位）与视图 ⑪（AB 线地形剖面）。
 */
export function getMountainPartsElevation(x: number, z: number): number {
  // 基底海床到岛屿底座：中心高于海平面，边缘沉降至海平面以下（形成 0m 海岸与 -100m/-200m 等深线）
  const r2 = (x * x) / 0.72 + (z * z) / 0.52
  const islandBase = -210 + 420 * Math.exp(-0.92 * r2)

  // 东主峰（精确落在 x=0.34, z=-0.04 处，峰值约 575m），东侧 x=0.56 处加陡峭断崖骤降
  const eastPeakRaw = 385 * gauss2D(x, z, 0.35, -0.04, 0.25, 0.22)
  const cliffZ = (z + 0.04) / 0.30
  const cliffDrop = 1 - 0.90 * sigmoid((x - 0.56) * 42) * Math.exp(-(cliffZ * cliffZ))
  const eastPeak = eastPeakRaw * cliffDrop

  // 西次峰（位于 x=-0.38, z=0.04，西坡偏缓，与东主峰保持清晰鞍部低槽）
  const westPeak = 240 * gauss2D(x, z, -0.38, 0.04, 0.25, 0.24)

  // 西北山脊（沿 (-0.34, 0.04) -> (-0.78, -0.40) 延伸的脊线，使等高线向低处凸出）
  const rx = x + 0.56
  const rz = z + 0.22
  const uRidge = (rx + rz) * 0.7071
  const vRidge = (-rx + rz) * 0.7071
  const ridge = 140 * Math.exp(-0.5 * ((uRidge / 0.28) ** 2 + (vRidge / 0.10) ** 2))

  // 南侧山谷（在两峰南侧切入一条向高处凹进的河谷，使等高线向高处凸出）
  const valleyDepth =
    -155 *
    Math.exp(-0.5 * (((x + 0.02) / 0.115) ** 2 + ((z - 0.36) / 0.24) ** 2)) *
    sigmoid((z - 0.08) * 10)

  return islandBase + eastPeak + westPeak + ridge + valleyDepth
}

/**
 * 五种陆地地形综合高度场（单位：米，范围约 -520m ~ +5250m）。
 * 参照教材 P27 图 1.42：西北高原、中北高耸山地、东北盆地、中南平原、西南丘陵与东南海洋。
 */
export function getFiveLandformsElevation(x: number, z: number): number {
  // 1. 陆海基底：东南角（x > 0.2, z > 0.3）平滑落入浅海与海洋（< 0m），其余陆地为宽广平原（~110m）
  const seaFactor = sigmoid((x * 0.65 + z * 0.85 - 0.56) * 8.5)
  let h = 115 * (1 - seaFactor) - 480 * seaFactor

  // 2. 西北高原：平台海拔约 1550m，边缘陡、内部平缓
  const plateauEdgeX = sigmoid((-0.18 - x) * 12)
  const plateauEdgeZ = sigmoid((-0.12 - z) * 12)
  const plateauFlat = plateauEdgeX * plateauEdgeZ
  const plateauRipple = 75 * Math.sin(x * 7) * Math.cos(z * 6)
  h += plateauFlat * (1450 + plateauRipple)

  // 3. 中北高耸山地：主峰海拔约 5150m（出现雪被）+ 辅峰约 3400m
  h += 5080 * gauss2D(x, z, 0.08, -0.56, 0.17, 0.16)
  h += 2850 * gauss2D(x, z, -0.14, -0.44, 0.15, 0.14)
  h += 2200 * gauss2D(x, z, 0.24, -0.42, 0.14, 0.14)

  // 4. 东北盆地：环形高边（约 1500m）包围中央低洼（约 320m）
  const bx = x - 0.62
  const bz = z + 0.36
  const br = Math.hypot(bx / 0.30, bz / 0.26)
  const basinRim = 1350 * Math.exp(-0.5 * ((br - 1.0) / 0.28) ** 2)
  const basinFloor = 220 * Math.exp(-0.5 * (br / 0.6) ** 2)
  h += basinRim + basinFloor

  // 5. 西南丘陵：多个 260m ~ 440m 的小山丘
  h += 290 * gauss2D(x, z, -0.68, 0.58, 0.11, 0.10)
  h += 250 * gauss2D(x, z, -0.48, 0.50, 0.10, 0.10)
  h += 230 * gauss2D(x, z, -0.58, 0.74, 0.11, 0.09)
  h += 210 * gauss2D(x, z, -0.34, 0.66, 0.09, 0.09)

  return h
}

export function getTerrainElevation(modelId: TerrainModelId, x: number, z: number): number {
  return modelId === 'mountain-parts'
    ? getMountainPartsElevation(x, z)
    : getFiveLandformsElevation(x, z)
}

/** 根据海拔从高度表返回分层设色颜色 */
export function getHypsometricBand(elevation: number): HypsometricBand {
  for (const band of HYPSOMETRIC_BANDS) {
    if (elevation >= band.min) return band
  }
  return HYPSOMETRIC_BANDS[HYPSOMETRIC_BANDS.length - 1]
}

/** 计算两点之间的相对高度（单位：米，非负） */
export function getRelativeHeight(elevA: number, elevB: number): number {
  return Math.abs(elevA - elevB)
}

/**
 * 使用 Marching Squares 从同源高度场提取指定海拔集合的等高线/等深线线段。
 */
export function extractContourLevels(
  modelId: TerrainModelId,
  levels: readonly number[],
  resolution = 68,
): ContourLevel[] {
  // 采样 (resolution + 1) × (resolution + 1) 高程网格
  const stride = resolution + 1
  const grid = new Float32Array(stride * stride)
  for (let iz = 0; iz <= resolution; iz++) {
    const z = -1 + (iz / resolution) * 2
    for (let ix = 0; ix <= resolution; ix++) {
      const x = -1 + (ix / resolution) * 2
      grid[iz * stride + ix] = getTerrainElevation(modelId, x, z)
    }
  }

  const step = 2 / resolution

  return levels.map((elev) => {
    const segments: ContourSegment[] = []

    for (let iz = 0; iz < resolution; iz++) {
      const z0 = -1 + iz * step
      const z1 = z0 + step
      for (let ix = 0; ix < resolution; ix++) {
        const x0 = -1 + ix * step
        const x1 = x0 + step

        const v00 = grid[iz * stride + ix] // 左上 (x0, z0)
        const v10 = grid[iz * stride + (ix + 1)] // 右上 (x1, z0)
        const v11 = grid[(iz + 1) * stride + (ix + 1)] // 右下 (x1, z1)
        const v01 = grid[(iz + 1) * stride + ix] // 左下 (x0, z1)

        const b0 = v00 >= elev ? 8 : 0
        const b1 = v10 >= elev ? 4 : 0
        const b2 = v11 >= elev ? 2 : 0
        const b3 = v01 >= elev ? 1 : 0
        const mask = b0 | b1 | b2 | b3
        if (mask === 0 || mask === 15) continue

        // 四条边上的插值交点：0=顶, 1=右, 2=底, 3=左
        const edgePoint = (edge: number): [number, number] => {
          switch (edge) {
            case 0:
              return [x0 + interp(v00, v10, elev) * step, z0]
            case 1:
              return [x1, z0 + interp(v10, v11, elev) * step]
            case 2:
              return [x0 + interp(v01, v11, elev) * step, z1]
            case 3:
            default:
              return [x0, z0 + interp(v00, v01, elev) * step]
          }
        }

        const pairs = getMarchingEdgePairs(mask, (v00 + v10 + v11 + v01) * 0.25 >= elev)
        for (const [eA, eB] of pairs) {
          const [ax, az] = edgePoint(eA)
          const [bx, bz] = edgePoint(eB)
          segments.push({ x1: ax, z1: az, x2: bx, z2: bz })
        }
      }
    }

    return {
      elevation: elev,
      isBathymetry: elev < 0,
      segments,
    }
  })
}

function interp(a: number, b: number, level: number): number {
  const denom = b - a
  if (Math.abs(denom) < 1e-6) return 0.5
  return Math.max(0, Math.min(1, (level - a) / denom))
}

function getMarchingEdgePairs(mask: number, centerHigh: boolean): [number, number][] {
  switch (mask) {
    case 1:
    case 14:
      return [[3, 2]]
    case 2:
    case 13:
      return [[2, 1]]
    case 3:
    case 12:
      return [[3, 1]]
    case 4:
    case 11:
      return [[0, 1]]
    case 5:
      return centerHigh ? [[3, 0], [2, 1]] : [[3, 2], [0, 1]]
    case 6:
    case 9:
      return [[0, 2]]
    case 7:
    case 8:
      return [[3, 0]]
    case 10:
      return centerHigh ? [[3, 2], [0, 1]] : [[3, 0], [2, 1]]
    default:
      return []
  }
}

/** 沿 AB 剖切线采样地形剖面曲线（与 3D 地形、等高线完全同源） */
export function sampleTerrainProfile(
  modelId: TerrainModelId,
  pointA: TerrainPoint,
  pointB: TerrainPoint,
  sampleCount = 120,
): ProfileSample[] {
  const spanMeters = TERRAIN_SPAN_METERS[modelId]
  const totalDist = Math.hypot(pointB.x - pointA.x, pointB.z - pointA.z) * (spanMeters / 2)
  const samples: ProfileSample[] = []

  for (let i = 0; i <= sampleCount; i++) {
    const t = i / sampleCount
    const x = pointA.x + (pointB.x - pointA.x) * t
    const z = pointA.z + (pointB.z - pointA.z) * t
    samples.push({
      t,
      distanceMeters: t * totalDist,
      x,
      z,
      elevation: getTerrainElevation(modelId, x, z),
    })
  }
  return samples
}

/** 提取 AB 剖切线与给定等高线/等深线集合的精确交点（用于绘制教材 P28 图 1.43 竖直投射虚线） */
export function findProfileContourCrossings(
  samples: readonly ProfileSample[],
  levels: readonly number[],
): ProfileCrossing[] {
  const crossings: ProfileCrossing[] = []
  for (let i = 0; i < samples.length - 1; i++) {
    const s0 = samples[i]
    const s1 = samples[i + 1]
    for (const lvl of levels) {
      const d0 = s0.elevation - lvl
      const d1 = s1.elevation - lvl
      if ((d0 < 0 && d1 >= 0) || (d0 > 0 && d1 <= 0) || (d0 === 0 && i === 0)) {
        const frac = Math.abs(d1 - d0) < 1e-6 ? 0 : -d0 / (d1 - d0)
        const t = s0.t + (s1.t - s0.t) * frac
        const distanceMeters = s0.distanceMeters + (s1.distanceMeters - s0.distanceMeters) * frac
        crossings.push({ t, distanceMeters, elevation: lvl })
      }
    }
  }
  return crossings.sort((a, b) => a.t - b.t)
}

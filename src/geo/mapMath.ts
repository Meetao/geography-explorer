/**
 * 地图阅读（方向、指向标、比例尺、距离换算与同图幅详略对比）纯计算与数据模块。
 *
 * 坐标约定：
 * - 地图内部平面坐标统一以真实“米（m）”为单位：
 *   +x 为地理正东，-x 为地理正西；
 *   -y 为地理正北，+y 为地理正南（与 SVG 屏幕坐标向下为 +y 自然一致）。
 * - 地图旋转角 rotationDeg（顺时针为正，0° 时正北朝上）：
 *   指向标箭头同步顺时针旋转 rotationDeg，因此无论地图转到什么角度，
 *   任意两地标的真实地理方位始终由其米制坐标决定，不随屏幕上下左右变化。
 */

export interface MapPoint {
  x: number
  y: number
}

/** 标准 CSS 物理参考：1 英寸 = 96 CSS px = 2.54 cm => 1 cm ≈ 37.795 CSS px */
export const CSS_PX_PER_CM = 96 / 2.54

export interface ScaleBarInfo {
  /** 线段代表的实地长度（米） */
  meters: number
  /** 线段在当前视口应绘制的 CSS 像素宽度 */
  widthPx: number
  /** 线段终点文字（如 "50米"、"1千米"） */
  label: string
  /** 对应的数字比例尺分母（1 : denominator） */
  denominator: number
  /** 格式化后的数字比例尺文案，如 "1 : 5 000" */
  ratioText: string
}

export type EightDirection = '正北' | '东北' | '正东' | '东南' | '正南' | '西南' | '正西' | '西北'

const NICE_SCALE_METERS = [
  5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000, 10000,
] as const

/**
 * 根据当前“每 CSS 像素代表多少米”计算与之严格联动的线段比例尺与数字比例尺。
 */
export function computeScaleBar(
  metersPerCssPx: number,
  targetBarPx = 88,
): ScaleBarInfo {
  const safeMpp = Math.max(metersPerCssPx, 1e-4)
  // 数字比例尺：图上 1cm（约 37.795 px）对应实地 (safeMpp * CSS_PX_PER_CM) 米 = *100 厘米
  const rawDenominator = safeMpp * CSS_PX_PER_CM * 100
  const denominator = roundNiceDenominator(rawDenominator)

  // 从候选整洁米数里挑最接近 targetBarPx（落在 52px~128px 区间）的刻度
  const idealMeters = safeMpp * targetBarPx
  let bestMeters: number = NICE_SCALE_METERS[0]
  let bestDiff = Infinity
  for (const candidate of NICE_SCALE_METERS) {
    const px = candidate / safeMpp
    const diff = Math.abs(px - targetBarPx)
    if (diff < bestDiff) {
      bestDiff = diff
      bestMeters = candidate
    }
  }
  // 若超出列表上限，则动态取整百/整千
  if (idealMeters > NICE_SCALE_METERS[NICE_SCALE_METERS.length - 1] * 1.4) {
    bestMeters = Math.round(idealMeters / 5000) * 5000
  }

  const widthPx = bestMeters / safeMpp
  const label = bestMeters >= 1000 ? `${bestMeters / 1000} 千米` : `${bestMeters} 米`

  return {
    meters: bestMeters,
    widthPx,
    label,
    denominator,
    ratioText: `1 : ${formatSpacedInt(denominator)}`,
  }
}

function roundNiceDenominator(raw: number): number {
  if (raw < 100) return Math.max(10, Math.round(raw / 10) * 10)
  if (raw < 1000) return Math.round(raw / 50) * 50
  if (raw < 10000) return Math.round(raw / 100) * 100
  if (raw < 100000) return Math.round(raw / 500) * 500
  return Math.round(raw / 1000) * 1000
}

function formatSpacedInt(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

/** 计算两点之间的实地直线距离（米） */
export function getRealDistanceMeters(a: MapPoint, b: MapPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y)
}

/** 计算两点在当前缩放下的图上距离（厘米） */
export function getMapDistanceCm(a: MapPoint, b: MapPoint, metersPerCssPx: number): number {
  const px = getRealDistanceMeters(a, b) / Math.max(metersPerCssPx, 1e-4)
  return px / CSS_PX_PER_CM
}

/**
 * 判读点 target 相对于点 origin 的真实地理八方位（按指向标，不受地图旋转影响）。
 * 坐标系：+x 为东，-y 为北。
 * 方位角 azimuth（以正北为 0°，顺时针增加：正东 90°、正南 180°、正西 270°）。
 */
export function getGeographicDirection(origin: MapPoint, target: MapPoint): EightDirection {
  const dx = target.x - origin.x
  const dy = target.y - origin.y
  return vectorToEightDirection(dx, dy)
}

/**
 * 判读在地图顺时针旋转 rotationDeg 后，点 target 在“屏幕视觉上”位于 origin 的哪个方向。
 * 用于教学对照：旋转地图后屏幕上下左右不再是实际南北东西，必须以指向标为准。
 */
export function getScreenVisualDirection(
  origin: MapPoint,
  target: MapPoint,
  rotationDeg: number,
): EightDirection {
  const dx = target.x - origin.x
  const dy = target.y - origin.y
  const rad = (rotationDeg * Math.PI) / 180
  const cos = Math.cos(rad)
  const sin = Math.sin(rad)
  // SVG 坐标系中（+x 右，+y 下），顺时针旋转 rad：
  // x' = x*cos - y*sin, y' = x*sin + y*cos
  const rx = dx * cos - dy * sin
  const ry = dx * sin + dy * cos
  return vectorToEightDirection(rx, ry)
}

function vectorToEightDirection(dx: number, dy: number): EightDirection {
  // 正北为 (0, -1)，正东为 (1, 0)
  const rad = Math.atan2(dx, -dy)
  const deg = ((rad * 180) / Math.PI + 360) % 360
  const dirs: readonly EightDirection[] = [
    '正北',
    '东北',
    '正东',
    '东南',
    '正南',
    '西南',
    '正西',
    '西北',
  ]
  const idx = Math.floor(((deg + 22.5) % 360) / 45)
  return dirs[idx]
}

export type LegendCategoryId = 'building' | 'sports' | 'green' | 'road' | 'water' | 'gate'

export interface LegendItemMeta {
  id: LegendCategoryId
  label: string
  color: string
  stroke?: string
  description: string
}

/** 校园平面图图例（呼应教材 P18 图 1.25 与 P19 图 1.28） */
export const CAMPUS_LEGEND: readonly LegendItemMeta[] = [
  {
    id: 'building',
    label: '教学与生活建筑',
    color: '#f5cfa0',
    stroke: '#b47b3e',
    description: '教学楼、图书馆、实验楼、食堂与宿舍楼等建筑物。',
  },
  {
    id: 'sports',
    label: '运动场馆',
    color: '#f0a6b3',
    stroke: '#c0556d',
    description: '田径运动场、篮球场与游泳馆等体育设施。',
  },
  {
    id: 'green',
    label: '校园绿地',
    color: '#86c67c',
    stroke: '#4f8f47',
    description: '花园、草坪及绿化带（颜色含义须看图例）。',
  },
  {
    id: 'road',
    label: '道路与校门',
    color: '#e2e8f0',
    stroke: '#64748b',
    description: '校园主干道与校外公路，连接大门与各功能区。',
  },
  {
    id: 'water',
    label: '河流与湖泊',
    color: '#60a5fa',
    stroke: '#2563eb',
    description: '校园北侧小河与人工水景，属常年河湖图例。',
  },
  {
    id: 'gate',
    label: '出入口（大门）',
    color: '#facc15',
    stroke: '#b45309',
    description: '校园南大门与传达室位置，常作为游览起点。',
  },
] as const

export interface CampusLandmark {
  id: string
  name: string
  category: LegendCategoryId
  /** 矩形/图形在米制坐标系下的位置，校园画幅为 240m × 280m */
  x: number
  y: number
  w: number
  h: number
  /** 地标中心点（用于两点测距与方向判读） */
  center: MapPoint
}

/** 参照人教版七上 P19 图 1.28《校园平面图》设计的米制校园地标（总宽 240m，总高 280m） */
export const CAMPUS_SIZE = { width: 240, height: 280 } as const

export const CAMPUS_LANDMARKS: readonly CampusLandmark[] = [
  {
    id: 'dorm-nw',
    name: '宿舍楼',
    category: 'building',
    x: 16,
    y: 44,
    w: 30,
    h: 56,
    center: { x: 31, y: 72 },
  },
  {
    id: 'canteen',
    name: '食堂',
    category: 'building',
    x: 56,
    y: 46,
    w: 36,
    h: 34,
    center: { x: 74, y: 63 },
  },
  {
    id: 'library',
    name: '图书馆',
    category: 'building',
    x: 102,
    y: 44,
    w: 44,
    h: 36,
    center: { x: 124, y: 62 },
  },
  {
    id: 'lab',
    name: '实验楼',
    category: 'building',
    x: 156,
    y: 44,
    w: 34,
    h: 48,
    center: { x: 173, y: 68 },
  },
  {
    id: 'history-hall',
    name: '校史馆',
    category: 'building',
    x: 198,
    y: 44,
    w: 28,
    h: 40,
    center: { x: 212, y: 64 },
  },
  {
    id: 'garden',
    name: '中心花园',
    category: 'green',
    x: 102,
    y: 92,
    w: 44,
    h: 46,
    center: { x: 124, y: 115 },
  },
  {
    id: 'teaching-west',
    name: '西教学楼',
    category: 'building',
    x: 18,
    y: 120,
    w: 32,
    h: 72,
    center: { x: 34, y: 156 },
  },
  {
    id: 'teaching-mid',
    name: '教学楼',
    category: 'building',
    x: 62,
    y: 120,
    w: 30,
    h: 72,
    center: { x: 77, y: 156 },
  },
  {
    id: 'main-teaching',
    name: '主教学楼',
    category: 'building',
    x: 24,
    y: 204,
    w: 96,
    h: 26,
    center: { x: 72, y: 217 },
  },
  {
    id: 'basketball',
    name: '篮球场',
    category: 'sports',
    x: 156,
    y: 102,
    w: 34,
    h: 42,
    center: { x: 173, y: 123 },
  },
  {
    id: 'pool',
    name: '游泳馆',
    category: 'sports',
    x: 198,
    y: 96,
    w: 28,
    h: 48,
    center: { x: 212, y: 120 },
  },
  {
    id: 'stadium',
    name: '运动场',
    category: 'sports',
    x: 146,
    y: 156,
    w: 78,
    h: 88,
    center: { x: 185, y: 200 },
  },
  {
    id: 'gate',
    name: '学校大门',
    category: 'gate',
    x: 56,
    y: 248,
    w: 40,
    h: 18,
    center: { x: 76, y: 257 },
  },
] as const

export type ScaleLevelId = 'district' | 'neighborhood' | 'campus'

export interface ScaleLevelMeta {
  id: ScaleLevelId
  shortLabel: string
  title: string
  /** 同图幅（宽 320px × 高 240px 逻辑视口）覆盖的实地宽度（米） */
  spanWidthMeters: number
  /** 实地高度（米） */
  spanHeightMeters: number
  scaleRankText: string
  scopeRankText: string
  detailRankText: string
  useCaseTip: string
}

/** 视图 ⑧ 同图幅三档比例尺对比（虚构“阳光城区 -> 校园周边 -> 校园内部”，规避政区审图风险） */
export const SCALE_COMPARE_LEVELS: readonly ScaleLevelMeta[] = [
  {
    id: 'district',
    shortLabel: '城区略图',
    title: '阳光城区略图',
    spanWidthMeters: 6400,
    spanHeightMeters: 4800,
    scaleRankText: '比例尺较小',
    scopeRankText: '表示范围大（约 6.4 × 4.8 千米）',
    detailRankText: '内容较简略（仅见主干道、河流、车站与校园点位）',
    useCaseTip: '适合查找学校在整座城区的大致位置和进出城交通干线。',
  },
  {
    id: 'neighborhood',
    shortLabel: '校园周边',
    title: '阳光中学周边街区图',
    spanWidthMeters: 1280,
    spanHeightMeters: 960,
    scaleRankText: '比例尺居中',
    scopeRankText: '表示范围适中（约 1.28 × 0.96 千米）',
    detailRankText: '内容较详细（可见周边街区、公交站、社区公园与校园轮廓）',
    useCaseTip: '适合规划上下学步行或公交路线，查看学校周边街区。',
  },
  {
    id: 'campus',
    shortLabel: '校园内部',
    title: '阳光中学校园平面图',
    spanWidthMeters: 256,
    spanHeightMeters: 192,
    scaleRankText: '比例尺较大',
    scopeRankText: '表示范围小（约 256 × 192 米）',
    detailRankText: '内容很详细（清晰画出每栋教学楼、图书馆、跑道与花园）',
    useCaseTip: '适合新生在校园内查找具体教室、图书馆或运动场位置。',
  },
] as const

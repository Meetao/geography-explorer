/**
 * 球面地理坐标与教材地理规则纯计算模块。
 *
 * 坐标系约定（与 Three.js SphereGeometry 默认 equirectangular UV 严格一致）：
 * - 球心在原点，+Y 指向北极（90°N），-Y 指向南极（90°S），赤道位于 XZ 平面。
 * - SphereGeometry 默认参数（phiStart=0, phiLength=2π）下，UV u=0 对应 -X（180°），
 *   u=0.5 对应 +X（0° 本初子午线），u=0.75 对应 -Z（90°E），u=0.25 对应 +Z（90°W）。
 *   因此经度 lon（东正西负）满足 phi = (lon + 180) * π / 180：
 *     x = -R * cos(lat) * cos(phi) =  R * cos(lat) * cos(lon)
 *     y =  R * sin(lat)
 *     z =  R * cos(lat) * sin(phi) = -R * cos(lat) * sin(lon)
 * - 绕 +Y 轴正向旋转（角度增大）时，+X（0°）转往 -Z（90°E），即自西向东（北极上空逆时针），
 *   与地球真实自转方向一致。
 */

export interface GeoCoord {
  /** 纬度：北正南负，范围 [-90, 90] */
  lat: number
  /** 经度：东正西负，范围 [-180, 180] */
  lon: number
}

export interface Vec3 {
  x: number
  y: number
  z: number
}

export type LatitudeBand = '低纬度' | '中纬度' | '高纬度'
export type NorthSouthHemisphere = '北半球' | '南半球' | '赤道'
export type EastWestHemisphere = '东半球' | '西半球' | '东西半球分界线'

export interface PlacePreset {
  id: string
  name: string
  lat: number
  lon: number
  note: string
  textbookRef: string
}

/** 教材 P9—10 与 P13 涉及的典型坐标点 */
export const TEXTBOOK_PLACES: readonly PlacePreset[] = [
  {
    id: 'typhoon-muifa',
    name: '台风“梅花”',
    lat: 11.7,
    lon: 135.0,
    note: '位于菲律宾以东太平洋洋面（教材 P9 图 1.13 示例）',
    textbookRef: '图 1.13（P9）',
  },
  {
    id: 'tianjin',
    name: '天津',
    lat: 39,
    lon: 117,
    note: '中国华北沿海（教材 P10 活动表格示例）',
    textbookRef: '活动（P10）',
  },
  {
    id: 'shanghai',
    name: '上海',
    lat: 31,
    lon: 121,
    note: '中国华东沿海（教材 P10 活动表格示例）',
    textbookRef: '活动（P10）',
  },
  {
    id: 'london',
    name: '伦敦',
    lat: 51.5,
    lon: 0,
    note: '格林尼治 0° 本初子午线穿过此处（教材 P8、P10）',
    textbookRef: '图 1.10（P8）',
  },
  {
    id: 'newyork',
    name: '纽约',
    lat: 40.7,
    lon: -74,
    note: '北美洲东岸，属西经、西半球（教材 P10、P13）',
    textbookRef: '活动（P10）',
  },
  {
    id: 'sydney',
    name: '悉尼',
    lat: -33.9,
    lon: 151.2,
    note: '大洋洲东岸，属南半球、东半球（近教材 P10 151°E, 32°S）',
    textbookRef: '活动（P10）',
  },
] as const

export const DAY_NIGHT_CITIES = {
  beijing: { id: 'beijing', name: '北京', lat: 39.9, lon: 116.4 },
  newyork: { id: 'newyork', name: '纽约', lat: 40.7, lon: -74.0 },
} as const

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI
const EPS = 1e-6

/** 归一化经度到 (-180, 180] */
export function normalizeLon(lon: number): number {
  let v = ((lon + 180) % 360 + 360) % 360 - 180
  if (Math.abs(v + 180) < EPS) v = 180
  return v
}

/** 经纬度转为球面三维坐标（与 SphereGeometry UV 严格对齐） */
export function latLonToVec3(lat: number, lon: number, radius = 1): Vec3 {
  const latRad = lat * DEG2RAD
  const lonRad = lon * DEG2RAD
  const cosLat = Math.cos(latRad)
  return {
    x: radius * cosLat * Math.cos(lonRad),
    y: radius * Math.sin(latRad),
    z: -radius * cosLat * Math.sin(lonRad),
  }
}

/** 球面三维点（地球局部坐标）转回经纬度 */
export function vec3ToLatLon(vec: Vec3): GeoCoord {
  const r = Math.hypot(vec.x, vec.y, vec.z)
  if (r < EPS) return { lat: 0, lon: 0 }
  const sinLat = Math.max(-1, Math.min(1, vec.y / r))
  const lat = Math.asin(sinLat) * RAD2DEG
  const lon = normalizeLon(Math.atan2(-vec.z, vec.x) * RAD2DEG)
  return { lat, lon }
}

/** 判定南北半球（以赤道 0° 为界） */
export function getNorthSouthHemisphere(lat: number): NorthSouthHemisphere {
  if (Math.abs(lat) < 0.05) return '赤道'
  return lat > 0 ? '北半球' : '南半球'
}

/**
 * 判定东西半球（教材 P8 图 1.11：以 20°W 和 160°E 组成的经线圈为界）。
 * 东半球范围：(-20°, 160°)；西半球范围：[-180°, -20°) ∪ (160°, 180°]。
 */
export function getEastWestHemisphere(lon: number): EastWestHemisphere {
  const n = normalizeLon(lon)
  if (Math.abs(n + 20) < 0.05 || Math.abs(n - 160) < 0.05) {
    return '东西半球分界线'
  }
  return n > -20 && n < 160 ? '东半球' : '西半球'
}

/** 判定经度方向（东经 / 西经 / 本初子午线 / 180°经线） */
export function getLonDirectionLabel(lon: number): string {
  const n = normalizeLon(lon)
  if (Math.abs(n) < 0.05) return '本初子午线（0°）'
  if (Math.abs(Math.abs(n) - 180) < 0.05) return '180° 经线'
  return n > 0 ? '东经' : '西经'
}

/** 判定低/中/高纬度地区（教材 P6：0°~30° 低纬，30°~60° 中纬，60°~90° 高纬） */
export function getLatitudeBand(lat: number): LatitudeBand {
  const a = Math.abs(lat)
  if (a < 30) return '低纬度'
  if (a < 60) return '中纬度'
  return '高纬度'
}

export function formatLat(lat: number, decimals = 1): string {
  if (Math.abs(lat) < 0.05) return '0°（赤道）'
  return `${Math.abs(lat).toFixed(decimals)}°${lat > 0 ? 'N' : 'S'}`
}

export function formatLon(lon: number, decimals = 1): string {
  const n = normalizeLon(lon)
  if (Math.abs(n) < 0.05) return '0°'
  if (Math.abs(Math.abs(n) - 180) < 0.05) return '180°'
  return `${Math.abs(n).toFixed(decimals)}°${n > 0 ? 'E' : 'W'}`
}

/**
 * 昼夜与地方时计算（假设平行太阳光来自世界空间 +X 方向，且演示用春/秋分太阳直射赤道模型）。
 *
 * 旋转角度约定：
 * - utcHours ∈ [0, 24) 表示 0° 本初子午线的地方太阳时（0 时子夜，12 时正午）。
 * - 当 utcHours = 12 时，0° 经线（+X）正好正对太阳（+X），旋转角 rotY = 0。
 * - 当 utcHours 增加（时间流逝）时，地球自西向东旋转（绕 +Y 正向旋转）：
 *   rotY = ((utcHours - 12) / 24) * 2π。
 *   验证：当 utcHours = 14（北京东八区 22:00）时，0° 经线转至下午 2 点（偏向 -Z 东侧）；
 *   北京（116.4°E）地方时约 21.8 时处于夜半球，纽约（74°W）地方时约 9.1 时处于昼半球（上午），
 *   与教材 P13 图 1.17（北京晚上、纽约上午）完全吻合。
 */
export function utcHoursToEarthRotationY(utcHours: number): number {
  return ((utcHours - 12) / 24) * Math.PI * 2
}

/** 计算给定世界时（UTC 小时）下某经度的太阳地方时 [0, 24) */
export function getLocalSolarTime(utcHours: number, lon: number): number {
  const raw = utcHours + lon / 15
  return ((raw % 24) + 24) % 24
}

/** 计算地球绕 Y 轴旋转 rotY 后，某地点的世界空间太阳高度角余弦（>0 为白天，<0 为黑夜） */
export function getDaylightDot(lat: number, lon: number, utcHours: number): number {
  const local = latLonToVec3(lat, lon, 1)
  const rotY = utcHoursToEarthRotationY(utcHours)
  // 绕 +Y 旋转 rotY：x' = x*cos(rotY) + z*sin(rotY)
  // 平行太阳光从 +X 射向原点，因此地表受光方向向量为 (+1, 0, 0)
  return local.x * Math.cos(rotY) + local.z * Math.sin(rotY)
}

export interface DayNightStatus {
  localHour: number
  formattedTime: string
  isDay: boolean
  periodLabel: string
}

export function getPlaceDayNightStatus(
  lat: number,
  lon: number,
  utcHours: number,
): DayNightStatus {
  const localHour = getLocalSolarTime(utcHours, lon)
  const dot = getDaylightDot(lat, lon, utcHours)
  const isDay = dot >= 0

  const totalMinutes = Math.round(localHour * 60) % (24 * 60)
  const hh = String(Math.floor(totalMinutes / 60)).padStart(2, '0')
  const mm = String(totalMinutes % 60).padStart(2, '0')

  let periodLabel = '黑夜'
  if (Math.abs(dot) < 0.06) {
    periodLabel = localHour < 12 ? '日出（晨线附近）' : '日落（昏线附近）'
  } else if (isDay) {
    periodLabel = localHour < 11 ? '上午（白天）' : localHour < 14 ? '正午（白天）' : '下午（白天）'
  } else {
    periodLabel = localHour >= 18 && localHour < 23 ? '晚上（黑夜）' : '深夜（黑夜）'
  }

  return {
    localHour,
    formattedTime: `${hh}:${mm}`,
    isDay,
    periodLabel,
  }
}

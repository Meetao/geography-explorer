/**
 * 地球公转、四季变化与五带划分纯计算模块。
 *
 * 几何约定（与教材 P13 图 1.18 严格一致）：
 * - 轨道平面位于世界空间 XZ 平面（Y = 0），太阳位于原点 (0, 0, 0)。
 * - 地轴始终向 +X 方向倾斜 23.5°（即与轨道面夹角 66.5°），空间指向全年保持不变：
 *   axisDir = (sin(23.5°), cos(23.5°), 0)。
 * - 地球自西向东（从 +Y 北极上空俯视为逆时针）公转：
 *   轨道进度 yearProgress ∈ [0, 1)，0 对应春分（约 3 月 21 日）：
 *     orbitAngle = π/2 + yearProgress * 2π（注意：在右手坐标系 XZ 平面里，+Y 上空逆时针
 *     对应从 -Z 经 -X 到 +Z 再到 +X，即 x = R * cos(θ), z = -R * sin(θ)）：
 *     - yearProgress = 0.00 (θ =  90°): (0, 0, -R)  春分（3月20或21日，图 1.18 上方）
 *     - yearProgress = 0.25 (θ = 180°): (-R, 0, 0)  夏至（6月21或22日，图 1.18 左侧，北极倾向太阳）
 *     - yearProgress = 0.50 (θ = 270°): (0, 0, +R)  秋分（9月22或23日，图 1.18 下方）
 *     - yearProgress = 0.75 (θ = 360°): (+R, 0, 0)  冬至（12月22或23日，图 1.18 右侧，南极倾向太阳）
 * - 太阳指向地球的方向向量为 earthPos.normalize()，地球指向太阳的方向向量 sunDir = -earthPos.normalize()。
 *   太阳直射点纬度 subsolarLat = asin(dot(sunDir, axisDir))：
 *     - 夏至 earthPos = (-R, 0, 0) -> sunDir = (+1, 0, 0) -> dot = +sin(23.5°) -> 直射 +23.5°N
 *     - 冬至 earthPos = (+R, 0, 0) -> sunDir = (-1, 0, 0) -> dot = -sin(23.5°) -> 直射 -23.5°S
 *     - 春分/秋分 sunDir = (0, 0, ±1) -> dot = 0 -> 直射 0° 赤道
 */

export const AXIAL_TILT_DEG = 23.5
export const POLAR_CIRCLE_DEG = 66.5

const DEG2RAD = Math.PI / 180
const RAD2DEG = 180 / Math.PI

export type SolarTermId = 'vernal-equinox' | 'summer-solstice' | 'autumnal-equinox' | 'winter-solstice'

export interface SolarTermPreset {
  id: SolarTermId
  name: string
  dateLabel: string
  /** 教材标准锚定日期（如 6月22日），用于进度条分段插值与界面统一展示 */
  anchorDate: string
  /** 平年 0-based 年内日序（1月1日为 0），与 anchorDate 一一对应 */
  anchorDayOfYear: number
  yearProgress: number
  northSeason: string
  southSeason: string
}

/** 教材 P13 图 1.18 二分二至快捷位置（名称均指北半球） */
export const SOLAR_TERMS: readonly SolarTermPreset[] = [
  {
    id: 'vernal-equinox',
    name: '春分',
    dateLabel: '3月20或21日',
    anchorDate: '3月21日',
    anchorDayOfYear: 79, // 31 + 28 + 20
    yearProgress: 0,
    northSeason: '春季',
    southSeason: '秋季',
  },
  {
    id: 'summer-solstice',
    name: '夏至',
    dateLabel: '6月21或22日',
    anchorDate: '6月22日',
    anchorDayOfYear: 172, // 31 + 28 + 31 + 30 + 31 + 21
    yearProgress: 0.25,
    northSeason: '夏季',
    southSeason: '冬季',
  },
  {
    id: 'autumnal-equinox',
    name: '秋分',
    dateLabel: '9月22或23日',
    anchorDate: '9月23日',
    anchorDayOfYear: 265, // 31 + 28 + 31 + 30 + 31 + 30 + 31 + 31 + 22
    yearProgress: 0.5,
    northSeason: '秋季',
    southSeason: '春季',
  },
  {
    id: 'winter-solstice',
    name: '冬至',
    dateLabel: '12月22或23日',
    anchorDate: '12月22日',
    anchorDayOfYear: 355, // 365 - 10
    yearProgress: 0.75,
    northSeason: '冬季',
    southSeason: '夏季',
  },
] as const

export interface OrbitSnapshot {
  /** 归一化后的公转进度 [0, 1)，0=春分，0.25=夏至，0.5=秋分，0.75=冬至 */
  yearProgress: number
  /** 地球在世界 XZ 轨道平面上的单位方向位置（乘以轨道半径即坐标） */
  orbitUnitPos: { x: number; y: number; z: number }
  /** 太阳直射点纬度（北正南负，范围 [-23.5, +23.5]） */
  subsolarLat: number
  /** 按四个教材节气日期分段插值得到的公历日期 */
  approxDate: string
  /** 若精确命中二分二至则返回其 ID，否则为 null */
  exactTermId: SolarTermId | null
  /** 当前是否处于准确节气位置（非节气前后过渡） */
  isExactTerm: boolean
  /** 处于二分二至或前后数日时返回对应节气文案，否则为 null */
  nearTermName: string | null
  /** 供紧凑 HUD 与状态栏显示的短节气/日期标题 */
  termShortLabel: string
  northSeason: string
  southSeason: string
  polarNote: string
}

/** 固定不变的北极地轴单位向量（向 +X 倾斜 23.5°） */
export function getEarthAxisUnitVec(): { x: number; y: number; z: number } {
  const rad = AXIAL_TILT_DEG * DEG2RAD
  return {
    x: Math.sin(rad),
    y: Math.cos(rad),
    z: 0,
  }
}

/** 根据公转进度计算轨道坐标、直射点纬度、南北半球季节与极地现象 */
export function getOrbitSnapshot(rawProgress: number): OrbitSnapshot {
  const yearProgress = ((rawProgress % 1) + 1) % 1
  // θ 从 π/2（春分，-Z）逆时针增加：x = cos(θ), z = -sin(θ)
  const theta = Math.PI / 2 + yearProgress * Math.PI * 2
  const orbitUnitPos = {
    x: Math.cos(theta),
    y: 0,
    z: -Math.sin(theta),
  }

  // 地球指向太阳的单位向量 = -orbitUnitPos
  const sunDirX = -orbitUnitPos.x
  const axis = getEarthAxisUnitVec()
  const dot = sunDirX * axis.x // axis.y * 0 + axis.z * 0 = 0
  const subsolarLat = Math.asin(Math.max(-1, Math.min(1, dot))) * RAD2DEG

  // 以四个教材节气日期为锚点做分段线性插值，保证点击节气与日期读数口径完全一致
  const approxDate = formatApproxDate(yearProgress)

  // 严格区分“精确命中节气锚点”（浮点误差级）与“节气前后过渡”，避免拖动一格出现日期与节气名矛盾
  const EXACT_TERM_EPSILON = 1e-6
  let exactTermId: SolarTermId | null = null
  let isExactTerm = false
  let nearTermName: string | null = null
  let termShortLabel = approxDate
  for (const t of SOLAR_TERMS) {
    const diff = Math.min(
      Math.abs(yearProgress - t.yearProgress),
      1 - Math.abs(yearProgress - t.yearProgress),
    )
    if (diff < EXACT_TERM_EPSILON) {
      exactTermId = t.id
      isExactTerm = true
      nearTermName = `${t.name}（${t.anchorDate}）`
      termShortLabel = `${t.name} · ${t.anchorDate}`
      break
    }
    if (diff < 0.014) {
      nearTermName = `${t.name}前后（${approxDate}）`
      termShortLabel = `${t.name}前后 · ${approxDate}`
      break
    }
  }

  // 教材季节区间（以二分二至前后划分）
  let northSeason = '春季'
  let southSeason = '秋季'
  if (yearProgress >= 0.125 && yearProgress < 0.375) {
    northSeason = '夏季'
    southSeason = '冬季'
  } else if (yearProgress >= 0.375 && yearProgress < 0.625) {
    northSeason = '秋季'
    southSeason = '春季'
  } else if (yearProgress >= 0.625 && yearProgress < 0.875) {
    northSeason = '冬季'
    southSeason = '夏季'
  }

  let polarNote = '全球昼夜大致平分，南北极均无明显极昼极夜。'
  if (subsolarLat > 18) {
    polarNote = '北极圈内出现极昼，南极圈内出现极夜。'
  } else if (subsolarLat > 3) {
    polarNote = '北半球白昼长于黑夜，北极附近出现极昼。'
  } else if (subsolarLat < -18) {
    polarNote = '南极圈内出现极昼，北极圈内出现极夜。'
  } else if (subsolarLat < -3) {
    polarNote = '南半球白昼长于黑夜，南极附近出现极昼。'
  }

  return {
    yearProgress,
    orbitUnitPos,
    subsolarLat,
    approxDate,
    exactTermId,
    isExactTerm,
    nearTermName,
    termShortLabel,
    northSeason,
    southSeason,
    polarNote,
  }
}

function formatApproxDate(yearProgress: number): string {
  // 以四个教材节气锚点分段线性插值，解决全年 365 天均分导致夏至/秋分/冬至日期偏前 2~3 天的问题
  const anchors = [
    { p: 0, day: SOLAR_TERMS[0].anchorDayOfYear }, // 3月21日 (79)
    { p: 0.25, day: SOLAR_TERMS[1].anchorDayOfYear }, // 6月22日 (172)
    { p: 0.5, day: SOLAR_TERMS[2].anchorDayOfYear }, // 9月23日 (265)
    { p: 0.75, day: SOLAR_TERMS[3].anchorDayOfYear }, // 12月22日 (355)
    { p: 1, day: SOLAR_TERMS[0].anchorDayOfYear + 365 }, // 次年3月21日 (444)
  ]

  let segIdx = 0
  for (let i = 0; i < 4; i++) {
    if (yearProgress >= anchors[i].p && yearProgress <= anchors[i + 1].p) {
      segIdx = i
      break
    }
  }
  const a = anchors[segIdx]
  const b = anchors[segIdx + 1]
  const t = (yearProgress - a.p) / (b.p - a.p)
  let dayOfYear = Math.round(a.day + t * (b.day - a.day)) % 365

  const monthDays = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  for (let m = 0; m < 12; m++) {
    if (dayOfYear < monthDays[m]) {
      return `${m + 1}月${dayOfYear + 1}日`
    }
    dayOfYear -= monthDays[m]
  }
  return '12月31日'
}

export type ClimateZoneId =
  | 'north-frigid'
  | 'north-temperate'
  | 'torrid'
  | 'south-temperate'
  | 'south-frigid'

export interface ClimateZoneMeta {
  id: ClimateZoneId
  name: string
  latMin: number
  latMax: number
  rangeLabel: string
  colorHex: number
  cssColor: string
  sunlightFeature: string
  climateFeature: string
}

/** 教材 P14 图 1.19：地球上的五带（边界采用 23.5° 与 66.5°） */
export const FIVE_ZONES: readonly ClimateZoneMeta[] = [
  {
    id: 'north-frigid',
    name: '北寒带',
    latMin: POLAR_CIRCLE_DEG,
    latMax: 90,
    rangeLabel: '66.5°N — 90°N（北极圈以北）',
    colorHex: 0x38bdf8,
    cssColor: '#38bdf8',
    sunlightFeature: '阳光斜射厉害，有极昼、极夜现象，无太阳直射',
    climateFeature: '获得的太阳光热最少，气候终年寒冷',
  },
  {
    id: 'north-temperate',
    name: '北温带',
    latMin: AXIAL_TILT_DEG,
    latMax: POLAR_CIRCLE_DEG,
    rangeLabel: '23.5°N — 66.5°N（北回归线至北极圈）',
    colorHex: 0x22c55e,
    cssColor: '#22c55e',
    sunlightFeature: '既无太阳直射，也无极昼、极夜现象',
    climateFeature: '获得的太阳光热比热带少、比寒带多，四季变化比较明显（我国大部分地区位于此带）',
  },
  {
    id: 'torrid',
    name: '热带',
    latMin: -AXIAL_TILT_DEG,
    latMax: AXIAL_TILT_DEG,
    rangeLabel: '23.5°S — 23.5°N（南北回归线之间）',
    colorHex: 0xf97316,
    cssColor: '#f97316',
    sunlightFeature: '一年中有太阳直射现象，正午太阳高高悬在空中',
    climateFeature: '获得的太阳光热最多，气候终年炎热',
  },
  {
    id: 'south-temperate',
    name: '南温带',
    latMin: -POLAR_CIRCLE_DEG,
    latMax: -AXIAL_TILT_DEG,
    rangeLabel: '23.5°S — 66.5°S（南回归线至南极圈）',
    colorHex: 0x10b981,
    cssColor: '#10b981',
    sunlightFeature: '既无太阳直射，也无极昼、极夜现象',
    climateFeature: '获得的太阳光热适中，四季变化明显，季节与北温带相反',
  },
  {
    id: 'south-frigid',
    name: '南寒带',
    latMin: -90,
    latMax: -POLAR_CIRCLE_DEG,
    rangeLabel: '66.5°S — 90°S（南极圈以南）',
    colorHex: 0x60a5fa,
    cssColor: '#60a5fa',
    sunlightFeature: '阳光斜射厉害，有极昼、极夜现象，无太阳直射',
    climateFeature: '获得的太阳光热最少，气候终年严寒',
  },
] as const

/** 按纬度判定所属五带 */
export function getClimateZoneByLat(lat: number): ClimateZoneMeta {
  if (lat >= POLAR_CIRCLE_DEG) return FIVE_ZONES[0]
  if (lat > AXIAL_TILT_DEG) return FIVE_ZONES[1]
  if (lat >= -AXIAL_TILT_DEG) return FIVE_ZONES[2]
  if (lat > -POLAR_CIRCLE_DEG) return FIVE_ZONES[3]
  return FIVE_ZONES[4]
}

export type ThemeId = 'globe-grid' | 'earth-motion' | 'map-reading' | 'terrain-contour'

export type DemoViewId =
  | 'globe-lines'
  | 'hemispheres'
  | 'grid-locator'
  | 'rotation-day-night'
  | 'revolution-seasons'
  | 'five-zones'
  | 'campus-map'
  | 'scale-compare'
  | 'contour-parts'
  | 'hypsometric-landforms'
  | 'terrain-profile'

export interface DemoViewMeta {
  id: DemoViewId
  themeId: ThemeId
  shortTitle: string
  title: string
  textbookRefs: string
  /** 当前阶段是否已实现（阶段 1 实现 ①②③④，其余先以清晰预览占位） */
  implemented: boolean
  summary: string
  detail: string
}

export interface ThemeMeta {
  id: ThemeId
  shortTitle: string
  title: string
  chapterPages: string
  defaultViewId: DemoViewId
}

export const THEMES: readonly ThemeMeta[] = [
  {
    id: 'globe-grid',
    shortTitle: '地球与经纬网',
    title: '第一节 地球和地球仪',
    chapterPages: 'P2—10',
    defaultViewId: 'globe-lines',
  },
  {
    id: 'earth-motion',
    shortTitle: '地球的运动',
    title: '第二节 地球的运动',
    chapterPages: 'P11—15',
    defaultViewId: 'rotation-day-night',
  },
  {
    id: 'map-reading',
    shortTitle: '地图的阅读',
    title: '第三节 地图的阅读',
    chapterPages: 'P16—23',
    defaultViewId: 'campus-map',
  },
  {
    id: 'terrain-contour',
    shortTitle: '地形与等高线',
    title: '第四节 地形图的判读',
    chapterPages: 'P24—28',
    defaultViewId: 'contour-parts',
  },
] as const

export const DEMO_VIEWS: readonly DemoViewMeta[] = [
  // 主题 1：地球与经纬网
  {
    id: 'globe-lines',
    themeId: 'globe-grid',
    shortTitle: '经纬线',
    title: '地球仪与经纬线',
    textbookRefs: '图 1.4、1.6、1.9（P5—7）',
    implemented: true,
    summary: '地轴是人们假想的轴；纬线指示东西方向，经线连接南北两极并指示南北方向。',
    detail:
      '赤道是 0° 纬线，也是最大的纬线圈；本初子午线是 0° 经线，向东向西各分 180°。全球按纬度 0°—30°、30°—60°、60°—90° 划分为低、中、高纬度地区。',
  },
  {
    id: 'hemispheres',
    themeId: 'globe-grid',
    shortTitle: '半球划分',
    title: '南北半球与东西半球',
    textbookRefs: '图 1.8、1.11（P7—8）',
    implemented: true,
    summary: '赤道把地球分为南北半球；20°W 和 160°E 组成的经线圈把地球分为东西半球。',
    detail:
      '不用 0° 和 180° 划分东西半球，是因为 20°W 与 160°E 穿过的陆地更少，尽量避免把非洲和欧洲的一些国家切开。注意区分“东西经度”与“东西半球”：如 10°W 属于西经，但在东半球。',
  },
  {
    id: 'grid-locator',
    themeId: 'globe-grid',
    shortTitle: '经纬网定位',
    title: '利用经纬网定位',
    textbookRefs: '图 1.12—1.13、活动（P9—10）',
    implemented: true,
    summary: '轻点地球表面任意位置，查看交点处的经度、纬度、所属半球与纬度带。',
    detail:
      '地球表面任一地点的位置都是某条经线和某条纬线的交点。可以先试试教材中的台风“梅花”（11.7°N, 135.0°E）和天津、上海、伦敦、纽约、悉尼等示例点。',
  },

  // 主题 2：地球的运动
  {
    id: 'rotation-day-night',
    themeId: 'earth-motion',
    shortTitle: '自转昼夜',
    title: '地球自转与昼夜交替',
    textbookRefs: '图 1.14、1.16—1.17（P11—13）',
    implemented: true,
    summary: '地球绕地轴自西向东自转一周约 24 小时，太阳每次只能照亮地球的一半。',
    detail:
      '被照亮的半球是白昼，背对太阳的半球是黑夜，交界处是晨昏线。拖动时间滑块或播放，可以观察同一时刻北京与纽约的昼夜及时间差异；切换北极/南极上空俯视可直观看清“北逆南顺”。',
  },
  {
    id: 'revolution-seasons',
    themeId: 'earth-motion',
    shortTitle: '公转四季',
    title: '公转与四季变化',
    textbookRefs: '图 1.18、1.20（P13—15）',
    implemented: true,
    summary: '地球自西向东公转一周约一年，公转时地轴倾斜 23.5° 且空间指向保持不变。',
    detail:
      '由于地轴倾斜方向不变，太阳直射点在南北回归线（23.5°N—23.5°S）之间来回移动，造成四季变化与极昼极夜；南北半球季节始终相反。可切换“地球特写”在手机上近距离观察直射点与极圈。',
  },
  {
    id: 'five-zones',
    themeId: 'earth-motion',
    shortTitle: '五带',
    title: '地球上的五带',
    textbookRefs: '图 1.19（P14）',
    implemented: true,
    summary: '根据各地获得太阳光热的多少，以南北纬 23.5° 和 66.5° 为界把地球表面划分为五带。',
    detail:
      '热带终年炎热且有太阳直射；南北温带四季变化明显（我国大部分位于北温带）；南北寒带终年寒冷且有极昼极夜。可直接轻点地球或下方按钮高亮查看各带特征。',
  },

  // 主题 3：地图的阅读
  {
    id: 'campus-map',
    themeId: 'map-reading',
    shortTitle: '校园地图',
    title: '地图三要素与指向标',
    textbookRefs: '图 1.22—1.23、1.25、1.28（P16—19）',
    implemented: true,
    summary: '比例尺、方向和图例是地图的“语言”。在有指向标的地图上，要按指向标判读方向。',
    detail:
      '拖动旋转滑块观察指向标与地图同步转动：地图旋转后不可再按屏幕“上北下南”直猜方向。双指缩放或点 +/- 可观察线段比例尺与数字比例尺联动；点选图上建筑或下方图例可相互高亮，也可开启两点量算距离与方位。',
  },
  {
    id: 'scale-compare',
    themeId: 'map-reading',
    shortTitle: '比例尺对比',
    title: '比例尺与范围详略',
    textbookRefs: '图 1.29、1.31—1.32（P20、P22）',
    implemented: true,
    summary: '图幅相同时：比例尺越大，表示的范围越小，内容越详细；比例尺越小，范围越大，内容越简略。',
    detail:
      '依次在“城区略图 → 校园周边 → 校园内部”间切换，注意画框大小不变而图内数字比例尺分母逐渐变小（比例尺变大），红框展示了下一档地图所覆盖的区域，帮助理解按出行需要选择适用地图。',
  },

  // 主题 4：地形与等高线
  {
    id: 'contour-parts',
    themeId: 'terrain-contour',
    shortTitle: '等高线与部位',
    title: '海拔、等高线与山体部位',
    textbookRefs: '图 1.34—1.37（P24—26）',
    implemented: true,
    summary: '海拔以海平面为 0 米参照；把海拔相同的点连成线就是等高线，坡陡线密、坡缓线疏。',
    detail:
      '可在同源 3D 立体与等高线平面间自由切换，开启“水平切面”观察不同海拔切面投影出等高线的原理；点选山峰、山脊、山谷、陡崖可对照教材 P25 图 1.36 的判读规律，并可在平面图上选甲乙两点计算相对高度。',
  },
  {
    id: 'hypsometric-landforms',
    themeId: 'terrain-contour',
    shortTitle: '分层设色',
    title: '分层设色与五种陆地地形',
    textbookRefs: '图 1.42（P26—27）',
    implemented: true,
    summary: '在等高线与等深线地形图上按不同高度范围着色，即分层设色地形图，读色必须对照高度表。',
    detail:
      '陆地表面有高原、山地、丘陵、平原、盆地五种基本地形。对比 3D 立体模型与平面分层设色图及高度表，点选各标签即可查看教材 P26—27 对海拔高度与起伏形态的界定。',
  },
  {
    id: 'terrain-profile',
    themeId: 'terrain-contour',
    shortTitle: '地形剖面',
    title: '地形剖面图',
    textbookRefs: '图 1.43（P28）',
    implemented: true,
    summary: '地形剖面图是沿等高线地形图某条直线下切显露出来的垂直剖面，能更直观看出沿线高低起伏。',
    detail:
      '拖动上方等高线图中的 A、B 端点调整剖切线，红虚线演示把直线与等高线/等深线的交点一一向下投射到对应海拔平行线上，再连成平滑剖面曲线（呼应教材 P28 图 1.43）。轻点剖面曲线可同步定位上方地图点。',
  },
] as const

export function getViewsByTheme(themeId: ThemeId): DemoViewMeta[] {
  return DEMO_VIEWS.filter((v) => v.themeId === themeId)
}

export function getViewMeta(viewId: DemoViewId): DemoViewMeta {
  const found = DEMO_VIEWS.find((v) => v.id === viewId)
  if (!found) {
    throw new Error(`Unknown demo view: ${viewId}`)
  }
  return found
}

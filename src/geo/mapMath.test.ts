import { describe, expect, it } from 'vitest'
import {
  CAMPUS_LANDMARKS,
  CAMPUS_SIZE,
  SCALE_COMPARE_LEVELS,
  computeScaleBar,
  getGeographicDirection,
  getMapDistanceCm,
  getRealDistanceMeters,
  getScreenVisualDirection,
} from './mapMath'

describe('地图阅读：指向标、比例尺与同图幅对比 Golden Cases', () => {
  it('地图旋转 90° 后，真实地理方向按指向标保持不变，但屏幕视觉方向改变', () => {
    const gate = CAMPUS_LANDMARKS.find((l) => l.id === 'gate')!
    const library = CAMPUS_LANDMARKS.find((l) => l.id === 'library')!
    const stadium = CAMPUS_LANDMARKS.find((l) => l.id === 'stadium')!

    // 图书馆在大门东北方向，运动场在大门东北/正东偏北（按坐标 x:76->185, y:257->200 => 东北）
    expect(getGeographicDirection(gate.center, library.center)).toBe('正北')
    expect(getGeographicDirection(gate.center, stadium.center)).toBe('东北')

    // 顺时针旋转地图 90° 后，真实方向仍按指向标判定为正北，但屏幕上看起来在正东（右侧）
    expect(getGeographicDirection(gate.center, library.center)).toBe('正北')
    expect(getScreenVisualDirection(gate.center, library.center, 90)).toBe('正东')
    expect(getScreenVisualDirection(gate.center, library.center, 180)).toBe('正南')
  })

  it('线段比例尺与数字比例尺随缩放联动一致', () => {
    // 放大（metersPerCssPx 变小）时，数字比例尺分母变小（比例尺变大）
    const zoomedOut = computeScaleBar(2.0)
    const zoomedIn = computeScaleBar(0.5)

    expect(zoomedIn.denominator).toBeLessThan(zoomedOut.denominator)
    // 线段像素宽度严格等于 meters / metersPerCssPx
    expect(zoomedOut.widthPx).toBeCloseTo(zoomedOut.meters / 2.0, 5)
    expect(zoomedIn.widthPx).toBeCloseTo(zoomedIn.meters / 0.5, 5)
  })

  it('同图幅三档切换时，表示范围越大则数字比例尺分母越大（比例尺越小）', () => {
    const viewportWidthPx = 320
    const scales = SCALE_COMPARE_LEVELS.map((lvl) =>
      computeScaleBar(lvl.spanWidthMeters / viewportWidthPx),
    )
    // 城区略图分母 > 校园周边分母 > 校园内部分母
    expect(scales[0].denominator).toBeGreaterThan(scales[1].denominator)
    expect(scales[1].denominator).toBeGreaterThan(scales[2].denominator)
  })

  it('校园两点实地直线距离计算精确，且重合点返回“同一点”不误判正南', () => {
    const d = getRealDistanceMeters({ x: 0, y: 0 }, { x: 60, y: 80 })
    expect(d).toBeCloseTo(100, 6)

    const canteen = CAMPUS_LANDMARKS.find((l) => l.id === 'canteen')!
    expect(getGeographicDirection(canteen.center, canteen.center)).toBe('同一点')
    expect(getScreenVisualDirection(canteen.center, canteen.center, 0)).toBe('同一点')
    expect(getScreenVisualDirection(canteen.center, canteen.center, 135)).toBe('同一点')
  })

  it('数字比例尺与图上距离严格同源，按课本公式反向换算实地距离与页面显示一致', () => {
    const gate = CAMPUS_LANDMARKS.find((l) => l.id === 'gate')!
    const library = CAMPUS_LANDMARKS.find((l) => l.id === 'library')!
    const stadium = CAMPUS_LANDMARKS.find((l) => l.id === 'stadium')!
    const pairs = [
      [gate, library],
      [gate, stadium],
    ] as const

    // 覆盖 320×844 手机视口下 1.0× ~ 3.2× 多档缩放（含审查复现的 3.2× 场景）
    const basePxPerMeter = Math.min((320 * 0.84) / CAMPUS_SIZE.width, (844 * 0.84) / CAMPUS_SIZE.height)
    for (const zoom of [1.0, 1.5, 2.2, 3.2]) {
      const mpp = 1 / (basePxPerMeter * zoom)
      const scale = computeScaleBar(mpp, 84)
      for (const [a, b] of pairs) {
        const realMeters = getRealDistanceMeters(a.center, b.center)
        const cm = getMapDistanceCm(a.center, b.center, mpp)
        // 未舍入图上距离 × 展示比例尺分母 ÷ 100 应与实地距离几乎完全一致（分母整数取整误差 < 0.2m）
        const exactBackCalc = (cm * scale.denominator) / 100
        expect(Math.abs(exactBackCalc - realMeters)).toBeLessThan(0.2)

        // 学生拿界面保留 1 位小数的图上距离套公式验算，误差不超过 0.05cm 展示舍入上限
        const displayedCm = Number(cm.toFixed(1))
        const studentBackCalc = (displayedCm * scale.denominator) / 100
        const maxDisplayRoundTolerance = (0.05 * scale.denominator) / 100 + 0.5
        expect(Math.abs(studentBackCalc - Math.round(realMeters))).toBeLessThanOrEqual(
          maxDisplayRoundTolerance,
        )
      }
    }
  })
})

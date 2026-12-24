import { describe, expect, it } from 'vitest'
import {
  getScreenLabelRect,
  layoutTerrainScreenLabels,
  type ScreenLabelBox,
} from './terrainLabelLayout'

function makeBox(partial: Partial<ScreenLabelBox> & { anchorX: number; anchorY: number }): ScreenLabelBox {
  const baseCx = partial.baseCx ?? 0.5
  const baseCy = partial.baseCy ?? -0.4
  return {
    priority: partial.priority ?? 2,
    anchorX: partial.anchorX,
    anchorY: partial.anchorY,
    pxW: partial.pxW ?? 82,
    pxH: partial.pxH ?? 23,
    baseCx,
    baseCy,
    cx: partial.cx ?? baseCx,
    cy: partial.cy ?? baseCy,
  }
}

describe('3D 地形标签屏幕空间避让与边界限制', () => {
  it('左下角边缘两个相邻测点（甲 -163m / 乙 -183m）既不超出左边界也互不重叠', () => {
    const viewW = 390
    const viewH = 593
    // 复现审查场景：画布左边界在 -195，甲在左起 36px (-159)，乙在左起 20px (-175)
    const boxA = makeBox({ anchorX: -viewW / 2 + 36, anchorY: -180, pxW: 82, pxH: 23, priority: 2 })
    const boxB = makeBox({ anchorX: -viewW / 2 + 20, anchorY: -190, pxW: 83, pxH: 23, priority: 2 })

    layoutTerrainScreenLabels([boxA, boxB], viewW, viewH)

    const rA = getScreenLabelRect(boxA)
    const rB = getScreenLabelRect(boxB)
    const minX = -viewW / 2 + 6
    const maxX = viewW / 2 - 6

    // 两个标签均完整留在屏幕左右安全边距内（不再出现 -5px / -21.5px 裁切）
    expect(rA.left).toBeGreaterThanOrEqual(minX - 0.5)
    expect(rB.left).toBeGreaterThanOrEqual(minX - 0.5)
    expect(rA.right).toBeLessThanOrEqual(maxX + 0.5)
    expect(rB.right).toBeLessThanOrEqual(maxX + 0.5)

    // 两个矩形互不重叠
    const overlapX = Math.min(rA.right, rB.right) - Math.max(rA.left, rB.left)
    const overlapY = Math.min(rA.top, rB.top) - Math.max(rA.bottom, rB.bottom)
    expect(overlapX <= 0 || overlapY <= 0).toBe(true)
  })

  it('陡崖附近高优先级高亮标签保持稳定，低优先级测点标签自动错开', () => {
    const peak = makeBox({ anchorX: 55, anchorY: 10, pxW: 114, pxH: 24, priority: 6 })
    const pointB = makeBox({ anchorX: 72, anchorY: 2, pxW: 72, pxH: 23, priority: 2 })
    const beforePeak = getScreenLabelRect(peak)

    layoutTerrainScreenLabels([peak, pointB], 390, 593)

    const rPeak = getScreenLabelRect(peak)
    const rB = getScreenLabelRect(pointB)
    // 高优先级未触边标签保持不动
    expect(rPeak.left).toBeCloseTo(beforePeak.left, 4)
    expect(rPeak.bottom).toBeCloseTo(beforePeak.bottom, 4)
    // 两矩形之间至少留出净空不重叠
    const overlapX = Math.min(rPeak.right, rB.right) - Math.max(rPeak.left, rB.left)
    const overlapY = Math.min(rPeak.top, rB.top) - Math.max(rPeak.bottom, rB.bottom)
    expect(overlapX <= 0 || overlapY <= 0).toBe(true)
  })

  it('放大后已移出画布外远处的测点标签不会被强行吸附到屏幕边缘', () => {
    const farOutside = makeBox({ anchorX: -400, anchorY: 0, pxW: 80, pxH: 23 })
    layoutTerrainScreenLabels([farOutside], 390, 593)

    expect(farOutside.cx).toBe(farOutside.baseCx)
    expect(farOutside.cy).toBe(farOutside.baseCy)
  })

  it('山峰附近三个相邻标签（山峰 / 甲 / 乙）自动多方向散开，零重叠且全在视口内', () => {
    const viewW = 390
    const viewH = 593
    // 复现审查场景：pointA=(0.27,-0.04)、pointB=(0.41,-0.04) 与主峰 (0.34,-0.04) 邻近投影
    const peak = makeBox({ anchorX: 54, anchorY: 41.5, pxW: 84, pxH: 23, priority: 6, baseCy: -0.32 })
    const pointA = makeBox({ anchorX: 43, anchorY: 1.5, pxW: 73, pxH: 24, priority: 2, baseCy: -0.4 })
    const pointB = makeBox({ anchorX: 65, anchorY: 28.5, pxW: 73, pxH: 23, priority: 2, baseCy: -0.4 })
    const boxes = [peak, pointA, pointB]

    layoutTerrainScreenLabels(boxes, viewW, viewH)

    const rects = boxes.map(getScreenLabelRect)
    for (const r of rects) {
      expect(r.left).toBeGreaterThanOrEqual(-viewW / 2 + 5.5)
      expect(r.right).toBeLessThanOrEqual(viewW / 2 - 5.5)
      expect(r.bottom).toBeGreaterThanOrEqual(-viewH / 2 + 5.5)
      expect(r.top).toBeLessThanOrEqual(viewH / 2 - 5.5)
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const ox = Math.min(rects[i].right, rects[j].right) - Math.max(rects[i].left, rects[j].left)
        const oy = Math.min(rects[i].top, rects[j].top) - Math.max(rects[i].bottom, rects[j].bottom)
        expect(ox <= 0 || oy <= 0).toBe(true)
      }
    }
  })

  it('四个标签高度集中在同一小区域且靠近右边缘时，仍全部留在视口内且两两互不重叠', () => {
    const viewW = 390
    const viewH = 593
    const boxes = [
      makeBox({ anchorX: 150, anchorY: 20, pxW: 84, pxH: 24, priority: 6, baseCy: -0.32 }),
      makeBox({ anchorX: 158, anchorY: 14, pxW: 74, pxH: 23, priority: 2, baseCy: -0.4 }),
      makeBox({ anchorX: 144, anchorY: 8, pxW: 74, pxH: 23, priority: 2, baseCy: -0.4 }),
      makeBox({ anchorX: 162, anchorY: 2, pxW: 76, pxH: 23, priority: 1, baseCy: -0.32 }),
    ]

    layoutTerrainScreenLabels(boxes, viewW, viewH)

    const rects = boxes.map(getScreenLabelRect)
    for (const r of rects) {
      expect(r.left).toBeGreaterThanOrEqual(-viewW / 2 + 5.5)
      expect(r.right).toBeLessThanOrEqual(viewW / 2 - 5.5)
      expect(r.bottom).toBeGreaterThanOrEqual(-viewH / 2 + 5.5)
      expect(r.top).toBeLessThanOrEqual(viewH / 2 - 5.5)
    }
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        const ox = Math.min(rects[i].right, rects[j].right) - Math.max(rects[i].left, rects[j].left)
        const oy = Math.min(rects[i].top, rects[j].top) - Math.max(rects[i].bottom, rects[j].bottom)
        expect(ox <= 0 || oy <= 0).toBe(true)
      }
    }
  })
})

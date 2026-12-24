export interface ScreenLabelBox {
  priority: number
  /** 锚点在以屏幕中心为原点的像素坐标（向右为正） */
  anchorX: number
  /** 锚点在以屏幕中心为原点的像素坐标（向上为正） */
  anchorY: number
  pxW: number
  pxH: number
  /** Sprite.center.x 基准值（默认 0.5） */
  baseCx: number
  /** Sprite.center.y 基准值（默认 -0.32 或 -0.4） */
  baseCy: number
  /** 经避让与边界限制后的当前 center.x */
  cx: number
  /** 经避让与边界限制后的当前 center.y */
  cy: number
}

export interface LabelRect {
  left: number
  right: number
  bottom: number
  top: number
}

export function getScreenLabelRect(b: ScreenLabelBox): LabelRect {
  const left = b.anchorX - b.cx * b.pxW
  const bottom = b.anchorY - b.cy * b.pxH
  return {
    left,
    right: left + b.pxW,
    bottom,
    top: bottom + b.pxH,
  }
}

function calcOverlapArea(a: LabelRect, b: LabelRect, gap = 0): number {
  const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left) + gap
  const oy = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom) + gap
  return ox > 0 && oy > 0 ? ox * oy : 0
}

function clampRectToViewport(
  left: number,
  bottom: number,
  pxW: number,
  pxH: number,
  minX: number,
  maxX: number,
  minY: number,
  maxY: number,
): LabelRect {
  const maxLeft = maxX - pxW
  const maxBottom = maxY - pxH
  const clampedLeft =
    maxLeft >= minX ? Math.max(minX, Math.min(maxLeft, left)) : (minX + maxX - pxW) / 2
  const clampedBottom =
    maxBottom >= minY ? Math.max(minY, Math.min(maxBottom, bottom)) : (minY + maxY - pxH) / 2
  return {
    left: clampedLeft,
    right: clampedLeft + pxW,
    bottom: clampedBottom,
    top: clampedBottom + pxH,
  }
}

/**
 * 纯屏幕空间地形标签布局求解器（多方向候选槽位 + 贴靠避让 + 视口边界限制）：
 * 1. 按优先级（高亮部位 / 甲乙测点优先）依次放置标签，高优先级标签先锁定位置；
 * 2. 对锚点处于画布可见范围内的标签，基于 8 方位候选槽位与已放置标签的紧邻边界位，
 *    按“视口内 -> 零重叠 -> 留足间距 -> 离原锚点最近 -> 最小重叠面积”顺序择优；
 * 3. 锚点已移出画布外远处的标签保持默认偏移不动，避免放大后画布外测点被强行吸边。
 */
export function layoutTerrainScreenLabels(
  boxes: ScreenLabelBox[],
  viewW: number,
  viewH: number,
  options: { edgePadding?: number; labelGap?: number } = {},
): void {
  if (boxes.length === 0 || viewW <= 0 || viewH <= 0) return

  const edgePadding = options.edgePadding ?? 6
  const labelGap = options.labelGap ?? 4

  const minX = -viewW / 2 + edgePadding
  const maxX = viewW / 2 - edgePadding
  const minY = -viewH / 2 + edgePadding
  const maxY = viewH / 2 - edgePadding

  // 高优先级（高亮部位 / 甲乙测点）与屏幕上方标签先锁定位置，保证顺序稳定不抖动
  boxes.sort((a, b) => b.priority - a.priority || b.anchorY - a.anchorY)

  const placed: LabelRect[] = []

  const evaluateCandidate = (
    rect: LabelRect,
    baseLeft: number,
    baseBottom: number,
    maxDistX: number,
    maxDistY: number,
  ) => {
    let rawOverlap = 0
    let gapOverlap = 0
    for (const other of placed) {
      rawOverlap += calcOverlapArea(rect, other, 0)
      gapOverlap += calcOverlapArea(rect, other, labelGap)
    }
    const dx = rect.left - baseLeft
    const dy = rect.bottom - baseBottom
    const outOfSoftBound = Math.abs(dx) > maxDistX || Math.abs(dy) > maxDistY ? 1 : 0
    const dist = Math.hypot(dx, dy)
    return { rect, rawOverlap, gapOverlap, outOfSoftBound, dist }
  }

  for (const cur of boxes) {
    // 仅对锚点处于画布可见范围内的标签做避让与边缘限制，避免放大后画布外测点被强行吸边
    if (
      cur.anchorX < -viewW / 2 - 12 ||
      cur.anchorX > viewW / 2 + 12 ||
      cur.anchorY < -viewH / 2 - 12 ||
      cur.anchorY > viewH / 2 + 12
    ) {
      cur.cx = cur.baseCx
      cur.cy = cur.baseCy
      continue
    }

    const baseLeft = cur.anchorX - cur.baseCx * cur.pxW
    const baseBottom = cur.anchorY - cur.baseCy * cur.pxH
    const maxDistX = Math.max(cur.pxW * 1.5, 120)
    const maxDistY = Math.max(cur.pxH * 3.2, 82)
    const hardDistX = maxDistX * 1.5
    const hardDistY = maxDistY * 1.5

    // 快路径：若默认基准位经视口裁剪后与已放置标签完全不冲突，直接采用
    const defaultRect = clampRectToViewport(
      baseLeft,
      baseBottom,
      cur.pxW,
      cur.pxH,
      minX,
      maxX,
      minY,
      maxY,
    )
    let best = evaluateCandidate(defaultRect, baseLeft, baseBottom, maxDistX, maxDistY)
    if (best.rawOverlap === 0 && best.gapOverlap === 0) {
      cur.cx = (cur.anchorX - best.rect.left) / cur.pxW
      cur.cy = (cur.anchorY - best.rect.bottom) / cur.pxH
      placed.push(best.rect)
      continue
    }

    // 生成多方向候选位：一环/二环 8 方位 + 紧贴各已放置标签边界的精准槽位
    const stepY = cur.pxH + labelGap
    const padSide = 8
    const candidates: Array<[number, number]> = [
      // 一环 8 方位（上、右上、左上、右、左、右下、左下、下）
      [baseLeft, baseBottom + stepY],
      [cur.anchorX + padSide, baseBottom],
      [cur.anchorX - cur.pxW - padSide, baseBottom],
      [cur.anchorX + padSide, cur.anchorY - cur.pxH * 0.5],
      [cur.anchorX - cur.pxW - padSide, cur.anchorY - cur.pxH * 0.5],
      [cur.anchorX + padSide, cur.anchorY - cur.pxH - padSide],
      [cur.anchorX - cur.pxW - padSide, cur.anchorY - cur.pxH - padSide],
      [baseLeft, cur.anchorY - cur.pxH - padSide],
      // 二环外扩（应对 3~4 个标签同时集中在山峰附近）
      [baseLeft, baseBottom + stepY * 2],
      [baseLeft, cur.anchorY - cur.pxH - padSide - stepY],
      [cur.anchorX + padSide, baseBottom + stepY],
      [cur.anchorX - cur.pxW - padSide, baseBottom + stepY],
      [cur.anchorX + padSide, cur.anchorY - cur.pxH - padSide - stepY],
      [cur.anchorX - cur.pxW - padSide, cur.anchorY - cur.pxH - padSide - stepY],
    ]

    // 动态贴靠已放置矩形的四周（精准贴边且留出 labelGap 净空，避免过度外飘）
    for (const p of placed) {
      const aboveY = p.top + labelGap
      const belowY = p.bottom - labelGap - cur.pxH
      const rightX = p.right + labelGap
      const leftX = p.left - labelGap - cur.pxW
      candidates.push(
        [baseLeft, aboveY],
        [p.left, aboveY],
        [p.right - cur.pxW, aboveY],
        [baseLeft, belowY],
        [p.left, belowY],
        [p.right - cur.pxW, belowY],
        [rightX, baseBottom],
        [rightX, p.bottom],
        [rightX, cur.anchorY - cur.pxH * 0.5],
        [rightX, aboveY],
        [rightX, belowY],
        [leftX, baseBottom],
        [leftX, p.bottom],
        [leftX, cur.anchorY - cur.pxH * 0.5],
        [leftX, aboveY],
        [leftX, belowY],
      )
    }

    for (const [candLeft, candBottom] of candidates) {
      const rect = clampRectToViewport(
        candLeft,
        candBottom,
        cur.pxW,
        cur.pxH,
        minX,
        maxX,
        minY,
        maxY,
      )
      // 跳过偏离原锚点过远的候选，保持标签与地形测点的视觉归属感
      if (
        Math.abs(rect.left - baseLeft) > hardDistX ||
        Math.abs(rect.bottom - baseBottom) > hardDistY
      ) {
        continue
      }

      const score = evaluateCandidate(rect, baseLeft, baseBottom, maxDistX, maxDistY)
      const isBetter =
        score.rawOverlap < best.rawOverlap - 1e-3 ||
        (Math.abs(score.rawOverlap - best.rawOverlap) <= 1e-3 &&
          (score.gapOverlap < best.gapOverlap - 1e-3 ||
            (Math.abs(score.gapOverlap - best.gapOverlap) <= 1e-3 &&
              (score.outOfSoftBound < best.outOfSoftBound ||
                (score.outOfSoftBound === best.outOfSoftBound && score.dist < best.dist - 1e-3)))))

      if (isBetter) {
        best = score
      }
    }

    cur.cx = (cur.anchorX - best.rect.left) / cur.pxW
    cur.cy = (cur.anchorY - best.rect.bottom) / cur.pxH
    placed.push(best.rect)
  }
}

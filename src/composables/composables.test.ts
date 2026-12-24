import { describe, expect, it } from 'vitest'
import { CAMPUS_LANDMARKS } from '@/geo/mapMath'
import { useCampusMap } from './useCampusMap'
import { useTerrainDemo } from './useTerrainDemo'

describe('跨状态交互与教学摘要同步', () => {
  it('校园地图方位测距禁止起点与终点重合，连续点击同一地标不产生“正南方 · 约 0m”', () => {
    const { mapState, pickLandmark, setMeasurePair, getLiveNote } = useCampusMap()
    const canteen = CAMPUS_LANDMARKS.find((l) => l.id === 'canteen')!
    const lab = CAMPUS_LANDMARKS.find((l) => l.id === 'lab')!

    // 初始 measureFromId='gate', measureToId='library', measurePickStep='to'
    pickLandmark(canteen)
    expect(mapState.measureToId).toBe('canteen')
    expect(mapState.measurePickStep).toBe('from')

    // 再次点击食堂（试图将起点也设为食堂）：应被忽略，起终点保持不同
    pickLandmark(canteen)
    expect(mapState.measureFromId).toBe('gate')
    expect(mapState.measureToId).toBe('canteen')
    expect(mapState.measureFromId).not.toBe(mapState.measureToId)
    expect(getLiveNote('campus-map')).not.toContain('约 0m')

    // 选中另一不同地标作为起点后可正常更新，且再点该地标也不能覆盖终点
    pickLandmark(lab)
    expect(mapState.measureFromId).toBe('lab')
    expect(mapState.measurePickStep).toBe('to')
    pickLandmark(lab)
    expect(mapState.measureToId).toBe('canteen')

    // 快捷设定也不允许起终点相同
    setMeasurePair('canteen', 'canteen')
    expect(mapState.measureFromId).not.toBe(mapState.measureToId)
  })

  it('地形模块关闭甲乙高差或切换 2D/3D 后，教学摘要严格与当前可见功能一致', () => {
    const { terrainState, pickPoint3D, selectMountainPart, getLiveNote } = useTerrainDemo()

    // 1. 开启甲乙高差且取消山体部位高亮 -> 显示甲乙相对高度
    selectMountainPart(null)
    expect(getLiveNote('contour-parts')).toContain('甲乙相对高度')

    // 2. 关闭甲乙高差且无部位高亮、无单点拾取 -> 不再残留旧的甲乙相对高度
    terrainState.comparePointsEnabled = false
    const note3dIdle = getLiveNote('contour-parts')
    expect(note3dIdle).not.toContain('甲乙相对高度')
    expect(note3dIdle).toContain('轻点 3D 山体')

    // 3. 3D 模式下拾取地表单点 -> 显示地表拾取点海拔
    pickPoint3D('contour-parts', { x: -0.45, z: 0.1 })
    expect(getLiveNote('contour-parts')).toContain('地表拾取点海拔')

    // 4. 切换到 2D 等高线平面图（无单点渲染与拾取能力）-> 不残留 3D 单点摘要，显示 2D 引导
    terrainState.displayMode = '2d'
    const note2dIdle = getLiveNote('contour-parts')
    expect(note2dIdle).not.toContain('地表拾取点')
    expect(note2dIdle).not.toContain('甲乙相对高度')
    expect(note2dIdle).toContain('等高线')

    // 5. 在 2D 下重新开启甲乙高差 -> 恢复显示保留的甲乙相对高度
    terrainState.comparePointsEnabled = true
    expect(getLiveNote('contour-parts')).toContain('甲乙相对高度')

    // 6. 开启水平切面 -> 最高优先级显示切面海拔
    terrainState.sliceEnabled = true
    terrainState.sliceElevation = 300
    expect(getLiveNote('contour-parts')).toContain('水平切面 300m')
  })
})

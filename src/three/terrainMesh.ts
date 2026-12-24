import * as THREE from 'three'
import {
  FIVE_LANDFORMS,
  FIVE_LANDFORMS_CONTOUR_LEVELS,
  MOUNTAIN_CONTOUR_LEVELS,
  MOUNTAIN_PARTS,
  TERRAIN_SPAN_METERS,
  extractContourLevels,
  getHypsometricBand,
  getTerrainElevation,
  type TerrainModelId,
  type TerrainPoint,
} from '@/geo/terrain'
import { createTextSprite, disposeObject3D } from './earthPrimitives'

export interface TerrainVisualConfig {
  modelId: TerrainModelId
  /** 3D 水平半宽（世界空间：模型横跨 [-halfSize, +halfSize]） */
  halfSize: number
  /** 海拔（米）映射到 3D Y 坐标的缩放系数：worldY = elev * verticalScale */
  verticalScale: number
  /** 垂直夸张倍数（向用户标明） */
  verticalExaggeration: number
  contourLevels: readonly number[]
}

/** 两个同源模型的 3D 比例与垂直夸张参数 */
export const TERRAIN_VISUAL_CONFIGS: Record<TerrainModelId, TerrainVisualConfig> = {
  'mountain-parts': {
    modelId: 'mountain-parts',
    halfSize: 1.8,
    // 水平跨度 4000m 映射到 3.6 世界单位（0.0009 单位/米）；高度 580m 映射到 ~0.94 单位，垂直夸张约 1.8×
    verticalScale: 0.00162,
    verticalExaggeration: 1.8,
    // 3D 表面按 50m 同源等高距（含 50m 与 -100m）叠加，主等高线（100m 整数倍）更醒目
    contourLevels: MOUNTAIN_CONTOUR_LEVELS,
  },
  'five-landforms': {
    modelId: 'five-landforms',
    halfSize: 1.8,
    // 水平跨度 40000m 映射到 3.6 世界单位（0.00009 单位/米）；高度 5200m 映射到 1.04 单位，垂直夸张约 2.2×
    verticalScale: 0.0002,
    verticalExaggeration: 2.2,
    contourLevels: FIVE_LANDFORMS_CONTOUR_LEVELS,
  },
}

export interface BuiltTerrainModel {
  root: THREE.Group
  surfaceMesh: THREE.Mesh
  contourLinesGroup: THREE.Group
  slicePlane: THREE.Mesh
  sliceLineGroup: THREE.Group
  markersGroup: THREE.Group
  /** 3D 视图同步展示的甲乙两点或单点拾取标柱组 */
  comparePointsGroup: THREE.Group
  compareLabelSprites: THREE.Sprite[]
  labelSprites: THREE.Sprite[]
  config: TerrainVisualConfig
}

/**
 * 由同源高度场生成 Three.js 3D 地形网格、叠加等高线、半透明海平面、水平切面与地标标注。
 */
export function buildTerrainModel(modelId: TerrainModelId): BuiltTerrainModel {
  const cfg = TERRAIN_VISUAL_CONFIGS[modelId]
  const root = new THREE.Group()
  const labelSprites: THREE.Sprite[] = []

  // 1. 顶点着色地形网格（分段 64×64，兼顾山体轮廓光滑度与移动端流畅度）
  const segs = 64
  const size = cfg.halfSize * 2
  const geo = new THREE.PlaneGeometry(size, size, segs, segs)
  geo.rotateX(-Math.PI / 2)

  const posAttr = geo.getAttribute('position') as THREE.BufferAttribute
  const colors = new Float32Array(posAttr.count * 3)
  const colorObj = new THREE.Color()

  for (let i = 0; i < posAttr.count; i++) {
    const wx = posAttr.getX(i)
    const wz = posAttr.getZ(i)
    const nx = wx / cfg.halfSize
    const nz = wz / cfg.halfSize
    const elev = getTerrainElevation(modelId, nx, nz)
    posAttr.setY(i, elev * cfg.verticalScale)

    if (modelId === 'five-landforms') {
      // 严格按教材 P27 图 1.42 高度表着色
      const band = getHypsometricBand(elev)
      colorObj.setRGB(band.rgb[0] / 255, band.rgb[1] / 255, band.rgb[2] / 255)
    } else {
      // 综合山体采用清晰的自然绿-暖黄-岩棕过渡，方便叠加黑/白等高线看清疏密
      if (elev < 0) {
        colorObj.setHex(elev < -100 ? 0x2b7cb3 : 0x5aaae0)
      } else if (elev < 180) {
        colorObj.setHex(0x6eb863)
      } else if (elev < 340) {
        colorObj.setHex(0xa8c96b)
      } else if (elev < 470) {
        colorObj.setHex(0xd8b467)
      } else {
        colorObj.setHex(0xc68652)
      }
    }
    colors[i * 3] = colorObj.r
    colors[i * 3 + 1] = colorObj.g
    colors[i * 3 + 2] = colorObj.b
  }

  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  geo.computeVertexNormals()

  const surfaceMat = new THREE.MeshLambertMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
  })
  const surfaceMesh = new THREE.Mesh(geo, surfaceMat)
  root.add(surfaceMesh)

  // 2. 半透明海平面（0 米基准面，直观建立“海拔高出海平面”的空间参照）
  const seaPlane = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.24,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  seaPlane.rotation.x = -Math.PI / 2
  seaPlane.position.y = 0.002
  root.add(seaPlane)

  // 3. 3D 表面叠加的同源等高线（用 LineSegments 一次合批绘制，性能极佳）
  const contourLinesGroup = new THREE.Group()
  const levels = extractContourLevels(modelId, cfg.contourLevels, 60)
  for (const lvl of levels) {
    if (lvl.segments.length === 0) continue
    const pts: number[] = []
    const wy = lvl.elevation * cfg.verticalScale + 0.006
    for (const s of lvl.segments) {
      pts.push(s.x1 * cfg.halfSize, wy, s.z1 * cfg.halfSize)
      pts.push(s.x2 * cfg.halfSize, wy, s.z2 * cfg.halfSize)
    }
    const lineGeo = new THREE.BufferGeometry()
    lineGeo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
    const color =
      lvl.elevation === 0
        ? 0xf8fafc
        : lvl.isBathymetry
          ? 0xbae6fd
          : lvl.elevation % 100 === 0
            ? 0x1e293b
            : 0x475569
    const lineMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: lvl.elevation === 0 ? 0.9 : lvl.elevation % 100 === 0 ? 0.72 : 0.45,
    })
    contourLinesGroup.add(new THREE.LineSegments(lineGeo, lineMat))
  }
  root.add(contourLinesGroup)

  // 4. 水平切面（视图 ⑨ 呼应教材 P24 图 1.35：移动水平高度切面观察对应等高线）
  const slicePlane = new THREE.Mesh(
    new THREE.PlaneGeometry(size * 1.02, size * 1.02),
    new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.28,
      side: THREE.DoubleSide,
      depthWrite: false,
    }),
  )
  slicePlane.rotation.x = -Math.PI / 2
  slicePlane.visible = false
  root.add(slicePlane)

  const sliceLineGroup = new THREE.Group()
  root.add(sliceLineGroup)

  // 5. 四类山体部位 / 五种陆地地形的 3D 标点与悬浮标签
  const markersGroup = new THREE.Group()
  const items = modelId === 'mountain-parts' ? MOUNTAIN_PARTS : FIVE_LANDFORMS
  for (const item of items) {
    const elev = getTerrainElevation(modelId, item.point.x, item.point.z)
    const wx = item.point.x * cfg.halfSize
    const wz = item.point.z * cfg.halfSize
    const wy = elev * cfg.verticalScale

    const pin = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    )
    pin.position.set(wx, wy + 0.025, wz)
    pin.userData.featureId = item.id
    markersGroup.add(pin)

    const labelText = `${item.name} ${Math.round(elev)}m`
    const sprite = createTextSprite(labelText, {
      borderColor: 'rgba(250, 204, 21, 0.85)',
      fontSize: 21,
      scale: 0.118,
      occludeBackface: false,
      center: [0.5, -0.32],
    })
    sprite.position.set(wx, wy + 0.075, wz)
    sprite.userData.featureId = item.id
    sprite.userData.featureName = item.name
    sprite.userData.featurePoint = item.point
    sprite.userData.mergedByCompare = false
    sprite.userData.isTerrainLabel = true
    sprite.userData.baseCenterX = 0.5
    sprite.userData.baseCenterY = -0.32
    labelSprites.push(sprite)
    markersGroup.add(sprite)
  }
  root.add(markersGroup)

  // 5b. 3D 表面点选 / 甲乙两点相对高度同步标注层
  const comparePointsGroup = new THREE.Group()
  root.add(comparePointsGroup)

  // 6. 底座边框与指北标注，建立立体方位感
  const boxEdges = new THREE.LineLoop(
    new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-cfg.halfSize, -210 * cfg.verticalScale, -cfg.halfSize),
      new THREE.Vector3(cfg.halfSize, -210 * cfg.verticalScale, -cfg.halfSize),
      new THREE.Vector3(cfg.halfSize, -210 * cfg.verticalScale, cfg.halfSize),
      new THREE.Vector3(-cfg.halfSize, -210 * cfg.verticalScale, cfg.halfSize),
    ]),
    new THREE.LineBasicMaterial({ color: 0x475569, transparent: true, opacity: 0.7 }),
  )
  root.add(boxEdges)

  // 确认水平物理跨度被引用以校验配置一致
  void TERRAIN_SPAN_METERS[modelId]

  return {
    root,
    surfaceMesh,
    contourLinesGroup,
    slicePlane,
    sliceLineGroup,
    markersGroup,
    comparePointsGroup,
    compareLabelSprites: [],
    labelSprites,
    config: cfg,
  }
}

/**
 * 同步更新 3D 地形表面的甲乙两点或单点拾取标柱与悬浮海拔标签（返回新创建的 Sprite 供缩放管理）。
 * 仅当甲乙点与特征点坐标严格重合（误差 < 1e-6）时才合并名称为「甲 · 山峰 580m」并隐藏原特征标签；
 * 普通邻近测点保持独立名称与真实海拔，仅轻微错开垂直高度避免重叠，绝不混淆教学概念。
 */
export function updateTerrainPickedMarkers(
  model: BuiltTerrainModel,
  points: readonly { label: string; point: TerrainPoint; colorHex: number; borderColor: string }[],
): THREE.Sprite[] {
  disposeObject3D(model.comparePointsGroup)
  model.comparePointsGroup.clear()
  model.compareLabelSprites = []

  // 先恢复所有原始特征点标签，再按本轮严格重合情况按需合并隐藏
  const featureSprites: THREE.Sprite[] = []
  for (const child of model.markersGroup.children) {
    if (child instanceof THREE.Sprite && child.userData.featurePoint) {
      child.userData.mergedByCompare = false
      child.visible = true
      featureSprites.push(child)
    }
  }

  if (points.length === 0) return []

  const cfg = model.config
  const worldPositions: THREE.Vector3[] = []
  const EXACT_POINT_EPSILON = 1e-6

  for (const item of points) {
    const elev = getTerrainElevation(cfg.modelId, item.point.x, item.point.z)
    const wx = item.point.x * cfg.halfSize
    const wz = item.point.z * cfg.halfSize
    const wy = elev * cfg.verticalScale
    worldPositions.push(new THREE.Vector3(wx, wy + 0.035, wz))

    // 严格坐标重合时合并名称、隐藏原特征标签，并继承其 featureId 保持可点击高亮山体部位
    let mergedFeatureName: string | null = null
    let mergedFeatureId: string | null = null
    for (const fsp of featureSprites) {
      const fpt = fsp.userData.featurePoint as TerrainPoint
      const dx = Math.abs(item.point.x - fpt.x)
      const dz = Math.abs(item.point.z - fpt.z)
      if (dx < EXACT_POINT_EPSILON && dz < EXACT_POINT_EPSILON) {
        fsp.userData.mergedByCompare = true
        fsp.visible = false
        mergedFeatureName = fsp.userData.featureName as string
        mergedFeatureId = (fsp.userData.featureId as string | undefined) ?? null
        break
      }
    }

    // 海平面至地表点的铅垂柱，直观建立“海拔高出海平面”空间感
    const stemPts = [new THREE.Vector3(wx, 0, wz), new THREE.Vector3(wx, wy + 0.03, wz)]
    const stem = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(stemPts),
      new THREE.LineBasicMaterial({ color: item.colorHex, transparent: true, opacity: 0.85 }),
    )
    model.comparePointsGroup.add(stem)

    const sphere = new THREE.Mesh(
      new THREE.SphereGeometry(0.045, 14, 14),
      new THREE.MeshBasicMaterial({ color: item.colorHex }),
    )
    sphere.position.set(wx, wy + 0.035, wz)
    model.comparePointsGroup.add(sphere)

    const displayLabel = mergedFeatureName
      ? `${item.label} · ${mergedFeatureName} ${Math.round(elev)}m`
      : `${item.label} ${Math.round(elev)}m`
    const sp = createTextSprite(displayLabel, {
      bgColor: 'rgba(10, 17, 30, 0.90)',
      textColor: '#ffffff',
      borderColor: item.borderColor,
      fontSize: 21,
      scale: 0.122,
      occludeBackface: false,
      center: [0.5, -0.4],
    })
    sp.position.set(wx, wy + 0.095, wz)
    sp.userData.displayLabel = displayLabel
    sp.userData.isCompareMarker = true
    sp.userData.isTerrainLabel = true
    sp.userData.baseCenterX = 0.5
    sp.userData.baseCenterY = -0.4
    if (mergedFeatureId) {
      sp.userData.featureId = mergedFeatureId
    }
    model.compareLabelSprites.push(sp)
    model.comparePointsGroup.add(sp)
  }

  // 若同时有甲乙两点，绘制空间连线凸显相对高度差
  if (worldPositions.length === 2) {
    const linkGeo = new THREE.BufferGeometry().setFromPoints(worldPositions)
    const link = new THREE.Line(
      linkGeo,
      new THREE.LineBasicMaterial({ color: 0xf8fafc, transparent: true, opacity: 0.78 }),
    )
    model.comparePointsGroup.add(link)
  }

  return model.compareLabelSprites
}

/** 更新视图 ⑨ 水平切面高度与高亮切线（呼应图 1.35） */
export function updateTerrainSlice(model: BuiltTerrainModel, sliceElevation: number | null): void {
  // 清空旧切线
  for (const child of [...model.sliceLineGroup.children]) {
    if (child instanceof THREE.LineSegments) {
      child.geometry.dispose()
      ;(child.material as THREE.Material).dispose()
    }
    model.sliceLineGroup.remove(child)
  }

  if (sliceElevation === null) {
    model.slicePlane.visible = false
    return
  }

  const wy = sliceElevation * model.config.verticalScale
  model.slicePlane.position.y = wy
  model.slicePlane.visible = true

  const [lvl] = extractContourLevels(model.config.modelId, [sliceElevation], 60)
  if (!lvl || lvl.segments.length === 0) return

  const pts: number[] = []
  for (const s of lvl.segments) {
    pts.push(s.x1 * model.config.halfSize, wy + 0.01, s.z1 * model.config.halfSize)
    pts.push(s.x2 * model.config.halfSize, wy + 0.01, s.z2 * model.config.halfSize)
  }
  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3))
  const mat = new THREE.LineBasicMaterial({ color: 0xfde047 })
  model.sliceLineGroup.add(new THREE.LineSegments(geo, mat))
}

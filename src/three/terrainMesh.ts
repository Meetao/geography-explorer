import * as THREE from 'three'
import {
  FIVE_LANDFORMS,
  MOUNTAIN_PARTS,
  TERRAIN_SPAN_METERS,
  extractContourLevels,
  getHypsometricBand,
  getTerrainElevation,
  type TerrainModelId,
} from '@/geo/terrain'
import { createTextSprite } from './earthPrimitives'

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
    // 水平跨度 4000m 映射到 3.6 世界单位（0.0009 单位/米）；高度 580m 若映射到 0.92 单位则 verticalScale=0.00158，垂直夸张约 1.8×
    verticalScale: 0.00162,
    verticalExaggeration: 1.8,
    contourLevels: [-100, 0, 100, 200, 300, 400, 500],
  },
  'five-landforms': {
    modelId: 'five-landforms',
    halfSize: 1.8,
    // 水平跨度 40000m 映射到 3.6 世界单位（0.00009 单位/米）；高度 5200m 映射到 1.04 单位则 verticalScale=0.00020，垂直夸张约 2.2×
    verticalScale: 0.0002,
    verticalExaggeration: 2.2,
    contourLevels: [-200, 0, 200, 500, 1000, 2000, 3000, 5000],
  },
}

export interface BuiltTerrainModel {
  root: THREE.Group
  surfaceMesh: THREE.Mesh
  contourLinesGroup: THREE.Group
  slicePlane: THREE.Mesh
  sliceLineGroup: THREE.Group
  markersGroup: THREE.Group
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
    const color = lvl.elevation === 0 ? 0xf8fafc : lvl.isBathymetry ? 0xbae6fd : 0x1e293b
    const lineMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: lvl.elevation === 0 ? 0.9 : 0.72,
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
      scale: 0.145,
      occludeBackface: false,
      center: [0.5, -0.32],
    })
    sprite.position.set(wx, wy + 0.08, wz)
    sprite.userData.featureId = item.id
    labelSprites.push(sprite)
    markersGroup.add(sprite)
  }
  root.add(markersGroup)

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
    labelSprites,
    config: cfg,
  }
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

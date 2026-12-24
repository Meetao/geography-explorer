import * as THREE from 'three'
import { latLonToVec3 } from '@/geo/coordinates'

/**
 * 递归释放一个 Three.js Object3D 子树上的所有 Geometry、Material 与关联贴图。
 * 跳过带有 userData.shared = true 的共享贴图。
 */
export function disposeObject3D(root: THREE.Object3D): void {
  root.traverse((obj) => {
    if (
      obj instanceof THREE.Mesh ||
      obj instanceof THREE.Line ||
      obj instanceof THREE.LineSegments ||
      obj instanceof THREE.Points ||
      obj instanceof THREE.Sprite
    ) {
      obj.geometry?.dispose()
      const mat = obj.material
      if (Array.isArray(mat)) {
        for (const m of mat) disposeMaterial(m)
      } else if (mat) {
        disposeMaterial(mat)
      }
    }
  })
}

function disposeMaterial(mat: THREE.Material): void {
  const record = mat as unknown as Record<string, unknown>
  for (const key of ['map', 'alphaMap', 'bumpMap', 'normalMap', 'roughnessMap', 'emissiveMap']) {
    const tex = record[key]
    if (tex instanceof THREE.Texture && !tex.userData?.shared) {
      tex.dispose()
    }
  }
  mat.dispose()
}

/** 创建一条指定纬度的纬线圈（闭合圆） */
export function createLatitudeCircle(
  lat: number,
  radius: number,
  color: number,
  opacity = 0.85,
  segments = 64,
): THREE.LineLoop {
  const points: THREE.Vector3[] = []
  for (let i = 0; i < segments; i++) {
    const lon = -180 + (i / segments) * 360
    const p = latLonToVec3(lat, lon, radius)
    points.push(new THREE.Vector3(p.x, p.y, p.z))
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
  })
  return new THREE.LineLoop(geometry, material)
}

/** 原地更新一条纬线圈的顶点，避免反复创建/销毁 BufferGeometry */
export function updateLatitudeCirclePositions(
  line: THREE.LineLoop,
  lat: number,
  radius: number,
): void {
  const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute
  const segments = posAttr.count
  for (let i = 0; i < segments; i++) {
    const lon = -180 + (i / segments) * 360
    const p = latLonToVec3(lat, lon, radius)
    posAttr.setXYZ(i, p.x, p.y, p.z)
  }
  posAttr.needsUpdate = true
  line.geometry.computeBoundingSphere()
}

/** 创建一条指定经度的经线（连接南北两极的半圆） */
export function createLongitudeArc(
  lon: number,
  radius: number,
  color: number,
  opacity = 0.85,
  segments = 48,
): THREE.Line {
  const points: THREE.Vector3[] = []
  for (let i = 0; i <= segments; i++) {
    const lat = -90 + (i / segments) * 180
    const p = latLonToVec3(lat, lon, radius)
    points.push(new THREE.Vector3(p.x, p.y, p.z))
  }
  const geometry = new THREE.BufferGeometry().setFromPoints(points)
  const material = new THREE.LineBasicMaterial({
    color,
    transparent: opacity < 1,
    opacity,
    depthWrite: false,
  })
  return new THREE.Line(geometry, material)
}

/** 原地更新一条经线的顶点，避免反复创建/销毁 BufferGeometry */
export function updateLongitudeArcPositions(
  line: THREE.Line,
  lon: number,
  radius: number,
): void {
  const posAttr = line.geometry.getAttribute('position') as THREE.BufferAttribute
  const steps = posAttr.count - 1
  for (let i = 0; i <= steps; i++) {
    const lat = -90 + (i / steps) * 180
    const p = latLonToVec3(lat, lon, radius)
    posAttr.setXYZ(i, p.x, p.y, p.z)
  }
  posAttr.needsUpdate = true
  line.geometry.computeBoundingSphere()
}

/** 创建由两条相对经线组成的完整经线圈（如 20°W 与 160°E） */
export function createMeridianCircle(
  lonA: number,
  lonB: number,
  radius: number,
  color: number,
  opacity = 0.95,
): THREE.Group {
  const group = new THREE.Group()
  group.add(createLongitudeArc(lonA, radius, color, opacity))
  group.add(createLongitudeArc(lonB, radius, color, opacity))
  return group
}

export interface LabelSpriteMeta {
  isLabelSprite: true
  aspect: number
  /** 在参考相机距离（约 3.0）下的世界空间基准高度 */
  baseScale: number
  /** 贴附在地表的标签在转到地球背面时自动隐藏 */
  occludeBackface: boolean
}

/** 创建清晰文字 Sprite 标注 */
export function createTextSprite(
  text: string,
  options: {
    bgColor?: string
    textColor?: string
    borderColor?: string
    fontSize?: number
    scale?: number
    occludeBackface?: boolean
    /** Sprite 锚点，默认居中 (0.5, 0.5)；设为 (0.5, -0.35) 可让标签始终悬停在锚点正上方不压住圆点 */
    center?: [number, number]
  } = {},
): THREE.Sprite {
  const {
    bgColor = 'rgba(13, 23, 38, 0.86)',
    textColor = '#f8fafc',
    borderColor = 'rgba(148, 163, 184, 0.45)',
    fontSize = 24,
    scale = 0.13,
    occludeBackface = true,
    center = [0.5, 0.5],
  } = options

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const font = `600 ${fontSize}px -apple-system, BlinkMacSystemFont, "PingFang SC", "Microsoft YaHei", sans-serif`
  ctx.font = font
  const metrics = ctx.measureText(text)
  const padX = 14
  const padY = 8
  const width = Math.ceil(metrics.width + padX * 2)
  const height = Math.ceil(fontSize + padY * 2)

  canvas.width = width
  canvas.height = height

  ctx.font = font
  ctx.fillStyle = bgColor
  roundRect(ctx, 2, 2, width - 4, height - 4, 10)
  ctx.fill()

  ctx.strokeStyle = borderColor
  ctx.lineWidth = 2
  roundRect(ctx, 2, 2, width - 4, height - 4, 10)
  ctx.stroke()

  ctx.fillStyle = textColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, width / 2, height / 2 + 1)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = false
  texture.minFilter = THREE.LinearFilter
  texture.needsUpdate = true

  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
  })
  const sprite = new THREE.Sprite(material)
  const aspect = width / height
  sprite.center.set(center[0], center[1])
  sprite.scale.set(scale * aspect, scale, 1)
  sprite.renderOrder = 10
  sprite.userData.labelMeta = {
    isLabelSprite: true,
    aspect,
    baseScale: scale,
    occludeBackface,
  } satisfies LabelSpriteMeta
  return sprite
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + w, y, x + w, y + h, r)
  ctx.arcTo(x + w, y + h, x, y + h, r)
  ctx.arcTo(x, y + h, x, y, r)
  ctx.arcTo(x, y, x + w, y, r)
  ctx.closePath()
}

/** 创建覆盖指定经纬度范围的半透明球壳（轻量化段数，降低移动端片元过绘） */
export function createSphericalCap(options: {
  radius: number
  latMin: number
  latMax: number
  lonMin: number
  lonMax: number
  color: number
  opacity: number
}): THREE.Mesh {
  const { radius, latMin, latMax, lonMin, lonMax, color, opacity } = options
  const thetaStart = ((90 - latMax) * Math.PI) / 180
  const thetaLength = ((latMax - latMin) * Math.PI) / 180
  const phiStart = ((lonMin + 180) * Math.PI) / 180
  const phiLength = ((lonMax - lonMin) * Math.PI) / 180

  const geometry = new THREE.SphereGeometry(
    radius,
    32,
    18,
    phiStart,
    phiLength,
    thetaStart,
    thetaLength,
  )
  const material = new THREE.MeshBasicMaterial({
    color,
    transparent: true,
    opacity,
    side: THREE.FrontSide,
    depthWrite: false,
  })
  return new THREE.Mesh(geometry, material)
}

/** 构造贴图加载失败时的程序化经纬格兜底贴图 */
export function createFallbackEarthTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = 512
  canvas.height = 256
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#1b5f9e'
  ctx.fillRect(0, 0, canvas.width, canvas.height)

  ctx.strokeStyle = 'rgba(255,255,255,0.22)'
  ctx.lineWidth = 1
  for (let i = 0; i <= 12; i++) {
    const x = (i / 12) * canvas.width
    ctx.beginPath()
    ctx.moveTo(x, 0)
    ctx.lineTo(x, canvas.height)
    ctx.stroke()
  }
  for (let j = 0; j <= 6; j++) {
    const y = (j / 6) * canvas.height
    ctx.beginPath()
    ctx.moveTo(0, y)
    ctx.lineTo(canvas.width, y)
    ctx.stroke()
  }
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.generateMipmaps = false
  tex.minFilter = THREE.LinearFilter
  return tex
}

/** 创建标示地球自西向东自转方向的弧形箭头 */
export function createRotationArrowRing(radius: number, color = 0xfbbf24): THREE.Group {
  const group = new THREE.Group()
  const startAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3]
  const arcSpan = Math.PI * 0.42

  for (const start of startAngles) {
    const pts: THREE.Vector3[] = []
    const steps = 20
    for (let i = 0; i <= steps; i++) {
      const a = start + (i / steps) * arcSpan
      pts.push(new THREE.Vector3(Math.cos(a) * radius, 0, -Math.sin(a) * radius))
    }
    const lineGeo = new THREE.BufferGeometry().setFromPoints(pts)
    const lineMat = new THREE.LineBasicMaterial({
      color,
      transparent: true,
      opacity: 0.92,
    })
    group.add(new THREE.Line(lineGeo, lineMat))

    const end = start + arcSpan
    const tipPos = new THREE.Vector3(Math.cos(end) * radius, 0, -Math.sin(end) * radius)
    const tangent = new THREE.Vector3(-Math.sin(end), 0, -Math.cos(end)).normalize()

    const coneGeo = new THREE.ConeGeometry(0.042, 0.13, 10)
    const coneMat = new THREE.MeshBasicMaterial({ color })
    const cone = new THREE.Mesh(coneGeo, coneMat)
    cone.position.copy(tipPos)
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent)
    group.add(cone)
  }

  return group
}

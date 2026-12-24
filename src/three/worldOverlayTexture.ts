import * as THREE from 'three'
import {
  CONTINENT_REGION_POLYGONS,
  FOUR_OCEANS,
  MAJOR_COUNTRIES,
  OCEAN_REGION_POLYGONS,
  SEVEN_CONTINENTS,
  decodeLandRings,
  type DecodedLandRing,
} from '@/geo/worldFeatures'

const DEFAULT_TEX_WIDTH = 1440
const DEFAULT_TEX_HEIGHT = 720

function lonToX(lon: number, width: number): number {
  return ((lon + 180) / 360) * width
}

function latToY(lat: number, height: number): number {
  return ((90 - lat) / 180) * height
}

/** 将展开后的陆地环绘制到 Canvas 路径（自动处理 ±180° 平移覆盖与南极点底边闭合） */
function traceLandRing(
  ctx: CanvasRenderingContext2D,
  ring: DecodedLandRing,
  fillMode: boolean,
  width: number,
  height: number,
): void {
  const pts = ring.points
  if (pts.length < 3) return

  if (ring.isAntarcticaWrap) {
    ctx.moveTo(lonToX(pts[0][0], width), latToY(pts[0][1], height))
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(lonToX(pts[i][0], width), latToY(pts[i][1], height))
    }
    if (fillMode) {
      // 沿南极点底边闭合，彻底消除 -85.6° ~ -90° 极点空洞
      ctx.lineTo(lonToX(pts[pts.length - 1][0], width), height)
      ctx.lineTo(lonToX(pts[0][0], width), height)
      ctx.closePath()
    }
    return
  }

  const shiftStart = Math.floor((-180 - ring.maxLon) / 360) * 360
  const shiftEnd = Math.ceil((180 - ring.minLon) / 360) * 360

  for (let shift = shiftStart; shift <= shiftEnd; shift += 360) {
    if (ring.maxLon + shift < -180.5 || ring.minLon + shift > 180.5) continue
    ctx.moveTo(lonToX(pts[0][0] + shift, width), latToY(pts[0][1], height))
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(lonToX(pts[i][0] + shift, width), latToY(pts[i][1], height))
    }
    ctx.closePath()
  }
}

function fillLonLatPolygons(
  ctx: CanvasRenderingContext2D,
  polygons: readonly (readonly (readonly [number, number])[])[],
  fillStyle: string,
  width: number,
  height: number,
): void {
  ctx.fillStyle = fillStyle
  for (const poly of polygons) {
    if (poly.length < 3) continue
    ctx.beginPath()
    ctx.moveTo(lonToX(poly[0][0], width), latToY(poly[0][1], height))
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(lonToX(poly[i][0], width), latToY(poly[i][1], height))
    }
    ctx.closePath()
    ctx.fill()
  }
}

function createCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = width
  c.height = height
  return c
}

function releaseCanvas(canvas: HTMLCanvasElement): void {
  canvas.width = 0
  canvas.height = 0
}

/**
 * 在离屏等距圆柱投影 Canvas 上生成「七大洲彩色填充 + 各洲明亮自然海岸线轮廓 + 四大洋海域轻着色」透明纹理。
 *
 * 内存与合成优化：
 * - 全程仅保留 1 张输出画布 + 2 张可复用临时画布（生成后立即归零释放），相比原 6 张画布峰值内存砍半以上。
 * - 先用常规 source-over 铺完 7 个大洲色块，再执行“唯一一次” destination-in 按全球自然陆地轮廓裁切。
 */
export function createContinentsOceansOverlayTexture(
  width = DEFAULT_TEX_WIDTH,
  height = DEFAULT_TEX_HEIGHT,
): THREE.CanvasTexture {
  const rings = decodeLandRings()
  const continentColorMap = new Map(SEVEN_CONTINENTS.map((c) => [c.id, c]))
  const oceanColorMap = new Map(FOUR_OCEANS.map((o) => [o.id, o]))
  const strokeScale = width / 1600

  // 1. 临时画布 A：绘制全球自然陆地实心蒙版
  const workCanvasA = createCanvas(width, height)
  const workCtxA = workCanvasA.getContext('2d')!
  workCtxA.fillStyle = '#ffffff'
  workCtxA.beginPath()
  for (const ring of rings) {
    traceLandRing(workCtxA, ring, true, width, height)
  }
  workCtxA.fill()

  // 2. 主画布：四大洋海域轻水色层，并抠除陆地区域避免海洋水色混入大洲
  const mainCanvas = createCanvas(width, height)
  const mainCtx = mainCanvas.getContext('2d')!
  for (const region of OCEAN_REGION_POLYGONS) {
    const meta = oceanColorMap.get(region.id)
    if (!meta) continue
    fillLonLatPolygons(mainCtx, region.polygons, meta.tintRgba, width, height)
  }
  mainCtx.save()
  mainCtx.globalCompositeOperation = 'destination-out'
  mainCtx.drawImage(workCanvasA, 0, 0)
  mainCtx.restore()

  // 3. 临时画布 B：铺满 7 个大洲分区色，单次 destination-in 裁入陆地蒙版并合入主画布
  const workCanvasB = createCanvas(width, height)
  const workCtxB = workCanvasB.getContext('2d')!
  for (const region of CONTINENT_REGION_POLYGONS) {
    const meta = continentColorMap.get(region.id)
    if (!meta) continue
    fillLonLatPolygons(workCtxB, region.polygons, meta.fillRgba, width, height)
  }
  workCtxB.globalCompositeOperation = 'destination-in'
  workCtxB.drawImage(workCanvasA, 0, 0)
  mainCtx.drawImage(workCanvasB, 0, 0)

  // 4. 直接在主画布绘制柔和深色海岸外描边，省去独立 shadowCoastCanvas
  mainCtx.save()
  mainCtx.strokeStyle = 'rgba(7, 13, 25, 0.55)'
  mainCtx.lineWidth = 4.2 * strokeScale
  mainCtx.lineJoin = 'round'
  mainCtx.lineCap = 'round'
  mainCtx.beginPath()
  for (const ring of rings) {
    traceLandRing(mainCtx, ring, false, width, height)
  }
  mainCtx.stroke()
  mainCtx.restore()

  // 5. 复用临时画布 A/B：B 铺亮边色板，A 清空改画白底海岸线并单次 source-in 着色后合入主画布
  workCtxB.globalCompositeOperation = 'source-over'
  workCtxB.clearRect(0, 0, width, height)
  for (const region of CONTINENT_REGION_POLYGONS) {
    const meta = continentColorMap.get(region.id)
    if (!meta) continue
    fillLonLatPolygons(workCtxB, region.polygons, meta.strokeRgba, width, height)
  }

  workCtxA.globalCompositeOperation = 'source-over'
  workCtxA.clearRect(0, 0, width, height)
  workCtxA.strokeStyle = '#ffffff'
  workCtxA.lineWidth = 2.4 * strokeScale
  workCtxA.lineJoin = 'round'
  workCtxA.lineCap = 'round'
  workCtxA.beginPath()
  for (const ring of rings) {
    traceLandRing(workCtxA, ring, false, width, height)
  }
  workCtxA.stroke()
  workCtxA.globalCompositeOperation = 'source-in'
  workCtxA.drawImage(workCanvasB, 0, 0)

  mainCtx.drawImage(workCanvasA, 0, 0)

  // 及时释放临时画布内存
  releaseCanvas(workCanvasA)
  releaseCanvas(workCanvasB)

  const texture = new THREE.CanvasTexture(mainCanvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

export interface WorldCountriesGeoJson {
  type: 'FeatureCollection'
  features: {
    type: 'Feature'
    properties: {
      name?: string
      iso_a2?: string
    }
    geometry:
      | { type: 'Polygon'; coordinates: number[][][] }
      | { type: 'MultiPolygon'; coordinates: number[][][][] }
  }[]
}

function traceGeoJsonPolygon(
  ctx: CanvasRenderingContext2D,
  rings: readonly number[][][],
  width: number,
  height: number,
): void {
  for (const ring of rings) {
    if (ring.length < 3) continue
    ctx.moveTo(lonToX(ring[0][0], width), latToY(ring[0][1], height))
    for (let i = 1; i < ring.length; i++) {
      // 兜底防护：若任意相邻点跨越日界线则提笔避免横穿飞线
      if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) {
        ctx.moveTo(lonToX(ring[i][0], width), latToY(ring[i][1], height))
      } else {
        ctx.lineTo(lonToX(ring[i][0], width), latToY(ring[i][1], height))
      }
    }
    ctx.closePath()
  }
}

/**
 * 基于中国标准口径的简化世界国界 GeoJSON（world-zh.json）生成球面透明叠加纹理：
 * - 全球全部国家/地区绘制细腻柔和国界轮廓线（跳过南极洲，保留中国完整陆界、台湾/港澳、钓鱼岛与南海十段线）
 * - 19 个主要国家叠加各自柔和区分色填充与高亮国界描边，清晰展现疆域轮廓
 */
export function createCountriesOverlayTexture(
  geoJson: WorldCountriesGeoJson,
  width = DEFAULT_TEX_WIDTH,
  height = DEFAULT_TEX_HEIGHT,
): THREE.CanvasTexture {
  const majorByIso = new Map(MAJOR_COUNTRIES.map((c) => [c.isoA2, c]))
  const strokeScale = width / 1600
  const canvas = createCanvas(width, height)
  const ctx = canvas.getContext('2d')!
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  // 1. 先绘制全部非重点国家的极淡轮廓底线（构建全球政区骨架，不抢重点国家风头）
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.42)'
  ctx.lineWidth = 1.15 * strokeScale
  ctx.beginPath()
  for (const feature of geoJson.features) {
    const iso = feature.properties?.iso_a2
    if (!iso || iso === 'AQ' || majorByIso.has(iso)) continue
    const geom = feature.geometry
    if (geom.type === 'Polygon') {
      traceGeoJsonPolygon(ctx, geom.coordinates, width, height)
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        traceGeoJsonPolygon(ctx, poly, width, height)
      }
    }
  }
  ctx.stroke()

  // 2. 再为 19 个主要国家绘制柔和区域填充 + 深色微外边 + 高亮国界轮廓
  for (const feature of geoJson.features) {
    const iso = feature.properties?.iso_a2
    const major = iso ? majorByIso.get(iso) : undefined
    if (!major) continue

    const geom = feature.geometry
    ctx.beginPath()
    if (geom.type === 'Polygon') {
      traceGeoJsonPolygon(ctx, geom.coordinates, width, height)
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        traceGeoJsonPolygon(ctx, poly, width, height)
      }
    }

    ctx.fillStyle = major.fillRgba
    ctx.fill('evenodd')

    ctx.strokeStyle = 'rgba(7, 13, 25, 0.55)'
    ctx.lineWidth = 3.2 * strokeScale
    ctx.stroke()

    ctx.strokeStyle = major.accentHex
    ctx.lineWidth = 1.9 * strokeScale
    ctx.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

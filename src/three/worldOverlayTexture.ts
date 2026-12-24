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

const TEX_WIDTH = 1600
const TEX_HEIGHT = 800

function lonToX(lon: number): number {
  return ((lon + 180) / 360) * TEX_WIDTH
}

function latToY(lat: number): number {
  return ((90 - lat) / 180) * TEX_HEIGHT
}

/** 将展开后的陆地环绘制到 Canvas 路径（自动处理 ±180° 平移覆盖与南极点底边闭合） */
function traceLandRing(ctx: CanvasRenderingContext2D, ring: DecodedLandRing, fillMode: boolean): void {
  const pts = ring.points
  if (pts.length < 3) return

  if (ring.isAntarcticaWrap) {
    ctx.moveTo(lonToX(pts[0][0]), latToY(pts[0][1]))
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(lonToX(pts[i][0]), latToY(pts[i][1]))
    }
    if (fillMode) {
      // 沿南极点底边闭合，彻底消除 -85.6° ~ -90° 极点空洞
      ctx.lineTo(lonToX(pts[pts.length - 1][0]), TEX_HEIGHT)
      ctx.lineTo(lonToX(pts[0][0]), TEX_HEIGHT)
      ctx.closePath()
    }
    return
  }

  const shiftStart = Math.floor((-180 - ring.maxLon) / 360) * 360
  const shiftEnd = Math.ceil((180 - ring.minLon) / 360) * 360

  for (let shift = shiftStart; shift <= shiftEnd; shift += 360) {
    if (ring.maxLon + shift < -180.5 || ring.minLon + shift > 180.5) continue
    ctx.moveTo(lonToX(pts[0][0] + shift), latToY(pts[0][1]))
    for (let i = 1; i < pts.length; i++) {
      ctx.lineTo(lonToX(pts[i][0] + shift), latToY(pts[i][1]))
    }
    ctx.closePath()
  }
}

function fillLonLatPolygons(
  ctx: CanvasRenderingContext2D,
  polygons: readonly (readonly (readonly [number, number])[])[],
  fillStyle: string,
): void {
  ctx.fillStyle = fillStyle
  for (const poly of polygons) {
    if (poly.length < 3) continue
    ctx.beginPath()
    ctx.moveTo(lonToX(poly[0][0]), latToY(poly[0][1]))
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(lonToX(poly[i][0]), latToY(poly[i][1]))
    }
    ctx.closePath()
    ctx.fill()
  }
}

function createCanvas(): HTMLCanvasElement {
  const c = document.createElement('canvas')
  c.width = TEX_WIDTH
  c.height = TEX_HEIGHT
  return c
}

/**
 * 在离屏等距圆柱投影 Canvas 上生成「七大洲彩色填充 + 各洲明亮自然海岸线轮廓 + 四大洋海域轻着色」透明纹理。
 *
 * 合成要点：先用常规 source-over 完整铺完 7 个大洲色块，再执行“唯一一次” destination-in
 * 按全球纯自然陆地轮廓裁切（绝不在大洲循环内反复使用 source-in 避免后画大洲清空先画大洲）。
 */
export function createContinentsOceansOverlayTexture(): THREE.CanvasTexture {
  const rings = decodeLandRings()
  const continentColorMap = new Map(SEVEN_CONTINENTS.map((c) => [c.id, c]))
  const oceanColorMap = new Map(FOUR_OCEANS.map((o) => [o.id, o]))

  // 1. 预绘制全球自然陆地实心蒙版
  const landMaskCanvas = createCanvas()
  const landMaskCtx = landMaskCanvas.getContext('2d')!
  landMaskCtx.fillStyle = '#ffffff'
  landMaskCtx.beginPath()
  for (const ring of rings) {
    traceLandRing(landMaskCtx, ring, true)
  }
  landMaskCtx.fill()

  // 2. 主画布：四大洋海域轻水色层（再一次性抠除陆地区域，避免海洋水色混入大洲颜色）
  const mainCanvas = createCanvas()
  const mainCtx = mainCanvas.getContext('2d')!
  for (const region of OCEAN_REGION_POLYGONS) {
    const meta = oceanColorMap.get(region.id)
    if (!meta) continue
    fillLonLatPolygons(mainCtx, region.polygons, meta.tintRgba)
  }
  mainCtx.save()
  mainCtx.globalCompositeOperation = 'destination-out'
  mainCtx.drawImage(landMaskCanvas, 0, 0)
  mainCtx.restore()

  // 3. 七大洲色块层：先按 source-over 铺满全部 7 个大洲分区色，再单次 destination-in 精准裁进陆地蒙版
  const continentFillCanvas = createCanvas()
  const continentFillCtx = continentFillCanvas.getContext('2d')!
  for (const region of CONTINENT_REGION_POLYGONS) {
    const meta = continentColorMap.get(region.id)
    if (!meta) continue
    fillLonLatPolygons(continentFillCtx, region.polygons, meta.fillRgba)
  }
  continentFillCtx.globalCompositeOperation = 'destination-in'
  continentFillCtx.drawImage(landMaskCanvas, 0, 0)

  // 4. 海岸线轮廓层：先画全白海岸线，再单次 source-in 叠入大洲亮边色板（清晰勾勒每座岛屿与大陆）
  const strokePaletteCanvas = createCanvas()
  const strokePaletteCtx = strokePaletteCanvas.getContext('2d')!
  for (const region of CONTINENT_REGION_POLYGONS) {
    const meta = continentColorMap.get(region.id)
    if (!meta) continue
    fillLonLatPolygons(strokePaletteCtx, region.polygons, meta.strokeRgba)
  }

  const coastlineCanvas = createCanvas()
  const coastlineCtx = coastlineCanvas.getContext('2d')!
  coastlineCtx.strokeStyle = '#ffffff'
  coastlineCtx.lineWidth = 2.4
  coastlineCtx.lineJoin = 'round'
  coastlineCtx.lineCap = 'round'
  coastlineCtx.beginPath()
  for (const ring of rings) {
    traceLandRing(coastlineCtx, ring, false)
  }
  coastlineCtx.stroke()
  coastlineCtx.globalCompositeOperation = 'source-in'
  coastlineCtx.drawImage(strokePaletteCanvas, 0, 0)

  // 5. 柔和深色外描边衬托亮色海岸线，进一步提高自然地貌底图上的辨识度
  const shadowCoastCanvas = createCanvas()
  const shadowCoastCtx = shadowCoastCanvas.getContext('2d')!
  shadowCoastCtx.strokeStyle = 'rgba(7, 13, 25, 0.55)'
  shadowCoastCtx.lineWidth = 4.2
  shadowCoastCtx.lineJoin = 'round'
  shadowCoastCtx.lineCap = 'round'
  shadowCoastCtx.beginPath()
  for (const ring of rings) {
    traceLandRing(shadowCoastCtx, ring, false)
  }
  shadowCoastCtx.stroke()

  // 6. 合并全部图层至最终球面叠加纹理
  mainCtx.drawImage(continentFillCanvas, 0, 0)
  mainCtx.drawImage(shadowCoastCanvas, 0, 0)
  mainCtx.drawImage(coastlineCanvas, 0, 0)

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

function traceGeoJsonPolygon(ctx: CanvasRenderingContext2D, rings: readonly number[][][]): void {
  for (const ring of rings) {
    if (ring.length < 3) continue
    ctx.moveTo(lonToX(ring[0][0]), latToY(ring[0][1]))
    for (let i = 1; i < ring.length; i++) {
      // 兜底防护：若任意相邻点跨越日界线则提笔避免横穿飞线
      if (Math.abs(ring[i][0] - ring[i - 1][0]) > 180) {
        ctx.moveTo(lonToX(ring[i][0]), latToY(ring[i][1]))
      } else {
        ctx.lineTo(lonToX(ring[i][0]), latToY(ring[i][1]))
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
export function createCountriesOverlayTexture(geoJson: WorldCountriesGeoJson): THREE.CanvasTexture {
  const majorByIso = new Map(MAJOR_COUNTRIES.map((c) => [c.isoA2, c]))
  const canvas = createCanvas()
  const ctx = canvas.getContext('2d')!
  ctx.lineJoin = 'round'
  ctx.lineCap = 'round'

  // 1. 先绘制全部非重点国家的极淡轮廓底线（构建全球政区骨架，不抢重点国家风头）
  ctx.strokeStyle = 'rgba(241, 245, 249, 0.42)'
  ctx.lineWidth = 1.15
  ctx.beginPath()
  for (const feature of geoJson.features) {
    const iso = feature.properties?.iso_a2
    if (!iso || iso === 'AQ' || majorByIso.has(iso)) continue
    const geom = feature.geometry
    if (geom.type === 'Polygon') {
      traceGeoJsonPolygon(ctx, geom.coordinates)
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        traceGeoJsonPolygon(ctx, poly)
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
      traceGeoJsonPolygon(ctx, geom.coordinates)
    } else if (geom.type === 'MultiPolygon') {
      for (const poly of geom.coordinates) {
        traceGeoJsonPolygon(ctx, poly)
      }
    }

    ctx.fillStyle = major.fillRgba
    ctx.fill('evenodd')

    ctx.strokeStyle = 'rgba(7, 13, 25, 0.55)'
    ctx.lineWidth = 3.2
    ctx.stroke()

    ctx.strokeStyle = major.accentHex
    ctx.lineWidth = 1.9
    ctx.stroke()
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.needsUpdate = true
  return texture
}

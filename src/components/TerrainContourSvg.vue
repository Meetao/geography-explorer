<script setup lang="ts">
import { computed, onMounted, useTemplateRef, watch } from 'vue'
import {
  FIVE_LANDFORMS,
  FIVE_LANDFORMS_CONTOUR_LEVELS,
  HYPSOMETRIC_BANDS,
  MOUNTAIN_CONTOUR_INTERVAL,
  MOUNTAIN_CONTOUR_LEVELS,
  MOUNTAIN_PARTS,
  extractContourLevels,
  getHypsometricBand,
  getRelativeHeight,
  getTerrainElevation,
  type TerrainModelId,
  type TerrainPoint,
} from '@/geo/terrain'

const {
  modelId,
  highlightId,
  sliceElevation = null,
  pointA = null,
  pointB = null,
  enablePointPick = false,
} = defineProps<{
  modelId: TerrainModelId
  highlightId: string | null
  sliceElevation?: number | null
  pointA?: TerrainPoint | null
  pointB?: TerrainPoint | null
  enablePointPick?: boolean
}>()

const emit = defineEmits<{
  selectFeature: [id: string]
  pickPoint: [pt: TerrainPoint]
}>()

const SVG_SIZE = 320
const bgCanvasRef = useTemplateRef<HTMLCanvasElement>('bgCanvas')

const contourLevelsConfig = computed(() =>
  modelId === 'mountain-parts' ? MOUNTAIN_CONTOUR_LEVELS : FIVE_LANDFORMS_CONTOUR_LEVELS,
)

/** 同源等高线线段与预生成 SVG path（仅随 modelId 变化重算，避免交互重渲染反复拼接字符串） */
const contourPaths = computed(() =>
  extractContourLevels(modelId, contourLevelsConfig.value, 64).map((lvl) => ({
    elevation: lvl.elevation,
    isBathymetry: lvl.isBathymetry,
    pathD: contourPathD(lvl.segments),
  })),
)

/** 若开启水平切面滑块，额外高亮当前切面海拔的等高线（缓存 path 与是否有交线状态） */
const activeSliceInfo = computed(() => {
  if (modelId !== 'mountain-parts' || sliceElevation === null) return null
  const lvl = extractContourLevels(modelId, [sliceElevation], 64)[0]
  const hasSegments = Boolean(lvl && lvl.segments.length > 0)
  return {
    hasSegments,
    pathD: hasSegments && lvl ? contourPathD(lvl.segments) : '',
  }
})

const features = computed(() =>
  (modelId === 'mountain-parts' ? MOUNTAIN_PARTS : FIVE_LANDFORMS).map((item) => ({
    ...item,
    elev: Math.round(getTerrainElevation(modelId, item.point.x, item.point.z)),
    sx: toSvg(item.point.x),
    sy: toSvg(item.point.z),
  })),
)

const pointReadout = computed(() => {
  if (!pointA || !pointB) return null
  const hA = Math.round(getTerrainElevation(modelId, pointA.x, pointA.z))
  const hB = Math.round(getTerrainElevation(modelId, pointB.x, pointB.z))
  return {
    hA,
    hB,
    rel: Math.round(getRelativeHeight(hA, hB)),
    ax: toSvg(pointA.x),
    ay: toSvg(pointA.z),
    bx: toSvg(pointB.x),
    by: toSvg(pointB.z),
  }
})

function toSvg(norm: number): number {
  return ((norm + 1) / 2) * SVG_SIZE
}

function contourPathD(segments: readonly { x1: number; z1: number; x2: number; z2: number }[]): string {
  let d = ''
  for (const s of segments) {
    d += `M${toSvg(s.x1).toFixed(1)},${toSvg(s.z1).toFixed(1)}L${toSvg(s.x2).toFixed(1)},${toSvg(s.z2).toFixed(1)}`
  }
  return d
}

/** 将分层设色或柔和地貌底图绘制到轻量化离屏 Canvas（128×128），与上方矢量等高线 100% 像素对齐 */
function paintBackground(): void {
  const canvas = bgCanvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const size = 128
  canvas.width = size
  canvas.height = size
  const img = ctx.createImageData(size, size)

  for (let py = 0; py < size; py++) {
    const z = -1 + ((py + 0.5) / size) * 2
    for (let px = 0; px < size; px++) {
      const x = -1 + ((px + 0.5) / size) * 2
      const elev = getTerrainElevation(modelId, x, z)
      let r = 120
      let g = 180
      let b = 110

      if (modelId === 'five-landforms') {
        const band = getHypsometricBand(elev)
        ;[r, g, b] = band.rgb
      } else {
        if (elev < -100) {
          ;[r, g, b] = [66, 152, 212]
        } else if (elev < 0) {
          ;[r, g, b] = [132, 200, 240]
        } else if (elev < 150) {
          ;[r, g, b] = [184, 224, 162]
        } else if (elev < 300) {
          ;[r, g, b] = [219, 232, 168]
        } else if (elev < 450) {
          ;[r, g, b] = [243, 216, 154]
        } else {
          ;[r, g, b] = [232, 180, 128]
        }
      }

      const idx = (py * size + px) * 4
      img.data[idx] = r
      img.data[idx + 1] = g
      img.data[idx + 2] = b
      img.data[idx + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
}

onMounted(paintBackground)
watch(() => modelId, paintBackground)

function handleSvgClick(e: MouseEvent): void {
  if (!enablePointPick) return
  const svg = e.currentTarget as SVGSVGElement
  const rect = svg.getBoundingClientRect()
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
  const nz = ((e.clientY - rect.top) / rect.height) * 2 - 1
  emit('pickPoint', {
    x: Math.max(-0.95, Math.min(0.95, Math.round(nx * 100) / 100)),
    z: Math.max(-0.95, Math.min(0.95, Math.round(nz * 100) / 100)),
  })
}
</script>

<template>
  <div class="contour-stage">
    <!-- 容器查询视口：精确按扣除悬浮面板后的实际剩余宽高自适应横/竖排 -->
    <div
      class="contour-viewport"
      :class="{
        'has-legend': modelId === 'five-landforms',
        'has-readout': Boolean(pointReadout),
      }"
    >
      <div class="contour-layout">
        <div class="contour-map-box">
          <canvas ref="bgCanvas" class="bg-canvas" aria-hidden="true" />
          <svg
            :viewBox="`0 0 ${SVG_SIZE} ${SVG_SIZE}`"
            class="contour-svg"
            role="img"
            :aria-label="modelId === 'mountain-parts' ? '等高线地形图' : '分层设色地形图'"
            @click="handleSvgClick"
          >
            <!-- 同源等高线/等深线 -->
            <path
              v-for="lvl in contourPaths"
              :key="lvl.elevation"
              :d="lvl.pathD"
              fill="none"
              :stroke="
                lvl.elevation === 0
                  ? '#0284c7'
                  : lvl.isBathymetry
                    ? '#1d4ed8'
                    : lvl.elevation % 100 === 0
                      ? '#334155'
                      : '#64748b'
              "
              :stroke-width="lvl.elevation === 0 || lvl.elevation % 100 === 0 ? 1.35 : 0.8"
              :stroke-dasharray="lvl.isBathymetry ? '4 3' : undefined"
            />

            <!-- 当前切面高度高亮等高线 -->
            <path
              v-if="activeSliceInfo && activeSliceInfo.hasSegments"
              :d="activeSliceInfo.pathD"
              fill="none"
              stroke="#facc15"
              stroke-width="2.6"
            />

            <!-- 甲乙两点海拔与相对高度标记 -->
            <g v-if="pointReadout" class="pick-markers">
              <line
                :x1="pointReadout.ax"
                :y1="pointReadout.ay"
                :x2="pointReadout.bx"
                :y2="pointReadout.by"
                stroke="#0f172a"
                stroke-width="1.4"
                stroke-dasharray="4 3"
              />
              <circle :cx="pointReadout.ax" :cy="pointReadout.ay" r="6" fill="#ef4444" stroke="#ffffff" stroke-width="1.6" />
              <text :x="pointReadout.ax + 9" :y="pointReadout.ay + 4" class="pin-text">
                甲 {{ pointReadout.hA }}m
              </text>
              <circle :cx="pointReadout.bx" :cy="pointReadout.by" r="6" fill="#2563eb" stroke="#ffffff" stroke-width="1.6" />
              <text :x="pointReadout.bx + 9" :y="pointReadout.by + 4" class="pin-text">
                乙 {{ pointReadout.hB }}m
              </text>
            </g>

            <!-- 四类山体部位 / 五种陆地地形可点击标签 -->
            <g
              v-for="item in features"
              :key="item.id"
              class="feature-pin"
              @click.stop="emit('selectFeature', item.id)"
            >
              <circle
                :cx="item.sx"
                :cy="item.sy"
                :r="highlightId === item.id ? 6.5 : 4.5"
                :fill="highlightId === item.id ? '#f43f5e' : '#facc15'"
                stroke="#0f172a"
                stroke-width="1.5"
              />
              <rect
                :x="item.sx - 26"
                :y="item.sy - 24"
                width="52"
                height="16"
                rx="4"
                :fill="highlightId === item.id ? '#be123c' : 'rgba(15, 23, 42, 0.84)'"
              />
              <text :x="item.sx" :y="item.sy - 13" text-anchor="middle" class="feature-label">
                {{ item.name }}
              </text>
            </g>
          </svg>

          <!-- 左上角等高距与指北角标 -->
          <div class="contour-meta-chip">
            <span>↑ 北 N</span>
            <span v-if="modelId === 'mountain-parts'">等高距 {{ MOUNTAIN_CONTOUR_INTERVAL }}m</span>
            <span v-else>分层设色</span>
          </div>
        </div>

        <!-- 视图 ⑩ 常驻教材风格高度表：横屏竖列靠右，竖屏紧凑四列横排贴底 -->
        <aside v-if="modelId === 'five-landforms'" class="hypso-legend" aria-label="高度表">
          <div class="hypso-title">高度表（米）</div>
          <div class="hypso-items">
            <div v-for="band in HYPSOMETRIC_BANDS" :key="band.label" class="hypso-row">
              <i class="hypso-swatch" :style="{ backgroundColor: band.color }" />
              <span>{{ band.label }}</span>
            </div>
          </div>
        </aside>
      </div>

      <!-- 甲乙相对高度浮动卡（固定宽单行，点选不同位置时外框稳定不抖动） -->
      <div v-if="pointReadout" class="rel-height-bar">
        甲 <strong>{{ pointReadout.hA }}m</strong> · 乙 <strong>{{ pointReadout.hB }}m</strong> ｜
        相对高度 = <strong>{{ pointReadout.rel }}m</strong>
      </div>
    </div>
  </div>
</template>

<style scoped>
.contour-stage {
  width: 100%;
  height: 100%;
  padding: 12px calc(12px + var(--dock-safe-right, 0px)) 20px 12px;
  background: var(--bg-stage);
  overflow: hidden;
  transition: padding-right 0.2s ease;
}

.contour-viewport {
  width: 100%;
  height: 100%;
  container-type: size;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

/* 默认（窄/竖画布）：上下叠排，地图优先拿到最大正方形边长 */
.contour-layout {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  max-width: 100%;
  max-height: 100%;
}

.contour-map-box {
  position: relative;
  /* 默认单图尺寸：同时受可用宽高约束，确保一屏完整显示不溢出 */
  --map-size: min(100cqw, 100cqh, 520px);
  width: var(--map-size);
  height: var(--map-size);
  flex-shrink: 0;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-float);
}

.contour-viewport.has-readout .contour-map-box {
  --map-size: min(100cqw, calc(100cqh - 42px), 500px);
}

.contour-viewport.has-legend .contour-map-box {
  --map-size: min(100cqw, calc(100cqh - 108px), 460px);
}

.bg-canvas,
.contour-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.contour-svg {
  cursor: crosshair;
}

.feature-pin {
  cursor: pointer;
}

.feature-label {
  font-size: 9.5px;
  font-weight: 700;
  fill: #f8fafc;
  pointer-events: none;
}

.pin-text {
  font-size: 10px;
  font-weight: 700;
  fill: #0f172a;
  paint-order: stroke;
  stroke: #ffffff;
  stroke-width: 3px;
  pointer-events: none;
}

.contour-meta-chip {
  position: absolute;
  top: 8px;
  left: 8px;
  display: inline-flex;
  gap: 7px;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-hud);
  border: 1px solid var(--border-subtle);
  color: #f8fafc;
  font-size: 10.5px;
  white-space: nowrap;
  pointer-events: none;
}

/* 竖屏紧凑模式：9 档刚好 3 列 × 3 行满格对齐，不撞色块也不留孤儿项 */
.hypso-legend {
  flex-shrink: 0;
  width: min(100cqw, 460px);
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  padding: 7px 10px;
  box-shadow: var(--shadow-soft);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hypso-title {
  font-size: 10.5px;
  font-weight: 700;
  color: var(--accent);
  line-height: 1;
  white-space: nowrap;
}

.hypso-items {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px 8px;
}

.hypso-row {
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  font-size: 10px;
  color: var(--text-primary);
  line-height: 1.2;
  white-space: nowrap;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

.hypso-row span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.hypso-swatch {
  flex-shrink: 0;
  width: 10px;
  height: 10px;
  border-radius: 2px;
  border: 1px solid rgba(15, 23, 42, 0.45);
}

.rel-height-bar {
  width: min(100cqw, 360px);
  flex-shrink: 0;
  background: var(--bg-hud);
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-pill);
  padding: 6px 14px;
  font-size: 11.5px;
  color: var(--text-primary);
  text-align: center;
  box-shadow: var(--shadow-soft);
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rel-height-bar strong {
  display: inline-block;
  min-width: 5ch;
  text-align: right;
  color: #fde047;
}

/* 横屏 / 宽画布（有充足宽度或明显横屏比例）：地图居左、高度表竖列靠右等高对齐 */
@container (min-width: 440px) and (min-aspect-ratio: 1.05 / 1) {
  .contour-viewport.has-legend .contour-layout {
    flex-direction: row;
    align-items: center;
    gap: 12px;
  }

  .contour-viewport.has-legend .contour-map-box {
    --map-size: min(100cqh, calc(100cqw - 144px), 520px);
  }

  .contour-viewport.has-legend .hypso-legend {
    width: 132px;
    padding: 9px 11px;
    border-radius: var(--radius-md);
    gap: 6px;
  }

  .contour-viewport.has-legend .hypso-items {
    grid-template-columns: 1fr;
    gap: 5px;
  }

  .contour-viewport.has-legend .hypso-swatch {
    width: 12px;
    height: 10px;
  }
}

/* 矮横屏（如手机横屏，容器高 <= 260px）：右侧高度表切 2 列防止比地图高 */
@container (min-width: 400px) and (max-height: 260px) {
  .contour-viewport.has-legend .contour-layout {
    flex-direction: row;
    align-items: center;
    gap: 10px;
  }

  .contour-viewport.has-legend .contour-map-box {
    --map-size: min(100cqh, calc(100cqw - 196px));
  }

  .contour-viewport.has-legend .hypso-legend {
    width: 184px;
    padding: 7px 8px;
  }

  .contour-viewport.has-legend .hypso-items {
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 6px;
  }
}
</style>

<script setup lang="ts">
import { computed, onMounted, shallowRef, useTemplateRef } from 'vue'
import {
  clampProfileEndpoint,
  extractContourLevels,
  findProfileContourCrossings,
  formatProfileScaleRelation,
  getTerrainElevation,
  sampleTerrainProfile,
  type TerrainPoint,
} from '@/geo/terrain'

const { pointA, pointB } = defineProps<{
  pointA: TerrainPoint
  pointB: TerrainPoint
}>()

const emit = defineEmits<{
  updateEndpoints: [a: TerrainPoint, b: TerrainPoint]
}>()

const MAP_W = 320
const MAP_H = 190
const PROF_W = 320
const PROF_H = 152
const PAD_L = 36
const PAD_R = 14
const PAD_T = 12
const PAD_B = 22

const ELEV_MIN = -200
const ELEV_MAX = 600
const PROFILE_LEVELS = [-200, -100, 0, 100, 200, 300, 400, 500] as const

const bgCanvasRef = useTemplateRef<HTMLCanvasElement>('bgCanvas')
const mapSvgRef = useTemplateRef<SVGSVGElement>('mapSvg')

const draggingHandle = shallowRef<'A' | 'B' | null>(null)
const inspectT = shallowRef<number | null>(null)

const contours = computed(() => extractContourLevels('mountain-parts', PROFILE_LEVELS, 56))
/** 静态等高线 SVG path 字符串提前缓存，避免拖动 A/B 端点重渲染时反复拼接 */
const contourPaths = computed(() =>
  contours.value.map((lvl) => ({
    elevation: lvl.elevation,
    isBathymetry: lvl.isBathymetry,
    pathD: contourPathD(lvl.segments),
  })),
)
const samples = computed(() => sampleTerrainProfile('mountain-parts', pointA, pointB, 110))
const crossings = computed(() => findProfileContourCrossings(samples.value, PROFILE_LEVELS))

const profileStats = computed(() => {
  let maxH = -Infinity
  let minH = Infinity
  for (const s of samples.value) {
    if (s.elevation > maxH) maxH = s.elevation
    if (s.elevation < minH) minH = s.elevation
  }
  const totalMeters = samples.value[samples.value.length - 1]?.distanceMeters ?? 0
  const plotW = PROF_W - PAD_L - PAD_R
  const plotH = PROF_H - PAD_T - PAD_B
  const scale = formatProfileScaleRelation(totalMeters, plotW, plotH, ELEV_MAX - ELEV_MIN)

  return {
    maxH: Math.round(maxH),
    minH: Math.round(minH),
    totalMeters: Math.round(totalMeters),
    scale,
  }
})

const inspectSample = computed(() => {
  if (inspectT.value === null) return null
  const idx = Math.round(inspectT.value * (samples.value.length - 1))
  return samples.value[Math.max(0, Math.min(samples.value.length - 1, idx))] ?? null
})

function mapX(normX: number): number {
  return ((normX + 1) / 2) * MAP_W
}

function mapY(normZ: number): number {
  return ((normZ + 1) / 2) * MAP_H
}

function profX(t: number): number {
  return PAD_L + t * (PROF_W - PAD_L - PAD_R)
}

function profY(elev: number): number {
  const ratio = (elev - ELEV_MIN) / (ELEV_MAX - ELEV_MIN)
  return PROF_H - PAD_B - ratio * (PROF_H - PAD_T - PAD_B)
}

function contourPathD(segments: readonly { x1: number; z1: number; x2: number; z2: number }[]): string {
  let d = ''
  for (const s of segments) {
    d += `M${mapX(s.x1).toFixed(1)},${mapY(s.z1).toFixed(1)}L${mapX(s.x2).toFixed(1)},${mapY(s.z2).toFixed(1)}`
  }
  return d
}

const profileCurvePath = computed(() => {
  if (samples.value.length === 0) return ''
  return samples.value
    .map((s, i) => `${i === 0 ? 'M' : 'L'}${profX(s.t).toFixed(1)},${profY(s.elevation).toFixed(1)}`)
    .join('')
})

const profileAreaPath = computed(() => {
  if (!profileCurvePath.value) return ''
  const base = profY(ELEV_MIN).toFixed(1)
  return `${profileCurvePath.value}L${profX(1).toFixed(1)},${base}L${profX(0).toFixed(1)},${base}Z`
})

/** 筛选不超过 14 个交点画竖直投射虚线，呼应教材 P28 图 1.43 且保持画面清爽 */
const visibleCrossings = computed(() => {
  const list = crossings.value
  if (list.length <= 14) return list
  const step = Math.ceil(list.length / 14)
  return list.filter((_, idx) => idx % step === 0)
})

function startDrag(handle: 'A' | 'B', e: PointerEvent): void {
  draggingHandle.value = handle
  ;(e.currentTarget as Element).setPointerCapture?.(e.pointerId)
}

function handleMapPointerMove(e: PointerEvent): void {
  if (!draggingHandle.value || !mapSvgRef.value) return
  const rect = mapSvgRef.value.getBoundingClientRect()
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1
  const nz = ((e.clientY - rect.top) / rect.height) * 2 - 1
  if (draggingHandle.value === 'A') {
    const snapped = clampProfileEndpoint({ x: nx, z: nz }, pointB)
    emit('updateEndpoints', snapped, pointB)
  } else {
    const snapped = clampProfileEndpoint({ x: nx, z: nz }, pointA)
    emit('updateEndpoints', pointA, snapped)
  }
}

function endDrag(): void {
  draggingHandle.value = null
}

function handleProfileClick(e: MouseEvent): void {
  const svg = e.currentTarget as SVGSVGElement
  const rect = svg.getBoundingClientRect()
  const sx = ((e.clientX - rect.left) / rect.width) * PROF_W
  const t = Math.max(0, Math.min(1, (sx - PAD_L) / (PROF_W - PAD_L - PAD_R)))
  inspectT.value = t
}

onMounted(() => {
  const canvas = bgCanvasRef.value
  if (!canvas) return
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const w = 128
  const h = 80
  canvas.width = w
  canvas.height = h
  const img = ctx.createImageData(w, h)
  for (let py = 0; py < h; py++) {
    const z = -1 + ((py + 0.5) / h) * 2
    for (let px = 0; px < w; px++) {
      const x = -1 + ((px + 0.5) / w) * 2
      const elev = getTerrainElevation('mountain-parts', x, z)
      let rgb: [number, number, number]
      if (elev < -100) rgb = [66, 152, 212]
      else if (elev < 0) rgb = [132, 200, 240]
      else if (elev < 150) rgb = [184, 224, 162]
      else if (elev < 300) rgb = [219, 232, 168]
      else if (elev < 450) rgb = [243, 216, 154]
      else rgb = [232, 180, 128]
      const idx = (py * w + px) * 4
      img.data[idx] = rgb[0]
      img.data[idx + 1] = rgb[1]
      img.data[idx + 2] = rgb[2]
      img.data[idx + 3] = 255
    }
  }
  ctx.putImageData(img, 0, 0)
})
</script>

<template>
  <div class="profile-stage">
    <!-- 容器查询视口：竖屏一屏上下对齐，横屏自动左右双联画等高并排 -->
    <div class="profile-viewport">
      <div class="profile-stack">
        <!-- 卡片 1：同源等高线/等深线图 + 可拖拽 AB 剖切线 -->
        <div class="top-map-card">
          <canvas ref="bgCanvas" class="top-bg-canvas" aria-hidden="true" />
          <svg
            ref="mapSvg"
            :viewBox="`0 0 ${MAP_W} ${MAP_H}`"
            preserveAspectRatio="none"
            class="top-map-svg"
            role="img"
            aria-label="拖动 A 和 B 端点调整剖切线"
            @pointermove="handleMapPointerMove"
            @pointerup="endDrag"
            @pointercancel="endDrag"
            @lostpointercapture="endDrag"
          >
            <path
              v-for="lvl in contourPaths"
              :key="lvl.elevation"
              :d="lvl.pathD"
              fill="none"
              :stroke="lvl.elevation === 0 ? '#0284c7' : lvl.isBathymetry ? '#1d4ed8' : '#334155'"
              :stroke-width="lvl.elevation === 0 ? 1.4 : 0.9"
              :stroke-dasharray="lvl.isBathymetry ? '4 3' : undefined"
            />

            <!-- AB 剖切线 -->
            <line
              :x1="mapX(pointA.x)"
              :y1="mapY(pointA.z)"
              :x2="mapX(pointB.x)"
              :y2="mapY(pointB.z)"
              stroke="#dc2626"
              stroke-width="2.2"
            />

            <!-- 在剖面曲线点击检查的联动定位点 -->
            <circle
              v-if="inspectSample"
              :cx="mapX(inspectSample.x)"
              :cy="mapY(inspectSample.z)"
              r="5"
              fill="#facc15"
              stroke="#0f172a"
              stroke-width="1.5"
            />

            <!-- 大热区 A 端点手柄（透明命中圈 22px 保证手机易拖） -->
            <g class="drag-handle" @pointerdown.stop="startDrag('A', $event)">
              <circle :cx="mapX(pointA.x)" :cy="mapY(pointA.z)" r="22" fill="transparent" />
              <circle :cx="mapX(pointA.x)" :cy="mapY(pointA.z)" r="9" fill="#ef4444" stroke="#ffffff" stroke-width="2" />
              <text :x="mapX(pointA.x)" :y="mapY(pointA.z) + 3.5" text-anchor="middle" class="handle-txt">A</text>
            </g>

            <!-- 大热区 B 端点手柄 -->
            <g class="drag-handle" @pointerdown.stop="startDrag('B', $event)">
              <circle :cx="mapX(pointB.x)" :cy="mapY(pointB.z)" r="22" fill="transparent" />
              <circle :cx="mapX(pointB.x)" :cy="mapY(pointB.z)" r="9" fill="#2563eb" stroke="#ffffff" stroke-width="2" />
              <text :x="mapX(pointB.x)" :y="mapY(pointB.z) + 3.5" text-anchor="middle" class="handle-txt">B</text>
            </g>
          </svg>
          <div class="drag-tip">拖动 A / B 端点</div>
        </div>

        <!-- 卡片 2：实时同源 SVG 地形剖面曲线（呼应教材 P28 图 1.43） -->
        <div class="bottom-profile-card">
          <div class="profile-header">
            <span class="profile-title">
              {{
                profileStats.scale.kind === 'zero'
                  ? 'AB 剖面 · 端点重合'
                  : `AB 剖面 · 约 ${profileStats.totalMeters}m`
              }}
            </span>
            <span class="exag-tag">{{ profileStats.scale.label }}</span>
          </div>

          <div class="profile-svg-box">
            <svg
              :viewBox="`0 0 ${PROF_W} ${PROF_H}`"
              preserveAspectRatio="xMidYMid meet"
              class="profile-svg"
              role="img"
              aria-label="沿 AB 线的地形剖面图"
              @click="handleProfileClick"
            >
              <!-- 海拔水平参考线（间隔 200m） -->
              <g v-for="elev in [-200, 0, 200, 400, 600]" :key="elev">
                <line
                  :x1="PAD_L"
                  :y1="profY(elev)"
                  :x2="PROF_W - PAD_R"
                  :y2="profY(elev)"
                  :stroke="elev === 0 ? '#38bdf8' : 'rgba(148,163,184,0.22)'"
                  :stroke-width="elev === 0 ? 1.4 : 0.8"
                  :stroke-dasharray="elev === 0 ? '4 2' : undefined"
                />
                <text :x="PAD_L - 5" :y="profY(elev) + 3" text-anchor="end" class="axis-txt">
                  {{ elev }}m
                </text>
              </g>

              <!-- 竖直投射虚线与交点（呼应图 1.43 转绘方法） -->
              <g v-for="(c, idx) in visibleCrossings" :key="idx">
                <line
                  :x1="profX(c.t)"
                  :y1="PAD_T"
                  :x2="profX(c.t)"
                  :y2="profY(c.elevation)"
                  stroke="rgba(244, 63, 94, 0.45)"
                  stroke-width="0.9"
                  stroke-dasharray="3 2"
                />
                <circle :cx="profX(c.t)" :cy="profY(c.elevation)" r="2.2" fill="#f43f5e" />
              </g>

              <!-- 剖面面积填充与轮廓曲线 -->
              <path :d="profileAreaPath" fill="rgba(56, 189, 248, 0.22)" />
              <path :d="profileCurvePath" fill="none" stroke="#38bdf8" stroke-width="2.2" />

              <!-- 点击曲线检查的联动标记 -->
              <g v-if="inspectSample">
                <line
                  :x1="profX(inspectSample.t)"
                  :y1="PAD_T"
                  :x2="profX(inspectSample.t)"
                  :y2="PROF_H - PAD_B"
                  stroke="#facc15"
                  stroke-width="1"
                />
                <circle
                  :cx="profX(inspectSample.t)"
                  :cy="profY(inspectSample.elevation)"
                  r="4"
                  fill="#facc15"
                />
                <text
                  :x="Math.min(PROF_W - 44, Math.max(PAD_L + 6, profX(inspectSample.t) + 6))"
                  :y="Math.max(24, profY(inspectSample.elevation) - 6)"
                  class="inspect-txt"
                >
                  {{ Math.round(inspectSample.elevation) }}m
                </text>
              </g>

              <!-- 左右端点 A / B 标签 -->
              <text :x="PAD_L" :y="PROF_H - 6" class="end-label-a">A 端</text>
              <text :x="PROF_W - PAD_R" :y="PROF_H - 6" text-anchor="end" class="end-label-b">B 端</text>
              <text :x="(PAD_L + PROF_W - PAD_R) / 2" :y="PROF_H - 6" text-anchor="middle" class="axis-txt">
                最低 {{ profileStats.minH }}m · 最高 {{ profileStats.maxH }}m（点曲线定位）
              </text>
            </svg>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.profile-stage {
  width: 100%;
  height: 100%;
  padding: 12px calc(12px + var(--dock-safe-right, 0px)) 20px 12px;
  background: var(--bg-stage);
  overflow: hidden;
  transition: padding-right 0.2s ease;
}

.profile-viewport {
  width: 100%;
  height: 100%;
  container-type: size;
  display: flex;
  align-items: center;
  justify-content: center;
}

/* 默认（竖屏 / 偏窄画布）：上下严格对齐，按容器高度反推最大同屏宽，绝不裁顶或出滚动条 */
.profile-stack {
  width: min(100cqw, calc((100cqh - 46px) * 0.92), 500px);
  max-height: 100cqh;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.top-map-card {
  position: relative;
  width: 100%;
  aspect-ratio: 320 / 190;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-float);
  touch-action: none;
  flex-shrink: 0;
}

.top-bg-canvas,
.top-map-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
}

.drag-handle {
  cursor: grab;
}

.drag-handle:active {
  cursor: grabbing;
}

.handle-txt {
  font-size: 10px;
  font-weight: 800;
  fill: #ffffff;
  pointer-events: none;
}

.drag-tip {
  position: absolute;
  left: 8px;
  top: 8px;
  padding: 3px 8px;
  border-radius: var(--radius-pill);
  background: var(--bg-hud);
  border: 1px solid var(--border-subtle);
  font-size: 10.5px;
  color: var(--accent-warm-text);
  white-space: nowrap;
  pointer-events: none;
}

.bottom-profile-card {
  width: 100%;
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  padding: 8px 10px 6px;
  box-shadow: var(--shadow-soft);
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
  min-height: 0;
}

.profile-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  font-size: 11px;
  color: var(--text-primary);
  white-space: nowrap;
  flex-shrink: 0;
}

.profile-title {
  overflow: hidden;
  text-overflow: ellipsis;
}

.exag-tag {
  flex-shrink: 0;
  min-width: 72px;
  text-align: center;
  color: var(--accent-warm-text);
  background: var(--accent-warm-soft);
  border: 1px solid rgba(245, 158, 11, 0.35);
  padding: 1px 7px;
  border-radius: var(--radius-pill);
  font-size: 10.5px;
  white-space: nowrap;
}

.profile-svg-box {
  width: 100%;
  min-height: 0;
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
}

.profile-svg {
  width: 100%;
  height: auto;
  max-height: 100%;
  display: block;
  cursor: pointer;
}

.axis-txt {
  font-size: 8.5px;
  fill: #94a3b8;
  font-family: var(--font-num);
}

.end-label-a {
  font-size: 9px;
  font-weight: 700;
  fill: #f87171;
}

.end-label-b {
  font-size: 9px;
  font-weight: 700;
  fill: #60a5fa;
}

.inspect-txt {
  font-size: 9.5px;
  font-weight: 700;
  fill: #fde047;
  font-family: var(--font-num);
}

/* 横屏 / 宽画布：自动转为左右等高双联画，拖左图 A/B 同步看右图剖面曲线 */
@container (min-width: 500px) and (min-aspect-ratio: 1.25 / 1) {
  .profile-stack {
    width: min(100cqw, 960px);
    height: min(100cqh, calc((100cqw - 12px) * 0.3), 360px);
    flex-direction: row;
    align-items: stretch;
    gap: 12px;
  }

  .top-map-card {
    flex: 1 1 50%;
    width: auto;
    height: 100%;
    aspect-ratio: auto;
  }

  .bottom-profile-card {
    flex: 1 1 50%;
    width: auto;
    height: 100%;
    padding: 10px 12px 8px;
  }
}

/* 手机矮横屏（容器宽 >= 400 且高 <= 320）：同样启用左右双联画以防上下挤爆 */
@container (min-width: 400px) and (max-height: 320px) {
  .profile-stack {
    width: 100cqw;
    height: min(100cqh, 240px);
    flex-direction: row;
    align-items: stretch;
    gap: 8px;
  }

  .top-map-card {
    flex: 1 1 50%;
    width: auto;
    height: 100%;
    aspect-ratio: auto;
  }

  .bottom-profile-card {
    flex: 1 1 50%;
    width: auto;
    height: 100%;
    padding: 6px 8px 4px;
  }
}
</style>

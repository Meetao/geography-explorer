<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, useTemplateRef } from 'vue'
import {
  CAMPUS_LANDMARKS,
  CAMPUS_SIZE,
  computeScaleBar,
  getGeographicDirection,
  getMapDistanceCm,
  getRealDistanceMeters,
  getScreenVisualDirection,
  type CampusLandmark,
  type LegendCategoryId,
} from '@/geo/mapMath'

const {
  rotationDeg,
  zoom,
  activeCategory,
  measureMode,
  measureFromId,
  measureToId,
} = defineProps<{
  rotationDeg: number
  zoom: number
  activeCategory: LegendCategoryId | null
  measureMode: boolean
  measureFromId: string
  measureToId: string
}>()

const emit = defineEmits<{
  updateZoom: [zoom: number]
  selectCategory: [category: LegendCategoryId | null]
  pickLandmark: [landmark: CampusLandmark]
  resetAll: []
}>()

const viewportRef = useTemplateRef<HTMLDivElement>('viewportEl')
const viewportWidth = shallowRef(360)
const viewportHeight = shallowRef(360)

/** 平移偏移量（CSS 像素，屏幕坐标系） */
const panX = shallowRef(0)
const panY = shallowRef(0)

/** 基础缩放：zoom = 1 时，校园画幅适配视口短边约 84% */
const basePxPerMeter = computed(() => {
  const sx = (viewportWidth.value * 0.84) / CAMPUS_SIZE.width
  const sy = (viewportHeight.value * 0.84) / CAMPUS_SIZE.height
  return Math.max(Math.min(sx, sy), 0.4)
})

const pxPerMeter = computed(() => basePxPerMeter.value * zoom)
const metersPerCssPx = computed(() => 1 / pxPerMeter.value)

const scaleBar = computed(() => computeScaleBar(metersPerCssPx.value, 84))

const fromLandmark = computed(
  () => CAMPUS_LANDMARKS.find((l) => l.id === measureFromId) ?? CAMPUS_LANDMARKS[12],
)
const toLandmark = computed(
  () => CAMPUS_LANDMARKS.find((l) => l.id === measureToId) ?? CAMPUS_LANDMARKS[2],
)

const measureSummary = computed(() => {
  const meters = getRealDistanceMeters(fromLandmark.value.center, toLandmark.value.center)
  const cm = getMapDistanceCm(fromLandmark.value.center, toLandmark.value.center, metersPerCssPx.value)
  const geoDir = getGeographicDirection(fromLandmark.value.center, toLandmark.value.center)
  const screenDir = getScreenVisualDirection(
    fromLandmark.value.center,
    toLandmark.value.center,
    rotationDeg,
  )
  const isSamePoint = geoDir === '同一点'
  return {
    meters: Math.round(meters),
    cm: cm.toFixed(1),
    geoDir,
    screenDir,
    isSamePoint,
    directionMismatch: !isSamePoint && geoDir !== screenDir,
  }
})

/** 地图整体变换（屏幕中心 -> 平移 -> 缩放 -> 绕校园中心旋转） */
const mapTransformStyle = computed(() => ({
  transform: `translate(${panX.value}px, ${panY.value}px) rotate(${rotationDeg}deg) scale(${zoom})`,
}))

const compassRotateStyle = computed(() => ({
  transform: `rotate(${rotationDeg}deg)`,
}))

/** 指针手势状态（单指超过阈值才捕获并平移 + 双指缩放，避免劫持工具按钮与地标点击） */
const activePointers = new Map<number, { x: number; y: number }>()
const capturedPointers = new Set<number>()
let gestureStartPanX = 0
let gestureStartPanY = 0
let gestureStartCenter = { x: 0, y: 0 }
let gestureStartPinchDist = 0
let gestureStartZoom = 1
let movedSignificantly = false

function clampZoom(v: number): number {
  return Math.max(0.6, Math.min(3.2, Math.round(v * 100) / 100))
}

function capturePointerSafe(el: HTMLElement, pointerId: number): void {
  if (capturedPointers.has(pointerId)) return
  try {
    el.setPointerCapture?.(pointerId)
    capturedPointers.add(pointerId)
  } catch {
    // 忽略指针已结束或浏览器不支持的场景
  }
}

function releasePointerSafe(el: HTMLElement | null, pointerId: number): void {
  if (!capturedPointers.has(pointerId)) return
  capturedPointers.delete(pointerId)
  try {
    el?.releasePointerCapture?.(pointerId)
  } catch {
    // 忽略已自动释放的情况
  }
}

/** 统一清理单个或全部手势状态（覆盖容器外松开鼠标、失焦与捕获丢失，杜绝无按键残留拖动） */
function cancelGesture(pointerId?: number): void {
  const el = viewportRef.value
  if (pointerId === undefined) {
    for (const pid of [...capturedPointers]) {
      releasePointerSafe(el, pid)
    }
    activePointers.clear()
    return
  }
  releasePointerSafe(el, pointerId)
  activePointers.delete(pointerId)
  if (activePointers.size === 1) {
    const [remaining] = activePointers.values()
    gestureStartCenter = { x: remaining.x, y: remaining.y }
    gestureStartPanX = panX.value
    gestureStartPanY = panY.value
  }
}

function handlePointerDown(e: PointerEvent): void {
  // 工具栏按钮和界面控件不参与地图拖动手势，保证点击直接命中按钮
  const target = e.target as HTMLElement | null
  if (target?.closest('.map-tools, button')) return

  const el = e.currentTarget as HTMLElement
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

  if (activePointers.size === 1) {
    movedSignificantly = false
    gestureStartPanX = panX.value
    gestureStartPanY = panY.value
    gestureStartCenter = { x: e.clientX, y: e.clientY }
  } else if (activePointers.size === 2) {
    movedSignificantly = true
    for (const pid of activePointers.keys()) {
      capturePointerSafe(el, pid)
    }
    const pts = [...activePointers.values()]
    gestureStartPinchDist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
    gestureStartZoom = zoom
    gestureStartPanX = panX.value
    gestureStartPanY = panY.value
    gestureStartCenter = {
      x: (pts[0].x + pts[1].x) / 2,
      y: (pts[0].y + pts[1].y) / 2,
    }
  }
}

function handlePointerMove(e: PointerEvent): void {
  if (!activePointers.has(e.pointerId)) return
  // 鼠标按键已在容器外松开时（buttons === 0），立即清理残留手势，防止悬停误拖动
  if (e.pointerType === 'mouse' && e.buttons === 0) {
    cancelGesture(e.pointerId)
    return
  }

  const el = e.currentTarget as HTMLElement
  activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY })

  if (activePointers.size === 1) {
    const dx = e.clientX - gestureStartCenter.x
    const dy = e.clientY - gestureStartCenter.y
    if (!movedSignificantly) {
      if (Math.hypot(dx, dy) <= 5) return
      movedSignificantly = true
      capturePointerSafe(el, e.pointerId)
    }
    panX.value = Math.max(-240, Math.min(240, gestureStartPanX + dx))
    panY.value = Math.max(-240, Math.min(240, gestureStartPanY + dy))
  } else if (activePointers.size === 2) {
    movedSignificantly = true
    const pts = [...activePointers.values()]
    const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y)
    if (gestureStartPinchDist > 10) {
      emit('updateZoom', clampZoom(gestureStartZoom * (dist / gestureStartPinchDist)))
    }
    const cx = (pts[0].x + pts[1].x) / 2
    const cy = (pts[0].y + pts[1].y) / 2
    panX.value = Math.max(-240, Math.min(240, gestureStartPanX + (cx - gestureStartCenter.x)))
    panY.value = Math.max(-240, Math.min(240, gestureStartPanY + (cy - gestureStartCenter.y)))
  }
}

function handlePointerUp(e: PointerEvent): void {
  cancelGesture(e.pointerId)
}

function handleLostPointerCapture(e: PointerEvent): void {
  // 手机触摸 SVG 子元素后由地图容器接管捕获时，子元素的 lostpointercapture 会冒泡到容器；
  // 仅当容器自身失去指针捕获时才清理手势，避免触摸拖动刚启动就被误取消
  if (e.target !== e.currentTarget) return
  cancelGesture(e.pointerId)
}

function handleWindowPointerEnd(e: PointerEvent): void {
  if (activePointers.has(e.pointerId)) {
    cancelGesture(e.pointerId)
  }
}

function handleWindowBlur(): void {
  cancelGesture()
}

function handleWheel(e: WheelEvent): void {
  e.preventDefault()
  const factor = e.deltaY < 0 ? 1.12 : 0.89
  emit('updateZoom', clampZoom(zoom * factor))
}

function handleLandmarkClick(landmark: CampusLandmark): void {
  if (movedSignificantly) return
  emit('pickLandmark', landmark)
}

function handleSymbolClick(category: LegendCategoryId): void {
  if (movedSignificantly) return
  emit('selectCategory', activeCategory === category ? null : category)
}

function handleReset(): void {
  panX.value = 0
  panY.value = 0
  emit('resetAll')
}

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  const el = viewportRef.value
  if (!el) return
  const sync = () => {
    viewportWidth.value = Math.max(el.clientWidth, 1)
    viewportHeight.value = Math.max(el.clientHeight, 1)
  }
  sync()
  resizeObserver = new ResizeObserver(sync)
  resizeObserver.observe(el)
  window.addEventListener('pointerup', handleWindowPointerEnd)
  window.addEventListener('pointercancel', handleWindowPointerEnd)
  window.addEventListener('blur', handleWindowBlur)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
  window.removeEventListener('pointerup', handleWindowPointerEnd)
  window.removeEventListener('pointercancel', handleWindowPointerEnd)
  window.removeEventListener('blur', handleWindowBlur)
  cancelGesture()
})

function isLandmarkDimmed(category: LegendCategoryId): boolean {
  return activeCategory !== null && activeCategory !== category
}

function isLandmarkSelected(id: string): boolean {
  return measureMode && (id === measureFromId || id === measureToId)
}

function landmarkFill(category: LegendCategoryId): string {
  switch (category) {
    case 'building':
      return '#f5cfa0'
    case 'sports':
      return '#f0a6b3'
    case 'green':
      return '#86c67c'
    case 'gate':
      return '#fde047'
    default:
      return '#cbd5e1'
  }
}

function landmarkStroke(category: LegendCategoryId): string {
  switch (category) {
    case 'building':
      return '#b47b3e'
    case 'sports':
      return '#c0556d'
    case 'green':
      return '#4f8f47'
    case 'gate':
      return '#b45309'
    default:
      return '#64748b'
  }
}
</script>

<template>
  <div
    ref="viewportEl"
    class="map-viewport"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerUp"
    @pointercancel="handlePointerUp"
    @lostpointercapture="handleLostPointerCapture"
    @wheel="handleWheel"
  >
    <!-- 可平移/缩放/旋转的校园平面 SVG -->
    <div class="map-canvas-center">
      <div class="map-transform-layer" :style="mapTransformStyle">
        <svg
          :width="CAMPUS_SIZE.width * basePxPerMeter"
          :height="CAMPUS_SIZE.height * basePxPerMeter"
          :viewBox="`0 0 ${CAMPUS_SIZE.width} ${CAMPUS_SIZE.height}`"
          class="campus-svg"
          role="img"
          aria-label="校园平面示意图"
        >
          <!-- 校园背景底板 -->
          <rect x="0" y="0" :width="CAMPUS_SIZE.width" :height="CAMPUS_SIZE.height" rx="8" fill="#eef6ea" stroke="#94a3b8" stroke-width="2" />

          <!-- 北侧河流（可点选高亮水系图例） -->
          <g
            class="svg-clickable"
            :class="{ 'is-dimmed': isLandmarkDimmed('water') }"
            @click.stop="handleSymbolClick('water')"
          >
            <path
              d="M 0 18 Q 60 8, 120 19 T 240 16 L 240 31 Q 180 34, 120 32 T 0 30 Z"
              fill="#60a5fa"
              stroke="#2563eb"
              stroke-width="1.2"
            />
            <text x="120" y="25" text-anchor="middle" class="svg-water-label">清溪河（河流）</text>
          </g>

          <!-- 校内主干道与南侧校外公路 -->
          <g
            class="svg-clickable"
            :class="{ 'is-dimmed': isLandmarkDimmed('road') }"
            @click.stop="handleSymbolClick('road')"
          >
            <rect x="10" y="264" width="220" height="12" fill="#cbd5e1" stroke="#64748b" stroke-width="1" />
            <line x1="18" y1="270" x2="222" y2="270" stroke="#ffffff" stroke-width="1.2" stroke-dasharray="6 5" />
            <!-- 校内纵向与横向通道 -->
            <rect x="92" y="84" width="10" height="168" fill="#e2e8f0" />
            <rect x="142" y="84" width="10" height="168" fill="#e2e8f0" />
            <rect x="18" y="88" width="208" height="9" fill="#e2e8f0" />
            <rect x="18" y="194" width="130" height="8" fill="#e2e8f0" />
            <rect x="18" y="236" width="130" height="10" fill="#e2e8f0" />
            <text x="188" y="273" text-anchor="middle" class="svg-road-label">校前公路</text>
          </g>

          <!-- 四周点缀绿地 -->
          <g
            class="svg-clickable"
            :class="{ 'is-dimmed': isLandmarkDimmed('green') }"
            @click.stop="handleSymbolClick('green')"
          >
            <rect x="54" y="96" width="34" height="18" rx="3" fill="#86c67c" stroke="#4f8f47" stroke-width="0.9" />
            <rect x="16" y="238" width="32" height="18" rx="3" fill="#86c67c" stroke="#4f8f47" stroke-width="0.9" />
          </g>

          <!-- 校园地标建筑、运动场与大门 -->
          <g
            v-for="item in CAMPUS_LANDMARKS"
            :key="item.id"
            class="svg-clickable"
            :class="{
              'is-dimmed': isLandmarkDimmed(item.category),
              'is-picked': isLandmarkSelected(item.id),
            }"
            @click.stop="handleLandmarkClick(item)"
          >
            <rect
              :x="item.x"
              :y="item.y"
              :width="item.w"
              :height="item.h"
              :rx="item.id === 'stadium' ? 28 : 4"
              :fill="landmarkFill(item.category)"
              :stroke="isLandmarkSelected(item.id) ? '#0284c7' : landmarkStroke(item.category)"
              :stroke-width="isLandmarkSelected(item.id) ? 2.6 : 1.2"
            />
            <!-- 运动场内环绿地跑道细节 -->
            <rect
              v-if="item.id === 'stadium'"
              :x="item.x + 12"
              :y="item.y + 12"
              :width="item.w - 24"
              :height="item.h - 24"
              rx="18"
              fill="#86c67c"
              stroke="#ffffff"
              stroke-width="1"
            />
            <text
              :x="item.center.x"
              :y="item.center.y + 3"
              text-anchor="middle"
              class="svg-building-label"
            >
              {{ item.name }}
            </text>
          </g>

          <!-- 两点测距与方位连线 -->
          <g v-if="measureMode" class="measure-layer">
            <line
              :x1="fromLandmark.center.x"
              :y1="fromLandmark.center.y"
              :x2="toLandmark.center.x"
              :y2="toLandmark.center.y"
              stroke="#0284c7"
              stroke-width="2.4"
              stroke-dasharray="5 3"
            />
            <circle :cx="fromLandmark.center.x" :cy="fromLandmark.center.y" r="4.8" fill="#ef4444" stroke="#ffffff" stroke-width="1.5" />
            <circle :cx="toLandmark.center.x" :cy="toLandmark.center.y" r="4.8" fill="#0284c7" stroke="#ffffff" stroke-width="1.5" />
          </g>
        </svg>
      </div>
    </div>

    <!-- 左上角：随地图严格同步旋转的指向标（教材 P16—17 指向标定向） -->
    <div class="compass-card" aria-label="地图指向标">
      <div class="compass-dial" :style="compassRotateStyle">
        <span class="compass-n">北 N</span>
        <svg width="46" height="46" viewBox="0 0 46 46" aria-hidden="true">
          <circle cx="23" cy="23" r="20" fill="none" stroke="rgba(148,163,184,0.35)" stroke-width="1" />
          <polygon points="23,5 28,23 23,19 18,23" fill="#ef4444" />
          <polygon points="23,41 28,23 23,27 18,23" fill="#cbd5e1" />
          <line x1="7" y1="23" x2="39" y2="23" stroke="rgba(148,163,184,0.45)" stroke-width="1" />
        </svg>
        <span class="compass-e">东</span>
        <span class="compass-s">南</span>
        <span class="compass-w">西</span>
      </div>
      <span class="compass-angle">指向标 {{ Math.round(rotationDeg) }}°</span>
    </div>

    <!-- 右上角：缩放与复位快捷按钮 -->
    <div class="map-tools">
      <button type="button" class="tool-btn" aria-label="放大地图" @click="emit('updateZoom', clampZoom(zoom * 1.2))">+</button>
      <button type="button" class="tool-btn" aria-label="缩小地图" @click="emit('updateZoom', clampZoom(zoom / 1.2))">−</button>
      <button type="button" class="tool-btn is-text" @click="handleReset">复位</button>
    </div>

    <!-- 左下角：动态线段比例尺 + 数字比例尺 -->
    <div class="scale-card" aria-label="动态比例尺">
      <div class="scale-bar-row">
        <span class="scale-zero">0</span>
        <div class="scale-bar-line" :style="{ width: `${Math.round(scaleBar.widthPx)}px` }" />
        <span class="scale-end">{{ scaleBar.label }}</span>
      </div>
      <div class="scale-ratio">数字比例尺 {{ scaleBar.ratioText }}</div>
    </div>

    <!-- 右下角（开启量算时）：两点方位与距离实时卡 -->
    <div v-if="measureMode" class="measure-badge">
      <div v-if="measureSummary.isSamePoint" class="measure-title">
        {{ fromLandmark.name }}（请点选另一地标）
      </div>
      <div v-else class="measure-title">
        {{ toLandmark.name }} 在 {{ fromLandmark.name }} 的
        <strong>{{ measureSummary.geoDir }}</strong>（按指向标）
      </div>
      <div class="measure-sub">
        图上约 {{ measureSummary.cm }} cm · 实地约 {{ measureSummary.meters }} 米
      </div>
      <div v-if="measureSummary.directionMismatch" class="measure-warn">
        旋转后屏幕看似“{{ measureSummary.screenDir }}”，切勿按上北下南直猜
      </div>
    </div>
  </div>
</template>

<style scoped>
.map-viewport {
  position: relative;
  width: 100%;
  height: 100%;
  overflow: hidden;
  background: var(--bg-stage);
  touch-action: none;
  user-select: none;
}

.map-canvas-center {
  position: absolute;
  inset: 0 var(--dock-safe-right, 0px) 0 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
  transition: right 0.2s ease;
}

.map-transform-layer {
  transform-origin: center center;
  will-change: transform;
  pointer-events: auto;
}

.campus-svg {
  display: block;
  border-radius: 10px;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
}

.svg-clickable {
  cursor: pointer;
  transition: opacity 0.15s ease;
}

.svg-clickable.is-dimmed {
  opacity: 0.28;
}

.svg-building-label {
  font-size: 8.5px;
  font-weight: 700;
  fill: #1e293b;
  pointer-events: none;
}

.svg-water-label {
  font-size: 7.8px;
  font-weight: 600;
  fill: #eff6ff;
  pointer-events: none;
}

.svg-road-label {
  font-size: 7px;
  font-weight: 600;
  fill: #334155;
  pointer-events: none;
}

.measure-layer {
  pointer-events: none;
}

.compass-card {
  position: absolute;
  top: 12px;
  left: 12px;
  z-index: 3;
  width: 96px;
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-md);
  padding: 6px 8px 5px;
  box-shadow: var(--shadow-soft);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  pointer-events: none;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

.compass-dial {
  position: relative;
  width: 60px;
  height: 60px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.compass-n,
.compass-e,
.compass-s,
.compass-w {
  position: absolute;
  font-size: 10px;
  font-weight: 700;
  line-height: 1;
}

.compass-n {
  top: 0;
  color: #f87171;
}

.compass-s {
  bottom: 0;
  color: var(--text-secondary);
}

.compass-e {
  right: 0;
  color: var(--text-secondary);
}

.compass-w {
  left: 0;
  color: var(--text-secondary);
}

.compass-angle {
  font-size: 10.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.map-tools {
  position: absolute;
  top: 12px;
  right: 12px;
  z-index: 3;
  display: flex;
  gap: 6px;
}

.tool-btn {
  min-width: 34px;
  min-height: 34px;
  padding: 0 10px;
  border-radius: var(--radius-pill);
  border: 1px solid var(--border-strong);
  background: var(--bg-hud);
  color: var(--text-primary);
  font-size: 16px;
  font-weight: 700;
  box-shadow: var(--shadow-soft);
  transition: background-color 0.15s ease, border-color 0.15s ease;
}

.tool-btn:hover {
  background: var(--bg-surface-hover);
  border-color: var(--accent-border);
}

.tool-btn.is-text {
  font-size: 12px;
  font-weight: 600;
}

.scale-card {
  position: absolute;
  left: 12px;
  bottom: 20px;
  z-index: 3;
  width: 172px;
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  border-radius: var(--radius-sm);
  padding: 6px 10px;
  box-shadow: var(--shadow-soft);
  display: flex;
  flex-direction: column;
  gap: 3px;
  pointer-events: none;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

.scale-bar-row {
  display: flex;
  align-items: flex-end;
  gap: 5px;
  font-size: 11px;
  font-weight: 600;
  color: var(--text-primary);
  white-space: nowrap;
}

.scale-bar-line {
  height: 7px;
  border-left: 2px solid #f8fafc;
  border-right: 2px solid #f8fafc;
  border-bottom: 2px solid #f8fafc;
  min-width: 24px;
}

.scale-ratio {
  font-size: 11px;
  color: var(--accent);
  white-space: nowrap;
}

.measure-badge {
  position: absolute;
  right: calc(12px + var(--dock-safe-right, 0px));
  bottom: 20px;
  z-index: 3;
  width: 236px;
  background: var(--bg-hud);
  border: 1px solid var(--accent-border);
  border-radius: var(--radius-sm);
  padding: 7px 10px;
  box-shadow: var(--shadow-soft);
  display: flex;
  flex-direction: column;
  gap: 2px;
  pointer-events: none;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
  transition: right 0.2s ease;
}

.measure-title {
  font-size: 12px;
  color: var(--text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.measure-title strong {
  color: #fde047;
}

.measure-sub {
  font-size: 11px;
  color: var(--accent);
  white-space: nowrap;
}

.measure-warn {
  font-size: 10.5px;
  color: #fca5a5;
  line-height: 1.35;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 480px) {
  .scale-card {
    bottom: 12px;
    width: 158px;
  }

  .measure-badge {
    left: 12px;
    right: auto;
    bottom: 72px;
    width: 220px;
  }
}
</style>

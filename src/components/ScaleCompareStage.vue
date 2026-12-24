<script setup lang="ts">
import { computed, onMounted, onUnmounted, shallowRef, useTemplateRef } from 'vue'
import {
  SCALE_COMPARE_LEVELS,
  computeScaleBar,
  type ScaleLevelId,
} from '@/geo/mapMath'

const { activeLevelId } = defineProps<{
  activeLevelId: ScaleLevelId
}>()

const frameRef = useTemplateRef<HTMLDivElement>('frameEl')
const frameWidthPx = shallowRef(320)

const currentLevel = computed(
  () => SCALE_COMPARE_LEVELS.find((l) => l.id === activeLevelId) ?? SCALE_COMPARE_LEVELS[0],
)

const scaleInfo = computed(() => {
  const mpp = currentLevel.value.spanWidthMeters / Math.max(frameWidthPx.value, 120)
  return computeScaleBar(mpp, 86)
})

const compactScaleRank = computed(() =>
  currentLevel.value.scaleRankText.replace(/^比例尺/, ''),
)

const compactScopeText = computed(() => {
  const { spanWidthMeters, spanHeightMeters, id } = currentLevel.value
  const rank = id === 'district' ? '大' : id === 'neighborhood' ? '适中' : '小'
  if (spanWidthMeters >= 1000) {
    const wKm = +(spanWidthMeters / 1000).toFixed(2)
    const hKm = +(spanHeightMeters / 1000).toFixed(2)
    return `${rank} · ${wKm}×${hKm} km`
  }
  return `${rank} · ${spanWidthMeters}×${spanHeightMeters} m`
})

const compactDetailText = computed(() =>
  currentLevel.value.detailRankText.replace(/^内容/, ''),
)

let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  const el = frameRef.value
  if (!el) return
  const sync = () => {
    frameWidthPx.value = Math.max(el.clientWidth, 120)
  }
  sync()
  resizeObserver = new ResizeObserver(sync)
  resizeObserver.observe(el)
})

onUnmounted(() => {
  resizeObserver?.disconnect()
})
</script>

<template>
  <div class="compare-stage">
    <!-- 固定同图幅 4:3 画框，直观对比不同范围对应的比例尺与详略 -->
    <div class="same-frame-wrapper">
      <div class="frame-header">
        <span class="frame-title">{{ currentLevel.title }}</span>
        <span class="frame-tag">相同图幅视口</span>
      </div>

      <div ref="frameEl" class="fixed-map-frame">
        <!-- 档位 1：城区略图（6400m × 4800m，小比例尺、大范围、内容简略） -->
        <svg
          v-if="activeLevelId === 'district'"
          viewBox="0 0 320 240"
          class="frame-svg"
          role="img"
          aria-label="阳光城区略图"
        >
          <rect width="320" height="240" fill="#eef4ee" />
          <!-- 城市河流 -->
          <path d="M 0 65 Q 90 42, 175 78 T 320 56" fill="none" stroke="#60a5fa" stroke-width="10" />
          <!-- 城区环线与高速干道 -->
          <rect x="64" y="48" width="192" height="144" rx="26" fill="none" stroke="#f59e0b" stroke-width="4" />
          <line x1="0" y1="120" x2="320" y2="120" stroke="#94a3b8" stroke-width="3.5" />
          <line x1="160" y1="0" x2="160" y2="240" stroke="#94a3b8" stroke-width="3.5" />
          <!-- 铁路 -->
          <line x1="20" y1="220" x2="300" y2="18" stroke="#334155" stroke-width="3" />
          <line x1="20" y1="220" x2="300" y2="18" stroke="#ffffff" stroke-width="1.6" stroke-dasharray="6 6" />
          <!-- 大公园绿块 -->
          <ellipse cx="78" cy="86" rx="22" ry="14" fill="#86c67c" />
          <text x="78" y="89" text-anchor="middle" class="lbl-sm">西郊公园</text>
          <ellipse cx="242" cy="166" rx="24" ry="15" fill="#86c67c" />
          <text x="242" y="169" text-anchor="middle" class="lbl-sm">东湖公园</text>
          <!-- 火车站与市中心 -->
          <circle cx="235" cy="68" r="5" fill="#0f172a" stroke="#ffffff" stroke-width="1.5" />
          <text x="235" y="58" text-anchor="middle" class="lbl-md">阳光火车站</text>
          <circle cx="160" cy="120" r="4" fill="#ef4444" />
          <text x="160" y="111" text-anchor="middle" class="lbl-md">阳光中学</text>
          <!-- 标出下一档“校园周边”在这幅大图里只占中心一小格 -->
          <rect
            x="128"
            y="96"
            width="64"
            height="48"
            fill="rgba(239, 68, 68, 0.1)"
            stroke="#ef4444"
            stroke-width="1.6"
            stroke-dasharray="4 3"
          />
          <text x="160" y="156" text-anchor="middle" class="lbl-hint">红框 = 校园周边图范围</text>
        </svg>

        <!-- 档位 2：校园周边街区图（1280m × 960m，中比例尺） -->
        <svg
          v-else-if="activeLevelId === 'neighborhood'"
          viewBox="0 0 320 240"
          class="frame-svg"
          role="img"
          aria-label="阳光中学周边街区图"
        >
          <rect width="320" height="240" fill="#f1f6ee" />
          <!-- 街区绿地与社区 -->
          <rect x="20" y="20" width="90" height="68" rx="6" fill="#dbeafe" stroke="#93c5fd" />
          <text x="65" y="57" text-anchor="middle" class="lbl-md">晨光小区</text>
          <rect x="210" y="20" width="90" height="68" rx="6" fill="#dcfce7" stroke="#86efac" />
          <text x="255" y="57" text-anchor="middle" class="lbl-md">社区绿园</text>
          <rect x="20" y="154" width="90" height="66" rx="6" fill="#fef3c7" stroke="#fcd34d" />
          <text x="65" y="190" text-anchor="middle" class="lbl-md">文教书店街</text>
          <rect x="210" y="154" width="90" height="66" rx="6" fill="#dbeafe" stroke="#93c5fd" />
          <text x="255" y="190" text-anchor="middle" class="lbl-md">新星小区</text>
          <!-- 周边街道 -->
          <rect x="0" y="96" width="320" height="12" fill="#cbd5e1" />
          <rect x="0" y="138" width="320" height="10" fill="#cbd5e1" />
          <rect x="116" y="0" width="10" height="240" fill="#cbd5e1" />
          <rect x="194" y="0" width="10" height="240" fill="#cbd5e1" />
          <text x="56" y="105" text-anchor="middle" class="lbl-sm">学苑路</text>
          <text x="262" y="146" text-anchor="middle" class="lbl-sm">清溪南路</text>
          <!-- 小河 -->
          <path d="M 0 14 Q 160 22, 320 12" fill="none" stroke="#60a5fa" stroke-width="8" />
          <text x="160" y="16" text-anchor="middle" class="lbl-water">清溪河</text>
          <!-- 公交站 -->
          <circle cx="110" cy="143" r="4" fill="#0284c7" />
          <text x="95" y="135" text-anchor="middle" class="lbl-sm">中学公交站</text>
          <!-- 阳光中学校园轮廓（下一档范围） -->
          <rect
            x="128"
            y="96"
            width="64"
            height="48"
            rx="4"
            fill="#fde68a"
            stroke="#ef4444"
            stroke-width="1.8"
            stroke-dasharray="4 3"
          />
          <text x="160" y="123" text-anchor="middle" class="lbl-md">阳光中学</text>
          <text x="160" y="164" text-anchor="middle" class="lbl-hint">红框 = 校园内部图范围</text>
        </svg>

        <!-- 档位 3：校园内部平面图（256m × 192m，大比例尺、小范围、内容最详细） -->
        <svg
          v-else
          viewBox="0 0 320 240"
          class="frame-svg"
          role="img"
          aria-label="阳光中学校园平面图"
        >
          <rect width="320" height="240" fill="#eef6ea" />
          <!-- 校旁小河与道路 -->
          <path d="M 0 18 Q 160 28, 320 16" fill="none" stroke="#60a5fa" stroke-width="12" />
          <text x="160" y="21" text-anchor="middle" class="lbl-water">清溪河</text>
          <rect x="0" y="218" width="320" height="18" fill="#cbd5e1" />
          <text x="256" y="230" text-anchor="middle" class="lbl-sm">校前公路</text>
          <!-- 细化到每栋楼与操场 -->
          <rect x="20" y="42" width="44" height="58" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="42" y="74" text-anchor="middle" class="lbl-md">宿舍楼</text>
          <rect x="74" y="42" width="52" height="36" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="100" y="63" text-anchor="middle" class="lbl-md">食堂</text>
          <rect x="136" y="42" width="60" height="38" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="166" y="64" text-anchor="middle" class="lbl-md">图书馆</text>
          <rect x="208" y="42" width="48" height="44" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="232" y="67" text-anchor="middle" class="lbl-md">实验楼</text>
          <rect x="264" y="42" width="38" height="44" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="283" y="67" text-anchor="middle" class="lbl-sm">校史馆</text>

          <rect x="136" y="92" width="60" height="44" rx="5" fill="#86c67c" stroke="#4f8f47" />
          <text x="166" y="117" text-anchor="middle" class="lbl-md">中心花园</text>

          <rect x="20" y="114" width="106" height="34" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="73" y="134" text-anchor="middle" class="lbl-md">东/西教学楼</text>
          <rect x="28" y="160" width="118" height="28" rx="4" fill="#f5cfa0" stroke="#b47b3e" />
          <text x="87" y="177" text-anchor="middle" class="lbl-md">主教学楼</text>

          <rect x="206" y="100" width="96" height="96" rx="28" fill="#f0a6b3" stroke="#c0556d" />
          <rect x="220" y="114" width="68" height="68" rx="18" fill="#86c67c" stroke="#ffffff" />
          <text x="254" y="151" text-anchor="middle" class="lbl-md">运动场</text>

          <rect x="74" y="198" width="54" height="18" rx="3" fill="#fde047" stroke="#b45309" />
          <text x="101" y="210" text-anchor="middle" class="lbl-sm">学校大门</text>
        </svg>

        <!-- 图内常驻比例尺条 -->
        <div class="frame-scale-overlay">
          <div class="frame-scale-row">
            <span>0</span>
            <div class="frame-scale-line" :style="{ width: `${Math.round(scaleInfo.widthPx)}px` }" />
            <span>{{ scaleInfo.label }}</span>
          </div>
          <span class="frame-scale-ratio">{{ scaleInfo.ratioText }}</span>
        </div>
      </div>

      <!-- 教材 P22 活动同款结论对照条：去掉重复前缀、完整展示绝不省略且高度稳定 -->
      <div class="compare-metrics">
        <div class="metric-chip">
          <span class="metric-k">比例尺</span>
          <strong class="metric-v">{{ compactScaleRank }} · {{ scaleInfo.ratioText }}</strong>
        </div>
        <div class="metric-chip">
          <span class="metric-k">表示范围</span>
          <strong class="metric-v">{{ compactScopeText }}</strong>
        </div>
        <div class="metric-chip is-wide">
          <span class="metric-k">内容详略</span>
          <strong class="metric-v is-wrap">{{ compactDetailText }}</strong>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.compare-stage {
  width: 100%;
  height: 100%;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 14px calc(14px + var(--dock-safe-right, 0px)) 24px 14px;
  background: var(--bg-stage);
  overflow: auto;
  transition: padding-right 0.2s ease;
}

.same-frame-wrapper {
  width: 100%;
  max-width: 460px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.frame-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.frame-title {
  font-size: 14px;
  font-weight: 700;
  color: var(--text-primary);
}

.frame-tag {
  flex-shrink: 0;
  font-size: 11px;
  color: #fde68a;
  background: rgba(245, 158, 11, 0.16);
  border: 1px solid rgba(245, 158, 11, 0.45);
  padding: 2px 8px;
  border-radius: var(--radius-pill);
  white-space: nowrap;
}

.fixed-map-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  border-radius: var(--radius-md);
  overflow: hidden;
  border: 1px solid var(--border-strong);
  box-shadow: var(--shadow-float);
  background: #eef6ea;
}

.frame-svg {
  display: block;
  width: 100%;
  height: 100%;
}

.lbl-md {
  font-size: 10.5px;
  font-weight: 700;
  fill: #1e293b;
}

.lbl-sm {
  font-size: 8.5px;
  font-weight: 600;
  fill: #334155;
}

.lbl-water {
  font-size: 8.5px;
  font-weight: 700;
  fill: #ffffff;
}

.lbl-hint {
  font-size: 8.5px;
  font-weight: 700;
  fill: #dc2626;
}

.frame-scale-overlay {
  position: absolute;
  left: 8px;
  bottom: 8px;
  width: 162px;
  background: var(--bg-hud);
  border: 1px solid var(--border-strong);
  border-radius: 6px;
  padding: 4px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

.frame-scale-row {
  display: flex;
  align-items: flex-end;
  gap: 4px;
  font-size: 10.5px;
  font-weight: 600;
  color: #f8fafc;
  white-space: nowrap;
}

.frame-scale-line {
  height: 6px;
  border-left: 2px solid #f8fafc;
  border-right: 2px solid #f8fafc;
  border-bottom: 2px solid #f8fafc;
}

.frame-scale-ratio {
  font-size: 10.5px;
  color: var(--accent);
  white-space: nowrap;
}

.compare-metrics {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}

.metric-chip {
  background: var(--bg-hud);
  border: 1px solid var(--border-subtle);
  border-radius: var(--radius-sm);
  padding: 6px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.metric-chip.is-wide {
  grid-column: span 2;
  min-height: 52px;
}

.metric-k {
  font-size: 10.5px;
  color: var(--text-secondary);
  white-space: nowrap;
}

.metric-v {
  font-size: 11.5px;
  line-height: 1.35;
  color: var(--text-primary);
  white-space: nowrap;
  font-family: var(--font-num);
  font-variant-numeric: tabular-nums;
}

.metric-v.is-wrap {
  white-space: normal;
}
</style>

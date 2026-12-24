import { onMounted, onUnmounted, shallowRef } from 'vue'

interface WebkitFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null
  webkitExitFullscreen?: () => Promise<void> | void
}

interface WebkitFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void
}

interface LockableScreenOrientation extends ScreenOrientation {
  lock?: (orientation: 'landscape' | 'portrait' | 'natural' | 'any') => Promise<void>
}

/**
 * 统一管理全屏、沉浸画幅降级（兼容 iOS Safari / 微信）与原生横屏方向锁。
 * 刻意避免使用 CSS rotate(90deg) 强转画布，防止 3D 球体拖拽方向与射线拾取坐标错乱。
 */
export function useViewportDisplay() {
  const isNativeFullscreen = shallowRef(false)
  const isImmersive = shallowRef(false)
  const isLandscapeLocked = shallowRef(false)
  const showLandscapeBtn = shallowRef(false)
  const hintMessage = shallowRef<string | null>(null)

  let enteredFullscreenByLandscape = false
  let hintTimer: number | null = null
  let mobileQuery: MediaQueryList | null = null

  function showHint(text: string): void {
    hintMessage.value = text
    if (hintTimer !== null) {
      window.clearTimeout(hintTimer)
    }
    hintTimer = window.setTimeout(() => {
      hintMessage.value = null
      hintTimer = null
    }, 2800)
  }

  function getFullscreenElement(): Element | null {
    const doc = document as WebkitFullscreenDocument
    return doc.fullscreenElement ?? doc.webkitFullscreenElement ?? null
  }

  async function requestNativeFullscreen(): Promise<boolean> {
    const el = document.documentElement as WebkitFullscreenElement
    try {
      if (el.requestFullscreen) {
        await el.requestFullscreen()
        return true
      }
      if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen()
        return Boolean(getFullscreenElement())
      }
    } catch {
      // iOS Safari / 微信 WebView 等环境会拒绝或不支持，交由沉浸模式平滑降级
    }
    return false
  }

  async function exitNativeFullscreen(): Promise<void> {
    const doc = document as WebkitFullscreenDocument
    try {
      if (doc.fullscreenElement && doc.exitFullscreen) {
        await doc.exitFullscreen()
      } else if (doc.webkitFullscreenElement && doc.webkitExitFullscreen) {
        await doc.webkitExitFullscreen()
      }
    } catch {
      // 忽略浏览器已主动退出全屏时的异常
    }
  }

  function unlockOrientationSafely(): void {
    try {
      screen.orientation?.unlock?.()
    } catch {
      // 忽略不支持 unlock 的浏览器
    }
    isLandscapeLocked.value = false
  }

  async function toggleFullscreen(): Promise<void> {
    if (isNativeFullscreen.value || isImmersive.value) {
      isImmersive.value = false
      if (isLandscapeLocked.value) {
        unlockOrientationSafely()
      }
      enteredFullscreenByLandscape = false
      if (getFullscreenElement()) {
        await exitNativeFullscreen()
      }
      return
    }

    const nativeOk = await requestNativeFullscreen()
    if (!nativeOk) {
      // iOS Safari / 微信降级为纯画幅沉浸模式，隐藏顶栏与面板
      isImmersive.value = true
    }
  }

  async function toggleLandscape(): Promise<void> {
    if (isLandscapeLocked.value) {
      unlockOrientationSafely()
      if (enteredFullscreenByLandscape && getFullscreenElement()) {
        enteredFullscreenByLandscape = false
        await exitNativeFullscreen()
      }
      return
    }

    const orientation = screen.orientation as LockableScreenOrientation | undefined
    if (!orientation || typeof orientation.lock !== 'function') {
      isImmersive.value = true
      showHint('请关闭系统方向锁定后横握手机观看')
      return
    }

    // 主流移动浏览器（如安卓 Chrome）要求先进入原生全屏才能锁定屏幕方向
    const wasFullscreen = Boolean(getFullscreenElement())
    if (!wasFullscreen) {
      const fsOk = await requestNativeFullscreen()
      if (fsOk) {
        enteredFullscreenByLandscape = true
      }
    }

    try {
      await orientation.lock('landscape')
      isLandscapeLocked.value = true
    } catch {
      // 系统拒绝锁横屏（如桌面端、微信 WebView、iOS）时保留全画幅沉浸体验并给出清晰提示
      if (!getFullscreenElement()) {
        isImmersive.value = true
      }
      showHint('当前浏览器需关闭系统方向锁定后横握手机')
    }
  }

  function exitImmersive(): void {
    isImmersive.value = false
    if (isLandscapeLocked.value) {
      unlockOrientationSafely()
    }
    if (getFullscreenElement()) {
      void exitNativeFullscreen()
    }
  }

  function handleFullscreenChange(): void {
    const active = Boolean(getFullscreenElement())
    isNativeFullscreen.value = active
    if (!active) {
      enteredFullscreenByLandscape = false
      if (isLandscapeLocked.value) {
        unlockOrientationSafely()
      }
    }
  }

  function handleKeydown(e: KeyboardEvent): void {
    if (e.key === 'Escape' && isImmersive.value) {
      isImmersive.value = false
    }
  }

  function updateMobileCapability(): void {
    const isCoarse = window.matchMedia?.('(pointer: coarse)').matches ?? false
    const isNarrow = window.innerWidth <= 900
    showLandscapeBtn.value = isCoarse || isNarrow
  }

  onMounted(() => {
    isNativeFullscreen.value = Boolean(getFullscreenElement())
    updateMobileCapability()

    mobileQuery = window.matchMedia('(max-width: 900px)')
    mobileQuery.addEventListener?.('change', updateMobileCapability)
    window.addEventListener('resize', updateMobileCapability)
    document.addEventListener('fullscreenchange', handleFullscreenChange)
    document.addEventListener('webkitfullscreenchange', handleFullscreenChange)
    window.addEventListener('keydown', handleKeydown)
  })

  onUnmounted(() => {
    if (hintTimer !== null) {
      window.clearTimeout(hintTimer)
    }
    mobileQuery?.removeEventListener?.('change', updateMobileCapability)
    window.removeEventListener('resize', updateMobileCapability)
    document.removeEventListener('fullscreenchange', handleFullscreenChange)
    document.removeEventListener('webkitfullscreenchange', handleFullscreenChange)
    window.removeEventListener('keydown', handleKeydown)
  })

  return {
    isNativeFullscreen,
    isImmersive,
    isLandscapeLocked,
    showLandscapeBtn,
    hintMessage,
    toggleFullscreen,
    toggleLandscape,
    exitImmersive,
  }
}

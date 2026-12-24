import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { GeoCoord } from '@/geo/coordinates'
import { utcHoursToEarthRotationY, vec3ToLatLon } from '@/geo/coordinates'
import { getClimateZoneByLat, type ClimateZoneId } from '@/geo/seasons'
import type { TerrainModelId, TerrainPoint } from '@/geo/terrain'
import {
  computeLatLonCameraPosition,
  computePresetCameraPosition,
  computeRevolutionCameraPose,
  computeRevolutionOverviewDistance,
  computeTerrainCameraPose,
  followMovingEarthInCloseup,
  snapRevolutionCameraOnInterrupt,
  stepCameraLerp,
  type CameraPreset,
  type RevolutionViewMode,
} from './camera/stageCamera'
import {
  createFallbackEarthTexture,
  disposeObject3D,
  type LabelSpriteMeta,
} from './earthPrimitives'
import { DayNightLayer } from './layers/dayNightLayer'
import { FiveZonesLayer } from './layers/fiveZonesLayer'
import { GraticuleLayer } from './layers/graticuleLayer'
import {
  AXIAL_TILT_RAD,
  EARTH_RADIUS,
  ORBIT_EARTH_SCALE,
  type LayerRegistryContext,
} from './layers/layerContext'
import { RevolutionLayer } from './layers/revolutionLayer'
import { TerrainLayer } from './layers/terrainLayer'
import { layoutTerrainScreenLabels, type ScreenLabelBox } from './terrainLabelLayout'

export type { CameraPreset, RevolutionViewMode }

export type EarthMode =
  | 'globe-lines'
  | 'hemispheres'
  | 'grid-locator'
  | 'rotation-day-night'
  | 'revolution-seasons'
  | 'five-zones'
  | 'terrain-mountain-3d'
  | 'terrain-landforms-3d'

export type HemisphereMode = 'north-south' | 'east-west'

export interface EarthSceneState {
  mode: EarthMode
  // 视图 ①：地球仪与经纬线（及 ②③ 共享的洲洋/国家参考图层）
  showAxis: boolean
  showGraticule: boolean
  showLatBands: boolean
  showContinentsOceans: boolean
  showMajorCountries: boolean
  // 视图 ②：半球划分
  hemisphereMode: HemisphereMode
  comparePrimeMeridian: boolean
  // 视图 ③：经纬网定位
  selectedCoord: GeoCoord
  selectedLabel: string | null
  // 视图 ④：自转与昼夜交替
  utcHours: number
  isPlaying: boolean
  showRotationArrows: boolean
  showCityComparison: boolean
  // 视图 ⑤：公转与四季变化
  yearProgress: number
  isOrbitPlaying: boolean
  revolutionView: RevolutionViewMode
  // 视图 ⑥：地球上的五带
  selectedZoneId: ClimateZoneId | null
  // 视图 ⑨/⑩：3D 地形复用参数
  terrainShowContours: boolean
  terrainSliceElevation: number | null
  terrainHighlightId: string | null
  /** 视图 ⑨ 甲乙两点对比在 3D 中的同步坐标（关闭对比时为 null） */
  terrainPointA: TerrainPoint | null
  terrainPointB: TerrainPoint | null
  /** 视图 ⑨（非对比态）/⑩ 3D 地表点击拾取的单点位置 */
  terrainPickedPoint: TerrainPoint | null
}

export interface EarthStageCallbacks {
  onPickCoord: (coord: GeoCoord) => void
  onPickZone: (zoneId: ClimateZoneId) => void
  onPickTerrainFeature: (featureId: string) => void
  onPickTerrainPoint: (point: TerrainPoint) => void
  onSyncUtc: (utcHours: number) => void
  onSyncYearProgress: (yearProgress: number) => void
  onTextureStateChange: (state: 'loading' | 'ready' | 'fallback') => void
  onContextLost: (lost: boolean) => void
}

/**
 * 单 WebGLRenderer / 单 Canvas 的统一三维渲染协调器（覆盖 6 个地球视图 + 2 个 3D 地形视图）。
 *
 * 职责边界：
 * - 协调渲染器生命周期、集中式灯光切换、按需渲染循环、相机过渡与指针拾取；
 * - 各教学视图的三维图元构建与局部更新委托给 src/three/layers/* 独立图层类，
 *   所有图层按首次进入对应视图时懒构建并持久复用。
 */
export class EarthStageManager {
  private readonly container: HTMLElement
  private readonly callbacks: EarthStageCallbacks
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly camera: THREE.PerspectiveCamera
  private readonly controls: OrbitControls

  /** 地球层级：earthCarrier（轨道平移与缩放） -> earthTiltGroup（公转倾角） -> earthPivot（自转） */
  private readonly earthCarrier = new THREE.Group()
  private readonly earthTiltGroup = new THREE.Group()
  private readonly earthPivot = new THREE.Group()
  private readonly earthMesh: THREE.Mesh
  private readonly earthMaterial: THREE.MeshLambertMaterial
  private sharedEarthTexture: THREE.Texture

  /** 独立功能图层 */
  private readonly graticuleLayer: GraticuleLayer
  private readonly dayNightLayer: DayNightLayer
  private readonly revolutionLayer: RevolutionLayer
  private readonly fiveZonesLayer: FiveZonesLayer
  private readonly terrainLayer: TerrainLayer

  /** 光源 */
  private readonly ambientLight: THREE.AmbientLight
  private readonly sunLight: THREE.DirectionalLight
  private readonly fillLight: THREE.DirectionalLight
  private readonly sunPointLight: THREE.PointLight

  /** 拾取与交互（追踪本轮手势活动指针集合与是否发生过多指操作，防止双指缩放结束误触发选点） */
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointerDownPos = new THREE.Vector2()
  private pointerDownTime = 0
  private readonly activePointerIds = new Set<number>()
  private hadMultiTouch = false

  /** 渲染循环与防重入守卫 */
  private rafId: number | null = null
  private lastFrameTime = 0
  private needsRender = true
  private isDisposed = false
  private isPageHidden = false
  private isSuspended = false
  private isUpdatingControls = false
  private isSoftwareRenderer = false

  /** 状态快照 */
  private currentState: EarthSceneState
  private internalUtcHours: number
  private internalYearProgress: number
  private lastUtcEmitTime = 0
  private lastYearEmitTime = 0
  private orbitSpinAngle = 0

  /** 相机平滑过渡目标（同时支持位置与注视点过渡） */
  private cameraLerpPos: THREE.Vector3 | null = null
  private cameraLerpTarget: THREE.Vector3 | null = null

  /** 复用临时向量，避免每帧分配对象 */
  private readonly tmpWorldPos = new THREE.Vector3()
  private readonly tmpEarthCenter = new THREE.Vector3()
  private readonly tmpToCam = new THREE.Vector3()
  private readonly tmpNormal = new THREE.Vector3()
  private readonly labelSprites: THREE.Sprite[] = []
  private readonly markerObjects: THREE.Object3D[] = []

  private readonly resizeObserver: ResizeObserver

  constructor(
    container: HTMLElement,
    initialState: EarthSceneState,
    callbacks: EarthStageCallbacks,
  ) {
    this.container = container
    this.callbacks = callbacks
    this.currentState = this.cloneState(initialState)
    this.internalUtcHours = initialState.utcHours
    this.internalYearProgress = initialState.yearProgress

    this.scene = new THREE.Scene()
    this.scene.background = new THREE.Color(0x070d19)

    const width = Math.max(container.clientWidth, 1)
    const height = Math.max(container.clientHeight, 1)
    this.camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 80)
    this.camera.position.set(0.65, 1.05, 2.75)

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: 'default',
    })
    this.renderer.outputColorSpace = THREE.SRGBColorSpace
    this.isSoftwareRenderer = this.detectSoftwareRenderer()
    this.renderer.setPixelRatio(this.getTargetPixelRatio())
    this.renderer.setSize(width, height, false)

    const dom = this.renderer.domElement
    dom.style.display = 'block'
    dom.style.width = '100%'
    dom.style.height = '100%'
    dom.style.touchAction = 'none'
    container.appendChild(dom)

    this.controls = new OrbitControls(this.camera, dom)
    this.controls.enablePan = false
    this.controls.enableDamping = true
    this.controls.dampingFactor = 0.12
    this.controls.minDistance = 1.65
    this.controls.maxDistance = 14
    this.controls.rotateSpeed = 0.72
    this.controls.touches = {
      ONE: THREE.TOUCH.ROTATE,
      TWO: THREE.TOUCH.DOLLY_ROTATE,
    }
    this.controls.addEventListener('start', this.handleControlStart)
    this.controls.addEventListener('change', this.handleControlChange)

    // 光源（将 sunLight.target 显式挂入场景，切换模式时集中重置）
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.2)
    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 2.2)
    this.sunLight.position.set(12, 0, 0)
    this.fillLight = new THREE.DirectionalLight(0x9ec5fe, 0.5)
    this.fillLight.position.set(-6, 4, -5)
    this.sunPointLight = new THREE.PointLight(0xfff3cc, 0, 0, 0)
    this.sunPointLight.position.set(0, 0, 0)
    this.scene.add(
      this.ambientLight,
      this.sunLight,
      this.sunLight.target,
      this.fillLight,
      this.sunPointLight,
    )

    // 地球本体
    this.sharedEarthTexture = createFallbackEarthTexture()
    this.sharedEarthTexture.userData.shared = true

    const sphereGeo = new THREE.SphereGeometry(EARTH_RADIUS, 48, 32)
    this.earthMaterial = new THREE.MeshLambertMaterial({ map: this.sharedEarthTexture })
    this.earthMesh = new THREE.Mesh(sphereGeo, this.earthMaterial)
    this.earthPivot.add(this.earthMesh)
    this.earthTiltGroup.add(this.earthPivot)
    this.earthCarrier.add(this.earthTiltGroup)
    this.scene.add(this.earthCarrier)

    // 注册并挂载各独立图层（仅基础地轴/经纬网首屏构建，其余按需懒构建）
    const layerCtx: LayerRegistryContext = {
      registerLabelSprite: (sp) => this.registerLabelSprite(sp),
      unregisterLabelSprite: (sp) => this.unregisterLabelSprite(sp),
      registerMarkerObject: (obj) => this.markerObjects.push(obj),
      requestRender: () => this.requestRender(),
      getOverlayTextureSize: () => this.getOverlayTextureSize(),
      isDisposed: () => this.isDisposed,
    }

    this.graticuleLayer = new GraticuleLayer(layerCtx)
    this.graticuleLayer.mountTo(this.earthPivot)

    this.dayNightLayer = new DayNightLayer(layerCtx)
    this.dayNightLayer.mountTo(this.scene, this.earthPivot)

    this.revolutionLayer = new RevolutionLayer(layerCtx)
    this.revolutionLayer.mountTo(this.scene, this.earthCarrier, this.earthPivot)

    this.fiveZonesLayer = new FiveZonesLayer(layerCtx)
    this.fiveZonesLayer.mountTo(this.earthPivot)

    this.terrainLayer = new TerrainLayer(layerCtx)
    this.terrainLayer.mountTo(this.scene)

    this.applyState(this.currentState, true)
    this.loadEarthTexture()

    dom.addEventListener('pointerdown', this.handlePointerDown)
    dom.addEventListener('pointerup', this.handlePointerUp)
    dom.addEventListener('pointercancel', this.handlePointerCancel)
    dom.addEventListener('webglcontextlost', this.handleContextLost, false)
    dom.addEventListener('webglcontextrestored', this.handleContextRestored, false)
    document.addEventListener('visibilitychange', this.handleVisibilityChange)
    window.addEventListener('blur', this.handleWindowBlur)

    this.resizeObserver = new ResizeObserver(this.handleResize)
    this.resizeObserver.observe(container)

    this.requestRender()
  }

  public setSuspended(suspended: boolean): void {
    if (this.isSuspended === suspended) return
    this.isSuspended = suspended
    if (suspended) {
      if (this.rafId !== null) {
        cancelAnimationFrame(this.rafId)
        this.rafId = null
      }
    } else {
      this.handleResize()
      this.requestRender()
    }
  }

  public loadEarthTexture(): void {
    this.callbacks.onTextureStateChange('loading')
    const loader = new THREE.TextureLoader()
    loader.load(
      '/textures/earth-natural.jpg',
      (tex) => {
        if (this.isDisposed) {
          tex.dispose()
          return
        }
        tex.colorSpace = THREE.SRGBColorSpace
        tex.generateMipmaps = true
        tex.minFilter = THREE.LinearMipmapLinearFilter
        tex.userData.shared = true
        const old = this.sharedEarthTexture
        this.sharedEarthTexture = tex
        this.earthMaterial.map = tex
        this.earthMaterial.needsUpdate = true
        old.dispose()
        this.callbacks.onTextureStateChange('ready')
        this.requestRender()
      },
      undefined,
      () => {
        if (!this.isDisposed) {
          this.callbacks.onTextureStateChange('fallback')
          this.requestRender()
        }
      },
    )
  }

  public applyState(next: EarthSceneState, forceInit = false): void {
    const prev = this.currentState
    const modeChanged = forceInit || prev.mode !== next.mode
    const revViewChanged = prev.revolutionView !== next.revolutionView
    const isDayNight = next.mode === 'rotation-day-night'
    const isRevolution = next.mode === 'revolution-seasons'
    const isFiveZones = next.mode === 'five-zones'
    const isTerrain3D =
      next.mode === 'terrain-mountain-3d' || next.mode === 'terrain-landforms-3d'

    // 同步外部时间/公转进度拖动
    if (forceInit || Math.abs(next.utcHours - this.internalUtcHours) > 0.02) {
      this.internalUtcHours = next.utcHours
    }
    const yearDiff = Math.min(
      Math.abs(next.yearProgress - this.internalYearProgress),
      1 - Math.abs(next.yearProgress - this.internalYearProgress),
    )
    if (forceInit || yearDiff > 0.002) {
      this.internalYearProgress = next.yearProgress
    }

    this.currentState = this.cloneState(next)

    // 1. 集中式光照配置（保证每个模式的光照参数与 target 完整自洽，绝无状态残留）
    this.applyLightingForMode(next.mode)

    // 2. 3D 地形模式分支
    this.earthCarrier.visible = !isTerrain3D
    if (isTerrain3D) {
      this.dayNightLayer.apply(false, false, false)
      this.revolutionLayer.setVisible(false)

      const modelId: TerrainModelId =
        next.mode === 'terrain-mountain-3d' ? 'mountain-parts' : 'five-landforms'
      this.terrainLayer.apply({
        modelId,
        modeChanged,
        showContours: next.terrainShowContours,
        sliceElevation: next.terrainSliceElevation,
        highlightId: next.terrainHighlightId,
        pointA: next.terrainPointA,
        pointB: next.terrainPointB,
        pickedPoint: next.terrainPickedPoint,
      })

      const terrainPose = computeTerrainCameraPose(
        this.container.clientWidth,
        this.container.clientHeight,
        this.camera.fov,
        modelId === 'five-landforms',
      )
      this.controls.minDistance = 2.0
      this.controls.maxDistance = terrainPose.maxDistance ?? 10
      if (modeChanged) {
        this.moveCameraTo(terrainPose.position, terrainPose.target, !forceInit)
      }
      this.requestRender()
      return
    }

    this.terrainLayer.hide()

    // 3. 地球位姿与缩放
    if (isRevolution) {
      this.earthTiltGroup.rotation.set(0, 0, -AXIAL_TILT_RAD)
      this.earthCarrier.scale.setScalar(ORBIT_EARTH_SCALE)
      this.earthPivot.rotation.y = this.orbitSpinAngle
      this.revolutionLayer.updateOrbitTransform(
        this.internalYearProgress,
        this.earthCarrier,
        this.sunLight,
      )
      const overviewDist = computeRevolutionOverviewDistance(
        this.container.clientWidth,
        this.container.clientHeight,
        this.camera.fov,
      )
      this.controls.minDistance = next.revolutionView === 'closeup' ? 1.25 : 3.2
      this.controls.maxDistance = Math.max(14, overviewDist * 1.55)
    } else {
      this.earthCarrier.position.set(0, 0, 0)
      this.earthCarrier.scale.setScalar(1)
      this.earthTiltGroup.rotation.set(0, 0, 0)
      this.earthPivot.rotation.y = isDayNight ? utcHoursToEarthRotationY(this.internalUtcHours) : 0
      this.controls.minDistance = 1.65
      this.controls.maxDistance = 5.4
    }

    // 4. 分发至各地球图层（首次可见时懒构建）
    const allowWorldOverlay =
      next.mode === 'globe-lines' ||
      next.mode === 'hemispheres' ||
      next.mode === 'grid-locator'
    const locatorDirty =
      modeChanged ||
      prev.selectedCoord.lat !== next.selectedCoord.lat ||
      prev.selectedCoord.lon !== next.selectedCoord.lon ||
      prev.selectedLabel !== next.selectedLabel

    this.graticuleLayer.apply({
      showAxis:
        (next.mode === 'globe-lines' && next.showAxis) ||
        next.mode === 'hemispheres' ||
        isDayNight ||
        isRevolution ||
        isFiveZones,
      showGraticule:
        (next.mode === 'globe-lines' && next.showGraticule) ||
        next.mode === 'grid-locator' ||
        isDayNight,
      showLatBands: next.mode === 'globe-lines' && next.showLatBands,
      showContinentsOceans: allowWorldOverlay && next.showContinentsOceans,
      showMajorCountries: allowWorldOverlay && next.showMajorCountries,
      isHemispheresMode: next.mode === 'hemispheres',
      hemisphereMode: next.hemisphereMode,
      comparePrimeMeridian: next.comparePrimeMeridian,
      isLocatorMode: next.mode === 'grid-locator',
      selectedCoord: next.selectedCoord,
      selectedLabel: next.selectedLabel,
      locatorDirty,
    })

    this.dayNightLayer.apply(isDayNight, next.showRotationArrows, next.showCityComparison)
    this.revolutionLayer.setVisible(isRevolution)
    this.fiveZonesLayer.apply(
      isFiveZones,
      next.selectedZoneId,
      modeChanged || prev.selectedZoneId !== next.selectedZoneId,
    )

    // 5. 相机视图自动衔接
    if (modeChanged) {
      if (next.mode === 'globe-lines' || next.mode === 'grid-locator') {
        this.focusOnLatLon(22, 108, 3.05, !forceInit)
      } else if (next.mode === 'hemispheres') {
        const lon = next.hemisphereMode === 'east-west' ? -20 : 25
        this.focusOnLatLon(15, lon, 3.15, !forceInit)
      } else if (isDayNight) {
        this.setCameraPreset('day-night-side', !forceInit)
      } else if (isRevolution) {
        this.applyRevolutionCamera(next.revolutionView, !forceInit)
      } else if (isFiveZones) {
        this.focusOnLatLon(12, 95, 3.25, !forceInit)
      }
    } else if (isRevolution && (revViewChanged || yearDiff > 0.002)) {
      if (revViewChanged) {
        this.applyRevolutionCamera(next.revolutionView, true)
      } else if (next.revolutionView === 'closeup') {
        this.applyRevolutionCamera('closeup', true)
      }
    }

    this.requestRender()
  }

  public focusOnLatLon(lat: number, lon: number, distance = 2.95, animate = true): void {
    const rotY = this.currentState.mode === 'rotation-day-night' ? this.earthPivot.rotation.y : 0
    const pos = computeLatLonCameraPosition(lat, lon, distance, rotY)
    this.moveCameraTo(pos, new THREE.Vector3(0, 0, 0), animate)
  }

  public setCameraPreset(preset: CameraPreset, animate = true): void {
    this.moveCameraTo(computePresetCameraPosition(preset), new THREE.Vector3(0, 0, 0), animate)
  }

  public resetView(): void {
    const mode = this.currentState.mode
    if (mode === 'terrain-mountain-3d' || mode === 'terrain-landforms-3d') {
      this.applyTerrainCamera(mode === 'terrain-landforms-3d', true)
    } else if (mode === 'rotation-day-night') {
      this.setCameraPreset('day-night-side', true)
    } else if (mode === 'hemispheres') {
      const lon = this.currentState.hemisphereMode === 'east-west' ? -20 : 25
      this.focusOnLatLon(15, lon, 3.15, true)
    } else if (mode === 'revolution-seasons') {
      this.applyRevolutionCamera(this.currentState.revolutionView, true)
    } else if (mode === 'five-zones') {
      this.focusOnLatLon(12, 95, 3.25, true)
    } else {
      this.focusOnLatLon(22, 108, 3.05, true)
    }
  }

  public dispose(): void {
    this.isDisposed = true
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.resizeObserver.disconnect()
    document.removeEventListener('visibilitychange', this.handleVisibilityChange)
    window.removeEventListener('blur', this.handleWindowBlur)

    const dom = this.renderer.domElement
    dom.removeEventListener('pointerdown', this.handlePointerDown)
    dom.removeEventListener('pointerup', this.handlePointerUp)
    dom.removeEventListener('pointercancel', this.handlePointerCancel)
    dom.removeEventListener('webglcontextlost', this.handleContextLost)
    dom.removeEventListener('webglcontextrestored', this.handleContextRestored)

    this.controls.removeEventListener('start', this.handleControlStart)
    this.controls.removeEventListener('change', this.handleControlChange)
    this.controls.dispose()

    disposeObject3D(this.scene)
    this.sharedEarthTexture.dispose()
    this.renderer.dispose()
    dom.remove()
  }

  private cloneState(s: EarthSceneState): EarthSceneState {
    return {
      ...s,
      selectedCoord: { ...s.selectedCoord },
      terrainPointA: s.terrainPointA ? { ...s.terrainPointA } : null,
      terrainPointB: s.terrainPointB ? { ...s.terrainPointB } : null,
      terrainPickedPoint: s.terrainPickedPoint ? { ...s.terrainPickedPoint } : null,
    }
  }

  private applyLightingForMode(mode: EarthMode): void {
    if (mode === 'rotation-day-night') {
      this.ambientLight.color.setHex(0x64748b)
      this.ambientLight.intensity = 0.60
      this.sunLight.intensity = 3.15
      this.sunLight.position.set(15, 0, 0)
      this.resetSunLightTarget()
      this.fillLight.intensity = 0
      this.sunPointLight.intensity = 0
    } else if (mode === 'revolution-seasons') {
      // 公转平行光位置与 target 随后由 revolutionLayer.updateOrbitTransform 实时对准地球
      this.ambientLight.color.setHex(0x64748b)
      this.ambientLight.intensity = 0.60
      this.sunLight.intensity = 3.1
      this.fillLight.intensity = 0
      this.sunPointLight.intensity = 0.45
    } else if (mode === 'terrain-mountain-3d' || mode === 'terrain-landforms-3d') {
      this.ambientLight.color.setHex(0xffffff)
      this.ambientLight.intensity = 1.1
      this.sunLight.intensity = 1.85
      this.sunLight.position.set(5, 8, 4)
      this.resetSunLightTarget()
      this.fillLight.intensity = 0.65
      this.sunPointLight.intensity = 0
    } else {
      this.ambientLight.color.setHex(0xffffff)
      this.ambientLight.intensity = 1.5
      this.sunLight.intensity = 0.95
      this.sunLight.position.set(6, 5, 7)
      this.resetSunLightTarget()
      this.fillLight.intensity = 0.45
      this.sunPointLight.intensity = 0
    }
  }

  private resetSunLightTarget(): void {
    this.sunLight.target.position.set(0, 0, 0)
    this.sunLight.target.updateMatrixWorld()
  }

  private getOverlayTextureSize(): [number, number] {
    if (this.isSoftwareRenderer) return [1024, 512]
    const maxEdge = Math.max(window.innerWidth || 0, window.innerHeight || 0)
    if (maxEdge > 0 && maxEdge <= 920) return [1280, 640]
    return [1440, 720]
  }

  private applyRevolutionCamera(viewMode: RevolutionViewMode, animate: boolean): void {
    const pose = computeRevolutionCameraPose(
      viewMode,
      this.earthCarrier.position,
      this.container.clientWidth,
      this.container.clientHeight,
      this.camera.fov,
    )
    if (pose.maxDistance !== undefined) {
      this.controls.maxDistance = pose.maxDistance
    }
    this.moveCameraTo(pose.position, pose.target, animate)
  }

  private applyTerrainCamera(reserveTopLeftHud: boolean, animate: boolean): void {
    const pose = computeTerrainCameraPose(
      this.container.clientWidth,
      this.container.clientHeight,
      this.camera.fov,
      reserveTopLeftHud,
    )
    if (pose.maxDistance !== undefined) {
      this.controls.maxDistance = pose.maxDistance
    }
    this.moveCameraTo(pose.position, pose.target, animate)
  }

  private detectSoftwareRenderer(): boolean {
    try {
      const gl = this.renderer.getContext()
      const debugInfo = gl.getExtension('WEBGL_debug_renderer_info')
      const raw = debugInfo
        ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL))
        : String(gl.getParameter(gl.RENDERER))
      return /swiftshader|llvmpipe|software|mesa offscreen|basic render/i.test(raw)
    } catch {
      return false
    }
  }

  private getTargetPixelRatio(): number {
    if (this.isSoftwareRenderer) return 1
    return Math.min(window.devicePixelRatio || 1, 1.5)
  }

  private moveCameraTo(pos: THREE.Vector3, target: THREE.Vector3, animate: boolean): void {
    if (!animate || this.isSoftwareRenderer) {
      this.cameraLerpPos = null
      this.cameraLerpTarget = null
      this.camera.position.copy(pos)
      this.controls.target.copy(target)
      this.isUpdatingControls = true
      this.controls.update()
      this.isUpdatingControls = false
      this.requestRender()
      return
    }
    this.cameraLerpPos = pos
    this.cameraLerpTarget = target
    this.requestRender()
  }

  private handleControlStart = (): void => {
    // 若用户在公转全景 ↔ 特写过渡中途开始拖动/缩放，先将旋转中心校准到地球或太阳原点再交还控制
    if (this.currentState.mode === 'revolution-seasons' && this.cameraLerpTarget) {
      snapRevolutionCameraOnInterrupt(
        this.currentState.revolutionView,
        this.earthCarrier.position,
        this.camera.position,
        this.controls.target,
        this.container.clientWidth,
        this.container.clientHeight,
        this.camera.fov,
      )
      this.isUpdatingControls = true
      this.controls.update()
      this.isUpdatingControls = false
    }
    this.cameraLerpPos = null
    this.cameraLerpTarget = null
  }

  private handleControlChange = (): void => {
    if (this.isUpdatingControls) return
    this.requestRender()
  }

  private handleWindowBlur = (): void => {
    this.activePointerIds.clear()
    this.hadMultiTouch = false
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.activePointerIds.add(e.pointerId)
    if (this.activePointerIds.size >= 2) {
      this.hadMultiTouch = true
    } else if (this.activePointerIds.size === 1) {
      this.hadMultiTouch = false
      this.pointerDownPos.set(e.clientX, e.clientY)
      this.pointerDownTime = performance.now()
    }
  }

  private handlePointerCancel = (e: PointerEvent): void => {
    this.activePointerIds.delete(e.pointerId)
    if (this.activePointerIds.size === 0) {
      this.hadMultiTouch = false
    }
  }

  private handlePointerUp = (e: PointerEvent): void => {
    // 只有整轮手势从未出现第二根手指、且抬起的正是唯一活动指针时，才允许判定为点击拾取
    const isSingleTapCandidate =
      !this.hadMultiTouch &&
      this.activePointerIds.size === 1 &&
      this.activePointerIds.has(e.pointerId)

    this.activePointerIds.delete(e.pointerId)
    if (this.activePointerIds.size === 0) {
      this.hadMultiTouch = false
    }

    const mode = this.currentState.mode
    const isTerrainPickMode = mode === 'terrain-mountain-3d' || mode === 'terrain-landforms-3d'
    if (
      !isSingleTapCandidate ||
      (mode !== 'grid-locator' && mode !== 'five-zones' && !isTerrainPickMode)
    ) {
      return
    }

    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y)
    const elapsed = performance.now() - this.pointerDownTime
    if (dist > 8 || elapsed > 380) return

    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)

    if (isTerrainPickMode) {
      const modelId: TerrainModelId =
        mode === 'terrain-mountain-3d' ? 'mountain-parts' : 'five-landforms'
      const hit = this.terrainLayer.pick(modelId, this.raycaster)
      if (!hit || hit.kind === 'compare-label') return
      if (hit.kind === 'feature') {
        this.callbacks.onPickTerrainFeature(hit.featureId)
      } else {
        this.callbacks.onPickTerrainPoint(hit.point)
      }
      return
    }

    const hits = this.raycaster.intersectObject(this.earthMesh, false)
    if (hits.length === 0) return

    const localPoint = this.earthPivot.worldToLocal(hits[0].point.clone())
    const coord = vec3ToLatLon(localPoint)
    if (mode === 'grid-locator') {
      this.callbacks.onPickCoord({
        lat: Math.round(coord.lat * 10) / 10,
        lon: Math.round(coord.lon * 10) / 10,
      })
    } else if (mode === 'five-zones') {
      const zone = getClimateZoneByLat(coord.lat)
      this.callbacks.onPickZone(zone.id)
    }
  }

  private handleResize = (): void => {
    if (this.isDisposed || this.isSuspended) return
    const width = Math.max(this.container.clientWidth, 1)
    const height = Math.max(this.container.clientHeight, 1)
    this.camera.aspect = width / height
    this.camera.updateProjectionMatrix()
    this.renderer.setPixelRatio(this.getTargetPixelRatio())
    this.renderer.setSize(width, height, false)

    const isLerping = Boolean(this.cameraLerpPos && this.cameraLerpTarget)
    const mode = this.currentState.mode

    if (mode === 'revolution-seasons') {
      const pose = computeRevolutionCameraPose(
        this.currentState.revolutionView,
        this.earthCarrier.position,
        width,
        height,
        this.camera.fov,
      )
      if (pose.maxDistance !== undefined) {
        this.controls.maxDistance = pose.maxDistance
      }

      if (isLerping) {
        // 正在进行特写↔全景等预设过渡时，按新视口更新完整目标位姿（含 target），不中断剩余动画
        this.cameraLerpPos = pose.position
        this.cameraLerpTarget = pose.target
      } else {
        // 已自由旋转完成：保留当前观察方向，仅确保 target 对齐（全景原点/特写地球）并按新安全距离适配
        const requiredDist = pose.position.distanceTo(pose.target)
        const dir = this.camera.position.clone().sub(this.controls.target)
        if (dir.lengthSq() > 1e-6) {
          dir.normalize()
        } else {
          dir.copy(pose.position).sub(pose.target).normalize()
        }
        this.controls.target.copy(pose.target)
        this.camera.position.copy(pose.target).add(dir.multiplyScalar(requiredDist))
        this.isUpdatingControls = true
        this.controls.update()
        this.isUpdatingControls = false
      }
    } else if (mode === 'terrain-mountain-3d' || mode === 'terrain-landforms-3d') {
      const pose = computeTerrainCameraPose(
        width,
        height,
        this.camera.fov,
        mode === 'terrain-landforms-3d',
      )
      if (pose.maxDistance !== undefined) {
        this.controls.maxDistance = pose.maxDistance
      }
      if (isLerping) {
        this.cameraLerpPos = pose.position
        this.cameraLerpTarget = pose.target
      } else {
        const requiredDist = pose.position.distanceTo(pose.target)
        const dir = this.camera.position.clone().sub(this.controls.target)
        const curDist = dir.length()
        if (curDist > 1e-3 && Math.abs(curDist - requiredDist) > 0.45) {
          this.controls.target.copy(pose.target)
          this.camera.position.copy(pose.target).add(dir.normalize().multiplyScalar(requiredDist))
          this.isUpdatingControls = true
          this.controls.update()
          this.isUpdatingControls = false
        }
      }
    }

    this.requestRender()
  }

  private handleVisibilityChange = (): void => {
    this.isPageHidden = document.hidden
    if (!this.isPageHidden && !this.isSuspended) {
      this.lastFrameTime = performance.now()
      this.requestRender()
    }
  }

  private handleContextLost = (e: Event): void => {
    e.preventDefault()
    this.callbacks.onContextLost(true)
  }

  private handleContextRestored = (): void => {
    this.callbacks.onContextLost(false)
    this.requestRender()
  }

  private registerLabelSprite(sprite: THREE.Sprite): THREE.Sprite {
    this.labelSprites.push(sprite)
    return sprite
  }

  private unregisterLabelSprite(sprite: THREE.Sprite): void {
    const idx = this.labelSprites.indexOf(sprite)
    if (idx !== -1) this.labelSprites.splice(idx, 1)
  }

  private updateLabelSpritesForCamera(): void {
    const REF_DIST = 2.65
    // 手机窄屏下适度缩小三维标签视觉比例，降低密集标注相互遮挡与贴边裁切
    const narrowViewportScale = this.container.clientWidth < 480 ? 0.84 : 1
    this.scene.updateMatrixWorld()
    this.earthCarrier.getWorldPosition(this.tmpEarthCenter)

    for (const sprite of this.labelSprites) {
      const meta = sprite.userData.labelMeta as LabelSpriteMeta | undefined
      if (!meta) continue

      // 已与甲/乙测点合并的地形特征标签强制保持隐藏，避免双层文字叠压
      if (sprite.userData.mergedByCompare) {
        sprite.visible = false
        continue
      }

      let parentVisible = true
      let cur = sprite.parent
      while (cur) {
        if (!cur.visible) {
          parentVisible = false
          break
        }
        cur = cur.parent
      }
      if (!parentVisible) continue

      sprite.getWorldPosition(this.tmpWorldPos)

      if (meta.occludeBackface) {
        this.tmpNormal.copy(this.tmpWorldPos).sub(this.tmpEarthCenter).normalize()
        this.tmpToCam.copy(this.camera.position).sub(this.tmpWorldPos).normalize()
        sprite.visible = this.tmpNormal.dot(this.tmpToCam) > -0.05
        if (!sprite.visible) continue
      } else {
        sprite.visible = true
      }

      const dist = this.camera.position.distanceTo(this.tmpWorldPos)
      const factor = Math.max(0.42, Math.min(2.6, dist / REF_DIST))
      let parentScale = 1
      let p = sprite.parent
      while (p) {
        if (p === this.earthCarrier) {
          parentScale = this.earthCarrier.scale.x
          break
        }
        p = p.parent
      }
      const h = (meta.baseScale * factor * narrowViewportScale) / Math.max(parentScale, 0.01)
      sprite.scale.set(h * meta.aspect, h, 1)
    }

    if (
      this.currentState.mode === 'terrain-mountain-3d' ||
      this.currentState.mode === 'terrain-landforms-3d'
    ) {
      this.resolveTerrainLabelOverlaps()
    }

    for (const marker of this.markerObjects) {
      marker.getWorldPosition(this.tmpWorldPos)
      const dist = this.camera.position.distanceTo(this.tmpWorldPos)
      const s = Math.max(0.55, Math.min(1.45, dist / REF_DIST))
      marker.scale.setScalar(s)
    }
  }

  /**
   * 投影当前可见的 3D 地形标签并委托给纯布局求解器执行屏幕碰撞避让与视口边界限制，
   * 静止按需渲染时不触发无额外开销。
   */
  private resolveTerrainLabelOverlaps(): void {
    const viewW = Math.max(this.container.clientWidth, 1)
    const viewH = Math.max(this.container.clientHeight, 1)
    const tanHalfV = Math.tan(THREE.MathUtils.degToRad(this.camera.fov) / 2)
    if (tanHalfV <= 0) return

    const entries: { sprite: THREE.Sprite; box: ScreenLabelBox }[] = []
    const highlightId = this.currentState.terrainHighlightId

    for (const sprite of this.labelSprites) {
      if (!sprite.userData.isTerrainLabel || !sprite.visible || sprite.userData.mergedByCompare) {
        continue
      }
      let visibleInTree = true
      let p = sprite.parent
      while (p) {
        if (!p.visible) {
          visibleInTree = false
          break
        }
        p = p.parent
      }
      if (!visibleInTree) continue

      const baseCx = (sprite.userData.baseCenterX as number | undefined) ?? 0.5
      const baseCy = (sprite.userData.baseCenterY as number | undefined) ?? -0.32
      sprite.center.set(baseCx, baseCy)

      sprite.getWorldPosition(this.tmpWorldPos)
      const viewPos = this.tmpWorldPos.clone().applyMatrix4(this.camera.matrixWorldInverse)
      const depth = -viewPos.z
      if (depth <= 0.05) continue

      const ndc = this.tmpWorldPos.clone().project(this.camera)
      const pxH = (sprite.scale.y / (2 * depth * tanHalfV)) * viewH
      const pxW = (sprite.scale.x / Math.max(sprite.scale.y, 1e-4)) * pxH
      if (pxW <= 0 || pxH <= 0) continue

      const isCompare = Boolean(sprite.userData.isCompareMarker)
      const isHighlighted = Boolean(highlightId && sprite.userData.featureId === highlightId)
      const priority = (isHighlighted ? 4 : 0) + (isCompare ? 2 : 0)

      entries.push({
        sprite,
        box: {
          priority,
          anchorX: ndc.x * (viewW / 2),
          anchorY: ndc.y * (viewH / 2),
          pxW,
          pxH,
          baseCx,
          baseCy,
          cx: baseCx,
          cy: baseCy,
        },
      })
    }

    if (entries.length === 0) return

    layoutTerrainScreenLabels(
      entries.map((e) => e.box),
      viewW,
      viewH,
    )
    for (const entry of entries) {
      entry.sprite.center.set(entry.box.cx, entry.box.cy)
    }
  }

  private requestRender(): void {
    this.needsRender = true
    if (this.rafId === null && !this.isDisposed && !this.isSuspended && !this.isPageHidden) {
      this.lastFrameTime = performance.now()
      this.rafId = requestAnimationFrame(this.tick)
    }
  }

  private tick = (now: number): void => {
    this.rafId = null
    if (this.isDisposed || this.isSuspended || this.isPageHidden) return

    const dt = Math.min(Math.max((now - this.lastFrameTime) / 1000, 0), 0.1)
    this.lastFrameTime = now

    let keepRunning = false

    // 1. 昼夜自转自动播放
    if (this.currentState.mode === 'rotation-day-night' && this.currentState.isPlaying) {
      const hoursPerSecond = 24 / 16
      this.internalUtcHours = (this.internalUtcHours + dt * hoursPerSecond) % 24
      this.earthPivot.rotation.y = utcHoursToEarthRotationY(this.internalUtcHours)
      if (now - this.lastUtcEmitTime >= 120) {
        this.lastUtcEmitTime = now
        this.callbacks.onSyncUtc(this.internalUtcHours)
      }
      this.needsRender = true
      keepRunning = true
    }

    // 2. 公转自动播放（每 20 秒公转一周，伴随适度自转；特写模式下相机平稳跟随地球）
    if (this.currentState.mode === 'revolution-seasons' && this.currentState.isOrbitPlaying) {
      const prevEarthX = this.earthCarrier.position.x
      const prevEarthZ = this.earthCarrier.position.z
      this.internalYearProgress = (this.internalYearProgress + dt / 20) % 1
      this.orbitSpinAngle = (this.orbitSpinAngle + dt * 1.4) % (Math.PI * 2)
      this.earthPivot.rotation.y = this.orbitSpinAngle
      this.revolutionLayer.updateOrbitTransform(
        this.internalYearProgress,
        this.earthCarrier,
        this.sunLight,
      )

      if (this.currentState.revolutionView === 'closeup') {
        const dx = this.earthCarrier.position.x - prevEarthX
        const dz = this.earthCarrier.position.z - prevEarthZ
        // 同时平移相机、控制目标及尚未完成的特写过渡终点，防止播放期间切特写被旧插值终点拉走
        followMovingEarthInCloseup(
          this.camera.position,
          this.controls.target,
          this.cameraLerpPos,
          this.cameraLerpTarget,
          dx,
          dz,
        )
      }

      if (now - this.lastYearEmitTime >= 120) {
        this.lastYearEmitTime = now
        this.callbacks.onSyncYearProgress(this.internalYearProgress)
      }
      this.needsRender = true
      keepRunning = true
    }

    // 3. 相机平滑过渡（位置 + 注视点）
    if (this.cameraLerpPos && this.cameraLerpTarget) {
      const stillLerping = stepCameraLerp(
        this.camera.position,
        this.controls.target,
        this.cameraLerpPos,
        this.cameraLerpTarget,
        dt,
      )
      if (!stillLerping) {
        this.cameraLerpPos = null
        this.cameraLerpTarget = null
      } else {
        keepRunning = true
      }
      this.needsRender = true
    }

    // 4. OrbitControls 阻尼更新
    const prevX = this.camera.position.x
    const prevY = this.camera.position.y
    const prevZ = this.camera.position.z
    this.isUpdatingControls = true
    this.controls.update()
    this.isUpdatingControls = false

    const dx = this.camera.position.x - prevX
    const dy = this.camera.position.y - prevY
    const dz = this.camera.position.z - prevZ
    if (dx * dx + dy * dy + dz * dz > 1e-5) {
      this.needsRender = true
      keepRunning = true
    }

    if (this.needsRender) {
      this.updateLabelSpritesForCamera()
      this.renderer.render(this.scene, this.camera)
      this.needsRender = false
    }

    if (keepRunning) {
      this.rafId = requestAnimationFrame(this.tick)
    }
  }
}

import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import type { GeoCoord } from '@/geo/coordinates'
import {
  DAY_NIGHT_CITIES,
  latLonToVec3,
  utcHoursToEarthRotationY,
  vec3ToLatLon,
} from '@/geo/coordinates'
import {
  AXIAL_TILT_DEG,
  FIVE_ZONES,
  POLAR_CIRCLE_DEG,
  SOLAR_TERMS,
  getClimateZoneByLat,
  getOrbitSnapshot,
  type ClimateZoneId,
} from '@/geo/seasons'
import {
  createFallbackEarthTexture,
  createLatitudeCircle,
  createLongitudeArc,
  createMeridianCircle,
  createRotationArrowRing,
  createSphericalCap,
  createTextSprite,
  disposeObject3D,
  type LabelSpriteMeta,
  updateLatitudeCirclePositions,
  updateLongitudeArcPositions,
} from './earthPrimitives'

import {
  buildTerrainModel,
  updateTerrainSlice,
  type BuiltTerrainModel,
} from './terrainMesh'
import {
  createContinentsOceansOverlayTexture,
  createCountriesOverlayTexture,
  type WorldCountriesGeoJson,
} from './worldOverlayTexture'
import {
  CONTINENT_BOUNDARIES,
  FOUR_OCEANS,
  MAJOR_COUNTRIES,
  OCEAN_BOUNDARIES,
  SEVEN_CONTINENTS,
  buildSphericalDashedSegments,
} from '@/geo/worldFeatures'
import type { TerrainModelId } from '@/geo/terrain'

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
export type RevolutionViewMode = 'overview' | 'closeup'
export type CameraPreset = 'default' | 'asia' | 'north-pole' | 'south-pole' | 'day-night-side'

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
}

export interface EarthStageCallbacks {
  onPickCoord: (coord: GeoCoord) => void
  onPickZone: (zoneId: ClimateZoneId) => void
  onSyncUtc: (utcHours: number) => void
  onSyncYearProgress: (yearProgress: number) => void
  onTextureStateChange: (state: 'loading' | 'ready' | 'fallback') => void
  onContextLost: (lost: boolean) => void
}

const EARTH_RADIUS = 1
const ORBIT_RADIUS = 3.45
const ORBIT_EARTH_SCALE = 0.56
const AXIAL_TILT_RAD = (AXIAL_TILT_DEG * Math.PI) / 180

/**
 * 单 WebGLRenderer / 单 Canvas 的地球 3D 渲染管理器（覆盖主题一与主题二全部 6 个视图）。
 *
 * 性能与结构约定：
 * - 所有视图共享地球球体与自然地貌贴图，图层全部在初始化阶段一次性预建，运行期仅切换 .visible。
 * - 公转模式通过 earthCarrier 移动地球至轨道位置，并由 earthTiltGroup 维持全年恒定的 23.5° 倾角；
 *   orbitNightMask 与 orbitSunRayGroup 始终对准原点太阳方向，保证晨昏面与直射光线几何精准。
 * - 渲染循环采用按需渲染 + OrbitControls 变更守卫 + 播放读数节流，静止时 0% CPU/GPU。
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

  /** 预建的各功能图层 */
  private readonly axisGroup = new THREE.Group()
  private readonly graticuleGroup = new THREE.Group()
  private readonly latBandsGroup = new THREE.Group()
  private readonly nsHemisphereGroup = new THREE.Group()
  private readonly ewHemisphereGroup = new THREE.Group()
  private readonly primeCompareGroup = new THREE.Group()
  private readonly locatorGroup = new THREE.Group()
  private readonly dayNightWorldGroup = new THREE.Group()
  private readonly dayNightEarthGroup = new THREE.Group()
  private readonly fiveZonesGroup = new THREE.Group()
  private readonly continentsOceansGroup = new THREE.Group()
  private continentsFillMesh: THREE.Mesh | null = null
  private readonly majorCountriesGroup = new THREE.Group()
  private countriesOverlayMesh: THREE.Mesh | null = null
  private majorCountriesBuilt = false
  private countriesOverlayLoading = false
  private readonly revolutionWorldGroup = new THREE.Group()
  private readonly revolutionLinesGroup = new THREE.Group()
  private readonly orbitNightAndRayGroup = new THREE.Group()

  /** 地形 3D 容器（按需懒加载两个同源高度场模型，彻底复用单 WebGLRenderer） */
  private readonly terrainRootGroup = new THREE.Group()
  private readonly terrainModels = new Map<TerrainModelId, BuiltTerrainModel>()
  private lastTerrainSlice: number | null = null

  /** 定位视图可复用图元 */
  private locatorLatLine!: THREE.LineLoop
  private locatorLonLine!: THREE.Line
  private locatorPin!: THREE.Mesh
  private locatorRing!: THREE.Mesh
  private locatorLabelSprite: THREE.Sprite | null = null
  private lastLocatorLabel: string | null = null

  /** 昼夜图层快速引用 */
  private rotationArrowsObj!: THREE.Object3D
  private dayNightCitiesObj!: THREE.Object3D

  /** 公转视图快速引用 */
  private subsolarDot!: THREE.Mesh
  private subsolarLabel!: THREE.Sprite

  /** 五带色带材质表（用于点选高亮） */
  private readonly zoneMaterials = new Map<ClimateZoneId, THREE.MeshBasicMaterial>()

  /** 光源 */
  private readonly ambientLight: THREE.AmbientLight
  private readonly sunLight: THREE.DirectionalLight
  private readonly fillLight: THREE.DirectionalLight
  private readonly sunPointLight: THREE.PointLight

  /** 拾取与交互 */
  private readonly raycaster = new THREE.Raycaster()
  private readonly pointerDownPos = new THREE.Vector2()
  private pointerDownTime = 0
  private activePointers = 0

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

  /** 相机平滑过渡目标（同时支持位置与注视点过渡，用于公转全景 ↔ 地球特写） */
  private cameraLerpPos: THREE.Vector3 | null = null
  private cameraLerpTarget: THREE.Vector3 | null = null

  /** 复用临时向量，避免每帧分配对象 */
  private readonly tmpWorldPos = new THREE.Vector3()
  private readonly tmpEarthCenter = new THREE.Vector3()
  private readonly tmpToCam = new THREE.Vector3()
  private readonly tmpNormal = new THREE.Vector3()
  private readonly tmpSunDir = new THREE.Vector3()
  private readonly tmpQuat = new THREE.Quaternion()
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
    this.currentState = {
      ...initialState,
      selectedCoord: { ...initialState.selectedCoord },
    }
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

    // 光源
    this.ambientLight = new THREE.AmbientLight(0xffffff, 1.2)
    this.sunLight = new THREE.DirectionalLight(0xfff7e6, 2.2)
    this.sunLight.position.set(12, 0, 0)
    this.fillLight = new THREE.DirectionalLight(0x9ec5fe, 0.5)
    this.fillLight.position.set(-6, 4, -5)
    this.sunPointLight = new THREE.PointLight(0xfff3cc, 0, 0, 0)
    this.sunPointLight.position.set(0, 0, 0)
    this.scene.add(this.ambientLight, this.sunLight, this.fillLight, this.sunPointLight)

    // 地球本体
    this.sharedEarthTexture = createFallbackEarthTexture()
    this.sharedEarthTexture.userData.shared = true

    const sphereGeo = new THREE.SphereGeometry(EARTH_RADIUS, 48, 32)
    this.earthMaterial = new THREE.MeshLambertMaterial({
      map: this.sharedEarthTexture,
    })
    this.earthMesh = new THREE.Mesh(sphereGeo, this.earthMaterial)
    this.earthPivot.add(this.earthMesh)

    this.earthPivot.add(
      this.axisGroup,
      this.graticuleGroup,
      this.latBandsGroup,
      this.nsHemisphereGroup,
      this.ewHemisphereGroup,
      this.primeCompareGroup,
      this.locatorGroup,
      this.dayNightEarthGroup,
      this.fiveZonesGroup,
      this.continentsOceansGroup,
      this.majorCountriesGroup,
      this.revolutionLinesGroup,
    )
    this.earthTiltGroup.add(this.earthPivot)
    this.earthCarrier.add(this.earthTiltGroup, this.orbitNightAndRayGroup)
    this.terrainRootGroup.visible = false
    this.scene.add(
      this.earthCarrier,
      this.dayNightWorldGroup,
      this.revolutionWorldGroup,
      this.terrainRootGroup,
    )

    // 一次性预建全部 6 个视图的图层（主要国家图层按需懒构建以节省首屏开销）
    this.buildStaticAxisAndGraticule()
    this.buildLatBands()
    this.buildContinentsAndOceansOnce()
    this.buildHemispheresOnce()
    this.buildLocatorOnce()
    this.buildDayNightOverlays()
    this.buildRevolutionOverlays()
    this.buildFiveZonesOverlays()

    this.applyState(this.currentState, true)
    this.loadEarthTexture()

    dom.addEventListener('pointerdown', this.handlePointerDown)
    dom.addEventListener('pointerup', this.handlePointerUp)
    dom.addEventListener('pointercancel', this.handlePointerCancel)
    dom.addEventListener('webglcontextlost', this.handleContextLost, false)
    dom.addEventListener('webglcontextrestored', this.handleContextRestored, false)
    document.addEventListener('visibilitychange', this.handleVisibilityChange)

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

    this.currentState = {
      ...next,
      selectedCoord: { ...next.selectedCoord },
    }

    // 1. 光照配置
    if (isDayNight) {
      this.ambientLight.color.setHex(0x64748b)
      this.ambientLight.intensity = 0.60
      this.sunLight.intensity = 3.15
      this.sunLight.position.set(15, 0, 0)
      this.fillLight.intensity = 0
      this.sunPointLight.intensity = 0
    } else if (isRevolution) {
      // 公转模式：与自转昼夜保持一致的夜面可见度，保证极圈极夜区域海陆轮廓仍可辨认
      this.ambientLight.color.setHex(0x64748b)
      this.ambientLight.intensity = 0.60
      this.sunLight.intensity = 3.1
      this.fillLight.intensity = 0
      this.sunPointLight.intensity = 0.45
    } else if (isTerrain3D) {
      // 地形模式：斜侧暖白主光 + 柔和补光，清晰勾勒山脊、山谷、高原与陡崖立体阴影
      this.ambientLight.color.setHex(0xffffff)
      this.ambientLight.intensity = 1.1
      this.sunLight.intensity = 1.85
      this.sunLight.position.set(5, 8, 4)
      this.sunLight.target.position.set(0, 0, 0)
      this.sunLight.target.updateMatrixWorld()
      this.fillLight.intensity = 0.65
      this.sunPointLight.intensity = 0
    } else {
      this.ambientLight.color.setHex(0xffffff)
      this.ambientLight.intensity = 1.5
      this.sunLight.intensity = 0.95
      this.sunLight.position.set(6, 5, 7)
      this.fillLight.intensity = 0.45
      this.sunPointLight.intensity = 0
    }

    // 2. 地球与地形容器互斥显示
    this.earthCarrier.visible = !isTerrain3D
    this.terrainRootGroup.visible = isTerrain3D

    if (isTerrain3D) {
      this.dayNightWorldGroup.visible = false
      this.revolutionWorldGroup.visible = false
      const modelId: TerrainModelId =
        next.mode === 'terrain-mountain-3d' ? 'mountain-parts' : 'five-landforms'
      const built = this.ensureTerrainModel(modelId)

      for (const [id, m] of this.terrainModels.entries()) {
        m.root.visible = id === modelId
      }
      built.contourLinesGroup.visible = next.terrainShowContours

      // 水平切面仅在综合山体视图下生效
      const sliceElev = modelId === 'mountain-parts' ? next.terrainSliceElevation : null
      if (modeChanged || sliceElev !== this.lastTerrainSlice) {
        updateTerrainSlice(built, sliceElev)
        this.lastTerrainSlice = sliceElev
      }

      // 高亮选中的山体部位或地形类型标点
      for (const child of built.markersGroup.children) {
        const fid = child.userData.featureId as string | undefined
        if (!fid) continue
        if (child instanceof THREE.Mesh) {
          const mat = child.material as THREE.MeshBasicMaterial
          const isHit = next.terrainHighlightId === fid
          mat.color.setHex(isHit ? 0xf43f5e : 0xfacc15)
          child.scale.setScalar(isHit ? 1.45 : 1)
        }
      }

      this.controls.minDistance = 2.0
      this.controls.maxDistance = 8.5
      if (modeChanged) {
        this.moveCameraTo(new THREE.Vector3(0.4, 3.1, 3.9), new THREE.Vector3(0, 0.25, 0), !forceInit)
      }
      this.requestRender()
      return
    }

    // 2. 地球位姿与缩放
    if (isRevolution) {
      // 地轴全年固定向 +X 倾斜 23.5°（绕 -Z 旋转 23.5°：原 +Y 轴转到 (+sin23.5°, cos23.5°, 0)）
      this.earthTiltGroup.rotation.set(0, 0, -AXIAL_TILT_RAD)
      this.earthCarrier.scale.setScalar(ORBIT_EARTH_SCALE)
      this.earthPivot.rotation.y = this.orbitSpinAngle
      this.updateOrbitTransform(this.internalYearProgress)
      this.controls.minDistance = next.revolutionView === 'closeup' ? 1.25 : 3.2
      this.controls.maxDistance = 14
    } else {
      this.earthCarrier.position.set(0, 0, 0)
      this.earthCarrier.scale.setScalar(1)
      this.earthTiltGroup.rotation.set(0, 0, 0)
      this.earthPivot.rotation.y = isDayNight ? utcHoursToEarthRotationY(this.internalUtcHours) : 0
      this.controls.minDistance = 1.65
      this.controls.maxDistance = 5.4
    }

    // 3. 图层可见性（O(1) 切换）
    this.axisGroup.visible =
      (next.mode === 'globe-lines' && next.showAxis) ||
      next.mode === 'hemispheres' ||
      isDayNight ||
      isRevolution ||
      isFiveZones

    this.graticuleGroup.visible =
      (next.mode === 'globe-lines' && next.showGraticule) ||
      next.mode === 'grid-locator' ||
      isDayNight

    this.latBandsGroup.visible = next.mode === 'globe-lines' && next.showLatBands

    const allowWorldOverlay =
      next.mode === 'globe-lines' ||
      next.mode === 'hemispheres' ||
      next.mode === 'grid-locator'
    const showCountries = allowWorldOverlay && next.showMajorCountries
    this.continentsOceansGroup.visible = allowWorldOverlay && next.showContinentsOceans
    // 半球视图自带半球色罩、或同时开启主要国家色块时隐藏七大洲色块避免混色，仅保留大洲名与分界线
    if (this.continentsFillMesh) {
      this.continentsFillMesh.visible = next.mode !== 'hemispheres' && !showCountries
    }
    if (showCountries) {
      this.ensureMajorCountriesBuilt()
    }
    this.majorCountriesGroup.visible = showCountries
    if (this.countriesOverlayMesh) {
      this.countriesOverlayMesh.visible = next.mode !== 'hemispheres'
    }

    const showHemi = next.mode === 'hemispheres'
    this.nsHemisphereGroup.visible = showHemi && next.hemisphereMode === 'north-south'
    this.ewHemisphereGroup.visible = showHemi && next.hemisphereMode === 'east-west'
    this.primeCompareGroup.visible =
      showHemi && next.hemisphereMode === 'east-west' && next.comparePrimeMeridian

    this.locatorGroup.visible = next.mode === 'grid-locator'
    if (
      next.mode === 'grid-locator' &&
      (modeChanged ||
        prev.selectedCoord.lat !== next.selectedCoord.lat ||
        prev.selectedCoord.lon !== next.selectedCoord.lon ||
        prev.selectedLabel !== next.selectedLabel)
    ) {
      this.updateLocatorMarker(next.selectedCoord, next.selectedLabel)
    }

    this.dayNightWorldGroup.visible = isDayNight
    this.dayNightEarthGroup.visible = isDayNight
    if (isDayNight) {
      this.rotationArrowsObj.visible = next.showRotationArrows
      this.dayNightCitiesObj.visible = next.showCityComparison
    }

    this.revolutionWorldGroup.visible = isRevolution
    this.revolutionLinesGroup.visible = isRevolution
    this.orbitNightAndRayGroup.visible = isRevolution

    this.fiveZonesGroup.visible = isFiveZones
    if (isFiveZones && (modeChanged || prev.selectedZoneId !== next.selectedZoneId)) {
      this.updateFiveZonesHighlight(next.selectedZoneId)
    }

    // 4. 相机视图自动衔接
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
        // 特写模式下拖动/点击二分二至时，相机平稳跟随地球新位置
        this.applyRevolutionCamera('closeup', true)
      }
    }

    this.requestRender()
  }

  public focusOnLatLon(lat: number, lon: number, distance = 2.95, animate = true): void {
    const dir = latLonToVec3(lat, lon, 1)
    const worldDir = new THREE.Vector3(dir.x, dir.y, dir.z)
    if (this.currentState.mode === 'rotation-day-night') {
      worldDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), this.earthPivot.rotation.y)
    }
    const pos = worldDir.normalize().multiplyScalar(distance)
    this.moveCameraTo(pos, new THREE.Vector3(0, 0, 0), animate)
  }

  public setCameraPreset(preset: CameraPreset, animate = true): void {
    let pos: THREE.Vector3
    switch (preset) {
      case 'north-pole':
        pos = new THREE.Vector3(0.08, 3.05, 0.28)
        break
      case 'south-pole':
        pos = new THREE.Vector3(0.08, -3.05, 0.28)
        break
      case 'day-night-side':
        pos = new THREE.Vector3(0.75, 0.9, 2.95)
        break
      case 'asia':
      case 'default':
      default: {
        const p = latLonToVec3(22, 108, 3.05)
        pos = new THREE.Vector3(p.x, p.y, p.z)
        break
      }
    }
    this.moveCameraTo(pos, new THREE.Vector3(0, 0, 0), animate)
  }

  public resetView(): void {
    if (
      this.currentState.mode === 'terrain-mountain-3d' ||
      this.currentState.mode === 'terrain-landforms-3d'
    ) {
      this.moveCameraTo(new THREE.Vector3(0.4, 3.1, 3.9), new THREE.Vector3(0, 0.25, 0), true)
    } else if (this.currentState.mode === 'rotation-day-night') {
      this.setCameraPreset('day-night-side', true)
    } else if (this.currentState.mode === 'hemispheres') {
      const lon = this.currentState.hemisphereMode === 'east-west' ? -20 : 25
      this.focusOnLatLon(15, lon, 3.15, true)
    } else if (this.currentState.mode === 'revolution-seasons') {
      this.applyRevolutionCamera(this.currentState.revolutionView, true)
    } else if (this.currentState.mode === 'five-zones') {
      this.focusOnLatLon(12, 95, 3.25, true)
    } else {
      this.focusOnLatLon(22, 108, 3.05, true)
    }
  }

  /** 按需懒构建 3D 地形模型，首次进入对应主题时才生成网格与等高线 */
  private ensureTerrainModel(modelId: TerrainModelId): BuiltTerrainModel {
    const cached = this.terrainModels.get(modelId)
    if (cached) return cached
    const built = buildTerrainModel(modelId)
    this.terrainModels.set(modelId, built)
    this.terrainRootGroup.add(built.root)
    for (const sp of built.labelSprites) {
      this.registerLabelSprite(sp)
    }
    return built
  }

  public dispose(): void {
    this.isDisposed = true
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId)
      this.rafId = null
    }
    this.resizeObserver.disconnect()
    document.removeEventListener('visibilitychange', this.handleVisibilityChange)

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

  private applyRevolutionCamera(viewMode: RevolutionViewMode, animate: boolean): void {
    if (viewMode === 'overview') {
      // 斜上方俯视整个公转轨道，同时清楚看到太阳、四个节气与地球 23.5° 恒定倾斜
      this.moveCameraTo(new THREE.Vector3(0, 5.2, 8.2), new THREE.Vector3(0, 0, 0), animate)
    } else {
      // 地球特写：聚焦地球中心，相机处于轨道切线偏外斜前方，确保能同时看清受光面、晨昏线、直射点与极圈
      const earthPos = this.earthCarrier.position.clone()
      const radialOut = earthPos.clone().normalize()
      const tangent = new THREE.Vector3(-radialOut.z, 0, radialOut.x) // 轨道正交水平方向
      const offset = tangent
        .multiplyScalar(1.75)
        .add(radialOut.multiplyScalar(0.55))
        .add(new THREE.Vector3(0, 0.55, 0))
      this.moveCameraTo(earthPos.clone().add(offset), earthPos, animate)
    }
  }

  /** 按公转进度更新地球轨道坐标、太阳平行光方向、背光夜罩与太阳直射点标记 */
  private updateOrbitTransform(yearProgress: number): void {
    const snap = getOrbitSnapshot(yearProgress)
    const ex = snap.orbitUnitPos.x * ORBIT_RADIUS
    const ez = snap.orbitUnitPos.z * ORBIT_RADIUS
    this.earthCarrier.position.set(ex, 0, ez)

    // 地球指向太阳的单位向量 sunDir = (-orbitUnitPos.x, 0, -orbitUnitPos.z)
    this.tmpSunDir.set(-snap.orbitUnitPos.x, 0, -snap.orbitUnitPos.z).normalize()

    // 平行光从原点太阳射向地球（保证无论轨道半径如何，昼夜半球严格等分且极圈极昼极夜准确）
    this.sunLight.position.set(
      ex + this.tmpSunDir.x * 12,
      0,
      ez + this.tmpSunDir.z * 12,
    )
    this.sunLight.target.position.set(ex, 0, ez)
    this.sunLight.target.updateMatrixWorld()

    // 将 orbitNightAndRayGroup（默认基准太阳方向为 +X）旋转对准当前 sunDir
    this.tmpQuat.setFromUnitVectors(new THREE.Vector3(1, 0, 0), this.tmpSunDir)
    this.orbitNightAndRayGroup.quaternion.copy(this.tmpQuat)

    // 更新直射点在地球表面的位置（位于 sunDir 指向的球面交点）
    this.subsolarDot.position.set(EARTH_RADIUS + 0.02, 0, 0)
    this.subsolarLabel.position.set(EARTH_RADIUS + 0.08, 0.08, 0)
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

  private buildStaticAxisAndGraticule(): void {
    const axisPoints = [
      new THREE.Vector3(0, -EARTH_RADIUS * 1.38, 0),
      new THREE.Vector3(0, EARTH_RADIUS * 1.38, 0),
    ]
    const axisGeo = new THREE.BufferGeometry().setFromPoints(axisPoints)
    const axisMat = new THREE.LineDashedMaterial({
      color: 0xf8fafc,
      dashSize: 0.06,
      gapSize: 0.04,
      transparent: true,
      opacity: 0.85,
    })
    const axisLine = new THREE.Line(axisGeo, axisMat)
    axisLine.computeLineDistances()
    this.axisGroup.add(axisLine)

    const poleGeo = new THREE.SphereGeometry(0.016, 12, 12)
    const northPole = new THREE.Mesh(poleGeo, new THREE.MeshBasicMaterial({ color: 0x38bdf8 }))
    northPole.position.set(0, EARTH_RADIUS + 0.004, 0)
    const southPole = new THREE.Mesh(
      poleGeo.clone(),
      new THREE.MeshBasicMaterial({ color: 0xfb7185 }),
    )
    southPole.position.set(0, -EARTH_RADIUS - 0.004, 0)
    this.axisGroup.add(northPole, southPole)

    const northSprite = this.registerLabelSprite(
      createTextSprite('北极 90°N', {
        borderColor: 'rgba(56, 189, 248, 0.75)',
        scale: 0.125,
        occludeBackface: false,
      }),
    )
    northSprite.position.set(0, EARTH_RADIUS * 1.44, 0)
    const southSprite = this.registerLabelSprite(
      createTextSprite('南极 90°S', {
        borderColor: 'rgba(251, 113, 133, 0.75)',
        scale: 0.125,
        occludeBackface: false,
      }),
    )
    southSprite.position.set(0, -EARTH_RADIUS * 1.44, 0)
    this.axisGroup.add(northSprite, southSprite)

    const gridR = EARTH_RADIUS + 0.004
    for (let lat = -60; lat <= 60; lat += 30) {
      if (lat === 0) continue
      this.graticuleGroup.add(createLatitudeCircle(lat, gridR, 0xe2e8f0, 0.36))
    }
    this.graticuleGroup.add(createLatitudeCircle(0, EARTH_RADIUS + 0.007, 0xf97316, 0.95))

    for (let lon = -150; lon <= 180; lon += 30) {
      if (lon === 0) continue
      this.graticuleGroup.add(createLongitudeArc(lon, gridR, 0xe2e8f0, 0.34))
    }
    this.graticuleGroup.add(createLongitudeArc(0, EARTH_RADIUS + 0.007, 0xfacc15, 0.95))

    const eqPos = latLonToVec3(0, 110, EARTH_RADIUS + 0.05)
    const eqLabel = this.registerLabelSprite(
      createTextSprite('赤道 0°', {
        borderColor: 'rgba(249, 115, 22, 0.85)',
        scale: 0.11,
      }),
    )
    eqLabel.position.set(eqPos.x, eqPos.y, eqPos.z)
    this.graticuleGroup.add(eqLabel)

    const pmPos = latLonToVec3(22, 0, EARTH_RADIUS + 0.05)
    const pmLabel = this.registerLabelSprite(
      createTextSprite('本初子午线 0°', {
        borderColor: 'rgba(250, 204, 21, 0.85)',
        scale: 0.11,
      }),
    )
    pmLabel.position.set(pmPos.x, pmPos.y, pmPos.z)
    this.graticuleGroup.add(pmLabel)
  }

  private buildLatBands(): void {
    const bandR = EARTH_RADIUS + 0.009
    this.latBandsGroup.add(
      createSphericalCap({
        radius: bandR,
        latMin: -30,
        latMax: 30,
        lonMin: -180,
        lonMax: 180,
        color: 0xf59e0b,
        opacity: 0.24,
      }),
    )
    for (const [latMin, latMax] of [
      [30, 60],
      [-60, -30],
    ] as const) {
      this.latBandsGroup.add(
        createSphericalCap({
          radius: bandR,
          latMin,
          latMax,
          lonMin: -180,
          lonMax: 180,
          color: 0x22c55e,
          opacity: 0.22,
        }),
      )
    }
    for (const [latMin, latMax] of [
      [60, 90],
      [-90, -60],
    ] as const) {
      this.latBandsGroup.add(
        createSphericalCap({
          radius: bandR,
          latMin,
          latMax,
          lonMin: -180,
          lonMax: 180,
          color: 0x38bdf8,
          opacity: 0.28,
        }),
      )
    }
    for (const lat of [-60, -30, 30, 60]) {
      this.latBandsGroup.add(createLatitudeCircle(lat, bandR + 0.003, 0xf8fafc, 0.85))
    }
  }

  /** 预建七大洲彩色填充轮廓球体、四大洋轻水色、经典自然分界虚线与文字标签 */
  private buildContinentsAndOceansOnce(): void {
    const overlayTex = createContinentsOceansOverlayTexture()
    const overlayGeo = new THREE.SphereGeometry(EARTH_RADIUS + 0.0055, 48, 32)
    const overlayMat = new THREE.MeshBasicMaterial({
      map: overlayTex,
      transparent: true,
      depthWrite: false,
    })
    this.continentsFillMesh = new THREE.Mesh(overlayGeo, overlayMat)
    this.continentsOceansGroup.add(this.continentsFillMesh)

    const continentVerts = buildSphericalDashedSegments(
      CONTINENT_BOUNDARIES,
      EARTH_RADIUS + 0.011,
      2.0,
    )
    const continentGeo = new THREE.BufferGeometry()
    continentGeo.setAttribute('position', new THREE.Float32BufferAttribute(continentVerts, 3))
    const continentLine = new THREE.LineSegments(
      continentGeo,
      new THREE.LineBasicMaterial({
        color: 0xfef08a,
        transparent: true,
        opacity: 0.94,
      }),
    )
    this.continentsOceansGroup.add(continentLine)

    const oceanVerts = buildSphericalDashedSegments(OCEAN_BOUNDARIES, EARTH_RADIUS + 0.01, 2.6)
    const oceanGeo = new THREE.BufferGeometry()
    oceanGeo.setAttribute('position', new THREE.Float32BufferAttribute(oceanVerts, 3))
    const oceanLine = new THREE.LineSegments(
      oceanGeo,
      new THREE.LineBasicMaterial({
        color: 0xe0f2fe,
        transparent: true,
        opacity: 0.78,
      }),
    )
    this.continentsOceansGroup.add(oceanLine)

    for (const item of SEVEN_CONTINENTS) {
      const pos = latLonToVec3(item.lat, item.lon, EARTH_RADIUS + 0.032)
      const sprite = this.registerLabelSprite(
        createTextSprite(item.name, {
          bgColor: 'rgba(10, 17, 30, 0.80)',
          textColor: '#ffffff',
          borderColor: item.accentHex,
          fontSize: 23,
          scale: 0.118,
          occludeBackface: true,
        }),
      )
      sprite.position.set(pos.x, pos.y, pos.z)
      this.continentsOceansGroup.add(sprite)
    }

    for (const item of FOUR_OCEANS) {
      const pos = latLonToVec3(item.lat, item.lon, EARTH_RADIUS + 0.03)
      const sprite = this.registerLabelSprite(
        createTextSprite(item.name, {
          bgColor: 'rgba(7, 25, 48, 0.78)',
          textColor: '#f0f9ff',
          borderColor: item.accentHex,
          fontSize: 22,
          scale: 0.114,
          occludeBackface: true,
        }),
      )
      sprite.position.set(pos.x, pos.y, pos.z)
      this.continentsOceansGroup.add(sprite)
    }
  }

  /** 按需懒构建主要国家名称标签，并异步拉取合规世界国界 GeoJSON 渲染国界轮廓与重点国家填充 */
  private ensureMajorCountriesBuilt(): void {
    if (!this.majorCountriesBuilt) {
      this.majorCountriesBuilt = true

      const dotGeo = new THREE.SphereGeometry(0.0085, 8, 8)
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc })

      for (const country of MAJOR_COUNTRIES) {
        const dotPos = latLonToVec3(country.lat, country.lon, EARTH_RADIUS + 0.01)
        const dot = new THREE.Mesh(dotGeo, dotMat)
        dot.position.set(dotPos.x, dotPos.y, dotPos.z)
        this.markerObjects.push(dot)
        this.majorCountriesGroup.add(dot)

        const labelPos = latLonToVec3(country.lat, country.lon, EARTH_RADIUS + 0.026)
        const sprite = this.registerLabelSprite(
          createTextSprite(country.name, {
            bgColor: 'rgba(12, 20, 35, 0.80)',
            textColor: '#f8fafc',
            borderColor: country.accentHex,
            fontSize: 19,
            scale: 0.08,
            occludeBackface: true,
            center: [0.5, -0.35],
          }),
        )
        sprite.position.set(labelPos.x, labelPos.y, labelPos.z)
        this.majorCountriesGroup.add(sprite)
      }
    }

    if (this.countriesOverlayMesh || this.countriesOverlayLoading) return
    this.countriesOverlayLoading = true

    void fetch('/data/world-zh.json')
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`)
        return res.json() as Promise<WorldCountriesGeoJson>
      })
      .then((geoJson) => {
        if (this.isDisposed) return
        const tex = createCountriesOverlayTexture(geoJson)
        const geo = new THREE.SphereGeometry(EARTH_RADIUS + 0.0072, 48, 32)
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.visible = this.currentState.mode !== 'hemispheres'
        this.countriesOverlayMesh = mesh
        this.majorCountriesGroup.add(mesh)
        this.requestRender()
      })
      .catch(() => {
        // 离线或拉取失败时保留已构建的国家名称与圆点标注，允许后续重试
      })
      .finally(() => {
        this.countriesOverlayLoading = false
      })
  }

  private buildHemispheresOnce(): void {
    const capR = EARTH_RADIUS + 0.008
    const lineR = EARTH_RADIUS + 0.013

    this.nsHemisphereGroup.add(
      createSphericalCap({
        radius: capR,
        latMin: 0,
        latMax: 90,
        lonMin: -180,
        lonMax: 180,
        color: 0xf97316,
        opacity: 0.24,
      }),
      createSphericalCap({
        radius: capR,
        latMin: -90,
        latMax: 0,
        lonMin: -180,
        lonMax: 180,
        color: 0x38bdf8,
        opacity: 0.24,
      }),
      createLatitudeCircle(0, lineR, 0xfacc15, 1),
    )

    const nPos = latLonToVec3(38, 30, EARTH_RADIUS + 0.06)
    const nLabel = this.registerLabelSprite(
      createTextSprite('北半球（N）', {
        borderColor: 'rgba(249, 115, 22, 0.9)',
        scale: 0.125,
      }),
    )
    nLabel.position.set(nPos.x, nPos.y, nPos.z)

    const sPos = latLonToVec3(-38, 30, EARTH_RADIUS + 0.06)
    const sLabel = this.registerLabelSprite(
      createTextSprite('南半球（S）', {
        borderColor: 'rgba(56, 189, 248, 0.9)',
        scale: 0.125,
      }),
    )
    sLabel.position.set(sPos.x, sPos.y, sPos.z)
    this.nsHemisphereGroup.add(nLabel, sLabel)

    this.ewHemisphereGroup.add(
      createSphericalCap({
        radius: capR,
        latMin: -90,
        latMax: 90,
        lonMin: -20,
        lonMax: 160,
        color: 0x22c55e,
        opacity: 0.23,
      }),
      createSphericalCap({
        radius: capR,
        latMin: -90,
        latMax: 90,
        lonMin: -180,
        lonMax: -20,
        color: 0xa855f7,
        opacity: 0.23,
      }),
      createSphericalCap({
        radius: capR,
        latMin: -90,
        latMax: 90,
        lonMin: 160,
        lonMax: 180,
        color: 0xa855f7,
        opacity: 0.23,
      }),
      createMeridianCircle(-20, 160, lineR, 0xfacc15, 1),
    )

    const labelSpecs = [
      { text: '20°W 分界线', lat: 12, lon: -20, border: 'rgba(250, 204, 21, 0.95)', scale: 0.12 },
      { text: '160°E 分界线', lat: 12, lon: 160, border: 'rgba(250, 204, 21, 0.95)', scale: 0.12 },
      { text: '东半球', lat: 18, lon: 65, border: 'rgba(34, 197, 94, 0.9)', scale: 0.125 },
      { text: '西半球', lat: 18, lon: -90, border: 'rgba(168, 85, 247, 0.9)', scale: 0.125 },
    ] as const
    for (const item of labelSpecs) {
      const p = latLonToVec3(item.lat, item.lon, EARTH_RADIUS + 0.06)
      const sp = this.registerLabelSprite(
        createTextSprite(item.text, { borderColor: item.border, scale: item.scale }),
      )
      sp.position.set(p.x, p.y, p.z)
      this.ewHemisphereGroup.add(sp)
    }

    this.primeCompareGroup.add(createMeridianCircle(0, 180, lineR + 0.004, 0xf43f5e, 0.95))
    const p0 = latLonToVec3(36, 0, EARTH_RADIUS + 0.06)
    const p0Label = this.registerLabelSprite(
      createTextSprite('0°（穿过欧非陆地）', {
        borderColor: 'rgba(244, 63, 94, 0.95)',
        scale: 0.115,
      }),
    )
    p0Label.position.set(p0.x, p0.y, p0.z)
    this.primeCompareGroup.add(p0Label)
  }

  private buildLocatorOnce(): void {
    const lineR = EARTH_RADIUS + 0.01
    this.locatorLatLine = createLatitudeCircle(0, lineR, 0x38bdf8, 0.98)
    this.locatorLonLine = createLongitudeArc(0, lineR, 0xf43f5e, 0.98)

    this.locatorPin = new THREE.Mesh(
      new THREE.SphereGeometry(0.015, 14, 14),
      new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
    )
    this.locatorRing = new THREE.Mesh(
      new THREE.RingGeometry(0.022, 0.034, 20),
      new THREE.MeshBasicMaterial({ color: 0xfacc15, side: THREE.DoubleSide }),
    )
    this.markerObjects.push(this.locatorPin, this.locatorRing)

    this.locatorGroup.add(this.locatorLatLine, this.locatorLonLine, this.locatorPin, this.locatorRing)
  }

  private updateLocatorMarker(coord: GeoCoord, label: string | null): void {
    const lineR = EARTH_RADIUS + 0.01
    updateLatitudeCirclePositions(this.locatorLatLine, coord.lat, lineR)
    updateLongitudeArcPositions(this.locatorLonLine, coord.lon, lineR)

    const pos = latLonToVec3(coord.lat, coord.lon, EARTH_RADIUS + 0.012)
    this.locatorPin.position.set(pos.x, pos.y, pos.z)
    this.locatorRing.position.set(pos.x, pos.y, pos.z)
    this.locatorRing.lookAt(pos.x * 2, pos.y * 2, pos.z * 2)

    if (label !== this.lastLocatorLabel) {
      if (this.locatorLabelSprite) {
        this.unregisterLabelSprite(this.locatorLabelSprite)
        disposeObject3D(this.locatorLabelSprite)
        this.locatorGroup.remove(this.locatorLabelSprite)
        this.locatorLabelSprite = null
      }
      if (label) {
        this.locatorLabelSprite = this.registerLabelSprite(
          createTextSprite(label, {
            borderColor: 'rgba(250, 204, 21, 0.95)',
            scale: 0.098,
            center: [0.5, -0.35],
          }),
        )
        this.locatorGroup.add(this.locatorLabelSprite)
      }
      this.lastLocatorLabel = label
    }

    if (this.locatorLabelSprite) {
      const labelPos = latLonToVec3(coord.lat, coord.lon, EARTH_RADIUS + 0.02)
      this.locatorLabelSprite.position.set(labelPos.x, labelPos.y, labelPos.z)
    }
  }

  private buildDayNightOverlays(): void {
    const nightCapGeo = new THREE.SphereGeometry(
      EARTH_RADIUS + 0.0025,
      36,
      24,
      -Math.PI / 2,
      Math.PI,
      0,
      Math.PI,
    )
    const nightCapMat = new THREE.MeshBasicMaterial({
      color: 0x040916,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
    this.dayNightWorldGroup.add(new THREE.Mesh(nightCapGeo, nightCapMat))

    const termPts: THREE.Vector3[] = []
    const steps = 64
    const termR = EARTH_RADIUS + 0.012
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      termPts.push(new THREE.Vector3(0, Math.cos(a) * termR, Math.sin(a) * termR))
    }
    const termGeo = new THREE.BufferGeometry().setFromPoints(termPts)
    const termMat = new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.95 })
    this.dayNightWorldGroup.add(new THREE.LineLoop(termGeo, termMat))

    const rayYs = [-0.72, -0.36, 0, 0.36, 0.72]
    for (const y of rayYs) {
      const lineGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(2.25, y, 0),
        new THREE.Vector3(1.42, y, 0),
      ])
      const lineMat = new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 })
      this.dayNightWorldGroup.add(new THREE.Line(lineGeo, lineMat))

      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.032, 0.1, 10),
        new THREE.MeshBasicMaterial({ color: 0xfde047 }),
      )
      cone.position.set(1.38, y, 0)
      cone.rotation.z = Math.PI / 2
      this.dayNightWorldGroup.add(cone)
    }

    const sunLabel = this.registerLabelSprite(
      createTextSprite('太阳光（平行光）', {
        bgColor: 'rgba(120, 53, 15, 0.88)',
        borderColor: 'rgba(253, 224, 71, 0.9)',
        textColor: '#fef08a',
        scale: 0.13,
        occludeBackface: false,
      }),
    )
    sunLabel.position.set(1.9, 0.96, 0)
    this.dayNightWorldGroup.add(sunLabel)

    const termLabel = this.registerLabelSprite(
      createTextSprite('晨昏线', {
        borderColor: 'rgba(245, 158, 11, 0.9)',
        scale: 0.115,
        occludeBackface: false,
      }),
    )
    termLabel.position.set(0, 1.15, 0.25)
    this.dayNightWorldGroup.add(termLabel)

    this.rotationArrowsObj = createRotationArrowRing(EARTH_RADIUS + 0.14, 0x38bdf8)
    this.dayNightEarthGroup.add(this.rotationArrowsObj)

    const citiesGroup = new THREE.Group()
    const citySpecs = [
      { ...DAY_NIGHT_CITIES.beijing, color: 0xf43f5e, border: 'rgba(244, 63, 94, 0.95)' },
      { ...DAY_NIGHT_CITIES.newyork, color: 0x38bdf8, border: 'rgba(56, 189, 248, 0.95)' },
    ]
    for (const c of citySpecs) {
      const p = latLonToVec3(c.lat, c.lon, EARTH_RADIUS + 0.01)
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.015, 12, 12),
        new THREE.MeshBasicMaterial({ color: c.color }),
      )
      dot.position.set(p.x, p.y, p.z)
      this.markerObjects.push(dot)
      citiesGroup.add(dot)

      const lp = latLonToVec3(c.lat, c.lon, EARTH_RADIUS + 0.018)
      const sp = this.registerLabelSprite(
        createTextSprite(c.name, {
          borderColor: c.border,
          scale: 0.095,
          center: [0.5, -0.35],
        }),
      )
      sp.position.set(lp.x, lp.y, lp.z)
      citiesGroup.add(sp)
    }
    this.dayNightCitiesObj = citiesGroup
    this.dayNightEarthGroup.add(citiesGroup)
  }

  /** 预建公转与四季视图（教材 P13 图 1.18）：中心太阳、逆时针轨道、二分二至节点、回归线/极圈与直射光 */
  private buildRevolutionOverlays(): void {
    // 1. 中心示意太阳（本体 + 柔和外晕）
    const sunCore = new THREE.Mesh(
      new THREE.SphereGeometry(0.56, 28, 20),
      new THREE.MeshBasicMaterial({ color: 0xfde047 }),
    )
    const sunHalo = new THREE.Mesh(
      new THREE.SphereGeometry(0.72, 24, 16),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
      }),
    )
    const sunText = this.registerLabelSprite(
      createTextSprite('太阳（示意）', {
        bgColor: 'rgba(120, 53, 15, 0.88)',
        borderColor: 'rgba(253, 224, 71, 0.9)',
        textColor: '#fef08a',
        scale: 0.125,
        occludeBackface: false,
      }),
    )
    sunText.position.set(0, 0.92, 0)
    this.revolutionWorldGroup.add(sunCore, sunHalo, sunText)

    // 2. 公转轨道圆环与逆时针方向箭头
    const orbitPts: THREE.Vector3[] = []
    const orbitSegs = 96
    for (let i = 0; i < orbitSegs; i++) {
      const a = (i / orbitSegs) * Math.PI * 2
      orbitPts.push(new THREE.Vector3(Math.cos(a) * ORBIT_RADIUS, 0, -Math.sin(a) * ORBIT_RADIUS))
    }
    const orbitLine = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(orbitPts),
      new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 }),
    )
    this.revolutionWorldGroup.add(orbitLine)

    // 四个象限的逆时针公转方向箭头
    for (const deg of [45, 135, 225, 315]) {
      const rad = (deg * Math.PI) / 180
      const pos = new THREE.Vector3(Math.cos(rad) * ORBIT_RADIUS, 0, -Math.sin(rad) * ORBIT_RADIUS)
      const tangent = new THREE.Vector3(-Math.sin(rad), 0, -Math.cos(rad)).normalize()
      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.08, 0.22, 10),
        new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
      )
      cone.position.copy(pos)
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), tangent)
      this.revolutionWorldGroup.add(cone)
    }

    // 3. 轨道上二分二至固定位置节点与标注
    for (const term of SOLAR_TERMS) {
      const snap = getOrbitSnapshot(term.yearProgress)
      const px = snap.orbitUnitPos.x * ORBIT_RADIUS
      const pz = snap.orbitUnitPos.z * ORBIT_RADIUS
      const dot = new THREE.Mesh(
        new THREE.SphereGeometry(0.07, 12, 12),
        new THREE.MeshBasicMaterial({ color: 0xfacc15 }),
      )
      dot.position.set(px, 0, pz)
      this.revolutionWorldGroup.add(dot)

      const label = this.registerLabelSprite(
        createTextSprite(`${term.name} ${term.dateLabel.replace('或', '/')}`, {
          borderColor: 'rgba(250, 204, 21, 0.7)',
          scale: 0.115,
          occludeBackface: false,
        }),
      )
      // 放在轨道外侧稍低处，避免与地球重合
      label.position.set(snap.orbitUnitPos.x * (ORBIT_RADIUS + 0.72), -0.45, snap.orbitUnitPos.z * (ORBIT_RADIUS + 0.72))
      this.revolutionWorldGroup.add(label)
    }

    // 4. 挂在地球上的公转参考纬线（赤道 0°、南北回归线 23.5°、南北极圈 66.5°）
    const lineR = EARTH_RADIUS + 0.008
    this.revolutionLinesGroup.add(
      createLatitudeCircle(0, lineR, 0xf97316, 0.92),
      createLatitudeCircle(AXIAL_TILT_DEG, lineR, 0xfacc15, 0.92),
      createLatitudeCircle(-AXIAL_TILT_DEG, lineR, 0xfacc15, 0.92),
      createLatitudeCircle(POLAR_CIRCLE_DEG, lineR, 0x38bdf8, 0.92),
      createLatitudeCircle(-POLAR_CIRCLE_DEG, lineR, 0x38bdf8, 0.92),
    )

    // 5. 挂在 earthCarrier 下、实时朝向太阳的背光夜罩 + 晨昏线 + 直射光线与直射点
    const nightCapGeo = new THREE.SphereGeometry(
      EARTH_RADIUS + 0.004,
      32,
      20,
      -Math.PI / 2,
      Math.PI,
      0,
      Math.PI,
    )
    const nightCap = new THREE.Mesh(
      nightCapGeo,
      new THREE.MeshBasicMaterial({
        color: 0x040916,
        transparent: true,
        opacity: 0.56,
        depthWrite: false,
      }),
    )
    this.orbitNightAndRayGroup.add(nightCap)

    // 晨昏圈
    const termPts: THREE.Vector3[] = []
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2
      termPts.push(new THREE.Vector3(0, Math.cos(a) * (EARTH_RADIUS + 0.015), Math.sin(a) * (EARTH_RADIUS + 0.015)))
    }
    this.orbitNightAndRayGroup.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(termPts),
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.92 }),
      ),
    )

    // 太阳直射光线（从 +X 射向球面直射点）
    const directLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(2.35, 0, 0),
        new THREE.Vector3(EARTH_RADIUS + 0.08, 0, 0),
      ]),
      new THREE.LineBasicMaterial({ color: 0xfde047 }),
    )
    const directCone = new THREE.Mesh(
      new THREE.ConeGeometry(0.055, 0.16, 10),
      new THREE.MeshBasicMaterial({ color: 0xfde047 }),
    )
    directCone.position.set(EARTH_RADIUS + 0.09, 0, 0)
    directCone.rotation.z = Math.PI / 2

    this.subsolarDot = new THREE.Mesh(
      new THREE.SphereGeometry(0.036, 12, 12),
      new THREE.MeshBasicMaterial({ color: 0xef4444 }),
    )
    this.subsolarLabel = this.registerLabelSprite(
      createTextSprite('太阳直射点', {
        bgColor: 'rgba(127, 29, 29, 0.88)',
        borderColor: 'rgba(252, 165, 165, 0.95)',
        scale: 0.1,
        center: [0.5, -0.35],
        occludeBackface: false,
      }),
    )
    this.orbitNightAndRayGroup.add(directLine, directCone, this.subsolarDot, this.subsolarLabel)
  }

  /** 预建五带色带与回归线/极圈（教材 P14 图 1.19） */
  private buildFiveZonesOverlays(): void {
    const capR = EARTH_RADIUS + 0.008
    const lineR = EARTH_RADIUS + 0.013

    for (const zone of FIVE_ZONES) {
      const cap = createSphericalCap({
        radius: capR,
        latMin: zone.latMin,
        latMax: zone.latMax,
        lonMin: -180,
        lonMax: 180,
        color: zone.colorHex,
        opacity: 0.34,
      })
      this.zoneMaterials.set(zone.id, cap.material as THREE.MeshBasicMaterial)
      this.fiveZonesGroup.add(cap)

      // 每个温度带正面放置清晰中文名称标签（偏向东半球亚欧/非洲/印度洋正面便于默认一眼看全）
      const midLat = (zone.latMin + zone.latMax) / 2
      const pos = latLonToVec3(midLat, 95, EARTH_RADIUS + 0.05)
      const label = this.registerLabelSprite(
        createTextSprite(zone.name, {
          borderColor: zone.cssColor,
          scale: 0.115,
        }),
      )
      label.position.set(pos.x, pos.y, pos.z)
      this.fiveZonesGroup.add(label)
    }

    // 关键界线：赤道（虚弱参考）、南北回归线 23.5°（暖黄）、南北极圈 66.5°（亮蓝）
    this.fiveZonesGroup.add(
      createLatitudeCircle(0, lineR, 0xf8fafc, 0.45),
      createLatitudeCircle(AXIAL_TILT_DEG, lineR, 0xfacc15, 0.98),
      createLatitudeCircle(-AXIAL_TILT_DEG, lineR, 0xfacc15, 0.98),
      createLatitudeCircle(POLAR_CIRCLE_DEG, lineR, 0x7dd3fc, 0.98),
      createLatitudeCircle(-POLAR_CIRCLE_DEG, lineR, 0x7dd3fc, 0.98),
    )

    const boundaryLabels = [
      { text: '北极圈 66.5°N', lat: POLAR_CIRCLE_DEG, lon: 55, border: '#7dd3fc' },
      { text: '北回归线 23.5°N', lat: AXIAL_TILT_DEG, lon: 55, border: '#facc15' },
      { text: '南回归线 23.5°S', lat: -AXIAL_TILT_DEG, lon: 55, border: '#facc15' },
      { text: '南极圈 66.5°S', lat: -POLAR_CIRCLE_DEG, lon: 55, border: '#7dd3fc' },
    ] as const
    for (const b of boundaryLabels) {
      const p = latLonToVec3(b.lat, b.lon, EARTH_RADIUS + 0.05)
      const sp = this.registerLabelSprite(
        createTextSprite(b.text, { borderColor: b.border, scale: 0.098 }),
      )
      sp.position.set(p.x, p.y, p.z)
      this.fiveZonesGroup.add(sp)
    }
  }

  private updateFiveZonesHighlight(selectedId: ClimateZoneId | null): void {
    for (const [id, mat] of this.zoneMaterials.entries()) {
      if (!selectedId) {
        mat.opacity = 0.34
      } else {
        mat.opacity = id === selectedId ? 0.56 : 0.11
      }
      mat.needsUpdate = true
    }
  }

  private handleControlStart = (): void => {
    this.cameraLerpPos = null
    this.cameraLerpTarget = null
  }

  private handleControlChange = (): void => {
    if (this.isUpdatingControls) return
    this.requestRender()
  }

  private handlePointerDown = (e: PointerEvent): void => {
    this.activePointers += 1
    if (this.activePointers === 1) {
      this.pointerDownPos.set(e.clientX, e.clientY)
      this.pointerDownTime = performance.now()
    }
  }

  private handlePointerCancel = (): void => {
    this.activePointers = Math.max(0, this.activePointers - 1)
  }

  private handlePointerUp = (e: PointerEvent): void => {
    const wasSingle = this.activePointers === 1
    this.activePointers = Math.max(0, this.activePointers - 1)
    const mode = this.currentState.mode
    if (!wasSingle || (mode !== 'grid-locator' && mode !== 'five-zones')) return

    const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y)
    const elapsed = performance.now() - this.pointerDownTime
    if (dist > 8 || elapsed > 380) return

    const rect = this.renderer.domElement.getBoundingClientRect()
    const ndc = new THREE.Vector2(
      ((e.clientX - rect.left) / rect.width) * 2 - 1,
      -((e.clientY - rect.top) / rect.height) * 2 + 1,
    )
    this.raycaster.setFromCamera(ndc, this.camera)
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
    this.scene.updateMatrixWorld()
    this.earthCarrier.getWorldPosition(this.tmpEarthCenter)

    for (const sprite of this.labelSprites) {
      const meta = sprite.userData.labelMeta as LabelSpriteMeta | undefined
      if (!meta) continue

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
        // 以当前地球球心（支持公转轨道平移后的地球）计算地表法线
        this.tmpNormal.copy(this.tmpWorldPos).sub(this.tmpEarthCenter).normalize()
        this.tmpToCam.copy(this.camera.position).sub(this.tmpWorldPos).normalize()
        sprite.visible = this.tmpNormal.dot(this.tmpToCam) > -0.05
        if (!sprite.visible) continue
      } else {
        sprite.visible = true
      }

      const dist = this.camera.position.distanceTo(this.tmpWorldPos)
      const factor = Math.max(0.42, Math.min(2.6, dist / REF_DIST))
      // 若标签挂在缩放后的 earthCarrier 之下，需反向抵消父节点缩放以保证视觉字号稳定
      let parentScale = 1
      let p = sprite.parent
      while (p) {
        if (p === this.earthCarrier) {
          parentScale = this.earthCarrier.scale.x
          break
        }
        p = p.parent
      }
      const h = (meta.baseScale * factor) / Math.max(parentScale, 0.01)
      sprite.scale.set(h * meta.aspect, h, 1)
    }

    for (const marker of this.markerObjects) {
      marker.getWorldPosition(this.tmpWorldPos)
      const dist = this.camera.position.distanceTo(this.tmpWorldPos)
      const s = Math.max(0.55, Math.min(1.45, dist / REF_DIST))
      marker.scale.setScalar(s)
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
      this.updateOrbitTransform(this.internalYearProgress)

      if (this.currentState.revolutionView === 'closeup') {
        const dx = this.earthCarrier.position.x - prevEarthX
        const dz = this.earthCarrier.position.z - prevEarthZ
        this.camera.position.x += dx
        this.camera.position.z += dz
        this.controls.target.x += dx
        this.controls.target.z += dz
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
      const alpha = 1 - Math.exp(-dt * 9)
      this.camera.position.lerp(this.cameraLerpPos, alpha)
      this.controls.target.lerp(this.cameraLerpTarget, alpha)
      if (
        this.camera.position.distanceTo(this.cameraLerpPos) < 0.02 &&
        this.controls.target.distanceTo(this.cameraLerpTarget) < 0.02
      ) {
        this.camera.position.copy(this.cameraLerpPos)
        this.controls.target.copy(this.cameraLerpTarget)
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

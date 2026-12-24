import * as THREE from 'three'
import { latLonToVec3, type GeoCoord } from '@/geo/coordinates'
import {
  CONTINENT_BOUNDARIES,
  FOUR_OCEANS,
  MAJOR_COUNTRIES,
  OCEAN_BOUNDARIES,
  SEVEN_CONTINENTS,
  buildSphericalDashedSegments,
} from '@/geo/worldFeatures'
import {
  createLatitudeCircle,
  createLongitudeArc,
  createMeridianCircle,
  createSphericalCap,
  createTextSprite,
  disposeObject3D,
  updateLatitudeCirclePositions,
  updateLongitudeArcPositions,
} from '../earthPrimitives'
import {
  createContinentsOceansOverlayTexture,
  createCountriesOverlayTexture,
  type WorldCountriesGeoJson,
} from '../worldOverlayTexture'
import { EARTH_RADIUS, type LayerRegistryContext } from './layerContext'

export interface GraticuleLayerApplyParams {
  showAxis: boolean
  showGraticule: boolean
  showLatBands: boolean
  showContinentsOceans: boolean
  showMajorCountries: boolean
  isHemispheresMode: boolean
  hemisphereMode: 'north-south' | 'east-west'
  comparePrimeMeridian: boolean
  isLocatorMode: boolean
  selectedCoord: GeoCoord
  selectedLabel: string | null
  locatorDirty: boolean
}

/**
 * 主题一（地球仪与经纬网、半球划分、经纬网定位）及共享地轴/经纬网/大洲大洋/主要国家图层管理。
 *
 * 首屏仅构建基础地轴与经纬网，其余子图层均在首次可见时按需懒构建并持久复用。
 */
export class GraticuleLayer {
  public readonly axisGroup = new THREE.Group()
  public readonly graticuleGroup = new THREE.Group()
  public readonly latBandsGroup = new THREE.Group()
  public readonly nsHemisphereGroup = new THREE.Group()
  public readonly ewHemisphereGroup = new THREE.Group()
  public readonly primeCompareGroup = new THREE.Group()
  public readonly locatorGroup = new THREE.Group()
  public readonly continentsOceansGroup = new THREE.Group()
  public readonly majorCountriesGroup = new THREE.Group()

  private readonly ctx: LayerRegistryContext

  private latBandsBuilt = false
  private continentsOceansBuilt = false
  private continentsFillMesh: THREE.Mesh | null = null
  private hemispheresBuilt = false
  private locatorBuilt = false
  private majorCountriesBuilt = false
  private countriesOverlayMesh: THREE.Mesh | null = null
  private countriesOverlayLoading = false
  private lastIsHemispheresMode = false

  private locatorLatLine!: THREE.LineLoop
  private locatorLonLine!: THREE.Line
  private locatorPin!: THREE.Mesh
  private locatorRing!: THREE.Mesh
  private locatorLabelSprite: THREE.Sprite | null = null
  private lastLocatorLabel: string | null = null

  constructor(ctx: LayerRegistryContext) {
    this.ctx = ctx
    this.buildStaticAxisAndGraticule()
  }

  public mountTo(earthPivot: THREE.Group): void {
    earthPivot.add(
      this.axisGroup,
      this.graticuleGroup,
      this.latBandsGroup,
      this.nsHemisphereGroup,
      this.ewHemisphereGroup,
      this.primeCompareGroup,
      this.locatorGroup,
      this.continentsOceansGroup,
      this.majorCountriesGroup,
    )
  }

  public apply(params: GraticuleLayerApplyParams): void {
    this.lastIsHemispheresMode = params.isHemispheresMode

    this.axisGroup.visible = params.showAxis
    this.graticuleGroup.visible = params.showGraticule

    if (params.showLatBands) this.ensureLatBandsBuilt()
    this.latBandsGroup.visible = params.showLatBands

    if (params.showContinentsOceans) this.ensureContinentsOceansBuilt()
    this.continentsOceansGroup.visible = params.showContinentsOceans
    // 半球视图自带半球色罩、或同时开启主要国家色块时隐藏七大洲色块避免混色，仅保留大洲名与分界线
    if (this.continentsFillMesh) {
      this.continentsFillMesh.visible = !params.isHemispheresMode && !params.showMajorCountries
    }

    if (params.showMajorCountries) this.ensureMajorCountriesBuilt()
    this.majorCountriesGroup.visible = params.showMajorCountries
    if (this.countriesOverlayMesh) {
      this.countriesOverlayMesh.visible = !params.isHemispheresMode
    }

    if (params.isHemispheresMode) this.ensureHemispheresBuilt()
    this.nsHemisphereGroup.visible =
      params.isHemispheresMode && params.hemisphereMode === 'north-south'
    this.ewHemisphereGroup.visible =
      params.isHemispheresMode && params.hemisphereMode === 'east-west'
    this.primeCompareGroup.visible =
      params.isHemispheresMode &&
      params.hemisphereMode === 'east-west' &&
      params.comparePrimeMeridian

    if (params.isLocatorMode) this.ensureLocatorBuilt()
    this.locatorGroup.visible = params.isLocatorMode
    if (params.isLocatorMode && params.locatorDirty) {
      this.updateLocatorMarker(params.selectedCoord, params.selectedLabel)
    }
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

    const northSprite = this.ctx.registerLabelSprite(
      createTextSprite('北极 90°N', {
        borderColor: 'rgba(56, 189, 248, 0.75)',
        scale: 0.125,
        occludeBackface: false,
      }),
    )
    northSprite.position.set(0, EARTH_RADIUS * 1.44, 0)
    const southSprite = this.ctx.registerLabelSprite(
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
    const eqLabel = this.ctx.registerLabelSprite(
      createTextSprite('赤道 0°', {
        borderColor: 'rgba(249, 115, 22, 0.85)',
        scale: 0.11,
      }),
    )
    eqLabel.position.set(eqPos.x, eqPos.y, eqPos.z)
    this.graticuleGroup.add(eqLabel)

    const pmPos = latLonToVec3(22, 0, EARTH_RADIUS + 0.05)
    const pmLabel = this.ctx.registerLabelSprite(
      createTextSprite('本初子午线 0°', {
        borderColor: 'rgba(250, 204, 21, 0.85)',
        scale: 0.11,
      }),
    )
    pmLabel.position.set(pmPos.x, pmPos.y, pmPos.z)
    this.graticuleGroup.add(pmLabel)
  }

  private ensureLatBandsBuilt(): void {
    if (this.latBandsBuilt) return
    this.latBandsBuilt = true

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

  private ensureContinentsOceansBuilt(): void {
    if (this.continentsOceansBuilt) return
    this.continentsOceansBuilt = true

    const [texW, texH] = this.ctx.getOverlayTextureSize()
    const overlayTex = createContinentsOceansOverlayTexture(texW, texH)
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
    this.continentsOceansGroup.add(
      new THREE.LineSegments(
        continentGeo,
        new THREE.LineBasicMaterial({
          color: 0xfef08a,
          transparent: true,
          opacity: 0.94,
        }),
      ),
    )

    const oceanVerts = buildSphericalDashedSegments(OCEAN_BOUNDARIES, EARTH_RADIUS + 0.01, 2.6)
    const oceanGeo = new THREE.BufferGeometry()
    oceanGeo.setAttribute('position', new THREE.Float32BufferAttribute(oceanVerts, 3))
    this.continentsOceansGroup.add(
      new THREE.LineSegments(
        oceanGeo,
        new THREE.LineBasicMaterial({
          color: 0xe0f2fe,
          transparent: true,
          opacity: 0.78,
        }),
      ),
    )

    for (const item of SEVEN_CONTINENTS) {
      const pos = latLonToVec3(item.lat, item.lon, EARTH_RADIUS + 0.032)
      const sprite = this.ctx.registerLabelSprite(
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
      const sprite = this.ctx.registerLabelSprite(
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

  private ensureMajorCountriesBuilt(): void {
    if (!this.majorCountriesBuilt) {
      this.majorCountriesBuilt = true

      const dotGeo = new THREE.SphereGeometry(0.0085, 8, 8)
      const dotMat = new THREE.MeshBasicMaterial({ color: 0xf8fafc })

      for (const country of MAJOR_COUNTRIES) {
        const dotPos = latLonToVec3(country.lat, country.lon, EARTH_RADIUS + 0.01)
        const dot = new THREE.Mesh(dotGeo, dotMat)
        dot.position.set(dotPos.x, dotPos.y, dotPos.z)
        this.ctx.registerMarkerObject(dot)
        this.majorCountriesGroup.add(dot)

        const labelPos = latLonToVec3(country.lat, country.lon, EARTH_RADIUS + 0.026)
        const sprite = this.ctx.registerLabelSprite(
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
        if (this.ctx.isDisposed()) return
        const [texW, texH] = this.ctx.getOverlayTextureSize()
        const tex = createCountriesOverlayTexture(geoJson, texW, texH)
        const geo = new THREE.SphereGeometry(EARTH_RADIUS + 0.0072, 48, 32)
        const mat = new THREE.MeshBasicMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
        })
        const mesh = new THREE.Mesh(geo, mat)
        mesh.visible = !this.lastIsHemispheresMode
        this.countriesOverlayMesh = mesh
        this.majorCountriesGroup.add(mesh)
        this.ctx.requestRender()
      })
      .catch(() => {
        // 离线或拉取失败时保留已构建的国家名称与圆点标注，允许后续重试
      })
      .finally(() => {
        this.countriesOverlayLoading = false
      })
  }

  private ensureHemispheresBuilt(): void {
    if (this.hemispheresBuilt) return
    this.hemispheresBuilt = true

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
    const nLabel = this.ctx.registerLabelSprite(
      createTextSprite('北半球（N）', {
        borderColor: 'rgba(249, 115, 22, 0.9)',
        scale: 0.125,
      }),
    )
    nLabel.position.set(nPos.x, nPos.y, nPos.z)

    const sPos = latLonToVec3(-38, 30, EARTH_RADIUS + 0.06)
    const sLabel = this.ctx.registerLabelSprite(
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
      const sp = this.ctx.registerLabelSprite(
        createTextSprite(item.text, { borderColor: item.border, scale: item.scale }),
      )
      sp.position.set(p.x, p.y, p.z)
      this.ewHemisphereGroup.add(sp)
    }

    this.primeCompareGroup.add(createMeridianCircle(0, 180, lineR + 0.004, 0xf43f5e, 0.95))
    const p0 = latLonToVec3(36, 0, EARTH_RADIUS + 0.06)
    const p0Label = this.ctx.registerLabelSprite(
      createTextSprite('0°（穿过欧非陆地）', {
        borderColor: 'rgba(244, 63, 94, 0.95)',
        scale: 0.115,
      }),
    )
    p0Label.position.set(p0.x, p0.y, p0.z)
    this.primeCompareGroup.add(p0Label)
  }

  private ensureLocatorBuilt(): void {
    if (this.locatorBuilt) return
    this.locatorBuilt = true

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
    this.ctx.registerMarkerObject(this.locatorPin)
    this.ctx.registerMarkerObject(this.locatorRing)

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
        this.ctx.unregisterLabelSprite(this.locatorLabelSprite)
        disposeObject3D(this.locatorLabelSprite)
        this.locatorGroup.remove(this.locatorLabelSprite)
        this.locatorLabelSprite = null
      }
      if (label) {
        this.locatorLabelSprite = this.ctx.registerLabelSprite(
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
}

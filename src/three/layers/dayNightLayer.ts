import * as THREE from 'three'
import { DAY_NIGHT_CITIES, latLonToVec3 } from '@/geo/coordinates'
import { createRotationArrowRing, createTextSprite } from '../earthPrimitives'
import { EARTH_RADIUS, type LayerRegistryContext } from './layerContext'

/**
 * 视图 ④（自转与昼夜交替）图层：固定世界空间夜半球罩、晨昏线、太阳平行光箭，以及随地球自转的箭头与城市对比点。
 */
export class DayNightLayer {
  public readonly worldGroup = new THREE.Group()
  public readonly earthGroup = new THREE.Group()

  private readonly ctx: LayerRegistryContext
  private built = false
  private rotationArrowsObj: THREE.Object3D | null = null
  private citiesObj: THREE.Object3D | null = null

  constructor(ctx: LayerRegistryContext) {
    this.ctx = ctx
    this.worldGroup.visible = false
    this.earthGroup.visible = false
  }

  public mountTo(scene: THREE.Scene, earthPivot: THREE.Group): void {
    scene.add(this.worldGroup)
    earthPivot.add(this.earthGroup)
  }

  public apply(visible: boolean, showRotationArrows: boolean, showCityComparison: boolean): void {
    if (visible) this.ensureBuilt()
    this.worldGroup.visible = visible
    this.earthGroup.visible = visible
    if (visible && this.built) {
      if (this.rotationArrowsObj) this.rotationArrowsObj.visible = showRotationArrows
      if (this.citiesObj) this.citiesObj.visible = showCityComparison
    }
  }

  private ensureBuilt(): void {
    if (this.built) return
    this.built = true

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
    this.worldGroup.add(new THREE.Mesh(nightCapGeo, nightCapMat))

    const termPts: THREE.Vector3[] = []
    const steps = 64
    const termR = EARTH_RADIUS + 0.012
    for (let i = 0; i < steps; i++) {
      const a = (i / steps) * Math.PI * 2
      termPts.push(new THREE.Vector3(0, Math.cos(a) * termR, Math.sin(a) * termR))
    }
    this.worldGroup.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(termPts),
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.95 }),
      ),
    )

    const rayYs = [-0.72, -0.36, 0, 0.36, 0.72]
    for (const y of rayYs) {
      this.worldGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(2.25, y, 0),
            new THREE.Vector3(1.42, y, 0),
          ]),
          new THREE.LineBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.85 }),
        ),
      )

      const cone = new THREE.Mesh(
        new THREE.ConeGeometry(0.032, 0.1, 10),
        new THREE.MeshBasicMaterial({ color: 0xfde047 }),
      )
      cone.position.set(1.38, y, 0)
      cone.rotation.z = Math.PI / 2
      this.worldGroup.add(cone)
    }

    const sunLabel = this.ctx.registerLabelSprite(
      createTextSprite('太阳光（平行光）', {
        bgColor: 'rgba(120, 53, 15, 0.88)',
        borderColor: 'rgba(253, 224, 71, 0.9)',
        textColor: '#fef08a',
        scale: 0.13,
        occludeBackface: false,
      }),
    )
    sunLabel.position.set(1.9, 0.96, 0)
    this.worldGroup.add(sunLabel)

    const termLabel = this.ctx.registerLabelSprite(
      createTextSprite('晨昏线', {
        borderColor: 'rgba(245, 158, 11, 0.9)',
        scale: 0.115,
        occludeBackface: false,
      }),
    )
    termLabel.position.set(0, 1.15, 0.25)
    this.worldGroup.add(termLabel)

    this.rotationArrowsObj = createRotationArrowRing(EARTH_RADIUS + 0.14, 0x38bdf8)
    this.earthGroup.add(this.rotationArrowsObj)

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
      this.ctx.registerMarkerObject(dot)
      citiesGroup.add(dot)

      const lp = latLonToVec3(c.lat, c.lon, EARTH_RADIUS + 0.018)
      const sp = this.ctx.registerLabelSprite(
        createTextSprite(c.name, {
          borderColor: c.border,
          scale: 0.095,
          center: [0.5, -0.35],
        }),
      )
      sp.position.set(lp.x, lp.y, lp.z)
      citiesGroup.add(sp)
    }
    this.citiesObj = citiesGroup
    this.earthGroup.add(citiesGroup)
  }
}

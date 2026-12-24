import * as THREE from 'three'
import { latLonToVec3 } from '@/geo/coordinates'
import {
  AXIAL_TILT_DEG,
  FIVE_ZONES,
  POLAR_CIRCLE_DEG,
  type ClimateZoneId,
} from '@/geo/seasons'
import { createLatitudeCircle, createSphericalCap, createTextSprite } from '../earthPrimitives'
import { EARTH_RADIUS, type LayerRegistryContext } from './layerContext'

/**
 * 视图 ⑥（地球上的五带，教材 P14 图 1.19）图层：五带球面色带、回归线/极圈界线与点选高亮。
 */
export class FiveZonesLayer {
  public readonly group = new THREE.Group()

  private readonly ctx: LayerRegistryContext
  private readonly zoneMaterials = new Map<ClimateZoneId, THREE.MeshBasicMaterial>()
  private built = false

  constructor(ctx: LayerRegistryContext) {
    this.ctx = ctx
    this.group.visible = false
  }

  public mountTo(earthPivot: THREE.Group): void {
    earthPivot.add(this.group)
  }

  public apply(visible: boolean, selectedZoneId: ClimateZoneId | null, dirty: boolean): void {
    if (visible) this.ensureBuilt()
    this.group.visible = visible
    if (visible && dirty) {
      this.updateHighlight(selectedZoneId)
    }
  }

  private ensureBuilt(): void {
    if (this.built) return
    this.built = true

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
      this.group.add(cap)

      const midLat = (zone.latMin + zone.latMax) / 2
      const pos = latLonToVec3(midLat, 95, EARTH_RADIUS + 0.05)
      const label = this.ctx.registerLabelSprite(
        createTextSprite(zone.name, {
          borderColor: zone.cssColor,
          scale: 0.115,
        }),
      )
      label.position.set(pos.x, pos.y, pos.z)
      this.group.add(label)
    }

    this.group.add(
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
      const sp = this.ctx.registerLabelSprite(
        createTextSprite(b.text, { borderColor: b.border, scale: 0.098 }),
      )
      sp.position.set(p.x, p.y, p.z)
      this.group.add(sp)
    }
  }

  private updateHighlight(selectedId: ClimateZoneId | null): void {
    for (const [id, mat] of this.zoneMaterials.entries()) {
      mat.opacity = !selectedId ? 0.34 : id === selectedId ? 0.56 : 0.11
      mat.needsUpdate = true
    }
  }
}

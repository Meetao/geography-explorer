import * as THREE from 'three'
import {
  AXIAL_TILT_DEG,
  POLAR_CIRCLE_DEG,
  SOLAR_TERMS,
  getOrbitSnapshot,
} from '@/geo/seasons'
import { createLatitudeCircle, createTextSprite } from '../earthPrimitives'
import { EARTH_RADIUS, ORBIT_RADIUS, type LayerRegistryContext } from './layerContext'

/**
 * 视图 ⑤（公转与四季变化）图层：中心太阳、逆时针轨道与二分二至节点、回归线/极圈，
 * 以及随公转进度实时对准太阳的背光夜罩、晨昏圈和太阳直射点光线。
 */
export class RevolutionLayer {
  public readonly worldGroup = new THREE.Group()
  public readonly earthLinesGroup = new THREE.Group()
  public readonly nightAndRayGroup = new THREE.Group()

  private readonly ctx: LayerRegistryContext
  private built = false
  private subsolarDot: THREE.Mesh | null = null
  private subsolarLabel: THREE.Sprite | null = null

  private readonly tmpSunDir = new THREE.Vector3()
  private readonly tmpQuat = new THREE.Quaternion()
  private readonly baseSunAxis = new THREE.Vector3(1, 0, 0)

  constructor(ctx: LayerRegistryContext) {
    this.ctx = ctx
    this.worldGroup.visible = false
    this.earthLinesGroup.visible = false
    this.nightAndRayGroup.visible = false
  }

  public mountTo(scene: THREE.Scene, earthCarrier: THREE.Group, earthPivot: THREE.Group): void {
    scene.add(this.worldGroup)
    earthPivot.add(this.earthLinesGroup)
    earthCarrier.add(this.nightAndRayGroup)
  }

  public setVisible(visible: boolean): void {
    if (visible) this.ensureBuilt()
    this.worldGroup.visible = visible
    this.earthLinesGroup.visible = visible
    this.nightAndRayGroup.visible = visible
  }

  /** 按公转进度更新地球轨道坐标、太阳平行光方向、背光夜罩与太阳直射点标记 */
  public updateOrbitTransform(
    yearProgress: number,
    earthCarrier: THREE.Group,
    sunLight: THREE.DirectionalLight,
  ): void {
    this.ensureBuilt()

    const snap = getOrbitSnapshot(yearProgress)
    const ex = snap.orbitUnitPos.x * ORBIT_RADIUS
    const ez = snap.orbitUnitPos.z * ORBIT_RADIUS
    earthCarrier.position.set(ex, 0, ez)

    // 地球指向太阳的单位向量 sunDir = (-orbitUnitPos.x, 0, -orbitUnitPos.z)
    this.tmpSunDir.set(-snap.orbitUnitPos.x, 0, -snap.orbitUnitPos.z).normalize()

    // 平行光从原点太阳射向地球（保证无论轨道半径如何，昼夜半球严格等分且极圈极昼极夜准确）
    sunLight.position.set(ex + this.tmpSunDir.x * 12, 0, ez + this.tmpSunDir.z * 12)
    sunLight.target.position.set(ex, 0, ez)
    sunLight.target.updateMatrixWorld()

    // 将 nightAndRayGroup（默认基准太阳方向为 +X）旋转对准当前 sunDir
    this.tmpQuat.setFromUnitVectors(this.baseSunAxis, this.tmpSunDir)
    this.nightAndRayGroup.quaternion.copy(this.tmpQuat)

    this.subsolarDot?.position.set(EARTH_RADIUS + 0.02, 0, 0)
    this.subsolarLabel?.position.set(EARTH_RADIUS + 0.08, 0.08, 0)
  }

  private ensureBuilt(): void {
    if (this.built) return
    this.built = true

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
    const sunText = this.ctx.registerLabelSprite(
      createTextSprite('太阳（示意）', {
        bgColor: 'rgba(120, 53, 15, 0.88)',
        borderColor: 'rgba(253, 224, 71, 0.9)',
        textColor: '#fef08a',
        scale: 0.125,
        occludeBackface: false,
      }),
    )
    sunText.position.set(0, 0.92, 0)
    this.worldGroup.add(sunCore, sunHalo, sunText)

    // 2. 公转轨道圆环与逆时针方向箭头
    const orbitPts: THREE.Vector3[] = []
    const orbitSegs = 96
    for (let i = 0; i < orbitSegs; i++) {
      const a = (i / orbitSegs) * Math.PI * 2
      orbitPts.push(new THREE.Vector3(Math.cos(a) * ORBIT_RADIUS, 0, -Math.sin(a) * ORBIT_RADIUS))
    }
    this.worldGroup.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(orbitPts),
        new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.6 }),
      ),
    )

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
      this.worldGroup.add(cone)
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
      this.worldGroup.add(dot)

      const label = this.ctx.registerLabelSprite(
        createTextSprite(`${term.name} ${term.anchorDate}`, {
          borderColor: 'rgba(250, 204, 21, 0.7)',
          scale: 0.115,
          occludeBackface: false,
        }),
      )
      label.position.set(
        snap.orbitUnitPos.x * (ORBIT_RADIUS + 0.72),
        -0.45,
        snap.orbitUnitPos.z * (ORBIT_RADIUS + 0.72),
      )
      this.worldGroup.add(label)
    }

    // 4. 挂在地球上的公转参考纬线（赤道 0°、南北回归线 23.5°、南北极圈 66.5°）
    const lineR = EARTH_RADIUS + 0.008
    this.earthLinesGroup.add(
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
    this.nightAndRayGroup.add(
      new THREE.Mesh(
        nightCapGeo,
        new THREE.MeshBasicMaterial({
          color: 0x040916,
          transparent: true,
          opacity: 0.56,
          depthWrite: false,
        }),
      ),
    )

    const termPts: THREE.Vector3[] = []
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2
      termPts.push(
        new THREE.Vector3(0, Math.cos(a) * (EARTH_RADIUS + 0.015), Math.sin(a) * (EARTH_RADIUS + 0.015)),
      )
    }
    this.nightAndRayGroup.add(
      new THREE.LineLoop(
        new THREE.BufferGeometry().setFromPoints(termPts),
        new THREE.LineBasicMaterial({ color: 0xf59e0b, transparent: true, opacity: 0.92 }),
      ),
    )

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
    this.subsolarLabel = this.ctx.registerLabelSprite(
      createTextSprite('太阳直射点', {
        bgColor: 'rgba(127, 29, 29, 0.88)',
        borderColor: 'rgba(252, 165, 165, 0.95)',
        scale: 0.1,
        center: [0.5, -0.35],
        occludeBackface: false,
      }),
    )
    this.nightAndRayGroup.add(directLine, directCone, this.subsolarDot, this.subsolarLabel)
  }
}

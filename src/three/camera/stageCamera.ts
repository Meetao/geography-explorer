import * as THREE from 'three'
import { latLonToVec3 } from '@/geo/coordinates'
import { EARTH_RADIUS, ORBIT_EARTH_SCALE, ORBIT_RADIUS } from '../layers/layerContext'

export type CameraPreset = 'default' | 'asia' | 'north-pole' | 'south-pole' | 'day-night-side'
export type RevolutionViewMode = 'overview' | 'closeup'

export interface CameraTargetPose {
  position: THREE.Vector3
  target: THREE.Vector3
  maxDistance?: number
}

/**
 * 按当前画布宽高比、相机垂直视场角与公转轨道包围半径，动态计算公转全景所需的安全观察距离，
 * 确保手机竖屏下夏至/冬至两端的地球也能完整落入视野且保留边距。
 */
export function computeRevolutionOverviewDistance(
  viewportWidth: number,
  viewportHeight: number,
  fovDeg: number,
): number {
  const aspect = Math.max(viewportWidth / Math.max(viewportHeight, 1), 0.35)
  const vFovRad = THREE.MathUtils.degToRad(fovDeg)
  const tanHalfV = Math.tan(vFovRad / 2)
  const tanHalfH = tanHalfV * aspect

  // 轨道半径 3.45 + 缩放后地球半径 0.56 + 节气标签外延余量 ≈ 4.35
  const orbitBoundingRadius = ORBIT_RADIUS + EARTH_RADIUS * ORBIT_EARTH_SCALE + 0.34
  const baseDist = Math.hypot(5.2, 8.2) // ~9.71（桌面宽屏基准）
  const distForHorizontal = (orbitBoundingRadius / tanHalfH) * 1.08
  const distForVertical = ((orbitBoundingRadius * 0.62) / tanHalfV) * 1.12
  return Math.max(baseDist, distForHorizontal, distForVertical)
}

/**
 * 按当前画布宽高比与视场角，动态计算公转“地球特写”所需的安全观察距离，
 * 覆盖地球本体、地轴极点、太阳直射光箭及文字标签，并给顶部 HUD 留足呼吸空间。
 */
export function computeRevolutionCloseupDistance(
  viewportWidth: number,
  viewportHeight: number,
  fovDeg: number,
): number {
  const aspect = Math.max(viewportWidth / Math.max(viewportHeight, 1), 0.35)
  const vFovRad = THREE.MathUtils.degToRad(fovDeg)
  const tanHalfV = Math.tan(vFovRad / 2)
  const tanHalfH = tanHalfV * aspect

  // 地球本体半径 0.56，叠加直射光箭外延与极轴/直射点标签后按 ~1.72× 半径留白
  const closeupRadiusH = ORBIT_EARTH_SCALE * 1.72
  const closeupRadiusV = ORBIT_EARTH_SCALE * (aspect < 0.9 ? 1.85 : 1.55)
  const baseDist = Math.hypot(1.75, 0.55, 0.55) // ~1.92
  const distForHorizontal = (closeupRadiusH / tanHalfH) * 1.12
  const distForVertical = (closeupRadiusV / tanHalfV) * 1.12
  return Math.max(baseDist, distForHorizontal, distForVertical)
}

/** 计算公转模式（全景 / 地球特写）的目标相机位姿 */
export function computeRevolutionCameraPose(
  viewMode: RevolutionViewMode,
  earthPosition: THREE.Vector3,
  viewportWidth: number,
  viewportHeight: number,
  fovDeg: number,
): CameraTargetPose {
  if (viewMode === 'overview') {
    const dist = computeRevolutionOverviewDistance(viewportWidth, viewportHeight, fovDeg)
    const dir = new THREE.Vector3(0, 5.2, 8.2).normalize()
    return {
      position: dir.multiplyScalar(dist),
      target: new THREE.Vector3(0, 0, 0),
      maxDistance: Math.max(14, dist * 1.55),
    }
  }

  // 地球特写：聚焦地球中心，相机位于轨道切线偏外斜前方，按真实视口 FOV 动态计算距离防止竖屏裁切
  const radialOut = earthPosition.clone().normalize()
  const tangent = new THREE.Vector3(-radialOut.z, 0, radialOut.x)
  const dir = tangent
    .multiplyScalar(1.75)
    .add(radialOut.multiplyScalar(0.55))
    .add(new THREE.Vector3(0, 0.55, 0))
    .normalize()
  const dist = computeRevolutionCloseupDistance(viewportWidth, viewportHeight, fovDeg)
  const overviewDist = computeRevolutionOverviewDistance(viewportWidth, viewportHeight, fovDeg)

  return {
    position: earthPosition.clone().add(dir.multiplyScalar(dist)),
    target: earthPosition.clone(),
    maxDistance: Math.max(14, overviewDist * 1.55),
  }
}

/**
 * 按画布宽高比动态计算 3D 地形模型观察位姿，保证手机竖屏下山脊/陡崖/高原/盆地与标注完整入画；
 * 当左上角常驻高度表且为窄竖屏时，轻微北移观察目标让地形主体下沉避让左上 HUD。
 */
export function computeTerrainCameraPose(
  viewportWidth: number,
  viewportHeight: number,
  fovDeg: number,
  reserveTopLeftHud = false,
): CameraTargetPose {
  const aspect = Math.max(viewportWidth / Math.max(viewportHeight, 1), 0.35)
  const vFovRad = THREE.MathUtils.degToRad(fovDeg)
  const tanHalfV = Math.tan(vFovRad / 2)
  const tanHalfH = tanHalfV * aspect

  // 地形模型 halfSize = 1.8，叠加边缘特征标签后按 2.08 水平有效半径适配
  const terrainRadiusH = 2.08
  const terrainRadiusV = reserveTopLeftHud && aspect < 0.9 ? 1.65 : 1.45
  const baseDir = new THREE.Vector3(0.4, 3.1, 3.9)
  const baseDist = baseDir.length() // ~5.0
  const distForHorizontal = (terrainRadiusH / tanHalfH) * 1.12
  const distForVertical = (terrainRadiusV / tanHalfV) * 1.12
  const dist = Math.max(baseDist, distForHorizontal, distForVertical)

  const targetZ = reserveTopLeftHud && aspect < 0.9 ? -0.35 : 0
  const target = new THREE.Vector3(0, 0.22, targetZ)
  const position = target.clone().add(baseDir.normalize().multiplyScalar(dist))

  return {
    position,
    target,
    maxDistance: Math.max(10, dist * 1.6),
  }
}

/** 计算常用地球观察预设的相机位置 */
export function computePresetCameraPosition(preset: CameraPreset): THREE.Vector3 {
  switch (preset) {
    case 'north-pole':
      return new THREE.Vector3(0.08, 3.05, 0.28)
    case 'south-pole':
      return new THREE.Vector3(0.08, -3.05, 0.28)
    case 'day-night-side':
      return new THREE.Vector3(0.75, 0.9, 2.95)
    case 'asia':
    case 'default':
    default: {
      const p = latLonToVec3(22, 108, 3.05)
      return new THREE.Vector3(p.x, p.y, p.z)
    }
  }
}

/** 计算聚焦指定经纬度时的相机世界位置（自转模式需叠合当前自转角） */
export function computeLatLonCameraPosition(
  lat: number,
  lon: number,
  distance: number,
  earthRotationY = 0,
): THREE.Vector3 {
  const dir = latLonToVec3(lat, lon, 1)
  const worldDir = new THREE.Vector3(dir.x, dir.y, dir.z)
  if (earthRotationY !== 0) {
    worldDir.applyAxisAngle(new THREE.Vector3(0, 1, 0), earthRotationY)
  }
  return worldDir.normalize().multiplyScalar(distance)
}

/**
 * 公转播放期间特写相机的逐帧平移同步：
 * 同时平移当前相机、控制注视点以及尚未完成的过渡终点（lerpPos / lerpTarget），
 * 防止播放中切换特写时，过渡动画每帧把相机拉回切换瞬间的旧地球坐标导致地球飞出屏幕。
 */
export function followMovingEarthInCloseup(
  cameraPos: THREE.Vector3,
  controlsTarget: THREE.Vector3,
  lerpPos: THREE.Vector3 | null,
  lerpTarget: THREE.Vector3 | null,
  dx: number,
  dz: number,
): void {
  cameraPos.x += dx
  cameraPos.z += dz
  controlsTarget.x += dx
  controlsTarget.z += dz
  if (lerpPos && lerpTarget) {
    lerpPos.x += dx
    lerpPos.z += dz
    lerpTarget.x += dx
    lerpTarget.z += dz
  }
}

/** 单帧推进相机平滑过渡插值，收敛时返回 false，尚未收敛返回 true */
export function stepCameraLerp(
  cameraPos: THREE.Vector3,
  controlsTarget: THREE.Vector3,
  lerpPos: THREE.Vector3,
  lerpTarget: THREE.Vector3,
  dt: number,
): boolean {
  const alpha = 1 - Math.exp(-dt * 9)
  cameraPos.lerp(lerpPos, alpha)
  controlsTarget.lerp(lerpTarget, alpha)
  if (cameraPos.distanceTo(lerpPos) < 0.02 && controlsTarget.distanceTo(lerpTarget) < 0.02) {
    cameraPos.copy(lerpPos)
    controlsTarget.copy(lerpTarget)
    return false
  }
  return true
}

/**
 * 用户在公转全景 ↔ 特写过渡中途开始拖动/缩放接管控制时，校准旋转中心与安全视距：
 * - 特写态：旋转中心校准到地球中心，若距地球过远则收敛到安全特写视距；
 * - 全景态：旋转中心校准到太阳原点，若距离不足以容纳完整轨道则拉远到安全全景视距。
 */
export function snapRevolutionCameraOnInterrupt(
  viewMode: RevolutionViewMode,
  earthPosition: THREE.Vector3,
  cameraPos: THREE.Vector3,
  controlsTarget: THREE.Vector3,
  viewportWidth: number,
  viewportHeight: number,
  fovDeg: number,
): void {
  const desiredTarget = viewMode === 'closeup' ? earthPosition : new THREE.Vector3(0, 0, 0)
  const delta = desiredTarget.clone().sub(controlsTarget)
  cameraPos.add(delta)
  controlsTarget.copy(desiredTarget)

  if (viewMode === 'closeup') {
    const closeupDist = computeRevolutionCloseupDistance(viewportWidth, viewportHeight, fovDeg)
    const offset = cameraPos.clone().sub(desiredTarget)
    const curDist = offset.length()
    // 若用户刚从全景切特写就立刻拖动，此时距地球仍过远，顺带收敛到安全特写距离以内
    const maxCloseupDist = closeupDist * 1.35
    if (curDist > maxCloseupDist && curDist > 1e-4) {
      cameraPos.copy(desiredTarget).add(offset.normalize().multiplyScalar(closeupDist))
    }
    return
  }

  // 全景模式：若动画刚起步就被拖动打断，当前距离可能仍接近特写距离，需确保足以容纳完整公转轨道
  const offset = cameraPos.clone().sub(desiredTarget)
  const curDist = offset.length()
  const dir = curDist > 1e-4 ? offset.normalize() : new THREE.Vector3(0, 5.2, 8.2).normalize()
  let overviewDist = computeRevolutionOverviewDistance(viewportWidth, viewportHeight, fovDeg)
  // 若用户接近正上方俯视，轨道在屏幕垂直方向也按全半径展开，补充垂直包络下限
  const tanHalfV = Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2)
  const orbitBoundingRadius = ORBIT_RADIUS + EARTH_RADIUS * ORBIT_EARTH_SCALE + 0.34
  const verticalSpanDist = ((orbitBoundingRadius * Math.max(0.62, Math.abs(dir.y))) / tanHalfV) * 1.1
  overviewDist = Math.max(overviewDist, verticalSpanDist)

  if (curDist < overviewDist) {
    cameraPos.copy(desiredTarget).add(dir.multiplyScalar(overviewDist))
  }
}

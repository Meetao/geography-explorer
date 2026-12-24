import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { getOrbitSnapshot } from '@/geo/seasons'
import { MOUNTAIN_PARTS } from '@/geo/terrain'
import { ORBIT_EARTH_SCALE, ORBIT_RADIUS } from '../layers/layerContext'
import {
  computeRevolutionCameraPose,
  computeRevolutionOverviewDistance,
  computeTerrainCameraPose,
  followMovingEarthInCloseup,
  snapRevolutionCameraOnInterrupt,
  stepCameraLerp,
} from './stageCamera'

describe('公转全景、特写与 3D 地形移动端动态相机适配 Golden Cases', () => {
  it('390×591 手机竖屏下，夏至与冬至地球在全景视野内且留有安全边距', () => {
    const width = 390
    const height = 591
    const fov = 40
    const pose = computeRevolutionCameraPose(
      'overview',
      new THREE.Vector3(-ORBIT_RADIUS, 0, 0),
      width,
      height,
      fov,
    )

    expect(pose.position.length()).toBeGreaterThan(15)
    expect(pose.maxDistance).toBeGreaterThan(pose.position.length())

    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 80)
    camera.position.copy(pose.position)
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    const summerOuter = new THREE.Vector3(-(ORBIT_RADIUS + ORBIT_EARTH_SCALE), 0, 0).project(camera)
    const winterOuter = new THREE.Vector3(ORBIT_RADIUS + ORBIT_EARTH_SCALE, 0, 0).project(camera)

    expect(summerOuter.x).toBeGreaterThan(-0.96)
    expect(summerOuter.x).toBeLessThan(0)
    expect(winterOuter.x).toBeLessThan(0.96)
    expect(winterOuter.x).toBeGreaterThan(0)
  })

  it('390×591 手机竖屏下，夏至地球特写的地球边缘与太阳直射点均不裁切', () => {
    const width = 390
    const height = 591
    const fov = 40
    const summerEarthPos = new THREE.Vector3(-ORBIT_RADIUS, 0, 0)
    const pose = computeRevolutionCameraPose('closeup', summerEarthPos, width, height, fov)

    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 80)
    camera.position.copy(pose.position)
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    const rightVec = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).normalize()
    const leftEdge = summerEarthPos.clone().addScaledVector(rightVec, -ORBIT_EARTH_SCALE).project(camera)
    const rightEdge = summerEarthPos.clone().addScaledVector(rightVec, ORBIT_EARTH_SCALE).project(camera)
    const subsolarLabelPos = summerEarthPos
      .clone()
      .add(new THREE.Vector3(ORBIT_EARTH_SCALE * 1.15, ORBIT_EARTH_SCALE * 0.15, 0))
      .project(camera)

    expect(leftEdge.x).toBeGreaterThan(-0.9)
    expect(rightEdge.x).toBeLessThan(0.9)
    expect(Math.abs(subsolarLabelPos.x)).toBeLessThan(0.92)
    expect(Math.abs(subsolarLabelPos.y)).toBeLessThan(0.9)
  })

  it('特写切回全景过渡中途触发面板收起/展开 resize，继续推进过渡后目标严格收敛回太阳原点', () => {
    const fov = 40
    const summerEarthPos = new THREE.Vector3(-ORBIT_RADIUS, 0, 0)
    // 起始态：位于夏至地球特写
    const startCloseup = computeRevolutionCameraPose('closeup', summerEarthPos, 390, 591, fov)
    const cameraPos = startCloseup.position.clone()
    const controlsTarget = startCloseup.target.clone()

    // 点击全景开始过渡
    const initialOverview = computeRevolutionCameraPose('overview', summerEarthPos, 390, 591, fov)
    let lerpPos: THREE.Vector3 | null = initialOverview.position.clone()
    let lerpTarget: THREE.Vector3 | null = initialOverview.target.clone()

    // 推进 8 帧（过渡尚未完成，controlsTarget 处于中途偏移）
    for (let i = 0; i < 8; i++) {
      stepCameraLerp(cameraPos, controlsTarget, lerpPos, lerpTarget, 1 / 60)
    }
    expect(controlsTarget.x).toBeLessThan(-0.5)

    // 中途面板收起（390×700）与再次展开（390×591）：更新完整过渡终点而不截断动画
    const resizedCollapsed = computeRevolutionCameraPose('overview', summerEarthPos, 390, 700, fov)
    lerpPos = resizedCollapsed.position.clone()
    lerpTarget = resizedCollapsed.target.clone()
    stepCameraLerp(cameraPos, controlsTarget, lerpPos, lerpTarget, 1 / 60)

    const resizedExpanded = computeRevolutionCameraPose('overview', summerEarthPos, 390, 591, fov)
    lerpPos = resizedExpanded.position.clone()
    lerpTarget = resizedExpanded.target.clone()

    // 继续运行直到过渡收敛
    for (let i = 0; i < 120 && lerpPos && lerpTarget; i++) {
      if (!stepCameraLerp(cameraPos, controlsTarget, lerpPos, lerpTarget, 1 / 60)) {
        lerpPos = null
        lerpTarget = null
      }
    }

    expect(lerpPos).toBeNull()
    expect(controlsTarget.x).toBeCloseTo(0, 4)
    expect(controlsTarget.z).toBeCloseTo(0, 4)

    const camera = new THREE.PerspectiveCamera(fov, 390 / 591, 0.1, 80)
    camera.position.copy(cameraPos)
    camera.lookAt(controlsTarget)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    const winterCenter = new THREE.Vector3(ORBIT_RADIUS, 0, 0).project(camera)
    const screenX = ((winterCenter.x + 1) / 2) * 390
    expect(screenX).toBeGreaterThan(20)
    expect(screenX).toBeLessThan(370)
  })

  it('播放公转期间从全景切换特写并持续播放 8 秒，相机过渡收敛且地球始终稳居视野中心', () => {
    const width = 390
    const height = 591
    const fov = 40
    const dt = 1 / 60
    let yearProgress = 0.25 // 夏至起播

    const snap0 = getOrbitSnapshot(yearProgress)
    const earthPos = new THREE.Vector3(
      snap0.orbitUnitPos.x * ORBIT_RADIUS,
      0,
      snap0.orbitUnitPos.z * ORBIT_RADIUS,
    )

    // 起始相机处于全景位置
    const overviewPose = computeRevolutionCameraPose('overview', earthPos, width, height, fov)
    const cameraPos = overviewPose.position.clone()
    const controlsTarget = overviewPose.target.clone()

    // 播放中途点击切换特写，启动过渡
    const closeupPose = computeRevolutionCameraPose('closeup', earthPos, width, height, fov)
    let lerpPos: THREE.Vector3 | null = closeupPose.position.clone()
    let lerpTarget: THREE.Vector3 | null = closeupPose.target.clone()

    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 80)

    // 连续模拟 8 秒公转播放（480 帧）
    for (let frame = 0; frame < 480; frame++) {
      const prevX = earthPos.x
      const prevZ = earthPos.z
      yearProgress = (yearProgress + dt / 20) % 1
      const snap = getOrbitSnapshot(yearProgress)
      earthPos.set(snap.orbitUnitPos.x * ORBIT_RADIUS, 0, snap.orbitUnitPos.z * ORBIT_RADIUS)

      followMovingEarthInCloseup(
        cameraPos,
        controlsTarget,
        lerpPos,
        lerpTarget,
        earthPos.x - prevX,
        earthPos.z - prevZ,
      )

      if (lerpPos && lerpTarget) {
        if (!stepCameraLerp(cameraPos, controlsTarget, lerpPos, lerpTarget, dt)) {
          lerpPos = null
          lerpTarget = null
        }
      }
    }

    // 8 秒后过渡早已收敛，且注视点与运动中的地球中心误差接近 0
    expect(lerpPos).toBeNull()
    expect(controlsTarget.distanceTo(earthPos)).toBeLessThan(0.01)

    camera.position.copy(cameraPos)
    camera.lookAt(controlsTarget)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    const projected = earthPos.clone().project(camera)
    const screenX = ((projected.x + 1) / 2) * width
    expect(Math.abs(projected.x)).toBeLessThan(0.05)
    expect(screenX).toBeGreaterThan(180)
    expect(screenX).toBeLessThan(210)
  })

  it('播放公转切特写过渡中途被拖动打断时，校准旋转中心后继续播放地球仍保持居中不偏离视野', () => {
    const width = 390
    const height = 591
    const fov = 40
    const dt = 1 / 60
    let yearProgress = 0.25

    const snap0 = getOrbitSnapshot(yearProgress)
    const earthPos = new THREE.Vector3(
      snap0.orbitUnitPos.x * ORBIT_RADIUS,
      0,
      snap0.orbitUnitPos.z * ORBIT_RADIUS,
    )

    // 从全景开始向特写过渡
    const overviewPose = computeRevolutionCameraPose('overview', earthPos, width, height, fov)
    const cameraPos = overviewPose.position.clone()
    const controlsTarget = overviewPose.target.clone()
    const closeupPose = computeRevolutionCameraPose('closeup', earthPos, width, height, fov)
    let lerpPos: THREE.Vector3 | null = closeupPose.position.clone()
    let lerpTarget: THREE.Vector3 | null = closeupPose.target.clone()

    // 仅推进 5 帧（目标仍停留在太阳与地球半路），模拟用户立刻拖动打断过渡
    for (let i = 0; i < 5; i++) {
      stepCameraLerp(cameraPos, controlsTarget, lerpPos, lerpTarget, dt)
    }
    expect(controlsTarget.distanceTo(earthPos)).toBeGreaterThan(1)

    // 触发 handleControlStart 校准逻辑并取消剩余插值
    snapRevolutionCameraOnInterrupt('closeup', earthPos, cameraPos, controlsTarget, width, height, fov)
    lerpPos = null
    lerpTarget = null
    expect(controlsTarget.distanceTo(earthPos)).toBeLessThan(1e-6)

    // 模拟松手后继续播放 6 秒（360 帧）
    for (let frame = 0; frame < 360; frame++) {
      const prevX = earthPos.x
      const prevZ = earthPos.z
      yearProgress = (yearProgress + dt / 20) % 1
      const snap = getOrbitSnapshot(yearProgress)
      earthPos.set(snap.orbitUnitPos.x * ORBIT_RADIUS, 0, snap.orbitUnitPos.z * ORBIT_RADIUS)
      followMovingEarthInCloseup(
        cameraPos,
        controlsTarget,
        lerpPos,
        lerpTarget,
        earthPos.x - prevX,
        earthPos.z - prevZ,
      )
    }

    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 80)
    camera.position.copy(cameraPos)
    camera.lookAt(controlsTarget)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    expect(controlsTarget.distanceTo(earthPos)).toBeLessThan(1e-5)
    const projected = earthPos.clone().project(camera)
    expect(Math.abs(projected.x)).toBeLessThan(0.05)
    expect(Math.abs(projected.y)).toBeLessThan(0.05)
  })

  it('特写切回全景过渡刚起步即被拖动打断时，校准目标与距离后夏至与冬至地球均完整入画', () => {
    const width = 390
    const height = 593
    const fov = 40
    const summerEarthPos = new THREE.Vector3(-ORBIT_RADIUS, 0, 0)

    // 起始态：停在夏至地球特写
    const startCloseup = computeRevolutionCameraPose('closeup', summerEarthPos, width, height, fov)
    const cameraPos = startCloseup.position.clone()
    const controlsTarget = startCloseup.target.clone()

    // 点击全景，仅推进 2 帧即被用户拖动打断（此时相机距离仍接近特写距离）
    const overviewPose = computeRevolutionCameraPose('overview', summerEarthPos, width, height, fov)
    stepCameraLerp(cameraPos, controlsTarget, overviewPose.position, overviewPose.target, 1 / 60)
    stepCameraLerp(cameraPos, controlsTarget, overviewPose.position, overviewPose.target, 1 / 60)
    expect(cameraPos.distanceTo(controlsTarget)).toBeLessThan(10)

    // 用户接管：校准全景观察目标至太阳原点并确保距离足以容纳完整公转轨道
    snapRevolutionCameraOnInterrupt('overview', summerEarthPos, cameraPos, controlsTarget, width, height, fov)

    expect(controlsTarget.x).toBeCloseTo(0, 6)
    expect(controlsTarget.y).toBeCloseTo(0, 6)
    expect(controlsTarget.z).toBeCloseTo(0, 6)
    expect(cameraPos.length()).toBeGreaterThanOrEqual(
      computeRevolutionOverviewDistance(width, height, fov) - 1e-4,
    )

    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 80)
    camera.position.copy(cameraPos)
    camera.lookAt(controlsTarget)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    const summerScreenX = ((new THREE.Vector3(-ORBIT_RADIUS, 0, 0).project(camera).x + 1) / 2) * width
    const winterScreenX = ((new THREE.Vector3(ORBIT_RADIUS, 0, 0).project(camera).x + 1) / 2) * width
    expect(summerScreenX).toBeGreaterThan(10)
    expect(summerScreenX).toBeLessThan(width - 10)
    expect(winterScreenX).toBeGreaterThan(10)
    expect(winterScreenX).toBeLessThan(width - 10)
  })

  it('390×591 手机竖屏下，3D 地形四类山体部位全部完整落入屏幕内', () => {
    const width = 390
    const height = 591
    const fov = 40
    const pose = computeTerrainCameraPose(width, height, fov, false)

    const camera = new THREE.PerspectiveCamera(fov, width / height, 0.1, 80)
    camera.position.copy(pose.position)
    camera.lookAt(pose.target)
    camera.updateMatrixWorld()
    camera.updateProjectionMatrix()

    for (const part of MOUNTAIN_PARTS) {
      const worldPt = new THREE.Vector3(part.point.x * 1.8, 0.4, part.point.z * 1.8)
      const ndc = worldPt.project(camera)
      expect(Math.abs(ndc.x)).toBeLessThan(0.88)
      expect(Math.abs(ndc.y)).toBeLessThan(0.9)
    }
  })

  it('桌面宽屏下保持紧凑的默认全景观察距离', () => {
    const desktopDist = computeRevolutionOverviewDistance(1280, 720, 40)
    const portraitDist = computeRevolutionOverviewDistance(390, 591, 40)
    expect(desktopDist).toBeLessThan(12)
    expect(portraitDist).toBeGreaterThan(desktopDist * 1.5)
  })
})

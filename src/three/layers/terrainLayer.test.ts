import * as THREE from 'three'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { MOUNTAIN_PARTS } from '@/geo/terrain'
import { buildTerrainModel, updateTerrainPickedMarkers } from '../terrainMesh'
import { TerrainLayer } from './terrainLayer'

const noop = () => {}

function createMockCanvas() {
  const ctx = {
    font: '',
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    textAlign: 'center',
    textBaseline: 'middle',
    measureText: (text: string) => ({ width: text.length * 14 }),
    beginPath: noop,
    moveTo: noop,
    lineTo: noop,
    arcTo: noop,
    quadraticCurveTo: noop,
    closePath: noop,
    fill: noop,
    stroke: noop,
    fillText: noop,
  }
  return {
    width: 128,
    height: 40,
    getContext: () => ctx,
  }
}

function createTestLayer(scene: THREE.Scene): TerrainLayer {
  const layer = new TerrainLayer({
    registerLabelSprite: (sp) => sp,
    unregisterLabelSprite: noop,
    registerMarkerObject: noop,
    requestRender: noop,
    getOverlayTextureSize: () => [1024, 512],
    isDisposed: () => false,
  })
  layer.mountTo(scene)
  return layer
}

describe('3D 地形标签合并边界、点击能力与隐藏标签拾取过滤', () => {
  const prevDocument = globalThis.document

  beforeAll(() => {
    ;(globalThis as unknown as { document: unknown }).document = {
      createElement: () => createMockCanvas(),
    }
  })

  afterAll(() => {
    ;(globalThis as unknown as { document: unknown }).document = prevDocument
  })

  it('默认甲乙点与山峰/山谷严格重合时合并标签并保留 featureId；陡崖附近普通测点绝不错误合并名称', () => {
    const model = buildTerrainModel('mountain-parts')
    const peak = MOUNTAIN_PARTS.find((p) => p.id === 'peak')!.point
    const valley = MOUNTAIN_PARTS.find((p) => p.id === 'valley')!.point

    const defaultSprites = updateTerrainPickedMarkers(model, [
      { label: '甲', point: peak, colorHex: 0xef4444, borderColor: '#ef4444' },
      { label: '乙', point: valley, colorHex: 0x3b82f6, borderColor: '#3b82f6' },
    ])
    expect(defaultSprites[0].userData.displayLabel).toContain('甲 · 山峰')
    expect(defaultSprites[0].userData.featureId).toBe('peak')
    expect(defaultSprites[1].userData.displayLabel).toContain('乙 · 山谷')
    expect(defaultSprites[1].userData.featureId).toBe('valley')

    const findFeatureSprite = (id: string) =>
      model.markersGroup.children.find(
        (c): c is THREE.Sprite => c instanceof THREE.Sprite && c.userData.featureId === id,
      )!
    expect(findFeatureSprite('peak').visible).toBe(false)
    expect(findFeatureSprite('valley').visible).toBe(false)
    expect(findFeatureSprite('cliff').visible).toBe(true)

    const nearCliffSprites = updateTerrainPickedMarkers(model, [
      { label: '甲', point: peak, colorHex: 0xef4444, borderColor: '#ef4444' },
      { label: '乙', point: { x: 0.49, z: -0.04 }, colorHex: 0x3b82f6, borderColor: '#3b82f6' },
    ])
    expect(nearCliffSprites[1].userData.displayLabel).not.toContain('陡崖')
    expect(nearCliffSprites[1].userData.displayLabel).toMatch(/^乙 \d+m$/)
    expect(nearCliffSprites[1].userData.featureId).toBeUndefined()
    expect(nearCliffSprites[1].userData.isCompareMarker).toBe(true)
    expect(findFeatureSprite('cliff').visible).toBe(true)
    expect(findFeatureSprite('valley').visible).toBe(true)
  })

  it('点击合并后的「乙 · 山谷」标签应高亮山谷而非误改测点；点击普通测点标签应拦截穿透', () => {
    const scene = new THREE.Scene()
    const layer = createTestLayer(scene)
    const peak = MOUNTAIN_PARTS.find((p) => p.id === 'peak')!.point
    const valley = MOUNTAIN_PARTS.find((p) => p.id === 'valley')!.point

    // 1. 默认重合态：点击合并后的「乙 · 山谷」标签中心
    layer.apply({
      modelId: 'mountain-parts',
      modeChanged: true,
      showContours: true,
      sliceElevation: null,
      highlightId: 'peak',
      pointA: peak,
      pointB: valley,
      pickedPoint: null,
    })

    const modelRoot = layer.rootGroup.children[0]
    const valleyPin = modelRoot.children
      .flatMap((c) => c.children)
      .find(
        (obj): obj is THREE.Mesh => obj instanceof THREE.Mesh && obj.userData.featureId === 'valley',
      )!
    expect(valleyPin).toBeDefined()
    // 隐藏原始山谷球体，确保拾取结果只能来自合并后的「乙 · 山谷」文字 Sprite，杜绝球体误通过
    valleyPin.visible = false

    const mergedValleySprite = modelRoot.children
      .flatMap((c) => c.children)
      .find(
        (obj): obj is THREE.Sprite =>
          obj instanceof THREE.Sprite &&
          obj.userData.isCompareMarker &&
          obj.userData.featureId === 'valley',
      )!
    expect(mergedValleySprite).toBeDefined()
    mergedValleySprite.center.set(0.5, 0.5)
    mergedValleySprite.scale.set(0.5, 0.25, 1)
    scene.updateMatrixWorld(true)

    const p = mergedValleySprite.position
    const cam1 = new THREE.PerspectiveCamera(40, 1, 0.1, 50)
    cam1.position.set(p.x, p.y + 3, p.z)
    cam1.lookAt(p.x, p.y, p.z)
    cam1.updateMatrixWorld(true)
    cam1.updateProjectionMatrix()

    const ray1 = new THREE.Raycaster()
    ray1.setFromCamera(new THREE.Vector2(0, 0), cam1)
    expect(ray1.intersectObject(mergedValleySprite, false).length).toBeGreaterThan(0)
    expect(layer.pick('mountain-parts', ray1)).toEqual({ kind: 'feature', featureId: 'valley' })
    valleyPin.visible = true

    // 2. 乙点移至陡崖附近非特征位置：点击「乙 438m」普通测点标签应返回 compare-label 拦截穿透
    layer.apply({
      modelId: 'mountain-parts',
      modeChanged: false,
      showContours: true,
      sliceElevation: null,
      highlightId: 'peak',
      pointA: peak,
      pointB: { x: 0.49, z: -0.04 },
      pickedPoint: null,
    })

    const plainCompareSprite = modelRoot.children
      .flatMap((c) => c.children)
      .find(
        (obj): obj is THREE.Sprite =>
          obj instanceof THREE.Sprite &&
          obj.userData.isCompareMarker &&
          obj.userData.featureId === undefined,
      )!
    expect(plainCompareSprite).toBeDefined()
    plainCompareSprite.center.set(0.5, 0.5)
    plainCompareSprite.scale.set(0.5, 0.25, 1)
    scene.updateMatrixWorld(true)

    const p2 = plainCompareSprite.position
    const cam2 = new THREE.PerspectiveCamera(40, 1, 0.1, 50)
    cam2.position.set(p2.x, p2.y + 3, p2.z)
    cam2.lookAt(p2.x, p2.y, p2.z)
    cam2.updateMatrixWorld(true)
    cam2.updateProjectionMatrix()

    const ray2 = new THREE.Raycaster()
    ray2.setFromCamera(new THREE.Vector2(0, 0), cam2)
    expect(ray2.intersectObject(plainCompareSprite, false).length).toBeGreaterThan(0)
    expect(layer.pick('mountain-parts', ray2)).toEqual({ kind: 'compare-label' })
  })

  it('已隐藏的地形标签不参与射线拾取（先校验几何射线确实命中该 Sprite，再确认 pick() 穿透至地形表面）', () => {
    const scene = new THREE.Scene()
    const layer = createTestLayer(scene)

    const peak = MOUNTAIN_PARTS.find((p) => p.id === 'peak')!.point
    const valley = MOUNTAIN_PARTS.find((p) => p.id === 'valley')!.point
    layer.apply({
      modelId: 'mountain-parts',
      modeChanged: true,
      showContours: true,
      sliceElevation: null,
      highlightId: null,
      pointA: peak,
      pointB: valley,
      pickedPoint: null,
    })

    const modelRoot = layer.rootGroup.children[0]
    const hiddenPeakSprite = modelRoot.children
      .flatMap((c) => c.children)
      .find(
        (obj): obj is THREE.Sprite =>
          obj instanceof THREE.Sprite &&
          !obj.userData.isCompareMarker &&
          obj.userData.featureId === 'peak',
      )!
    expect(hiddenPeakSprite.visible).toBe(false)

    // 锚点居中并放到无其他标点的开阔坡面，先验证裸射线确实命中，杜绝因锚点偏移导致的误通过
    hiddenPeakSprite.center.set(0.5, 0.5)
    hiddenPeakSprite.position.set(-0.5, 0.4, 0.5)
    hiddenPeakSprite.scale.set(0.6, 0.6, 1)
    scene.updateMatrixWorld(true)

    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 50)
    camera.position.set(-0.5, 4, 0.5)
    camera.lookAt(-0.5, 0, 0.5)
    camera.updateMatrixWorld(true)
    camera.updateProjectionMatrix()

    const raycaster = new THREE.Raycaster()
    raycaster.setFromCamera(new THREE.Vector2(0, 0), camera)

    expect(raycaster.intersectObject(hiddenPeakSprite, false).length).toBeGreaterThan(0)

    const hit = layer.pick('mountain-parts', raycaster)
    expect(hit).not.toBeNull()
    expect(hit?.kind).toBe('surface')
  })
})

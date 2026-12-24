import * as THREE from 'three'
import type { TerrainModelId, TerrainPoint } from '@/geo/terrain'
import {
  buildTerrainModel,
  updateTerrainPickedMarkers,
  updateTerrainSlice,
  type BuiltTerrainModel,
} from '../terrainMesh'
import type { LayerRegistryContext } from './layerContext'

export interface TerrainLayerApplyParams {
  modelId: TerrainModelId
  modeChanged: boolean
  showContours: boolean
  sliceElevation: number | null
  highlightId: string | null
  pointA: TerrainPoint | null
  pointB: TerrainPoint | null
  pickedPoint: TerrainPoint | null
}

export type TerrainPickResult =
  | { kind: 'feature'; featureId: string }
  | { kind: 'compare-label' }
  | { kind: 'surface'; point: TerrainPoint }
  | null

/**
 * 视图 ⑨/⑩（3D 立体地形）图层：按需懒构建两个同源高度场模型，统一维护水平切面、甲乙标柱同步、部位高亮与射线拾取。
 */
export class TerrainLayer {
  public readonly rootGroup = new THREE.Group()

  private readonly ctx: LayerRegistryContext
  private readonly models = new Map<TerrainModelId, BuiltTerrainModel>()
  private lastSlice: number | null = null
  private lastMarkersKey = ''

  constructor(ctx: LayerRegistryContext) {
    this.ctx = ctx
    this.rootGroup.visible = false
  }

  public mountTo(scene: THREE.Scene): void {
    scene.add(this.rootGroup)
  }

  public hide(): void {
    this.rootGroup.visible = false
  }

  public apply(params: TerrainLayerApplyParams): void {
    this.rootGroup.visible = true
    const built = this.ensureModel(params.modelId)

    for (const [id, m] of this.models.entries()) {
      m.root.visible = id === params.modelId
    }
    built.contourLinesGroup.visible = params.showContours

    const sliceElev = params.modelId === 'mountain-parts' ? params.sliceElevation : null
    if (params.modeChanged || sliceElev !== this.lastSlice) {
      updateTerrainSlice(built, sliceElev)
      this.lastSlice = sliceElev
    }

    const markersKey = JSON.stringify({
      modelId: params.modelId,
      a: params.modelId === 'mountain-parts' ? params.pointA : null,
      b: params.modelId === 'mountain-parts' ? params.pointB : null,
      p: params.pickedPoint,
    })
    if (params.modeChanged || markersKey !== this.lastMarkersKey) {
      this.syncPickedMarkers(built, params)
      this.lastMarkersKey = markersKey
    }

    for (const child of built.markersGroup.children) {
      const fid = child.userData.featureId as string | undefined
      if (!fid) continue
      if (child instanceof THREE.Mesh) {
        const mat = child.material as THREE.MeshBasicMaterial
        const isHit = params.highlightId === fid
        mat.color.setHex(isHit ? 0xf43f5e : 0xfacc15)
        child.scale.setScalar(isHit ? 1.45 : 1)
      }
    }
  }

  /**
   * 对指定 3D 地形模型执行射线拾取：
   * - 跳过不可见对象（含已合并隐藏的原始标签）；
   * - 命中普通或合并后的特征标点/标签时返回 feature（高亮山体部位且不改测点）；
   * - 命中普通甲乙测点标签时返回 compare-label 拦截穿透，避免误改测点；
   * - 命中空白地形表面时换算为 [-0.95, 0.95]² 统一地形坐标。
   */
  public pick(modelId: TerrainModelId, raycaster: THREE.Raycaster): TerrainPickResult {
    const built = this.models.get(modelId)
    if (!built || !isObjectVisibleInHierarchy(built.root)) return null

    const visibleMarkers = [
      ...built.markersGroup.children,
      ...built.compareLabelSprites,
    ].filter(isObjectVisibleInHierarchy)

    const markerHits = raycaster.intersectObjects(visibleMarkers, false)
    for (const hit of markerHits) {
      const fid = hit.object.userData.featureId as string | undefined
      if (fid) return { kind: 'feature', featureId: fid }
      if (hit.object.userData.isCompareMarker) return { kind: 'compare-label' }
    }

    const surfaceHits = raycaster.intersectObject(built.surfaceMesh, false)
    if (surfaceHits.length === 0) return null

    const localPt = built.root.worldToLocal(surfaceHits[0].point.clone())
    const nx = Math.max(
      -0.95,
      Math.min(0.95, Math.round((localPt.x / built.config.halfSize) * 100) / 100),
    )
    const nz = Math.max(
      -0.95,
      Math.min(0.95, Math.round((localPt.z / built.config.halfSize) * 100) / 100),
    )
    return { kind: 'surface', point: { x: nx, z: nz } }
  }

  private ensureModel(modelId: TerrainModelId): BuiltTerrainModel {
    const cached = this.models.get(modelId)
    if (cached) return cached
    const built = buildTerrainModel(modelId)
    this.models.set(modelId, built)
    this.rootGroup.add(built.root)
    for (const sp of built.labelSprites) {
      this.ctx.registerLabelSprite(sp)
    }
    return built
  }

  private syncPickedMarkers(built: BuiltTerrainModel, params: TerrainLayerApplyParams): void {
    for (const oldSp of built.compareLabelSprites) {
      this.ctx.unregisterLabelSprite(oldSp)
    }

    const items: { label: string; point: TerrainPoint; colorHex: number; borderColor: string }[] = []
    if (params.modelId === 'mountain-parts' && params.pointA && params.pointB) {
      items.push(
        {
          label: '甲',
          point: params.pointA,
          colorHex: 0xef4444,
          borderColor: 'rgba(239, 68, 68, 0.95)',
        },
        {
          label: '乙',
          point: params.pointB,
          colorHex: 0x3b82f6,
          borderColor: 'rgba(59, 130, 246, 0.95)',
        },
      )
    } else if (params.pickedPoint) {
      items.push({
        label: '测点',
        point: params.pickedPoint,
        colorHex: 0x38bdf8,
        borderColor: 'rgba(56, 189, 248, 0.95)',
      })
    }

    const created = updateTerrainPickedMarkers(built, items)
    for (const sp of created) {
      this.ctx.registerLabelSprite(sp)
    }
  }
}

/** 递归校验对象及其全部祖先节点是否可见，避免已隐藏的标签或图层仍响应射线拾取 */
function isObjectVisibleInHierarchy(obj: THREE.Object3D): boolean {
  let cur: THREE.Object3D | null = obj
  while (cur) {
    if (!cur.visible) return false
    cur = cur.parent
  }
  return true
}

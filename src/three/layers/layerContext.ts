import * as THREE from 'three'
import { AXIAL_TILT_DEG } from '@/geo/seasons'

export const EARTH_RADIUS = 1
export const ORBIT_RADIUS = 3.45
export const ORBIT_EARTH_SCALE = 0.56
export const AXIAL_TILT_RAD = (AXIAL_TILT_DEG * Math.PI) / 180

/**
 * 供各 3D 图层向主场景注册自适应缩放标签、标记物、触发重绘以及查询设备渲染能力的受限上下文。
 */
export interface LayerRegistryContext {
  registerLabelSprite: (sprite: THREE.Sprite) => THREE.Sprite
  unregisterLabelSprite: (sprite: THREE.Sprite) => void
  registerMarkerObject: (obj: THREE.Object3D) => void
  requestRender: () => void
  getOverlayTextureSize: () => [number, number]
  isDisposed: () => boolean
}

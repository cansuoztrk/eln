import * as THREE from "three";
import type { Rect } from "../game/core/math";
import type { World } from "../game/world/world";

/**
 * Dünyadan türeyen küçük veri dokuları (gölgelendiriciler okur):
 * - height: köşe yükseklikleri (su derinliği, köpük için)
 * - lock: keşfedilmemiş adalar (pus)
 * - region: bölge kimlikleri (sınır çizgileri, vurgulama)
 */
export class WorldTextures {
  readonly height: THREE.DataTexture;
  readonly lock: THREE.DataTexture;
  readonly region: THREE.DataTexture;
  private readonly world: World;

  constructor(world: World) {
    this.world = world;
    const hData = new Uint8Array(world.vw * world.vh);
    this.height = new THREE.DataTexture(hData, world.vw, world.vh, THREE.RedFormat, THREE.UnsignedByteType);
    this.height.magFilter = THREE.LinearFilter;
    this.height.minFilter = THREE.LinearFilter;
    this.height.wrapS = this.height.wrapT = THREE.ClampToEdgeWrapping;

    const lData = new Uint8Array(world.width * world.height);
    this.lock = new THREE.DataTexture(lData, world.width, world.height, THREE.RedFormat, THREE.UnsignedByteType);
    this.lock.magFilter = THREE.LinearFilter;
    this.lock.minFilter = THREE.LinearFilter;

    const rData = new Uint8Array(world.width * world.height);
    this.region = new THREE.DataTexture(rData, world.width, world.height, THREE.RedFormat, THREE.UnsignedByteType);
    this.region.magFilter = THREE.NearestFilter;
    this.region.minFilter = THREE.NearestFilter;

    this.updateHeights();
    this.updateLocks();
    this.updateRegions();
  }

  /** Yüksekliği 0..1 aralığına sıkıştırır: 0 → +0.5 birim, 1 → −7.5 birim. */
  static encodeHeight(h: number): number {
    return Math.max(0, Math.min(255, Math.round(((0.5 - h) / 8) * 255)));
  }

  updateHeights(rect?: Rect): void {
    const w = this.world;
    const data = this.height.image.data as Uint8Array;
    const x0 = rect ? Math.max(0, rect.x0) : 0;
    const z0 = rect ? Math.max(0, rect.z0) : 0;
    const x1 = rect ? Math.min(w.vw - 1, rect.x1) : w.vw - 1;
    const z1 = rect ? Math.min(w.vh - 1, rect.z1) : w.vh - 1;
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        const v = j * w.vw + i;
        data[v] = WorldTextures.encodeHeight(w.heights[v]);
      }
    }
    this.height.needsUpdate = true;
  }

  updateLocks(): void {
    const w = this.world;
    const data = this.lock.image.data as Uint8Array;
    for (let i = 0; i < data.length; i++) {
      const r = w.regions[w.region[i]];
      data[i] = r && r.unlocked ? 0 : 255;
    }
    this.lock.needsUpdate = true;
  }

  updateRegions(): void {
    const data = this.region.image.data as Uint8Array;
    data.set(this.world.region);
    this.region.needsUpdate = true;
  }

  dispose(): void {
    this.height.dispose();
    this.lock.dispose();
    this.region.dispose();
  }
}

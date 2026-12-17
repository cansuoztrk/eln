import * as THREE from "three";
import { getBuildingDef } from "../../game/catalog/buildings";
import type { Building, World } from "../../game/world/world";
import type { SharedUniforms } from "../shared";
import { CHUNK } from "../terrain/TerrainLayer";
import { AnimatedParts } from "./animatedParts";
import { createBuildingDepthMaterial, createBuildingMaterial, createBuildingUniforms, type BuildingUniforms } from "./buildingMaterial";
import { buildModel } from "./models";

/** İnşa animasyonunun süresi (s); gölgelendiricideki değerle aynı. */
export const BUILD_ANIM = 1.2;

interface BuildingRecord {
  id: number;
  chunk: number;
  positions: Float32Array;
  normals: Float32Array;
  colors: Float32Array;
  facade: Float32Array;
  count: number;
  bbox: THREE.Box3;
  buildStart: number;
  baseY: number;
}

/**
 * Yapılar: her yapının modeli bir kez kurulur ve saklanır; aynı parçadaki (32×32 kare)
 * yapılar tek bir çizimde birleştirilir. Yapı eklenince/kalkınca yalnızca o parça
 * yeniden birleştirilir.
 */
export class BuildingLayer {
  readonly group = new THREE.Group();
  readonly uniforms: BuildingUniforms;
  readonly material: THREE.MeshLambertMaterial;
  readonly depthMaterial: THREE.MeshDepthMaterial;
  readonly parts: AnimatedParts;
  private readonly world: World;
  private readonly records = new Map<number, BuildingRecord>();
  private readonly chunkMeshes = new Map<number, THREE.Mesh>();
  private readonly dirtyChunks = new Set<number>();
  private readonly cols: number;
  private lastAnimEnd = 0;

  constructor(world: World, shared: SharedUniforms) {
    this.world = world;
    this.uniforms = createBuildingUniforms();
    this.material = createBuildingMaterial(shared, this.uniforms);
    this.depthMaterial = createBuildingDepthMaterial(shared);
    this.parts = new AnimatedParts(this.material);
    this.group.add(this.parts.group);
    this.cols = Math.ceil(world.width / CHUNK);
  }

  private chunkOf(b: Building): number {
    const cx = Math.min(this.cols - 1, Math.floor((b.x + b.w / 2) / CHUNK));
    const cz = Math.floor((b.z + b.d / 2) / CHUNK);
    return cz * this.cols + cx;
  }

  /** Yapının modelini kurar ve parçasını kirli işaretler. `start`: inşa animasyonunun başladığı an. */
  set(b: Building, start: number): void {
    const def = getBuildingDef(b.defId);
    const model = buildModel(def, b, this.world);
    const prev = this.records.get(b.id);
    if (prev && prev.chunk !== this.chunkOf(b)) this.dirtyChunks.add(prev.chunk);
    const rec: BuildingRecord = {
      id: b.id,
      chunk: this.chunkOf(b),
      positions: new Float32Array(model.positions),
      normals: new Float32Array(model.normals),
      colors: new Float32Array(model.colors),
      facade: new Float32Array(model.facade),
      count: model.vertexCount,
      bbox: model.bbox.clone(),
      buildStart: start,
      baseY: b.baseHeight,
    };
    this.records.set(b.id, rec);
    this.dirtyChunks.add(rec.chunk);
    this.parts.set(b.id, model.animated, start + BUILD_ANIM * 0.9);
    this.lastAnimEnd = Math.max(this.lastAnimEnd, start + BUILD_ANIM + 0.1);
  }

  remove(id: number): void {
    const rec = this.records.get(id);
    if (!rec) return;
    this.records.delete(id);
    this.dirtyChunks.add(rec.chunk);
    this.parts.remove(id);
  }

  /** Bütün yapıları (yükleme sonrası) animasyonsuz kurar. */
  setAll(buildings: Iterable<Building>): void {
    for (const b of buildings) this.set(b, -1000);
    this.lastAnimEnd = 0;
  }

  bboxOf(id: number): THREE.Box3 | null {
    return this.records.get(id)?.bbox ?? null;
  }

  /** İnşa animasyonu sürüyor mu (gölgelerin her karede güncellenmesi gerekir). */
  isAnimating(time: number): boolean {
    return time < this.lastAnimEnd;
  }

  /** Kirli parçaları yeniden birleştirir. Değişiklik olduysa true döner. */
  flush(): boolean {
    if (!this.dirtyChunks.size) return false;
    const byChunk = new Map<number, BuildingRecord[]>();
    for (const rec of this.records.values()) {
      if (!this.dirtyChunks.has(rec.chunk)) continue;
      let list = byChunk.get(rec.chunk);
      if (!list) byChunk.set(rec.chunk, (list = []));
      list.push(rec);
    }
    for (const chunk of this.dirtyChunks) {
      const old = this.chunkMeshes.get(chunk);
      if (old) {
        this.group.remove(old);
        old.geometry.dispose();
        this.chunkMeshes.delete(chunk);
      }
      const list = byChunk.get(chunk);
      if (!list || !list.length) continue;
      let total = 0;
      for (const r of list) total += r.count;
      const pos = new Float32Array(total * 3);
      const nor = new Float32Array(total * 3);
      const col = new Float32Array(total * 3);
      const fac = new Float32Array(total * 4);
      const bid = new Float32Array(total);
      const bld = new Float32Array(total * 2);
      let o = 0;
      for (const r of list) {
        pos.set(r.positions, o * 3);
        nor.set(r.normals, o * 3);
        col.set(r.colors, o * 3);
        fac.set(r.facade, o * 4);
        bid.fill(r.id, o, o + r.count);
        for (let i = 0; i < r.count; i++) {
          bld[(o + i) * 2] = r.buildStart;
          bld[(o + i) * 2 + 1] = r.baseY;
        }
        o += r.count;
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
      g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
      g.setAttribute("color", new THREE.BufferAttribute(col, 3));
      g.setAttribute("aFacade", new THREE.BufferAttribute(fac, 4));
      g.setAttribute("aBid", new THREE.BufferAttribute(bid, 1));
      g.setAttribute("aBuild", new THREE.BufferAttribute(bld, 2));
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, this.material);
      mesh.customDepthMaterial = this.depthMaterial;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      this.chunkMeshes.set(chunk, mesh);
      this.group.add(mesh);
    }
    this.dirtyChunks.clear();
    return true;
  }

  /** Işının çarptığı en yakın yapı (kutu testi). */
  pick(ray: THREE.Ray): { id: number; distance: number } | null {
    let best: { id: number; distance: number } | null = null;
    const hit = new THREE.Vector3();
    for (const r of this.records.values()) {
      if (!ray.intersectBox(r.bbox, hit)) continue;
      const d = hit.distanceTo(ray.origin);
      if (!best || d < best.distance) best = { id: r.id, distance: d };
    }
    return best;
  }

  setSelected(id: number): void {
    this.uniforms.uSelected.value = id;
  }

  setHover(id: number): void {
    this.uniforms.uHover.value = id;
  }

  setDanger(id: number): void {
    this.uniforms.uDanger.value = id;
  }

  clear(): void {
    for (const m of this.chunkMeshes.values()) {
      this.group.remove(m);
      m.geometry.dispose();
    }
    this.chunkMeshes.clear();
    this.records.clear();
    this.dirtyChunks.clear();
    this.parts.clear();
  }

  dispose(): void {
    this.clear();
    this.parts.dispose();
    this.material.dispose();
    this.depthMaterial.dispose();
    this.group.clear();
  }
}

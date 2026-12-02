import * as THREE from "three";
import type { Rect } from "../../game/core/math";
import { hash2i } from "../../game/core/rng";
import { TREE_KIND_COUNT, type TreeKindId } from "../../game/world/terrain";
import type { World } from "../../game/world/world";
import { ModelBuilder } from "../buildings/kit";
import { patchShared, type SharedUniforms } from "../shared";
import { CHUNK } from "../terrain/TerrainLayer";
import { buildTree } from "./treeModels";

const SWAY_PARS = /* glsl */ `
uniform float uTime;
`;

const SWAY_VERTEX = /* glsl */ `
#include <begin_vertex>
{
  #ifdef USE_INSTANCING
    vec3 ip = vec3(instanceMatrix[3][0], instanceMatrix[3][1], instanceMatrix[3][2]);
  #else
    vec3 ip = vec3(0.0);
  #endif
  float ph = ip.x * 0.37 + ip.z * 0.61;
  float k = max(transformed.y - 0.08, 0.0);
  transformed.x += sin(uTime * 1.3 + ph) * 0.03 * k;
  transformed.z += cos(uTime * 1.05 + ph * 1.3) * 0.022 * k;
}
`;

/** Ağaç türlerinin geometrisi (yerel, taban orijinde). */
export function createTreeGeometries(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let k = 0; k < TREE_KIND_COUNT; k++) {
    const b = new ModelBuilder(0);
    buildTree(b, k as TreeKindId, 0, 0, 0, 1);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(b.positions, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(b.normals, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(b.colors, 3));
    g.computeBoundingSphere();
    out.push(g);
  }
  return out;
}

export function createTreeMaterial(shared: SharedUniforms): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  // Koniler altı açık geometri: gölge geçişinde yalnızca arka yüzler çizilirse gölge
  // ">>>" biçiminde parçalanır. İki yüz de çizilince tam siluet düşer.
  mat.shadowSide = THREE.DoubleSide;
  mat.onBeforeCompile = (shader) => {
    patchShared(shader, shared);
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${SWAY_PARS}`)
      .replace("#include <begin_vertex>", SWAY_VERTEX);
  };
  mat.customProgramCacheKey = () => "ada-tree";
  return mat;
}

/**
 * Ağaçlar: her parça ve tür için bir örneklenmiş (instanced) çizim. Konumlar kare
 * koordinatından türetilir; aynı kare her zaman aynı ağaçları gösterir.
 */
export class TreeLayer {
  readonly group = new THREE.Group();
  private readonly world: World;
  private readonly geometries: THREE.BufferGeometry[];
  private readonly material: THREE.MeshLambertMaterial;
  private readonly meshes = new Map<number, THREE.InstancedMesh>();
  private readonly cols: number;
  private readonly rows: number;
  private readonly tmpM = new THREE.Matrix4();
  private readonly tmpQ = new THREE.Quaternion();
  private readonly tmpP = new THREE.Vector3();
  private readonly tmpS = new THREE.Vector3();
  private readonly yAxis = new THREE.Vector3(0, 1, 0);

  constructor(world: World, shared: SharedUniforms) {
    this.world = world;
    this.geometries = createTreeGeometries();
    this.material = createTreeMaterial(shared);
    this.cols = Math.ceil(world.width / CHUNK);
    this.rows = Math.ceil(world.height / CHUNK);
    for (let cz = 0; cz < this.rows; cz++) for (let cx = 0; cx < this.cols; cx++) this.buildChunk(cx, cz);
  }

  /** Bir karedeki ağaç sayısı ve görünüşüne göre toplam ağaç (istatistik için). */
  count(): number {
    let n = 0;
    for (const m of this.meshes.values()) n += m.count;
    return n;
  }

  private buildChunk(cx: number, cz: number): void {
    const w = this.world;
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const x1 = Math.min(w.width, x0 + CHUNK);
    const z1 = Math.min(w.height, z0 + CHUNK);
    const perKind: number[][] = [];
    for (let k = 0; k < TREE_KIND_COUNT; k++) perKind.push([]);
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const i = w.idx(x, z);
        const n = w.treeCount[i];
        if (!n) continue;
        const kind = w.treeKind[i] % TREE_KIND_COUNT;
        for (let t = 0; t < n; t++) {
          const h = hash2i(x, z, 101 + t * 7919);
          const spread = n === 1 ? 0.36 : 0.62;
          const u = 0.5 + (((h & 255) / 255) - 0.5) * spread + (n > 1 ? Math.cos(t * 2.1) * 0.12 : 0);
          const v = 0.5 + ((((h >>> 8) & 255) / 255) - 0.5) * spread + (n > 1 ? Math.sin(t * 2.1) * 0.12 : 0);
          const s = 0.78 + (((h >>> 16) & 255) / 255) * 0.45;
          const rot = (((h >>> 24) & 255) / 255) * Math.PI * 2;
          perKind[kind].push(x + u, z + v, s, rot);
        }
      }
    }
    const chunkIndex = cz * this.cols + cx;
    for (let k = 0; k < TREE_KIND_COUNT; k++) {
      const key = chunkIndex * TREE_KIND_COUNT + k;
      const data = perKind[k];
      const count = data.length / 4;
      let mesh = this.meshes.get(key);
      if (count === 0) {
        if (mesh) {
          mesh.count = 0;
          mesh.visible = false;
        }
        continue;
      }
      if (!mesh || mesh.instanceMatrix.count < count) {
        if (mesh) {
          this.group.remove(mesh);
          mesh.dispose();
        }
        mesh = new THREE.InstancedMesh(this.geometries[k], this.material, Math.ceil(count * 1.25) + 4);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.meshes.set(key, mesh);
        this.group.add(mesh);
      }
      for (let i = 0; i < count; i++) {
        const fx = data[i * 4];
        const fz = data[i * 4 + 1];
        const s = data[i * 4 + 2];
        const rot = data[i * 4 + 3];
        this.tmpP.set(fx, w.surfaceHeight(fx, fz) - 0.015, fz);
        this.tmpQ.setFromAxisAngle(this.yAxis, rot);
        this.tmpS.set(s, s, s);
        this.tmpM.compose(this.tmpP, this.tmpQ, this.tmpS);
        mesh.setMatrixAt(i, this.tmpM);
      }
      mesh.count = count;
      mesh.visible = true;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
  }

  /** Kare dikdörtgenindeki ağaçlar (ya da altlarındaki yükseklik) değişti. */
  updateTileRect(r: Rect): void {
    const c0 = Math.max(0, Math.floor((r.x0 - 1) / CHUNK));
    const c1 = Math.min(this.cols - 1, Math.floor((r.x1 + 1) / CHUNK));
    const r0 = Math.max(0, Math.floor((r.z0 - 1) / CHUNK));
    const r1 = Math.min(this.rows - 1, Math.floor((r.z1 + 1) / CHUNK));
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) this.buildChunk(cx, cz);
  }

  dispose(): void {
    for (const m of this.meshes.values()) m.dispose();
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.group.clear();
  }
}

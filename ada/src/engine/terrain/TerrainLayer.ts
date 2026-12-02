import * as THREE from "three";
import type { Rect } from "../../game/core/math";
import { hash2i } from "../../game/core/rng";
import type { World } from "../../game/world/world";
import { lin, ROCK_CLIFF, SEABED_DEEP, TERRAIN_COLORS, WET_SAND, type RGB } from "../palette";
import { patchShared, type SharedUniforms } from "../shared";
import type { WorldTextures } from "../textures";

/** Arazi, yollar ve ağaçlar bu boyutta parçalara bölünür (kare). */
export const CHUNK = 32;

export interface TerrainUniforms {
  [key: string]: THREE.IUniform;
  /** Izgara görünürlüğü (0..1). */
  uGrid: THREE.IUniform<number>;
  /** Izgaranın odaklandığı nokta (imleç). */
  uCursor: THREE.IUniform<THREE.Vector2>;
  /** Fırça: x, z, yarıçap, tür (0 kapalı, 1 yükselt, 2 alçalt, 3 nötr, 4 tehlike). */
  uBrush: THREE.IUniform<THREE.Vector4>;
  uRegionTex: THREE.IUniform<THREE.Texture>;
  /** Vurgulanan bölge kimliği (−1: yok). */
  uRegionHi: THREE.IUniform<number>;
}

const TERRAIN_PARS = /* glsl */ `
uniform float uGrid;
uniform vec2 uCursor;
uniform vec4 uBrush;
uniform sampler2D uRegionTex;
uniform float uRegionHi;
`;

const TERRAIN_OVERLAY = /* glsl */ `
{
  vec2 wp = vWorldPos.xz;
  if (uRegionHi >= 0.0) {
    float rid = floor(texture2D(uRegionTex, wp / uMapSize).r * 255.0 + 0.5);
    float hi = 1.0 - step(0.5, abs(rid - uRegionHi));
    outgoingLight = mix(outgoingLight, outgoingLight * vec3(1.04, 1.1, 1.16) + vec3(0.03, 0.05, 0.07), hi * 0.7);
  }
  if (uGrid > 0.001) {
    vec2 g = 0.5 - abs(fract(wp) - 0.5);
    vec2 fw = fwidth(wp);
    vec2 l = 1.0 - smoothstep(vec2(0.0), fw * 1.3, g);
    float line = max(l.x, l.y);
    float fade = 1.0 - smoothstep(5.0, 15.0, length(wp - uCursor));
    float land = smoothstep(0.0, 0.08, vWorldPos.y);
    outgoingLight = mix(outgoingLight, vec3(1.0), line * 0.32 * fade * uGrid * land);
  }
  if (uBrush.w > 0.5) {
    float d = length(wp - uBrush.xy);
    float fw2 = fwidth(d);
    float ring = 1.0 - smoothstep(0.045, 0.045 + fw2 * 1.5, abs(d - uBrush.z));
    float inside = 1.0 - smoothstep(uBrush.z - 0.25, uBrush.z, d);
    vec3 col = uBrush.w < 1.5 ? vec3(0.45, 1.0, 0.75) : uBrush.w < 2.5 ? vec3(1.0, 0.72, 0.38) : uBrush.w < 3.5 ? vec3(0.92, 0.96, 1.0) : vec3(1.0, 0.38, 0.32);
    outgoingLight = mix(outgoingLight, col, ring * 0.9 + inside * 0.14);
  }
}
`;

const SNOW = lin("#eef1f2");

interface Chunk {
  x0: number;
  z0: number;
  w: number;
  d: number;
  geometry: THREE.BufferGeometry;
  mesh: THREE.Mesh;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/**
 * Arazi: parçalara bölünmüş yükseklik ağı. Köşe renkleri komşu karelerin zemin
 * türünden, eğimden (kayalık), derinlikten (deniz tabanı) ve yükseklikten (kar) gelir.
 */
export class TerrainLayer {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  readonly uniforms: TerrainUniforms;
  private readonly world: World;
  private readonly chunks: Chunk[] = [];
  private readonly cols: number;
  private readonly rows: number;

  constructor(world: World, shared: SharedUniforms, textures: WorldTextures) {
    this.world = world;
    this.uniforms = {
      uGrid: { value: 0 },
      uCursor: { value: new THREE.Vector2(-999, -999) },
      uBrush: { value: new THREE.Vector4(0, 0, 0, 0) },
      uRegionTex: { value: textures.region },
      uRegionHi: { value: -1 },
    };
    this.material = new THREE.MeshLambertMaterial({ vertexColors: true });
    this.material.onBeforeCompile = (shader) => {
      patchShared(shader, shared, { info: "tile" });
      for (const [k, v] of Object.entries(this.uniforms)) shader.uniforms[k] = v;
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${TERRAIN_PARS}`)
        .replace("#include <opaque_fragment>", `${TERRAIN_OVERLAY}\n#include <opaque_fragment>`);
    };
    this.material.customProgramCacheKey = () => "ada-terrain";

    this.cols = Math.ceil(world.width / CHUNK);
    this.rows = Math.ceil(world.height / CHUNK);
    for (let cz = 0; cz < this.rows; cz++) {
      for (let cx = 0; cx < this.cols; cx++) {
        const x0 = cx * CHUNK;
        const z0 = cz * CHUNK;
        const w = Math.min(CHUNK, world.width - x0);
        const d = Math.min(CHUNK, world.height - z0);
        const geometry = new THREE.BufferGeometry();
        const nv = (w + 1) * (d + 1);
        geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
        geometry.setAttribute("normal", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
        geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(nv * 3), 3));
        const index = nv > 65535 ? new Uint32Array(w * d * 6) : new Uint16Array(w * d * 6);
        geometry.setIndex(new THREE.BufferAttribute(index, 1));
        const mesh = new THREE.Mesh(geometry, this.material);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        mesh.matrixAutoUpdate = false;
        this.group.add(mesh);
        const chunk = { x0, z0, w, d, geometry, mesh };
        this.chunks.push(chunk);
        this.buildChunk(chunk);
      }
    }
  }

  private height(i: number, j: number): number {
    const w = this.world;
    i = i < 0 ? 0 : i > w.width ? w.width : i;
    j = j < 0 ? 0 : j > w.height ? w.height : j;
    return w.heights[j * w.vw + i];
  }

  private tileColor(x: number, z: number, out: RGB): boolean {
    const w = this.world;
    if (!w.inBounds(x, z)) return false;
    const i = w.idx(x, z);
    const biome = w.regions[w.region[i]]?.biome ?? 0;
    const c = TERRAIN_COLORS[biome][w.terrain[i]];
    out[0] = c[0];
    out[1] = c[1];
    out[2] = c[2];
    return true;
  }

  private buildChunk(c: Chunk): void {
    const nvx = c.w + 1;
    const pos = c.geometry.getAttribute("position") as THREE.BufferAttribute;
    const nor = c.geometry.getAttribute("normal") as THREE.BufferAttribute;
    const col = c.geometry.getAttribute("color") as THREE.BufferAttribute;
    const P = pos.array as Float32Array;
    const N = nor.array as Float32Array;
    const C = col.array as Float32Array;
    const tmp: RGB = [0, 0, 0];
    for (let j = 0; j <= c.d; j++) {
      for (let i = 0; i <= c.w; i++) {
        const gi = c.x0 + i;
        const gj = c.z0 + j;
        const k = (j * nvx + i) * 3;
        const h = this.height(gi, gj);
        P[k] = gi;
        P[k + 1] = h;
        P[k + 2] = gj;
        const nx = this.height(gi - 1, gj) - this.height(gi + 1, gj);
        const nz = this.height(gi, gj - 1) - this.height(gi, gj + 1);
        const ny = 2;
        const len = Math.hypot(nx, ny, nz);
        N[k] = nx / len;
        N[k + 1] = ny / len;
        N[k + 2] = nz / len;

        // Komşu karelerin ortalama rengi
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (let dz = -1; dz <= 0; dz++) {
          for (let dx = -1; dx <= 0; dx++) {
            if (this.tileColor(gi + dx, gj + dz, tmp)) {
              r += tmp[0];
              g += tmp[1];
              b += tmp[2];
              n++;
            }
          }
        }
        if (n === 0) {
          r = SEABED_DEEP[0];
          g = SEABED_DEEP[1];
          b = SEABED_DEEP[2];
          n = 1;
        }
        r /= n;
        g /= n;
        b /= n;
        const up = ny / len;
        // Su kıyısı: ıslak kum
        if (h < 0.08) {
          const t = smooth(0.08, -0.3, h) * 0.65;
          r += (WET_SAND[0] - r) * t;
          g += (WET_SAND[1] - g) * t;
          b += (WET_SAND[2] - b) * t;
        }
        // Derin deniz tabanı
        if (h < -0.3) {
          const t = smooth(-0.3, -4.5, h);
          r += (SEABED_DEEP[0] - r) * t;
          g += (SEABED_DEEP[1] - g) * t;
          b += (SEABED_DEEP[2] - b) * t;
        }
        // Dik yamaçlar: kaya
        if (h > -0.2) {
          const t = smooth(0.84, 0.58, up);
          r += (ROCK_CLIFF[0] - r) * t;
          g += (ROCK_CLIFF[1] - g) * t;
          b += (ROCK_CLIFF[2] - b) * t;
        }
        // Yüksek zirveler: kar
        if (h > 9.5) {
          const t = smooth(9.5, 12.5, h) * smooth(0.5, 0.78, up);
          r += (SNOW[0] - r) * t;
          g += (SNOW[1] - g) * t;
          b += (SNOW[2] - b) * t;
        }
        const v = 0.95 + ((hash2i(gi, gj, 77) & 1023) / 1023) * 0.1;
        C[k] = r * v;
        C[k + 1] = g * v;
        C[k + 2] = b * v;
      }
    }
    const index = c.geometry.getIndex() as THREE.BufferAttribute;
    const I = index.array as Uint16Array | Uint32Array;
    let q = 0;
    for (let tz = 0; tz < c.d; tz++) {
      for (let tx = 0; tx < c.w; tx++) {
        const a = tz * nvx + tx;
        const b = a + 1;
        const cc = a + nvx + 1;
        const d = a + nvx;
        if (this.world.splitsMainDiagonal(c.x0 + tx, c.z0 + tz)) {
          I[q++] = a;
          I[q++] = cc;
          I[q++] = b;
          I[q++] = a;
          I[q++] = d;
          I[q++] = cc;
        } else {
          I[q++] = a;
          I[q++] = d;
          I[q++] = b;
          I[q++] = b;
          I[q++] = d;
          I[q++] = cc;
        }
      }
    }
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    col.needsUpdate = true;
    index.needsUpdate = true;
    c.geometry.computeBoundingSphere();
    c.geometry.computeBoundingBox();
  }

  /** Köşe dikdörtgeni değişti (yükseklik). Normaller komşulara da taştığı için 1 genişletilir. */
  updateVertexRect(r: Rect): void {
    this.rebuild(r.x0 - 2, r.z0 - 2, r.x1 + 1, r.z1 + 1);
  }

  /** Kare dikdörtgeni değişti (zemin türü). */
  updateTileRect(r: Rect): void {
    this.rebuild(r.x0 - 1, r.z0 - 1, r.x1 + 1, r.z1 + 1);
  }

  private rebuild(x0: number, z0: number, x1: number, z1: number): void {
    const c0 = Math.max(0, Math.floor(x0 / CHUNK));
    const c1 = Math.min(this.cols - 1, Math.floor(x1 / CHUNK));
    const r0 = Math.max(0, Math.floor(z0 / CHUNK));
    const r1 = Math.min(this.rows - 1, Math.floor(z1 / CHUNK));
    for (let cz = r0; cz <= r1; cz++) {
      for (let cx = c0; cx <= c1; cx++) this.buildChunk(this.chunks[cz * this.cols + cx]);
    }
  }

  rebuildAll(): void {
    for (const c of this.chunks) this.buildChunk(c);
  }

  dispose(): void {
    for (const c of this.chunks) c.geometry.dispose();
    this.material.dispose();
    this.group.clear();
  }
}

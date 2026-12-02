import * as THREE from "three";
import type { Rect } from "../../game/core/math";
import type { World } from "../../game/world/world";
import { patchShared, type SharedUniforms } from "../shared";
import { CHUNK } from "../terrain/TerrainLayer";

const ROAD_LIFT = 0.012;

const VERT_PARS = /* glsl */ `
attribute vec2 aRoadUv;
attribute float aMask;
varying vec2 vRoadUv;
varying float vMask;
`;

const FRAG_PARS = /* glsl */ `
varying vec2 vRoadUv;
varying float vMask;
float adaBand(float x, float a, float b, float aa) {
  return smoothstep(a - aa, a + aa, x) * (1.0 - smoothstep(b - aa, b + aa, x));
}
vec3 adaRoad() {
  vec2 p = vRoadUv;
  vec2 aa = fwidth(p) * 0.8;
  int m = int(vMask + 0.5);
  bool N = (m & 1) != 0;
  bool E = (m & 2) != 0;
  bool S = (m & 4) != 0;
  bool W = (m & 8) != 0;
  int deg = int(N) + int(E) + int(S) + int(W);
  float sw = 0.15;
  vec3 asphalt = vec3(0.052, 0.056, 0.064) * (0.9 + 0.2 * adaNoise(vWorldPos.xz * 9.0));
  vec3 walk = vec3(0.56, 0.53, 0.48) * (0.94 + 0.08 * adaNoise(vWorldPos.xz * 14.0));
  vec3 curb = vec3(0.78, 0.76, 0.72);
  vec3 paint = vec3(0.86, 0.86, 0.82);
  // Kaldırımlar (bağlantı olmayan kenarlar ve köşeler)
  float side = 0.0;
  if (!N) side = max(side, 1.0 - smoothstep(sw - aa.y, sw + aa.y, p.y));
  if (!S) side = max(side, smoothstep(1.0 - sw - aa.y, 1.0 - sw + aa.y, p.y));
  if (!W) side = max(side, 1.0 - smoothstep(sw - aa.x, sw + aa.x, p.x));
  if (!E) side = max(side, smoothstep(1.0 - sw - aa.x, 1.0 - sw + aa.x, p.x));
  float cx = min(p.x, 1.0 - p.x);
  float cy = min(p.y, 1.0 - p.y);
  float corner = (1.0 - smoothstep(sw - aa.x, sw + aa.x, cx)) * (1.0 - smoothstep(sw - aa.y, sw + aa.y, cy));
  side = max(side, corner);
  // Bordür çizgisi
  float edgeDist = 1.0;
  if (!N) edgeDist = min(edgeDist, abs(p.y - sw));
  if (!S) edgeDist = min(edgeDist, abs(p.y - (1.0 - sw)));
  if (!W) edgeDist = min(edgeDist, abs(p.x - sw));
  if (!E) edgeDist = min(edgeDist, abs(p.x - (1.0 - sw)));
  float curbLine = 1.0 - smoothstep(0.012, 0.012 + max(aa.x, aa.y) * 1.5, edgeDist);
  vec3 c = mix(asphalt, walk, side);
  // Yol çizgileri
  float lines = 0.0;
  if (deg <= 2) {
    float lw = 0.018;
    float dashV = step(0.45, fract(p.y * 2.0 + 0.25));
    float dashU = step(0.45, fract(p.x * 2.0 + 0.25));
    float vline = 1.0 - smoothstep(lw, lw + aa.x, abs(p.x - 0.5));
    float hline = 1.0 - smoothstep(lw, lw + aa.y, abs(p.y - 0.5));
    if (N) lines = max(lines, vline * step(p.y, 0.5) * dashV);
    if (S) lines = max(lines, vline * step(0.5, p.y) * dashV);
    if (W) lines = max(lines, hline * step(p.x, 0.5) * dashU);
    if (E) lines = max(lines, hline * step(0.5, p.x) * dashU);
  } else {
    // Kavşak: yaya geçitleri
    float zebraU = step(0.5, fract(p.x * 10.0));
    float zebraV = step(0.5, fract(p.y * 10.0));
    float inU = adaBand(p.x, sw + 0.03, 1.0 - sw - 0.03, aa.x);
    float inV = adaBand(p.y, sw + 0.03, 1.0 - sw - 0.03, aa.y);
    if (N) lines = max(lines, adaBand(p.y, 0.02, 0.13, aa.y) * zebraU * inU);
    if (S) lines = max(lines, adaBand(p.y, 0.87, 0.98, aa.y) * zebraU * inU);
    if (W) lines = max(lines, adaBand(p.x, 0.02, 0.13, aa.x) * zebraV * inV);
    if (E) lines = max(lines, adaBand(p.x, 0.87, 0.98, aa.x) * zebraV * inV);
  }
  c = mix(c, paint, lines * (1.0 - side) * 0.9);
  c = mix(c, curb, curbLine * 0.9);
  return c;
}
`;

/**
 * Yollar: her yol karesi araziyi izleyen bir dörtgen; kaldırım, bordür, şerit ve yaya
 * geçidi çizgileri bağlantı maskesine göre gölgelendiricide çizilir.
 */
export class RoadLayer {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private readonly world: World;
  private readonly meshes: (THREE.Mesh | null)[] = [];
  private readonly cols: number;
  private readonly rows: number;

  constructor(world: World, shared: SharedUniforms) {
    this.world = world;
    this.material = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.material.onBeforeCompile = (shader) => {
      patchShared(shader, shared);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${VERT_PARS}`)
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoadUv = aRoadUv;\nvMask = aMask;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${FRAG_PARS}`)
        .replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = adaRoad();");
    };
    this.material.customProgramCacheKey = () => "ada-road";
    this.cols = Math.ceil(world.width / CHUNK);
    this.rows = Math.ceil(world.height / CHUNK);
    for (let i = 0; i < this.cols * this.rows; i++) this.meshes.push(null);
    for (let cz = 0; cz < this.rows; cz++) for (let cx = 0; cx < this.cols; cx++) this.buildChunk(cx, cz);
  }

  private buildChunk(cx: number, cz: number): void {
    const w = this.world;
    const x0 = cx * CHUNK;
    const z0 = cz * CHUNK;
    const x1 = Math.min(w.width, x0 + CHUNK);
    const z1 = Math.min(w.height, z0 + CHUNK);
    let n = 0;
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) if (w.road[w.idx(x, z)]) n++;
    const key = cz * this.cols + cx;
    const old = this.meshes[key];
    if (old) {
      this.group.remove(old);
      old.geometry.dispose();
      this.meshes[key] = null;
    }
    if (n === 0) return;
    const pos = new Float32Array(n * 18);
    const nor = new Float32Array(n * 18);
    const uv = new Float32Array(n * 12);
    const mask = new Float32Array(n * 6);
    let q = 0;
    const corner = (x: number, z: number, i: number, j: number) => w.heights[w.vidx(x + i, z + j)] + ROAD_LIFT;
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        if (!w.road[w.idx(x, z)]) continue;
        const m = w.roadMask(x, z);
        const h00 = corner(x, z, 0, 0);
        const h10 = corner(x, z, 1, 0);
        const h11 = corner(x, z, 1, 1);
        const h01 = corner(x, z, 0, 1);
        const v = {
          a: [x, h00, z, 0, 0],
          b: [x + 1, h10, z, 1, 0],
          c: [x + 1, h11, z + 1, 1, 1],
          d: [x, h01, z + 1, 0, 1],
        };
        const tris = w.splitsMainDiagonal(x, z)
          ? [v.a, v.c, v.b, v.a, v.d, v.c]
          : [v.a, v.d, v.b, v.b, v.d, v.c];
        for (let t = 0; t < 6; t += 3) {
          const p0 = tris[t];
          const p1 = tris[t + 1];
          const p2 = tris[t + 2];
          const ux = p1[0] - p0[0];
          const uy = p1[1] - p0[1];
          const uz = p1[2] - p0[2];
          const vx = p2[0] - p0[0];
          const vy = p2[1] - p0[1];
          const vz = p2[2] - p0[2];
          let nx = uy * vz - uz * vy;
          let ny = uz * vx - ux * vz;
          let nz = ux * vy - uy * vx;
          const len = Math.hypot(nx, ny, nz) || 1;
          nx /= len;
          ny /= len;
          nz /= len;
          for (const p of [p0, p1, p2]) {
            pos[q * 3] = p[0];
            pos[q * 3 + 1] = p[1];
            pos[q * 3 + 2] = p[2];
            nor[q * 3] = nx;
            nor[q * 3 + 1] = ny;
            nor[q * 3 + 2] = nz;
            uv[q * 2] = p[3];
            uv[q * 2 + 1] = p[4];
            mask[q] = m;
            q++;
          }
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nor, 3));
    g.setAttribute("aRoadUv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("aMask", new THREE.BufferAttribute(mask, 1));
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, this.material);
    mesh.receiveShadow = true;
    mesh.matrixAutoUpdate = false;
    this.meshes[key] = mesh;
    this.group.add(mesh);
  }

  updateTileRect(r: Rect): void {
    const c0 = Math.max(0, Math.floor((r.x0 - 1) / CHUNK));
    const c1 = Math.min(this.cols - 1, Math.floor((r.x1 + 1) / CHUNK));
    const r0 = Math.max(0, Math.floor((r.z0 - 1) / CHUNK));
    const r1 = Math.min(this.rows - 1, Math.floor((r.z1 + 1) / CHUNK));
    for (let cz = r0; cz <= r1; cz++) for (let cx = c0; cx <= c1; cx++) this.buildChunk(cx, cz);
  }

  dispose(): void {
    for (const m of this.meshes) m?.geometry.dispose();
    this.material.dispose();
    this.group.clear();
  }
}

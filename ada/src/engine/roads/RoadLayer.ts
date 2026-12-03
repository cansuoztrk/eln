import * as THREE from "three";
import type { Rect } from "../../game/core/math";
import { LINK_DX, LINK_DZ, type World } from "../../game/world/world";
import { patchShared, type SharedUniforms } from "../shared";
import { CHUNK } from "../terrain/TerrainLayer";
import type { DeckHeights } from "./deck";

export const ROAD_LIFT = 0.012;

const VERT_PARS = /* glsl */ `
attribute vec2 aRoadUv;
attribute float aMask;
attribute float aType;
attribute float aNbr;
varying vec2 vRoadUv;
varying float vMask;
varying float vType;
varying float vNbr;
`;

/**
 * Yol yüzeyi gölgelendiricisi. Her kare için bağlantı maskesi, yol türü ve bağlı komşuların
 * türleri gelir. Asfalt alanı bir orta kare ile bağlı kollardan oluşur; kolun genişliği kare
 * ortasında kendi türününkidir, kenarda iki türün ortalamasına iner (komşu kare aynı genişlikten
 * devam eder, türler arası geçiş basamaksızdır). Kaldırım, bordür, şerit ve refüj çizgileri
 * türe göre çizilir: yerel yol dar ve çizgisiz, şehir yolu kesik orta çizgili, ana arter çift
 * sarı çizgi ve iki şeritli, bulvar ağaçlı refüjlü üç şeritli, otoyol bariyerli, kaldırımsız ve
 * çim şevli.
 */
const FRAG_PARS = /* glsl */ `
varying vec2 vRoadUv;
varying float vMask;
varying float vType;
varying float vNbr;
float adaHalfW(int t) {
  if (t == 2) return 0.27;
  if (t == 3) return 0.40;
  if (t == 4) return 0.45;
  if (t == 5) return 0.46;
  return 0.35;
}
float adaMedian(int t) {
  if (t == 3) return 0.03;
  if (t == 4) return 0.07;
  if (t == 5) return 0.03;
  return 0.0;
}
float adaLanes(int t) {
  if (t == 3) return 2.0;
  if (t == 4 || t == 5) return 3.0;
  return 1.0;
}
float adaLine(float x, float w, float aa) {
  return 1.0 - smoothstep(w, w + aa, abs(x));
}
vec3 adaRoad() {
  vec2 q = vRoadUv - 0.5;
  vec2 fw = fwidth(vRoadUv);
  float px = max(max(fw.x, fw.y), 1e-4);
  int m = int(vMask + 0.5);
  int tc = int(vType + 0.5);
  int own = tc & 7;
  bool bridge = tc >= 8;
  int nb = int(vNbr + 0.5);
  int nN = nb & 7;
  int nE = (nb >> 3) & 7;
  int nS = (nb >> 6) & 7;
  int nW = (nb >> 9) & 7;
  bool N = (m & 1) != 0;
  bool E = (m & 2) != 0;
  bool S = (m & 4) != 0;
  bool W = (m & 8) != 0;
  int deg = int(N) + int(E) + int(S) + int(W);
  float hw0 = adaHalfW(own);
  float tN = -q.y;
  float tS = q.y;
  float tE = q.x;
  float tW = -q.x;
  float hwN = mix(hw0, 0.5 * (hw0 + adaHalfW(nN > 0 ? nN : own)), clamp(tN * 2.0, 0.0, 1.0));
  float hwS = mix(hw0, 0.5 * (hw0 + adaHalfW(nS > 0 ? nS : own)), clamp(tS * 2.0, 0.0, 1.0));
  float hwE = mix(hw0, 0.5 * (hw0 + adaHalfW(nE > 0 ? nE : own)), clamp(tE * 2.0, 0.0, 1.0));
  float hwW = mix(hw0, 0.5 * (hw0 + adaHalfW(nW > 0 ? nW : own)), clamp(tW * 2.0, 0.0, 1.0));
  // Asfaltın işaretli uzaklık alanı (içeride negatif): orta kare ∪ bağlı kollar.
  float d = max(abs(q.x), abs(q.y)) - hw0;
  if (N) d = min(d, max(abs(q.x) - hwN, -tN));
  if (S) d = min(d, max(abs(q.x) - hwS, -tS));
  if (E) d = min(d, max(abs(q.y) - hwE, -tE));
  if (W) d = min(d, max(abs(q.y) - hwW, -tW));
  float inside = 1.0 - smoothstep(-px * 0.7, px * 0.7, d);

  float grain = adaNoise(vWorldPos.xz * 9.0);
  vec3 asphalt = vec3(0.052, 0.056, 0.064) * (0.9 + 0.2 * grain);
  if (own == 2) asphalt = vec3(0.075, 0.075, 0.078) * (0.85 + 0.3 * grain);
  if (own == 5) asphalt *= 0.82;
  vec3 walk = vec3(0.56, 0.53, 0.48) * (0.94 + 0.08 * adaNoise(vWorldPos.xz * 14.0));
  if (own == 5) walk = vec3(0.33, 0.42, 0.24) * (0.88 + 0.2 * adaNoise(vWorldPos.xz * 5.0));
  if (bridge) walk = vec3(0.6, 0.6, 0.58) * (0.95 + 0.06 * grain);
  vec3 c = mix(walk, asphalt, inside);

  // Bordür (otoyolda bariyer): asfalt kenarının hemen dışında.
  float edgeOff = own == 5 ? 0.028 : 0.007;
  float curb = adaLine(d - edgeOff, own == 5 ? 0.007 : 0.011, px * 1.4);
  vec3 curbCol = own == 5 ? vec3(0.74, 0.76, 0.78) : vec3(0.78, 0.76, 0.72);

  vec3 paint = vec3(0.86, 0.86, 0.82);
  vec3 yellow = vec3(0.86, 0.66, 0.16);
  float white = 0.0;
  float yel = 0.0;
  float med = adaMedian(own);
  float medianCover = 0.0;
  if (deg <= 2) {
    // Kolun çerçevesi: kol yönünde t, enine c, kolun yarı genişliği hw, kesik çizgi için dünya boyu.
    float t = -1.0;
    float cc = 0.0;
    float hw = hw0;
    float along = 0.0;
    if (N && tN > t) { t = tN; cc = q.x; hw = hwN; along = vWorldPos.z; }
    if (S && tS > t) { t = tS; cc = q.x; hw = hwS; along = vWorldPos.z; }
    if (E && tE > t) { t = tE; cc = q.y; hw = hwE; along = vWorldPos.x; }
    if (W && tW > t) { t = tW; cc = q.y; hw = hwW; along = vWorldPos.x; }
    bool straight = (N && S) || (E && W);
    if (t >= 0.0) {
      float dash = step(0.45, fract(along * 2.0 + 0.25));
      float ac = abs(cc);
      // Orta işaret
      if (own == 1) white = max(white, adaLine(cc, 0.018, px) * dash);
      if (own == 3) yel = max(yel, adaLine(ac - 0.022, 0.008, px));
      if (own == 4 || own == 5) medianCover = adaLine(cc, med, px);
      // Şerit ve kenar çizgileri (dönemeçte orta karenin dışında)
      bool lanesHere = straight || t > hw0 + 0.02;
      if (lanesHere && own >= 3) {
        float lanes = adaLanes(own);
        float lw = (hw - med) / lanes;
        for (int j = 1; j < 3; j++) {
          if (float(j) >= lanes) break;
          white = max(white, adaLine(ac - (med + lw * float(j)), 0.007, px) * dash);
        }
        white = max(white, adaLine(ac - (hw - 0.03), 0.006, px));
      }
    }
  } else if (own != 5) {
    // Kavşak: yaya geçitleri (otoyol kolunda yok)
    float zebraX = step(0.5, fract(q.x * 10.0 + 0.5));
    float zebraY = step(0.5, fract(q.y * 10.0 + 0.5));
    if (N && nN != 5) white = max(white, (1.0 - smoothstep(0.0, px, abs(tN - 0.43) - 0.055)) * zebraX * step(abs(q.x), hwN - 0.03));
    if (S && nS != 5) white = max(white, (1.0 - smoothstep(0.0, px, abs(tS - 0.43) - 0.055)) * zebraX * step(abs(q.x), hwS - 0.03));
    if (E && nE != 5) white = max(white, (1.0 - smoothstep(0.0, px, abs(tE - 0.43) - 0.055)) * zebraY * step(abs(q.y), hwE - 0.03));
    if (W && nW != 5) white = max(white, (1.0 - smoothstep(0.0, px, abs(tW - 0.43) - 0.055)) * zebraY * step(abs(q.y), hwW - 0.03));
  }
  c = mix(c, paint, white * inside * 0.9);
  c = mix(c, yellow, yel * inside * 0.9);
  if (medianCover > 0.0) {
    // Bulvar: çimli, çalılı refüj; otoyol: beton bariyer.
    vec3 m4 = vec3(0.27, 0.42, 0.2) * (0.8 + 0.35 * adaNoise(vWorldPos.xz * 7.0));
    float shrub = smoothstep(0.55, 0.7, adaNoise(vWorldPos.xz * 3.1 + 7.0));
    m4 = mix(m4, vec3(0.13, 0.27, 0.11), shrub * 0.8);
    vec3 m5 = vec3(0.7, 0.7, 0.68);
    c = mix(c, own == 4 ? m4 : m5, medianCover * inside);
  }
  c = mix(c, curbCol, curb * 0.9);
  return c;
}
`;

/**
 * Yollar: her yol karesi araziyi (köprüde tabliyeyi) izleyen bir dörtgen; kaldırım, bordür,
 * şerit, refüj ve yaya geçidi gölgelendiricide çizilir. Bilgi katmanı açıkken yol karesi o
 * karenin bilgi rengini alır (trafik katmanında yolun rengi doluluğudur).
 */
export class RoadLayer {
  readonly group = new THREE.Group();
  readonly material: THREE.MeshLambertMaterial;
  private readonly world: World;
  private readonly deck: DeckHeights;
  private readonly meshes: (THREE.Mesh | null)[] = [];
  private readonly cols: number;
  private readonly rows: number;

  constructor(world: World, shared: SharedUniforms, deck: DeckHeights) {
    this.world = world;
    this.deck = deck;
    this.material = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -4,
    });
    this.material.onBeforeCompile = (shader) => {
      patchShared(shader, shared, { info: "none" });
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", `#include <common>\n${VERT_PARS}`)
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvRoadUv = aRoadUv;\nvMask = aMask;\nvType = aType;\nvNbr = aNbr;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <lights_pars_begin>", `#include <lights_pars_begin>\n${FRAG_PARS}`)
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          diffuseColor.rgb = adaRoad();
          if (uInfoOn > 0.001) {
            vec4 adaInf = texture2D(uInfoTex, vWorldPos.xz / uMapSize);
            diffuseColor.rgb = mix(adaInfoDim(diffuseColor.rgb), adaInf.rgb, adaInf.a * uInfoOn * 0.88);
          }`,
        );
    };
    this.material.customProgramCacheKey = () => "ada-road-2";
    this.cols = Math.ceil(world.width / CHUNK);
    this.rows = Math.ceil(world.height / CHUNK);
    for (let i = 0; i < this.cols * this.rows; i++) this.meshes.push(null);
    for (let cz = 0; cz < this.rows; cz++) for (let cx = 0; cx < this.cols; cx++) this.buildChunk(cx, cz);
  }

  /** Bağlı komşuların yol türleri (her biri 3 bit: kuzey, doğu, güney, batı). */
  private neighbours(x: number, z: number, mask: number): number {
    const w = this.world;
    let packed = 0;
    for (let d = 0; d < 4; d++) {
      if (!(mask & (1 << d))) continue;
      const t = w.road[w.idx(x + LINK_DX[d], z + LINK_DZ[d])] & 7;
      packed += t * (1 << (3 * d));
    }
    return packed;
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
    const type = new Float32Array(n * 6);
    const nbr = new Float32Array(n * 6);
    let q = 0;
    for (let z = z0; z < z1; z++) {
      for (let x = x0; x < x1; x++) {
        const i = w.idx(x, z);
        if (!w.road[i]) continue;
        const m = w.roadMask(x, z);
        const deck = this.deck.corners(x, z);
        const ground = (a: number, b: number) => w.heights[w.vidx(x + a, z + b)];
        const [h00, h10, h11, h01] = deck ?? [ground(0, 0), ground(1, 0), ground(1, 1), ground(0, 1)];
        const t = (w.road[i] & 7) + (deck ? 8 : 0);
        const nb = this.neighbours(x, z, m);
        const v = {
          a: [x, h00 + ROAD_LIFT, z, 0, 0],
          b: [x + 1, h10 + ROAD_LIFT, z, 1, 0],
          c: [x + 1, h11 + ROAD_LIFT, z + 1, 1, 1],
          d: [x, h01 + ROAD_LIFT, z + 1, 0, 1],
        };
        const tris = deck || w.splitsMainDiagonal(x, z) ? [v.a, v.c, v.b, v.a, v.d, v.c] : [v.a, v.d, v.b, v.b, v.d, v.c];
        for (let k = 0; k < 6; k += 3) {
          const p0 = tris[k];
          const p1 = tris[k + 1];
          const p2 = tris[k + 2];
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
            type[q] = t;
            nbr[q] = nb;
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
    g.setAttribute("aType", new THREE.BufferAttribute(type, 1));
    g.setAttribute("aNbr", new THREE.BufferAttribute(nbr, 1));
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

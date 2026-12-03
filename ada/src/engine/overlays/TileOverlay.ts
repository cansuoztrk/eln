import * as THREE from "three";
import { SEA_LEVEL, type World } from "../../game/world/world";
import type { DeckHeights } from "../roads/deck";

/** Kare vurgusu: dolgu + çerçeve; `arrow` 1..4 ise karede yön oku (G, D, K, B). */
export interface OverlayTile {
  x: number;
  z: number;
  color: string;
  alpha?: number;
  /** 0: düz, 1: güneye (+z), 2: doğuya (+x), 3: kuzeye (−z), 4: batıya (−x) ok. */
  arrow?: number;
}

const VERT = /* glsl */ `
attribute vec2 aUv;
attribute vec4 aColor;
attribute float aArrow;
varying vec2 vUv;
varying vec4 vColor;
varying float vArrow;
void main() {
  vUv = aUv;
  vColor = aColor;
  vArrow = aArrow;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FRAG = /* glsl */ `
varying vec2 vUv;
varying vec4 vColor;
varying float vArrow;
void main() {
  float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float aa = fwidth(e) * 1.2;
  float border = 1.0 - smoothstep(0.055, 0.055 + aa, e);
  float a = vColor.a * (0.3 + 0.7 * border);
  vec3 c = vColor.rgb;
  if (vArrow > 0.5) {
    vec2 q = vUv;
    if (vArrow < 1.5) q = vUv;
    else if (vArrow < 2.5) q = vec2(vUv.y, vUv.x);
    else if (vArrow < 3.5) q = vec2(vUv.x, 1.0 - vUv.y);
    else q = vec2(vUv.y, 1.0 - vUv.x);
    float half_ = (0.74 - q.y) * 0.62;
    float tri = step(0.3, q.y) * step(q.y, 0.74) * step(abs(q.x - 0.5), half_);
    a = max(a * 0.6, tri * vColor.a);
    c = mix(c, vec3(1.0), tri * 0.25);
  }
  gl_FragColor = vec4(c, a);
  #include <colorspace_fragment>
}
`;

const LIFT = 0.04;

/**
 * Araziyi izleyen yarı saydam kare vurguları (yerleşim alanı, yol önizlemesi, imleç).
 * Su üstündeki kareler deniz yüzeyine, köprü kareleri tabliyenin üstüne çizilir.
 */
export class TileOverlay {
  readonly mesh: THREE.Mesh;
  private readonly world: World;
  private readonly deck: DeckHeights | null;
  private readonly color = new THREE.Color();

  constructor(world: World, renderOrder = 5, deck: DeckHeights | null = null) {
    this.world = world;
    this.deck = deck;
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -8,
    });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = renderOrder;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
  }

  set(tiles: readonly OverlayTile[]): void {
    const w = this.world;
    const list = tiles.filter((t) => t.x >= 0 && t.z >= 0 && t.x < w.width && t.z < w.height);
    const old = this.mesh.geometry;
    if (!list.length) {
      this.mesh.visible = false;
      return;
    }
    const n = list.length;
    const pos = new Float32Array(n * 18);
    const uv = new Float32Array(n * 12);
    const col = new Float32Array(n * 24);
    const arr = new Float32Array(n * 6);
    let q = 0;
    for (const t of list) {
      this.color.set(t.color);
      const a = t.alpha ?? 0.75;
      const deck = this.deck?.corners(t.x, t.z) ?? null;
      const h = deck
        ? (i: number, j: number) => deck[j === 0 ? i : 3 - i] + LIFT
        : (i: number, j: number) => Math.max(SEA_LEVEL + 0.01, w.heights[w.vidx(t.x + i, t.z + j)]) + LIFT;
      const A = [t.x, h(0, 0), t.z, 0, 0];
      const B = [t.x + 1, h(1, 0), t.z, 1, 0];
      const C = [t.x + 1, h(1, 1), t.z + 1, 1, 1];
      const D = [t.x, h(0, 1), t.z + 1, 0, 1];
      const tris = w.splitsMainDiagonal(t.x, t.z) ? [A, C, B, A, D, C] : [A, D, B, B, D, C];
      for (const p of tris) {
        pos[q * 3] = p[0];
        pos[q * 3 + 1] = p[1];
        pos[q * 3 + 2] = p[2];
        uv[q * 2] = p[3];
        uv[q * 2 + 1] = p[4];
        col[q * 4] = this.color.r;
        col[q * 4 + 1] = this.color.g;
        col[q * 4 + 2] = this.color.b;
        col[q * 4 + 3] = a;
        arr[q] = t.arrow ?? 0;
        q++;
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("aUv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("aColor", new THREE.BufferAttribute(col, 4));
    g.setAttribute("aArrow", new THREE.BufferAttribute(arr, 1));
    this.mesh.geometry = g;
    old.dispose();
    this.mesh.visible = true;
  }

  clear(): void {
    this.mesh.visible = false;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

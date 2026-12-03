import { BRIDGE_TYPES, TILE_METERS } from "../catalog/transport";
import { MinHeap } from "../core/heap";
import { allBridgeSpans, deckHeight } from "../rules/bridges";
import { frontTiles } from "../rules/placement";
import { TRANSIT } from "../sim/balance";
import type { Building, World } from "../world/world";

/**
 * Deniz yolu: feribotların geçebildiği kareler ve aralarındaki en kısa yol (A*, 8 yön, köşe
 * kesmeden). Kara, kıyıdaki sığ kareler, yapılar ve altından geçilemeyecek kadar alçak köprü
 * tabliyeleri geçilmez; feribot hiçbir zaman karadan geçmez.
 */
export class SeaGrid {
  readonly width: number;
  readonly height: number;
  /** 1: feribot geçebilir. */
  readonly nav: Uint8Array;

  constructor(world: World, airDraft: number) {
    this.width = world.width;
    this.height = world.height;
    const W = world.width;
    const nav = new Uint8Array(W * world.height);
    for (let z = 0; z < world.height; z++) {
      for (let x = 0; x < W; x++) {
        const i = z * W + x;
        if (world.occupant[i]) continue;
        if (world.tileAvg(x, z) > TRANSIT.navigableDepth) continue;
        if (world.road[i] && !world.bridge[i]) continue;
        nav[i] = 1;
      }
    }
    // Köprü altı: tabliye o karede deniz seviyesinden yeterince yüksekse geçilir.
    for (const span of allBridgeSpans(world)) {
      const L = span.tiles.length;
      for (let k = 0; k < L; k++) {
        const t = span.tiles[k];
        const x = t % W;
        const z = Math.floor(t / W);
        const deck = deckHeight(span, L, k + 0.5);
        const ok = world.tileAvg(x, z) <= TRANSIT.navigableDepth && deck >= airDraft;
        nav[t] = ok ? 1 : 0;
      }
    }
    this.nav = nav;
  }

  isNavigable(tile: number): boolean {
    return tile >= 0 && tile < this.nav.length && this.nav[tile] === 1;
  }

  /**
   * İki deniz karesi arası en kısa yol (karelerin listesi, uçlar dahil). Bulunamazsa null.
   * Çapraz adımda iki yan kare de geçilebilir olmalı (kıyı köşesinden kesilmez).
   */
  path(from: number, to: number, heap = new MinHeap(256)): number[] | null {
    if (!this.isNavigable(from) || !this.isNavigable(to)) return null;
    if (from === to) return [from];
    const W = this.width;
    const H = this.height;
    const n = W * H;
    const g = new Float64Array(n).fill(Infinity);
    const prev = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const tx = to % W;
    const tz = Math.floor(to / W);
    const h = (t: number) => {
      const dx = Math.abs((t % W) - tx);
      const dz = Math.abs(Math.floor(t / W) - tz);
      return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz);
    };
    heap.clear();
    g[from] = 0;
    heap.push(h(from), from, from);
    const out = { key: 0 };
    while (heap.size) {
      const u = heap.pop(out);
      if (closed[u]) continue;
      if (u === to) break;
      closed[u] = 1;
      const ux = u % W;
      const uz = Math.floor(u / W);
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dz) continue;
          const vx = ux + dx;
          const vz = uz + dz;
          if (vx < 0 || vz < 0 || vx >= W || vz >= H) continue;
          const v = vz * W + vx;
          if (!this.nav[v] || closed[v]) continue;
          if (dx && dz && (!this.nav[uz * W + vx] || !this.nav[vz * W + ux])) continue;
          const c = g[u] + (dx && dz ? Math.SQRT2 : 1);
          if (c < g[v]) {
            g[v] = c;
            prev[v] = u;
            heap.push(c + h(v), v, v);
          }
        }
      }
    }
    if (g[to] === Infinity) return null;
    const tiles: number[] = [];
    for (let t = to; t !== -1; t = prev[t]) tiles.push(t);
    return tiles.reverse();
  }
}

/** Bir kare dizisinin uzunluğu (m): düz adım 100 m, çapraz adım √2 × 100 m. */
export function pathMeters(width: number, tiles: readonly number[]): number {
  let m = 0;
  for (let k = 1; k < tiles.length; k++) {
    const a = tiles[k - 1];
    const b = tiles[k];
    const diag = a % width !== b % width && Math.floor(a / width) !== Math.floor(b / width);
    m += diag ? Math.SQRT2 * TILE_METERS : TILE_METERS;
  }
  return m;
}

/** Terminalden denize doğru iskele aranan en uzak sıra (ön cephe 0). */
const BERTH_REACH = 3;

/**
 * Feribot iskelesi: terminalin denize bakan ön cephesinin önündeki geçilebilir deniz karesi.
 * Önce ön cephedeki sıra, yoksa denize doğru en fazla üç sıra ileri bakılır (iskele uzanır);
 * her sırada ön cephenin ortasına en yakın kare seçilir. Yoksa null: terminal feribot hattına
 * durak olamaz.
 */
export function berthOf(sea: SeaGrid, b: Building): number | null {
  const W = sea.width;
  const front = frontTiles(b.x, b.z, b.w, b.d, b.rot);
  const out = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][b.rot];
  const mid = (front.length - 1) / 2;
  for (let row = 0; row <= BERTH_REACH; row++) {
    let best = -1;
    let bestScore = Infinity;
    front.forEach((t, k) => {
      const x = t.x + out[0] * row;
      const z = t.z + out[1] * row;
      if (x < 0 || z < 0 || x >= W || z >= sea.height) return;
      const tile = z * W + x;
      if (!sea.isNavigable(tile)) return;
      const score = Math.abs(k - mid) * 1000 + k;
      if (score < bestScore) {
        bestScore = score;
        best = tile;
      }
    });
    if (best >= 0) return best;
  }
  return null;
}

/** En alçak köprünün altından geçebilmek için gereken yükseklik (bilgi için). */
export function lowestBridgeClearance(): number {
  return Math.min(...Object.values(BRIDGE_TYPES).map((b) => b.clearance));
}

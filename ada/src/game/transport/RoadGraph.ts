import { minutesPerTile, roadCapacity, roadTypeDef, TILE_METERS } from "../catalog/transport";
import { TRANSPORT } from "../sim/balance";
import { LINK_DX, LINK_DZ, type World } from "../world/world";

/** Kare yönü tersi (0 K ↔ 2 G, 1 D ↔ 3 B). */
const OPP = [2, 3, 0, 1] as const;

/**
 * Yol grafiği: dünyadaki yol karelerinden türetilen, rotalamanın ve trafiğin üzerinde
 * çalıştığı topoloji. Yol ya da köprü değişince baştan kurulur (kare sayısıyla doğrusal);
 * yapı kurmak/yıkmak grafiği değiştirmez.
 *
 * - **Düğüm**: kavşak (3–4 bağlantı), çıkmaz uç (0–1 bağlantı) ya da yol türünün/köprünün
 *   değiştiği sınır karesi. Düğümsüz kapalı bir halkada en küçük numaralı kare düğüm olur.
 *   Kavşaksız uzun bir yol `TRANSPORT.maxSectionTiles` adımdan uzun kesim kalmayacak biçimde
 *   eşit aralıklı ara düğümlerle bölünür (bekleme yok); trafik hacmi, tıkanıklık ve yol
 *   ayrıntısı bu çözünürlükte hesaplanır.
 * - **Kesim** (segment): iki düğüm arasındaki kare zinciri. İç kareleri tek türdür; uzunluk,
 *   kapasite, serbest akış hızı ve süresi kesim başınadır. Her kesim iki yönlüdür
 *   (yön 0: A→B, yön 1: B→A).
 * - **Bağlantı**: `world.roadLink` (çizimle aynı kural); bağlı görünmeyen hiçbir yol grafikte
 *   bağlı değildir, bağlı görünen her yol bağlıdır.
 *
 * Numaralar (düğüm ve kesim kimlikleri) kare sırasıyla verilir: aynı dünya her zaman aynı
 * grafiği üretir (kaydet/yükle sonrası da).
 */
export class RoadGraph {
  readonly width: number;
  readonly height: number;
  /** Karedeki düğüm (−1: düğüm değil). */
  readonly nodeAt: Int32Array;
  /** İç karenin kesimi (−1: düğüm karesi ya da yol yok). */
  readonly secAt: Int32Array;
  /** İç karenin kesim zincirindeki sırası (A ucu 0). */
  readonly posAt: Int32Array;
  /** Bağlantı maskesi (önbellek). */
  readonly mask: Uint8Array;

  nodeCount = 0;
  nodeTile: Int32Array = new Int32Array(0);
  nodeDegree: Uint8Array = new Uint8Array(0);
  /** Kavşaktan geçiş gecikmesi (dk, otomobil). */
  nodeDelay: Float32Array = new Float32Array(0);
  nodeComp: Int32Array = new Int32Array(0);

  sectionCount = 0;
  secA: Int32Array = new Int32Array(0);
  secB: Int32Array = new Int32Array(0);
  /** Kalıcı anahtar: A ucunun karesi × 4 + A'dan çıkış yönü. */
  secKey: Int32Array = new Int32Array(0);
  /** Zincir kareleri (uçlar dahil) düz dizide: `secTiles[secStart[s] .. secStart[s+1])`. */
  secStart: Int32Array = new Int32Array(1);
  secTiles: Int32Array = new Int32Array(0);
  /** A ucundan zincirdeki her kareye serbest akış süresi (dk), `secTiles` ile aynı dizinler. */
  secCum: Float32Array = new Float32Array(0);
  /** Serbest akışta A→B süresi (dk). */
  secTime: Float32Array = new Float32Array(0);
  /** Uzunluk (m). */
  secLength: Float32Array = new Float32Array(0);
  /** Yol türü (iç karelerin türü). */
  secType: Uint8Array = new Uint8Array(0);
  /** Köprü kesimi mi. */
  secBridge: Uint8Array = new Uint8Array(0);
  /** Yön başına saatlik kapasite (araç/sa). */
  secCapacity: Float32Array = new Float32Array(0);
  /** Serbest akış hızı (km/sa). */
  secSpeed: Float32Array = new Float32Array(0);
  /** Yayalar kullanabilir mi. */
  secWalk: Uint8Array = new Uint8Array(0);
  secComp: Int32Array = new Int32Array(0);

  /** Düğüm komşulukları (CSR): `adjSec[adjStart[n] .. adjStart[n+1])`; `adjDir` 0 ise n o kesimin A ucudur. */
  adjStart: Int32Array = new Int32Array(1);
  adjSec: Int32Array = new Int32Array(0);
  adjDir: Uint8Array = new Uint8Array(0);

  compCount = 0;
  /** Bileşendeki yol karesi sayısı. */
  compTiles: Int32Array = new Int32Array(0);
  /** Bütün yol kareleri. */
  roadTiles = 0;
  /** Serbest akıştaki en düşük kare başına süre (A* sezgiseli için, dk). */
  minMinutesPerTile = minutesPerTile(100);

  constructor(world: World) {
    this.width = world.width;
    this.height = world.height;
    const n = world.width * world.height;
    this.nodeAt = new Int32Array(n).fill(-1);
    this.secAt = new Int32Array(n).fill(-1);
    this.posAt = new Int32Array(n).fill(-1);
    this.mask = new Uint8Array(n);
    this.build(world);
  }

  private build(world: World): void {
    const W = world.width;
    const N = W * world.height;
    const road = world.road;
    const bridge = world.bridge;
    const mask = this.mask;
    const off = [-W, 1, W, -1];
    let roadTiles = 0;
    let maxSpeed = 1;
    for (let i = 0; i < N; i++) {
      if (!road[i]) continue;
      roadTiles++;
      mask[i] = world.roadMask(i % W, (i / W) | 0);
      maxSpeed = Math.max(maxSpeed, roadTypeDef(road[i]).speedKmh);
    }
    this.roadTiles = roadTiles;
    this.minMinutesPerTile = minutesPerTile(maxSpeed);
    const cls = (i: number) => road[i] * 2 + (bridge[i] ? 1 : 0);
    const degree = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);

    // 1. Düğümler (kare sırasıyla).
    const isNode = new Uint8Array(N);
    const nodeTiles: number[] = [];
    for (let i = 0; i < N; i++) {
      if (!road[i]) continue;
      const m = mask[i];
      let node = degree(m) !== 2;
      if (!node) {
        const c = cls(i);
        for (let d = 0; d < 4; d++) if (m & (1 << d) && cls(i + off[d]) !== c) node = true;
      }
      if (node) {
        isNode[i] = 1;
        nodeTiles.push(i);
      }
    }

    // 2. Kesimler: her düğümün her çıkışından bir sonraki düğüme yürünür.
    const traced = new Uint8Array(N * 4);
    const secKey: number[] = [];
    const chains: number[][] = [];
    const trace = (t0: number, d0: number) => {
      if (traced[t0 * 4 + d0]) return;
      const chain = [t0];
      let cur = t0 + off[d0];
      let dirIn = d0;
      let guard = 0;
      while (!isNode[cur]) {
        chain.push(cur);
        const m = mask[cur];
        let next = -1;
        for (let d = 0; d < 4; d++) {
          if (d === OPP[dirIn] || !(m & (1 << d))) continue;
          next = d;
          break;
        }
        if (next < 0 || ++guard > N) break; // olmaması gerekir (iç kare 2 bağlantılıdır)
        cur += off[next];
        dirIn = next;
      }
      chain.push(cur);
      const keyA = t0 * 4 + d0;
      const keyB = cur * 4 + OPP[dirIn];
      traced[keyA] = 1;
      traced[keyB] = 1;
      if (keyB < keyA) chain.reverse();
      secKey.push(Math.min(keyA, keyB));
      chains.push(chain);
    };
    const traceFrom = (t: number) => {
      const m = mask[t];
      for (let d = 0; d < 4; d++) if (m & (1 << d)) trace(t, d);
    };
    for (const t of nodeTiles) traceFrom(t);
    // Düğümsüz halkalar: zincire girmemiş iç kare kalmışsa en küçüğü düğüm yapılır.
    const covered = new Uint8Array(N);
    for (const c of chains) for (const t of c) covered[t] = 1;
    for (let i = 0; i < N; i++) {
      if (!road[i] || isNode[i] || covered[i]) continue;
      isNode[i] = 1;
      nodeTiles.push(i);
      const before = chains.length;
      traceFrom(i);
      for (let k = before; k < chains.length; k++) for (const t of chains[k]) covered[t] = 1;
    }
    // Uzun zincirler eşit parçalara bölünür (zincir sırası anahtarla sabit olduğundan bölme
    // noktaları da her kurulumda aynıdır); bölme olduysa kesimler baştan izlenir.
    const maxSteps = TRANSPORT.maxSectionTiles;
    let split = false;
    for (const c of chains) {
      const steps = c.length - 1;
      if (steps <= maxSteps) continue;
      const pieces = Math.ceil(steps / maxSteps);
      for (let k = 1; k < pieces; k++) {
        const t = c[Math.round((k * steps) / pieces)];
        if (!isNode[t]) {
          isNode[t] = 1;
          split = true;
        }
      }
    }
    if (split) {
      nodeTiles.length = 0;
      for (let i = 0; i < N; i++) if (isNode[i]) nodeTiles.push(i);
      traced.fill(0);
      chains.length = 0;
      secKey.length = 0;
      for (const t of nodeTiles) traceFrom(t);
    }

    // 3. Düğüm dizileri.
    const nc = nodeTiles.length;
    this.nodeCount = nc;
    this.nodeTile = Int32Array.from(nodeTiles);
    this.nodeDegree = new Uint8Array(nc);
    this.nodeDelay = new Float32Array(nc);
    for (let k = 0; k < nc; k++) {
      const t = nodeTiles[k];
      this.nodeAt[t] = k;
      this.nodeDegree[k] = degree(mask[t]);
    }

    // 4. Kesim dizileri.
    const sc = chains.length;
    this.sectionCount = sc;
    let total = 0;
    for (const c of chains) total += c.length;
    this.secA = new Int32Array(sc);
    this.secB = new Int32Array(sc);
    this.secKey = Int32Array.from(secKey);
    this.secStart = new Int32Array(sc + 1);
    this.secTiles = new Int32Array(total);
    this.secCum = new Float32Array(total);
    this.secTime = new Float32Array(sc);
    this.secLength = new Float32Array(sc);
    this.secType = new Uint8Array(sc);
    this.secBridge = new Uint8Array(sc);
    this.secCapacity = new Float32Array(sc);
    this.secSpeed = new Float32Array(sc);
    this.secWalk = new Uint8Array(sc);
    let p = 0;
    for (let s = 0; s < sc; s++) {
      const c = chains[s];
      this.secStart[s] = p;
      this.secA[s] = this.nodeAt[c[0]];
      this.secB[s] = this.nodeAt[c[c.length - 1]];
      let cum = 0;
      for (let k = 0; k < c.length; k++) {
        const t = c[k];
        if (k > 0) cum += 0.5 * (minutesPerTile(roadTypeDef(road[c[k - 1]]).speedKmh) + minutesPerTile(roadTypeDef(road[t]).speedKmh));
        this.secTiles[p] = t;
        this.secCum[p] = cum;
        if (k > 0 && k < c.length - 1) {
          this.secAt[t] = s;
          this.posAt[t] = k;
        }
        p++;
      }
      // Tür: iç karelerin türü; iç kare yoksa iki uçtan yavaş olanı.
      let typeTile = c.length > 2 ? c[1] : roadTypeDef(road[c[0]]).speedKmh <= roadTypeDef(road[c[c.length - 1]]).speedKmh ? c[0] : c[c.length - 1];
      if (!road[typeTile]) typeTile = c[0];
      const def = roadTypeDef(road[typeTile]);
      this.secType[s] = def.id;
      this.secBridge[s] = c.length > 2 ? (bridge[c[1]] ? 1 : 0) : bridge[c[0]] && bridge[c[c.length - 1]] ? 1 : 0;
      this.secTime[s] = cum;
      this.secLength[s] = (c.length - 1) * TILE_METERS;
      this.secCapacity[s] = roadCapacity(def);
      this.secSpeed[s] = def.speedKmh;
      this.secWalk[s] = def.pedestrians ? 1 : 0;
    }
    this.secStart[sc] = p;

    // 5. Komşuluklar (kesim sırasıyla) ve kavşak gecikmeleri.
    const count = new Int32Array(nc + 1);
    for (let s = 0; s < sc; s++) {
      count[this.secA[s] + 1]++;
      count[this.secB[s] + 1]++;
    }
    for (let k = 0; k < nc; k++) count[k + 1] += count[k];
    this.adjStart = Int32Array.from(count);
    this.adjSec = new Int32Array(sc * 2);
    this.adjDir = new Uint8Array(sc * 2);
    const fill = Int32Array.from(count);
    for (let s = 0; s < sc; s++) {
      const a = this.secA[s];
      const b = this.secB[s];
      this.adjSec[fill[a]] = s;
      this.adjDir[fill[a]++] = 0;
      this.adjSec[fill[b]] = s;
      this.adjDir[fill[b]++] = 1;
    }
    for (let k = 0; k < nc; k++) {
      const deg = this.nodeDegree[k];
      if (deg < 3) continue;
      let factor = 0;
      for (let e = this.adjStart[k]; e < this.adjStart[k + 1]; e++) factor = Math.max(factor, roadTypeDef(this.secType[this.adjSec[e]]).junctionFactor);
      this.nodeDelay[k] = (deg >= 4 ? TRANSPORT.junctionDelay4 : TRANSPORT.junctionDelay3) * factor;
    }

    // 6. Bağlı bileşenler (küçük düğüm numarasından başlayarak numaralanır).
    const parent = new Int32Array(nc);
    for (let k = 0; k < nc; k++) parent[k] = k;
    const find = (x: number): number => {
      while (parent[x] !== x) {
        parent[x] = parent[parent[x]];
        x = parent[x];
      }
      return x;
    };
    for (let s = 0; s < sc; s++) {
      const ra = find(this.secA[s]);
      const rb = find(this.secB[s]);
      if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    }
    this.nodeComp = new Int32Array(nc);
    const compOfRoot = new Map<number, number>();
    for (let k = 0; k < nc; k++) {
      const r = find(k);
      let c = compOfRoot.get(r);
      if (c === undefined) {
        c = compOfRoot.size;
        compOfRoot.set(r, c);
      }
      this.nodeComp[k] = c;
    }
    this.compCount = compOfRoot.size;
    this.secComp = new Int32Array(sc);
    this.compTiles = new Int32Array(this.compCount);
    for (let s = 0; s < sc; s++) {
      const c = this.nodeComp[this.secA[s]];
      this.secComp[s] = c;
      this.compTiles[c] += this.secStart[s + 1] - this.secStart[s] - 2;
    }
    for (let k = 0; k < nc; k++) this.compTiles[this.nodeComp[k]]++;
  }

  // ───────────── Sorgular ─────────────

  isRoad(tile: number): boolean {
    return this.nodeAt[tile] >= 0 || this.secAt[tile] >= 0;
  }

  /** Karenin bağlı olduğu bileşen (−1: yol değil). */
  compOfTile(tile: number): number {
    const n = this.nodeAt[tile];
    if (n >= 0) return this.nodeComp[n];
    const s = this.secAt[tile];
    return s >= 0 ? this.secComp[s] : -1;
  }

  /**
   * Bir yol karesinin gösterilen kesimi: kesim karesiyse kendi kesimi, düğüm karesiyse bağlı
   * ilk kesim (yol paneli ve seçim vurgusu aynı kesimi gösterir). Yol değilse ya da bağlantısız
   * tek kareyse −1.
   */
  sectionForTile(tile: number): number {
    const s = this.secAt[tile];
    if (s >= 0) return s;
    const node = this.nodeAt[tile];
    if (node < 0 || this.adjStart[node] === this.adjStart[node + 1]) return -1;
    return this.adjSec[this.adjStart[node]];
  }

  /** Kesimin zincir kareleri (uçlar dahil, A'dan B'ye). */
  tilesOf(s: number): Int32Array {
    return this.secTiles.subarray(this.secStart[s], this.secStart[s + 1]);
  }

  /** Kesim zincirindeki k. karenin A ucundan serbest akış süresi (dk). */
  cumAt(s: number, k: number): number {
    return this.secCum[this.secStart[s] + k];
  }

  /** Kesim zincirinin kare sayısı (uçlar dahil). */
  chainLength(s: number): number {
    return this.secStart[s + 1] - this.secStart[s];
  }

  /** Kesimin `dir` yönündeki uç düğümü (yön 0: B'ye gider). */
  headOf(s: number, dir: 0 | 1): number {
    return dir === 0 ? this.secB[s] : this.secA[s];
  }

  tailOf(s: number, dir: 0 | 1): number {
    return dir === 0 ? this.secA[s] : this.secB[s];
  }

  /** Karenin dünya koordinatındaki merkezi. */
  tileCenter(tile: number): { x: number; z: number } {
    return { x: (tile % this.width) + 0.5, z: Math.floor(tile / this.width) + 0.5 };
  }

  /** Bir kesimi oyuncuya göstermek için sabit bir numara (kalıcı anahtardan). */
  sectionLabel(s: number): string {
    return `${roadTypeDef(this.secType[s]).name} · ${this.secKey[s].toString(36).toUpperCase()}`;
  }
}

/** Karenin dört komşusundan biri (harita dışıysa −1). */
export function neighborTile(width: number, height: number, tile: number, dir: number): number {
  const x = (tile % width) + LINK_DX[dir];
  const z = Math.floor(tile / width) + LINK_DZ[dir];
  return x < 0 || z < 0 || x >= width || z >= height ? -1 : z * width + x;
}

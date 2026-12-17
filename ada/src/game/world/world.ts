import { DIR8_DX, DIR8_DZ, oppositeDir, tracksConnect, type TrackLevel } from "../catalog/rail";
import type { Rotation } from "../core/math";
import { Terrain, type BiomeId } from "./terrain";

/** Komşu yönleri (yol bağlantı maskesi bitleriyle aynı sıra): 0 kuzey (−z), 1 doğu (+x), 2 güney (+z), 3 batı (−x). */
export const LINK_DX: readonly number[] = [0, 1, 0, -1];
export const LINK_DZ: readonly number[] = [-1, 0, 1, 0];

/** Deniz seviyesi (dünya birimi). 1 kare = 1 birim. */
export const SEA_LEVEL = 0;
/** Bir karenin üzerine yapı kurulabilmesi için en alçak köşesinin bu değerin üstünde olması gerekir. */
export const DRY_LAND = 0.1;
export const MIN_HEIGHT = -7;
export const MAX_HEIGHT = 14;

export interface Region {
  id: number;
  name: string;
  biome: BiomeId;
  unlocked: boolean;
  unlockCost: number;
  /** Etiket ve kamera odağı için ana adanın ağırlık merkezi. */
  cx: number;
  cz: number;
  isStart: boolean;
}

export interface Building {
  id: number;
  defId: string;
  /** Kaplanan alanın sol-üst (en küçük) karesi. */
  x: number;
  z: number;
  rot: Rotation;
  /** Döndürülmüş alan boyutu. */
  w: number;
  d: number;
  level: number;
  baseHeight: number;
  /** Görsel çeşitlilik tohumu: aynı türden iki bina birebir aynı görünmez. */
  seed: number;
  /** Bu yapıya şimdiye kadar harcanan toplam (yıkımda iade hesabı için). */
  spent: number;
  /** Kaçıncı inşa edilen yapı (sıralama ve bilgi paneli için). */
  serial: number;
}

/**
 * Takımadanın bütün durumu. Büyük ızgaralar tipli dizilerde tutulur; böylece hem
 * hızlıdır hem de IndexedDB'ye doğrudan (kopyalanarak) yazılabilir.
 *
 * Koordinatlar: kare (x, z), 0 ≤ x < width. Köşe (i, j), 0 ≤ i ≤ width.
 * Kare (x, z)'nin köşeleri: (x, z), (x+1, z), (x+1, z+1), (x, z+1).
 */
export class World {
  readonly width: number;
  readonly height: number;
  readonly vw: number;
  readonly vh: number;
  seed: number;

  heights: Float32Array;
  terrain: Uint8Array;
  treeCount: Uint8Array;
  treeKind: Uint8Array;
  /** Yol türü (0: yol yok; 1–5: `catalog/transport.ts` → `ROAD_TYPES`). */
  road: Uint8Array;
  /** Köprü (0: yok; aksi hâlde (köprü türü << 1) | eksen; bkz. `bridgeCode`). Köprü karesinde `road` de doludur. */
  bridge: Uint8Array;
  /** Elektrik hattı (1: bu karede direk ve hat var). */
  power: Uint8Array;
  /** Su borusu (1: bu karenin altında boru var). */
  pipes: Uint8Array;
  /** Yüzey rayı türü (0: yok; `catalog/rail.ts` → `TRACK_TYPES`): tramvay, demiryolu, taksi yolu, pist. */
  track: Uint8Array;
  /** Yüzey rayının bağlantı maskesi (8 yön; bit d → `DIR8_DX/DZ[d]` yönündeki komşu). */
  trackLink: Uint8Array;
  /** Ray köprüsü (0: yok; aksi hâlde yol köprüsüyle aynı kodlama, bkz. `bridgeCode`). */
  trackBridge: Uint8Array;
  /** Yer altı rayı (metro tüneli) türü; 0: yok. Yüzeydeki hiçbir şeyle çakışmaz. */
  tunnel: Uint8Array;
  /** Tünelin bağlantı maskesi (8 yön). */
  tunnelLink: Uint8Array;
  region: Uint8Array;
  occupant: Uint32Array;
  /** Köşe kilidi: bir yapının ya da yolun köşesi olan noktalar arazi araçlarıyla değiştirilemez. */
  vertexLock: Uint16Array;

  regions: Region[] = [];
  buildings = new Map<number, Building>();
  nextBuildingId = 1;
  buildSerial = 0;

  constructor(width: number, height: number, seed: number) {
    this.width = width;
    this.height = height;
    this.vw = width + 1;
    this.vh = height + 1;
    this.seed = seed;
    this.heights = new Float32Array(this.vw * this.vh);
    this.terrain = new Uint8Array(width * height).fill(Terrain.Seabed);
    this.treeCount = new Uint8Array(width * height);
    this.treeKind = new Uint8Array(width * height);
    this.road = new Uint8Array(width * height);
    this.bridge = new Uint8Array(width * height);
    this.power = new Uint8Array(width * height);
    this.pipes = new Uint8Array(width * height);
    this.track = new Uint8Array(width * height);
    this.trackLink = new Uint8Array(width * height);
    this.trackBridge = new Uint8Array(width * height);
    this.tunnel = new Uint8Array(width * height);
    this.tunnelLink = new Uint8Array(width * height);
    this.region = new Uint8Array(width * height);
    this.occupant = new Uint32Array(width * height);
    this.vertexLock = new Uint16Array(this.vw * this.vh);
  }

  idx(x: number, z: number): number {
    return z * this.width + x;
  }

  vidx(i: number, j: number): number {
    return j * this.vw + i;
  }

  inBounds(x: number, z: number): boolean {
    return x >= 0 && z >= 0 && x < this.width && z < this.height;
  }

  vh_(i: number, j: number): number {
    return this.heights[j * this.vw + i];
  }

  /** Karenin dört köşe yüksekliği: [(x,z), (x+1,z), (x+1,z+1), (x,z+1)]. */
  corners(x: number, z: number): [number, number, number, number] {
    const vw = this.vw;
    const h = this.heights;
    const a = z * vw + x;
    return [h[a], h[a + 1], h[a + vw + 1], h[a + vw]];
  }

  tileAvg(x: number, z: number): number {
    const c = this.corners(x, z);
    return (c[0] + c[1] + c[2] + c[3]) * 0.25;
  }

  tileMin(x: number, z: number): number {
    const c = this.corners(x, z);
    return Math.min(c[0], c[1], c[2], c[3]);
  }

  tileMax(x: number, z: number): number {
    const c = this.corners(x, z);
    return Math.max(c[0], c[1], c[2], c[3]);
  }

  tileSlope(x: number, z: number): number {
    const c = this.corners(x, z);
    return Math.max(c[0], c[1], c[2], c[3]) - Math.min(c[0], c[1], c[2], c[3]);
  }

  isWater(x: number, z: number): boolean {
    return this.tileAvg(x, z) < SEA_LEVEL;
  }

  isDryLand(x: number, z: number): boolean {
    return this.tileMin(x, z) >= DRY_LAND;
  }

  /**
   * Kare içindeki ızgara üçgenlemesi: çizim de aynı kuralı kullanır, böylece ağaçlar
   * ve yapılar yüzeye tam oturur. true → köşegen (x,z)–(x+1,z+1).
   */
  splitsMainDiagonal(x: number, z: number): boolean {
    const c = this.corners(x, z);
    return Math.abs(c[0] - c[2]) <= Math.abs(c[1] - c[3]);
  }

  /** Dünya koordinatında yüzey yüksekliği (çizilen üçgenlerle birebir). */
  surfaceHeight(fx: number, fz: number): number {
    const x = Math.min(this.width - 1, Math.max(0, Math.floor(fx)));
    const z = Math.min(this.height - 1, Math.max(0, Math.floor(fz)));
    const u = Math.min(1, Math.max(0, fx - x));
    const v = Math.min(1, Math.max(0, fz - z));
    const [h00, h10, h11, h01] = this.corners(x, z);
    if (this.splitsMainDiagonal(x, z)) {
      // Üçgenler: (00,10,11) ve (00,11,01)
      if (u >= v) return h00 + (h10 - h00) * u + (h11 - h10) * v;
      return h00 + (h11 - h01) * u + (h01 - h00) * v;
    }
    // Üçgenler: (00,10,01) ve (10,11,01)
    if (u + v <= 1) return h00 + (h10 - h00) * u + (h01 - h00) * v;
    return h11 + (h01 - h11) * (1 - u) + (h10 - h11) * (1 - v);
  }

  regionAt(x: number, z: number): Region | undefined {
    if (!this.inBounds(x, z)) return undefined;
    return this.regions[this.region[this.idx(x, z)]];
  }

  isUnlocked(x: number, z: number): boolean {
    const r = this.regionAt(x, z);
    return !!r && r.unlocked;
  }

  buildingAt(x: number, z: number): Building | undefined {
    if (!this.inBounds(x, z)) return undefined;
    const id = this.occupant[this.idx(x, z)];
    return id ? this.buildings.get(id) : undefined;
  }

  hasRoad(x: number, z: number): boolean {
    return this.inBounds(x, z) && this.road[this.idx(x, z)] !== 0;
  }

  hasPower(x: number, z: number): boolean {
    return this.inBounds(x, z) && this.power[this.idx(x, z)] !== 0;
  }

  hasPipe(x: number, z: number): boolean {
    return this.inBounds(x, z) && this.pipes[this.idx(x, z)] !== 0;
  }

  /** Bir yapının kapladığı alanın merkezi (dünya koordinatı). */
  centerOf(b: Building): { x: number; z: number } {
    return { x: b.x + b.w / 2, z: b.z + b.d / 2 };
  }

  isBridge(x: number, z: number): boolean {
    return this.inBounds(x, z) && this.bridge[this.idx(x, z)] !== 0;
  }

  /**
   * İki komşu yol karesi birbirine bağlı mı? Tek bağlantı kuralı budur: hem çizim (kaldırım,
   * kavşak) hem yol grafiği bunu kullanır, böylece bağlı görünen her yol gerçekten bağlıdır.
   * Köprü kareleri yalnızca kendi ekseni boyunca bağlanır (yan yana iki köprü ya da köprünün
   * yanındaki kıyı yolu birleşmez).
   */
  roadLink(x: number, z: number, dir: number): boolean {
    const nx = x + LINK_DX[dir];
    const nz = z + LINK_DZ[dir];
    if (!this.inBounds(x, z) || !this.inBounds(nx, nz)) return false;
    const a = this.idx(x, z);
    const b = this.idx(nx, nz);
    if (!this.road[a] || !this.road[b]) return false;
    const axis = dir & 1 ? 0 : 1; // doğu/batı → x ekseni (0), kuzey/güney → z ekseni (1)
    const ba = this.bridge[a];
    const bb = this.bridge[b];
    if (ba && (ba & 1) !== axis) return false;
    if (bb && (bb & 1) !== axis) return false;
    return true;
  }

  /** Yol bağlantı maskesi: 1 = kuzey (−z), 2 = doğu (+x), 4 = güney (+z), 8 = batı (−x). Yol olmayan karede 0. */
  roadMask(x: number, z: number): number {
    let m = 0;
    for (let d = 0; d < 4; d++) if (this.roadLink(x, z, d)) m |= 1 << d;
    return m;
  }

  /** Ray katmanının dizileri: 0 yüzey, 1 yer altı. */
  trackLayer(level: TrackLevel): { type: Uint8Array; link: Uint8Array } {
    return level === 0 ? { type: this.track, link: this.trackLink } : { type: this.tunnel, link: this.tunnelLink };
  }

  /**
   * İki komşu ray karesi `d` yönünde bağlı mı: iki karede de ray var, ikisi aynı aileden, ikisinin
   * de maskesinde karşılıklı bağlantı biti var. Tek bağlantı kuralı budur (çizim ve rota aynı kuralı
   * kullanır); bağlantılar açıkça tutulduğundan yan yana iki paralel hat birleşmez.
   */
  trackLinked(level: TrackLevel, i: number, d: number): boolean {
    const type = level === 0 ? this.track : this.tunnel;
    const link = level === 0 ? this.trackLink : this.tunnelLink;
    if (!type[i] || !(link[i] & (1 << d))) return false;
    const x = i % this.width;
    const z = (i - x) / this.width;
    const nx = x + DIR8_DX[d];
    const nz = z + DIR8_DZ[d];
    if (nx < 0 || nz < 0 || nx >= this.width || nz >= this.height) return false;
    const j = nz * this.width + nx;
    return !!type[j] && !!(link[j] & (1 << oppositeDir(d))) && tracksConnect(type[i], type[j]);
  }

  /** Karenin gerçekten bağlı olduğu yönlerin maskesi. */
  trackMask(level: TrackLevel, i: number): number {
    let m = 0;
    for (let d = 0; d < 8; d++) if (this.trackLinked(level, i, d)) m |= 1 << d;
    return m;
  }

  /** Bir karenin dört köşesinin kilit sayacını artırır/azaltır. */
  lockTileVertices(x: number, z: number, delta: 1 | -1): void {
    const vw = this.vw;
    const a = z * vw + x;
    for (const v of [a, a + 1, a + vw, a + vw + 1]) {
      const next = this.vertexLock[v] + delta;
      this.vertexLock[v] = next < 0 ? 0 : next;
    }
  }

  /** Kilit sayaçlarını yapılar, yollar ve yüzey raylarından yeniden kurar (yüklemeden sonra). */
  rebuildDerived(): void {
    this.occupant.fill(0);
    this.vertexLock.fill(0);
    for (const b of this.buildings.values()) {
      for (let z = b.z; z < b.z + b.d; z++) {
        for (let x = b.x; x < b.x + b.w; x++) {
          this.occupant[this.idx(x, z)] = b.id;
          this.lockTileVertices(x, z, 1);
        }
      }
    }
    for (let z = 0; z < this.height; z++) {
      for (let x = 0; x < this.width; x++) {
        const i = this.idx(x, z);
        if (this.road[i]) this.lockTileVertices(x, z, 1);
        if (this.track[i]) this.lockTileVertices(x, z, 1);
      }
    }
  }
}

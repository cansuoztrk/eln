import type { DepotDef, PlatformSide, StationDef } from "../catalog/buildings";
import { getBuildingDef } from "../catalog/buildings";
import {
  axisDirs,
  DIR8_DX,
  DIR8_DZ,
  oppositeDir,
  stepMeters,
  trackTypeDef,
  trainLengthM,
  turnSteps,
  vehicleFits,
  type RailVehicleDef,
  type TrackFamily,
  type TrackMover,
  type TrackLevel,
  type TrackTypeDef,
} from "../catalog/rail";
import { TILE_METERS } from "../catalog/transport";
import { MinHeap } from "../core/heap";
import { frontTiles } from "../rules/placement";
import type { Building, World } from "../world/world";

/**
 * Raylı ağ (Aşama 4): ray katmanları üzerinde yönlü rota, gerçek hız profili, peronlar ve depolar.
 *
 * Durum = (kare, yön): trenin bir karenin ortasındayken hangi yöne gittiği. Trenler yalnızca
 * ileri gider; geri dönüş yalnızca hattın son istasyonlarında olur (hat planı yapar). Bir
 * karede dönüş ray türünün izin verdiği açıyı aşamaz (çizim kuralıyla aynı: `rules/rail.ts`).
 * Süreler kuş uçuşu değil, ray boyunca gerçek uzunluk ve trenin ivme/fren/hız sınırlarıyla
 * hesaplanır.
 */

const KMH = 1 / 3.6;

export const railState = (tile: number, heading: number): number => tile * 8 + heading;
export const stateTile = (s: number): number => s >> 3;
export const stateHeading = (s: number): number => s & 7;

function typeDefAt(world: World, level: TrackLevel, i: number): TrackTypeDef | null {
  return trackTypeDef((level === 0 ? world.track : world.tunnel)[i]);
}

function neighbour(world: World, i: number, d: number): number {
  const W = world.width;
  const x = (i % W) + DIR8_DX[d];
  const z = Math.floor(i / W) + DIR8_DZ[d];
  return x >= 0 && z >= 0 && x < W && z < world.height ? z * W + x : -1;
}

/**
 * (kare i, yön h) durumundan `e` yönüne geçiş izinliyse i karesindeki düğüm hız sınırı (km/sa),
 * değilse 0. Dönüş açısı; trenin geldiği kare, bulunduğu kare ve gideceği karenin türlerine göre
 * denetlenir (farklı türlerin buluştuğu kavşakta büyük izin geçer, hız sınırı küçük olandır).
 */
export function moveLimitKmh(world: World, level: TrackLevel, v: TrackMover, i: number, h: number, e: number): number {
  if (!world.trackLinked(level, i, e)) return 0;
  const j = neighbour(world, i, e);
  const here = typeDefAt(world, level, i);
  const next = typeDefAt(world, level, j);
  if (!here || !next || !vehicleFits(v, here.id) || !vehicleFits(v, next.id)) return 0;
  const s = turnSteps(h, e);
  if (s > 2) return 0;
  const top = Math.min(v.maxSpeedKmh, here.maxSpeedKmh);
  if (s === 0) return top;
  const p = neighbour(world, i, oppositeDir(h));
  const prev = p >= 0 ? typeDefAt(world, level, p) : null;
  let limit = Infinity;
  for (const t of [here, prev, next]) if (t && t.maxTurn >= s) limit = Math.min(limit, t.curveSpeedKmh[s - 1]);
  return limit === Infinity ? 0 : Math.min(top, limit);
}

/** İki kare arasındaki kesimin hız sınırı (km/sa): iki karenin ray sınırı ve aracın sınırı. */
function segmentLimitKmh(world: World, level: TrackLevel, v: TrackMover, i: number, j: number): number {
  const a = typeDefAt(world, level, i);
  const b = typeDefAt(world, level, j);
  return Math.min(v.maxSpeedKmh, a?.maxSpeedKmh ?? 0, b?.maxSpeedKmh ?? 0);
}

// ───────────── Hız profili ─────────────

/** Bir yolculuğun hız profili: duruştan duruşa, ivmelenme, sınırlar ve fren dahil. */
export interface SpeedProfile {
  /** Kesim uzunlukları (m). */
  len: Float64Array;
  /** Kesim hız sınırları (m/s). */
  vmax: Float64Array;
  /** Düğüm hızları (m/s): kesim k, v[k] ile girer v[k+1] ile çıkar. */
  v: Float64Array;
  /** Kesim süreleri (s). */
  time: Float64Array;
  /** Toplam süre (s) ve uzunluk (m). */
  total: number;
  meters: number;
  accel: number;
  decel: number;
}

/** Bir kesimin süresi (s): u ile girer, w ile çıkar; arada vm'yi aşmadan hızlanır ve yavaşlar. */
export function segmentSeconds(u: number, w: number, vm: number, a: number, b: number, d: number): number {
  if (d <= 0) return 0;
  const vp = Math.sqrt((2 * a * b * d + b * u * u + a * w * w) / (a + b));
  if (vp <= vm) return Math.max(0, (vp - u) / a) + Math.max(0, (vp - w) / b);
  const d1 = (vm * vm - u * u) / (2 * a);
  const d3 = (vm * vm - w * w) / (2 * b);
  return (vm - u) / a + (vm - w) / b + Math.max(0, d - d1 - d3) / vm;
}

/** Kesimde `t` saniye sonra alınan yol (m). */
export function segmentDistanceAt(u: number, w: number, vm: number, a: number, b: number, d: number, t: number): number {
  if (d <= 0) return 0;
  const vp = Math.min(vm, Math.sqrt((2 * a * b * d + b * u * u + a * w * w) / (a + b)));
  const t1 = Math.max(0, (vp - u) / a);
  const d1 = Math.max(0, (vp * vp - u * u) / (2 * a));
  const d3 = Math.max(0, (vp * vp - w * w) / (2 * b));
  const d2 = Math.max(0, d - d1 - d3);
  const t2 = vp > 0 ? d2 / vp : 0;
  if (t <= t1) return Math.min(d, u * t + 0.5 * a * t * t);
  if (t <= t1 + t2) return Math.min(d, d1 + vp * (t - t1));
  const tau = t - t1 - t2;
  return Math.min(d, d1 + d2 + vp * tau - 0.5 * b * tau * tau);
}

/** Profilde trenin ulaştığı en yüksek hız (km/sa): her kesimde hızlanma ve fren payıyla varılabilen tepe. */
export function profilePeakKmh(p: SpeedProfile): number {
  let peak = 0;
  for (let k = 0; k < p.len.length; k++) {
    const u = p.v[k];
    const w = p.v[k + 1];
    const vp = Math.min(p.vmax[k], Math.sqrt((2 * p.accel * p.decel * p.len[k] + p.decel * u * u + p.accel * w * w) / (p.accel + p.decel)));
    if (vp > peak) peak = vp;
  }
  return peak * 3.6;
}

/** Profilin izin verdiği en yüksek hız (km/sa): kesimlerdeki ray, viraj ve araç sınırlarının en büyüğü. */
export function profileLimitKmh(p: SpeedProfile): number {
  let m = 0;
  for (let k = 0; k < p.vmax.length; k++) if (p.vmax[k] > m) m = p.vmax[k];
  return m * 3.6;
}

/**
 * Durum dizisi boyunca hız profili. Tren ilk durumda durur, son durumda durur; aradaki her
 * karede viraj sınırı, her kesimde ray ve araç sınırı geçerlidir.
 */
export function speedProfile(world: World, level: TrackLevel, veh: TrackMover, states: readonly number[]): SpeedProfile {
  const m = Math.max(0, states.length - 1);
  const len = new Float64Array(m);
  const vmax = new Float64Array(m);
  const node = new Float64Array(m + 1);
  for (let k = 0; k < m; k++) {
    const i = stateTile(states[k]);
    const j = stateTile(states[k + 1]);
    const e = stateHeading(states[k + 1]);
    len[k] = stepMeters(e);
    vmax[k] = Math.max(0.5, segmentLimitKmh(world, level, veh, i, j) * KMH);
    if (k > 0) node[k] = Math.max(0.5, moveLimitKmh(world, level, veh, i, stateHeading(states[k]), e) * KMH);
  }
  const v = new Float64Array(m + 1);
  const a = veh.accel;
  const b = veh.decel;
  for (let k = 0; k < m; k++) {
    let next = Math.min(vmax[k], Math.sqrt(v[k] * v[k] + 2 * a * len[k]));
    if (k + 1 < m) next = Math.min(next, node[k + 1], vmax[k + 1]);
    else next = 0;
    v[k + 1] = next;
  }
  for (let k = m - 1; k >= 0; k--) v[k] = Math.min(v[k], Math.sqrt(v[k + 1] * v[k + 1] + 2 * b * len[k]));
  const time = new Float64Array(m);
  let total = 0;
  let meters = 0;
  for (let k = 0; k < m; k++) {
    time[k] = segmentSeconds(v[k], v[k + 1], vmax[k], a, b, len[k]);
    total += time[k];
    meters += len[k];
  }
  return { len, vmax, v, time, total, meters, accel: a, decel: b };
}

/** Profilde `t` saniye sonraki konum: kesim dizini ve kesim içindeki oran (0–1). */
export function profilePosition(p: SpeedProfile, t: number): { segment: number; fraction: number } {
  const m = p.len.length;
  if (m === 0) return { segment: 0, fraction: 0 };
  let rest = Math.max(0, t);
  for (let k = 0; k < m; k++) {
    if (rest <= p.time[k] || k === m - 1) {
      const d = segmentDistanceAt(p.v[k], p.v[k + 1], p.vmax[k], p.accel, p.decel, p.len[k], Math.min(rest, p.time[k]));
      return { segment: k, fraction: p.len[k] > 0 ? d / p.len[k] : 1 };
    }
    rest -= p.time[k];
  }
  return { segment: m - 1, fraction: 1 };
}

// ───────────── Peronlar ve depolar ─────────────

/** Bir istasyonun bir peronu: bir eksen boyunca art arda bağlı ray kareleri. */
export interface Platform {
  station: number;
  level: TrackLevel;
  /** 0: doğu–batı (x boyunca), 1: kuzey–güney. */
  axis: 0 | 1;
  /** Peron kareleri (küçük koordinattan büyüğe). */
  tiles: number[];
  /** Trenin durduğu kare (ortadaki). */
  stop: number;
  /** Peron uzunluğu (m). */
  meters: number;
}

/** Yapının bir kenarının dışındaki kareler (küçük koordinattan büyüğe) ve o kenarın ekseni. */
export function sideTiles(b: Pick<Building, "x" | "z" | "w" | "d" | "rot">, side: "front" | "back"): { tiles: { x: number; z: number }[]; axis: 0 | 1 } {
  const axis: 0 | 1 = b.rot % 2 === 0 ? 0 : 1;
  if (side === "front") return { tiles: frontTiles(b.x, b.z, b.w, b.d, b.rot), axis };
  const out: { x: number; z: number }[] = [];
  switch (b.rot) {
    case 0:
      for (let i = 0; i < b.w; i++) out.push({ x: b.x + i, z: b.z - 1 });
      break;
    case 1:
      for (let j = 0; j < b.d; j++) out.push({ x: b.x - 1, z: b.z + j });
      break;
    case 2:
      for (let i = 0; i < b.w; i++) out.push({ x: b.x + i, z: b.z + b.d });
      break;
    default:
      for (let j = 0; j < b.d; j++) out.push({ x: b.x + b.w, z: b.z + j });
  }
  return { tiles: out, axis };
}

/** Bir sıra karede eksen boyunca birbirine bağlı ray dizileri (her biri bir peron adayı). */
function runsAlong(world: World, level: TrackLevel, row: { x: number; z: number }[], axis: 0 | 1): number[][] {
  // Kareler küçük koordinattan büyüğe dizilir: bir sonraki kare doğuda (x+) ya da güneyde (z+).
  const plus = axis === 0 ? 2 : 4;
  const sorted = [...row].sort((p, q) => (axis === 0 ? p.x - q.x : p.z - q.z));
  const { type, link } = world.trackLayer(level);
  const dirs = axisDirs(axis);
  const runs: number[][] = [];
  let cur: number[] = [];
  for (const t of sorted) {
    if (!world.inBounds(t.x, t.z)) {
      if (cur.length) runs.push(cur);
      cur = [];
      continue;
    }
    const i = world.idx(t.x, t.z);
    const along = type[i] !== 0 && (link[i] & ((1 << dirs[0]) | (1 << dirs[1]))) !== 0;
    if (!along) {
      if (cur.length) runs.push(cur);
      cur = [];
      continue;
    }
    if (cur.length && !world.trackLinked(level, cur[cur.length - 1], plus)) {
      runs.push(cur);
      cur = [];
    }
    cur.push(i);
  }
  if (cur.length) runs.push(cur);
  return runs;
}

/** Yapının peron/depo bağlantı kareleri: kenar (ön/arka) ya da altı (yer altı). */
export function connectionRuns(world: World, b: Building, side: PlatformSide, level: TrackLevel): { axis: 0 | 1; tiles: number[] }[] {
  const out: { axis: 0 | 1; tiles: number[] }[] = [];
  if (side === "under") {
    for (const axis of [0, 1] as const) {
      const lines = axis === 0 ? b.d : b.w;
      for (let k = 0; k < lines; k++) {
        const row: { x: number; z: number }[] = [];
        const n = axis === 0 ? b.w : b.d;
        for (let s = 0; s < n; s++) row.push(axis === 0 ? { x: b.x + s, z: b.z + k } : { x: b.x + k, z: b.z + s });
        for (const tiles of runsAlong(world, level, row, axis)) out.push({ axis, tiles });
      }
    }
    return out;
  }
  const { tiles, axis } = sideTiles(b, side);
  for (const run of runsAlong(world, level, tiles, axis)) out.push({ axis, tiles: run });
  return out;
}

/** İstasyonun düzeyi: yer altı peronu metro tünelindedir. */
export function stationLevel(st: Pick<StationDef, "platform">): TrackLevel {
  return st.platform === "under" ? 1 : 0;
}

/** İstasyonun bütün peronları (araçtan bağımsız). */
export function stationPlatforms(world: World, b: Building, st: StationDef): Platform[] {
  const level = stationLevel(st);
  return connectionRuns(world, b, st.platform, level).map(({ axis, tiles }) => ({
    station: b.id,
    level,
    axis,
    tiles,
    stop: tiles[Math.floor((tiles.length - 1) / 2)],
    meters: tiles.length * TILE_METERS,
  }));
}

/** Peron bu araç için uygun mu: bütün kareleri aracın girebildiği raydan ve tren boyu kadar uzun. */
export function platformFits(world: World, p: Platform, v: RailVehicleDef): boolean {
  const { type } = world.trackLayer(p.level);
  return p.meters + 1e-6 >= trainLengthM(v) && p.tiles.every((i) => vehicleFits(v, type[i]));
}

/** Deponun bağlı olduğu ray kareleri (kendi ailesinden). */
export function depotTiles(world: World, b: Building, depot: DepotDef): number[] {
  const level: TrackLevel = depot.family === "metro" ? 1 : 0;
  const { type } = world.trackLayer(level);
  const out: number[] = [];
  const consider = (i: number) => {
    const t = trackTypeDef(type[i]);
    if (t && t.family === depot.family) out.push(i);
  };
  if (depot.connect === "under") {
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) consider(world.idx(x, z));
  } else {
    for (const t of sideTiles(b, depot.connect).tiles) if (world.inBounds(t.x, t.z)) consider(world.idx(t.x, t.z));
  }
  return out;
}

export function familyLevel(family: TrackFamily): TrackLevel {
  return family === "metro" ? 1 : 0;
}

// ───────────── Ağ ─────────────

export interface ReachedState {
  /** Toplam maliyet (kaynağın başlangıç maliyeti + yol, saniye). */
  cost: number;
  /** Hangi kaynaktan gelindi. */
  source: number;
  /** Kaynaktan hedefe durumlar (ikisi dahil). */
  states: number[];
}

/**
 * Raylı ağın önbellekli yüzü: bağlı bileşenler ve rota arama tamponları. Ray ya da raya bağlı
 * yapı değişince `invalidate()` çağrılır. Bütün sonuçlar dünyanın saf işlevidir (önbellek boşken
 * de doluyken de aynı).
 */
export class RailNetwork {
  /** Ray ağı her değiştiğinde artar. */
  version = 0;
  private comp: [Int32Array | null, Int32Array | null] = [null, null];
  private dist = new Float64Array(0);
  private prev = new Int32Array(0);
  private src = new Int32Array(0);
  private stamp = new Uint32Array(0);
  private done = new Uint32Array(0);
  private epoch = 0;
  readonly heap = new MinHeap(256);

  constructor(private readonly world: World) {}

  invalidate(): void {
    this.version++;
    this.comp = [null, null];
  }

  /** Katmandaki bağlı bileşenler (kare → bileşen; ray yoksa −1). Dönüş açısına bakılmaz. */
  components(level: TrackLevel): Int32Array {
    const hit = this.comp[level];
    if (hit) return hit;
    const world = this.world;
    const { type } = world.trackLayer(level);
    const out = new Int32Array(type.length).fill(-1);
    let next = 0;
    const stack: number[] = [];
    for (let s = 0; s < type.length; s++) {
      if (!type[s] || out[s] >= 0) continue;
      out[s] = next;
      stack.push(s);
      while (stack.length) {
        const i = stack.pop()!;
        for (let d = 0; d < 8; d++) {
          if (!world.trackLinked(level, i, d)) continue;
          const j = neighbour(world, i, d);
          if (j >= 0 && out[j] < 0) {
            out[j] = next;
            stack.push(j);
          }
        }
      }
      next++;
    }
    this.comp[level] = out;
    return out;
  }

  private ensure(n: number): void {
    if (this.dist.length >= n) return;
    this.dist = new Float64Array(n);
    this.prev = new Int32Array(n);
    this.src = new Int32Array(n);
    this.stamp = new Uint32Array(n);
    this.done = new Uint32Array(n);
    this.epoch = 0;
  }

  /**
   * Çok kaynaklı en kısa süre araması (Dijkstra, durum = kare × yön). Kaynakların başlangıç
   * maliyeti vardır (önceki bacakların toplamı). Kenar süresi, serbest hızla (viraj ve ray sınırı)
   * kare geçme süresidir; gerçek süre seçilen yol için `speedProfile` ile hesaplanır.
   * Dönüş: ulaşılan her hedef durum için maliyet, kaynak ve yol.
   */
  search(level: TrackLevel, veh: TrackMover, sources: ReadonlyMap<number, number>, targets: ReadonlySet<number>): Map<number, ReachedState> {
    const world = this.world;
    const N = world.width * world.height * 8;
    this.ensure(N);
    const ep = ++this.epoch;
    const { dist, prev, src, stamp, done } = this;
    const heap = this.heap;
    heap.clear();
    const settle = (s: number, cost: number, p: number, from: number) => {
      if (stamp[s] === ep && cost >= dist[s]) return;
      stamp[s] = ep;
      dist[s] = cost;
      prev[s] = p;
      src[s] = from;
      heap.push(cost, s, s);
    };
    for (const [s, c] of [...sources.entries()].sort((a, b) => a[0] - b[0])) settle(s, c, -1, s);
    const found = new Map<number, ReachedState>();
    let remaining = targets.size;
    const out = { key: 0 };
    while (heap.size && remaining > 0) {
      const s = heap.pop(out);
      if (done[s] === ep || out.key > dist[s]) continue;
      done[s] = ep;
      if (targets.has(s)) {
        const states: number[] = [];
        for (let u = s; u >= 0; u = prev[u]) states.push(u);
        states.reverse();
        found.set(s, { cost: dist[s], source: src[s], states });
        remaining--;
      }
      const i = stateTile(s);
      const h = stateHeading(s);
      for (let e = 0; e < 8; e++) {
        const node = moveLimitKmh(world, level, veh, i, h, e);
        if (node <= 0) continue;
        const j = neighbour(world, i, e);
        const speed = Math.min(node, segmentLimitKmh(world, level, veh, i, j)) * KMH;
        if (speed <= 0) continue;
        settle(railState(j, e), dist[s] + stepMeters(e) / speed, s, src[s]);
      }
    }
    return found;
  }
}

/** Kataloğa göre bir yapının istasyon ve depo tanımları (yoksa null). */
export function stationOf(b: Building): StationDef | null {
  return getBuildingDef(b.defId).station ?? null;
}

export function depotOf(b: Building): DepotDef | null {
  return getBuildingDef(b.defId).depot ?? null;
}

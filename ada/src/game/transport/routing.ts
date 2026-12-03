import { TILE_METERS } from "../catalog/transport";
import { MinHeap } from "../core/heap";
import { TRANSPORT } from "../sim/balance";
import type { AccessPoint } from "./access";
import type { RoadGraph } from "./RoadGraph";

/**
 * Süre modeli: bir ulaşım biçiminin yol grafiği üzerindeki maliyeti (dakika). Rotalama
 * (A*, Dijkstra) yalnızca bu arayüzü bilir; otomobil, yürüme ve otobüs aynı motoru kullanır.
 * Yeni bir yol biçimi (tramvay hattı, kamyon yasağı…) yeni bir süre modeliyle eklenir.
 */
export interface CostModel {
  /** Kesimi `dir` yönünde baştan sona geçme süresi (yön 0: A→B). Infinity: geçilemez. */
  edge(s: number, dir: 0 | 1): number;
  /** Kesim içinde iki zincir konumu arası süre (`dir` yönünde). */
  partial(s: number, dir: 0 | 1, from: number, to: number): number;
  /** Düğümden geçerken bekleme (kavşak). */
  delay(n: number): number;
  /** A* sezgiseli için kare başına en düşük süre. */
  minPerTile: number;
}

/**
 * Otomobil: serbest akış süresi × (varsa) tıkanıklık çarpanı. `factors[2s + dir]` kesim s'nin
 * o yöndeki süre çarpanıdır (1 = serbest akış).
 */
export function carCost(g: RoadGraph, factors?: Float32Array | null): CostModel {
  const f = factors && factors.length >= g.sectionCount * 2 ? factors : null;
  return {
    edge: (s, dir) => g.secTime[s] * (f ? f[2 * s + dir] : 1),
    partial: (s, dir, from, to) => Math.abs(g.cumAt(s, to) - g.cumAt(s, from)) * (f ? f[2 * s + dir] : 1),
    delay: (n) => g.nodeDelay[n],
    minPerTile: g.minMinutesPerTile,
  };
}

/**
 * Hızı sınırlı yol aracı (otobüs): yolun o yöndeki süresi (tıkanıklık dahil) ile aracın kendi
 * en yüksek hızıyla geçiş süresinden uzun olanı.
 */
export function vehicleCost(g: RoadGraph, factors: Float32Array | null, maxKmh: number): CostModel {
  const car = carCost(g, factors);
  const perTile = TILE_METERS / ((maxKmh * 1000) / 60);
  return {
    edge: (s, dir) => Math.max(car.edge(s, dir), (g.chainLength(s) - 1) * perTile),
    partial: (s, dir, from, to) => Math.max(car.partial(s, dir, from, to), Math.abs(to - from) * perTile),
    delay: car.delay,
    minPerTile: Math.max(car.minPerTile, perTile),
  };
}

/** Yürüme: kaldırımlı yollarda sabit hız; otoyola yaya giremez. */
export function walkCost(g: RoadGraph): CostModel {
  const perTile = TILE_METERS / TRANSPORT.walkMetersPerMinute;
  return {
    edge: (s) => (g.secWalk[s] ? (g.chainLength(s) - 1) * perTile : Infinity),
    partial: (s, _dir, from, to) => (g.secWalk[s] ? Math.abs(to - from) * perTile : Infinity),
    delay: (n) => (g.nodeDegree[n] >= 3 ? TRANSPORT.walkJunctionDelay : 0),
    minPerTile: perTile,
  };
}

// ───────────── Hedefe köklü en kısa yol ağacı ─────────────

/**
 * Bir hedef yapıya (kök) giden en kısa yolların ağacı. `time[n]`: n düğümüne varan birinin
 * oradan köke ulaşma süresi (n'deki kavşak beklemesi dahil). `next[n]`: n'den köke giderken
 * girilecek kesim (−1 ulaşılamaz, −2 kök kesimine/köke varıldı). Bir yapıya bütün
 * yapılardan gelen yolculuklar aynı ağaçla bulunur; trafik yükü de ağaç boyunca köke doğru
 * toplanarak dağıtılır.
 */
export interface Tree {
  root: AccessPoint;
  time: Float32Array;
  /** Seçilen yol boyunca köke uzaklık (m). */
  dist: Float32Array;
  next: Int32Array;
  /** Ulaşılan düğümler, süreye göre artan sırada. */
  order: Int32Array;
}

export const TREE_ROOT = -2;
const UNREACHED = -1;

/** Kesim zincirinin son konumu. */
function lastPos(g: RoadGraph, s: number): number {
  return g.chainLength(s) - 1;
}

/** Hedef noktaya (kök) giden en kısa yol ağacı. `limit` dakikadan uzak düğümler ulaşılamaz sayılır. */
export function buildTree(g: RoadGraph, root: AccessPoint, cost: CostModel, limit = Infinity, heap = new MinHeap()): Tree {
  const n = g.nodeCount;
  const time = new Float32Array(n).fill(Infinity);
  const dist = new Float32Array(n);
  const next = new Int32Array(n).fill(UNREACHED);
  const order: number[] = [];
  heap.clear();
  // Süreler Float32 saklanır; yığına da aynı yuvarlanmış değer konur ki "eski kayıt" denetimi
  // (anahtar > süre) yuvarlama yüzünden geçerli düğümleri atlamasın.
  const seed = (node: number, t0: number, meters: number) => {
    const t = Math.fround(t0);
    if (!(t <= limit) || t >= time[node]) return;
    time[node] = t;
    dist[node] = meters;
    next[node] = TREE_ROOT;
    heap.push(t, g.nodeTile[node], node);
  };
  if (root.node >= 0) seed(root.node, 0, 0);
  else {
    const s = root.section;
    const a = g.secA[s];
    const b = g.secB[s];
    seed(a, cost.delay(a) + cost.partial(s, 0, 0, root.pos), root.pos * TILE_METERS);
    seed(b, cost.delay(b) + cost.partial(s, 1, lastPos(g, s), root.pos), (lastPos(g, s) - root.pos) * TILE_METERS);
  }
  const done = new Uint8Array(n);
  const out = { key: 0 };
  while (heap.size) {
    const u = heap.pop(out);
    if (done[u] || out.key > time[u]) continue;
    done[u] = 1;
    order.push(u);
    const tu = time[u];
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) {
      const s = g.adjSec[e];
      const fromU = g.adjDir[e];
      const v = fromU === 0 ? g.secB[s] : g.secA[s];
      if (done[v]) continue;
      // v'den u'ya gidiş: u kesimin A ucuysa B→A (yön 1).
      const travel: 0 | 1 = fromU === 0 ? 1 : 0;
      const w = cost.edge(s, travel);
      if (w === Infinity) continue;
      const cand = Math.fround(tu + w + cost.delay(v));
      if (cand < time[v] && cand <= limit) {
        time[v] = cand;
        dist[v] = dist[u] + g.secLength[s];
        next[v] = s;
        heap.push(cand, g.nodeTile[v], v);
      }
    }
  }
  return { root, time, dist, next, order: Int32Array.from(order) };
}

/** Bir noktadan ağacın köküne süre (ulaşılamazsa Infinity). */
export function timeToRoot(g: RoadGraph, tree: Tree, cost: CostModel, from: AccessPoint): number {
  return bestStart(g, tree, cost, from).time;
}

/** Bir noktadan köke en hızlı yolun süresi ve uzunluğu (m). */
export function reachToRoot(g: RoadGraph, tree: Tree, cost: CostModel, from: AccessPoint): { time: number; meters: number; node: number; dir: 0 | 1 } {
  const st = bestStart(g, tree, cost, from);
  if (!(st.time < Infinity)) return { time: Infinity, meters: 0, node: -1, dir: 0 };
  if (st.node < 0) return { time: st.time, meters: Math.abs(tree.root.pos - from.pos) * TILE_METERS, node: -1, dir: st.dir };
  let meters = tree.dist[st.node];
  if (from.node < 0) meters += (st.dir === 0 ? lastPos(g, from.section) - from.pos : from.pos) * TILE_METERS;
  return { time: st.time, meters, node: st.node, dir: st.dir };
}

/**
 * `bestStart` ile aynı süre, nesne üretmeden (sıcak döngüler için): bir noktadan ağacın
 * köküne en kısa süre (ulaşılamazsa Infinity).
 */
export function startTime(g: RoadGraph, tree: Tree, cost: CostModel, from: AccessPoint): number {
  const root = tree.root;
  if (from.node >= 0) return root.node === from.node ? 0 : tree.time[from.node];
  const s = from.section;
  let best = Infinity;
  if (root.section === s) best = cost.partial(s, root.pos >= from.pos ? 0 : 1, from.pos, root.pos);
  const viaA = cost.partial(s, 1, from.pos, 0) + tree.time[g.secA[s]];
  if (viaA < best) best = viaA;
  const viaB = cost.partial(s, 0, from.pos, lastPos(g, s)) + tree.time[g.secB[s]];
  if (viaB < best) best = viaB;
  return best;
}

export interface Start {
  time: number;
  /** Başlangıçta gidilen düğüm (−1: kök aynı kesimde, doğrudan). */
  node: number;
  /** Başlangıç kesiminde gidilen yön (düğümden başlıyorsa 0). */
  dir: 0 | 1;
}

/** Bir noktadan ağaca girişin en iyi yolu: hangi uç düğüme, hangi yönde (ya da doğrudan köke). */
export function bestStart(g: RoadGraph, tree: Tree, cost: CostModel, from: AccessPoint): Start {
  const root = tree.root;
  if (from.node >= 0) {
    if (root.node === from.node) return { time: 0, node: from.node, dir: 0 };
    return { time: tree.time[from.node], node: from.node, dir: 0 };
  }
  const s = from.section;
  let best: Start = { time: Infinity, node: -1, dir: 0 };
  if (root.section === s) {
    const dir: 0 | 1 = root.pos >= from.pos ? 0 : 1;
    best = { time: cost.partial(s, dir, from.pos, root.pos), node: -1, dir };
  }
  const a = g.secA[s];
  const viaA = cost.partial(s, 1, from.pos, 0) + tree.time[a];
  if (viaA < best.time) best = { time: viaA, node: a, dir: 1 };
  const b = g.secB[s];
  const viaB = cost.partial(s, 0, from.pos, lastPos(g, s)) + tree.time[b];
  if (viaB < best.time) best = { time: viaB, node: b, dir: 0 };
  return best;
}

// ───────────── Rota sonucu ─────────────

/** Bir rotanın kesim parçası: `section` üzerinde `dir` yönünde `from` konumundan `to` konumuna. */
export interface RouteLeg {
  section: number;
  dir: 0 | 1;
  from: number;
  to: number;
}

export type RouteFailure = "noAccessFrom" | "noAccessTo" | "differentNetwork" | "noPath";

export const ROUTE_FAILURE_TEXT: Record<RouteFailure, string> = {
  noAccessFrom: "Başlangıç yapısının yola bağlı bir girişi yok.",
  noAccessTo: "Hedef yapının yola bağlı bir girişi yok.",
  differentNetwork: "İki yapı aynı yol ağında değil: bağlantı yolu ya da köprü gerekiyor.",
  noPath: "Bu ulaşım biçimiyle iki nokta arasında geçilebilir bir yol yok.",
};

export interface RouteResult {
  found: boolean;
  reason: RouteFailure | null;
  from: AccessPoint | null;
  to: AccessPoint | null;
  legs: RouteLeg[];
  /** Geçilen yol kareleri (başlangıç ve hedef girişleri dahil). */
  tiles: number[];
  /** Metre. */
  distance: number;
  /** Bu süre modeliyle süre (dk). */
  time: number;
  /** Serbest akıştaki süre (dk): aynı güzergâh, tıkanıklık yok. */
  freeTime: number;
  /** Geçilen kavşak sayısı (3 ve daha çok kollu). */
  junctions: number;
  /** Tıkanıklığın eklediği süre (dk). */
  delay: number;
}

function failed(reason: RouteFailure, from: AccessPoint | null, to: AccessPoint | null): RouteResult {
  return { found: false, reason, from, to, legs: [], tiles: [], distance: 0, time: Infinity, freeTime: Infinity, junctions: 0, delay: 0 };
}

/** Bacakları kare dizisine ve özet değerlere çevirir. */
export function describeRoute(g: RoadGraph, from: AccessPoint, to: AccessPoint, legs: RouteLeg[], cost: CostModel, free: CostModel): RouteResult {
  const tiles: number[] = [from.tile];
  let distance = 0;
  let time = 0;
  let freeTime = 0;
  let junctions = 0;
  for (let i = 0; i < legs.length; i++) {
    const leg = legs[i];
    const chain = g.tilesOf(leg.section);
    // Kavşak beklemesi: bacağın başladığı düğümde (yolculuk bir düğümde başlıyorsa orada da;
    // hedef düğümde bekleme yoktur). Ağaç ve A* süreleriyle aynı kural.
    const startNode = g.nodeAt[chain[leg.from]];
    if (startNode >= 0 && (i > 0 || from.node >= 0)) {
      time += cost.delay(startNode);
      freeTime += free.delay(startNode);
      if (i > 0 && g.nodeDegree[startNode] >= 3) junctions++;
    }
    const step = leg.to >= leg.from ? 1 : -1;
    for (let k = leg.from + step; step > 0 ? k <= leg.to : k >= leg.to; k += step) tiles.push(chain[k]);
    distance += Math.abs(leg.to - leg.from) * TILE_METERS;
    time += cost.partial(leg.section, leg.dir, leg.from, leg.to);
    freeTime += free.partial(leg.section, leg.dir, leg.from, leg.to);
  }
  return { found: true, reason: null, from, to, legs, tiles, distance, time, freeTime, junctions, delay: Math.max(0, time - freeTime) };
}

/** Ağaçtan bir başlangıç noktasının köke giden bacakları. */
export function legsToRoot(g: RoadGraph, tree: Tree, cost: CostModel, from: AccessPoint): RouteLeg[] | null {
  const start = bestStart(g, tree, cost, from);
  if (!(start.time < Infinity)) return null;
  const root = tree.root;
  const legs: RouteLeg[] = [];
  if (start.node < 0) {
    if (from.pos !== root.pos) legs.push({ section: from.section, dir: start.dir, from: from.pos, to: root.pos });
    return legs;
  }
  if (from.node < 0) legs.push({ section: from.section, dir: start.dir, from: from.pos, to: start.dir === 0 ? lastPos(g, from.section) : 0 });
  let u = start.node;
  let guard = g.nodeCount + 2;
  while (tree.next[u] >= 0 && guard-- > 0) {
    const s = tree.next[u];
    const dir: 0 | 1 = g.secA[s] === u ? 0 : 1;
    legs.push({ section: s, dir, from: dir === 0 ? 0 : lastPos(g, s), to: dir === 0 ? lastPos(g, s) : 0 });
    u = dir === 0 ? g.secB[s] : g.secA[s];
  }
  if (tree.next[u] !== TREE_ROOT) return null;
  if (root.node < 0) {
    const s = root.section;
    const viaA = g.secA[s] === u;
    const viaB = g.secB[s] === u;
    // Halka kesimde iki uç aynı düğümse kısa olan taraf seçilir.
    let dir: 0 | 1 = viaA ? 0 : 1;
    if (viaA && viaB) dir = cost.partial(s, 0, 0, root.pos) <= cost.partial(s, 1, lastPos(g, s), root.pos) ? 0 : 1;
    legs.push({ section: s, dir, from: dir === 0 ? 0 : lastPos(g, s), to: root.pos });
  }
  return legs;
}

// ───────────── A* (iki nokta arası) ─────────────

export interface RouteOptions {
  /** Serbest akış modeli (gecikme hesabı için); verilmezse süre modeliyle aynı. */
  free?: CostModel;
  /** Yeniden kullanılacak yığın (sık sorgularda bellek ayırmamak için). */
  heap?: MinHeap;
}

/**
 * İki giriş noktası arası en hızlı rota (A*). Sezgisel: hedefe kuş uçuşu kare uzaklığı ×
 * kare başına en düşük süre; hiçbir zaman gerçek süreyi aşmaz ve tutarlıdır, bu yüzden bulunan
 * rota en kısadır. Kavşak beklemeleri yalnızca ekler.
 */
export function findRoute(g: RoadGraph, from: AccessPoint | null, to: AccessPoint | null, cost: CostModel, opts: RouteOptions = {}): RouteResult {
  if (!from) return failed("noAccessFrom", from, to);
  if (!to) return failed("noAccessTo", from, to);
  if (from.comp !== to.comp) return failed("differentNetwork", from, to);
  const free = opts.free ?? cost;
  if (from.tile === to.tile) return describeRoute(g, from, to, [], cost, free);
  const W = g.width;
  const tx = (to.tile % W) + 0.5;
  const tz = Math.floor(to.tile / W) + 0.5;
  const h = (node: number) => {
    const t = g.nodeTile[node];
    const dx = (t % W) + 0.5 - tx;
    const dz = Math.floor(t / W) + 0.5 - tz;
    return Math.sqrt(dx * dx + dz * dz) * cost.minPerTile;
  };
  const n = g.nodeCount;
  const G = new Float64Array(n).fill(Infinity);
  const prevSec = new Int32Array(n).fill(-1);
  const startDir = new Int8Array(n).fill(-1);
  const heap = opts.heap ?? new MinHeap();
  heap.clear();
  let best = Infinity;
  let bestEnd = -2; // −1: doğrudan (aynı kesim), ≥0: son düğüm
  let bestDir: 0 | 1 = 0;
  const open = (node: number, g0: number, sd: number) => {
    if (g0 < G[node]) {
      G[node] = g0;
      startDir[node] = sd;
      prevSec[node] = -1;
      heap.push(g0 + h(node), g.nodeTile[node], node);
    }
  };
  if (from.node >= 0) open(from.node, 0, 2);
  else {
    const s = from.section;
    if (to.section === s) {
      const dir: 0 | 1 = to.pos >= from.pos ? 0 : 1;
      best = cost.partial(s, dir, from.pos, to.pos);
      bestEnd = -1;
      bestDir = dir;
    }
    open(g.secA[s], cost.partial(s, 1, from.pos, 0), 1);
    open(g.secB[s], cost.partial(s, 0, from.pos, lastPos(g, s)), 0);
  }
  const done = new Uint8Array(n);
  const out = { key: 0 };
  while (heap.size) {
    if (heap.peekKey() >= best) break;
    const u = heap.pop(out);
    if (done[u]) continue;
    done[u] = 1;
    const gu = G[u];
    // Hedefe varış
    if (to.node === u) {
      if (gu < best) {
        best = gu;
        bestEnd = u;
      }
      continue;
    }
    const passing = gu + cost.delay(u);
    if (to.node < 0) {
      const s = to.section;
      if (g.secA[s] === u) {
        const c = passing + cost.partial(s, 0, 0, to.pos);
        if (c < best) {
          best = c;
          bestEnd = u;
          bestDir = 0;
        }
      }
      if (g.secB[s] === u) {
        const c = passing + cost.partial(s, 1, lastPos(g, s), to.pos);
        if (c < best) {
          best = c;
          bestEnd = u;
          bestDir = 1;
        }
      }
    }
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) {
      const s = g.adjSec[e];
      const dir = g.adjDir[e] as 0 | 1;
      const v = dir === 0 ? g.secB[s] : g.secA[s];
      if (done[v]) continue;
      const w = cost.edge(s, dir);
      if (w === Infinity) continue;
      const cand = passing + w;
      if (cand < G[v]) {
        G[v] = cand;
        prevSec[v] = s;
        startDir[v] = -1;
        heap.push(cand + h(v), g.nodeTile[v], v);
      }
    }
  }
  if (!(best < Infinity)) return failed("noPath", from, to);
  // Geri izleme
  const legs: RouteLeg[] = [];
  if (bestEnd === -1) {
    legs.push({ section: from.section, dir: bestDir, from: from.pos, to: to.pos });
    return describeRoute(g, from, to, legs, cost, free);
  }
  if (to.node < 0) legs.push({ section: to.section, dir: bestDir, from: bestDir === 0 ? 0 : lastPos(g, to.section), to: to.pos });
  let v = bestEnd;
  let guard = n + 2;
  while (prevSec[v] >= 0 && guard-- > 0) {
    const s = prevSec[v];
    // v'ye s üzerinden varıldı: v B ucuysa A→B (yön 0).
    const dir: 0 | 1 = g.secB[s] === v && g.secA[s] !== v ? 0 : g.secA[s] === v && g.secB[s] !== v ? 1 : 0;
    legs.push({ section: s, dir, from: dir === 0 ? 0 : lastPos(g, s), to: dir === 0 ? lastPos(g, s) : 0 });
    v = dir === 0 ? g.secA[s] : g.secB[s];
  }
  if (from.node < 0) {
    const sd = startDir[v] as 0 | 1;
    legs.push({ section: from.section, dir: sd, from: from.pos, to: sd === 0 ? lastPos(g, from.section) : 0 });
  }
  legs.reverse();
  return describeRoute(g, from, to, legs, cost, free);
}

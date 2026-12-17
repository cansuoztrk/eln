import { LINE_VEHICLES } from "../catalog/transport";
import { MODE_CHOICE } from "../sim/balance";
import { MinHeap } from "../core/heap";
import type { Building, World } from "../world/world";
import { chooseAccess, type AccessPoint } from "./access";
import { resolveAirports, type AirportComplex } from "./airports";
import { RailNetwork } from "./RailNetwork";
import { RoadGraph } from "./RoadGraph";
import type { Timings } from "../core/timings";
import { buildTree, carCost, findRoute, vehicleCost, walkCost, type CostModel, type RouteResult, type Tree } from "./routing";

/** Ağaç önbelleğinin bellek sınırı (bayt): düğüm başına 12 bayt (süre, sonraki kesim, sıra). */
const TREE_CACHE_BYTES = 24_000_000;

/** `nearest` aramasında bir hedefin ziyareti: "stop" aramayı bitirir. */
export type VisitResult = "stop" | "continue";

/**
 * Yol ağının simülasyondaki yüzü: grafiği (yol değişince tembelce yeniden kurulur), yapıların
 * giriş noktalarını, hedefe köklü rota ağaçlarını ve rotalama çarpanlarını tutar. Bütün
 * önbellekler saf işlevlerin sonuçlarıdır (grafik + çarpanlar + kök): önbellek boşken de dolu
 * iken de sonuç aynıdır; kayıttan yüklenen oyun bu yüzden kesintisiz oyunla aynı ilerler.
 */
export class TransportNetwork {
  private graphCache: RoadGraph | null = null;
  /** Grafik her yeniden kurulduğunda artar (bağımlı önbellekler buna bakar). */
  version = 0;
  private readonly accessCache = new Map<number, AccessPoint | null>();
  private indexCache: { atNode: number[][]; atSection: number[][] } | null = null;
  /** İsteğe bağlı süre ölçümü (yalnızca ölçüm koşuları). */
  timings: Timings | null = null;
  private readonly carTrees = new Map<number, Tree>();
  private readonly walkTrees = new Map<number, Tree>();
  private routing: Float32Array | null = null;
  /** Kalıcı rotalama çarpanları: (kesim anahtarı × 2 + yön) → çarpan (1 olanlar tutulmaz). */
  private readonly routingByKey = new Map<number, number>();
  private carModel: CostModel | null = null;
  private freeModel: CostModel | null = null;
  private walkModel: CostModel | null = null;
  private busModel: CostModel | null = null;
  readonly heap = new MinHeap(256);
  /**
   * Otomobil ağaçları her boşaltıldığında (yol ya da rotalama çarpanı değişti) artar; ağaçtan
   * türetilen önbellekler (trafik yükleme ağırlıkları) buna bakar.
   */
  treeEpoch = 0;

  /** Raylı ağ (Aşama 4): ray katmanları üzerinde yönlü rota, peron ve depo. */
  readonly rail: RailNetwork;
  /** Havalimanı kompleksleri (yapılar ya da ray ağı değişince yeniden çözülür). */
  private airCache: { railVersion: number; list: AirportComplex[] } | null = null;

  constructor(private readonly world: World) {
    this.rail = new RailNetwork(world);
  }

  get graph(): RoadGraph {
    if (!this.graphCache) this.rebuild();
    return this.graphCache!;
  }

  private rebuild(): void {
    const g = new RoadGraph(this.world);
    this.graphCache = g;
    this.version++;
    this.routing = new Float32Array(g.sectionCount * 2).fill(1);
    for (let s = 0; s < g.sectionCount; s++) {
      for (let dir = 0; dir < 2; dir++) {
        const f = this.routingByKey.get(g.secKey[s] * 2 + dir);
        if (f !== undefined) this.routing[2 * s + dir] = f;
      }
    }
    this.carModel = carCost(g, this.routing);
    this.freeModel = carCost(g, null);
    this.walkModel = walkCost(g);
    this.busModel = vehicleCost(g, this.routing, LINE_VEHICLES.bus.speedKmh);
  }

  /** Yol ya da köprü değişti. */
  onRoadsChanged(): void {
    this.graphCache = null;
    this.accessCache.clear();
    this.indexCache = null;
    this.carTrees.clear();
    this.treeEpoch++;
    this.walkTrees.clear();
  }

  /** Yapı kuruldu, yıkıldı ya da taşındı: giriş dizini yeniden kurulur (grafik aynı kalır). */
  onBuildingsChanged(removed?: number): void {
    if (removed !== undefined) this.accessCache.delete(removed);
    this.indexCache = null;
    this.airCache = null;
  }

  /** Havalimanı kompleksleri (kimlik sırasıyla; dünyanın saf işlevi, önbellekli). */
  airports(): readonly AirportComplex[] {
    if (this.airCache && this.airCache.railVersion === this.rail.version) return this.airCache.list;
    const list = resolveAirports(this.world, this.rail);
    this.airCache = { railVersion: this.rail.version, list };
    return list;
  }

  // ───────────── Süre modelleri ─────────────

  /** Otomobil: dünün tıkanıklığına göre rotalama çarpanlarıyla. */
  get car(): CostModel {
    void this.graph;
    return this.carModel!;
  }

  /** Otomobil, serbest akış (hizmet erişimi ve gecikme hesabı). */
  get free(): CostModel {
    void this.graph;
    return this.freeModel!;
  }

  get walk(): CostModel {
    void this.graph;
    return this.walkModel!;
  }

  /** Otobüs: otomobil süresi (tıkanıklık dahil), otobüsün en yüksek hızıyla sınırlı. */
  get bus(): CostModel {
    void this.graph;
    return this.busModel!;
  }

  /** Rotalama çarpanları (kesim × 2 + yön). */
  routingFactors(): Float32Array {
    void this.graph;
    return this.routing!;
  }

  /**
   * Yeni rotalama çarpanları (trafik sisteminden, günde en çok bir kez). Ağaçlar yeniden
   * kurulur. Çarpanlar kesim anahtarıyla saklanır: yol değişse de değişmeyen kesimler korunur.
   */
  setRoutingFactors(factors: Float32Array): void {
    const g = this.graph;
    const r = this.routing!;
    this.routingByKey.clear();
    for (let s = 0; s < g.sectionCount; s++) {
      for (let dir = 0; dir < 2; dir++) {
        const f = factors[2 * s + dir];
        r[2 * s + dir] = f;
        if (f !== 1) this.routingByKey.set(g.secKey[s] * 2 + dir, f);
      }
    }
    this.carTrees.clear();
    this.treeEpoch++;
  }

  /** Kayıt için: [anahtar × 2 + yön, çarpan] (anahtara göre sıralı). */
  routingState(): [number, number][] {
    return [...this.routingByKey.entries()].sort((a, b) => a[0] - b[0]);
  }

  /** Kayıttan: grafiği bozmadan çarpanları yükler. */
  loadRoutingState(rows: readonly [number, number][]): void {
    this.routingByKey.clear();
    for (const [k, f] of rows) if (Number.isFinite(k) && Number.isFinite(f) && f >= 1 && f !== 1) this.routingByKey.set(k, f);
    this.graphCache = null;
    this.carTrees.clear();
    this.treeEpoch++;
  }

  // ───────────── Girişler ─────────────

  /** Yapının yol ağına giriş noktası (yoksa null). */
  access(b: Building): AccessPoint | null {
    const g = this.graph;
    let hit = this.accessCache.get(b.id);
    if (hit === undefined) {
      hit = chooseAccess(this.world, g, b);
      this.accessCache.set(b.id, hit);
    }
    return hit;
  }

  accessOf(id: number): AccessPoint | null {
    const b = this.world.buildings.get(id);
    return b ? this.access(b) : null;
  }

  /** Düğüme ya da kesime bağlanan yapılar (kimlik sırasıyla). */
  private index(): { atNode: number[][]; atSection: number[][] } {
    const g = this.graph;
    if (this.indexCache) return this.indexCache;
    const atNode: number[][] = Array.from({ length: g.nodeCount }, () => []);
    const atSection: number[][] = Array.from({ length: g.sectionCount }, () => []);
    const ids = [...this.world.buildings.keys()].sort((a, b) => a - b);
    for (const id of ids) {
      const p = this.access(this.world.buildings.get(id)!);
      if (!p) continue;
      if (p.node >= 0) atNode[p.node].push(id);
      else atSection[p.section].push(id);
    }
    this.indexCache = { atNode, atSection };
    return this.indexCache;
  }

  /** Bir kesimin iç karelerine bağlanan yapılar. */
  buildingsOnSection(s: number): readonly number[] {
    return this.index().atSection[s] ?? [];
  }

  buildingsAtNode(n: number): readonly number[] {
    return this.index().atNode[n] ?? [];
  }

  // ───────────── Ağaçlar ─────────────

  private maxTrees(): number {
    return Math.max(64, Math.floor(TREE_CACHE_BYTES / (12 * Math.max(1, this.graph.nodeCount))));
  }

  private remember(cache: Map<number, Tree>, key: number, tree: Tree): Tree {
    cache.set(key, tree);
    if (cache.size > this.maxTrees()) cache.delete(cache.keys().next().value!);
    return tree;
  }

  /** Bir giriş noktasına otomobille (rotalama çarpanlarıyla) en kısa yollar ağacı. */
  carTree(root: AccessPoint): Tree {
    const hit = this.carTrees.get(root.tile);
    if (hit) return hit;
    this.timings?.start("rota ağaçları");
    const tree = buildTree(this.graph, root, this.car, Infinity, this.heap);
    this.timings?.stop();
    return this.remember(this.carTrees, root.tile, tree);
  }

  /** Bir giriş noktasına yürüme ağacı (en uzun yürüme süresiyle sınırlı). */
  walkTree(root: AccessPoint): Tree {
    const hit = this.walkTrees.get(root.tile);
    if (hit) return hit;
    this.timings?.start("rota ağaçları");
    const tree = buildTree(this.graph, root, this.walk, MODE_CHOICE.maxWalkMinutes, this.heap);
    this.timings?.stop();
    return this.remember(this.walkTrees, root.tile, tree);
  }

  // ───────────── Sorgular ─────────────

  /** İki yapı arası rota (oyuncuya gösterilen; A*). */
  route(from: Building, to: Building, mode: "car" | "walk" = "car"): RouteResult {
    const cost = mode === "car" ? this.car : this.walk;
    return findRoute(this.graph, this.access(from), this.access(to), cost, { free: mode === "car" ? this.free : cost, heap: this.heap });
  }

  /** İki giriş noktası arası rota. */
  routePoints(from: AccessPoint | null, to: AccessPoint | null, cost: CostModel, free?: CostModel): RouteResult {
    return findRoute(this.graph, from, to, cost, { free: free ?? cost, heap: this.heap });
  }

  /**
   * Bir noktadan başlayıp yapılara süre sırasıyla ulaşan arama (ileri yönlü Dijkstra).
   * `isTarget` kabul ettiği her yapı için `visit(kimlik, süre)` çağrılır; "stop" dönünce ya da
   * `limit` aşılınca biter. Aynı süredeki hedefler giriş karesi ve kimlik sırasıyla gelir.
   * Dönüş: arama bütün bileşeni tükettiyse (sınıra takılmadan) true.
   */
  nearest(from: AccessPoint, cost: CostModel, limit: number, isTarget: (id: number) => boolean, visit: (id: number, time: number) => VisitResult): boolean {
    const g = this.graph;
    const idx = this.index();
    const heap = this.heap;
    heap.clear();
    const n = g.nodeCount;
    const G = new Float64Array(n).fill(Infinity);
    const done = new Uint8Array(n);
    const seen = new Set<number>();
    const TARGET = 0x40000000;
    const targetIds: number[] = [];
    const targetTimes: number[] = [];
    let limited = false;
    const pushTarget = (id: number, t: number) => {
      if (seen.has(id) || !isTarget(id)) return;
      if (!(t <= limit)) {
        limited = true;
        return;
      }
      const p = this.accessOf(id)!;
      targetIds.push(id);
      targetTimes.push(t);
      heap.push(t, p.tile * 4294967296 + id, TARGET + targetIds.length - 1);
    };
    const pushNode = (v: number, t: number) => {
      if (!(t <= limit)) {
        limited = true;
        return;
      }
      if (t < G[v]) {
        G[v] = t;
        heap.push(t, g.nodeTile[v] * 4294967296, v);
      }
    };
    const last = (s: number) => g.chainLength(s) - 1;
    if (from.node >= 0) pushNode(from.node, 0);
    else {
      const s = from.section;
      for (const id of idx.atSection[s]) {
        const p = this.accessOf(id)!;
        pushTarget(id, cost.partial(s, p.pos >= from.pos ? 0 : 1, from.pos, p.pos));
      }
      pushNode(g.secA[s], cost.partial(s, 1, from.pos, 0));
      pushNode(g.secB[s], cost.partial(s, 0, from.pos, last(s)));
    }
    const out = { key: 0 };
    while (heap.size) {
      const v = heap.pop(out);
      if (v >= TARGET) {
        const k = v - TARGET;
        const id = targetIds[k];
        if (seen.has(id)) continue;
        seen.add(id);
        if (visit(id, targetTimes[k]) === "stop") return false;
        continue;
      }
      if (done[v] || out.key > G[v]) continue;
      done[v] = 1;
      const tu = G[v];
      for (const id of idx.atNode[v]) pushTarget(id, tu);
      const passing = tu + cost.delay(v);
      for (let e = g.adjStart[v]; e < g.adjStart[v + 1]; e++) {
        const s = g.adjSec[e];
        const dir = g.adjDir[e] as 0 | 1;
        const startPos = dir === 0 ? 0 : last(s);
        for (const id of idx.atSection[s]) {
          const p = this.accessOf(id)!;
          const w = cost.partial(s, dir, startPos, p.pos);
          if (w < Infinity) pushTarget(id, passing + w);
        }
        const w = cost.edge(s, dir);
        if (w === Infinity) continue;
        const u = dir === 0 ? g.secB[s] : g.secA[s];
        if (!done[u]) pushNode(u, passing + w);
      }
    }
    return !limited;
  }
}

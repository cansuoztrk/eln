import { TILE_METERS } from "../catalog/transport";
import { TRANSIT, TRANSPORT } from "../sim/balance";
import type { Building } from "../world/world";
import { pointAt, type AccessPoint } from "./access";
import { buildTree, reachToRoot, type CostModel, type Tree } from "./routing";
import type { TransportNetwork } from "./TransportNetwork";

/**
 * Ortak erişilebilirlik API'si. Hizmetler (hastane, okul, itfaiye…), duraklar ve iş
 * eşleştirmesi "kim kime ne kadar sürede ulaşıyor" sorusunu buradan sorar. Girdiler: yol
 * ağı üzerindeki süre (dk) ve uzunluk (m), bir süre sınırı ve süre modeli (otomobil, serbest
 * akış, yürüme). Kapasite ve personel bu sonucun üstüne hizmet sisteminde eklenir. Kuş uçuşu
 * mesafe hiçbir yerde kullanılmaz; yolu olmayan yapı hiçbir yere ulaşamaz.
 */
export interface ReachEntry {
  id: number;
  /** Dakika. */
  time: number;
  /** Yol boyunca metre. */
  meters: number;
}

/** Hizmet yarıçapını (kare) yol üzerinden bir süre sınırına (dk) çevirir. */
export function serviceLimitMinutes(radius: number): number {
  return (radius * TILE_METERS * TRANSPORT.serviceDetour) / TRANSPORT.serviceReferenceMetersPerMinute;
}

/** Durağın yürüme alanı yarıçapını (kare) yürüyerek bir süre sınırına (dk) çevirir. */
export function stopWalkMinutes(radius: number): number {
  return (radius * TILE_METERS * TRANSIT.stopWalkDetour) / TRANSPORT.walkMetersPerMinute;
}

/** Süreye göre erişim ağırlığı: sınırın belli bir oranına kadar tam, sınırda yarıya iner, sonrası 0. */
export function accessWeight(time: number, limit: number): number {
  if (!(time <= limit)) return 0;
  const full = TRANSPORT.serviceFullShare * limit;
  if (time <= full) return 1;
  const k = (time - full) / Math.max(1e-9, limit - full);
  return 1 - (1 - TRANSPORT.serviceEdgeWeight) * k;
}

/**
 * Bir noktadan (ya da noktaya; yol iki yönlüdür ve serbest akış süreleri simetriktir) `limit`
 * dakika içinde ulaşılan yapılar, kimlik sırasıyla. `accept` hangi yapıların sayılacağını seçer.
 * Ağaç da döner: harita katmanı yol karelerini boyamak için kullanır.
 */
export function reachFrom(net: TransportNetwork, root: AccessPoint, cost: CostModel, limit: number, accept: (id: number) => boolean): { entries: ReachEntry[]; tree: Tree } {
  const g = net.graph;
  const tree = buildTree(g, root, cost, limit, net.heap);
  const found = new Map<number, ReachEntry>();
  const consider = (id: number) => {
    if (found.has(id) || !accept(id)) return;
    const p = net.accessOf(id);
    if (!p) return;
    const r = reachToRoot(g, tree, cost, p);
    if (r.time <= limit) found.set(id, { id, time: r.time, meters: r.meters });
  };
  const seen = new Set<number>();
  const scan = (s: number) => {
    if (seen.has(s)) return;
    seen.add(s);
    for (const id of net.buildingsOnSection(s)) consider(id);
  };
  if (root.section >= 0) scan(root.section);
  for (let k = 0; k < tree.order.length; k++) {
    const u = tree.order[k];
    for (const id of net.buildingsAtNode(u)) consider(id);
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) scan(g.adjSec[e]);
  }
  const entries = [...found.values()].sort((a, b) => a.id - b.id);
  return { entries, tree };
}

/** Bir yapıdan ulaşılanlar (yapının yol girişi yoksa boş). */
export function reachFromBuilding(net: TransportNetwork, b: Building, cost: CostModel, limit: number, accept: (id: number) => boolean): ReachEntry[] {
  const root = net.access(b);
  return root ? reachFrom(net, root, cost, limit, accept).entries : [];
}

/** Ağaçta `limit` içindeki yol kareleri ve süreleri (harita katmanları için). */
export function roadTilesWithin(net: TransportNetwork, tree: Tree, cost: CostModel, limit: number, visit: (tile: number, time: number) => void): void {
  const g = net.graph;
  const seen = new Set<number>();
  const visitSection = (s: number) => {
    if (seen.has(s)) return;
    seen.add(s);
    const tiles = g.tilesOf(s);
    for (let k = 1; k < tiles.length - 1; k++) {
      const p = pointAt(g, tiles[k]);
      if (!p) continue;
      const t = reachToRoot(g, tree, cost, p).time;
      if (t <= limit) visit(tiles[k], t);
    }
  };
  if (tree.root.section >= 0) visitSection(tree.root.section);
  for (let k = 0; k < tree.order.length; k++) {
    const u = tree.order[k];
    visit(g.nodeTile[u], tree.time[u]);
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) visitSection(g.adjSec[e]);
  }
}

/**
 * Çok kaynaklı süre alanı: her düğümden verilen noktaların en yakınına yol üzerinden süre (dk),
 * `buildTree` ile aynı kuralla (düğümden kaynağa doğru gidiş). "En yakın hastaneye/iş yerine
 * kaç dakika" sorusunun haritadaki karşılığıdır; tek tek ağaç kurmadan bütün kaynaklar birlikte
 * genişletilir.
 * Yalnızca harita katmanları ve paneller kullanır (simülasyon kendi ağaçlarını kullanır).
 */
export interface NearestField {
  /** Düğümden en yakın kaynağa süre (ulaşılamazsa Infinity). */
  time: Float32Array;
  /** Kesim → o kesimin iç karelerindeki kaynak noktaları (aynı kesimde doğrudan geçiş için). */
  onSection: Map<number, AccessPoint[]>;
}

export function nearestField(net: TransportNetwork, sources: readonly AccessPoint[], cost: CostModel, limit = Infinity): NearestField {
  const g = net.graph;
  const n = g.nodeCount;
  const time = new Float32Array(n).fill(Infinity);
  const onSection = new Map<number, AccessPoint[]>();
  const heap = net.heap;
  heap.clear();
  const seed = (node: number, t0: number) => {
    const t = Math.fround(t0);
    if (!(t <= limit) || t >= time[node]) return;
    time[node] = t;
    heap.push(t, g.nodeTile[node], node);
  };
  for (const p of sources) {
    if (p.node >= 0) {
      seed(p.node, 0);
      continue;
    }
    const s = p.section;
    let list = onSection.get(s);
    if (!list) onSection.set(s, (list = []));
    list.push(p);
    const last = g.chainLength(s) - 1;
    // `buildTree` ile aynı yön: düğümden kaynağa doğru gidiş.
    seed(g.secA[s], cost.delay(g.secA[s]) + cost.partial(s, 0, 0, p.pos));
    seed(g.secB[s], cost.delay(g.secB[s]) + cost.partial(s, 1, last, p.pos));
  }
  const done = new Uint8Array(n);
  const out = { key: 0 };
  while (heap.size) {
    const u = heap.pop(out);
    if (done[u] || out.key > time[u]) continue;
    done[u] = 1;
    const tu = time[u];
    for (let e = g.adjStart[u]; e < g.adjStart[u + 1]; e++) {
      const s = g.adjSec[e];
      const fromU = g.adjDir[e];
      const v = fromU === 0 ? g.secB[s] : g.secA[s];
      if (done[v]) continue;
      const w = cost.edge(s, fromU === 0 ? 1 : 0);
      if (w === Infinity) continue;
      const cand = Math.fround(tu + w + cost.delay(v));
      if (cand < time[v] && cand <= limit) {
        time[v] = cand;
        heap.push(cand, g.nodeTile[v], v);
      }
    }
  }
  return { time, onSection };
}

/** Bir noktanın süre alanındaki değeri: en yakın kaynağa süre (dk). */
export function fieldTime(net: TransportNetwork, f: NearestField, cost: CostModel, p: AccessPoint): number {
  const g = net.graph;
  if (p.node >= 0) return f.time[p.node];
  const s = p.section;
  const last = g.chainLength(s) - 1;
  let best = Math.min(cost.partial(s, 1, p.pos, 0) + f.time[g.secA[s]], cost.partial(s, 0, p.pos, last) + f.time[g.secB[s]]);
  const here = f.onSection.get(s);
  if (here) for (const q of here) best = Math.min(best, cost.partial(s, q.pos >= p.pos ? 0 : 1, p.pos, q.pos));
  return best;
}

import { TILE_METERS } from "../catalog/transport";
import { TRANSPORT } from "../sim/balance";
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

import { isEntranceRoad, perimeterTiles } from "../rules/placement";
import type { World } from "../world/world";
import type { AccessPoint } from "./access";
import { pointAt } from "./access";
import type { RoadGraph } from "./RoadGraph";

/**
 * Yol kaldırmanın ağın şekli üzerindeki etkisi (önizleme ve bildirim için).
 *
 * Kaldırılacak kareler çıkarılınca bugünkü bir yol bileşeni parçalara ayrılıyorsa, o bileşenin
 * en çok kareli parçası "kalan ağ" sayılır (eşitlikte en küçük numaralı kareyi içeren).
 * Girişi o bileşene bağlı olup çevresindeki giriş verebilen yol karelerinden hiçbiri kalan
 * parçaya değmeyen yapılar "kopan" yapılardır. Sonuç yalnızca yol ağının şeklinden çıkar:
 * yolculuk, hat ya da iş durumu hakkında bir tahmin değildir (onlar kaldırmadan sonra
 * simülasyonda gerçekten hesaplanır).
 */
export function removalCuts(world: World, graph: RoadGraph, removed: readonly number[], accessOf: (id: number) => AccessPoint | null): number[] {
  const W = world.width;
  const N = W * world.height;
  const gone = new Uint8Array(N);
  const affected = new Set<number>();
  for (const t of removed) {
    if (t < 0 || t >= N || !world.road[t]) continue;
    gone[t] = 1;
    const p = pointAt(graph, t);
    if (p) affected.add(p.comp);
  }
  if (!affected.size) return [];

  // Kalan her parça kaldırılan bir kareye bitişiktir (yoksa zaten ayrı bir bileşen olurdu):
  // parçalar kaldırılan karelerin komşularından başlayarak boyanır.
  const off = [-W, 1, W, -1];
  const mask = graph.mask;
  const label = new Int32Array(N).fill(-1);
  const pieceTiles: number[] = [];
  const pieceMin: number[] = [];
  const pieceComp: number[] = [];
  const stack: number[] = [];
  for (const t of removed) {
    if (!gone[t]) continue;
    for (let d = 0; d < 4; d++) {
      if (!(mask[t] & (1 << d))) continue;
      const seed = t + off[d];
      if (gone[seed] || label[seed] >= 0) continue;
      const id = pieceTiles.length;
      let count = 0;
      let min = seed;
      label[seed] = id;
      stack.push(seed);
      while (stack.length) {
        const u = stack.pop()!;
        count++;
        if (u < min) min = u;
        for (let e = 0; e < 4; e++) {
          if (!(mask[u] & (1 << e))) continue;
          const v = u + off[e];
          if (gone[v] || label[v] >= 0) continue;
          label[v] = id;
          stack.push(v);
        }
      }
      pieceTiles.push(count);
      pieceMin.push(min);
      pieceComp.push(pointAt(graph, seed)?.comp ?? -1);
    }
  }

  // Bileşen başına kalan parça.
  const kept = new Map<number, number>();
  for (let i = 0; i < pieceTiles.length; i++) {
    const c = pieceComp[i];
    const k = kept.get(c);
    if (k === undefined || pieceTiles[i] > pieceTiles[k] || (pieceTiles[i] === pieceTiles[k] && pieceMin[i] < pieceMin[k])) kept.set(c, i);
  }

  const cut: number[] = [];
  const ids = [...world.buildings.keys()].sort((a, b) => a - b);
  for (const id of ids) {
    const ap = accessOf(id);
    if (!ap || !affected.has(ap.comp)) continue;
    const keep = kept.get(ap.comp);
    const b = world.buildings.get(id)!;
    let linked = false;
    if (keep !== undefined) {
      for (const t of perimeterTiles(b.x, b.z, b.w, b.d)) {
        if (!isEntranceRoad(world, t.x, t.z)) continue;
        const tile = t.z * W + t.x;
        if (!gone[tile] && label[tile] === keep) {
          linked = true;
          break;
        }
      }
    }
    if (!linked) cut.push(id);
  }
  return cut;
}

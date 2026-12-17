import { frontTiles, isEntranceRoad, perimeterTiles } from "../rules/placement";
import type { Building, World } from "../world/world";
import type { RoadGraph } from "./RoadGraph";

/**
 * Bir yapının yol ağına giriş noktası. Yapının çevresindeki (köşesiz) giriş verebilen yol
 * karelerinden biridir: otoyol ve köprü giriş vermez. Rotalar yapıdan yapıya bu noktalar
 * arasında hesaplanır; yapının içinden ya da yolsuz araziden geçen hiçbir yolculuk yoktur.
 */
export interface AccessPoint {
  /** Giriş karesi. */
  tile: number;
  /** Giriş karesi bir düğümse düğüm numarası, değilse −1. */
  node: number;
  /** Giriş karesi bir kesimin iç karesiyse kesim numarası, değilse −1. */
  section: number;
  /** Kesim zincirindeki sıra (düğümde 0). */
  pos: number;
  /** Bağlı olduğu yol bileşeni. */
  comp: number;
}

/**
 * Giriş noktası seçimi (belirlenimci): önce en büyük yol ağına bağlanan kare, sonra ön
 * cephedeki kareler, sonra ön cephenin ortasına en yakın olan, en sonda kare numarası.
 * Böylece köşedeki bir yapı, ön cephesindeki kopuk bir yol parçası yerine ana ağa bağlanır.
 */
export function chooseAccess(world: World, graph: RoadGraph, b: Building): AccessPoint | null {
  const W = world.width;
  const front = new Set(frontTiles(b.x, b.z, b.w, b.d, b.rot).map((t) => t.z * W + t.x));
  const fc = frontCenter(b);
  let best: AccessPoint | null = null;
  let bestScore: [number, number, number, number] | null = null;
  for (const t of perimeterTiles(b.x, b.z, b.w, b.d)) {
    if (!isEntranceRoad(world, t.x, t.z)) continue;
    const tile = t.z * W + t.x;
    const point = pointAt(graph, tile);
    if (!point) continue;
    const dx = t.x + 0.5 - fc.x;
    const dz = t.z + 0.5 - fc.z;
    const score: [number, number, number, number] = [-graph.compTiles[point.comp], front.has(tile) ? 0 : 1, dx * dx + dz * dz, tile];
    if (!bestScore || lexLess(score, bestScore)) {
      best = point;
      bestScore = score;
    }
  }
  return best;
}

/** Bir yol karesinin grafikteki yeri (yol değilse null). */
export function pointAt(graph: RoadGraph, tile: number): AccessPoint | null {
  const node = graph.nodeAt[tile];
  if (node >= 0) return { tile, node, section: -1, pos: 0, comp: graph.nodeComp[node] };
  const section = graph.secAt[tile];
  if (section < 0) return null;
  return { tile, node: -1, section, pos: graph.posAt[tile], comp: graph.secComp[section] };
}

function frontCenter(b: Building): { x: number; z: number } {
  switch (b.rot) {
    case 0:
      return { x: b.x + b.w / 2, z: b.z + b.d + 0.5 };
    case 1:
      return { x: b.x + b.w + 0.5, z: b.z + b.d / 2 };
    case 2:
      return { x: b.x + b.w / 2, z: b.z - 0.5 };
    default:
      return { x: b.x - 0.5, z: b.z + b.d / 2 };
  }
}

function lexLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < a.length; i++) {
    if (a[i] < b[i]) return true;
    if (a[i] > b[i]) return false;
  }
  return false;
}

import type { Rect } from "../core/math";
import { BALANCE } from "../economy/balance";
import type { World } from "../world/world";

export interface RoadTilePlan {
  x: number;
  z: number;
  ok: boolean;
  existing: boolean;
}

export interface RoadPlan {
  tiles: RoadTilePlan[];
  ok: boolean;
  reason: string | null;
  unaffordable: boolean;
  newTiles: number;
  treesCleared: number;
  cost: number;
}

/** Eğim sınırı: bir yol karesinin köşeleri arasındaki en büyük fark. */
export const ROAD_MAX_SLOPE = 0.75;

/**
 * İki kare arasında L biçimli yol: önce uzun eksen boyunca, sonra kısa eksen.
 * Böylece fareyi sürükleyen oyuncunun beklediği güzergâh çıkar.
 */
export function roadPath(ax: number, az: number, bx: number, bz: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  const dx = bx - ax;
  const dz = bz - az;
  const sx = Math.sign(dx);
  const sz = Math.sign(dz);
  if (Math.abs(dx) >= Math.abs(dz)) {
    for (let i = 0; i <= Math.abs(dx); i++) out.push({ x: ax + i * sx, z: az });
    for (let j = 1; j <= Math.abs(dz); j++) out.push({ x: bx, z: az + j * sz });
  } else {
    for (let j = 0; j <= Math.abs(dz); j++) out.push({ x: ax, z: az + j * sz });
    for (let i = 1; i <= Math.abs(dx); i++) out.push({ x: ax + i * sx, z: bz });
  }
  return out;
}

export function roadTileProblem(world: World, x: number, z: number): string | null {
  if (!world.inBounds(x, z)) return "Harita sınırının dışında.";
  const i = world.idx(x, z);
  if (!world.regions[world.region[i]]?.unlocked) return "Bu ada henüz keşfedilmedi.";
  if (world.occupant[i]) return "Yol bir yapının içinden geçemez.";
  if (world.tileMin(x, z) < 0.03) return "Yol suya kurulamaz.";
  if (world.tileSlope(x, z) > ROAD_MAX_SLOPE) return "Arazi yol için fazla dik.";
  return null;
}

export function planRoad(
  world: World,
  path: { x: number; z: number }[],
  money: number,
  unlimited: boolean,
): RoadPlan {
  const tiles: RoadTilePlan[] = [];
  let reason: string | null = null;
  let newTiles = 0;
  let trees = 0;
  const seen = new Set<number>();
  for (const p of path) {
    if (!world.inBounds(p.x, p.z)) {
      reason ??= "Harita sınırının dışında.";
      tiles.push({ x: p.x, z: p.z, ok: false, existing: false });
      continue;
    }
    const i = world.idx(p.x, p.z);
    if (seen.has(i)) continue;
    seen.add(i);
    if (world.road[i]) {
      tiles.push({ x: p.x, z: p.z, ok: true, existing: true });
      continue;
    }
    const problem = roadTileProblem(world, p.x, p.z);
    if (problem) reason ??= problem;
    else {
      newTiles++;
      trees += world.treeCount[i];
    }
    tiles.push({ x: p.x, z: p.z, ok: !problem, existing: false });
  }
  const cost = newTiles * BALANCE.roadPerTile + trees * BALANCE.treeClear;
  let unaffordable = false;
  if (!reason && newTiles === 0) reason = "Bu güzergâhta zaten yol var.";
  if (!reason && !unlimited && cost > money) {
    reason = "Bütçe yetersiz.";
    unaffordable = true;
  }
  return { tiles, ok: reason === null, reason, unaffordable, newTiles, treesCleared: trees, cost };
}

export function applyRoad(world: World, plan: RoadPlan): Rect | null {
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    if (t.existing || !t.ok) continue;
    const i = world.idx(t.x, t.z);
    world.road[i] = 1;
    world.treeCount[i] = 0;
    world.lockTileVertices(t.x, t.z, 1);
    rect = rect
      ? { x0: Math.min(rect.x0, t.x), z0: Math.min(rect.z0, t.z), x1: Math.max(rect.x1, t.x), z1: Math.max(rect.z1, t.z) }
      : { x0: t.x, z0: t.z, x1: t.x, z1: t.z };
  }
  return rect;
}

export interface RoadRemovalPlan {
  tiles: { x: number; z: number }[];
  refund: number;
}

export function planRoadRemoval(world: World, path: { x: number; z: number }[]): RoadRemovalPlan {
  const tiles: { x: number; z: number }[] = [];
  const seen = new Set<number>();
  for (const p of path) {
    if (!world.inBounds(p.x, p.z)) continue;
    const i = world.idx(p.x, p.z);
    if (seen.has(i) || !world.road[i] || !world.regions[world.region[i]]?.unlocked) continue;
    seen.add(i);
    tiles.push(p);
  }
  return { tiles, refund: Math.round(tiles.length * BALANCE.roadPerTile * BALANCE.roadRefund) };
}

export function applyRoadRemoval(world: World, plan: RoadRemovalPlan): Rect | null {
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    const i = world.idx(t.x, t.z);
    if (!world.road[i]) continue;
    world.road[i] = 0;
    world.lockTileVertices(t.x, t.z, -1);
    rect = rect
      ? { x0: Math.min(rect.x0, t.x), z0: Math.min(rect.z0, t.z), x1: Math.max(rect.x1, t.x), z1: Math.max(rect.z1, t.z) }
      : { x0: t.x, z0: t.z, x1: t.x, z1: t.z };
  }
  return rect;
}

export function countRoads(world: World): number {
  let n = 0;
  for (let i = 0; i < world.road.length; i++) if (world.road[i]) n++;
  return n;
}

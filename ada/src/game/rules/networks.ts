import type { Rect } from "../core/math";
import { BALANCE } from "../economy/balance";
import type { NetworkKind } from "../sim/networks";
import type { World } from "../world/world";

export interface NetworkTilePlan {
  x: number;
  z: number;
  ok: boolean;
  existing: boolean;
}

export interface NetworkPlan {
  kind: NetworkKind;
  tiles: NetworkTilePlan[];
  ok: boolean;
  reason: string | null;
  unaffordable: boolean;
  newTiles: number;
  cost: number;
}

/** Hat ve borunun çıkabileceği en dik eğim. */
export const NETWORK_MAX_SLOPE = 1.6;

export function networkLayer(world: World, kind: NetworkKind): Uint8Array {
  return kind === "power" ? world.power : world.pipes;
}

export function networkTileCost(kind: NetworkKind): number {
  return kind === "power" ? BALANCE.powerLinePerTile : BALANCE.pipePerTile;
}

export function networkTileProblem(world: World, kind: NetworkKind, x: number, z: number): string | null {
  if (!world.inBounds(x, z)) return "Harita sınırının dışında.";
  const i = world.idx(x, z);
  if (!world.regions[world.region[i]]?.unlocked) return "Bu ada henüz keşfedilmedi.";
  if (world.occupant[i]) return "Yapının içinden geçemez; yapılar şebekeyi kendileri taşır.";
  if (world.tileMin(x, z) < 0.03) return kind === "power" ? "Direk suya dikilemez." : "Boru suyun altından geçemez.";
  if (world.tileSlope(x, z) > NETWORK_MAX_SLOPE) return "Arazi çok dik.";
  return null;
}

export function planNetwork(
  world: World,
  kind: NetworkKind,
  path: { x: number; z: number }[],
  money: number,
  unlimited: boolean,
): NetworkPlan {
  const layer = networkLayer(world, kind);
  const tiles: NetworkTilePlan[] = [];
  let reason: string | null = null;
  let newTiles = 0;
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
    if (layer[i]) {
      tiles.push({ x: p.x, z: p.z, ok: true, existing: true });
      continue;
    }
    const problem = networkTileProblem(world, kind, p.x, p.z);
    if (problem) reason ??= problem;
    else newTiles++;
    tiles.push({ x: p.x, z: p.z, ok: !problem, existing: false });
  }
  const cost = newTiles * networkTileCost(kind);
  let unaffordable = false;
  if (!reason && newTiles === 0) reason = kind === "power" ? "Bu güzergâhta zaten hat var." : "Bu güzergâhta zaten boru var.";
  if (!reason && !unlimited && cost > money) {
    reason = "Bütçe yetersiz.";
    unaffordable = true;
  }
  return { kind, tiles, ok: reason === null, reason, unaffordable, newTiles, cost };
}

export function applyNetwork(world: World, plan: NetworkPlan): Rect | null {
  const layer = networkLayer(world, plan.kind);
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    if (t.existing || !t.ok) continue;
    layer[world.idx(t.x, t.z)] = 1;
    rect = rect
      ? { x0: Math.min(rect.x0, t.x), z0: Math.min(rect.z0, t.z), x1: Math.max(rect.x1, t.x), z1: Math.max(rect.z1, t.z) }
      : { x0: t.x, z0: t.z, x1: t.x, z1: t.z };
  }
  return rect;
}

export interface NetworkRemovalPlan {
  kind: NetworkKind;
  tiles: { x: number; z: number }[];
  refund: number;
}

export function planNetworkRemoval(world: World, kind: NetworkKind, path: { x: number; z: number }[]): NetworkRemovalPlan {
  const layer = networkLayer(world, kind);
  const tiles: { x: number; z: number }[] = [];
  const seen = new Set<number>();
  for (const p of path) {
    if (!world.inBounds(p.x, p.z)) continue;
    const i = world.idx(p.x, p.z);
    if (seen.has(i) || !layer[i] || !world.regions[world.region[i]]?.unlocked) continue;
    seen.add(i);
    tiles.push(p);
  }
  return { kind, tiles, refund: Math.round(tiles.length * networkTileCost(kind) * BALANCE.networkRefund) };
}

export function applyNetworkRemoval(world: World, plan: NetworkRemovalPlan): Rect | null {
  const layer = networkLayer(world, plan.kind);
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    const i = world.idx(t.x, t.z);
    if (!layer[i]) continue;
    layer[i] = 0;
    rect = rect
      ? { x0: Math.min(rect.x0, t.x), z0: Math.min(rect.z0, t.z), x1: Math.max(rect.x1, t.x), z1: Math.max(rect.z1, t.z) }
      : { x0: t.x, z0: t.z, x1: t.x, z1: t.z };
  }
  return rect;
}

export function countNetwork(world: World, kind: NetworkKind): number {
  const layer = networkLayer(world, kind);
  let n = 0;
  for (let i = 0; i < layer.length; i++) if (layer[i]) n++;
  return n;
}

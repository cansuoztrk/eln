import { oppositeDir, trackTypeDef, VIADUCT_COST_PER_TILE } from "../catalog/rail";
import { DEFAULT_ROAD_TYPE, roadTypeDef, type RoadTypeId } from "../catalog/transport";
import { rectUnion, type Rect } from "../core/math";
import { BALANCE } from "../economy/balance";
import type { World } from "../world/world";
import { bridgeSpanAt, bridgeTileCost } from "./bridges";
import { isEntranceRoad, perimeterTiles } from "./placement";

export interface RoadTilePlan {
  x: number;
  z: number;
  ok: boolean;
  /** Bu karede zaten aynı türde yol (ya da köprü) var: dokunulmaz. */
  existing: boolean;
  /** Bu karedeki yolun türü değişecek. */
  change: boolean;
}

export interface RoadPlan {
  tiles: RoadTilePlan[];
  ok: boolean;
  reason: string | null;
  unaffordable: boolean;
  /** Kurulacak yol türü. */
  type: RoadTypeId;
  newTiles: number;
  /** Türü değişecek mevcut yol kareleri. */
  changedTiles: number;
  treesCleared: number;
  cost: number;
  /**
   * Giriş vermeyen bir türe (otoyol) çevrilen karelerin yanında olup başka giriş karesi
   * kalmayacak yapılar: yol bağlantılarını kaybederler (plan yine de geçerlidir).
   */
  entranceLost: number[];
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
  const rail = trackRoadProblem(world, i);
  if (rail) return rail;
  if (world.tileMin(x, z) < 0.03) return "Yol suya kurulamaz. Suyu geçmek için köprü kur.";
  if (world.tileSlope(x, z) > ROAD_MAX_SLOPE) return "Arazi yol için fazla dik.";
  return null;
}

/**
 * Karedeki yüzey rayı bir yolla birlikte durabilir mi: tramvay yolla aynı karede gider;
 * demiryolu yalnızca düz bir kesimde yolun üstünden geçitle geçer; taksi yolu ve pist yol almaz.
 */
export function trackRoadProblem(world: World, i: number): string | null {
  const def = trackTypeDef(world.track[i]);
  if (!def) return null;
  if (def.road === "shared") return null;
  if (def.road === "none") return `Yol ${def.name.toLocaleLowerCase("tr")} karesine kurulamaz.`;
  const m = world.trackLink[i];
  let straight = false;
  for (let d = 0; d < 4; d++) if (m === ((1 << d) | (1 << oppositeDir(d)))) straight = true;
  if (world.trackBridge[i] || !straight) return "Yol, demiryolunun yalnızca düz bir kesiminin altından geçebilir.";
  return null;
}

/** Yolun altından geçeceği demiryolu geçidinin bedeli (karede demiryolu yoksa 0). */
export function roadUnderTrackCost(world: World, i: number): number {
  return trackTypeDef(world.track[i])?.road === "viaduct" ? VIADUCT_COST_PER_TILE : 0;
}

/** Bir karedeki yolu başka türe çevirmenin bedeli: yalnızca yükseltme ücretlidir. */
export function roadChangeCost(from: number, to: RoadTypeId): number {
  return Math.max(0, roadTypeDef(to).costPerTile - roadTypeDef(from).costPerTile);
}

/**
 * Yol planı. Boş karelere seçilen türde yol kurulur; güzergâhtaki başka türde yollar bu türe
 * çevrilir (yükseltme farkı ödenir, küçültme ücretsizdir ve iade yapılmaz). Köprü karelerine
 * dokunulmaz: köprünün yolu köprüyle birlikte kurulur ve kaldırılır.
 */
export function planRoad(
  world: World,
  path: { x: number; z: number }[],
  money: number,
  unlimited: boolean,
  type: RoadTypeId = DEFAULT_ROAD_TYPE,
): RoadPlan {
  const tiles: RoadTilePlan[] = [];
  let reason: string | null = null;
  let newTiles = 0;
  let changedTiles = 0;
  let trees = 0;
  let upgrade = 0;
  const seen = new Set<number>();
  const def = roadTypeDef(type);
  for (const p of path) {
    if (!world.inBounds(p.x, p.z)) {
      reason ??= "Harita sınırının dışında.";
      tiles.push({ x: p.x, z: p.z, ok: false, existing: false, change: false });
      continue;
    }
    const i = world.idx(p.x, p.z);
    if (seen.has(i)) continue;
    seen.add(i);
    const current = world.road[i];
    if (current) {
      if (world.bridge[i] || current === type) {
        tiles.push({ x: p.x, z: p.z, ok: true, existing: true, change: false });
        continue;
      }
      if (!world.regions[world.region[i]]?.unlocked) {
        reason ??= "Bu ada henüz keşfedilmedi.";
        tiles.push({ x: p.x, z: p.z, ok: false, existing: false, change: true });
        continue;
      }
      changedTiles++;
      upgrade += roadChangeCost(current, type);
      tiles.push({ x: p.x, z: p.z, ok: true, existing: false, change: true });
      continue;
    }
    const problem = roadTileProblem(world, p.x, p.z);
    if (problem) reason ??= problem;
    else {
      newTiles++;
      trees += world.treeCount[i];
      upgrade += roadUnderTrackCost(world, i);
    }
    tiles.push({ x: p.x, z: p.z, ok: !problem, existing: false, change: false });
  }
  const cost = newTiles * def.costPerTile + trees * BALANCE.treeClear + upgrade;
  const entranceLost = def.entrances ? [] : entranceLoss(world, tiles.filter((t) => t.change && t.ok).map((t) => world.idx(t.x, t.z)));
  let unaffordable = false;
  if (!reason && newTiles === 0 && changedTiles === 0) reason = `Bu güzergâhta zaten ${def.name.toLocaleLowerCase("tr")} var.`;
  if (!reason && !unlimited && cost > money) {
    reason = "Bütçe yetersiz.";
    unaffordable = true;
  }
  return { tiles, ok: reason === null, reason, unaffordable, type, newTiles, changedTiles, treesCleared: trees, cost, entranceLost };
}

/**
 * Giriş vermeyen bir türe çevrilecek karelerin yanındaki yapılardan, çevresinde başka giriş
 * verebilen yol karesi kalmayacak olanlar (kimlik sırasıyla). Zaten girişi olmayan yapı
 * sayılmaz: kayıp bu değişiklikten doğmalı.
 */
export function entranceLoss(world: World, changed: readonly number[]): number[] {
  if (!changed.length) return [];
  const W = world.width;
  const set = new Set(changed);
  const near = new Set<number>();
  for (const t of changed) {
    const x = t % W;
    const z = (t / W) | 0;
    for (const [dx, dz] of [
      [0, -1],
      [1, 0],
      [0, 1],
      [-1, 0],
    ]) {
      const b = world.buildingAt(x + dx, z + dz);
      if (b) near.add(b.id);
    }
  }
  const out: number[] = [];
  for (const id of [...near].sort((a, b) => a - b)) {
    const b = world.buildings.get(id)!;
    const around = perimeterTiles(b.x, b.z, b.w, b.d).filter((t) => isEntranceRoad(world, t.x, t.z));
    if (around.length && around.every((t) => set.has(t.z * W + t.x))) out.push(id);
  }
  return out;
}

export function applyRoad(world: World, plan: RoadPlan): Rect | null {
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    if (t.existing || !t.ok) continue;
    const i = world.idx(t.x, t.z);
    if (t.change) {
      if (!world.road[i] || world.bridge[i]) continue;
      world.road[i] = plan.type;
    } else {
      if (world.road[i]) continue;
      world.road[i] = plan.type;
      world.treeCount[i] = 0;
      world.lockTileVertices(t.x, t.z, 1);
    }
    rect = rectUnion(rect, { x0: t.x, z0: t.z, x1: t.x, z1: t.z });
  }
  return rect;
}

export interface RoadRemovalPlan {
  tiles: { x: number; z: number }[];
  /** Bunlardan kaçı köprü karesi (köprünün tamamı birlikte kaldırılır). */
  bridgeTiles: number;
  refund: number;
}

/**
 * Kaldırma planı. Güzergâh bir köprüye değerse köprünün bütün açıklığı kaldırılır: yarım
 * köprü bırakılmaz.
 */
export function planRoadRemoval(world: World, path: { x: number; z: number }[]): RoadRemovalPlan {
  const tiles: { x: number; z: number }[] = [];
  const seen = new Set<number>();
  let bridgeTiles = 0;
  let value = 0;
  const add = (x: number, z: number) => {
    const i = world.idx(x, z);
    if (seen.has(i)) return;
    seen.add(i);
    tiles.push({ x, z });
    value += roadTypeDef(world.road[i]).costPerTile;
    if (world.bridge[i]) {
      bridgeTiles++;
      value += bridgeTileCost(world.bridge[i]);
    }
  };
  for (const p of path) {
    if (!world.inBounds(p.x, p.z)) continue;
    const i = world.idx(p.x, p.z);
    if (seen.has(i) || !world.road[i] || !world.regions[world.region[i]]?.unlocked) continue;
    if (world.bridge[i]) {
      const span = bridgeSpanAt(world, p.x, p.z);
      if (span) for (const t of span.tiles) add(t % world.width, Math.floor(t / world.width));
      continue;
    }
    add(p.x, p.z);
  }
  return { tiles, bridgeTiles, refund: Math.round(value * BALANCE.roadRefund) };
}

export function applyRoadRemoval(world: World, plan: RoadRemovalPlan): Rect | null {
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    const i = world.idx(t.x, t.z);
    if (!world.road[i]) continue;
    world.road[i] = 0;
    world.bridge[i] = 0;
    world.lockTileVertices(t.x, t.z, -1);
    rect = rectUnion(rect, { x0: t.x, z0: t.z, x1: t.x, z1: t.z });
  }
  return rect;
}

export function countRoads(world: World): number {
  let n = 0;
  for (let i = 0; i < world.road.length; i++) if (world.road[i]) n++;
  return n;
}

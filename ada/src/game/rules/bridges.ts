import {
  BRIDGE_TYPES,
  bridgeAxisOf,
  bridgeCode,
  bridgeTypeOf,
  roadTypeDef,
  type BridgeTypeId,
  type RoadTypeId,
} from "../catalog/transport";
import { rectUnion, type Rect } from "../core/math";
import { BALANCE } from "../economy/balance";
import { SEA_LEVEL, type World } from "../world/world";
import { roadTileProblem } from "./roads";

/** Köprü tabliyesinin kare başına en büyük eğimi (dünya birimi). */
export const BRIDGE_GRADE = 0.32;
/** Tabliyenin altındaki kara kareleriyle arasında kalması gereken boşluk. */
export const BRIDGE_LAND_GAP = 0.12;

export interface BridgeTilePlan {
  x: number;
  z: number;
  ok: boolean;
  role: "abutment" | "span";
  /** Uç karede zaten yol var. */
  existing: boolean;
}

export interface BridgePlan {
  ok: boolean;
  reason: string | null;
  unaffordable: boolean;
  bridgeType: BridgeTypeId;
  roadType: RoadTypeId;
  /** 0 = doğu–batı, 1 = kuzey–güney. */
  axis: 0 | 1;
  tiles: BridgeTilePlan[];
  /** Su üzerindeki (uçlar hariç) kare sayısı. */
  span: number;
  newAbutments: number;
  treesCleared: number;
  cost: number;
}

/** Bir köprü açıklığı: aynı eksende art arda köprü kareleri ve iki ucundaki kara kareleri. */
export interface BridgeSpan {
  /** Köprü kareleri (küçük koordinattan büyüğe). */
  tiles: number[];
  axis: 0 | 1;
  type: BridgeTypeId;
  /** Uçlardaki kara kareleri (harita dışındaysa −1). */
  abutA: number;
  abutB: number;
  /** Uç kenarların yükseklikleri ve tabliyenin en yüksek noktası. */
  hA: number;
  hB: number;
  top: number;
}

/** Köprü karesinin yapım bedeli (üstündeki yol hariç). */
export function bridgeTileCost(code: number): number {
  const t = bridgeTypeOf(code);
  return t ? BRIDGE_TYPES[t].costPerTile : 0;
}

/** Açıklığın başından `s` kare ilerideki tabliye yüksekliği (0 ≤ s ≤ length). */
export function deckHeight(p: Pick<BridgeSpan, "hA" | "hB" | "top">, length: number, s: number): number {
  return Math.min(p.top, p.hA + BRIDGE_GRADE * s, p.hB + BRIDGE_GRADE * (length - s));
}

/**
 * Tabliye bir kara karesinin üstünden geçebiliyor mu: karenin iki kenarındaki köşeler, o
 * kenardaki tabliye yüksekliğinin altında kalmalı (köprü başındaki kenar arazideki yola
 * eşittir; aradaki kenarlarda boşluk aranır). Kıyıya doğru alçalan şev böylece engel olmaz.
 */
export function deckClearsTile(world: World, x: number, z: number, axis: 0 | 1, s0: number, length: number, prof: { hA: number; hB: number; top: number }): boolean {
  for (const edge of [0, 1]) {
    const s = s0 + edge;
    // Köprü başlarındaki kenar, uçtaki yol karesiyle ortaktır: tabliye orada araziye oturur.
    if (s === 0 || s === length) continue;
    const deck = deckHeight(prof, length, s);
    const gap = BRIDGE_LAND_GAP;
    const ex = axis === 0 ? x + edge : x;
    const ez = axis === 0 ? z : z + edge;
    const h1 = world.vh_(ex, ez);
    const h2 = axis === 0 ? world.vh_(ex, ez + 1) : world.vh_(ex + 1, ez);
    if (Math.max(h1, h2) + gap > deck + 1e-6) return false;
  }
  return true;
}

/** Köprünün iki ucundaki kenarın yüksekliği (iki ortak köşenin ortalaması). */
function edgeHeight(world: World, x: number, z: number, axis: 0 | 1, end: "A" | "B", length: number): number {
  if (axis === 0) {
    const ex = end === "A" ? x : x + length;
    return (world.vh_(ex, z) + world.vh_(ex, z + 1)) / 2;
  }
  const ez = end === "A" ? z : z + length;
  return (world.vh_(x, ez) + world.vh_(x + 1, ez)) / 2;
}

export function spanProfile(world: World, x0: number, z0: number, axis: 0 | 1, length: number, type: BridgeTypeId) {
  const hA = Math.max(SEA_LEVEL + 0.06, edgeHeight(world, x0, z0, axis, "A", length));
  const hB = Math.max(SEA_LEVEL + 0.06, edgeHeight(world, x0, z0, axis, "B", length));
  const top = Math.max(hA, hB, SEA_LEVEL + BRIDGE_TYPES[type].clearance);
  return { hA, hB, top };
}

/**
 * Kareyi içeren köprü açıklığı (köprü karesi değilse null). `layer`: yol köprüleri (`world.bridge`)
 * ya da ray köprüleri (`world.trackBridge`); ikisi aynı kodlamayı ve aynı tabliye kuralını kullanır.
 */
export function bridgeSpanAt(world: World, x: number, z: number, layer: Uint8Array = world.bridge): BridgeSpan | null {
  if (!world.inBounds(x, z)) return null;
  const code = layer[world.idx(x, z)];
  if (!code) return null;
  const axis = bridgeAxisOf(code);
  const dx = axis === 0 ? 1 : 0;
  const dz = axis === 0 ? 0 : 1;
  const same = (tx: number, tz: number) => world.inBounds(tx, tz) && layer[world.idx(tx, tz)] !== 0 && bridgeAxisOf(layer[world.idx(tx, tz)]) === axis;
  let sx = x;
  let sz = z;
  while (same(sx - dx, sz - dz)) {
    sx -= dx;
    sz -= dz;
  }
  const tiles: number[] = [];
  let ex = sx;
  let ez = sz;
  while (same(ex, ez)) {
    tiles.push(world.idx(ex, ez));
    ex += dx;
    ez += dz;
  }
  const type = (bridgeTypeOf(code) || 1) as BridgeTypeId;
  const prof = spanProfile(world, sx, sz, axis, tiles.length, type);
  const abutA = world.inBounds(sx - dx, sz - dz) ? world.idx(sx - dx, sz - dz) : -1;
  const abutB = world.inBounds(ex, ez) ? world.idx(ex, ez) : -1;
  return { tiles, axis, type, abutA, abutB, ...prof };
}

/** Haritadaki bütün köprü açıklıkları (çizim ve araç yükseklikleri için; `layer` bkz. `bridgeSpanAt`). */
export function allBridgeSpans(world: World, layer: Uint8Array = world.bridge): BridgeSpan[] {
  const out: BridgeSpan[] = [];
  const seen = new Uint8Array(world.width * world.height);
  for (let i = 0; i < layer.length; i++) {
    if (!layer[i] || seen[i]) continue;
    const span = bridgeSpanAt(world, i % world.width, Math.floor(i / world.width), layer);
    if (!span) continue;
    for (const t of span.tiles) seen[t] = 1;
    out.push(span);
  }
  return out;
}

/**
 * Köprü planı: iki kara karesi arasında düz bir çizgi. Uçlar normal yol olur (zaten yol
 * varsa ona bağlanır); aradaki kareler köprüdür ve en az biri su olmalıdır. Köprü mevcut bir
 * yolu, yapıyı ya da başka bir köprüyü kesemez; tabliye aradaki karaya çarpamaz.
 */
export function planBridge(
  world: World,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  bridgeType: BridgeTypeId,
  roadType: RoadTypeId,
  money: number,
  unlimited: boolean,
): BridgePlan {
  const def = BRIDGE_TYPES[bridgeType];
  const road = roadTypeDef(roadType);
  const axis: 0 | 1 = Math.abs(bx - ax) >= Math.abs(bz - az) ? 0 : 1;
  const plan: BridgePlan = {
    ok: false,
    reason: null,
    unaffordable: false,
    bridgeType,
    roadType,
    axis,
    tiles: [],
    span: 0,
    newAbutments: 0,
    treesCleared: 0,
    cost: 0,
  };
  let reason: string | null = null;
  const fail = (r: string) => {
    reason ??= r;
  };
  // Düz çizgi: sürüklenen uç, ana eksene izdüşürülür.
  const ex = axis === 0 ? bx : ax;
  const ez = axis === 0 ? az : bz;
  const len = axis === 0 ? Math.abs(ex - ax) : Math.abs(ez - az);
  const step = axis === 0 ? Math.sign(ex - ax) : Math.sign(ez - az);
  const coords: { x: number; z: number }[] = [];
  for (let k = 0; k <= len; k++) coords.push(axis === 0 ? { x: ax + k * step, z: az } : { x: ax, z: az + k * step });
  if (coords.length < 3) {
    plan.reason = "Köprü için kıyıdan kıyıya en az üç kare sürükle.";
    plan.tiles = coords.map((c) => ({ ...c, ok: false, role: "abutment" as const, existing: false }));
    return plan;
  }
  // Küçük koordinattan büyüğe sırala (açıklık hesabı bu sırayı bekler).
  if (step < 0) coords.reverse();
  const L = coords.length - 2;
  plan.span = L;
  if (L > def.maxSpan) fail(`${def.name} en fazla ${def.maxSpan} karelik açıklığı geçebilir.`);
  const inside = coords.every((c) => world.inBounds(c.x, c.z));
  if (!inside) fail("Harita sınırının dışında.");
  const prof = inside ? spanProfile(world, coords[1].x, coords[1].z, axis, L, bridgeType) : null;
  let water = 0;
  let trees = 0;
  for (let k = 0; k < coords.length; k++) {
    const { x, z } = coords[k];
    const abutment = k === 0 || k === coords.length - 1;
    if (!world.inBounds(x, z)) {
      plan.tiles.push({ x, z, ok: false, role: abutment ? "abutment" : "span", existing: false });
      continue;
    }
    const i = world.idx(x, z);
    let ok = true;
    let existing = false;
    if (abutment) {
      if (world.bridge[i]) {
        ok = false;
        fail("Köprünün ucu başka bir köprüye oturamaz.");
      } else if (world.road[i]) {
        existing = true;
      } else {
        const p = roadTileProblem(world, x, z);
        if (p) {
          ok = false;
          fail(world.tileMin(x, z) < 0.03 ? "Köprünün iki ucu da karada olmalı." : p);
        } else {
          plan.newAbutments++;
          trees += world.treeCount[i];
        }
      }
    } else {
      if (!world.regions[world.region[i]]?.unlocked) {
        ok = false;
        fail("Köprü keşfedilmemiş bir bölgenin sularından geçemez.");
      } else if (world.occupant[i]) {
        ok = false;
        fail("Köprü bir yapının üstünden geçemez.");
      } else if (world.road[i]) {
        ok = false;
        fail("Köprü mevcut bir yolu ya da köprüyü kesemez.");
      } else if (world.track[i]) {
        ok = false;
        fail("Köprü bir rayı kesemez.");
      } else {
        if (world.isWater(x, z)) water++;
        else if (prof && !deckClearsTile(world, x, z, axis, k - 1, L, prof)) {
          ok = false;
          fail("Köprü tabliyesi araziye çarpıyor; başka bir güzergâh ya da daha yüksek bir köprü seç.");
        }
      }
    }
    plan.tiles.push({ x, z, ok, role: abutment ? "abutment" : "span", existing });
  }
  // Hiç su yoksa (ve uçlar uygunsa) asıl sorun budur: tabliye/arazi hatasından önce söylenir.
  if (inside && water === 0 && !plan.tiles.some((t) => t.role === "abutment" && !t.ok)) reason = "Burada geçilecek su yok; köprü yerine yol kur.";
  plan.treesCleared = trees;
  plan.cost = L * (def.costPerTile + road.costPerTile) + plan.newAbutments * road.costPerTile + trees * BALANCE.treeClear;
  if (!reason && !unlimited && plan.cost > money) {
    plan.unaffordable = true;
    fail("Bütçe yetersiz.");
  }
  plan.reason = reason;
  plan.ok = reason === null;
  return plan;
}

export function applyBridge(world: World, plan: BridgePlan): Rect | null {
  if (!plan.ok) return null;
  let rect: Rect | null = null;
  const code = bridgeCode(plan.bridgeType, plan.axis);
  for (const t of plan.tiles) {
    const i = world.idx(t.x, t.z);
    if (t.role === "abutment") {
      if (t.existing || world.road[i]) continue;
      world.road[i] = plan.roadType;
    } else {
      world.road[i] = plan.roadType;
      world.bridge[i] = code;
    }
    world.treeCount[i] = 0;
    world.lockTileVertices(t.x, t.z, 1);
    rect = rectUnion(rect, { x0: t.x, z0: t.z, x1: t.x, z1: t.z });
  }
  return rect;
}

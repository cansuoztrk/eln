import { clamp, rectUnion, type Rect } from "../core/math";
import { hash2, hash2i } from "../core/rng";
import { BALANCE } from "../economy/balance";
import { BIOME_TREES, pickWeighted, Terrain, TreeKind, type TerrainId, type TreeKindId } from "../world/terrain";
import { MAX_HEIGHT, MIN_HEIGHT, type World } from "../world/world";

export type TerrainOp = "raise" | "lower" | "flatten" | "smooth" | "plant" | "clear" | "paint" | "island";

export interface BrushInput {
  op: TerrainOp;
  /** Fırça merkezi (dünya koordinatı, kesirli). */
  cx: number;
  cz: number;
  /** Kare cinsinden yarıçap. */
  radius: number;
  /** 0.2 – 1 */
  strength: number;
  paint?: TerrainId;
  treeKind?: TreeKindId | "auto";
  /** Düzleştirme hedef yüksekliği (sürükleme başında alınır). */
  flattenTo?: number;
}

export interface BrushResult {
  ok: boolean;
  reason: string | null;
  cost: number;
  /** Değişen köşeler (köşe koordinatı). */
  vertexRect: Rect | null;
  /** Değişen kare verisi (zemin türü, ağaç). */
  tileRect: Rect | null;
  /** Etkilenen birim sayısı (köşe ya da kare): 0 ise hiçbir şey olmadı. */
  affected: number;
}

const EDGE_GUARD = 4;

function vertexEditable(world: World, i: number, j: number): boolean {
  if (i < EDGE_GUARD || j < EDGE_GUARD || i > world.width - EDGE_GUARD || j > world.height - EDGE_GUARD) return false;
  if (world.vertexLock[world.vidx(i, j)] > 0) return false;
  for (let tz = j - 1; tz <= j; tz++) {
    for (let tx = i - 1; tx <= i; tx++) {
      if (!world.inBounds(tx, tz) || !world.isUnlocked(tx, tz)) return false;
    }
  }
  return true;
}

function tileEditable(world: World, x: number, z: number): boolean {
  if (!world.inBounds(x, z) || !world.isUnlocked(x, z)) return false;
  const i = world.idx(x, z);
  return !world.occupant[i] && !world.road[i];
}

interface VertexChange {
  v: number;
  h: number;
}

/** Yükseklik değişiminden sonra kare sınıflarını (deniz/kara, ağaç) yeniden düzenler. */
export function reclassifyTiles(world: World, rect: Rect): void {
  for (let z = Math.max(0, rect.z0); z <= Math.min(world.height - 1, rect.z1); z++) {
    for (let x = Math.max(0, rect.x0); x <= Math.min(world.width - 1, rect.x1); x++) {
      const i = world.idx(x, z);
      const avg = world.tileAvg(x, z);
      if (avg < 0) {
        if (!world.occupant[i]) {
          world.terrain[i] = Terrain.Seabed;
          world.treeCount[i] = 0;
        }
        continue;
      }
      if (world.terrain[i] === Terrain.Seabed) world.terrain[i] = avg < 0.6 ? Terrain.Sand : Terrain.Grass;
      if (world.tileSlope(x, z) > 1.6) world.treeCount[i] = 0;
    }
  }
}

function heightChanges(world: World, input: BrushInput): VertexChange[] {
  const { cx, cz, radius: r, strength } = input;
  const out: VertexChange[] = [];
  const i0 = Math.floor(cx - r - 1);
  const i1 = Math.ceil(cx + r + 1);
  const j0 = Math.floor(cz - r - 1);
  const j1 = Math.ceil(cz + r + 1);
  const vw = world.vw;
  for (let j = j0; j <= j1; j++) {
    for (let i = i0; i <= i1; i++) {
      if (i < 0 || j < 0 || i > world.width || j > world.height) continue;
      const d = Math.hypot(i - cx, j - cz);
      if (d > r) continue;
      if (!vertexEditable(world, i, j)) continue;
      const t = d / r;
      const w = (1 - t * t) * (1 - t * t);
      const v = j * vw + i;
      const h = world.heights[v];
      let nh = h;
      switch (input.op) {
        case "raise":
          nh = h + strength * 0.22 * w;
          break;
        case "lower":
          nh = h - strength * 0.22 * w;
          break;
        case "flatten": {
          const target = input.flattenTo ?? h;
          const step = strength * 0.3 * w + 0.02;
          nh = h + clamp(target - h, -step, step);
          break;
        }
        case "smooth": {
          let sum = 0;
          let n = 0;
          for (let dj = -1; dj <= 1; dj++) {
            for (let di = -1; di <= 1; di++) {
              const ii = i + di;
              const jj = j + dj;
              if (ii < 0 || jj < 0 || ii > world.width || jj > world.height) continue;
              sum += world.heights[jj * vw + ii];
              n++;
            }
          }
          nh = h + (sum / n - h) * 0.55 * w * strength;
          break;
        }
        default:
          break;
      }
      nh = clamp(nh, MIN_HEIGHT, MAX_HEIGHT);
      if (Math.abs(nh - h) > 1e-4) out.push({ v, h: nh });
    }
  }
  return out;
}

function islandChanges(world: World, input: BrushInput): VertexChange[] {
  const out: VertexChange[] = [];
  const R = Math.max(3, input.radius * 1.6);
  const vw = world.vw;
  const seed = hash2i(Math.floor(input.cx * 7), Math.floor(input.cz * 13), world.seed);
  const lobes = 3 + (seed % 3);
  const phase = (seed % 628) / 100;
  for (let j = Math.floor(input.cz - R - 1); j <= Math.ceil(input.cz + R + 1); j++) {
    for (let i = Math.floor(input.cx - R - 1); i <= Math.ceil(input.cx + R + 1); i++) {
      if (i < 0 || j < 0 || i > world.width || j > world.height) continue;
      if (!vertexEditable(world, i, j)) continue;
      const dx = i - input.cx;
      const dz = j - input.cz;
      const ang = Math.atan2(dz, dx);
      const wobble = 1 + 0.22 * Math.sin(ang * lobes + phase) + 0.08 * Math.sin(ang * (lobes + 2) - phase);
      const t = Math.hypot(dx, dz) / (R * wobble);
      if (t > 1.25) continue;
      const v = j * vw + i;
      const h = world.heights[v];
      const profile = t < 1 ? 0.25 + 1.35 * (1 - t * t) - 0.6 : -0.35 - (t - 1) * 2.5;
      const nh = Math.max(h, clamp(profile, MIN_HEIGHT, MAX_HEIGHT));
      if (nh - h > 1e-3) out.push({ v, h: nh });
    }
  }
  return out;
}

function vertexRectOf(world: World, changes: VertexChange[]): Rect | null {
  let rect: Rect | null = null;
  for (const c of changes) {
    const i = c.v % world.vw;
    const j = Math.floor(c.v / world.vw);
    rect = rectUnion(rect, { x0: i, z0: j, x1: i, z1: j });
  }
  return rect;
}

/** Fırçanın etkileyeceği kareler (merkezi yarıçap içinde kalanlar). */
function tilesInBrush(world: World, input: BrushInput): number[] {
  const out: number[] = [];
  const r = input.radius;
  for (let z = Math.floor(input.cz - r - 1); z <= Math.ceil(input.cz + r); z++) {
    for (let x = Math.floor(input.cx - r - 1); x <= Math.ceil(input.cx + r); x++) {
      if (!world.inBounds(x, z)) continue;
      if (Math.hypot(x + 0.5 - input.cx, z + 0.5 - input.cz) > r + 0.25) continue;
      out.push(world.idx(x, z));
    }
  }
  return out;
}

function chooseTreeKind(world: World, x: number, z: number, input: BrushInput): TreeKindId {
  if (input.treeKind && input.treeKind !== "auto") return input.treeKind;
  const i = world.idx(x, z);
  const t = world.terrain[i];
  if (t === Terrain.Sand) return TreeKind.Palm;
  if (t === Terrain.Rock) return TreeKind.Pine;
  const biome = world.regions[world.region[i]]?.biome ?? 0;
  return pickWeighted(BIOME_TREES[biome], hash2(x, z, world.seed ^ 0x7f4a7c15));
}

/** Arazi fırçasının maliyetini hesaplar; `apply` true ise dünyaya uygular. */
export function runBrush(world: World, input: BrushInput, money: number, unlimited: boolean, apply: boolean): BrushResult {
  const none: BrushResult = { ok: false, reason: null, cost: 0, vertexRect: null, tileRect: null, affected: 0 };
  const cxT = Math.floor(input.cx);
  const czT = Math.floor(input.cz);
  if (!world.inBounds(cxT, czT)) return { ...none, reason: "Harita sınırının dışında." };
  if (!world.isUnlocked(cxT, czT)) return { ...none, reason: "Bu ada henüz keşfedilmedi." };

  if (input.op === "raise" || input.op === "lower" || input.op === "flatten" || input.op === "smooth" || input.op === "island") {
    if (input.op === "island" && world.tileAvg(cxT, czT) >= 0) {
      return { ...none, reason: "Yeni ada denizde oluşturulur." };
    }
    const changes = input.op === "island" ? islandChanges(world, input) : heightChanges(world, input);
    if (!changes.length) {
      return { ...none, reason: input.op === "island" ? "Burada yeni ada için yer yok." : "Bu alanda değiştirilebilecek arazi yok (yapı, yol ya da kıyı sınırı)." };
    }
    let volume = 0;
    for (const c of changes) volume += Math.abs(c.h - world.heights[c.v]);
    const cost = Math.round(volume * BALANCE.terraform + (input.op === "island" ? BALANCE.newIsland : 0));
    if (!unlimited && cost > money) return { ...none, reason: "Bütçe yetersiz.", cost };
    const vertexRect = vertexRectOf(world, changes);
    if (!apply) return { ok: true, reason: null, cost, vertexRect, tileRect: null, affected: changes.length };
    for (const c of changes) world.heights[c.v] = c.h;
    const tileRect = vertexRect
      ? { x0: vertexRect.x0 - 1, z0: vertexRect.z0 - 1, x1: vertexRect.x1, z1: vertexRect.z1 }
      : null;
    if (tileRect) reclassifyTiles(world, tileRect);
    if (input.op === "island" && tileRect) {
      // Yeni adanın kıyısı kum, içi çimen.
      for (let z = Math.max(0, tileRect.z0); z <= Math.min(world.height - 1, tileRect.z1); z++) {
        for (let x = Math.max(0, tileRect.x0); x <= Math.min(world.width - 1, tileRect.x1); x++) {
          const i = world.idx(x, z);
          if (world.occupant[i] || world.road[i]) continue;
          const avg = world.tileAvg(x, z);
          if (avg >= 0) world.terrain[i] = avg < 0.55 ? Terrain.Sand : Terrain.Grass;
        }
      }
    }
    return { ok: true, reason: null, cost, vertexRect, tileRect, affected: changes.length };
  }

  // Kare tabanlı araçlar
  const tiles = tilesInBrush(world, input);
  let cost = 0;
  const edits: { i: number; x: number; z: number }[] = [];
  for (const i of tiles) {
    const x = i % world.width;
    const z = Math.floor(i / world.width);
    if (!tileEditable(world, x, z)) continue;
    const avg = world.tileAvg(x, z);
    if (input.op === "plant") {
      if (avg < 0.08 || world.tileSlope(x, z) > 1.3 || world.treeCount[i] >= 3) continue;
      cost += BALANCE.treePlant;
    } else if (input.op === "clear") {
      if (!world.treeCount[i]) continue;
      cost += BALANCE.treeCut * world.treeCount[i];
    } else if (input.op === "paint") {
      if (avg < 0 || input.paint === undefined || world.terrain[i] === input.paint) continue;
      cost += BALANCE.paintPerTile;
    }
    edits.push({ i, x, z });
  }
  if (!edits.length) {
    const why =
      input.op === "plant"
        ? "Buraya ağaç dikilemez (dolu, dik ya da su)."
        : input.op === "clear"
          ? "Bu alanda kesilecek ağaç yok."
          : "Bu alanda boyanacak kara yok.";
    return { ...none, reason: why };
  }
  if (!unlimited && cost > money) return { ...none, reason: "Bütçe yetersiz.", cost };
  let tileRect: Rect | null = null;
  for (const e of edits) tileRect = rectUnion(tileRect, { x0: e.x, z0: e.z, x1: e.x, z1: e.z });
  if (!apply) return { ok: true, reason: null, cost, vertexRect: null, tileRect, affected: edits.length };
  for (const e of edits) {
    const t = world.terrain[e.i];
    if (input.op === "plant") {
      if (world.treeCount[e.i] === 0) world.treeKind[e.i] = chooseTreeKind(world, e.x, e.z, input);
      else if (input.treeKind && input.treeKind !== "auto") world.treeKind[e.i] = input.treeKind;
      world.treeCount[e.i]++;
      if (world.treeCount[e.i] >= 2 && (t === Terrain.Grass || t === Terrain.Meadow || t === Terrain.DryGrass || t === Terrain.Soil)) {
        world.terrain[e.i] = Terrain.Forest;
      }
    } else if (input.op === "clear") {
      world.treeCount[e.i] = 0;
      if (t === Terrain.Forest) world.terrain[e.i] = Terrain.Grass;
    } else if (input.op === "paint" && input.paint !== undefined) {
      world.terrain[e.i] = input.paint;
    }
  }
  return { ok: true, reason: null, cost, vertexRect: null, tileRect, affected: edits.length };
}

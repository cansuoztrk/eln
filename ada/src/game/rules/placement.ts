import type { BuildingDef } from "../catalog/buildings";
import { roadTypeDef } from "../catalog/transport";
import type { Rect, Rotation } from "../core/math";
import { hash2i } from "../core/rng";
import { BALANCE } from "../economy/balance";
import { Terrain } from "../world/terrain";
import { reclassifyTiles } from "./terrainTools";
import { SEA_LEVEL, type Building, type World } from "../world/world";

export interface FootprintTile {
  x: number;
  z: number;
  ok: boolean;
}

export interface PlacementCheck {
  ok: boolean;
  /** Yerleşim neden olmuyor (Türkçe). Bütçe yetmiyorsa da burada yazar. */
  reason: string | null;
  /** Arazi uygun ama bütçe yetmiyor. */
  unaffordable: boolean;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: Rotation;
  tiles: FootprintTile[];
  front: { x: number; z: number }[];
  baseHeight: number;
  earthworkCost: number;
  treesCleared: number;
  treeCost: number;
  cost: number;
  total: number;
  roadAccess: boolean;
}

export function footprintSize(def: BuildingDef, rot: Rotation): [number, number] {
  return rot % 2 === 0 ? [def.size[0], def.size[1]] : [def.size[1], def.size[0]];
}

/** İmlecin bulunduğu kare yapının ortasına gelecek şekilde sol-üst köşe. */
export function anchorFromCenter(def: BuildingDef, rot: Rotation, cx: number, cz: number): { x: number; z: number } {
  const [w, d] = footprintSize(def, rot);
  return { x: cx - Math.floor((w - 1) / 2), z: cz - Math.floor((d - 1) / 2) };
}

/** Ön cephenin hemen önündeki kareler (alanın dışında). */
export function frontTiles(x: number, z: number, w: number, d: number, rot: Rotation): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  switch (rot) {
    case 0:
      for (let i = 0; i < w; i++) out.push({ x: x + i, z: z + d });
      break;
    case 1:
      for (let j = 0; j < d; j++) out.push({ x: x + w, z: z + j });
      break;
    case 2:
      for (let i = 0; i < w; i++) out.push({ x: x + i, z: z - 1 });
      break;
    case 3:
      for (let j = 0; j < d; j++) out.push({ x: x - 1, z: z + j });
      break;
  }
  return out;
}

/** Alanın çevresindeki (dışındaki, köşesiz) kareler. */
export function perimeterTiles(x: number, z: number, w: number, d: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let i = 0; i < w; i++) {
    out.push({ x: x + i, z: z - 1 });
    out.push({ x: x + i, z: z + d });
  }
  for (let j = 0; j < d; j++) {
    out.push({ x: x - 1, z: z + j });
    out.push({ x: x + w, z: z + j });
  }
  return out;
}

/**
 * Yapının giriş alabileceği bir yol karesi mi: yol türü giriş vermeli (otoyol vermez) ve
 * köprü tabliyesi olmamalı.
 */
export function isEntranceRoad(world: World, x: number, z: number): boolean {
  if (!world.inBounds(x, z)) return false;
  const i = world.idx(x, z);
  return world.road[i] !== 0 && world.bridge[i] === 0 && roadTypeDef(world.road[i]).entrances;
}

export function hasRoadAccess(world: World, x: number, z: number, w: number, d: number): boolean {
  return perimeterTiles(x, z, w, d).some((t) => isEntranceRoad(world, t.x, t.z));
}

export function buildingHasRoadAccess(world: World, b: Building): boolean {
  return hasRoadAccess(world, b.x, b.z, b.w, b.d);
}

function nearWater(world: World, x: number, z: number, w: number, d: number, range: number): boolean {
  for (let tz = z - range; tz < z + d + range; tz++) {
    for (let tx = x - range; tx < x + w + range; tx++) {
      if (world.inBounds(tx, tz) && world.isWater(tx, tz)) return true;
    }
  }
  return false;
}

/**
 * Yerleşimi denetler. Dünyayı değiştirmez; imleç her karede hareket ettikçe çağrılır.
 */
/** Kıyı yapısı en fazla bu ortalama derinliğe kadar denizi doldurabilir. */
const COAST_FILL_DEPTH = -0.55;

/** Kare, yapının denize bakan cephesinin tam karşısındaki (en arkadaki) sırada mı? */
function isBackRow(tx: number, tz: number, x: number, z: number, w: number, d: number, rot: Rotation): boolean {
  switch (rot) {
    case 0:
      return tz === z;
    case 1:
      return tx === x;
    case 2:
      return tz === z + d - 1;
    default:
      return tx === x + w - 1;
  }
}

/** Kıyı yapısının önündeki karelerin hepsi su ve ortalamada yeterince derin mi? */
function coastFrontOk(world: World, front: { x: number; z: number }[]): boolean {
  let sum = 0;
  for (const t of front) {
    if (!world.inBounds(t.x, t.z) || !world.isWater(t.x, t.z)) return false;
    sum += world.tileAvg(t.x, t.z);
  }
  return front.length > 0 && sum / front.length <= -0.06;
}

export function checkPlacement(
  world: World,
  def: BuildingDef,
  x: number,
  z: number,
  rot: Rotation,
  money: number,
  unlimited: boolean,
): PlacementCheck {
  const [w, d] = footprintSize(def, rot);
  const tiles: FootprintTile[] = [];
  const front = frontTiles(x, z, w, d, rot);
  const result: PlacementCheck = {
    ok: false,
    reason: null,
    unaffordable: false,
    x,
    z,
    w,
    d,
    rot,
    tiles,
    front,
    baseHeight: 0,
    earthworkCost: 0,
    treesCleared: 0,
    treeCost: 0,
    cost: def.cost,
    total: def.cost,
    roadAccess: false,
  };

  let reason: string | null = null;
  const fail = (r: string) => {
    if (!reason) reason = r;
  };
  const minDry = def.placement === "beach" ? 0.04 : def.placement === "coast" ? 0.06 : 0.1;
  // Plaj suyun hemen kenarına oturur: karenin ortalaması kuruysa yeter.
  // Kıyı yapıları (liman, iskele) dolgu yapar: arka sırası karada olmalı, öndeki
  // sıralar sığ denize taşabilir; zemin düzleştirilirken o kısım doldurulur.
  const beach = def.placement === "beach";
  const coast = def.placement === "coast";
  let sandTiles = 0;

  for (let tz = z; tz < z + d; tz++) {
    for (let tx = x; tx < x + w; tx++) {
      let ok = true;
      if (!world.inBounds(tx, tz)) {
        ok = false;
        fail("Harita sınırının dışında.");
      } else {
        const i = world.idx(tx, tz);
        if (!world.regions[world.region[i]]?.unlocked) {
          ok = false;
          fail("Bu ada henüz keşfedilmedi.");
        } else if (world.occupant[i]) {
          ok = false;
          fail("Alan başka bir yapıyla dolu.");
        } else if (world.road[i]) {
          ok = false;
          fail("Yolun üzerine yapı kurulamaz.");
        } else if (world.track[i]) {
          ok = false;
          fail("Rayın üzerine yapı kurulamaz.");
        } else if (coast) {
          const avg = world.tileAvg(tx, tz);
          if (isBackRow(tx, tz, x, z, w, d, rot)) {
            if (avg < SEA_LEVEL + 0.005) {
              ok = false;
              fail("Arka cephesi karaya oturmalı.");
            }
          } else if (avg < COAST_FILL_DEPTH) {
            ok = false;
            fail("Deniz burada dolgu için fazla derin.");
          }
        } else if (beach ? world.tileAvg(tx, tz) < SEA_LEVEL + 0.005 : world.tileMin(tx, tz) < minDry) {
          ok = false;
          fail("Su ya da ıslak kıyı üzerine kurulamaz.");
        }
        if (ok && beach && world.terrain[i] === Terrain.Sand) sandTiles++;
        if (ok) {
          result.treesCleared += world.treeCount[i];
        }
      }
      tiles.push({ x: tx, z: tz, ok });
    }
  }

  if (!reason) {
    if (def.placement === "coast") {
      if (!coastFrontOk(world, front)) fail("Ön cephesi denize bakmalı (R ile döndür).");
    } else if (beach) {
      if (sandTiles * 2 < w * d) fail("Plaj kumsala kurulur (alanın en az yarısı kum olmalı).");
      let touches = false;
      for (const t of perimeterTiles(x, z, w, d)) {
        if (world.inBounds(t.x, t.z) && world.isWater(t.x, t.z)) touches = true;
      }
      if (!touches) fail("Plaj denize değmeli.");
    } else if (def.placement === "nearWater") {
      if (!nearWater(world, x, z, w, d, 3)) fail("Denize en fazla 3 kare uzaklıkta olmalı.");
    } else if (def.placement === "roadside") {
      if (!front.some((t) => isEntranceRoad(world, t.x, t.z))) fail("Ön cephesinde giriş verebilen bir yol olmalı (otoyol ve köprü olmaz; R ile döndür).");
    }
  }

  // Zemin: köşeleri tek bir yüksekliğe getirmek ne kadar iş?
  if (!reason) {
    const vw = world.vw;
    let lockedMax = -Infinity;
    let sum = 0;
    let count = 0;
    for (let j = z; j <= z + d; j++) {
      for (let i = x; i <= x + w; i++) {
        const v = j * vw + i;
        const h = world.heights[v];
        sum += h;
        count++;
        if (world.vertexLock[v] > 0) lockedMax = Math.max(lockedMax, h);
      }
    }
    let target = lockedMax > -Infinity ? lockedMax : sum / count;
    if (lockedMax === -Infinity) target = Math.round(target * 20) / 20;
    // Taban deniz seviyesinin biraz üstünde olmalı; gerekirse dolgu yapılır.
    target = Math.max(target, minDry + 0.05);
    let earthwork = 0;
    let tooRough = false;
    for (let j = z; j <= z + d; j++) {
      for (let i = x; i <= x + w; i++) {
        const v = j * vw + i;
        const h = world.heights[v];
        if (world.vertexLock[v] > 0) {
          if (target - h > 0.8) tooRough = true;
        } else {
          const dh = Math.abs(h - target);
          if (dh > def.maxFlatten) tooRough = true;
          earthwork += dh;
        }
      }
    }
    result.baseHeight = target;
    if (tooRough) fail("Arazi çok engebeli; daha düz bir yer seç.");
    result.earthworkCost = Math.round(earthwork * BALANCE.earthwork);
  }

  result.treeCost = result.treesCleared * BALANCE.treeClear;
  result.total = def.cost + result.earthworkCost + result.treeCost;
  result.roadAccess = hasRoadAccess(world, x, z, w, d);

  if (!reason && !unlimited && result.total > money) {
    result.unaffordable = true;
    fail("Bütçe yetersiz.");
  }
  result.reason = reason;
  result.ok = reason === null;
  return result;
}

/** Yol önüne bakacak en iyi yönü bulur (otomatik yönlendirme). */
export function autoRotation(world: World, def: BuildingDef, cx: number, cz: number, current: Rotation): Rotation {
  const order: Rotation[] = [current, ((current + 1) % 4) as Rotation, ((current + 2) % 4) as Rotation, ((current + 3) % 4) as Rotation];
  for (const rot of order) {
    const { x, z } = anchorFromCenter(def, rot, cx, cz);
    const [w, d] = footprintSize(def, rot);
    const front = frontTiles(x, z, w, d, rot);
    if (def.placement === "coast") {
      if (coastFrontOk(world, front)) return rot;
    } else if (front.some((t) => isEntranceRoad(world, t.x, t.z))) {
      return rot;
    }
  }
  return current;
}

/** Yapının görünüşünü (renk, ayrıntı) belirleyen tohum; önizleme de aynısını kullanır. */
export function buildingSeed(world: World, id: number, x: number, z: number, rot: Rotation): number {
  return hash2i(x * 31 + id, z * 17 + rot, world.seed ^ 0x2545f491);
}

/**
 * Yerleşimi uygular (önceden checkPlacement ile denetlenmiş olmalı). Alanın altındaki
 * elektrik hattı ve su borusu kaldırılır: yapı şebekeyi kendisi taşır, bağlantı kopmaz.
 */
export function applyPlacement(
  world: World,
  def: BuildingDef,
  check: PlacementCheck,
): { building: Building; changed: Rect; absorbed: { power: boolean; water: boolean } } {
  const { x, z, w, d, rot } = check;
  const vw = world.vw;
  for (let j = z; j <= z + d; j++) {
    for (let i = x; i <= x + w; i++) {
      const v = j * vw + i;
      if (world.vertexLock[v] === 0) world.heights[v] = check.baseHeight;
    }
  }
  const id = world.nextBuildingId++;
  const building: Building = {
    id,
    defId: def.id,
    x,
    z,
    rot,
    w,
    d,
    level: 1,
    baseHeight: check.baseHeight,
    seed: buildingSeed(world, id, x, z, rot),
    spent: check.total,
    serial: ++world.buildSerial,
  };
  const absorbed = { power: false, water: false };
  for (let tz = z; tz < z + d; tz++) {
    for (let tx = x; tx < x + w; tx++) {
      const i = world.idx(tx, tz);
      world.occupant[i] = id;
      world.treeCount[i] = 0;
      if (world.power[i]) {
        world.power[i] = 0;
        absorbed.power = true;
      }
      if (world.pipes[i]) {
        world.pipes[i] = 0;
        absorbed.water = true;
      }
      // Dolgu yapılan deniz kareleri artık kara: yapı yıkılırsa kumsal olarak kalır.
      if (world.terrain[i] === Terrain.Seabed) world.terrain[i] = Terrain.Sand;
      world.lockTileVertices(tx, tz, 1);
    }
  }
  // Paylaşılan köşeleri değişen komşu karelerin sınıfı (deniz/kara) güncellenir.
  reclassifyTiles(world, { x0: x - 1, z0: z - 1, x1: x + w, z1: z + d });
  world.buildings.set(id, building);
  return { building, changed: { x0: x, z0: z, x1: x + w, z1: z + d }, absorbed };
}

export function removeBuilding(world: World, b: Building): Rect {
  for (let tz = b.z; tz < b.z + b.d; tz++) {
    for (let tx = b.x; tx < b.x + b.w; tx++) {
      const i = world.idx(tx, tz);
      if (world.occupant[i] === b.id) {
        world.occupant[i] = 0;
        world.lockTileVertices(tx, tz, -1);
      }
    }
  }
  world.buildings.delete(b.id);
  return { x0: b.x, z0: b.z, x1: b.x + b.w, z1: b.z + b.d };
}


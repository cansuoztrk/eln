import {
  DIR8_DX,
  DIR8_DZ,
  dirTo,
  isDiagonalDir,
  oppositeDir,
  stepMeters,
  TRACK_TYPES,
  trackTypeDef,
  tracksConnect,
  turnSteps,
  VIADUCT_COST_PER_TILE,
  VIADUCT_UPKEEP_PER_TILE,
  type TrackLevel,
  type TrackTypeDef,
  type TrackTypeId,
} from "../catalog/rail";
import { BRIDGE_TYPE_ORDER, BRIDGE_TYPES, bridgeAxisOf, bridgeCode, bridgeTypeOf, type BridgeTypeId } from "../catalog/transport";
import { rectUnion, type Rect } from "../core/math";
import { BALANCE } from "../economy/balance";
import type { World } from "../world/world";
import { bridgeSpanAt, bridgeTileCost } from "./bridges";

/**
 * Ray çizim kuralları (Aşama 4): tramvay, metro tüneli, demiryolu, taksi yolu ve pist aynı
 * kurallarla çizilir; türler arasındaki fark katalogdaki veridir (`catalog/rail.ts`).
 *
 * Bir ray karesi sekiz komşusuna bağlanabilir (çapraz bağlantı 141,4 m). Kurallar:
 * - Bağlantılar yalnızca aynı ailedeki türler arasında kurulur (tramvay–tramvay, banliyö–hızlı tren …).
 * - Bir karede her bağlantının, izin verilen bir açıyla devam edebileceği bir eşi olmalı
 *   (ray türünün `maxTurn` değeri; metro ve demiryolunda 45°, tramvayda 90°, pistte düz).
 *   Tek bağlantılı kare ray sonudur (tampon) ve geçerlidir.
 * - İki çapraz ray birbirini kesemez.
 * - Yüzey rayı yapının içinden geçemez; yolla ilişkisi türün `road` değerine göre (tramvay yolla
 *   birlikte, demiryolu yolun üstünden düz bir geçitle, taksi yolu ve pist yolu kesemez).
 * - Su ancak gerçek bir ray köprüsüyle geçilir: düz (kuzey–güney ya da doğu–batı), iki ucu
 *   karada, en uygun köprü türünün açıklığı içinde. Köprü yol köprüleriyle aynı mimariyi kullanır.
 * - Yer altı rayı (metro) yüzeydeki hiçbir şeyle çakışmaz; yalnızca kendi katmanına bakar.
 */

/** Bu yükseklikten alçak köşesi olan kare ıslaktır (yol kuralıyla aynı): ray ancak köprüyle geçer. */
export const WET_TILE = 0.03;

export interface TileXZ {
  x: number;
  z: number;
}

/** Ray karesinin biçimi (çizim ve maliyet). */
export type TrackForm = "ground" | "street" | "viaduct" | "bridge" | "tunnel";

export interface TrackTilePlan {
  x: number;
  z: number;
  ok: boolean;
  /** "new": yeni ray karesi · "existing": zaten bu tür var · "change": aynı ailede tür değişir. */
  kind: "new" | "existing" | "change";
  form: TrackForm;
  /** Bu karede eklenecek bağlantı bitleri. */
  addLinks: number;
}

export interface TrackBridgePlan {
  tiles: number[];
  axis: 0 | 1;
  type: BridgeTypeId;
}

export interface TrackPlan {
  type: TrackTypeId;
  level: TrackLevel;
  tiles: TrackTilePlan[];
  ok: boolean;
  reason: string | null;
  unaffordable: boolean;
  newTiles: number;
  changedTiles: number;
  newLinks: number;
  bridgeTiles: number;
  viaductTiles: number;
  bridges: TrackBridgePlan[];
  treesCleared: number;
  cost: number;
}

const bit = (d: number) => 1 << d;

/** Maske tam olarak bir düz çift mi (karşılıklı iki bağlantı). */
export function isStraightMask(m: number): boolean {
  for (let d = 0; d < 4; d++) if (m === (bit(d) | bit(d + 4))) return true;
  return false;
}

export function maskDirs(m: number): number[] {
  const out: number[] = [];
  for (let d = 0; d < 8; d++) if (m & bit(d)) out.push(d);
  return out;
}

/**
 * Sekiz yönlü güzergâh: bir düz kısım ve bir çapraz kısım (en çok bir 45° dönüş).
 * `diagonalFirst`: önce çapraz kısım.
 */
export function trackPath(ax: number, az: number, bx: number, bz: number, diagonalFirst = false): TileXZ[] {
  const dx = bx - ax;
  const dz = bz - az;
  const adx = Math.abs(dx);
  const adz = Math.abs(dz);
  const sx = Math.sign(dx);
  const sz = Math.sign(dz);
  const diag = Math.min(adx, adz);
  const straight = Math.max(adx, adz) - diag;
  const stx = adx >= adz ? sx : 0;
  const stz = adx >= adz ? 0 : sz;
  const out: TileXZ[] = [{ x: ax, z: az }];
  let x = ax;
  let z = az;
  const run = (n: number, ddx: number, ddz: number) => {
    for (let k = 0; k < n; k++) {
      x += ddx;
      z += ddz;
      out.push({ x, z });
    }
  };
  if (diagonalFirst) {
    run(diag, sx, sz);
    run(straight, stx, stz);
  } else {
    run(straight, stx, stz);
    run(diag, sx, sz);
  }
  return out;
}

/** Bir türün karesinde izin verilen dönüş (45° adımı). Farklı türlerin buluştuğu kavşakta büyük olan geçer. */
function allowedTurn(a: TrackTypeDef | null, b: TrackTypeDef | null, c: TrackTypeDef | null): number {
  return Math.max(a?.maxTurn ?? 0, b?.maxTurn ?? 0, c?.maxTurn ?? 0);
}

/**
 * Bir karenin bağlantı maskesi geçerli mi: her bağlantının izinli açıyla bir eşi olmalı.
 * `typeAt` bir karedeki ray türü (planlanan değişiklikler dahil). Sorun yoksa null; varsa
 * izin verilen en büyük dönüş (ileti için).
 */
export function junctionProblem(world: World, i: number, mask: number, typeAt: (j: number) => number): { maxTurn: number } | null {
  const dirs = maskDirs(mask);
  if (dirs.length < 2) return null;
  const W = world.width;
  const x = i % W;
  const z = (i - x) / W;
  const here = trackTypeDef(typeAt(i));
  const near = (d: number) => {
    const nx = x + DIR8_DX[d];
    const nz = z + DIR8_DZ[d];
    return world.inBounds(nx, nz) ? trackTypeDef(typeAt(nz * W + nx)) : null;
  };
  for (const d of dirs) {
    const heading = oppositeDir(d);
    let partner = false;
    for (const e of dirs) {
      if (e === d) continue;
      if (turnSteps(heading, e) <= allowedTurn(here, near(d), near(e))) {
        partner = true;
        break;
      }
    }
    if (!partner) return { maxTurn: here?.maxTurn ?? 0 };
  }
  return null;
}

/**
 * Sürüklenen iki kare arasında güzergâh: düz-sonra-çapraz ya da çapraz-sonra-düz. Başlangıç ve
 * bitiş karesindeki mevcut rayla izinli açıyla birleşen seçenek tercih edilir.
 */
export function preferredTrackPath(world: World, typeId: TrackTypeId, ax: number, az: number, bx: number, bz: number): TileXZ[] {
  const a = trackPath(ax, az, bx, bz, false);
  if (a.length < 3) return a;
  const b = trackPath(ax, az, bx, bz, true);
  const score = (p: TileXZ[]) => {
    let bad = 0;
    for (const [k, prev] of [
      [0, 1],
      [p.length - 1, p.length - 2],
    ] as const) {
      const t = p[k];
      if (!world.inBounds(t.x, t.z)) continue;
      const i = world.idx(t.x, t.z);
      const { type, link } = world.trackLayer(TRACK_TYPES[typeId].level);
      if (!type[i] || !tracksConnect(type[i], typeId)) continue;
      const out = dirTo(t.x, t.z, p[prev].x, p[prev].z);
      const mask = link[i] | bit(out);
      if (junctionProblem(world, i, mask, (j) => (j === i ? typeId : type[j] || typeId))) bad++;
    }
    return bad;
  };
  return score(b) < score(a) ? b : a;
}

/** Eksen yönlerinden biri mi (0: x boyunca → doğu/batı; 1: z boyunca → kuzey/güney). */
function onAxis(d: number, axis: 0 | 1): boolean {
  return axis === 0 ? d === 2 || d === 6 : d === 0 || d === 4;
}

/**
 * Yüzey karesinin bu ray türü için biçimi ve (yönden bağımsız) sorunu: yapı, yol, su, eğim.
 * Yöne bağlı kurallar (köprü ekseni, düz geçit, kavşak) planda ayrıca denetlenir.
 */
function surfaceTile(world: World, i: number, def: TrackTypeDef): { form: TrackForm; problem: string | null } {
  if (world.occupant[i]) return { form: "ground", problem: "Ray bir yapının içinden geçemez." };
  if (world.trackBridge[i]) return { form: "bridge", problem: null };
  if (world.road[i]) {
    if (def.road === "none") return { form: "ground", problem: `${def.name} bir yolun üstüne kurulamaz.` };
    if (def.road === "shared") return { form: "street", problem: null };
    return { form: "viaduct", problem: world.bridge[i] ? "Demiryolu bir yol köprüsünün üstünden geçemez." : null };
  }
  const x = i % world.width;
  const z = (i - x) / world.width;
  if (world.tileMin(x, z) < WET_TILE) return { form: "bridge", problem: def.bridges ? null : `${def.name} suya kurulamaz.` };
  if (world.tileSlope(x, z) > def.maxSlope) return { form: "ground", problem: "Arazi bu ray için fazla dik." };
  return { form: "ground", problem: null };
}

/**
 * Tek bir karenin bu ray türüne uygunluğu (imleç ipucu): sorun yoksa null. Bağlantı, viraj ve
 * köprü kuralları güzergâh sürüklenirken `planTrack` ile denetlenir.
 */
export function trackTileProblem(world: World, x: number, z: number, typeId: TrackTypeId): string | null {
  const def = TRACK_TYPES[typeId];
  if (!world.inBounds(x, z)) return "Harita sınırının dışında.";
  const i = world.idx(x, z);
  if (!world.regions[world.region[i]]?.unlocked) return "Bu ada henüz keşfedilmedi.";
  const cur = world.trackLayer(def.level).type[i];
  if (cur && !tracksConnect(cur, typeId)) return `Burada başka türde bir ray var (${trackTypeDef(cur)?.name ?? "ray"}).`;
  return def.level === 1 ? null : surfaceTile(world, i, def).problem;
}

/** Planın güzergâh uzunluğu (m): kenar komşusu 100 m, köşe komşusu 141,4 m. */
export function trackPlanMeters(plan: TrackPlan): number {
  let m = 0;
  for (let k = 1; k < plan.tiles.length; k++) {
    const d = dirTo(plan.tiles[k - 1].x, plan.tiles[k - 1].z, plan.tiles[k].x, plan.tiles[k].z);
    if (d >= 0) m += stepMeters(d);
  }
  return m;
}

/**
 * Plan uygulanırsa aylık ray bakımının artışı (₺/ay): simülasyonun ay sonunda kare başına
 * düştüğü tutarla aynı kurallar (`trackTileUpkeep`): ray türü + köprü ya da yol üstü geçit.
 */
export function trackPlanUpkeep(world: World, plan: TrackPlan): number {
  const def = TRACK_TYPES[plan.type];
  const bridgeType = new Map<number, BridgeTypeId>();
  for (const b of plan.bridges) for (const tile of b.tiles) bridgeType.set(tile, b.type);
  const layer = world.trackLayer(plan.level);
  let v = 0;
  for (const t of plan.tiles) {
    if (!world.inBounds(t.x, t.z)) continue;
    const i = world.idx(t.x, t.z);
    if (t.kind === "new") {
      v += def.upkeepPerTile;
      const bt = bridgeType.get(i);
      if (bt) v += BRIDGE_TYPES[bt].upkeepPerTile;
      else if (t.form === "viaduct") v += VIADUCT_UPKEEP_PER_TILE;
    } else if (t.kind === "change") {
      v += def.upkeepPerTile - (trackTypeDef(layer.type[i])?.upkeepPerTile ?? 0);
    }
  }
  return v;
}

/**
 * Ray planı. Güzergâh boyunca yeni ray kareleri kurulur, mevcut aynı aileden raya bağlanılır
 * (tür farklıysa çevrilir: yükseltme farkı ödenir), su ray köprüsüyle, demiryolunda yol düz bir
 * geçitle geçilir. Plan dünyayı değiştirmez.
 */
export function planTrack(world: World, path: TileXZ[], typeId: TrackTypeId, money: number, unlimited: boolean): TrackPlan {
  const def = TRACK_TYPES[typeId];
  const level = def.level;
  const layer = world.trackLayer(level);
  const plan: TrackPlan = {
    type: typeId,
    level,
    tiles: [],
    ok: false,
    reason: null,
    unaffordable: false,
    newTiles: 0,
    changedTiles: 0,
    newLinks: 0,
    bridgeTiles: 0,
    viaductTiles: 0,
    bridges: [],
    treesCleared: 0,
    cost: 0,
  };
  let reason: string | null = null;
  const fail = (r: string) => {
    reason ??= r;
  };
  // Art arda aynı kareler tekleşir; güzergâh komşu karelerden oluşmalı ve kendini kesmemeli.
  const pts: TileXZ[] = [];
  for (const p of path) {
    const last = pts[pts.length - 1];
    if (last && last.x === p.x && last.z === p.z) continue;
    pts.push(p);
  }
  const n = pts.length;
  if (n < 2) {
    plan.reason = "Ray çizmek için en az iki kare sürükle.";
    plan.tiles = pts.map((p) => ({ ...p, ok: false, kind: "new", form: level ? "tunnel" : "ground", addLinks: 0 }));
    return plan;
  }
  const W = world.width;
  const seen = new Set<number>();
  for (let k = 0; k < n; k++) {
    if (k > 0 && dirTo(pts[k - 1].x, pts[k - 1].z, pts[k].x, pts[k].z) < 0) fail("Ray güzergâhı kopuk.");
    if (world.inBounds(pts[k].x, pts[k].z)) {
      const i = world.idx(pts[k].x, pts[k].z);
      if (seen.has(i)) fail("Ray güzergâhı kendini kesemez.");
      seen.add(i);
    }
  }

  const planned = new Map<number, number>(); // kare → plandaki dizin
  let trees = 0;
  for (let k = 0; k < n; k++) {
    const { x, z } = pts[k];
    const din = k > 0 ? dirTo(pts[k - 1].x, pts[k - 1].z, x, z) : -1;
    const dout = k < n - 1 ? dirTo(x, z, pts[k + 1].x, pts[k + 1].z) : -1;
    let links = 0;
    if (din >= 0) links |= bit(oppositeDir(din));
    if (dout >= 0) links |= bit(dout);
    const tile: TrackTilePlan = { x, z, ok: true, kind: "new", form: level ? "tunnel" : "ground", addLinks: links };
    plan.tiles.push(tile);
    if (!world.inBounds(x, z)) {
      tile.ok = false;
      fail("Harita sınırının dışında.");
      continue;
    }
    const i = world.idx(x, z);
    planned.set(i, k);
    const bad = (r: string) => {
      tile.ok = false;
      fail(r);
    };
    if (!world.regions[world.region[i]]?.unlocked) {
      bad("Bu ada henüz keşfedilmedi.");
      continue;
    }
    const cur = layer.type[i];
    if (cur) {
      if (!tracksConnect(cur, typeId)) {
        bad(`Burada başka türde bir ray var (${trackTypeDef(cur)?.name ?? "ray"}).`);
        continue;
      }
      // Aynı ailede başka tür: ray boyunca sürüklenirse türü değişir; güzergâh bu kareye yeni bir yönden
      // giriyor ya da çıkıyorsa (kavşak, kesişme, kola bağlanma) kare türünü korur, yalnızca bağlanır.
      // Böylece pistin ortasına bağlanan taksi yolu pisti bölmez.
      tile.kind = cur === typeId || links & ~layer.link[i] ? "existing" : "change";
    }
    if (level === 1) continue;
    const alongDirs = [din, dout].filter((d) => d >= 0);
    const surface = surfaceTile(world, i, def);
    tile.form = surface.form;
    if (surface.problem) {
      bad(surface.problem);
    } else if (surface.form === "bridge" && world.trackBridge[i]) {
      const axis = bridgeAxisOf(world.trackBridge[i]);
      if (!alongDirs.every((d) => onAxis(d, axis))) bad("Ray köprüsüne yalnızca köprü boyunca bağlanılır.");
    } else if (surface.form === "street") {
      if (world.bridge[i] && !alongDirs.every((d) => onAxis(d, bridgeAxisOf(world.bridge[i])))) bad("Tramvay köprüde yalnızca köprü boyunca gidebilir.");
    } else if (surface.form === "viaduct") {
      if (din < 0 || dout < 0 || din !== dout) bad("Demiryolu yolun üstünden yalnızca düz bir geçitle geçer: geçidin iki ucu yolun dışında olmalı.");
    } else if (surface.form === "ground" && tile.kind === "new") {
      trees += world.treeCount[i];
    }
  }

  // Yeni ray köprüleri: art arda ıslak kareler düz bir açıklık olmalı, iki ucu karada.
  for (let k = 0; k < n; k++) {
    const t = plan.tiles[k];
    if (t.form !== "bridge" || t.kind !== "new" || !t.ok) continue;
    let e = k;
    while (e + 1 < n && plan.tiles[e + 1].form === "bridge" && plan.tiles[e + 1].kind === "new") e++;
    const before = plan.tiles[k - 1];
    const after = plan.tiles[e + 1];
    const okEnd = (p: TrackTilePlan | undefined) => !!p && p.ok && (p.form === "ground" || p.form === "street");
    const dirs: number[] = [];
    for (let s = Math.max(0, k - 1); s < Math.min(n - 1, e + 1); s++) dirs.push(dirTo(pts[s].x, pts[s].z, pts[s + 1].x, pts[s + 1].z));
    const L = e - k + 1;
    const fits = BRIDGE_TYPE_ORDER.find((b) => BRIDGE_TYPES[b].maxSpan >= L);
    const markBad = (r: string) => {
      for (let s = k; s <= e; s++) plan.tiles[s].ok = false;
      fail(r);
    };
    if (!okEnd(before) || !okEnd(after)) markBad("Ray köprüsünün iki ucu da karada olmalı.");
    else if (isDiagonalDir(dirs[0]) || !dirs.every((d) => d === dirs[0])) markBad("Ray köprüsü suyu düz bir çizgide (kuzey–güney ya da doğu–batı) geçmeli.");
    else if (!fits) markBad(`Ray köprüsü en çok ${BRIDGE_TYPES[BRIDGE_TYPE_ORDER[BRIDGE_TYPE_ORDER.length - 1]].maxSpan} kare suyu geçebilir.`);
    else {
      const tiles: number[] = [];
      for (let s = k; s <= e; s++) tiles.push(world.idx(pts[s].x, pts[s].z));
      plan.bridges.push({ tiles, axis: dirs[0] === 2 || dirs[0] === 6 ? 0 : 1, type: fits });
    }
    k = e;
  }

  // Bağlantılar: yeni bağlantı sayısı ve çapraz rayların kesişmesi.
  const added = new Map<number, number>();
  for (const t of plan.tiles) {
    if (!world.inBounds(t.x, t.z)) continue;
    const i = world.idx(t.x, t.z);
    added.set(i, (added.get(i) ?? 0) | t.addLinks);
  }
  const linkAt = (j: number) => layer.link[j] | (added.get(j) ?? 0);
  const typeAt = (j: number) => (planned.has(j) && plan.tiles[planned.get(j)!].kind !== "existing" ? typeId : layer.type[j] || (planned.has(j) ? typeId : 0));
  for (let k = 0; k + 1 < n; k++) {
    const a = pts[k];
    const b = pts[k + 1];
    if (!world.inBounds(a.x, a.z) || !world.inBounds(b.x, b.z)) continue;
    const d = dirTo(a.x, a.z, b.x, b.z);
    if (d < 0) continue;
    const ia = world.idx(a.x, a.z);
    const ib = world.idx(b.x, b.z);
    if (!(layer.link[ia] & bit(d)) || !(layer.link[ib] & bit(oppositeDir(d)))) plan.newLinks++;
    if (isDiagonalDir(d)) {
      const cx = a.x + DIR8_DX[d];
      const cz = a.z;
      const ex = a.x;
      const ez = a.z + DIR8_DZ[d];
      if (world.inBounds(cx, cz) && world.inBounds(ex, ez)) {
        const c = cz * W + cx;
        if (typeAt(c) && linkAt(c) & bit(dirTo(cx, cz, ex, ez))) {
          plan.tiles[k].ok = false;
          plan.tiles[k + 1].ok = false;
          fail("Çapraz iki ray birbirini kesemez.");
        }
      }
    }
  }
  // Kavşak ve viraj kuralı; geçitlerde ve köprülerde ray düz kalmalı.
  for (const t of plan.tiles) {
    if (!t.ok || !world.inBounds(t.x, t.z)) continue;
    const i = world.idx(t.x, t.z);
    const mask = linkAt(i);
    const jp = junctionProblem(world, i, mask, typeAt);
    if (jp) {
      t.ok = false;
      fail(jp.maxTurn === 0 ? `${def.name} düz olmalı: bu karede dönülemez.` : `Viraj çok keskin: ${def.name.toLocaleLowerCase("tr")} bir karede en çok ${jp.maxTurn * 45}° döner.`);
      continue;
    }
    if (t.form === "viaduct" && !isStraightMask(mask)) {
      t.ok = false;
      fail("Yol üstü geçitte demiryolu düz gitmeli; kavşak ya da viraj olamaz.");
    } else if ((t.form === "bridge" || (t.form === "street" && world.bridge[i])) && plan.level === 0) {
      const code = t.form === "street" ? world.bridge[i] : world.trackBridge[i];
      if (code && !maskDirs(mask).every((d) => onAxis(d, bridgeAxisOf(code)))) {
        t.ok = false;
        fail("Köprüde ray yalnızca köprü boyunca gider.");
      }
    }
  }

  // Bedel.
  let cost = 0;
  const bridgeType = new Map<number, BridgeTypeId>();
  for (const b of plan.bridges) for (const tile of b.tiles) bridgeType.set(tile, b.type);
  for (const t of plan.tiles) {
    if (!world.inBounds(t.x, t.z)) continue;
    const i = world.idx(t.x, t.z);
    if (t.kind === "new") {
      plan.newTiles++;
      cost += def.costPerTile;
      if (t.form === "viaduct") {
        plan.viaductTiles++;
        cost += VIADUCT_COST_PER_TILE;
      }
      const bt = bridgeType.get(i);
      if (bt) {
        plan.bridgeTiles++;
        cost += BRIDGE_TYPES[bt].costPerTile;
      }
    } else if (t.kind === "change") {
      plan.changedTiles++;
      cost += Math.max(0, def.costPerTile - (trackTypeDef(layer.type[i])?.costPerTile ?? 0));
    }
  }
  plan.treesCleared = trees;
  cost += trees * BALANCE.treeClear;
  plan.cost = cost;
  if (!reason && plan.newTiles === 0 && plan.changedTiles === 0 && plan.newLinks === 0) reason = `Bu güzergâhta zaten ${def.name.toLocaleLowerCase("tr")} var.`;
  if (!reason && !unlimited && cost > money) {
    plan.unaffordable = true;
    reason = "Bütçe yetersiz.";
  }
  plan.reason = reason;
  plan.ok = reason === null;
  return plan;
}

export function applyTrack(world: World, plan: TrackPlan): Rect | null {
  if (!plan.ok) return null;
  const layer = world.trackLayer(plan.level);
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    const i = world.idx(t.x, t.z);
    if (t.kind === "new") {
      if (layer.type[i]) continue;
      layer.type[i] = plan.type;
      if (plan.level === 0) {
        world.lockTileVertices(t.x, t.z, 1);
        if (t.form === "ground") world.treeCount[i] = 0;
      }
    } else if (t.kind === "change") {
      layer.type[i] = plan.type;
    }
    layer.link[i] |= t.addLinks;
    rect = rectUnion(rect, { x0: t.x, z0: t.z, x1: t.x, z1: t.z });
  }
  for (const b of plan.bridges) {
    const code = bridgeCode(b.type, b.axis);
    for (const tile of b.tiles) {
      world.trackBridge[tile] = code;
      world.treeCount[tile] = 0;
    }
  }
  return rect;
}

// ───────────── Kaldırma ─────────────

export interface TrackRemovalPlan {
  level: TrackLevel;
  tiles: TileXZ[];
  /** Bunlardan kaçı ray köprüsü karesi (köprünün tamamı birlikte kaldırılır). */
  bridgeTiles: number;
  refund: number;
}

/** Bir ray karesinin yapım değeri (köprü ve geçit dahil). */
export function trackTileValue(world: World, level: TrackLevel, i: number): number {
  const layer = world.trackLayer(level);
  const def = trackTypeDef(layer.type[i]);
  if (!def) return 0;
  let v = def.costPerTile;
  if (level === 0) {
    if (world.trackBridge[i]) v += bridgeTileCost(world.trackBridge[i]);
    else if (world.road[i] && def.road === "viaduct") v += VIADUCT_COST_PER_TILE;
  }
  return v;
}

/** Bir ray karesinin aylık bakımı (₺): ray türü + ray köprüsü ya da yol üstü geçit. */
export function trackTileUpkeep(world: World, level: TrackLevel, i: number): number {
  const layer = level === 0 ? world.track : world.tunnel;
  const def = trackTypeDef(layer[i]);
  if (!def) return 0;
  let v = def.upkeepPerTile;
  if (level === 0) {
    const bt = bridgeTypeOf(world.trackBridge[i]);
    if (bt) v += BRIDGE_TYPES[bt].upkeepPerTile;
    else if (world.road[i] && def.road === "viaduct") v += VIADUCT_UPKEEP_PER_TILE;
  }
  return v;
}

/**
 * Kaldırma planı (yalnızca seçilen katman). Güzergâh bir ray köprüsüne değerse köprünün bütün
 * açıklığı kaldırılır: yarım köprü bırakılmaz.
 */
export function planTrackRemoval(world: World, path: TileXZ[], level: TrackLevel): TrackRemovalPlan {
  const layer = world.trackLayer(level);
  const tiles: TileXZ[] = [];
  const seen = new Set<number>();
  let bridgeTiles = 0;
  let value = 0;
  const add = (x: number, z: number) => {
    const i = world.idx(x, z);
    if (seen.has(i) || !layer.type[i]) return;
    seen.add(i);
    tiles.push({ x, z });
    value += trackTileValue(world, level, i);
    if (level === 0 && world.trackBridge[i]) bridgeTiles++;
  };
  for (const p of path) {
    if (!world.inBounds(p.x, p.z)) continue;
    const i = world.idx(p.x, p.z);
    if (seen.has(i) || !layer.type[i] || !world.regions[world.region[i]]?.unlocked) continue;
    if (level === 0 && world.trackBridge[i]) {
      const span = bridgeSpanAt(world, p.x, p.z, world.trackBridge);
      if (span) for (const t of span.tiles) add(t % world.width, Math.floor(t / world.width));
      continue;
    }
    add(p.x, p.z);
  }
  return { level, tiles, bridgeTiles, refund: Math.round(value * BALANCE.roadRefund) };
}

/** Bir ray karesini siler; komşuların bu kareye bakan bağlantıları da silinir. */
export function clearTrackTile(world: World, level: TrackLevel, x: number, z: number): void {
  const layer = world.trackLayer(level);
  const i = world.idx(x, z);
  if (!layer.type[i]) return;
  layer.type[i] = 0;
  layer.link[i] = 0;
  if (level === 0) {
    world.trackBridge[i] = 0;
    world.lockTileVertices(x, z, -1);
  }
  for (let d = 0; d < 8; d++) {
    const nx = x + DIR8_DX[d];
    const nz = z + DIR8_DZ[d];
    if (world.inBounds(nx, nz)) layer.link[world.idx(nx, nz)] &= ~bit(oppositeDir(d));
  }
}

export function applyTrackRemoval(world: World, plan: TrackRemovalPlan): Rect | null {
  let rect: Rect | null = null;
  for (const t of plan.tiles) {
    clearTrackTile(world, plan.level, t.x, t.z);
    rect = rectUnion(rect, { x0: t.x - 1, z0: t.z - 1, x1: t.x + 1, z1: t.z + 1 });
  }
  return rect;
}

/** Katmandaki ray karesi sayısı (tür başına). */
export function countTrack(world: World, level: TrackLevel): Map<TrackTypeId, number> {
  const out = new Map<TrackTypeId, number>();
  const { type } = world.trackLayer(level);
  for (let i = 0; i < type.length; i++) {
    const t = type[i];
    if (t) out.set(t as TrackTypeId, (out.get(t as TrackTypeId) ?? 0) + 1);
  }
  return out;
}

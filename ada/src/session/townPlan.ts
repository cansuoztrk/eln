import { getBuildingDef } from "../game/catalog/buildings";
import type { Rotation } from "../game/core/math";
import type { Game } from "../game/game";
import { anchorFromCenter, autoRotation } from "../game/rules/placement";
import { deserializeGame, serializeGame } from "../game/save/serialize";

/**
 * Yalnızca uçtan uca testler için (test kancası `?test` adresinde kurulur): inşa aracının
 * yerleşim hesabı ve ulaşım senaryosu için uygun kıyı yeri. Asıl oyuna dokunmaz; denemeler
 * oyunun bir kopyasında yapılır.
 */

export interface Placement {
  ok: boolean;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: Rotation;
  earthwork: number;
  trees: number;
  reason: string | null;
}

export interface PlanOptions {
  /** İnşa aracı yapının ön cephesini kendiliğinden yola/denize çeviriyor mu (ayar). */
  autoRotate: boolean;
  /** Seçili yön (R ile döndürülen). */
  buildRot: Rotation;
}

/** İnşa aracının bu kareye gelince yapacağı yerleşim: aynı yönlendirme, aynı köşe hesabı, aynı denetim. */
export function toolPlacement(g: Game, defId: string, cx: number, cz: number, autoRotate: boolean, buildRot: Rotation): Placement {
  const def = getBuildingDef(defId);
  const rot = autoRotate ? autoRotation(g.world, def, cx, cz, buildRot) : buildRot;
  const { x, z } = anchorFromCenter(def, rot, cx, cz);
  const c = g.checkBuilding(defId, x, z, rot);
  return { ok: c.ok, x, z, w: c.w, d: c.d, rot, earthwork: c.earthworkCost, trees: c.treesCleared, reason: c.reason ?? null };
}

export interface TownSpot {
  /** İnşa aracının üzerine getirileceği kare (yapının merkez karesi; 2×2'de sol üst). */
  cx: number;
  cz: number;
}

export interface TownSegment {
  ax: number;
  az: number;
  bx: number;
  bz: number;
}

export interface TownPlan {
  houses: TownSpot[];
  turbine: TownSpot;
  pump: TownSpot;
  office: TownSpot;
  hospital: TownSpot;
  stops: TownSpot[];
  terminals: TownSpot[];
  road: TownSegment;
  connector: TownSegment;
  /** Yerleşimin ortası (kamera için). */
  center: { x: number; z: number };
}

/** Yerel çerçeve: u ana yol boyunca (0..16), v denize doğru (yol v = 0, kıyı tarafı v > 0). */
export interface TownFrame {
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
}

const TOWN_LENGTH = 17;
/** [u, v, boyut]: kara tarafındaki yapıların yerel en küçük köşesi ve kare boyu. */
const TOWN_LAYOUT = {
  houses: [
    [1, -1, 1],
    [2, -1, 1],
    [3, -1, 1],
  ],
  turbine: [5, -1, 1],
  pump: [6, -2, 2],
  office: [8, -3, 2],
  hospital: [12, -3, 3],
} as const;
/** Ofisi ana yola bağlayan yol (u sabit, v 0 → −3): ana yolla T kavşağı yapar. */
const CONNECTOR_U = 10;

/** Kıyı tarafının seçimi: terminallerin ve durakların yol boyunca konumu (v = 1'de). */
export interface TownShore {
  terminals: [number, number];
  stops: [number, number];
}

function townTile(f: TownFrame, u: number, v: number): { x: number; z: number } {
  return { x: f.ox + u * f.ux + v * f.vx, z: f.oz + u * f.uz + v * f.vz };
}

function townSpot(f: TownFrame, item: readonly [number, number, number]): TownSpot & { x: number; z: number } {
  const [u, v, size] = item;
  const a = townTile(f, u, v);
  const b = townTile(f, u + size - 1, v + size - 1);
  const x = Math.min(a.x, b.x);
  const z = Math.min(a.z, b.z);
  const half = Math.floor((size - 1) / 2);
  return { cx: x + half, cz: z + half, x, z };
}

function townSegment(f: TownFrame, u0: number, v0: number, u1: number, v1: number): TownSegment {
  const a = townTile(f, u0, v0);
  const b = townTile(f, u1, v1);
  return { ax: a.x, az: a.z, bx: b.x, bz: b.z };
}

/**
 * Ucuz ön eleme: ana yol ve kara tarafındaki yapıların kareleri kuru; kıyı tarafında (v = 1)
 * arka sırası karada, önü (v = 3) deniz olan en az iki terminal yeri ve iki durak yeri. Terminaller
 * birbirinden en az dört kare uzakta (en uçtakiler seçilir); duraklar evlerin ve hastanenin önüne
 * en yakın boş kuru kareler.
 */
export function townPrefilter(g: Game, f: TownFrame): TownShore | null {
  const w = g.world;
  const free = (u: number, v: number) => {
    const t = townTile(f, u, v);
    if (!w.inBounds(t.x, t.z)) return false;
    const i = w.idx(t.x, t.z);
    return !!w.regions[w.region[i]]?.unlocked && !w.occupant[i] && !w.road[i];
  };
  const dry = (u: number, v: number) => {
    const t = townTile(f, u, v);
    return free(u, v) && !w.isWater(t.x, t.z) && w.tileMin(t.x, t.z) >= 0.1;
  };
  const wet = (u: number, v: number) => {
    const t = townTile(f, u, v);
    return w.inBounds(t.x, t.z) && w.isWater(t.x, t.z);
  };
  for (let u = 0; u < TOWN_LENGTH; u++) if (!dry(u, 0)) return null;
  const inland: [number, number][] = [];
  for (const [u, v, size] of [...TOWN_LAYOUT.houses, TOWN_LAYOUT.turbine, TOWN_LAYOUT.pump, TOWN_LAYOUT.office, TOWN_LAYOUT.hospital]) {
    for (let a = 0; a < size; a++) for (let b = 0; b < size; b++) inland.push([u + a, v + b]);
  }
  for (let v = -3; v <= -1; v++) inland.push([CONNECTOR_U, v]);
  for (const [u, v] of inland) if (!dry(u, v)) return null;
  // Eğim: yerleşimlerin düzleştirme sınırları için kaba ön eleme.
  let lo = Infinity;
  let hi = -Infinity;
  for (const [u, v] of [...inland, ...Array.from({ length: TOWN_LENGTH }, (_, u) => [u, 0] as [number, number])]) {
    const t = townTile(f, u, v);
    const h = w.tileAvg(t.x, t.z);
    lo = Math.min(lo, h);
    hi = Math.max(hi, h);
  }
  if (hi - lo > 1.2) return null;
  const piers: number[] = [];
  for (let u = 0; u + 1 < TOWN_LENGTH; u++) {
    const back = free(u, 1) && free(u + 1, 1) && !wet(u, 1) && !wet(u + 1, 1);
    if (back && free(u, 2) && free(u + 1, 2) && wet(u, 3) && wet(u + 1, 3)) piers.push(u);
  }
  if (piers.length < 2) return null;
  const t1 = piers[0];
  const t2 = piers[piers.length - 1];
  if (t2 - t1 < 4) return null;
  const taken = (u: number) => (u >= t1 && u <= t1 + 1) || (u >= t2 && u <= t2 + 1);
  const pick = (target: number, not: number) => {
    let best = -1;
    for (let u = 0; u < TOWN_LENGTH; u++) {
      if (taken(u) || !dry(u, 1) || Math.abs(u - not) < 4) continue;
      if (best < 0 || Math.abs(u - target) < Math.abs(best - target)) best = u;
    }
    return best;
  };
  const b1 = pick(3, -100);
  const b2 = b1 < 0 ? -1 : pick(13, b1);
  if (b1 < 0 || b2 < 0) return null;
  return { terminals: [t1, t2], stops: [Math.min(b1, b2), Math.max(b1, b2)] };
}

/** Senaryonun bütün adımlarını oyunun kopyasında sırayla dener. */
export function townValidate(g: Game, f: TownFrame, shore: TownShore, opts: PlanOptions, why?: (stage: string) => void): TownPlan | null {
  const copy = deserializeGame(serializeGame(g, null)).game;
  const ids: number[] = [];
  const fail = (stage: string): null => {
    why?.(stage);
    return null;
  };
  const place = (defId: string, item: readonly [number, number, number]): TownSpot | null => {
    const s = townSpot(f, item);
    const p = toolPlacement(copy, defId, s.cx, s.cz, opts.autoRotate, opts.buildRot);
    if (!p.ok) return fail(`${defId}: ${p.reason}`);
    if (p.x !== s.x || p.z !== s.z) return fail(`${defId}: köşe kaydı`);
    const r = copy.placeBuilding(defId, p.x, p.z, p.rot);
    if (!r.ok || !r.building) return fail(`${defId}: ${r.message}`);
    ids.push(r.building.id);
    return { cx: s.cx, cz: s.cz };
  };
  const houses: TownSpot[] = [];
  for (const h of TOWN_LAYOUT.houses) {
    const s = place("house", h);
    if (!s) return null;
    houses.push(s);
  }
  const turbine = place("wind_turbine", TOWN_LAYOUT.turbine);
  const pump = turbine && place("water_pump", TOWN_LAYOUT.pump);
  const office = pump && place("office", TOWN_LAYOUT.office);
  if (!turbine || !pump || !office) return null;
  const road = townSegment(f, 0, 0, TOWN_LENGTH - 1, 0);
  if (!copy.buildRoad(road.ax, road.az, road.bx, road.bz, 1).ok) return fail("ana yol");
  const connector = townSegment(f, CONNECTOR_U, 0, CONNECTOR_U, -3);
  if (!copy.buildRoad(connector.ax, connector.az, connector.bx, connector.bz, 1).ok) return fail("bağlantı yolu");
  for (const kind of ["power", "water"] as const) if (!copy.buildNetwork(kind, road.ax, road.az, road.bx, road.bz).ok) return fail(`şebeke ${kind}`);
  const hospital = place("hospital", TOWN_LAYOUT.hospital);
  if (!hospital) return null;
  const stops: TownSpot[] = [];
  for (const u of shore.stops) {
    const s = place("bus_stop", [u, 1, 1]);
    if (!s) return null;
    stops.push(s);
  }
  const terminals: TownSpot[] = [];
  for (const u of shore.terminals) {
    const s = place("ferry_terminal", [u, 1, 2]);
    if (!s) return null;
    terminals.push(s);
  }
  copy.sim.refresh();
  for (const id of ids) {
    if (!copy.sim.city.sims.get(id)?.active) return fail(`çalışmıyor ${copy.world.buildings.get(id)?.defId}`);
    if (!copy.sim.transport.accessOf(id)) return fail(`yola bağlı değil ${copy.world.buildings.get(id)?.defId}`);
  }
  const n = ids.length;
  const busStops = [ids[n - 4], ids[n - 3]];
  const piers = [ids[n - 2], ids[n - 1]];
  const bus = copy.previewLine({ mode: "bus", stops: busStops, loop: false });
  if (!bus.ok) return fail(`otobüs hattı: ${bus.problems[0]}`);
  const ferry = copy.previewLine({ mode: "ferry", stops: piers, loop: false });
  if (!ferry.ok) return fail(`feribot hattı: ${ferry.problems[0]}`);
  const mid = townTile(f, Math.floor(TOWN_LENGTH / 2), 0);
  return { houses, turbine, pump, office, hospital, stops, terminals, road, connector, center: mid };
}

export function planTown(g: Game, cx: number, cz: number, opts: PlanOptions): TownPlan | null {
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let tried = 0;
  const limit = Math.max(g.world.width, g.world.height);
  for (let r = 0; r <= limit; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (const [ux, uz] of dirs) {
          for (const side of [1, -1]) {
            const f: TownFrame = { ox: cx + dx, oz: cz + dz, ux, uz, vx: -uz * side, vz: ux * side };
            const shore = townPrefilter(g, f);
            if (!shore) continue;
            const plan = townValidate(g, f, shore, opts);
            if (plan) return plan;
            if (++tried >= 80) return null;
          }
        }
      }
    }
  }
  return null;
}


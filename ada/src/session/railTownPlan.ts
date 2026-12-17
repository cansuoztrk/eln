import type { AircraftId } from "../game/catalog/air";
import { CATEGORIES, getBuildingDef } from "../game/catalog/buildings";
import { TRACK_BY_KEY, TRACK_TYPES, type TrackTypeKey } from "../game/catalog/rail";
import type { LineModeId } from "../game/catalog/transport";
import type { Rotation } from "../game/core/math";
import type { Game } from "../game/game";
import { autoRotation } from "../game/rules/placement";
import { ROAD_MAX_SLOPE } from "../game/rules/roads";
import { deserializeGame, serializeGame } from "../game/save/serialize";
import type { NetworkKind } from "../game/sim/networks";
import type { World } from "../game/world/world";
import type { PlanOptions } from "./townPlan";

/**
 * Yalnızca uçtan uca testler için (test kancası `?test` adresinde kurulur): Aşama 4 senaryosunun
 * yerleşimi (26 × 19 kare). Kasabanın ana yolu boyunca konutlar, tramvay (yolda) ve metro (yapıların
 * altında); kasabanın arkasında banliyö ve hızlı tren koridoru; koridorun öbür yanında, kasabaya yolla
 * bağlanmayan havalimanı bölgesi (istasyonlar, ofisler, terminal, kule, park yeri, taksi yolları, pist).
 * Bölgeye yalnızca trenle gidilir. Bütün adımlar (hatlar dahil) oyunun bir kopyasında testteki sırayla
 * denenir; asıl oyuna dokunulmaz.
 *
 * Yerel çerçeve: u yollar boyunca, v onlara dik (v = 0 kasabanın yolu, v = 3 koridor, v = 6 bölgenin
 * yolu, v = 15 pist).
 */

export interface RailTownFrame {
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
}

/** Ön cephenin baktığı yerel yön. */
type Face = "u+" | "u-" | "v+" | "v-";

interface BuildStep {
  kind: "build";
  key: string;
  defId: string;
  /** Yerel en küçük köşe. */
  u: number;
  v: number;
  face: Face;
}

interface RoadStep {
  kind: "road";
  key: string;
  a: [number, number];
  b: [number, number];
}

interface TrackStep {
  kind: "track";
  key: string;
  track: TrackTypeKey;
  a: [number, number];
  b: [number, number];
}

interface NetworkStep {
  kind: "network";
  key: string;
  net: NetworkKind;
  a: [number, number];
  b: [number, number];
}

/** Hat bu noktada kurulur (`RAIL_TOWN_LINES` içindeki anahtarıyla). */
interface LineStep {
  kind: "line";
  key: string;
}

export type RailTownStep = BuildStep | RoadStep | TrackStep | NetworkStep | LineStep;

export interface RailTownLine {
  key: string;
  name: string;
  mode: LineModeId;
  stops: string[];
  vehicles: number;
  headway?: number;
  aircraft?: AircraftId;
  virtual?: string;
}

/** Dünyanın sayımları (test kancasının `state()` alanlarıyla aynı): yapılar, yol, şebeke ve ray türüne göre ray kareleri. */
export interface WorldCounts {
  buildings: number;
  roadTiles: number;
  powerTiles: number;
  pipeTiles: number;
  /** Ray türünün anahtarı → kare (yüzey ve tünel katmanı). */
  trackTiles: Record<string, number>;
}

export function worldCounts(w: World): WorldCounts {
  const count = (a: ArrayLike<number>) => {
    let n = 0;
    for (let i = 0; i < a.length; i++) if (a[i]) n++;
    return n;
  };
  const trackTiles: Record<string, number> = {};
  for (const level of [0, 1] as const) {
    for (const v of w.trackLayer(level).type) {
      if (!v) continue;
      const key = TRACK_TYPES[v as keyof typeof TRACK_TYPES]?.key ?? String(v);
      trackTiles[key] = (trackTiles[key] ?? 0) + 1;
    }
  }
  return { buildings: w.buildings.size, roadTiles: count(w.road), powerTiles: count(w.power), pipeTiles: count(w.pipes), trackTiles };
}

/** Planın bir adımı dünya koordinatlarında (test bunu oyuncunun araçlarıyla yapar). `after`: adımdan sonra dünyanın sayımları. */
export type RailTownAction = (
  | {
      kind: "build";
      key: string;
      defId: string;
      /** Yapının adı (ayrıntı panelinin başlığı). */
      name: string;
      /** İnşa menüsündeki sekmenin adı. */
      tab: string;
      x: number;
      z: number;
      w: number;
      d: number;
      rot: Rotation;
      cx: number;
      cz: number;
      /** Otomatik yönlendirme bu yönü kendiliğinden seçmiyorsa test "Döndür" ile bu yöne getirir. */
      turn: Rotation | null;
    }
  | { kind: "road" | "network"; key: string; net?: NetworkKind; ax: number; az: number; bx: number; bz: number; tiles: number }
  | { kind: "track"; key: string; track: TrackTypeKey; tab: string; ax: number; az: number; bx: number; bz: number; tiles: number }
  | {
      kind: "line";
      key: string;
      name: string;
      mode: LineModeId;
      /** Durakların yapı anahtarları ve testin dokunacağı merkez kareleri. */
      stops: { key: string; cx: number; cz: number }[];
      vehicles: number;
      headway: number | null;
      aircraft: AircraftId | null;
      virtual: string | null;
    }
) & { after: WorldCounts };

export interface RailTownPlan {
  frame: RailTownFrame;
  actions: RailTownAction[];
  /** Kasabanın ve havalimanı bölgesinin ortası (kamera için). */
  town: { x: number; z: number };
  airport: { x: number; z: number };
}

const b = (key: string, defId: string, u: number, v: number, face: Face): BuildStep => ({ kind: "build", key, defId, u, v, face });
const road = (key: string, a: [number, number], bb: [number, number]): RoadStep => ({ kind: "road", key, a, b: bb });
const track = (key: string, t: TrackTypeKey, a: [number, number], bb: [number, number]): TrackStep => ({ kind: "track", key, track: t, a, b: bb });
const net = (key: string, n: NetworkKind, a: [number, number], bb: [number, number]): NetworkStep => ({ kind: "network", key, net: n, a, b: bb });
const line = (key: string): LineStep => ({ kind: "line", key });

/** Senaryonun adımları, testteki sırayla. */
export const RAIL_TOWN_STEPS: readonly RailTownStep[] = [
  // 2. Konut bölgesi: iki gökdelen ve üç apartman; su pompası ve güneş tarlası.
  b("pump", "water_pump", 0, -2, "v+"),
  b("solar", "solar_farm", 2, -3, "v+"),
  b("tower1", "skyscraper", 5, -2, "v+"),
  b("tower2", "skyscraper", 18, -2, "v+"),
  b("home1", "apartment", 10, -2, "v+"),
  b("home2", "apartment", 5, 1, "v-"),
  b("home3", "apartment", 7, 1, "v-"),
  // 3. İş merkezleri: havalimanı bölgesinde iki ofis (kasabaya yolla bağlı değil).
  b("office1", "office", 19, 7, "v-"),
  b("office2", "office", 21, 7, "v-"),
  // 4. Yol ağı: kasabanın ana yolu ve havalimanı bölgesinin yolu; yol boyunca elektrik ve su.
  road("main", [0, 0], [25, 0]),
  road("airportRoad", [0, 6], [25, 6]),
  net("power", "power", [0, 0], [25, 0]),
  net("water", "water", [0, 0], [25, 0]),
  b("airportPump", "water_pump", 9, 7, "v-"),
  b("airportTurbine", "wind_turbine", 11, 7, "v-"),
  net("airportPower", "power", [0, 6], [25, 6]),
  net("airportWater", "water", [0, 6], [25, 6]),
  // 5. Tramvay rayları: yolda çift hat.
  track("tram", "tram", [0, 0], [25, 0]),
  // 6. Tramvay durakları ve depo.
  b("tramStop1", "tram_stop", 7, -1, "v+"),
  b("tramStop2", "tram_stop", 22, -1, "v+"),
  b("tramDepot", "tram_depot", 1, 1, "v-"),
  // 7–8. Tramvay hattı (aracı hat kurulurken satın alınır).
  line("tram"),
  // 10. Metro: iki yer altı istasyonu, giriş, depo.
  b("metro1", "metro_station", 8, -1, "v+"),
  b("metro2", "metro_station", 20, -1, "v+"),
  b("metroEntrance", "metro_entrance", 21, 1, "v-"),
  b("metroDepot", "metro_depot", 14, -2, "v+"),
  // 11. Tünel istasyonların ve deponun altından geçer.
  track("tunnel", "metro", [8, -1], [21, -1]),
  // 12. Metro hattı.
  line("metro"),
  // 15. Banliyö: koridor kasabayla havalimanı bölgesinin arasından geçer; istasyonlar iki yanında.
  b("commuter1", "train_station", 9, 1, "v-"),
  b("commuter2", "train_station", 20, 4, "v+"),
  b("railDepot", "rail_depot", 8, 4, "v+"),
  track("corridor", "commuter", [2, 3], [23, 3]),
  line("commuter"),
  // 17. Hızlı tren: iki istasyon; koridorun batı yarısı hızlı tren rayına yükseltilir.
  b("hsr1", "hsr_station", 15, 1, "v-"),
  b("hsr2", "hsr_station", 2, 4, "v+"),
  track("hsrUpgrade", "highSpeed", [2, 3], [20, 3]),
  line("hsr"),
  // 19. Havalimanı yapıları: kule (bölgenin yolunda) ve uçak park yeri.
  b("tower", "atc_tower", 8, 7, "v-"),
  b("stand", "aircraft_stand", 4, 9, "v+"),
  // 20. Pist (önce; taksi yolları ona bağlanır), taksi yolları ve yolcu terminali.
  track("runway", "runway", [1, 15], [10, 15]),
  track("taxiWest", "taxiway", [3, 15], [3, 11]),
  track("taxiEast", "taxiway", [8, 15], [8, 11]),
  track("taxiRow", "taxiway", [3, 11], [8, 11]),
  b("terminal", "air_terminal", 4, 7, "v-"),
  // 21. Uçuş hattı: harita dışındaki bir şehre.
  line("flight"),
];

export const RAIL_TOWN_LINES: readonly RailTownLine[] = [
  { key: "tram", name: "Kasaba tramvayı", mode: "tram", stops: ["tramStop1", "tramStop2"], vehicles: 1 },
  { key: "metro", name: "Kasaba metrosu", mode: "metro", stops: ["metro1", "metro2"], vehicles: 1 },
  { key: "commuter", name: "Havalimanı banliyösü", mode: "rail", stops: ["commuter1", "commuter2"], vehicles: 1 },
  { key: "hsr", name: "Hızlı tren", mode: "highSpeedRail", stops: ["hsr1", "hsr2"], vehicles: 1, headway: 10 },
  { key: "flight", name: "Kuzey uçuşu", mode: "air", stops: ["terminal"], vehicles: 1, aircraft: "turboprop", virtual: "kuzey" },
];

function local(f: RailTownFrame, u: number, v: number): { x: number; z: number } {
  return { x: f.ox + u * f.ux + v * f.vx, z: f.oz + u * f.uz + v * f.vz };
}

/** Yerel yönün dünya dönüşü (0 güney/+z, 1 doğu/+x, 2 kuzey/−z, 3 batı/−x). */
function worldRot(f: RailTownFrame, face: Face): Rotation {
  const [fu, fv] = face === "u+" ? [1, 0] : face === "u-" ? [-1, 0] : face === "v+" ? [0, 1] : [0, -1];
  const dx = fu * f.ux + fv * f.vx;
  const dz = fu * f.uz + fv * f.vz;
  return dz > 0 ? 0 : dx > 0 ? 1 : dz < 0 ? 2 : 3;
}

/** Yapının yerel boyu (u boyunca) ve derinliği (v boyunca). */
function localSize(s: BuildStep): { lu: number; lv: number } {
  const def = getBuildingDef(s.defId);
  const along = s.face === "v+" || s.face === "v-";
  return { lu: along ? def.size[0] : def.size[1], lv: along ? def.size[1] : def.size[0] };
}

/** Yapının dünya alanı: yerel köşe ve ön cephe yönünden. */
function buildRect(f: RailTownFrame, s: BuildStep): { x: number; z: number; w: number; d: number; rot: Rotation } {
  const { lu, lv } = localSize(s);
  const a = local(f, s.u, s.v);
  const c = local(f, s.u + lu - 1, s.v + lv - 1);
  return { x: Math.min(a.x, c.x), z: Math.min(a.z, c.z), w: Math.abs(c.x - a.x) + 1, d: Math.abs(c.z - a.z) + 1, rot: worldRot(f, s.face) };
}

const categoryName = (id: string): string => CATEGORIES.find((c) => c.id === id)?.name ?? id;

/** Ön eleme için planın yerel kareleri: yapı alanları, yollar ve yüzey rayları (yoldaki tramvay yol sayılır). */
export interface RailTownTile {
  u: number;
  v: number;
  kind: "build" | "road" | "track";
  track: TrackTypeKey | null;
}

/** Ön eleme için yapıların yerel alanları ve düzleştirme sınırları. */
export interface RailTownRect {
  u: number;
  v: number;
  lu: number;
  lv: number;
  maxFlatten: number;
}

export function railTownTiles(): { tiles: RailTownTile[]; rects: RailTownRect[] } {
  const tiles: RailTownTile[] = [];
  const rects: RailTownRect[] = [];
  const roads = new Set<string>();
  for (const s of RAIL_TOWN_STEPS) {
    if (s.kind === "build") {
      const { lu, lv } = localSize(s);
      rects.push({ u: s.u, v: s.v, lu, lv, maxFlatten: getBuildingDef(s.defId).maxFlatten });
      for (let du = 0; du < lu; du++) for (let dv = 0; dv < lv; dv++) tiles.push({ u: s.u + du, v: s.v + dv, kind: "build", track: null });
    } else if (s.kind === "road" || (s.kind === "track" && TRACK_BY_KEY[s.track].level === 0)) {
      const [u0, v0] = s.a;
      const [u1, v1] = s.b;
      const n = Math.max(Math.abs(u1 - u0), Math.abs(v1 - v0));
      for (let k = 0; k <= n; k++) {
        const u = u0 + Math.sign(u1 - u0) * k;
        const v = v0 + Math.sign(v1 - v0) * k;
        if (s.kind === "road") {
          roads.add(`${u},${v}`);
          tiles.push({ u, v, kind: "road", track: null });
        } else if (!roads.has(`${u},${v}`)) {
          tiles.push({ u, v, kind: "track", track: s.track });
        }
      }
    }
  }
  return { tiles, rects };
}

/**
 * Adımları verilen oyunda sırayla uygular (planlayıcı bunu bir kopyada yapar). Yapılar inşa aracının
 * yerleşim hesabıyla (merkez karesi → köşe) konur. Otomatik yönlendirme açıksa ve yapının yalnızca bir
 * yönünün önünde yol varsa araç o yönü kendiliğinden seçer; yoksa (yolsuz yer ya da birden çok aday)
 * test "Döndür" ile yönü elle seçer (`turn`; elle döndürülen yapıda araç yönü değiştirmez). Hatlar
 * kurulmadan önce şehir yeniden hesaplanır (oyunda da hat kurulana kadar zaman akar). Başarısızlıkta
 * neden döner.
 */
export function applyRailTown(g: Game, f: RailTownFrame, opts: PlanOptions): { plan: RailTownPlan | null; why: string | null; ids: Map<string, number> } {
  const ids = new Map<string, number>();
  const actions: RailTownAction[] = [];
  const fail = (why: string) => ({ plan: null, why, ids });
  for (const s of RAIL_TOWN_STEPS) {
    if (s.kind === "build") {
      const def = getBuildingDef(s.defId);
      const want = buildRect(f, s);
      const cx = want.x + Math.floor((want.w - 1) / 2);
      const cz = want.z + Math.floor((want.d - 1) / 2);
      const rots: Rotation[] = [0, 1, 2, 3];
      const unique = opts.autoRotate && rots.every((r) => autoRotation(g.world, def, cx, cz, r) === want.rot);
      const turn = unique ? null : want.rot;
      const c = g.checkBuilding(s.defId, want.x, want.z, want.rot);
      if (!c.ok) return fail(`${s.key}: ${c.reason}`);
      const r = g.placeBuilding(s.defId, want.x, want.z, want.rot);
      if (!r.ok || !r.building) return fail(`${s.key}: ${r.message}`);
      if (r.building.w !== want.w || r.building.d !== want.d) return fail(`${s.key}: alan ${r.building.w}×${r.building.d}`);
      ids.set(s.key, r.building.id);
      actions.push({ kind: "build", key: s.key, defId: s.defId, name: def.name, tab: categoryName(def.category), ...want, cx, cz, turn, after: worldCounts(g.world) });
      continue;
    }
    if (s.kind === "line") {
      const l = RAIL_TOWN_LINES.find((x) => x.key === s.key)!;
      g.sim.refresh();
      const r = g.createLine({ ...railTownDraft(l, ids), name: l.name });
      if (!r.ok || !r.line) return fail(`hat ${l.key}: ${r.message}`);
      const p = g.sim.transit.planOf(r.line.id);
      if (!p?.ok) return fail(`hat ${l.key}: ${p?.problems[0] ?? "çözüm yok"}`);
      const stops = l.stops.map((key) => {
        const a = actions.find((x) => x.kind === "build" && x.key === key);
        if (!a || a.kind !== "build") throw new Error(`durak yok: ${key}`);
        return { key, cx: a.cx, cz: a.cz };
      });
      actions.push({ kind: "line", key: l.key, name: l.name, mode: l.mode, stops, vehicles: l.vehicles, headway: l.headway ?? null, aircraft: l.aircraft ?? null, virtual: l.virtual ?? null, after: worldCounts(g.world) });
      continue;
    }
    const a = local(f, s.a[0], s.a[1]);
    const e = local(f, s.b[0], s.b[1]);
    const tiles = Math.max(Math.abs(e.x - a.x), Math.abs(e.z - a.z)) + 1;
    if (s.kind === "road") {
      const r = g.buildRoad(a.x, a.z, e.x, e.z, 1);
      if (!r.ok) return fail(`${s.key}: ${r.message}`);
      actions.push({ kind: "road", key: s.key, ax: a.x, az: a.z, bx: e.x, bz: e.z, tiles, after: worldCounts(g.world) });
    } else if (s.kind === "network") {
      const r = g.buildNetwork(s.net, a.x, a.z, e.x, e.z);
      if (!r.ok) return fail(`${s.key}: ${r.message}`);
      actions.push({ kind: "network", key: s.key, net: s.net, ax: a.x, az: a.z, bx: e.x, bz: e.z, tiles, after: worldCounts(g.world) });
    } else {
      const def = TRACK_BY_KEY[s.track];
      const r = g.buildTrack(a.x, a.z, e.x, e.z, def.id);
      if (!r.ok) return fail(`${s.key}: ${r.message}`);
      actions.push({ kind: "track", key: s.key, track: s.track, tab: categoryName(def.family), ax: a.x, az: a.z, bx: e.x, bz: e.z, tiles, after: worldCounts(g.world) });
    }
  }
  const town = local(f, 12, 0);
  const airport = local(f, 6, 11);
  return { plan: { frame: f, actions, town, airport }, why: null, ids };
}

/** Hattın taslağı (planın yapı kimlikleriyle). */
export function railTownDraft(l: RailTownLine, ids: ReadonlyMap<string, number>): { mode: LineModeId; stops: number[]; loop: boolean; vehicles: number; headway?: number; aircraft?: AircraftId; virtual?: string | null } {
  return {
    mode: l.mode,
    stops: l.stops.map((k) => ids.get(k)!),
    loop: false,
    vehicles: l.vehicles,
    ...(l.headway ? { headway: l.headway } : {}),
    ...(l.aircraft ? { aircraft: l.aircraft } : {}),
    ...(l.virtual ? { virtual: l.virtual } : {}),
  };
}

/** Bütün adımlar ve hatlar oyunun kopyasında denenir: yapılar sonunda çalışmalı, hatlar kurulabilmeli. */
export function railTownValidate(g: Game, f: RailTownFrame, opts: PlanOptions, why?: (stage: string) => void): RailTownPlan | null {
  const copy = deserializeGame(serializeGame(g, null)).game;
  const res = applyRailTown(copy, f, opts);
  if (!res.plan) {
    why?.(res.why ?? "?");
    return null;
  }
  copy.sim.refresh();
  for (const [key, id] of res.ids) {
    if (!copy.sim.city.sims.get(id)?.active) {
      why?.(`çalışmıyor ${key}`);
      return null;
    }
  }
  for (const l of copy.sim.transit.lines) {
    const p = copy.sim.transit.planOf(l.id);
    if (!p?.ok) {
      why?.(`hat ${l.name}: ${p?.problems[0] ?? "çözüm yok"}`);
      return null;
    }
  }
  return res.plan;
}

/**
 * Ucuz ön eleme: planın kareleri adada, kuru ve boş; yollarda ve raylarda eğim sınırı; her yapının
 * köşe yükseklikleri ortalamalarından düzleştirme sınırı kadar uzaklaşmıyor (yerleşim kuralının
 * komşu yapılar hesaba katılmadan yaklaşığı). Kesin karar kopyadaki tam denemenindir.
 */
export function railTownPrefilter(g: Game, f: RailTownFrame, plan: { tiles: readonly RailTownTile[]; rects: readonly RailTownRect[] }): boolean {
  const w = g.world;
  for (const t of plan.tiles) {
    const x = f.ox + t.u * f.ux + t.v * f.vx;
    const z = f.oz + t.u * f.uz + t.v * f.vz;
    if (!w.inBounds(x, z)) return false;
    const i = w.idx(x, z);
    if (!w.regions[w.region[i]]?.unlocked || w.occupant[i] || w.road[i] || w.isWater(x, z) || w.tileMin(x, z) < 0.1) return false;
    const limit = t.kind === "road" ? ROAD_MAX_SLOPE : t.track ? TRACK_BY_KEY[t.track].maxSlope : Infinity;
    if (w.tileSlope(x, z) > limit) return false;
  }
  for (const r of plan.rects) {
    const a = local(f, r.u, r.v);
    const c = local(f, r.u + r.lu - 1, r.v + r.lv - 1);
    const x0 = Math.min(a.x, c.x);
    const z0 = Math.min(a.z, c.z);
    const x1 = Math.max(a.x, c.x) + 1;
    const z1 = Math.max(a.z, c.z) + 1;
    let sum = 0;
    let n = 0;
    for (let j = z0; j <= z1; j++) {
      for (let i = x0; i <= x1; i++) {
        sum += w.heights[j * w.vw + i];
        n++;
      }
    }
    const target = Math.round((sum / n) * 20) / 20;
    for (let j = z0; j <= z1; j++) for (let i = x0; i <= x1; i++) if (Math.abs(w.heights[j * w.vw + i] - target) > r.maxFlatten) return false;
  }
  return true;
}

/**
 * Kameraya en yakın uygun yer: çerçeve kare kare genişleyen halkalarda, dört yön ve iki yanla denenir;
 * ön elemeyi geçen her çerçeve oyunun kopyasında baştan sona kurulur. En çok `limit` tam deneme.
 */
export function planRailTown(g: Game, cx: number, cz: number, opts: PlanOptions, limit = 60, why?: (stage: string) => void): RailTownPlan | null {
  const plan = railTownTiles();
  const dirs: [number, number][] = [
    [1, 0],
    [0, 1],
    [-1, 0],
    [0, -1],
  ];
  let tried = 0;
  const R = Math.max(g.world.width, g.world.height);
  for (let r = 0; r <= R; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        for (const [ux, uz] of dirs) {
          for (const side of [1, -1]) {
            // Çerçevenin ortası (u = 12, v = 6) kameranın baktığı kareye yakın olsun.
            const vx = -uz * side;
            const vz = ux * side;
            const f: RailTownFrame = { ox: cx + dx - 12 * ux - 6 * vx, oz: cz + dz - 12 * uz - 6 * vz, ux, uz, vx, vz };
            if (!railTownPrefilter(g, f, plan)) continue;
            const found = railTownValidate(g, f, opts, why);
            if (found) return found;
            if (++tried >= limit) return null;
          }
        }
      }
    }
  }
  return null;
}

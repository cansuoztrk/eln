import { isRailMode, LINE_VEHICLES, roadTypeDef, TILE_METERS } from "../../game/catalog/transport";
import type { Game } from "../../game/game";
import { categoryShares, type Assignment, type HourState } from "../../game/sim/TrafficSystem";
import { vehiclesAt, type LinePlan } from "../../game/transport/lines";
import { SEA_LEVEL } from "../../game/world/world";
import { pointAt, roadLanePath, seaPath, segmentAt, type LanePath } from "./paths";

/**
 * Görsel araç filosu (çizimden bağımsız, saf mantık). Araçlar simülasyonun verisinden doğar:
 *
 * - Yol araçları trafik atamasının akımlarından (kaynak yapı → hedef yapı, kategori, günlük araç)
 *   o saatin gidiş/dönüş payıyla üretilir ve rota motorunun verdiği güzergâhı izler. Hız yol
 *   türünün hız sınırı ve o saatteki tıkanıklık çarpanıyla belirlenir; dönüşte yavaşlar.
 * - Otobüs ve feribotlar hattın çözümünden (bacaklar, süreler, araç sayısı) sefer düzeniyle
 *   konumlanır: bacağı sürer, durakta bekler; sefer saatleri dışında çekilir.
 *
 * Araçlar ağır çekimde gider (`GAME_MINUTES_PER_SECOND`): oyun saati 1× hızda görsel saniyede
 * yaklaşık 4,8 dakika ilerlerken araçlar 0,13 dakika ilerler. Doğma hızı ile yolculuk süresi aynı
 * oranda ölçeklendiği için yoldaki araç yoğunluğu (akım × süre) korunur; görünen her araç
 * `VEHICLES_PER_SPRITE` gerçek aracı temsil eder (1: ekrandaki her araç simülasyonun o saatte
 * yolda saydığı bir araçtır). Aynı anda çizilen araç sayısının bir üst sınırı vardır (`cap`);
 * sınıra varılırsa fazlası doğmaz. Filo hiçbir şeyi kaydetmez ve simülasyonu değiştirmez;
 * rastgelelik yalnızca görünümdür.
 */

/** 1× hızda görsel saniye başına oyun dakikası. */
export const GAME_MINUTES_PER_SECOND = 0.132;
/** Görünen her yol aracı bu kadar gerçek aracı temsil eder. */
export const VEHICLES_PER_SPRITE = 1;

export type VehicleKind = "car" | "taxi" | "van" | "truck" | "police" | "fire" | "ambulance" | "waste" | "bus" | "ferry";
export const VEHICLE_KINDS: readonly VehicleKind[] = ["car", "taxi", "van", "truck", "police", "fire", "ambulance", "waste", "bus", "ferry"];

/** Aracın boyu (kare): eğim ve fren mesafesi için. Modeller aynı ölçüdedir. */
export const VEHICLE_LENGTH: Readonly<Record<VehicleKind, number>> = {
  car: 0.25,
  taxi: 0.25,
  van: 0.3,
  truck: 0.44,
  police: 0.26,
  fire: 0.46,
  ambulance: 0.31,
  waste: 0.42,
  bus: 0.6,
  ferry: 1.5,
};

/** Hizmet yapısının türü → hizmet aracı. */
const SERVICE_KIND: Readonly<Record<string, VehicleKind>> = { police: "police", fire: "fire", health: "ambulance", waste: "waste" };

/** Otomobil gövde renkleri (sayısı modeldeki palete eşit). */
export const CAR_PAINTS = 9;

export interface RoadVehicle {
  kind: VehicleKind;
  path: LanePath;
  /** Rota adımı başına kesim bağlantısı (2 × kesim + yön) ve kurulduğu grafik sürümü. */
  links: readonly number[];
  graph: number;
  /** Adım başına serbest hız (kare / görsel saniye). */
  speeds: Float32Array;
  s: number;
  j: number;
  paint: number;
  /** Görünürlük (doğarken ve inerken ölçek). */
  fade: number;
  leaving: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Anlık hız (kare / görsel saniye; 0 duruyor). */
  v: number;
}

export interface LineVehicle {
  kind: "bus" | "ferry";
  line: number;
  color: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  /** Ortalama doluluk (0–1+; bilinmiyorsa NaN). */
  fill: number;
  /** Hareket hâli: bacak sürülüyor mu, durakta mı. */
  moving: boolean;
  leg: number;
  fade: number;
}

interface LineLeg {
  path: LanePath;
  drive: number;
  dwell: number;
}

interface LineRunner {
  id: number;
  mode: "bus" | "ferry";
  color: number;
  /** Hattın çözümü: saatin araç sayısı sefer düzeninden (gündüz / gece) gelir. */
  plan: LinePlan;
  n: number;
  legs: LineLeg[];
  start: number[];
  T: number;
  fill: number[];
  fade: number;
}

export interface FleetContext {
  game: Game;
  /** Gerçek geçen süre (s). Oyun duraklatılmışsa araçlar da durur. */
  dt: number;
  /** Görünen alan (kare; payıyla). null: her yer (testler). */
  view: { x0: number; z0: number; x1: number; z1: number } | null;
  /** Yol yüzeyinin yüksekliği (köprü tabliyesi dahil). */
  height: (x: number, z: number) => number;
  /** En fazla aynı anda yol aracı. */
  cap: number;
  /** Bu adımda en fazla kaç yeni rota hesaplanır. */
  routeBudget?: number;
}

export interface FleetStats {
  road: number;
  byKind: Record<VehicleKind, number>;
  spawned: number;
  lines: { line: number; kind: "bus" | "ferry"; x: number; z: number; moving: boolean; leg: number; fill: number }[];
  /** İlk birkaç yol aracının konumu (test ve denetim için). */
  sample: { kind: VehicleKind; x: number; z: number; v: number }[];
  visualSeconds: number;
}

/** Rotanın kareleri (her dördüncüsü ve sonuncusu) görünen alana değiyor mu. */
function pathTouches(p: LanePath, v: { x0: number; z0: number; x1: number; z1: number }, W: number): boolean {
  const t = p.tiles;
  for (let i = 0; i < t.length; i += i + 4 < t.length ? 4 : 1) {
    const x = t[i] % W;
    const z = Math.floor(t[i] / W);
    if (x >= v.x0 && x <= v.x1 && z >= v.z0 && z <= v.z1) return true;
  }
  return false;
}

const ease = (u: number, a: number): number => {
  const v = 1 / (1 - a);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < a) return (v * u * u) / (2 * a);
  if (u > 1 - a) return 1 - (v * (1 - u) * (1 - u)) / (2 * a);
  return v * (u - a / 2);
};

/** Saatte km → görsel saniyede kare. */
export function visualSpeed(kmh: number): number {
  return ((kmh * 1000) / 60 / TILE_METERS) * GAME_MINUTES_PER_SECOND;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

export class Fleet {
  readonly cars: RoadVehicle[] = [];
  readonly lines: LineVehicle[] = [];
  private readonly pool: RoadVehicle[] = [];
  private readonly linePool: LineVehicle[] = [];
  /** Görsel saat (1× hızda saniye; duraklatılmışken durur). */
  vt = 0;
  spawned = 0;
  private debt = 0;
  private warm = 0;
  private avgLife = 25;
  private assignment: Assignment | null = null;
  private table: { cum: Float64Array; keys: Int32Array; total: number } | null = null;
  private tableKey = "";
  private streamBox: Int16Array = new Int16Array(0);
  private streamKind: (VehicleKind | null)[] = [];
  private taxiShare = 0;
  private readonly routes = new Map<number, { tiles: number[]; links: number[] } | null>();
  private readonly paths = new Map<number, LanePath | null>();
  private netVersion = -1;
  private transitVersion = -1;
  private runners: LineRunner[] = [];
  private fillKey = "";
  private hourState: HourState | null = null;
  private readonly tmp = new Float64Array(4);

  constructor(private readonly rand: () => number = Math.random) {}

  /** Her şeyi bırakır (oyun değişince). */
  clear(): void {
    this.pool.push(...this.cars);
    this.cars.length = 0;
    this.linePool.push(...this.lines);
    this.lines.length = 0;
    this.assignment = null;
    this.table = null;
    this.tableKey = "";
    this.routes.clear();
    this.paths.clear();
    this.netVersion = -1;
    this.transitVersion = -1;
    this.runners = [];
    this.fillKey = "";
    this.debt = 0;
    this.warm = 0;
  }

  update(ctx: FleetContext): void {
    const g = ctx.game;
    const sim = g.sim;
    const dtv = Math.max(0, ctx.dt) * sim.time.speed;
    this.vt += dtv;
    const hour = Math.floor(sim.time.minutes / 60) % 24;
    const net = sim.transport;
    // Yol ağı değişti: artık var olmayan yollardaki araçlar iner, rotalar yeniden hesaplanır.
    if (net.version !== this.netVersion) {
      this.netVersion = net.version;
      this.routes.clear();
      this.paths.clear();
      const road = g.world.road;
      for (const c of this.cars) {
        for (let k = 0; k < c.path.tiles.length; k++) {
          if (!road[c.path.tiles[k]]) {
            c.leaving = true;
            break;
          }
        }
      }
    }
    const a = sim.traffic.peek();
    if (a !== this.assignment) {
      this.assignment = a;
      this.routes.clear();
      this.paths.clear();
      this.tableKey = "";
      if (a) this.indexStreams(g, a);
    }
    this.hourState = a ? sim.traffic.peekHour(hour) : null;
    this.updateCars(ctx, dtv);
    if (a && dtv > 0) this.spawn(ctx, a, hour, dtv);
    this.updateLines(ctx, hour);
  }

  // ───────────── Yol araçları ─────────────

  private indexStreams(g: Game, a: Assignment): void {
    const n = a.streamOrigin.length;
    const box = new Int16Array(n * 4);
    const kinds: (VehicleKind | null)[] = new Array(n).fill(null);
    const bld = g.world.buildings;
    for (let i = 0; i < n; i++) {
      const o = bld.get(a.streamOrigin[i]);
      const r = bld.get(a.streamRoot[i]);
      if (!o || !r) {
        box[i * 4] = 1;
        box[i * 4 + 2] = -1;
        continue;
      }
      box[i * 4] = Math.min(o.x, r.x);
      box[i * 4 + 1] = Math.min(o.z, r.z);
      box[i * 4 + 2] = Math.max(o.x + o.w, r.x + r.w);
      box[i * 4 + 3] = Math.max(o.z + o.d, r.z + r.d);
      const cat = a.streamCat[i];
      if (cat === 3) {
        // Kamyon sanayiden dükkâna gider (kök sanayi); minibüs/kamyonet dükkân ve ofislerden konutlara.
        kinds[i] = g.sim.city.profileOf(r).jobType === "industry" ? "truck" : "van";
      } else if (cat === 4) {
        kinds[i] = SERVICE_KIND[g.sim.city.profileOf(r).serviceType ?? ""] ?? "van";
      }
    }
    this.streamBox = box;
    this.streamKind = kinds;
    const s = a.summary;
    this.taxiShare = s.carVehicles + s.taxiVehicles > 0 ? s.taxiVehicles / (s.carVehicles + s.taxiVehicles) : 0;
  }

  private buildTable(a: Assignment, hour: number, view: FleetContext["view"]): void {
    const n = a.streamOrigin.length;
    const keys: number[] = [];
    const cum: number[] = [];
    let total = 0;
    const shares = [0, 1, 2, 3, 4].map((c) => categoryShares(c, hour));
    // Günlük araç → görsel saniyede doğan görünür araç.
    const k = GAME_MINUTES_PER_SECOND / 60 / VEHICLES_PER_SPRITE;
    const box = this.streamBox;
    for (let i = 0; i < n; i++) {
      if (box[i * 4] > box[i * 4 + 2]) continue;
      if (view && (box[i * 4 + 2] < view.x0 || box[i * 4] > view.x1 || box[i * 4 + 3] < view.z0 || box[i * 4 + 1] > view.z1)) continue;
      const [out, back] = shares[a.streamCat[i]] ?? [0, 0];
      const veh = a.streamVehicles[i];
      if (out > 0) {
        total += veh * out * k;
        keys.push(i * 2);
        cum.push(total);
      }
      if (back > 0) {
        total += veh * back * k;
        keys.push(i * 2 + 1);
        cum.push(total);
      }
    }
    this.table = { cum: Float64Array.from(cum), keys: Int32Array.from(keys), total };
  }

  private spawn(ctx: FleetContext, a: Assignment, hour: number, dtv: number): void {
    const v = ctx.view;
    const viewKey = v ? `${Math.floor(v.x0 / 4)},${Math.floor(v.z0 / 4)},${Math.floor(v.x1 / 4)},${Math.floor(v.z1 / 4)}` : "all";
    const key = `${hour}|${viewKey}`;
    if (key !== this.tableKey || !this.table) {
      const first = this.tableKey === "";
      const viewChanged = !first && this.tableKey.split("|")[1] !== viewKey;
      this.tableKey = key;
      this.buildTable(a, hour, v);
      // Sahneyi boş başlatma: beklenen araç sayısı yolların ortasına dağıtılır.
      if (first || viewChanged) this.warm = Math.max(0, Math.round(this.table!.total * this.avgLife) - this.cars.length);
    }
    const t = this.table!;
    if (t.total <= 0) return;
    const budget = { n: ctx.routeBudget ?? 4 };
    while (this.warm > 0 && this.cars.length < ctx.cap) {
      const r = this.spawnOne(ctx, a, this.pick(t), this.rand(), budget);
      if (r === "budget") break;
      this.warm--;
    }
    if (this.cars.length >= ctx.cap) this.warm = 0;
    this.debt += t.total * dtv;
    while (this.debt >= 1) {
      if (this.cars.length >= ctx.cap) {
        this.debt = 0;
        break;
      }
      const r = this.spawnOne(ctx, a, this.pick(t), 0, budget);
      if (r === "budget") {
        this.debt = Math.min(this.debt, 4);
        break;
      }
      this.debt -= 1;
    }
  }

  private pick(t: { cum: Float64Array; keys: Int32Array; total: number }): number {
    const x = this.rand() * t.total;
    let lo = 0;
    let hi = t.cum.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (t.cum[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return t.keys[lo];
  }

  private spawnOne(ctx: FleetContext, a: Assignment, key: number, progress: number, budget: { n: number }): "ok" | "none" | "budget" {
    const g = ctx.game;
    let route = this.routes.get(key);
    if (route === undefined) {
      if (budget.n <= 0) return "budget";
      budget.n--;
      const s = key >> 1;
      route = g.sim.traffic.vehicleRoute(a.streamOrigin[s], a.streamRoot[s], (key & 1) === 1);
      if (route && route.tiles.length < 2) route = null;
      this.routes.set(key, route);
      if (this.routes.size > 6000) this.routes.delete(this.routes.keys().next().value!);
    }
    if (!route) return "none";
    const s = key >> 1;
    const cat = a.streamCat[s];
    const kind: VehicleKind = cat < 3 ? (this.rand() < this.taxiShare ? "taxi" : "car") : (this.streamKind[s] ?? "van");
    const lane = kind === "car" || kind === "taxi" || kind === "police" ? Math.floor(this.rand() * 3) : 9;
    const pk = key * 4 + Math.min(3, lane);
    let path = this.paths.get(pk);
    if (path === undefined) {
      const road = g.world.road;
      path = roadLanePath(route.tiles, g.world.width, (t) => road[t] || 1, lane);
      this.paths.set(pk, path);
      if (this.paths.size > 8000) this.paths.delete(this.paths.keys().next().value!);
    }
    if (!path) return "none";
    const c = this.pool.pop() ?? ({} as RoadVehicle);
    c.kind = kind;
    c.path = path;
    c.links = route.links;
    c.graph = g.sim.transport.version;
    const speeds = new Float32Array(route.tiles.length - 1);
    const road = g.world.road;
    for (let k = 0; k < speeds.length; k++) {
      // Adımın hızı: iki karenin yavaş olanının sınırı.
      const ta = road[route.tiles[k]] || 1;
      const tb = road[route.tiles[k + 1]] || 1;
      speeds[k] = visualSpeed(Math.min(roadTypeDef(ta).speedKmh, roadTypeDef(tb).speedKmh));
    }
    c.speeds = speeds;
    c.s = progress * path.length;
    c.j = segmentAt(path, c.s, 0);
    c.paint = Math.floor(this.rand() * CAR_PAINTS);
    c.fade = progress > 0 ? 1 : 0;
    c.leaving = false;
    c.v = 0;
    this.pose(c, ctx);
    this.cars.push(c);
    this.spawned++;
    // Ortalama yolculuk süresi (görsel s): ısınmada beklenen araç sayısı için.
    let life = 0;
    for (let j = 0; j < path.step.length; j++) life += (path.cum[j + 1] - path.cum[j]) / Math.max(1e-3, speeds[path.step[j]] ?? speeds[0]);
    this.avgLife += (life - this.avgLife) * 0.05;
    return "ok";
  }

  private factorOf(c: RoadVehicle, k: number): number {
    const h = this.hourState;
    if (!h || c.graph !== this.netVersion) return 1;
    const link = c.links[k];
    return link !== undefined && link < h.factor.length ? Math.max(1, h.factor[link]) : 1;
  }

  private updateCars(ctx: FleetContext, dtv: number): void {
    const cars = this.cars;
    const view = ctx.view;
    let w = 0;
    for (let i = 0; i < cars.length; i++) {
      const c = cars[i];
      const p = c.path;
      if (dtv > 0) {
        const k = p.step[c.j] ?? 0;
        let v = (c.speeds[k] ?? c.speeds[0]) / this.factorOf(c, k);
        if (p.turn[c.j]) v = Math.min(v, visualSpeed(25));
        // Yolun sonuna yaklaşınca yavaşla (yapının önünde durur).
        const left = p.length - c.s;
        if (left < 0.35) v *= Math.max(0.25, left / 0.35);
        c.v = v;
        c.s += v * dtv;
        if (c.s >= p.length) {
          c.s = p.length;
          c.leaving = true;
        }
        c.j = segmentAt(p, c.s, c.j);
        const fadeRate = 3.5 * dtv;
        c.fade = c.leaving ? c.fade - fadeRate : Math.min(1, c.fade + fadeRate);
      } else {
        c.v = 0;
      }
      if (c.fade <= 0 && c.leaving) {
        this.pool.push(c);
        continue;
      }
      // Rotası artık görünen alana hiç değmeyen araç (kamera uzaklaştı) erken bırakılır;
      // sınama her karede araçların sekizde birine yapılır.
      if (view && (i & 7) === (this.frame & 7) && !pathTouches(p, view, ctx.game.world.width)) {
        this.pool.push(c);
        continue;
      }
      this.pose(c, ctx);
      cars[w++] = c;
    }
    cars.length = w;
    this.frame++;
  }

  private frame = 0;

  private pose(c: RoadVehicle, ctx: FleetContext): void {
    const o = this.tmp;
    pointAt(c.path, c.s, c.j, o);
    c.x = o[0];
    c.z = o[1];
    c.y = ctx.height(c.x, c.z);
    const half = VEHICLE_LENGTH[c.kind] * 0.5;
    const fy = ctx.height(c.x + o[2] * half, c.z + o[3] * half);
    const by = ctx.height(c.x - o[2] * half, c.z - o[3] * half);
    c.yaw = Math.atan2(o[2], o[3]);
    c.pitch = Math.atan2(fy - by, half * 2);
    c.y = (fy + by) * 0.5;
  }

  // ───────────── Otobüs ve feribot ─────────────

  private buildRunners(g: Game): void {
    const plans = g.sim.transit.plans();
    const out: LineRunner[] = [];
    const W = g.world.width;
    const road = g.world.road;
    const G = GAME_MINUTES_PER_SECOND;
    for (const plan of plans.values()) {
      if (!plan.ok || plan.vehicles <= 0 || !plan.legs.length) continue;
      const mode = plan.line.mode;
      // Raylı hatların araçları ray geometrisi, uçaklar hava tarafı üzerinde ayrı çizilir (otobüs/feribot filosu değil).
      if (isRailMode(mode) || mode === "air") continue;
      const dwell = LINE_VEHICLES[mode].dwellMinutes / G;
      const legs: LineLeg[] = [];
      let ok = true;
      for (const leg of plan.legs) {
        const path = mode === "bus" ? roadLanePath(leg.tiles, W, (t) => road[t] || 1, 9) : seaPath(leg.tiles, W);
        if (!path) {
          ok = false;
          break;
        }
        legs.push({ path, drive: Math.max(0.5, leg.minutes / G), dwell });
      }
      if (!ok) continue;
      const start: number[] = [];
      let T = 0;
      for (const l of legs) {
        start.push(T);
        T += l.drive + l.dwell;
      }
      const prev = this.runners.find((r) => r.id === plan.line.id);
      out.push({ id: plan.line.id, mode, color: plan.line.color, plan, n: plan.vehicles, legs, start, T, fill: legs.map(() => NaN), fade: prev?.fade ?? 0 });
    }
    this.runners = out;
    this.fillKey = "";
  }

  /** Doluluk: gösterilen atamanın hat yükünden, o saatin bacak yükü ÷ saatlik kapasite. */
  private updateFill(g: Game, hour: number): void {
    const a = this.assignment;
    const key = `${hour}|${g.sim.traffic.version}|${this.transitVersion}|${a ? 1 : 0}`;
    if (key === this.fillKey) return;
    this.fillKey = key;
    for (const r of this.runners) {
      r.fill = r.legs.map(() => NaN);
      if (!a) continue;
      const i = a.plans.findIndex((p: LinePlan) => p.line.id === r.id);
      if (i < 0 || a.plans[i].legs.length !== r.legs.length) continue;
      const h = g.sim.transit.hourLoad(a.plans[i], a.loads[i], hour);
      if (h.capacity <= 0) continue;
      r.fill = Array.from(h.legLoad, (x) => x / h.capacity);
    }
  }

  private updateLines(ctx: FleetContext, hour: number): void {
    const g = ctx.game;
    const tv = g.sim.transit.version;
    if (tv !== this.transitVersion) {
      this.transitVersion = tv;
      this.buildRunners(g);
    }
    this.updateFill(g, hour);
    this.linePool.push(...this.lines);
    this.lines.length = 0;
    const o = this.tmp;
    for (const r of this.runners) {
      // Saatin araç sayısı hattın sefer düzeninden: gündüz, gece seferi ya da hiç (söner).
      const count = vehiclesAt(r.plan, hour);
      const on = count > 0;
      if (on) r.n = count;
      r.fade = Math.max(0, Math.min(1, r.fade + (on ? 1 : -1) * Math.max(ctx.dt, 0) * 2));
      if (r.fade <= 0) continue;
      for (let i = 0; i < r.n; i++) {
        const tau = (((this.vt + (i * r.T) / r.n) % r.T) + r.T) % r.T;
        let k = 0;
        while (k + 1 < r.legs.length && r.start[k + 1] <= tau) k++;
        const leg = r.legs[k];
        const local = tau - r.start[k];
        const L = leg.path.length;
        const lv = this.linePool.pop() ?? ({} as LineVehicle);
        lv.kind = r.mode;
        lv.line = r.id;
        lv.color = r.color;
        lv.leg = k;
        lv.fade = r.fade;
        lv.fill = r.fill[k] ?? NaN;
        const accel = r.mode === "bus" ? 0.12 : 0.2;
        if (local < leg.drive) {
          const s = ease(local / leg.drive, accel) * L;
          const j = segmentAt(leg.path, s, 0);
          pointAt(leg.path, s, j, o);
          lv.moving = true;
          lv.x = o[0];
          lv.z = o[1];
          lv.yaw = Math.atan2(o[2], o[3]);
        } else {
          // Durakta: varış yönünde bekler; beklemenin sonunda bir sonraki bacağın başına döner.
          const end = leg.path;
          const last = end.xs.length - 1;
          pointAt(end, L, Math.max(0, last - 1), o);
          const ax = o[0];
          const az = o[1];
          const ayaw = Math.atan2(o[2], o[3]);
          const next = r.legs[(k + 1) % r.legs.length].path;
          pointAt(next, 0, 0, o);
          const nyaw = Math.atan2(o[2], o[3]);
          const u = (local - leg.drive) / Math.max(1e-6, leg.dwell);
          const turn = Math.min(1, Math.max(0, (u - 0.6) / 0.4));
          const tt = turn * turn * (3 - 2 * turn);
          lv.moving = false;
          lv.x = ax + (o[0] - ax) * tt;
          lv.z = az + (o[1] - az) * tt;
          lv.yaw = lerpAngle(ayaw, nyaw, tt);
          // Durakta da bir sonraki bacağın yolcusu biner.
          if (u > 0.5) lv.fill = r.fill[(k + 1) % r.legs.length] ?? lv.fill;
        }
        if (r.mode === "bus") {
          const half = VEHICLE_LENGTH.bus * 0.5;
          const dx = Math.sin(lv.yaw);
          const dz = Math.cos(lv.yaw);
          const fy = ctx.height(lv.x + dx * half, lv.z + dz * half);
          const by = ctx.height(lv.x - dx * half, lv.z - dz * half);
          lv.y = (fy + by) * 0.5;
          lv.pitch = Math.atan2(fy - by, half * 2);
        } else {
          lv.y = SEA_LEVEL;
          lv.pitch = 0;
        }
        this.lines.push(lv);
      }
    }
  }

  stats(): FleetStats {
    const byKind = Object.fromEntries(VEHICLE_KINDS.map((k) => [k, 0])) as Record<VehicleKind, number>;
    for (const c of this.cars) byKind[c.kind]++;
    for (const l of this.lines) byKind[l.kind]++;
    return {
      road: this.cars.length,
      byKind,
      spawned: this.spawned,
      lines: this.lines.map((l) => ({ line: l.line, kind: l.kind, x: l.x, z: l.z, moving: l.moving, leg: l.leg, fill: l.fill })),
      sample: this.cars.slice(0, 40).map((c) => ({ kind: c.kind, x: c.x, z: c.z, v: c.v })),
      visualSeconds: this.vt,
    };
  }
}

import { DIR8_DX, DIR8_DZ, oppositeDir, RAIL_VEHICLES, railLevelOf, type RailModeId } from "../../game/catalog/rail";
import { isRailMode } from "../../game/catalog/transport";
import type { Game } from "../../game/game";
import type { Assignment } from "../../game/sim/TrafficSystem";
import { isLoop, vehiclesAt, type LinePlan } from "../../game/transport/lines";
import { stateHeading, stateTile, stationOf, stationPlatforms, type SpeedProfile } from "../../game/transport/RailNetwork";
import type { World } from "../../game/world/world";
import { GAME_MINUTES_PER_SECOND } from "../vehicles/fleet";
import { buildTrainPath, profileAt, profileStarts, trainPathAt, type RailHeight, type TrainPath } from "./trainPaths";

/**
 * Raylı hatların görsel trenleri (Aşama 4; çizimden bağımsız, saf mantık). Trenler hattın
 * çözümünden doğar: her bacak, simülasyonun bulduğu durum dizisi (ray eğrileri) ve gerçek hız
 * profilidir (ivme, viraj ve ray sınırları, fren). Tren bacağı profilin süresi kadar sürer ve
 * profilin hızıyla ilerler (kalkışta hızlanır, virajda yavaşlar, durağa yaklaşırken frenler),
 * istasyonda bekler; gidiş-dönüş hattının ucunda kabin değiştirip karşı hatta geçer. Görsel saat
 * oyun hızıyla akar, duraklatılınca durur (`GAME_MINUTES_PER_SECOND`, otobüslerle aynı ölçek).
 * O saatte çalışan tren sayısı hattın sefer düzeninden gelir. Filo hiçbir şeyi kaydetmez ve
 * simülasyonu değiştirmez.
 */

/** Görünüş ölçeği: gerçek boy (m) → kare. Trenler, vagonları seçilsin diye 1,5 kat uzun çizilir. */
export const TRAIN_SCALE = 1.5 / 100;

export function carLength(mode: RailModeId): number {
  return RAIL_VEHICLES[mode].carLengthM * TRAIN_SCALE;
}

export function trainLength(mode: RailModeId): number {
  return RAIL_VEHICLES[mode].cars * carLength(mode);
}

export interface TrainCar {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface RailTrain {
  line: number;
  mode: RailModeId;
  color: number;
  level: 0 | 1;
  /** Vagonlar; 0 gidiş yönünde öndeki. */
  cars: TrainCar[];
  /** Ortalama doluluk (0–1+; bilinmiyorsa NaN). */
  fill: number;
  moving: boolean;
  leg: number;
  /** Trenin gittiği durak yapısı. */
  dest: number;
  fade: number;
}

interface RailLeg {
  path: TrainPath;
  /** Bacağın kendi durumlarının kare ortalarındaki yay uzunluğu (yol, komşu bacakların raylarıyla uzar). */
  c: Float32Array;
  profile: SpeedProfile;
  starts: Float64Array;
  /** Sürüş ve bekleme (görsel saniye). */
  drive: number;
  dwell: number;
  /** Peron ortasının, kalkış ve varış karesinin ortasına göre kayması (gidiş yönünde, kare). */
  offDep: number;
  offArr: number;
  /** Varışta tren geri döner mi (gidiş-dönüşün uç durakları). */
  turns: boolean;
  to: number;
}

interface RailRunner {
  id: number;
  mode: RailModeId;
  color: number;
  level: 0 | 1;
  plan: LinePlan;
  n: number;
  legs: RailLeg[];
  start: number[];
  T: number;
  fill: number[];
  fade: number;
}

/** Durağın peron ortasının, durum karesinin ortasına göre kayması (durumun yönünde, kare). */
export function platformOffset(world: World, stopId: number, state: number): number {
  const b = world.buildings.get(stopId);
  const st = b ? stationOf(b) : null;
  if (!b || !st) return 0;
  const tile = stateTile(state);
  const h = stateHeading(state);
  const W = world.width;
  for (const p of stationPlatforms(world, b, st)) {
    if (!p.tiles.includes(tile)) continue;
    const a = p.tiles[0];
    const z = p.tiles[p.tiles.length - 1];
    const mx = ((a % W) + (z % W)) / 2 - (tile % W);
    const mz = (Math.floor(a / W) + Math.floor(z / W)) / 2 - Math.floor(tile / W);
    return mx * DIR8_DX[h] + mz * DIR8_DZ[h];
  }
  return 0;
}

const smooth = (u: number) => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return a + d * t;
}

export class RailFleet {
  readonly trains: RailTrain[] = [];
  private readonly pool: RailTrain[] = [];
  /** Görsel saat (1× hızda saniye; duraklatılmışken durur). */
  vt = 0;
  private runners: RailRunner[] = [];
  private key = "";
  private fillKey = "";
  private readonly p = [0, 0, 0, 0, 0];
  private readonly q = [0, 0, 0, 0, 0];
  private readonly pos = [0, 0];
  private arr: TrainCar[] = [];
  private dep: TrainCar[] = [];

  /**
   * `height(level)`: o düzeyin ray üstü yüksekliği (yüzeyde ray tabanı, yer altında tünel
   * görünümünün düzlemi).
   */
  constructor(private readonly height: (level: 0 | 1) => RailHeight) {}

  clear(): void {
    this.pool.push(...this.trains);
    this.trains.length = 0;
    this.runners = [];
    this.key = "";
    this.fillKey = "";
  }

  /** Görünür trenleri günceller. `dtv`: görsel saniye (oyun hızıyla çarpılmış). */
  update(game: Game, dtv: number, dt: number, assignment: Assignment | null): void {
    const sim = game.sim;
    this.vt += Math.max(0, dtv);
    const key = `${sim.transit.version}|${sim.transport.rail.version}|${game.revision}`;
    if (key !== this.key) {
      this.key = key;
      this.build(game);
      this.fillKey = "";
    }
    const hour = Math.floor(sim.time.minutes / 60) % 24;
    this.updateFill(game, assignment, hour);
    this.pool.push(...this.trains);
    this.trains.length = 0;
    for (const r of this.runners) {
      const count = vehiclesAt(r.plan, hour);
      const on = count > 0;
      if (on) r.n = count;
      r.fade = Math.max(0, Math.min(1, r.fade + (on ? 1 : -1) * Math.max(dt, 0) * 2));
      if (r.fade <= 0) continue;
      for (let i = 0; i < r.n; i++) {
        const tau = (((this.vt + (i * r.T) / r.n) % r.T) + r.T) % r.T;
        let k = 0;
        while (k + 1 < r.legs.length && r.start[k + 1] <= tau) k++;
        this.place(r, k, tau - r.start[k]);
      }
    }
  }

  private place(r: RailRunner, k: number, local: number): void {
    const leg = r.legs[k];
    const n = RAIL_VEHICLES[r.mode].cars;
    const cl = carLength(r.mode);
    const t = this.pool.pop() ?? ({ cars: [] } as unknown as RailTrain);
    t.line = r.id;
    t.mode = r.mode;
    t.color = r.color;
    t.level = r.level;
    t.leg = k;
    t.fade = r.fade;
    t.dest = leg.to;
    t.fill = r.fill[k] ?? NaN;
    while (t.cars.length < n) t.cars.push({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
    t.cars.length = n;
    const c = leg.c;
    const m = c.length - 1;
    if (local < leg.drive) {
      profileAt(leg.profile, leg.starts, (local / leg.drive) * leg.profile.total, this.pos);
      const seg = Math.min(m - 1, this.pos[0]);
      const sRef = c[seg] + this.pos[1] * (c[seg + 1] - c[seg]);
      const u = c[m] > c[0] ? (sRef - c[0]) / (c[m] - c[0]) : 0;
      this.poseCars(leg.path, sRef + leg.offDep + (leg.offArr - leg.offDep) * u, n, cl, t.cars);
      t.moving = true;
    } else {
      const u = (local - leg.drive) / Math.max(1e-6, leg.dwell);
      this.poseCars(leg.path, c[m] + leg.offArr, n, cl, t.cars);
      t.moving = false;
      if (u > 0.5) t.fill = r.fill[(k + 1) % r.legs.length] ?? t.fill;
      if (leg.turns && u > 0.6) {
        // Uç durak: kabin değişir (tren karşı yöne döner) ve makasla karşı hatta geçer.
        const next = r.legs[(k + 1) % r.legs.length];
        const arr = this.copy(t.cars, this.arr);
        this.arr = arr;
        this.dep = this.sized(this.dep, n);
        this.poseCars(next.path, next.c[0] + next.offDep, n, cl, this.dep);
        const tt = smooth((u - 0.6) / 0.4);
        for (let j = 0; j < n; j++) {
          const a = arr[n - 1 - j];
          const d = this.dep[j];
          const o = t.cars[j];
          o.x = a.x + (d.x - a.x) * tt;
          o.y = a.y + (d.y - a.y) * tt;
          o.z = a.z + (d.z - a.z) * tt;
          o.yaw = lerpAngle(a.yaw + Math.PI, d.yaw, tt);
          o.pitch = -a.pitch + (d.pitch + a.pitch) * tt;
        }
        t.dest = next.to;
      }
    }
    this.trains.push(t);
  }

  private sized(a: TrainCar[], n: number): TrainCar[] {
    while (a.length < n) a.push({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0 });
    a.length = n;
    return a;
  }

  private copy(src: TrainCar[], dst: TrainCar[]): TrainCar[] {
    const out = this.sized(dst, src.length);
    for (let j = 0; j < src.length; j++) Object.assign(out[j], src[j]);
    return out;
  }

  /** Trenin ortası `s` yay uzunluğundayken vagonların duruşu (0 öndeki). */
  private poseCars(path: TrainPath, s: number, n: number, cl: number, out: TrainCar[]): void {
    const half = (n * cl) / 2;
    const p = this.p;
    const q = this.q;
    for (let j = 0; j < n; j++) {
      const sc = s + half - (j + 0.5) * cl;
      trainPathAt(path, sc, p);
      const o = out[j];
      o.x = p[0];
      o.z = p[2];
      o.yaw = Math.atan2(p[3], p[4]);
      trainPathAt(path, sc + cl * 0.45, q);
      const fy = q[1];
      trainPathAt(path, sc - cl * 0.45, q);
      const by = q[1];
      o.y = (fy + by) / 2;
      o.pitch = Math.atan2(fy - by, cl * 0.9);
    }
  }

  private build(game: Game): void {
    const world = game.world;
    const plans = game.sim.transit.plans();
    const G = GAME_MINUTES_PER_SECOND;
    const out: RailRunner[] = [];
    for (const plan of plans.values()) {
      const mode = plan.line.mode;
      if (!isRailMode(mode) || !plan.ok || !plan.rail || plan.vehicles <= 0 || !plan.legs.length) continue;
      const level = railLevelOf(mode);
      const veh = RAIL_VEHICLES[mode];
      const legs: RailLeg[] = [];
      const L = plan.legs.length;
      const loop = isLoop(plan.line);
      let ok = true;
      for (let k = 0; k < L; k++) {
        const leg = plan.legs[k];
        const rail = leg.rail;
        const prev = plan.legs[(k - 1 + L) % L].rail;
        const next = plan.legs[(k + 1) % L].rail;
        if (!rail || !prev || !next || rail.states.length < 2) {
          ok = false;
          break;
        }
        const states = rail.states;
        const first = states[0];
        const last = states[states.length - 1];
        const offDep = platformOffset(world, leg.from, first);
        const offArr = platformOffset(world, leg.to, last);
        // Duran trenin önü ve arkası: peron ortası ± yarım tren boyu.
        const reach = trainLength(mode) / 2 + Math.max(Math.abs(offDep), Math.abs(offArr)) + 0.5;
        const K = Math.ceil(reach) + 1;
        // Durakta dönmeyen tren aynı durumdan devam eder: yol, önceki ve sonraki bacağın gerçek
        // raylarıyla uzar (peron dışına taşan vagonlar bacak değişirken sıçramaz).
        const prevLast = prev.states[prev.states.length - 1];
        const before = prevLast === first ? prev.states.slice(Math.max(0, prev.states.length - 1 - K), prev.states.length - 1) : [];
        const after = next.states[0] === last ? next.states.slice(1, 1 + K) : [];
        const path = buildTrainPath(world, level, [...before, ...states, ...after], this.height(level), reach);
        if (!path) {
          ok = false;
          break;
        }
        legs.push({
          path,
          c: path.centers.slice(before.length, before.length + states.length),
          profile: rail.profile,
          starts: profileStarts(rail.profile),
          drive: Math.max(0.5, leg.minutes / G),
          dwell: veh.dwellMinutes / G,
          offDep,
          offArr,
          turns: !loop && stateHeading(next.states[0]) === oppositeDir(stateHeading(last)),
          to: leg.to,
        });
      }
      if (!ok) continue;
      const start: number[] = [];
      let T = 0;
      for (const l of legs) {
        start.push(T);
        T += l.drive + l.dwell;
      }
      const prev = this.runners.find((r) => r.id === plan.line.id);
      out.push({ id: plan.line.id, mode, color: plan.line.color, level, plan, n: plan.vehicles, legs, start, T, fill: legs.map(() => NaN), fade: prev?.fade ?? 0 });
    }
    this.runners = out;
  }

  /** Doluluk: gösterilen atamanın hat yükünden, o saatin bacak yükü ÷ saatlik kapasite (otobüslerle aynı). */
  private updateFill(game: Game, a: Assignment | null, hour: number): void {
    const key = `${hour}|${game.sim.traffic.version}|${this.key}|${a ? 1 : 0}`;
    if (key === this.fillKey) return;
    this.fillKey = key;
    for (const r of this.runners) {
      r.fill = r.legs.map(() => NaN);
      if (!a) continue;
      const i = a.plans.findIndex((p: LinePlan) => p.line.id === r.id);
      if (i < 0 || a.plans[i].legs.length !== r.legs.length) continue;
      const h = game.sim.transit.hourLoad(a.plans[i], a.loads[i], hour);
      if (h.capacity <= 0) continue;
      r.fill = Array.from(h.legLoad, (x) => x / h.capacity);
    }
  }

  /** Ölçüm ve testler: hat başına tren sayısı ve ilk vagonların konumu. */
  stats(): { trains: number; byMode: Record<RailModeId, number>; sample: { line: number; mode: RailModeId; x: number; z: number; moving: boolean; leg: number }[] } {
    const byMode = { tram: 0, metro: 0, rail: 0, highSpeedRail: 0 } as Record<RailModeId, number>;
    for (const t of this.trains) byMode[t.mode]++;
    return {
      trains: this.trains.length,
      byMode,
      sample: this.trains.slice(0, 40).map((t) => ({ line: t.line, mode: t.mode, x: t.cars[0].x, z: t.cars[0].z, moving: t.moving, leg: t.leg })),
    };
  }
}

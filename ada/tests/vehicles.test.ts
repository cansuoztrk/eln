import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { LINE_VEHICLES, ROAD_TYPES, roadTypeDef } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { SEA_LEVEL } from "../src/game/world/world";
import { daylight } from "../src/engine/daylight";
import { laneOffset, ROAD_PROFILES, roadProfile } from "../src/engine/roads/profile";
import { Fleet, GAME_MINUTES_PER_SECOND, VEHICLE_KINDS, VEHICLES_PER_SPRITE, visualSpeed, type FleetContext } from "../src/engine/vehicles/fleet";
import { beamGeometry, PART, vehicleGeometry } from "../src/engine/vehicles/models";
import { roadLanePath, seaPath, type LanePath } from "../src/engine/vehicles/paths";
import { busCorridor, ferryStrait, road } from "./helpers";

const W = 64;
const T = (x: number, z: number) => z * W + x;

/** Tohumlu, tekrarlanabilir rastgele sayı (görsel rastgelelik testte sabit olsun). */
function rng(seed = 1): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Çizginin bütün noktaları ve parça ortaları rotanın karelerinde mi. */
function insideTiles(p: LanePath, tiles: number[]): boolean {
  const set = new Set(tiles);
  for (let i = 0; i < p.xs.length; i++) {
    const pts: [number, number][] = [[p.xs[i], p.zs[i]]];
    if (i + 1 < p.xs.length) pts.push([(p.xs[i] + p.xs[i + 1]) / 2, (p.zs[i] + p.zs[i + 1]) / 2]);
    for (const [x, z] of pts) {
      const ok = [0, -1e-6, 1e-6].some((e) => set.has(T(Math.floor(x + e), Math.floor(z + e))));
      if (!ok) return false;
    }
  }
  return true;
}

function ctxOf(g: Game, dt: number, cap = 400): FleetContext {
  return { game: g, dt, view: null, height: (x, z) => g.world.surfaceHeight(x, z), cap, routeBudget: 50 };
}

function run(fleet: Fleet, g: Game, seconds: number, step = 0.1): void {
  for (let t = 0; t < seconds; t += step) fleet.update(ctxOf(g, step));
}

describe("yol enine kesiti", () => {
  it("şerit sayıları katalogla aynı; şeritler asfaltın içinde", () => {
    for (const [id, def] of Object.entries(ROAD_TYPES)) {
      const p = roadProfile(Number(id));
      expect(p.lanes, def.name).toBe(def.lanes);
      for (let j = 0; j < p.lanes; j++) {
        const o = laneOffset(Number(id), j);
        expect(o).toBeGreaterThan(p.median);
        expect(o).toBeLessThan(p.halfWidth);
      }
    }
    expect(Object.keys(ROAD_PROFILES).length).toBe(Object.keys(ROAD_TYPES).length);
  });
});

describe("şerit çizgisi", () => {
  it("düz yol: sağ şeritten gider (doğuya giderken güney yarısı)", () => {
    const tiles = [5, 6, 7, 8, 9].map((x) => T(x, 10));
    const p = roadLanePath(tiles, W, () => 1, 0)!;
    const off = laneOffset(1, 0);
    for (let i = 0; i < p.xs.length; i++) expect(p.zs[i]).toBeCloseTo(10.5 + off, 6);
    expect(p.xs[0]).toBeCloseTo(5.5, 6);
    expect(p.xs[p.xs.length - 1]).toBeCloseTo(9.5, 6);
    expect(p.length).toBeCloseTo(4, 6);
    // Ters yön kuzey yarısından.
    const back = roadLanePath([...tiles].reverse(), W, () => 1, 0)!;
    for (let i = 0; i < back.xs.length; i++) expect(back.zs[i]).toBeCloseTo(10.5 - off, 6);
  });

  it("dönüşler ve geri dönüş rotanın kareleri dışına çıkmaz; her tür ve şeritte", () => {
    const routes = [
      // doğu → kuzey (sola dönüş), kuzey → doğu (sağa dönüş), zikzak
      [T(5, 10), T(6, 10), T(7, 10), T(7, 9), T(7, 8)],
      [T(7, 12), T(7, 11), T(7, 10), T(8, 10), T(9, 10)],
      [T(5, 5), T(6, 5), T(6, 6), T(7, 6), T(7, 7), T(8, 7)],
      // çıkmaz uçta geri dönüş
      [T(5, 20), T(6, 20), T(7, 20), T(6, 20), T(5, 20)],
    ];
    for (const tiles of routes) {
      for (const type of [1, 2, 3, 4, 5]) {
        for (const lane of [0, 1, 2, 9]) {
          const p = roadLanePath(tiles, W, () => type, lane)!;
          expect(p, `${type}/${lane}`).not.toBeNull();
          expect(insideTiles(p, tiles), `${tiles.join(",")} tür ${type} şerit ${lane}`).toBe(true);
          // Uzunluk artar, parçalar rota adımlarına bağlı.
          for (let j = 1; j < p.cum.length; j++) expect(p.cum[j]).toBeGreaterThan(p.cum[j - 1]);
          for (const k of p.step) expect(k).toBeGreaterThanOrEqual(0);
          for (const k of p.step) expect(k).toBeLessThan(tiles.length - 1);
        }
      }
    }
  });

  it("bitişik olmayan kareler ya da tek kare: çizgi yok", () => {
    expect(roadLanePath([T(1, 1), T(3, 1)], W, () => 1, 0)).toBeNull();
    expect(roadLanePath([T(1, 1)], W, () => 1, 0)).toBeNull();
  });

  it("deniz çizgisi uçlarda kare ortasında başlar ve biter, köşeleri yumuşatır", () => {
    const tiles = [T(30, 10), T(31, 11), T(32, 12), T(32, 13), T(32, 14), T(33, 15)];
    const p = seaPath(tiles, W)!;
    expect(p.xs[0]).toBeCloseTo(30.5, 6);
    expect(p.zs[0]).toBeCloseTo(10.5, 6);
    expect(p.xs[p.xs.length - 1]).toBeCloseTo(33.5, 6);
    expect(p.zs[p.zs.length - 1]).toBeCloseTo(15.5, 6);
    expect(p.xs.length).toBeGreaterThan(tiles.length);
  });
});

describe("araç filosu", () => {
  it("yol araçları akımlardan doğar, yalnızca yol karelerinde gider; doğma hızı akımla orantılı", () => {
    const { g } = busCorridor({ perHome: 24 });
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(8); // 08:00, sabah işe gidiş
    const a = g.sim.traffic.peek();
    expect(a).not.toBeNull();
    const fleet = new Fleet(rng(3));
    run(fleet, g, 400);
    expect(fleet.spawned).toBeGreaterThan(0);
    expect(fleet.cars.length).toBeGreaterThan(0);
    const road = g.world.road;
    for (const c of fleet.cars) {
      expect(road[Math.floor(c.z) * W + Math.floor(c.x)], `${c.kind} @ ${c.x.toFixed(2)},${c.z.toFixed(2)}`).not.toBe(0);
      expect(Number.isFinite(c.y)).toBe(true);
    }
    // Saatlik pay ile günlük akım → görsel saniyedeki doğma hızı (her görünen araç VEHICLES_PER_SPRITE araç).
    let daily = 0;
    for (let i = 0; i < a!.streamVehicles.length; i++) daily += a!.streamVehicles[i];
    expect(daily).toBeGreaterThan(0);
    const before = fleet.spawned;
    run(fleet, g, 400);
    const rate = (fleet.spawned - before) / 400;
    // Bu saatte günlük aracın en fazla tamamı (gidiş + dönüş payı ≤ 1) yolda olabilir.
    expect(rate).toBeLessThanOrEqual(((2 * daily) / 60) * (GAME_MINUTES_PER_SECOND / VEHICLES_PER_SPRITE) + 1e-9);
    expect(rate).toBeGreaterThan(0);
  });

  it("duraklatılmışken araçlar yerinde durur, sayı değişmez", () => {
    const { g } = busCorridor({ perHome: 24 });
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(8);
    const fleet = new Fleet(rng(5));
    run(fleet, g, 400);
    expect(fleet.cars.length).toBeGreaterThan(0);
    g.sim.time.setSpeed(0);
    const snap = fleet.cars.map((c) => [c.x, c.z]);
    const n = fleet.spawned;
    run(fleet, g, 5);
    expect(fleet.spawned).toBe(n);
    expect(fleet.cars.map((c) => [c.x, c.z])).toEqual(snap);
  });

  it("yol kaldırılınca üstündeki araçlar iner", () => {
    const { g } = busCorridor({ perHome: 24 });
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(8);
    const fleet = new Fleet(rng(7));
    const through = () => fleet.cars.filter((c) => Array.from(c.path.tiles).includes(T(30, 10)));
    for (let t = 0; t < 1500 && !through().length; t += 1) fleet.update(ctxOf(g, 1));
    expect(through().length).toBeGreaterThan(0);
    expect(g.removeRoads(28, 10, 32, 10).ok).toBe(true);
    run(fleet, g, 2);
    for (const c of fleet.cars) expect(Array.from(c.path.tiles).includes(T(30, 10))).toBe(false);
  });

  it("otobüs: hat başına çözümdeki araç sayısı; güzergâh yolunda ilerler, duraklarda bekler; doluluk hattın yükünden", () => {
    const { g, west, east } = busCorridor();
    const r = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 10 });
    expect(r.ok, r.message).toBe(true);
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(8);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    const fleet = new Fleet(rng(9));
    run(fleet, g, 2);
    const buses = () => fleet.lines.filter((l) => l.kind === "bus");
    expect(buses().length).toBe(plan.vehicles);
    const road = g.world.road;
    const legTiles = new Set(plan.legs.flatMap((l) => l.tiles));
    for (const b of buses()) {
      expect(road[Math.floor(b.z) * W + Math.floor(b.x)]).not.toBe(0);
      expect(legTiles.has(Math.floor(b.z) * W + Math.floor(b.x))).toBe(true);
    }
    // İlerler: bir süre sonra konumlar değişir; bütün döngü boyunca hem sürüş hem durak görülür.
    const p0 = buses().map((b) => [b.x, b.z]);
    run(fleet, g, 3);
    const p1 = buses().map((b) => [b.x, b.z]);
    expect(p1).not.toEqual(p0);
    let moving = 0;
    let dwelling = 0;
    const cycle = plan.cycle / GAME_MINUTES_PER_SECOND;
    for (let t = 0; t < cycle; t += 0.5) {
      fleet.update(ctxOf(g, 0.5));
      for (const b of buses()) {
        if (b.moving) moving++;
        else {
          dwelling++;
          // Durakta: bekleme bir durak karesinin yanında (bacak ucunda) olur.
          const stopTiles = [plan.legs[b.leg].tiles[plan.legs[b.leg].tiles.length - 1], plan.legs[(b.leg + 1) % plan.legs.length].tiles[0]];
          const near = stopTiles.some((t2) => Math.hypot((t2 % W) + 0.5 - b.x, Math.floor(t2 / W) + 0.5 - b.z) < 1.01);
          expect(near).toBe(true);
        }
      }
    }
    expect(moving).toBeGreaterThan(0);
    expect(dwelling).toBeGreaterThan(0);
    // Doluluk: saatlik bacak yükü ÷ saatlik kapasite (sabah gidiş bacağında yolcu var).
    const a = g.sim.traffic.peek()!;
    const i = a.plans.findIndex((p) => p.line.id === r.line!.id);
    const h = g.sim.transit.hourLoad(a.plans[i], a.loads[i], 8);
    const fills = new Set(buses().map((b) => b.fill));
    for (const f of fills) if (!Number.isNaN(f)) expect([...h.legLoad].map((x) => x / h.capacity)).toContain(f);
    expect(h.capacity).toBe((60 / 10) * LINE_VEHICLES.bus.capacity);
  });

  it("otobüsler sefer saatleri dışında çekilir", () => {
    const { g, west, east } = busCorridor();
    expect(g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 10 }).ok).toBe(true);
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(2); // 02:00
    const fleet = new Fleet(rng(11));
    run(fleet, g, 3);
    expect(fleet.lines.length).toBe(0);
  });

  it("feribot: denizde, rotanın su karelerinde gider ve iskelede bekler", () => {
    const { g, west, east } = ferryStrait();
    const r = g.createLine({ mode: "ferry", stops: [west.id, east.id], loop: false, headway: 20 });
    expect(r.ok, r.message).toBe(true);
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(9);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    const fleet = new Fleet(rng(13));
    const cycle = plan.cycle / GAME_MINUTES_PER_SECOND;
    let moving = 0;
    let docked = 0;
    const sea = new Set(plan.legs.flatMap((l) => l.tiles));
    for (let t = 0; t < cycle; t += 1) {
      fleet.update(ctxOf(g, 1));
      const ferries = fleet.lines.filter((l) => l.kind === "ferry");
      expect(ferries.length).toBe(plan.vehicles);
      for (const f of ferries) {
        expect(f.y).toBe(SEA_LEVEL);
        expect(g.world.isWater(Math.floor(f.x), Math.floor(f.z))).toBe(true);
        expect(sea.has(Math.floor(f.z) * W + Math.floor(f.x))).toBe(true);
        if (f.moving) moving++;
        else docked++;
      }
    }
    expect(moving).toBeGreaterThan(0);
    expect(docked).toBeGreaterThan(0);
  });

  it("feribot rotası boyunca konum değişir (limandan çıkar, karşıya varır)", () => {
    const { g, west, east } = ferryStrait();
    const r = g.createLine({ mode: "ferry", stops: [west.id, east.id], loop: false, headway: 20 });
    expect(r.ok).toBe(true);
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(9);
    const fleet = new Fleet(rng(17));
    const xs: number[] = [];
    const plan = g.sim.transit.planOf(r.line!.id)!;
    const cycle = plan.cycle / GAME_MINUTES_PER_SECOND;
    for (let t = 0; t < cycle; t += 1) {
      fleet.update(ctxOf(g, 1));
      xs.push(fleet.lines[0].x);
    }
    // Batı iskelesi x≈28, doğu iskelesi x≈35: iki kıyıya da yaklaşır.
    expect(Math.min(...xs)).toBeLessThan(29.2);
    expect(Math.max(...xs)).toBeGreaterThan(34.8);
  });

  it("hız: adımın sınırı yol türünden (iki karenin yavaşı); anlık hız serbest hızı aşmaz", () => {
    const { g } = busCorridor({ perHome: 24 });
    road(g, 5, 10, 60, 10, 3);
    g.sim.time.setSpeed(1);
    g.sim.advanceHours(8);
    const fleet = new Fleet(rng(19));
    run(fleet, g, 400);
    expect(fleet.cars.length).toBeGreaterThan(0);
    const road1 = g.world.road;
    let arterial = 0;
    for (const c of fleet.cars) {
      for (let k = 0; k < c.speeds.length; k++) {
        const ta = roadTypeDef(road1[c.path.tiles[k]]).speedKmh;
        const tb = roadTypeDef(road1[c.path.tiles[k + 1]]).speedKmh;
        expect(c.speeds[k]).toBeCloseTo(visualSpeed(Math.min(ta, tb)), 6);
        if (Math.min(ta, tb) === 60) arterial++;
      }
      expect(c.v).toBeLessThanOrEqual(c.speeds[c.path.step[c.j]] + 1e-9);
    }
    expect(arterial).toBeGreaterThan(0);
  });
});

describe("gün ışığı", () => {
  it("gece yarısı gece, öğlen gündüz; şafakta ve akşam geçiş yumuşak", () => {
    expect(daylight(0).night).toBe(1);
    expect(daylight(3).night).toBe(1);
    expect(daylight(12).night).toBe(0);
    expect(daylight(16).night).toBe(0);
    expect(daylight(22).night).toBe(1);
    expect(daylight(6).night).toBeGreaterThan(0.2);
    expect(daylight(6).night).toBeLessThan(0.8);
    expect(daylight(6).twilight).toBeGreaterThan(0.5);
    expect(daylight(12).twilight).toBe(0);
    let prev = daylight(4).night;
    for (let h = 4; h <= 8; h += 0.1) {
      const n = daylight(h).night;
      expect(n).toBeLessThanOrEqual(prev + 1e-12);
      prev = n;
    }
    expect(daylight(24 + 12).night).toBe(0);
  });
});

describe("araç modelleri", () => {
  it("farlar önde (+z, gidiş yönü), stop lambaları arkada", () => {
    for (const kind of VEHICLE_KINDS) {
      if (kind === "ferry") continue;
      const g = vehicleGeometry(kind);
      const pos = g.getAttribute("position");
      const facade = g.getAttribute("aFacade");
      let head = 0;
      let tail = 0;
      let headZ = 0;
      let tailZ = 0;
      for (let i = 0; i < pos.count; i++) {
        const part = Math.round(facade.getZ(i));
        if (part === PART.Head) {
          head++;
          headZ += pos.getZ(i);
        } else if (part === PART.Tail) {
          tail++;
          tailZ += pos.getZ(i);
        }
      }
      expect(head, kind).toBeGreaterThan(0);
      expect(tail, kind).toBeGreaterThan(0);
      expect(headZ / head, kind).toBeGreaterThan(0);
      expect(tailZ / tail, kind).toBeLessThan(0);
    }
  });

  it("far ışığı yola düşer: yüzü yukarı bakar (üstten görünür) ve aracın önüne uzanır", () => {
    const pos = beamGeometry().getAttribute("position");
    expect(pos.count % 3).toBe(0);
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i < pos.count; i += 3) {
      a.fromBufferAttribute(pos, i);
      b.fromBufferAttribute(pos, i + 1).sub(a);
      c.fromBufferAttribute(pos, i + 2).sub(a);
      expect(b.cross(c).y).toBeGreaterThan(0);
    }
    for (let i = 0; i < pos.count; i++) expect(pos.getZ(i)).toBeGreaterThanOrEqual(0);
  });
});

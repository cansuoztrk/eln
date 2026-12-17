import { describe, expect, it } from "vitest";
import { platformOffset, RailFleet, trainLength, type RailTrain } from "../src/engine/rail/railFleet";
import { buildTrainPath, laneOffset, profileAt, profileStarts, trainPathAt, type RailHeight } from "../src/engine/rail/trainPaths";
import { DIR8_DX, DIR8_DZ, RAIL_VEHICLES } from "../src/game/catalog/rail";
import type { Game } from "../src/game/game";
import { lineDailyCost, planHeadwayAt, vehiclesAt, type LinePlan } from "../src/game/transport/lines";
import { LINE_VEHICLES } from "../src/game/catalog/transport";
import { profilePosition, stateHeading, stateTile, stationOf, stationPlatforms } from "../src/game/transport/RailNetwork";
import { railCorridor } from "./helpers";

/**
 * Görsel trenler (Aşama 4, çizimden bağımsız mantık): trenin yolu rayın eğrilerinden çıkar, çift
 * hatta gidiş yönünün sağındaki hattadır; hız profili ikili aramayla doğru okunur; duran tren
 * peronun ortasındadır; çalışan tren sayısı hattın o saatteki sefer düzeninden gelir; görsel saat
 * duraklatılınca durur ve hızla orantılı ilerler; trenin vagonları hiçbir anda sıçramaz.
 */

const flat: RailHeight = () => 0;

function setup() {
  const c = railCorridor();
  const g = c.g;
  const tram = g.createLine({ mode: "tram", stops: [c.tramWest.id, c.tramEast.id], loop: false, vehicles: 3, headway: 10 });
  expect(tram.ok, tram.message).toBe(true);
  const metro = g.createLine({ mode: "metro", stops: [c.metroWest.id, c.metroEast.id], loop: false, vehicles: 2, headway: 6 });
  expect(metro.ok, metro.message).toBe(true);
  // Gündüz: iki hat da çalışıyor (gece seferi yok).
  while (Math.floor(g.sim.time.minutes / 60) % 24 < 9) g.sim.advanceHours(1);
  g.sim.ensureFresh();
  const tramPlan = g.sim.transit.planOf(tram.line!.id)!;
  const metroPlan = g.sim.transit.planOf(metro.line!.id)!;
  expect(tramPlan.ok && metroPlan.ok).toBe(true);
  return { ...c, g, tramPlan, metroPlan };
}

/** Isınmış filo: ilk güncelleme trenleri görünür yapar (belirme), saat ilerlemez. */
function fleetOf(g: Game): RailFleet {
  const f = new RailFleet(() => flat);
  f.update(g, 0, 1, null);
  return f;
}

const center = (t: RailTrain) => {
  const a = t.cars[0];
  const b = t.cars[t.cars.length - 1];
  return { x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 };
};

const snapshot = (f: RailFleet) => f.trains.map((t) => ({ line: t.line, leg: t.leg, moving: t.moving, cars: t.cars.map((c) => ({ ...c })) }));

describe("tren yolu", () => {
  it("rayın eğrilerinden kurulur: sürekli, kare ortalarına denk, çift hatta sağdaki hatta", () => {
    const { g, tramPlan } = setup();
    for (const leg of tramPlan.legs) {
      const states = leg.rail!.states;
      const path = buildTrainPath(g.world, 0, states, flat, 1)!;
      expect(path).not.toBeNull();
      // Örnekler arasında sıçrama yok.
      for (let k = 1; k < path.xs.length; k++) expect(Math.hypot(path.xs[k] - path.xs[k - 1], path.zs[k] - path.zs[k - 1])).toBeLessThan(0.6);
      // k. durumun kare ortası, gidiş yönünün sağına yarım hat aralığı kaymış.
      const out = [0, 0, 0, 0, 0];
      for (let k = 0; k < states.length; k++) {
        const i = stateTile(states[k]);
        const h = stateHeading(states[k]);
        const x = (i % g.world.width) + 0.5;
        const z = Math.floor(i / g.world.width) + 0.5;
        const off = laneOffset(g.world, 0, i);
        expect(off).toBeGreaterThan(0);
        // Sağ taraf (−tz, tx); düz hatta teğet yönün kendisi.
        const len = Math.hypot(DIR8_DX[h], DIR8_DZ[h]);
        const tx = DIR8_DX[h] / len;
        const tz = DIR8_DZ[h] / len;
        trainPathAt(path, path.centers[k], out);
        expect(out[0]).toBeCloseTo(x - tz * off, 3);
        expect(out[2]).toBeCloseTo(z + tx * off, 3);
        if (k > 0) expect(path.centers[k] - path.centers[k - 1]).toBeCloseTo(1, 3);
      }
      // İki uçta düz uzantı.
      expect(path.centers[0]).toBeCloseTo(1, 3);
      expect(path.length - path.centers[states.length - 1]).toBeCloseTo(1, 3);
    }
  });

  it("hız profili ikili aramayla okunur (doğrusal okumayla aynı sonuç)", () => {
    const { tramPlan, metroPlan } = setup();
    for (const plan of [tramPlan, metroPlan]) {
      const p = plan.legs[0].rail!.profile;
      const starts = profileStarts(p);
      expect(starts[starts.length - 1]).toBeCloseTo(p.total, 6);
      const out = [0, 0];
      for (let k = 0; k <= 200; k++) {
        const t = (p.total * k) / 200;
        profileAt(p, starts, t, out);
        const ref = profilePosition(p, t);
        expect(out[0]).toBe(ref.segment);
        expect(out[1]).toBeCloseTo(ref.fraction, 6);
      }
    }
  });
});

describe("tren filosu", () => {
  it("çalışan tren sayısı hattın o saatteki sefer düzeninden gelir; metro yer altında", () => {
    const { g, tramPlan, metroPlan } = setup();
    const f = fleetOf(g);
    const hour = Math.floor(g.sim.time.minutes / 60) % 24;
    const want = (p: LinePlan) => vehiclesAt(p, hour);
    expect(want(tramPlan)).toBeGreaterThan(0);
    expect(want(metroPlan)).toBeGreaterThan(0);
    const of = (id: number) => f.trains.filter((t) => t.line === id);
    expect(of(tramPlan.line.id).length).toBe(want(tramPlan));
    expect(of(metroPlan.line.id).length).toBe(want(metroPlan));
    // Hiçbir zaman satın alınandan fazla tren çalışmaz.
    expect(of(tramPlan.line.id).length).toBeLessThanOrEqual(tramPlan.line.vehicles);
    for (const t of of(metroPlan.line.id)) expect(t.level).toBe(1);
    for (const t of of(tramPlan.line.id)) {
      expect(t.level).toBe(0);
      expect(t.cars.length).toBe(RAIL_VEHICLES.tram.cars);
    }
    expect(f.stats().byMode.tram).toBe(want(tramPlan));
  });

  it("gece seferi: tramvay ve metro gece saatinde gece aralığıyla çalışır; gece seferi kapanınca gece tren ve kapasite yok, gider azalır", () => {
    const c = railCorridor();
    const g = c.g;
    const tram = g.createLine({ mode: "tram", stops: [c.tramWest.id, c.tramEast.id], loop: false, vehicles: 3, headway: 10, nightHeadway: 30 });
    expect(tram.ok, tram.message).toBe(true);
    const metro = g.createLine({ mode: "metro", stops: [c.metroWest.id, c.metroEast.id], loop: false, vehicles: 2, headway: 6, nightHeadway: 20 });
    expect(metro.ok, metro.message).toBe(true);
    while (Math.floor(g.sim.time.minutes / 60) % 24 !== 2) g.sim.advanceHours(1);
    g.sim.ensureFresh();
    const transit = g.sim.transit;
    const f = fleetOf(g);
    for (const [r, night] of [
      [tram, 30],
      [metro, 20],
    ] as const) {
      const p = transit.plans().get(r.line!.id)!;
      const mode = p.line.mode;
      expect(planHeadwayAt(p, 2), mode).toBe(night);
      expect(transit.hourlyCapacity(p, 2)).toBeCloseTo((60 / night) * LINE_VEHICLES[mode].capacity, 9);
      expect(transit.hourlyCapacity(p, 12)).toBeCloseTo((60 / p.headway) * LINE_VEHICLES[mode].capacity, 9);
      // Gece 02.00'de çalışan trenler gece düzeninden (gündüzden az ya da eşit).
      expect(vehiclesAt(p, 2)).toBeGreaterThan(0);
      expect(vehiclesAt(p, 2)).toBeLessThanOrEqual(vehiclesAt(p, 12));
      expect(f.trains.filter((t) => t.line === p.line.id).length, mode).toBe(vehiclesAt(p, 2));
    }
    const before = lineDailyCost(transit.plans().get(tram.line!.id)!);
    expect(g.updateLine(tram.line!.id, { nightHeadway: 0 }).ok).toBe(true);
    const off = g.sim.transit.plans().get(tram.line!.id)!;
    expect(planHeadwayAt(off, 2)).toBe(0);
    expect(g.sim.transit.hourlyCapacity(off, 2)).toBe(0);
    expect(lineDailyCost(off)).toBeLessThan(before);
    const later = fleetOf(g);
    expect(later.trains.filter((t) => t.line === tram.line!.id).length).toBe(0);
    expect(later.trains.filter((t) => t.line === metro.line!.id).length).toBe(vehiclesAt(g.sim.transit.plans().get(metro.line!.id)!, 2));
  });

  it("duran tren peronun ortasındadır", () => {
    const { g, tramPlan } = setup();
    const G = 0.132;
    const legs = tramPlan.legs;
    // İlk tren (aşamasız) ilk bacağın sürüşünü bitirip varış durağında beklerken.
    const drive = Math.max(0.5, legs[0].minutes / G);
    const dwell = RAIL_VEHICLES.tram.dwellMinutes / G;
    const f = fleetOf(g);
    f.update(g, drive + dwell * 0.3, 0, null);
    const t = f.trains.find((x) => x.line === tramPlan.line.id && x.leg === 0)!;
    expect(t).toBeDefined();
    expect(t.moving).toBe(false);
    const stop = g.world.buildings.get(legs[0].to)!;
    const last = legs[0].rail!.states[legs[0].rail!.states.length - 1];
    const plats = stationPlatforms(g.world, stop, stationOf(stop)!).filter((p) => p.tiles.includes(stateTile(last)));
    expect(plats.length).toBe(1);
    const tiles = plats[0].tiles;
    const W = g.world.width;
    const mx = tiles.reduce((s, i) => s + (i % W) + 0.5, 0) / tiles.length;
    const c = center(t);
    // Doğu-batı peronu: boyuna peronun ortası, enine sağdaki hat.
    expect(Math.abs(c.x - mx)).toBeLessThan(0.02);
    expect(platformOffset(g.world, stop.id, last)).toBeCloseTo(mx - ((stateTile(last) % W) + 0.5), 6);
    // Trenin boyu vagonların toplamı kadar.
    const a = t.cars[0];
    const b = t.cars[t.cars.length - 1];
    const cl = trainLength("tram") / t.cars.length;
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeCloseTo(cl * (t.cars.length - 1), 2);
  });

  it("duraklatılınca trenler durur; görsel saat hızla orantılı ilerler", () => {
    const { g } = setup();
    const f = fleetOf(g);
    f.update(g, 3, 0.016, null);
    const before = snapshot(f);
    for (let k = 0; k < 10; k++) f.update(g, 0, 0.016, null);
    expect(snapshot(f)).toEqual(before);
    // 2× hızda bir kare, 1× hızda iki kareyle aynı yere götürür.
    const a = fleetOf(g);
    const b = fleetOf(g);
    a.update(g, 0.4, 0.016, null);
    b.update(g, 0.2, 0.016, null);
    b.update(g, 0.2, 0.016, null);
    expect(snapshot(a)).toEqual(snapshot(b));
  });

  it("vagonlar bir tam turda hiç sıçramaz (kalkış, varış, uçta dönüş dahil)", () => {
    const { g, tramPlan, metroPlan } = setup();
    const f = fleetOf(g);
    const G = 0.132;
    for (const plan of [tramPlan, metroPlan]) {
      const mode = plan.line.mode as "tram" | "metro";
      const dwell = RAIL_VEHICLES[mode].dwellMinutes / G;
      const T = plan.legs.reduce((s, l) => s + Math.max(0.5, l.minutes / G) + dwell, 0);
      const ref = new RailFleet(() => flat);
      ref.update(g, 0, 1, null);
      const first = () => ref.trains.find((t) => t.line === plan.line.id)!;
      let prev = first().cars.map((c) => ({ ...c }));
      let maxJump = 0;
      const step = 0.05;
      for (let tau = step; tau <= T + step; tau += step) {
        ref.update(g, step, 0, null);
        const cur = first().cars;
        const n = cur.length;
        // Uçta kabin değişince vagonların sırası ters döner (öndeki kabin arkadaki olur): her vagon
        // kendi önceki yerine ya da aynalı vagonun önceki yerine yakın olmalı.
        for (let j = 0; j < n; j++) {
          const d0 = Math.hypot(cur[j].x - prev[j].x, cur[j].z - prev[j].z);
          const d1 = Math.hypot(cur[j].x - prev[n - 1 - j].x, cur[j].z - prev[n - 1 - j].z);
          maxJump = Math.max(maxJump, Math.min(d0, d1));
        }
        prev = cur.map((c) => ({ ...c }));
      }
      // En hızlı aracın 0,05 görsel saniyede gittiği yol bir karenin üçte birinden azdır.
      expect(maxJump).toBeLessThan(0.34);
    }
    expect(f.trains.length).toBeGreaterThan(0);
  });
});

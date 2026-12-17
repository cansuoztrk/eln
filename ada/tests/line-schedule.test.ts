import { describe, expect, it } from "vitest";
import { RAIL_VEHICLES } from "../src/game/catalog/rail";
import { LINE_VEHICLES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, serializeGame } from "../src/game/save/serialize";
import { TRANSIT } from "../src/game/sim/balance";
import { emptyLoad, GROUPS, inService } from "../src/game/sim/TransitSystem";
import { addDraftStop, addDraftWaypoint, beginDraftInsert, removeDraftStop, settleDraft, undoDraftStep, type DraftStops } from "../src/game/transport/lineDraft";
import { headwayAt, lineDailyCost, nightVehicles, normalizeNightHeadway, normalizeServiceHours, runsPerDay, vehiclesAt } from "../src/game/transport/lines";
import type { Building } from "../src/game/world/world";
import { busCorridor, households, place, railCorridor } from "./helpers";

/** Taslağa bir adımı uygular (oturumun yaptığı gibi). */
function apply(d: DraftStops, patch: Partial<DraftStops> | null): DraftStops {
  expect(patch).not.toBeNull();
  return settleDraft({ ...d, ...patch! });
}

function add(d: DraftStops, id: number): DraftStops {
  const r = addDraftStop(d, id);
  expect(r.ok, r.message).toBe(true);
  return apply(d, r.ok ? r.patch : null);
}

const draft = (stops: number[], extra: Partial<DraftStops> = {}): DraftStops => ({ stops, waypoints: stops.map(() => []), loop: false, insert: null, ...extra });

describe("hat taslağı: iki durağın arasına durak", () => {
  it("araya eklenen duraklar sırayla girer; geri al önce onları, sonra eklemeyi geri alır", () => {
    let d = draft([1, 2, 3]);
    d = apply(d, beginDraftInsert(d, 0));
    expect(d.insert).toEqual({ at: 1, added: 0 });
    d = add(d, 7);
    d = add(d, 8);
    expect(d.stops).toEqual([1, 7, 8, 2, 3]);
    expect(d.insert).toEqual({ at: 3, added: 2 });
    // Komşu durak art arda gelemez.
    expect(addDraftStop(d, 8).ok).toBe(false);
    expect(addDraftStop(d, 2).ok).toBe(false);
    d = apply(d, undoDraftStep(d));
    expect(d.stops).toEqual([1, 7, 2, 3]);
    d = apply(d, undoDraftStep(d));
    expect(d.stops).toEqual([1, 2, 3]);
    expect(d.insert).toEqual({ at: 1, added: 0 });
    d = apply(d, undoDraftStep(d));
    expect(d.insert).toBeNull();
    // Ekleme bitince sıradaki durak yine sona eklenir.
    d = add(d, 9);
    expect(d.stops).toEqual([1, 2, 3, 9]);
  });

  it("gidiş-dönüşte son duraktan sonra araya eklenmez; halkada son ile ilk durağın arasına eklenir", () => {
    expect(beginDraftInsert(draft([1, 2, 3]), 2)).toBeNull();
    let d = draft([1, 2, 3], { loop: true });
    d = apply(d, beginDraftInsert(d, 2));
    expect(addDraftStop(d, 1).ok).toBe(false);
    d = add(d, 5);
    expect(d.stops).toEqual([1, 2, 3, 5]);
    expect(d.loop).toBe(true);
  });

  it("feribot: bölünen bacağın ara noktaları eski sonraki durağa varan bacakta kalır; geri alınca birleşir", () => {
    let d: DraftStops = { stops: [1, 2], waypoints: [[100, 101]], loop: false, insert: null };
    d = apply(d, beginDraftInsert(d, 0));
    expect(addDraftWaypoint(d, 300).ok).toBe(false);
    d = add(d, 9);
    expect(d.stops).toEqual([1, 9, 2]);
    // Son eleman, son duraktan sonra çizilecek bacağın (henüz boş) ara noktalarıdır.
    expect(d.waypoints).toEqual([[], [100, 101], []]);
    d = apply(d, undoDraftStep(d));
    expect(d.waypoints).toEqual([[100, 101], []]);
  });

  it("gerçek tramvay hattı: araya eklenen durak sırada yerini alır, tramvay orada durur, yolcu biner", () => {
    const c = railCorridor();
    const { g, tramWest: W, tramEast: E } = c;
    // Batıdaki ve doğudaki durakların arasında, yolun kuzeyinde bir apartman; önünde yeni durak.
    const home = place(g, "apartment", 26, 8);
    const M = place(g, "tram_stop", 27, 11, 2);
    g.sim.refresh();
    expect(g.sim.city.sims.get(home.id)?.active && g.sim.city.sims.get(M.id)?.active).toBe(true);
    // Apartmanda oturanlar doğudaki bürolarda çalışır (iş eşleştirmesinin seçimine bırakılmaz).
    const offices = c.offices;
    let k = 0;
    for (const h of households(g, home, 10, { size: 2, workers: 2, kind: 2 })) {
      while (h.jobs.length < h.workers) {
        const o = offices[k++ % offices.length];
        h.jobs.push(o.id);
        g.sim.city.sim(o.id).employees++;
      }
    }
    const r = g.createLine({ mode: "tram", stops: [W.id, E.id], loop: false, vehicles: 3, headway: 10 });
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    g.sim.ensureFresh();
    const before = g.sim.transit.planOf(id)!;
    expect(before.ok).toBe(true);
    expect(before.legs.map((l) => [l.from, l.to])).toEqual([
      [W.id, E.id],
      [E.id, W.id],
    ]);
    const day = () => {
      const d0 = Math.floor(g.sim.time.minutes / 1440);
      while (Math.floor(g.sim.time.minutes / 1440) === d0) g.sim.advanceHours(1);
    };
    day();
    // Durak hatta değilken kimse oradan binmez.
    expect(g.sim.transit.stationDay.get(M.id)).toBeUndefined();

    // Oturumun yaptığı gibi: taslakta ilk bacağın arasına durak eklenir, hat güncellenir.
    let d = draft([W.id, E.id]);
    d = apply(d, beginDraftInsert(d, 0));
    d = add(d, M.id);
    expect(d.stops).toEqual([W.id, M.id, E.id]);
    const u = g.updateLine(id, { stops: d.stops, waypoints: d.waypoints, loop: d.loop });
    expect(u.ok, u.message).toBe(true);
    g.sim.ensureFresh();
    const after = g.sim.transit.planOf(id)!;
    expect(after.ok).toBe(true);
    expect(after.line.stops).toEqual([W.id, M.id, E.id]);
    expect(after.order.seq).toEqual([W.id, M.id, E.id, M.id]);
    expect(after.legs.map((l) => [l.from, l.to])).toEqual([
      [W.id, M.id],
      [M.id, E.id],
      [E.id, M.id],
      [M.id, W.id],
    ]);
    // Aynı ray: yol uzamaz; yeni durakta tramvay durur (iki yönde bekleme, yavaşlama ve kalkış).
    expect(after.legs[0].meters + after.legs[1].meters).toBeCloseTo(before.legs[0].meters, 6);
    expect(after.legs[0].tiles.at(-1)).toBe(after.legs[1].tiles[0]);
    const dwell = RAIL_VEHICLES.tram.dwellMinutes;
    expect(after.cycle).toBeCloseTo(after.legs.reduce((m, l) => m + l.minutes, 0) + 4 * dwell, 9);
    expect(after.cycle - before.cycle).toBeGreaterThan(2 * dwell);
    expect(after.legs[0].rail!.profile.total).toBeLessThan(before.legs[0].rail!.profile.total);
    // Ertesi gün yeni duraktan binen ve inen var.
    day();
    expect(g.sim.transit.stationDay.get(M.id)?.flow ?? 0).toBeGreaterThan(0);
    expect(g.sim.transit.lastDay.get(id)!.carried).toBeGreaterThan(0);
  });

  it("durak çıkarmak araya eklemeyi bitirir; halka üç duraktan aza inince gidiş-dönüş olur", () => {
    let d = draft([1, 2, 3, 4]);
    d = apply(d, beginDraftInsert(d, 1));
    d = apply(d, removeDraftStop(d, 3));
    expect(d.insert).toBeNull();
    let loop = draft([1, 2, 3], { loop: true });
    loop = apply(loop, removeDraftStop(loop, 0));
    expect(loop.loop).toBe(false);
  });
});

describe("sefer saatleri ve gece seferi", () => {
  const schedule = { headway: 10, firstHour: 6, lastHour: 23, nightHeadway: 0 };

  it("varsayılan düzen Aşama 3 kurallarıyla aynı: 06.00–23.00, gece seferi yok", () => {
    for (let h = 0; h < 24; h++) expect(headwayAt(schedule, h) > 0).toBe(inService(h));
    expect(runsPerDay(schedule)).toBe(((TRANSIT.serviceEndHour - TRANSIT.serviceStartHour) * 60) / 10);
    const plan = { line: { ...schedule, mode: "bus" as const }, cycle: 37, vehicles: 4 };
    // Gider bit düzeyinde eski formülle aynı: araç × araç başına günlük gider.
    expect(lineDailyCost(plan)).toBe(4 * LINE_VEHICLES.bus.dailyCost);
    expect(nightVehicles(plan)).toBe(0);
    expect(vehiclesAt(plan, 3)).toBe(0);
    expect(vehiclesAt(plan, 12)).toBe(4);
  });

  it("gece seferi: gece saatlerinde gece aralığı, araç sayısı turdan; gider çalışılan saate göre", () => {
    const s = { ...schedule, nightHeadway: 30 };
    expect(headwayAt(s, 2)).toBe(30);
    expect(headwayAt(s, 23)).toBe(30);
    expect(headwayAt(s, 6)).toBe(10);
    expect(runsPerDay(s)).toBe((17 * 60) / 10 + (7 * 60) / 30);
    const plan = { line: { ...s, mode: "bus" as const }, cycle: 37, vehicles: 4 };
    expect(nightVehicles(plan)).toBe(2);
    expect(vehiclesAt(plan, 2)).toBe(2);
    const daily = LINE_VEHICLES.bus.dailyCost;
    expect(lineDailyCost(plan)).toBeCloseTo(4 * daily + (2 * daily * 7) / 17, 9);
  });

  it("saatler ve gece aralığı güvenli değerlere getirilir", () => {
    expect(normalizeServiceHours(5, 22)).toEqual({ firstHour: 5, lastHour: 22 });
    expect(normalizeServiceHours(10, 3)).toEqual({ firstHour: 10, lastHour: 11 });
    expect(normalizeServiceHours(-4, 99)).toEqual({ firstHour: 0, lastHour: 24 });
    expect(normalizeServiceHours("x", null)).toEqual({ firstHour: 6, lastHour: 23 });
    expect(normalizeNightHeadway(0)).toBe(0);
    expect(normalizeNightHeadway(-5)).toBe(0);
    expect(normalizeNightHeadway("30")).toBe(0);
    expect(normalizeNightHeadway(28)).toBe(30);
    expect(normalizeNightHeadway(500)).toBe(60);
  });
});

function nightLine(g: Game, west: Building, east: Building, nightHeadway: number) {
  const r = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 10, nightHeadway });
  expect(r.ok, r.message).toBe(true);
  return r.line!;
}

describe("gece seferi simülasyonda", () => {
  it("gece kapasitesi gece yolcusunu taşır; gündüz saatleri dışında gece seferi yoksa binilmez", () => {
    const { g, west, east } = busCorridor();
    const l = nightLine(g, west, east, 30);
    const plan = g.sim.transit.planOf(l.id)!;
    expect(plan.ok).toBe(true);
    const L = plan.order.seq.length;
    const load = emptyLoad(L);
    const back = GROUPS.indexOf("otherBack");
    load.board[back * L + 0] = 2000;
    load.ride[back * L + 0] = 2000;
    load.alight[back * L + 1] = 2000;
    const cap = LINE_VEHICLES.bus.capacity;
    expect(g.sim.transit.hourLoad(plan, load, 23).capacity).toBe(2 * cap);
    expect(g.sim.transit.hourLoad(plan, load, 12).capacity).toBe(6 * cap);
    const withNight = g.sim.transit.dayOf(plan, load);
    g.updateLine(l.id, { nightHeadway: 0 });
    const noNight = g.sim.transit.dayOf(g.sim.transit.planOf(l.id)!, load);
    expect(withNight.carried).toBeGreaterThan(noNight.carried);
    expect(withNight.unserved).toBeLessThan(noNight.unserved);
    expect(withNight.cost).toBeGreaterThan(noNight.cost);
  });

  it("gece otobüsleri gece saatlerinde yol akımına girer; gece seferi yoksa gece yolda otobüs yok", () => {
    const { g, west, east } = busCorridor();
    const l = nightLine(g, west, east, 30);
    // Atama durumun saf işlevidir: hat değişince yeniden hesaplanır.
    const busAt = (a: ReturnType<Game["sim"]["traffic"]["compute"]>, hour: number) => {
      const st = g.sim.traffic.hourState(a, hour);
      let sum = 0;
      for (let i = 0; i < st.flow.length; i++) sum += st.flow[i];
      return sum;
    };
    const withNight = g.sim.traffic.compute();
    expect(withNight.busGroups).not.toBeNull();
    g.updateLine(l.id, { nightHeadway: 0 });
    const noNight = g.sim.traffic.compute();
    expect(noNight.busGroups).toBeNull();
    expect(busAt(withNight, 2)).toBeGreaterThan(busAt(noNight, 2));
    // Gündüz saatinde iki düzen aynı otobüs akımını verir.
    expect(busAt(withNight, 12)).toBeCloseTo(busAt(noNight, 12), 3);
  });

  it("sefer saatleri kayda yazılır ve geri okunur; saatleri olmayan eski hat varsayılanı alır", () => {
    const { g, west, east } = busCorridor();
    const l = nightLine(g, west, east, 20);
    g.updateLine(l.id, { firstHour: 5, lastHour: 24 });
    const save = serializeGame(g, null);
    const back = deserializeGame(importSave(exportSave(save))).game;
    const line = back.sim.transit.lines[0];
    expect([line.firstHour, line.lastHour, line.nightHeadway]).toEqual([5, 24, 20]);
    // Sürüm 3 hattı: sefer saati alanları yok.
    const raw = JSON.parse(exportSave(save));
    for (const x of raw.sim.transit.lines) {
      delete x.firstHour;
      delete x.lastHour;
      delete x.nightHeadway;
    }
    const old = deserializeGame(importSave(JSON.stringify(raw))).game;
    const o = old.sim.transit.lines[0];
    expect([o.firstHour, o.lastHour, o.nightHeadway]).toEqual([6, 23, 0]);
  });
});

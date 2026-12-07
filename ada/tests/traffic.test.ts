import { describe, expect, it } from "vitest";
import { minutesPerTile, ROAD_TYPES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { MODE_CHOICE, TRAFFIC, TRIPS } from "../src/game/sim/balance";
import { bprFactor, levelOf, quantizeFactor, ROAD_CATEGORIES } from "../src/game/sim/TrafficSystem";
import type { Building } from "../src/game/world/world";
import { flatGame, households, line, place, road, sortedHouseholds, utilities } from "./helpers";

const COMMUTE = ROAD_CATEGORIES.indexOf("commute");

/** Bir karedeki yol kesimi (kare düğümse doğusundaki/güneyindeki kare denenir). */
function sectionAt(g: Game, x: number, z: number): number {
  const graph = g.sim.transport.graph;
  for (const [dx, dz] of [
    [0, 0],
    [1, 0],
    [0, 1],
  ]) {
    const s = graph.secAt[g.world.idx(x + dx, z + dz)];
    if (s >= 0) return s;
  }
  throw new Error(`${x},${z}: kesim yok`);
}

/** Kesimdeki günlük işe gidiş aracı (iki yön toplamı, kök yönünde). */
function commuteOn(g: Game, s: number): number {
  const a = g.sim.traffic.assignment();
  return a.vol[COMMUTE][2 * s] + a.vol[COMMUTE][2 * s + 1];
}

function commuteVehicles(g: Game): number {
  const a = g.sim.traffic.assignment();
  let v = 0;
  for (let i = 0; i < a.streamVehicles.length; i++) if (a.streamCat[i] === COMMUTE) v += a.streamVehicles[i];
  return v;
}

/**
 * Dikdörtgen yol: x 6–18, z 6–16; köşelerdeki kısa çıkmazlar köşeleri üç kollu kavşak yapar.
 * Ev batı kenarının ortasında (giriş 6,11), ofis doğu kenarının ortasında (giriş 18,11): kuzeyden
 * ve güneyden iki yol eşit uzunlukta (5 + 12 + 5 kare). `slow` > 0 ise güney yolun x 9'dan
 * başlayan `slow` karesi yerel yoldur (kare başına 0,08 dk daha yavaş).
 */
function rectangle(slow = 0): { g: Game; home: Building; office: Building } {
  const g = flatGame({ size: 48, money: 100_000_000, unlimited: true });
  utilities(g, 24, 2);
  road(g, 6, 6, 18, 6);
  road(g, 6, 6, 6, 16);
  road(g, 18, 6, 18, 16);
  if (slow > 0) {
    road(g, 6, 16, 8, 16);
    road(g, 9, 16, 8 + slow, 16, 2);
    road(g, 9 + slow, 16, 18, 16);
  } else road(g, 6, 16, 18, 16);
  road(g, 6, 4, 6, 5);
  road(g, 18, 4, 18, 5);
  road(g, 6, 17, 6, 18);
  road(g, 18, 17, 18, 18);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 4, 5, 25, 5);
    line(g, kind, 4, 5, 4, 11);
    line(g, kind, 21, 5, 21, 12);
  }
  const home = place(g, "house", 5, 11, 1);
  const office = place(g, "office", 19, 11, 3);
  g.sim.refresh();
  expect(g.sim.city.sims.get(office.id)!.active).toBe(true);
  expect(g.sim.city.sims.get(home.id)!.active).toBe(true);
  households(g, home, 30, { size: 2, workers: 2, kind: 1 });
  g.sim.employment.assign(sortedHouseholds(g));
  return { g, home, office };
}

describe("trafik: süre formülü ve düzeyler", () => {
  it("BPR: boş yolda çarpan 1, kapasitede 1 + α, üstten sınırlı; düzey eşikleri", () => {
    expect(bprFactor(0, 900)).toBe(1);
    expect(bprFactor(900, 900)).toBeCloseTo(1 + TRAFFIC.bprAlpha, 10);
    expect(bprFactor(1800, 900)).toBeCloseTo(1 + TRAFFIC.bprAlpha * 2 ** TRAFFIC.bprBeta, 10);
    expect(bprFactor(1e9, 900)).toBe(TRAFFIC.maxFactor);
    expect(bprFactor(100, 0)).toBe(1);
    const [busy, jammed, blocked] = TRAFFIC.levels;
    expect(levelOf(busy - 0.01)).toBe(0);
    expect(levelOf(busy)).toBe(1);
    expect(levelOf(jammed)).toBe(2);
    expect(levelOf(blocked)).toBe(3);
    expect(quantizeFactor(0.8)).toBe(1);
    expect(quantizeFactor(1 + TRAFFIC.routingStep * 0.4)).toBe(1);
    expect(quantizeFactor(1 + TRAFFIC.routingStep * 2.6)).toBeCloseTo(1 + TRAFFIC.routingStep * 3, 10);
  });
});

describe("trafik ataması", () => {
  it("eşit iki yol işe gidiş trafiğini yarı yarıya paylaşır; araç-metre korunur", () => {
    const { g } = rectangle();
    const total = commuteVehicles(g);
    expect(total).toBeGreaterThan(10);
    const north = commuteOn(g, sectionAt(g, 12, 6));
    const south = commuteOn(g, sectionAt(g, 12, 16));
    expect(north + south).toBeCloseTo(total, 3);
    expect(north / total).toBeCloseTo(0.5, 3);
    // Her araç 22 kare (2,2 km) gider: kesimlerdeki araç-metre toplamı bunu tutmalı.
    const a = g.sim.traffic.assignment();
    let meters = 0;
    for (const m of a.meters[COMMUTE]) meters += m;
    expect(meters).toBeCloseTo(total * 2200, 0);
  });

  it("biraz yavaş yol, süre farkı d için e^(−θ·d) oranında pay alır", () => {
    const n = 4;
    const { g } = rectangle(n);
    const d = n * (minutesPerTile(ROAD_TYPES[2].speedKmh) - minutesPerTile(ROAD_TYPES[1].speedKmh));
    const total = commuteVehicles(g);
    const north = commuteOn(g, sectionAt(g, 12, 6));
    const south = commuteOn(g, sectionAt(g, 10, 16));
    expect(north + south).toBeCloseTo(total, 3);
    const expected = Math.exp(-TRAFFIC.dialTheta * d) / (1 + Math.exp(-TRAFFIC.dialTheta * d));
    expect(south / total).toBeCloseTo(expected, 3);
    expect(north).toBeGreaterThan(south);
  });

  it("tıkanan yol ertesi gün rotalamada yavaşlar; trafik paralel yola kayar", () => {
    const { g } = rectangle();
    const top = sectionAt(g, 12, 6);
    const before = commuteOn(g, top) / commuteVehicles(g);
    // Kuzey yolu daralt (kapasite testte düşürülür; mekanizma aynıdır).
    g.sim.transport.graph.secCapacity[top] = 1;
    g.sim.traffic.markDirty(true);
    const st = g.sim.traffic.current(7);
    expect(Math.max(st.factor[2 * top], st.factor[2 * top + 1])).toBeGreaterThan(1.5);
    const end = g.sim.traffic.endOfDay(0);
    expect(end.routingChanged).toBe(true);
    const routing = g.sim.transport.routingFactors();
    expect(Math.max(routing[2 * top], routing[2 * top + 1])).toBeGreaterThan(1);
    expect(g.sim.traffic.factors.size).toBeGreaterThan(0);
    // Ertesi günün ataması kuzeyi daha az kullanır.
    const after = g.sim.traffic.compute();
    const north = after.vol[COMMUTE][2 * top] + after.vol[COMMUTE][2 * top + 1];
    let total = 0;
    for (let i = 0; i < after.streamVehicles.length; i++) if (after.streamCat[i] === COMMUTE) total += after.streamVehicles[i];
    expect(before).toBeCloseTo(0.5, 3);
    expect(north / total).toBeLessThan(0.45);
    expect(end.day.avgSpeed).toBeGreaterThan(0);
    expect(end.day.congested).toBeGreaterThan(0);
  });

  it("atama durumun saf işlevidir: aynı durum aynı hacimleri verir", () => {
    const a = rectangle(3).g;
    const b = rectangle(3).g;
    const x = a.sim.traffic.compute();
    const y = b.sim.traffic.compute();
    const x2 = a.sim.traffic.compute();
    for (let c = 0; c < ROAD_CATEGORIES.length; c++) {
      expect(Array.from(x.vol[c])).toEqual(Array.from(y.vol[c]));
      expect(Array.from(x.vol[c])).toEqual(Array.from(x2.vol[c]));
    }
    expect(x.summary).toEqual(y.summary);
  });

  it("gün sonu, aynı adımda hesaplanmış atamayı yeniden hesaplamaz; araya değişiklik girerse hesaplar", () => {
    const { g } = rectangle(3);
    const t = g.sim.traffic;
    const fresh = rectangle(3).g.sim.traffic;
    // Saat başı (gece yarısı adımı) atama yenilenir; gün sonu aynı atamayı kullanır.
    t.markDirty(true);
    t.hourly(0, 24 * 60);
    const runs = t.runs;
    const end = t.endOfDay(0);
    expect(t.runs).toBe(runs);
    // Sonuç, sıfırdan hesaplanan gün sonuyla birebir aynı.
    const ref = fresh.endOfDay(0);
    for (let c = 0; c < ROAD_CATEGORIES.length; c++) expect(Array.from(end.assignment.vol[c])).toEqual(Array.from(ref.assignment.vol[c]));
    expect(end.day).toEqual(ref.day);
    // Araya bir değişiklik girdiyse ya da atama başka bir adımdan kaldıysa yeniden hesaplanır.
    t.hourly(0, 48 * 60);
    t.markDirty();
    t.endOfDay(24 * 60);
    expect(t.runs).toBe(runs + 1);
    t.endOfDay(48 * 60);
    expect(t.runs).toBe(runs + 2);
  });

  it("yol ayrıntısı ve en yoğun yollar gerçek hacimden; görsel araç yolu yalnızca yol karelerinden geçer", () => {
    const { g, home, office } = rectangle();
    const top = sectionAt(g, 12, 6);
    const detail = g.sim.traffic.roadDetail(g.world.idx(12, 6), 8)!;
    expect(detail.section).toBe(top);
    expect(detail.capacity).toBe(ROAD_TYPES[1].lanes * ROAD_TYPES[1].laneCapacity);
    expect(detail.freeSpeed).toBe(ROAD_TYPES[1].speedKmh);
    expect(detail.length).toBe(1200);
    const busyDir = detail.dirs[0].daily >= detail.dirs[1].daily ? 0 : 1;
    expect(detail.dirs[busyDir].flow).toBeGreaterThan(0);
    expect(detail.dirs[busyDir].level).toBe(0);
    expect(detail.dirs[busyDir].delay).toBeGreaterThanOrEqual(0);
    expect(g.sim.traffic.roadDetail(g.world.idx(30, 30), 8)).toBeNull();
    const busiest = g.sim.traffic.busiest(4);
    expect(busiest.length).toBeGreaterThan(0);
    for (let i = 1; i < busiest.length; i++) expect(busiest[i].daily).toBeLessThanOrEqual(busiest[i - 1].daily);
    const r = g.sim.traffic.vehicleRoute(home.id, office.id, false)!;
    expect(r.tiles[0]).toBe(g.world.idx(6, 11));
    expect(r.tiles[r.tiles.length - 1]).toBe(g.world.idx(18, 11));
    for (let i = 0; i < r.tiles.length; i++) {
      expect(g.world.road[r.tiles[i]]).not.toBe(0);
      if (i > 0) {
        const dx = Math.abs((r.tiles[i] % 48) - (r.tiles[i - 1] % 48));
        const dz = Math.abs(Math.floor(r.tiles[i] / 48) - Math.floor(r.tiles[i - 1] / 48));
        expect(dx + dz).toBe(1);
      }
    }
    expect(r.links.length).toBe(r.tiles.length - 1);
    const back = g.sim.traffic.vehicleRoute(home.id, office.id, true)!;
    expect(back.tiles).toEqual([...r.tiles].reverse());
  });
});

describe("yolculuk üretimi", () => {
  it("yolculuklar gerçek hanelerden ve kapasitelerden: okul, alışveriş, hastane; sahte yolcu yok", () => {
    const g = flatGame({ size: 48, money: 100_000_000, unlimited: true });
    utilities(g, 2, 2);
    road(g, 5, 5, 44, 5);
    for (const kind of ["power", "water"] as const) line(g, kind, 2, 5, 40, 5);
    const home = place(g, "apartment", 6, 3);
    const school = place(g, "primary_school", 12, 3);
    const shop = place(g, "shop", 18, 4);
    place(g, "office", 24, 3);
    g.sim.refresh();
    for (const b of [home, school, shop]) expect(g.sim.city.sims.get(b.id)!.active).toBe(true);
    // 200 hane × 4 kişi: 2 çalışan + 2 ilkokul çağında çocuk.
    households(g, home, 200, { size: 4, workers: 2, kids: 2, kind: 0 });
    g.sim.employment.assign(sortedHouseholds(g));
    const s = g.sim.traffic.compute().summary;
    const people = 800;
    const kids = 400;
    const seats = g.sim.city.profileOf(school).students;
    expect(s.schoolPlaced).toBe(Math.min(kids, seats));
    expect(s.schoolUnplaced).toBe(kids - Math.min(kids, seats));
    expect(s.byPurpose[1]).toBeCloseTo(s.schoolPlaced, 6);
    // Alışveriş: kişi başına günlük oran; dükkânın ziyaretçi kapasitesi aşılmaz.
    const shopping = people * TRIPS.shoppingPerPerson;
    const visitors = g.sim.city.profileOf(shop).visitors;
    expect(s.byPurpose[3]).toBeCloseTo(Math.min(shopping, visitors), 6);
    expect(s.visitorsTurnedAway).toBeCloseTo(shopping - Math.min(shopping, visitors), 6);
    // Hastane yok: başvurular karşılanamaz; eğlence yeri yok: gidecek yer yok.
    expect(s.patients).toBeCloseTo(people * TRIPS.healthPerPerson, 6);
    expect(s.patientsUnserved).toBeCloseTo(s.patients, 6);
    expect(s.noDestination).toBeCloseTo(people * TRIPS.leisurePerPerson, 6);
    // İşe gidiş = işe yerleşen kişi; yapılan her yolculuğun bir biçimi var.
    let employed = 0;
    for (const h of g.sim.city.households.values()) employed += h.jobs.length;
    expect(s.byPurpose[0]).toBeCloseTo(employed, 6);
    const byMode = s.byMode.walk + s.byMode.car + s.byMode.taxi + s.byMode.transit;
    expect(byMode).toBeCloseTo(s.byPurpose.reduce((x, y) => x + y, 0), 6);
    expect(s.unreachable).toBe(0);
    // Otomobil sahipliği: hane türünün oranından fazla otomobille yolculuk yapılmaz.
    expect(s.byMode.car).toBeLessThanOrEqual(byMode * MODE_CHOICE.carOwnership[0] + 1e-6);
    expect(s.byMode.transit).toBe(0);
  });
});

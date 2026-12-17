import { describe, expect, it } from "vitest";
import { LINE_VEHICLES, TILE_METERS } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { TRANSIT } from "../src/game/sim/balance";
import { emptyLoad, GROUPS, inService, profileShares } from "../src/game/sim/TransitSystem";
import { serviceOrder, stopListProblems } from "../src/game/transport/lines";
import type { Building } from "../src/game/world/world";
import { busCorridor, place, road } from "./helpers";

const corridor = busCorridor;

function busLine(g: Game, stops: Building[], extra: { loop?: boolean; headway?: number } = {}) {
  const r = g.createLine({ mode: "bus", stops: stops.map((s) => s.id), loop: extra.loop ?? false, headway: extra.headway ?? 10 });
  expect(r.ok, r.message).toBe(true);
  return r.line!;
}

describe("hat tanımı", () => {
  it("servis sırası: halka hat başa döner, gidiş-dönüş aynı duraklardan geri gelir", () => {
    const loop = serviceOrder({ loop: true, stops: [1, 2, 3] });
    expect(loop.seq).toEqual([1, 2, 3]);
    expect(loop.forward).toEqual([0, 1, 2]);
    expect(loop.reversed).toEqual([false, false, false]);
    const two = serviceOrder({ loop: false, stops: [1, 2, 3] });
    expect(two.seq).toEqual([1, 2, 3, 2]);
    expect(two.forward).toEqual([0, 1, 1, 0]);
    expect(two.reversed).toEqual([false, false, true, true]);
    // İki duraklı "halka" gidiş-dönüş çalışır.
    expect(serviceOrder({ loop: true, stops: [1, 2] }).seq).toEqual([1, 2]);
  });

  it("geçersiz durak listeleri açık bir nedenle reddedilir", () => {
    expect(stopListProblems({ loop: false, stops: [1] })[0]).toMatch(/en az iki durak/);
    expect(stopListProblems({ loop: true, stops: [1, 2] }).join(" ")).toMatch(/en az üç durak/);
    expect(stopListProblems({ loop: false, stops: [1, 1, 2] }).join(" ")).toMatch(/art arda/);
    expect(stopListProblems({ loop: true, stops: [1, 2, 3, 1] }).join(" ")).toMatch(/ilk ve son durak/);
    expect(stopListProblems({ loop: false, stops: Array.from({ length: TRANSIT.maxStops + 1 }, (_, i) => i + 1) }).join(" ")).toMatch(/en fazla/);
    expect(stopListProblems({ loop: true, stops: [1, 2, 3] })).toEqual([]);
  });
});

describe("otobüs hattı", () => {
  it("yol üzerinden güzergâh: bacaklar yol karelerinden geçer; tur süresi ve araç sayısı", () => {
    const { g, west, east } = corridor();
    const l = busLine(g, [west, east], { headway: 10 });
    const plan = g.sim.transit.planOf(l.id)!;
    expect(plan.ok).toBe(true);
    expect(plan.legs.length).toBe(2);
    const v = LINE_VEHICLES.bus;
    const perTile = TILE_METERS / ((v.speedKmh * 1000) / 60);
    let cycle = 0;
    for (const leg of plan.legs) {
      for (let i = 0; i < leg.tiles.length; i++) {
        expect(g.world.road[leg.tiles[i]]).not.toBe(0);
        if (i > 0) {
          const a = leg.tiles[i - 1];
          const b = leg.tiles[i];
          expect(Math.abs((a % 64) - (b % 64)) + Math.abs(Math.floor(a / 64) - Math.floor(b / 64))).toBe(1);
        }
      }
      // Otobüs en fazla kendi hızıyla gider.
      expect(leg.minutes).toBeGreaterThanOrEqual((leg.tiles.length - 1) * perTile - 1e-6);
      expect(leg.meters).toBe((leg.tiles.length - 1) * TILE_METERS);
      cycle += leg.minutes + v.dwellMinutes;
    }
    expect(plan.cycle).toBeCloseTo(cycle, 6);
    expect(plan.vehicles).toBe(Math.ceil(plan.cycle / 10 - 1e-9));
    // Sefer aralığı kısalınca araç sayısı artar.
    expect(g.updateLine(l.id, { headway: 5 }).ok).toBe(true);
    expect(g.sim.transit.planOf(l.id)!.vehicles).toBe(Math.ceil(plan.cycle / 5 - 1e-9));
  });

  it("yolu olmayan durak hattı engeller; yol gelince hat yeniden çalışır", () => {
    const { g, west, east } = corridor();
    const l = busLine(g, [west, east]);
    expect(g.removeRoads(50, 11, 50, 13).ok).toBe(true);
    const plan = g.sim.transit.planOf(l.id)!;
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(" ")).toMatch(/yola bağlı değil/);
    expect(plan.vehicles).toBe(0);
    // Çalışmayan hat yolcu taşımaz, gider yazmaz; aynı durakla yeni hat kurulamaz.
    expect(g.sim.transit.daily().busOperating).toBe(0);
    expect(g.sim.traffic.compute().summary.byMode.transit).toBe(0);
    const again = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false });
    expect(again.ok).toBe(false);
    expect(again.message).toMatch(/yola bağlı değil/);
    road(g, 50, 11, 50, 13);
    expect(g.sim.transit.planOf(l.id)!.ok).toBe(true);
    expect(g.sim.transit.daily().busOperating).toBeGreaterThan(0);
  });

  it("yolcular gerçek yolculuklardan gelir; otobüs otomobil ve taksi seferini azaltır", () => {
    const { g, west, east } = corridor();
    const before = g.sim.traffic.compute().summary;
    expect(before.byMode.transit).toBe(0);
    busLine(g, [west, east]);
    const after = g.sim.traffic.compute().summary;
    expect(after.byMode.transit).toBeGreaterThan(5);
    expect(after.carVehicles + after.taxiVehicles).toBeLessThan(before.carVehicles + before.taxiVehicles);
    // Yolculuk sayısı değişmez: yalnızca biçimler arası paylaşım değişir.
    const total = (s: typeof before) => s.byMode.walk + s.byMode.car + s.byMode.taxi + s.byMode.transit;
    expect(total(after)).toBeCloseTo(total(before), 6);
    // Durağa yürüme mesafesinde olmayan yapı otobüse binemez.
    const far = place(g, "house", 30, 9);
    g.sim.refresh();
    expect(g.sim.transit.journey(far.id, east.id)).toBeNull();
  });

  it("gün sonu: biniş, taşınan, gelir = taşınan × bilet, gider = araç × günlük gider; deftere işlenir", () => {
    const { g, west, east } = corridor();
    const l = busLine(g, [west, east]);
    const vehicles = g.sim.transit.planOf(l.id)!.vehicles;
    g.sim.advanceHours(24);
    const day = g.sim.transit.lastDay.get(l.id)!;
    expect(day.riders).toBeGreaterThan(0);
    expect(day.carried + day.unserved).toBeCloseTo(day.riders, 6);
    expect(day.revenue).toBeCloseTo(day.carried * g.sim.transit.fares.bus, 6);
    expect(day.cost).toBe(vehicles * LINE_VEHICLES.bus.dailyCost);
    const acc = g.sim.city.account;
    expect(acc.busFares).toBeCloseTo(day.revenue, 6);
    expect(acc.busOperating).toBeCloseTo(day.cost, 6);
    // Geçmiş: günün yolcusu trafik geçmişine de yazılır.
    const hist = g.sim.traffic.history[g.sim.traffic.history.length - 1];
    expect(hist.busRiders).toBeCloseTo(Math.round(day.carried * 10) / 10, 6);
    expect(hist.busRuns).toBeGreaterThan(0);
  });

  it("kapasite: saatte (60 / aralık) × araç kapasitesinden fazla yolcu taşınmaz; sefer saati dışında binilmez", () => {
    const { g, west, east } = corridor();
    const l = busLine(g, [west, east], { headway: 30 });
    const plan = g.sim.transit.planOf(l.id)!;
    const L = plan.order.seq.length;
    const load = emptyLoad(L);
    const out = GROUPS.indexOf("commuteOut");
    load.board[out * L + 0] = 5000;
    load.ride[out * L + 0] = 5000;
    load.alight[out * L + 1] = 5000;
    const cap = (60 / 30) * LINE_VEHICLES.bus.capacity;
    let capacityDay = 0;
    for (let h = 0; h < 24; h++) {
      const r = g.sim.transit.hourLoad(plan, load, h);
      expect(r.capacity).toBe(inService(h) ? cap : 0);
      expect(r.carried).toBeLessThanOrEqual(r.capacity + 1e-9);
      expect(r.carried + r.unserved).toBeCloseTo(r.boardings, 6);
      if (!inService(h)) expect(r.carried).toBe(0);
      capacityDay += r.capacity;
    }
    const peak = 5000 * profileShares("commuteOut")[7];
    expect(g.sim.transit.hourLoad(plan, load, 7).unserved).toBeCloseTo(peak - cap, 6);
    const day = g.sim.transit.dayOf(plan, load);
    expect(day.carried).toBeLessThanOrEqual(capacityDay);
    expect(day.unserved).toBeGreaterThan(0);
    expect(day.peak).toBeGreaterThan(1);
  });

  it("bilet ücreti artınca otobüse binen azalır", () => {
    const { g, west, east } = corridor();
    busLine(g, [west, east]);
    const cheap = g.sim.traffic.compute().summary.byMode.transit;
    g.setFare("bus", 4);
    expect(g.sim.transit.fares.bus).toBe(4);
    const dear = g.sim.traffic.compute().summary.byMode.transit;
    expect(dear).toBeLessThan(cheap);
    // Sınırlar: en fazla ve adım.
    g.setFare("bus", 99);
    expect(g.sim.transit.fares.bus).toBe(TRANSIT.maxFare.bus);
    g.setFare("bus", 1.3);
    expect(g.sim.transit.fares.bus).toBe(1.25);
  });

  it("yıkılan durak hattan çıkar; hat kalan duraklarla çalışır ve arayüze bildirilir", () => {
    const { g, west, east, mid } = corridor();
    const l = busLine(g, [west, mid, east]);
    let notified = 0;
    g.events.on("lines", () => notified++);
    expect(g.demolishBuilding(mid.id).ok).toBe(true);
    expect(g.sim.transit.lineOf(l.id)!.stops).toEqual([west.id, east.id]);
    expect(g.sim.transit.planOf(l.id)!.ok).toBe(true);
    expect(notified).toBeGreaterThan(0);
    // İki duraktan biri daha yıkılınca hat çalışamaz ama silinmez (oyuncu karar verir).
    expect(g.demolishBuilding(east.id).ok).toBe(true);
    const plan = g.sim.transit.planOf(l.id)!;
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(" ")).toMatch(/en az iki durak/);
    expect(g.sim.transit.lineOf(l.id)).not.toBeNull();
    expect(g.deleteLine(l.id).ok).toBe(true);
    expect(g.sim.transit.lineOf(l.id)).toBeNull();
  });

  it("halka hat aynı yönde döner; iki duraklı halka istenirse reddedilir", () => {
    const { g, west, east, mid } = corridor();
    const r = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: true });
    expect(r.ok).toBe(false);
    const l = busLine(g, [west, mid, east], { loop: true });
    const plan = g.sim.transit.planOf(l.id)!;
    expect(plan.order.seq).toEqual([west.id, mid.id, east.id]);
    expect(plan.legs.length).toBe(3);
    // Son bacak doğu durağından batı durağına döner.
    expect(plan.legs[2].from).toBe(east.id);
    expect(plan.legs[2].to).toBe(west.id);
  });
});

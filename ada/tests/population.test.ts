import { describe, expect, it } from "vitest";
import { POPULATION } from "../src/game/sim/balance";
import { packHousehold } from "../src/game/sim/serialize";
import type { Game } from "../src/game/game";
import { flatGame, line, people, place, road } from "./helpers";

/**
 * Rüzgâr + pompa + bitişik konutlar: elektriği ve suyu olan küçük bir mahalle. Aşama 3'ten
 * beri işe ve hizmete yol üzerinden gidilir: mahallenin önünden (z = 4) bir yol geçer, türbin
 * ve evler kısa yollarla ona bağlanır.
 */
function town(seed = 7) {
  const g = flatGame({ seed, money: 20_000_000 });
  place(g, "wind_turbine", 2, 1);
  place(g, "water_pump", 2, 2); // x 2–3, z 2–3
  const homes = [place(g, "apartment", 4, 2), place(g, "apartment", 6, 2), place(g, "house", 8, 2), place(g, "house", 9, 2)];
  road(g, 1, 4, 12, 4);
  road(g, 1, 1, 1, 3);
  road(g, 8, 3, 9, 3);
  return { g, homes };
}

const snapshot = (g: Game) => [...g.sim.city.households.values()].map(packHousehold);

describe("nüfus ve konut", () => {
  it("elektriği ya da suyu olmayan konuta kimse taşınmaz", () => {
    const g = flatGame();
    const lonely = place(g, "apartment", 10, 10);
    place(g, "wind_turbine", 2, 2);
    const dry = place(g, "apartment", 3, 2); // elektrik var, su yok
    g.sim.advanceDays(10);
    expect(people(g, lonely)).toBe(0);
    expect(people(g, dry)).toBe(0);
    expect(g.sim.totals.population).toBe(0);
    expect(g.sim.totals.happiness).toBeNull();
  });

  it("nüfus yavaş yavaş yerleşir ve kapasiteyi asla aşmaz", () => {
    const { g, homes } = town();
    const capacity = 48 + 48 + 4 + 4;
    g.sim.advanceHours(1);
    expect(g.sim.totals.population).toBeLessThan(capacity / 2);
    let last = 0;
    for (let d = 0; d < 20; d++) {
      g.sim.advanceDays(1);
      const t = g.sim.totals;
      expect(t.population).toBeLessThanOrEqual(t.capacity);
      expect(t.population).toBeGreaterThanOrEqual(last);
      for (const h of homes) expect(people(g, h)).toBeLessThanOrEqual(g.sim.city.profileOf(h).residentialCapacity);
      last = t.population;
    }
    expect(last).toBeGreaterThan(capacity * 0.6);
    const t = g.sim.totals;
    expect(t.capacity).toBe(capacity);
    expect(t.vacant).toBe(capacity - t.population);
    expect(t.occupancy).toBeCloseTo(t.population / capacity, 5);
    expect(t.settled).toBeGreaterThan(0);
    expect(t.arrivals30).toBe(t.population);
    // Hane sayıları tutarlı: kişi = çocuk + genç + öğrenci + çalışan + emekli
    for (const h of g.sim.city.households.values()) {
      expect(h.kids + h.teens + h.students + h.workers).toBeLessThanOrEqual(h.size);
      expect(h.jobs.length).toBeLessThanOrEqual(h.workers);
    }
  });

  it("aynı başlangıç aynı haneleri üretir (deterministik)", () => {
    const a = town(11);
    const b = town(11);
    a.g.sim.advanceDays(5);
    b.g.sim.advanceDays(5);
    expect(snapshot(a.g)).toEqual(snapshot(b.g));
    const c = town(12);
    c.g.sim.advanceDays(5);
    expect(snapshot(c.g)).not.toEqual(snapshot(a.g));
  });

  it("konut yıkılınca sakinler adadaki boş konuta taşınır, yer yoksa ayrılır", () => {
    const { g, homes } = town();
    g.sim.advanceHours(10);
    const first = homes[0];
    const before = g.sim.totals.population;
    const residents = people(g, first);
    expect(residents).toBeGreaterThan(0);
    const departed: number[] = [];
    g.events.on("citizenDeparted", (e) => departed.push(e.people));
    const r = g.demolishBuilding(first.id);
    expect(r.ok).toBe(true);
    expect(r.message).toContain("sakin adadaki başka konutlara taşındı");
    g.sim.refresh();
    // Diğer apartmanda yer vardı: kimse ayrılmadı, nüfus aynı.
    expect(departed).toEqual([]);
    expect(g.sim.totals.population).toBe(before);
    for (const h of g.sim.city.households.values()) expect(h.home).not.toBe(first.id);
    // Hepsini yık: kimseye yer kalmaz, herkes ayrılır.
    for (const h of homes.slice(1)) g.demolishBuilding(h.id);
    g.sim.refresh();
    expect(g.sim.totals.population).toBe(0);
    expect(g.sim.city.households.size).toBe(0);
    expect(departed.reduce((a, b) => a + b, 0)).toBe(before);
  });

  it("elektriği ve suyu kesilen konutun sakinleri zamanla ayrılır", () => {
    const { g } = town();
    g.sim.advanceDays(4);
    const before = g.sim.totals.population;
    expect(before).toBeGreaterThan(0);
    g.demolishBuilding(g.world.occupant[g.world.idx(2, 2)]); // pompa
    g.demolishBuilding(g.world.occupant[g.world.idx(2, 1)]); // türbin
    g.sim.advanceDays(2);
    expect(g.sim.totals.happiness!).toBeLessThanOrEqual(30 + 1e-6 + (100 - 30) * Math.pow(1 - POPULATION.happinessSmoothingPerHour, 48));
    g.sim.advanceDays(14);
    expect(g.sim.totals.population).toBeLessThan(before);
    expect(g.sim.totals.departures30).toBeGreaterThan(0);
    // Temel ihtiyaçları karşılanmayan şehirde mutluluk 30'u geçemez: sonunda herkes ayrılır.
    g.sim.advanceDays(30);
    expect(g.sim.totals.population).toBe(0);
  });
});

describe("istihdam", () => {
  it("çalışanlar yolla ulaşılan çalışan iş yerlerine yerleşir; elektriksiz iş yeri işe almaz", () => {
    const { g } = town();
    const office = place(g, "office", 20, 20); // elektriğe/suya bağlı değil
    road(g, 12, 4, 12, 22);
    road(g, 12, 22, 22, 22);
    g.sim.advanceDays(3);
    const t = g.sim.totals;
    expect(g.sim.city.sims.get(office.id)?.employees).toBe(0);
    // Tek iş yeri türbin (1) ve pompa (3): 4 iş.
    expect(t.jobsFilled).toBeLessThanOrEqual(4);
    expect(t.employed).toBe(Math.min(4, t.workforce));
    expect(t.unemployed).toBe(t.workforce - t.employed);
    expect(t.unemploymentRate).toBeCloseTo(t.unemployed / t.workforce, 6);
    // İş yerini şebekeye bağla: işsizler işe girer.
    line(g, "power", 10, 2, 19, 20);
    line(g, "water", 10, 2, 20, 19);
    g.sim.advanceHours(2);
    expect(g.sim.city.sims.get(office.id)?.employees).toBeGreaterThan(0);
    expect(g.sim.totals.unemployed).toBeLessThan(t.unemployed + 1);
  });

  it("iş yeri yıkılınca çalışanları işsiz kalır", () => {
    const { g } = town();
    const shop = place(g, "shop", 10, 2); // eve bitişik: elektrik ve su evden gelir
    road(g, 10, 3, 10, 3);
    g.sim.advanceDays(2);
    const employees = g.sim.city.sims.get(shop.id)?.employees ?? 0;
    expect(employees).toBeGreaterThan(0);
    const before = g.sim.totals.employed;
    g.demolishBuilding(shop.id);
    g.sim.refresh();
    expect(g.sim.totals.employed).toBe(before - employees);
    for (const h of g.sim.city.households.values()) expect(h.jobs).not.toContain(shop.id);
  });
});

describe("mutluluk", () => {
  it("nüfus yokken mutluluk gösterilmez (100 değil)", () => {
    const g = flatGame();
    g.sim.refresh();
    expect(g.sim.totals.happiness).toBeNull();
    expect(g.sim.totals.factors).toEqual([]);
  });

  it("faktörlerle açıklanır, 0–100 arasıdır ve zamanla değişir", () => {
    const { g } = town();
    g.sim.advanceDays(2);
    const t = g.sim.totals;
    expect(t.happiness).not.toBeNull();
    expect(t.happiness!).toBeGreaterThan(0);
    expect(t.happiness!).toBeLessThan(100);
    const f = Object.fromEntries(t.factors.map((x) => [x.factor, x.value]));
    expect(f.electricity).toBe(100);
    expect(f.water).toBe(100);
    expect(f.health).toBe(0); // hastane yok
    expect(f.safety).toBe(0);
    // Hastane kurulunca hedef yükselir, mutluluk ani değil yavaş yükselir.
    // Hastane yolun öbür yakasında: arka cephesi yola değer; hat ve boru yolun üstünden geçer.
    const hospital = place(g, "hospital", 4, 5);
    line(g, "power", 4, 4, 4, 4);
    line(g, "water", 5, 4, 5, 4);
    void hospital;
    g.sim.refresh();
    const target = g.sim.totals.happinessTarget!;
    const now = g.sim.totals.happiness!;
    expect(target).toBeGreaterThan(now);
    g.sim.advanceHours(1);
    const next = g.sim.totals.happiness!;
    expect(next).toBeGreaterThan(now);
    expect(next).toBeLessThan(target);
  });

  it("yüksek konut vergisi mutluluğu ve göç çekiciliğini düşürür", () => {
    const { g } = town();
    g.sim.advanceDays(2);
    const target = g.sim.totals.happinessTarget!;
    const attraction = g.sim.totals.attraction;
    g.setTaxes({ residential: 0.25 });
    g.sim.refresh();
    expect(g.sim.city.taxes.residential).toBe(0.25);
    expect(g.sim.totals.happinessTarget!).toBeLessThan(target);
    expect(g.sim.totals.attraction).toBeLessThan(attraction);
    g.setTaxes({ residential: 0.9, commercial: -1 });
    expect(g.sim.city.taxes).toEqual({ residential: 0.25, commercial: 0 });
  });
});

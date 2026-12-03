import { describe, expect, it } from "vitest";
import { TRANSPORT } from "../src/game/sim/balance";
import type { Household } from "../src/game/sim/state";
import type { Game } from "../src/game/game";
import type { Building } from "../src/game/world/world";
import { flatGame, households, place, road, sortedHouseholds, utilities } from "./helpers";

/** Konuta doğrudan çalışan hane ekler (işe yerleştirmeyi denetimli sınamak için). */
function workers(g: Game, home: Building, count: number, perHousehold = 2): Household[] {
  return households(g, home, count, { size: perHousehold, workers: perHousehold, kind: 1 });
}

const sorted = sortedHouseholds;

describe("işe gidiş: yolculuk süresiyle eşleştirme", () => {
  it("kuş uçuşu yakın ama yolla uzak iş yerine değil, yolla en kısa süredeki işe gider", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 9); // türbinler z = 9, pompa x 2–3 z 10–11 (yolu yok: işe alamaz)
    const home = place(g, "apartment", 10, 10); // önü z = 12
    const near = place(g, "office", 10, 6); // evin 4 kare kuzeyinde, önü z = 8
    const far = place(g, "office", 30, 10); // önü z = 12, yolla 20 kare
    road(g, 5, 12, 40, 12);
    // Yakın ofise giden tek yol uzun bir dolambaç.
    road(g, 40, 12, 60, 12);
    road(g, 60, 12, 60, 2);
    road(g, 60, 2, 14, 2);
    road(g, 14, 2, 14, 8);
    road(g, 14, 8, 9, 8);
    // Elektrik ve su yolun altından; yakın ofise evin arkasından.
    g.buildNetwork("power", 2, 12, 31, 12);
    g.buildNetwork("water", 2, 12, 31, 12);
    g.buildNetwork("power", 10, 8, 10, 9);
    g.buildNetwork("water", 11, 8, 11, 9);
    g.sim.refresh();
    expect(g.sim.city.sims.get(near.id)!.active).toBe(true);
    expect(g.sim.city.sims.get(far.id)!.active).toBe(true);
    const net = g.sim.transport;
    const toNear = net.route(home, near);
    const toFar = net.route(home, far);
    expect(toNear.found && toFar.found).toBe(true);
    expect(toFar.time).toBeLessThan(toNear.time);
    expect(toNear.distance).toBeGreaterThan(100 * 100);
    const [h] = workers(g, home, 1);
    g.sim.employment.assign(sorted(g));
    expect(h.jobs).toEqual([far.id, far.id]);
  });

  it("kapasite aşılmaz, aynı iş iki kişiye verilmez; yeri dolan işin yerine sıradaki en yakın iş seçilir", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    utilities(g, 2, 2);
    const home = place(g, "skyscraper", 6, 3); // önü z = 5
    const shopA = place(g, "shop", 9, 4); // 6 iş, önü z = 5
    const shopB = place(g, "shop", 20, 4);
    road(g, 2, 5, 30, 5);
    g.buildNetwork("power", 2, 5, 30, 5);
    g.buildNetwork("water", 2, 5, 30, 5);
    g.sim.refresh();
    expect(g.sim.city.sims.get(shopA.id)!.active).toBe(true);
    expect(g.sim.city.sims.get(shopB.id)!.active).toBe(true);
    workers(g, home, 5); // 10 çalışan, 12 iş (iki dükkân) + türbin/pompa işleri
    g.sim.employment.assign(sorted(g));
    const sa = g.sim.city.sims.get(shopA.id)!;
    const sb = g.sim.city.sims.get(shopB.id)!;
    const cap = g.sim.city.profileOf(shopA).jobsCapacity;
    expect(sa.employees).toBeLessThanOrEqual(cap);
    expect(sb.employees).toBeLessThanOrEqual(cap);
    // Sayaçlar hanelerdeki işlerle birebir aynı.
    let countA = 0;
    let countB = 0;
    for (const h of g.sim.city.households.values()) {
      expect(h.jobs.length).toBeLessThanOrEqual(h.workers);
      countA += h.jobs.filter((j) => j === shopA.id).length;
      countB += h.jobs.filter((j) => j === shopB.id).length;
    }
    expect(countA).toBe(sa.employees);
    expect(countB).toBe(sb.employees);
    // Yakın dükkân önce dolar.
    expect(sa.employees).toBe(cap);
  });

  it("yol kopunca işine ulaşamayan çalışan işi bırakır ve 'işe ulaşamayan' sayılır; yol gelince yeniden işe girer", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    utilities(g, 2, 2);
    const home = place(g, "apartment", 6, 3);
    const office = place(g, "office", 30, 3);
    // Yol x = 5'ten başlar: türbin ve pompanın (onlar da iş yeri) yolu yok, tek iş yeri ofis.
    road(g, 5, 5, 34, 5);
    g.buildNetwork("power", 2, 5, 31, 5);
    g.buildNetwork("water", 2, 5, 31, 5);
    g.sim.refresh();
    const [h] = workers(g, home, 1);
    g.sim.employment.assign(sorted(g));
    expect(h.jobs).toEqual([office.id, office.id]);
    const lost: number[] = [];
    g.events.on("accessLost", (e) => lost.push(e.workers));
    // Ofisle ev arasındaki yolu kes.
    expect(g.removeRoads(20, 5, 20, 5).ok).toBe(true);
    g.sim.advanceHours(1);
    expect(h.jobs).toEqual([]);
    expect(lost).toEqual([2]);
    expect(g.sim.city.sims.get(office.id)!.employees).toBe(0);
    expect(g.sim.totals.unreachable).toBe(2);
    // Yol yeniden yapılınca bir sonraki saatte işe girer.
    road(g, 20, 5, 20, 5);
    g.sim.advanceHours(1);
    expect(h.jobs).toEqual([office.id, office.id]);
    expect(g.sim.totals.unreachable).toBe(0);
  });

  it("göçle gelen hanenin işe ulaşamayan çalışanları geldiği anda sayılır (tam eşleştirmeyi beklemez)", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    utilities(g, 2, 2);
    const home = place(g, "apartment", 6, 3); // önü z = 5, yolu yok
    const office = place(g, "office", 30, 3);
    road(g, 28, 5, 34, 5); // yalnızca ofisin önünde
    g.buildNetwork("power", 2, 5, 31, 5);
    g.buildNetwork("water", 2, 5, 31, 5);
    g.sim.refresh();
    expect(g.sim.city.sims.get(office.id)!.active).toBe(true);
    const emp = g.sim.employment;
    const [a] = workers(g, home, 1);
    emp.assign(sorted(g)); // bütün hanelerle
    expect(a.jobs).toEqual([]);
    expect(emp.totals().unreachable).toBe(2);
    // Göçteki gibi yalnızca yeni gelen haneyle eşleştirme: onun çalışanları da sayıma eklenir.
    const [b] = workers(g, home, 1);
    emp.assign([b]);
    expect(b.jobs).toEqual([]);
    expect(emp.totals().unreachable).toBe(4);
    // Bütün hanelerle yeniden eşleştirme aynı sayıyı verir.
    emp.assign(sorted(g));
    expect(emp.totals().unreachable).toBe(4);
  });

  it(`${TRANSPORT.maxCommuteMinutes} dakikadan uzun yolculuktaki işe girilmez; kısayol açılınca girilir`, () => {
    const g = flatGame({ size: 64, money: 100_000_000, unlimited: true });
    utilities(g, 2, 2);
    const home = place(g, "apartment", 6, 3); // önü z = 5
    const office = place(g, "office", 6, 60); // önü z = 62
    // Yılan gibi kıvrılan yerel yol (30 km/sa → kare başına 0,2 dk): ~65 dk.
    let z = 5;
    let left = true;
    road(g, 5, 5, 60, 5, 2);
    while (z + 4 <= 57) {
      const x = left ? 60 : 5;
      road(g, x, z, x, z + 4, 2);
      road(g, 5, z + 4, 60, z + 4, 2);
      z += 4;
      left = !left;
    }
    road(g, left ? 60 : 5, z, left ? 60 : 5, 62, 2);
    road(g, 5, 62, 60, 62, 2);
    g.buildNetwork("power", 5, 2, 5, 60);
    g.buildNetwork("water", 4, 3, 4, 3);
    g.buildNetwork("water", 5, 3, 5, 60);
    g.sim.refresh();
    expect(g.sim.city.sims.get(office.id)!.active).toBe(true);
    const r = g.sim.transport.route(home, office);
    expect(r.found).toBe(true);
    expect(r.time).toBeGreaterThan(TRANSPORT.maxCommuteMinutes);
    const [h] = workers(g, home, 1);
    g.sim.employment.assign(sorted(g));
    expect(h.jobs).not.toContain(office.id);
    // Doğrudan kısayol (şehir yolu): artık birkaç dakika.
    road(g, 3, 6, 3, 61);
    road(g, 3, 6, 5, 6);
    road(g, 3, 61, 5, 61);
    g.sim.advanceHours(1);
    expect(g.sim.transport.route(home, office).time).toBeLessThan(15);
    expect(h.jobs).toContain(office.id);
  });
});

import { describe, expect, it } from "vitest";
import { BALANCE } from "../src/game/economy/balance";
import { allocate, computeComponents } from "../src/game/sim/networks";
import { buildingProfile, profileProblems } from "../src/game/sim/profile";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { World } from "../src/game/world/world";
import { flatGame, line, place } from "./helpers";

const powered = (game: ReturnType<typeof flatGame>, id: number) => game.sim.city.sims.get(id)?.powered ?? false;

describe("şebeke bileşenleri", () => {
  it("hat kareleri dört komşusuyla bağlanır, çapraz bağlanmaz", () => {
    const w = new World(8, 8, 1);
    w.power[w.idx(1, 1)] = 1;
    w.power[w.idx(2, 1)] = 1;
    w.power[w.idx(3, 2)] = 1; // (2,1) ile yalnızca çapraz komşu
    const c = computeComponents(w, w.power, true);
    expect(c.tile[w.idx(1, 1)]).toBe(c.tile[w.idx(2, 1)]);
    expect(c.tile[w.idx(3, 2)]).not.toBe(c.tile[w.idx(2, 1)]);
    expect(c.tile[w.idx(5, 5)]).toBe(-1);
  });

  it("öncelikli dağıtım açık bir kurala uyar: önce sınıf, sonra kuruluş sırası", () => {
    const r = allocate(
      [
        { id: 1, demand: 50, priority: 5, serial: 1, net: 0 },
        { id: 2, demand: 40, priority: 4, serial: 3, net: 0 },
        { id: 3, demand: 40, priority: 4, serial: 2, net: 0 },
        { id: 4, demand: 30, priority: 2, serial: 9, net: 0 },
      ],
      [{ id: 10, capacity: 100, cost: 0, serial: 0, net: 0 }],
    );
    // Sıra: 4 (acil), 3 (konut, eski), 2 (konut, yeni), 1 (ticaret).
    expect([...r.served].sort()).toEqual([3, 4]);
    expect([...r.unserved].sort()).toEqual([1, 2]);
    expect(r.output.get(10)).toBe(70);
  });
});

describe("elektrik sistemi", () => {
  it("üreticiye bağlı olmayan yapı elektrik almaz; hat çekilince alır, kaldırınca kaybeder", () => {
    const g = flatGame();
    const wind = place(g, "wind_turbine", 2, 2);
    const house = place(g, "house", 10, 2);
    g.sim.refresh();
    expect(powered(g, house.id)).toBe(false);
    expect(g.sim.totals.power.unconnected).toBe(1);
    line(g, "power", 3, 2, 9, 2);
    g.sim.refresh();
    expect(powered(g, house.id)).toBe(true);
    expect(g.sim.totals.power).toMatchObject({ capacity: 2500, use: 5, unconnected: 0, unserved: 0, without: 0 });
    expect(g.sim.city.sims.get(wind.id)?.output).toBe(5);
    const r = g.removeNetwork("power", 6, 2, 6, 2);
    expect(r.ok).toBe(true);
    g.sim.refresh();
    expect(powered(g, house.id)).toBe(false);
  });

  it("yan yana yapılar elektriği birbirine taşır", () => {
    const g = flatGame();
    place(g, "wind_turbine", 2, 2);
    const a = place(g, "house", 3, 2);
    const b = place(g, "house", 4, 2);
    const far = place(g, "house", 6, 2);
    g.sim.refresh();
    expect(powered(g, a.id)).toBe(true);
    expect(powered(g, b.id)).toBe(true);
    expect(powered(g, far.id)).toBe(false);
  });

  it("talep üretimi aşınca kesinti önce düşük öncelikli ve en yeni yapılara gelir", () => {
    const g = flatGame({ money: 50_000_000 });
    const outages: number[][] = [];
    g.events.on("electricityOutage", (e) => outages.push(e.ids));
    place(g, "wind_turbine", 2, 2);
    const shop = place(g, "shop", 3, 2); // ticaret, en eski
    const hospital = place(g, "hospital", 4, 2); // acil hizmet
    const towers = [];
    for (let i = 0; i < 6; i++) towers.push(place(g, "skyscraper", 7 + i * 2, 2));
    g.sim.refresh();
    // 2500 kW: hastane 300 + 5 gökdelen 2100 = 2400; 6. gökdelen sığmaz, ondan sonra gelen dükkân da beslenmez.
    expect(powered(g, hospital.id)).toBe(true);
    expect(towers.slice(0, 5).every((t) => powered(g, t.id))).toBe(true);
    expect(powered(g, towers[5].id)).toBe(false);
    expect(powered(g, shop.id)).toBe(false);
    expect(g.sim.totals.power.unserved).toBe(2);
    // İkinci türbin: herkes beslenir.
    place(g, "wind_turbine", 19, 2);
    g.sim.refresh();
    expect(towers.every((t) => powered(g, t.id)) && powered(g, shop.id)).toBe(true);
    // Türbin yıkılınca kesinti olayı yayılır.
    g.demolishBuilding(g.world.occupant[g.world.idx(19, 2)]);
    g.sim.refresh();
    expect(outages.at(-1)?.sort()).toEqual([shop.id, towers[5].id].sort());
  });

  it("hattın üstüne kurulan yapı hattı içine alır, bağlantı sürer", () => {
    const g = flatGame();
    place(g, "wind_turbine", 2, 2);
    line(g, "power", 3, 2, 12, 2);
    const house = place(g, "house", 13, 2);
    const shop = place(g, "shop", 7, 2); // hattın ortasına
    g.sim.refresh();
    expect(g.world.power[g.world.idx(7, 2)]).toBe(0);
    expect(powered(g, shop.id)).toBe(true);
    expect(powered(g, house.id)).toBe(true);
  });

  it("hat bedeli bütçeden düşer; kaldırınca yarısı iade edilir; suya döşenemez", () => {
    const g = flatGame({ money: 100_000 });
    const before = g.economy.money;
    line(g, "power", 2, 2, 11, 2);
    expect(g.economy.money).toBe(before - 10 * BALANCE.powerLinePerTile);
    const plan = g.planNetworkRemoval("power", 2, 2, 11, 2);
    expect(plan.refund).toBe(Math.round(10 * BALANCE.powerLinePerTile * BALANCE.networkRefund));
    g.world.heights.fill(-1);
    const wet = g.planNetwork("power", 20, 20, 22, 20);
    expect(wet.ok).toBe(false);
    expect(wet.reason).toBe("Direk suya dikilemez.");
  });

  it("katalog profilleri tutarlı ve geriye uyumlu", () => {
    expect(profileProblems()).toEqual([]);
    const plant = buildingProfile(getBuildingDef("power_plant"));
    expect(plant).toMatchObject({ electricityProduction: 60_000, waterDemand: 120, operationalRequirements: { power: false, water: true }, priority: 1 });
    const house2 = buildingProfile(getBuildingDef("house"), 3);
    expect(house2.residentialCapacity).toBe(8);
    expect(house2.electricityDemand).toBe(2);
    const hospital = buildingProfile(getBuildingDef("hospital"));
    expect(hospital).toMatchObject({ serviceType: "health", serviceRadius: 18, serviceCapacity: 2000, priority: 2, expense: "services" });
    expect(buildingProfile(getBuildingDef("bus_stop")).serviceRadius).toBe(0);
  });
});

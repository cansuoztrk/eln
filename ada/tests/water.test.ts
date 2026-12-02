import { describe, expect, it } from "vitest";
import { flatGame, line, place } from "./helpers";

const sim = (g: ReturnType<typeof flatGame>, id: number) => g.sim.city.sims.get(id)!;

describe("su sistemi", () => {
  it("pompa elektriksiz çalışmaz; elektrik gelince şebekeyi besler", () => {
    const g = flatGame();
    const pump = place(g, "water_pump", 2, 2);
    const apt = place(g, "apartment", 4, 2);
    g.sim.refresh();
    expect(sim(g, pump.id).producing).toBe(false);
    expect(sim(g, apt.id).watered).toBe(false);
    expect(g.sim.totals.water.unserved).toBe(1);
    place(g, "wind_turbine", 1, 2);
    g.sim.refresh();
    expect(sim(g, pump.id).producing).toBe(true);
    expect(sim(g, apt.id).watered).toBe(true);
    expect(sim(g, apt.id).active).toBe(true);
  });

  it("santral su, arıtma elektrik ister: ikisi bağlıysa birlikte çalışır, bağ kopunca ikisi de durur", () => {
    const g = flatGame();
    const plant = place(g, "power_plant", 2, 2); // x 2–5, z 2–4
    const water = place(g, "water_treatment", 2, 8); // x 2–4, z 8–10
    const house = place(g, "house", 12, 2);
    line(g, "power", 3, 5, 3, 7);
    line(g, "water", 4, 5, 4, 7);
    line(g, "power", 6, 2, 11, 2);
    line(g, "water", 6, 3, 12, 3);
    g.sim.refresh();
    expect(sim(g, plant.id).producing).toBe(true);
    expect(sim(g, water.id).producing).toBe(true);
    expect(sim(g, house.id).active).toBe(true);
    g.removeNetwork("power", 3, 6, 3, 6);
    g.sim.refresh();
    expect(sim(g, water.id).producing).toBe(false);
    expect(sim(g, plant.id).producing).toBe(false);
    expect(sim(g, house.id).powered).toBe(false);
    expect(g.sim.totals.power.capacity).toBe(0);
  });

  it("su deposu fazlayı saklar, üretim kesilince şebekeyi besler, boşalınca su kesilir", () => {
    const g = flatGame();
    const shortages: number[][] = [];
    g.events.on("waterShortage", (e) => shortages.push(e.ids));
    // Türbin depoya bitişik: pompa yıkılınca da depo elektrik alır.
    place(g, "wind_turbine", 4, 1);
    const pump = place(g, "water_pump", 2, 2); // x 2–3, z 2–3
    const tower = place(g, "water_tower", 4, 2);
    const hospital = place(g, "hospital", 5, 2); // 60 m³/gün
    g.sim.setSpeed(0);
    g.sim.advanceHours(12);
    const stored = sim(g, tower.id).stored;
    expect(stored).toBeGreaterThan(400);
    expect(stored).toBeLessThanOrEqual(500);
    g.demolishBuilding(pump.id);
    g.sim.refresh();
    expect(sim(g, hospital.id).watered).toBe(true);
    g.sim.advanceHours(24);
    expect(sim(g, tower.id).stored).toBeCloseTo(stored - 60, 0);
    expect(sim(g, hospital.id).watered).toBe(true);
    // Depo yaklaşık 200 saatte boşalır; sonra hastanenin suyu kesilir.
    g.sim.advanceDays(8);
    expect(sim(g, tower.id).stored).toBeLessThan(2.5);
    g.sim.advanceHours(2);
    expect(sim(g, hospital.id).watered).toBe(false);
    expect(shortages.flat()).toContain(hospital.id);
  });

  it("depo saatte en fazla kapasitesinin dörtte birini verebilir", () => {
    const g = flatGame({ money: 50_000_000 });
    place(g, "wind_turbine", 4, 1);
    place(g, "wind_turbine", 5, 1);
    const pump = place(g, "water_pump", 2, 2);
    const tower = place(g, "water_tower", 4, 2);
    g.sim.advanceHours(12);
    expect(sim(g, tower.id).stored).toBe(500);
    g.demolishBuilding(pump.id);
    // Saatte 125 m³ = günde 3000 m³ taşıyabilir; 4 gökdelen 360 m³/gün → beslenir.
    const towers = [0, 1, 2, 3].map((i) => place(g, "skyscraper", 5 + i * 2, 2));
    g.sim.refresh();
    expect(towers.every((t) => sim(g, t.id).watered)).toBe(true);
    expect(g.sim.totals.water.stored).toBe(500);
  });
});

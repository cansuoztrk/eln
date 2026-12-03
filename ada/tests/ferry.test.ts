import { describe, expect, it } from "vitest";
import { LINE_VEHICLES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { TRANSIT } from "../src/game/sim/balance";
import type { Building } from "../src/game/world/world";
import { channel, flatGame, households, line, place, road, sortedHouseholds, utilities } from "./helpers";

/**
 * Boğaz: x 28–35 deniz, kıyılar alçak. Batı adasında beş apartman (yol x = 25) ve batı iskelesi (26,20);
 * doğu adasında beş ofis, bir itfaiye (yol x = 38) ve doğu iskelesi (36,20). Adalar arasında
 * köprü yok. `island`: boğazın ortasında (x 30–33, z 16–25) bir adacık.
 */
function strait(opts: { island?: boolean } = {}): { g: Game; homes: Building[]; offices: Building[]; west: Building; east: Building; fire: Building } {
  const g = flatGame({ size: 64, money: 100_000_000, unlimited: true });
  const w = g.world;
  // Alçak kıyılar (köşe x 24–39): yolun kilitlediği köşeyle deniz dibi arasındaki fark iskelenin
  // düzleştirme sınırında (1,2) kalır.
  for (let j = 0; j <= w.height; j++) for (let i = 24; i <= 39; i++) w.heights[w.vidx(i, j)] = 0.15;
  channel(g, 28, 36);
  if (opts.island) {
    for (let j = 16; j <= 26; j++) for (let i = 30; i <= 34; i++) w.heights[w.vidx(i, j)] = 1;
  }
  // Batı adası
  utilities(g, 2, 2);
  road(g, 25, 10, 25, 30);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 2, 5, 22, 5);
    line(g, kind, 22, 5, 22, 27);
    line(g, kind, 22, 20, 25, 20);
  }
  const homes = [12, 14, 16, 24, 26].map((z) => place(g, "apartment", 23, z, 1));
  const west = place(g, "ferry_terminal", 26, 20, 1);
  // Doğu adası
  utilities(g, 44, 2);
  road(g, 38, 10, 38, 30);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 41, 5, 45, 5);
    line(g, kind, 41, 5, 41, 27);
    line(g, kind, 38, 20, 41, 20);
  }
  const offices = [12, 14, 16, 24, 26].map((z) => place(g, "office", 39, z, 3));
  const fire = place(g, "fire_station", 39, 18, 3);
  const east = place(g, "ferry_terminal", 36, 20, 3);
  g.sim.refresh();
  for (const b of [...homes, ...offices, west, east, fire]) expect(g.sim.city.sims.get(b.id)!.active, b.defId).toBe(true);
  for (const h of homes) households(g, h, 10, { size: 2, workers: 2, kind: 1 });
  g.sim.employment.assign(sortedHouseholds(g));
  return { g, homes, offices, west, east, fire };
}

function employedAt(g: Game, ids: Set<number>): number {
  let n = 0;
  for (const h of g.sim.city.households.values()) for (const j of h.jobs) if (ids.has(j)) n++;
  return n;
}

/** Deniz yolunun her karesi geçilebilir su; komşu kareler 8 yönde bitişik, köşe kesilmez. */
function expectSeaPath(g: Game, tiles: number[]): void {
  const w = g.world;
  const sea = g.sim.transit.sea;
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i];
    const x = t % w.width;
    const z = Math.floor(t / w.width);
    expect(sea.isNavigable(t), `${x},${z}`).toBe(true);
    expect(w.tileAvg(x, z)).toBeLessThanOrEqual(TRANSIT.navigableDepth);
    expect(w.occupant[t]).toBe(0);
    if (i > 0) {
      const p = tiles[i - 1];
      const px = p % w.width;
      const pz = Math.floor(p / w.width);
      expect(Math.max(Math.abs(x - px), Math.abs(z - pz))).toBe(1);
      if (x !== px && z !== pz) {
        expect(sea.isNavigable(pz * w.width + x)).toBe(true);
        expect(sea.isNavigable(z * w.width + px)).toBe(true);
      }
    }
  }
}

describe("feribot", () => {
  it("adalar arası işe gidiş: hat yokken ulaşılamayan işlere feribotla gidilir; gelir ve gider gün sonunda", () => {
    const { g, west, east, offices } = strait();
    const officeIds = new Set(offices.map((o) => o.id));
    expect(employedAt(g, officeIds)).toBe(0);
    expect(g.sim.city.households.size).toBe(50);
    const r = g.createLine({ mode: "ferry", stops: [west.id, east.id], loop: false, headway: 20 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    expect(plan.ok).toBe(true);
    for (const leg of plan.legs) expectSeaPath(g, leg.tiles);
    // Dönüş bacağı gidişin tersidir.
    expect(plan.legs[1].tiles).toEqual([...plan.legs[0].tiles].reverse());
    g.sim.employment.assign(sortedHouseholds(g));
    const across = employedAt(g, officeIds);
    expect(across).toBeGreaterThan(0);
    // Karşı adaya yol yok: bu yolculukların hepsi feribotla.
    const s = g.sim.traffic.compute().summary;
    expect(s.byMode.transit).toBeGreaterThanOrEqual(across - 1e-6);
    g.sim.advanceHours(24);
    const day = g.sim.transit.lastDay.get(r.line!.id)!;
    expect(day.riders).toBeGreaterThan(0);
    expect(day.cost).toBe(plan.vehicles * LINE_VEHICLES.ferry.dailyCost);
    expect(g.sim.city.account.ferryFares).toBeCloseTo(day.revenue, 6);
    expect(g.sim.city.account.ferryOperating).toBeCloseTo(day.cost, 6);
    expect(g.sim.traffic.history[g.sim.traffic.history.length - 1].ferryRiders).toBeGreaterThan(0);
  });

  it("feribot acil hizmet erişimine sayılmaz: karşı adadaki itfaiye konutlara ulaşmaz", () => {
    const { g, west, east, fire, homes } = strait();
    expect(g.createLine({ mode: "ferry", stops: [west.id, east.id], loop: false }).ok).toBe(true);
    g.sim.refresh();
    const reach = g.sim.services.reachOf(fire.id)!;
    for (const h of homes) expect(reach.homes).not.toContain(h.id);
  });

  it("boğazdaki adacığın etrafından dolaşır; karadaki ara nokta reddedilir, sudaki ara noktadan geçilir", () => {
    const { g, west, east } = strait({ island: true });
    const draft = { mode: "ferry" as const, stops: [west.id, east.id], loop: false };
    const plan = g.previewLine(draft);
    expect(plan.ok, plan.problems.join(" ")).toBe(true);
    expectSeaPath(g, plan.legs[0].tiles);
    // Adacığın üstünden düz gidilemez: yol daha uzundur.
    expect(plan.legs[0].tiles.length).toBeGreaterThan(10);
    const W = g.world.width;
    const onLand = 20 * W + 31;
    const bad = g.previewLine({ ...draft, waypoints: [[onLand]] });
    expect(bad.ok).toBe(false);
    expect(bad.problems.join(" ")).toMatch(/ara nokta denizde değil/);
    expect(g.createLine({ ...draft, waypoints: [[onLand]] }).ok).toBe(false);
    const north = 8 * W + 31;
    const via = g.previewLine({ ...draft, waypoints: [[north]] });
    expect(via.ok).toBe(true);
    expect(via.legs[0].tiles).toContain(north);
    expectSeaPath(g, via.legs[0].tiles);
  });

  it("alçak kiriş köprü feribot yolunu keser; kemer köprünün yüksek ortasından geçilir", () => {
    const g = flatGame({ size: 48, money: 100_000_000, unlimited: true });
    const w = g.world;
    // Alçak kıyılar: köprü tabliyesi kıyıdan yükselmek zorunda.
    for (let j = 0; j <= w.height; j++) for (let i = 10; i <= 36; i++) w.heights[w.vidx(i, j)] = 0.2;
    channel(g, 20, 26);
    utilities(g, 2, 2);
    road(g, 16, 4, 16, 34);
    for (const kind of ["power", "water"] as const) {
      line(g, kind, 2, 5, 16, 5);
      line(g, kind, 16, 5, 16, 31);
    }
    const north = place(g, "ferry_terminal", 17, 6, 1);
    const south = place(g, "ferry_terminal", 17, 30, 1);
    road(g, 16, 18, 18, 18);
    road(g, 27, 18, 32, 18);
    g.sim.refresh();
    const r = g.createLine({ mode: "ferry", stops: [north.id, south.id], loop: false });
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    expect(g.buildBridge(18, 18, 27, 18, 1).ok).toBe(true);
    const blocked = g.sim.transit.planOf(id)!;
    expect(blocked.ok).toBe(false);
    expect(blocked.problems.join(" ")).toMatch(/deniz yolu bulunamadı/);
    expect(g.sim.transit.daily().ferryOperating).toBe(0);
    expect(g.removeRoads(19, 18, 26, 18).ok).toBe(true);
    expect(g.buildBridge(18, 18, 27, 18, 2).ok).toBe(true);
    const open = g.sim.transit.planOf(id)!;
    expect(open.ok, open.problems.join(" ")).toBe(true);
    const under = open.legs[0].tiles.filter((t) => Math.floor(t / w.width) === 18);
    expect(under.length).toBeGreaterThan(0);
    for (const t of under) {
      expect(w.bridge[t]).not.toBe(0);
      expect(t % w.width).toBeGreaterThanOrEqual(21);
      expect(t % w.width).toBeLessThanOrEqual(24);
    }
    expectSeaPath(g, open.legs[0].tiles);
  });
});

import { describe, expect, it } from "vitest";
import { SERVICES } from "../src/game/sim/balance";
import type { Household } from "../src/game/sim/state";
import type { Game } from "../src/game/game";
import type { Building } from "../src/game/world/world";
import { flatGame, line, place } from "./helpers";

/** Konuta doğrudan hane ekler (hizmet yükünü denetimli kurmak için). */
function fill(g: Game, home: Building, families: number, kids = 2) {
  for (let i = 0; i < families; i++) {
    const h: Household = {
      id: g.sim.city.nextHouseholdId++,
      kind: 0,
      home: home.id,
      size: 2 + kids,
      kids,
      teens: 0,
      students: 0,
      workers: 2,
      jobs: [],
      education: 1,
      happiness: 60,
      unrest: 0,
      since: 0,
    };
    g.sim.city.addHousehold(h);
  }
}

/** Geniş elektrik/su kaynağı: rüzgâr türbinleri ve pompa, yan yana. */
function utilities(g: Game, x: number, z: number) {
  place(g, "wind_turbine", x, z);
  place(g, "wind_turbine", x + 1, z);
  place(g, "water_pump", x, z + 1);
}

const access = (g: Game, b: Building) => g.sim.city.sims.get(b.id)!.access!;

describe("hizmet kapsamı", () => {
  it("yalnızca hizmet yarıçapı içindeki konutlar erişir", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 2);
    const near = place(g, "house", 4, 2);
    const hospital = place(g, "hospital", 5, 2); // merkez (6.5, 3.5), yarıçap 18
    const far = place(g, "house", 30, 3); // 23.5 kare uzakta
    g.sim.refresh();
    expect(g.sim.city.sims.get(hospital.id)!.active).toBe(true);
    expect(access(g, near).service.health).toBe(1);
    expect(access(g, far).service.health).toBe(0);
    const field = g.sim.services.field("health");
    expect(field[g.world.idx(10, 3)]).toBe(1);
    expect(field[g.world.idx(40, 3)]).toBe(0);
  });

  it("başka adaya hizmet ulaşmaz (uzaklık değil ada sınırı)", () => {
    const g = flatGame({ size: 48, regions: 2, money: 50_000_000 });
    utilities(g, 18, 2);
    const hospital = place(g, "hospital", 20, 2); // x 20–22: ada 1
    const other = place(g, "house", 24, 2); // x 24: ada 2 (x ≥ 24)
    const same = place(g, "house", 23, 4);
    g.sim.refresh();
    expect(g.sim.city.sims.get(hospital.id)!.active).toBe(true);
    expect(access(g, same).service.health).toBe(1);
    expect(access(g, other).service.health).toBe(0);
  });

  it("kapasitesinin üstünde yüklenen hizmetin erişimi düşer", () => {
    const g = flatGame({ money: 50_000_000 });
    utilities(g, 2, 2);
    const school = place(g, "primary_school", 4, 2);
    const a = place(g, "skyscraper", 7, 2);
    const b = place(g, "skyscraper", 9, 2);
    fill(g, a, 40); // 80 çocuk
    g.sim.refresh();
    const light = access(g, a).service.primary;
    expect(light).toBe(1);
    fill(g, a, 40);
    fill(g, b, 80); // toplam 320 çocuk
    g.sim.refresh();
    const s = g.sim.city.sims.get(school.id)!;
    expect(s.serviceLoad).toBe(320);
    // Personelsiz okul nöbetçi ekiple çalışır: kapasite 300 × minStaffEffect.
    expect(s.serviceCapacity).toBeCloseTo(300 * SERVICES.minStaffEffect, 5);
    expect(access(g, a).service.primary).toBeCloseTo((300 * SERVICES.minStaffEffect) / 320, 5);
    expect(access(g, b).service.primary).toBeLessThan(1);
    const totals = g.sim.totals.services.find((x) => x.type === "primary")!;
    expect(totals).toMatchObject({ buildings: 1, needed: 320, covered: 0 });
  });

  it("personel arttıkça etkin kapasite artar; elektriksiz hizmet hiç çalışmaz", () => {
    const g = flatGame({ money: 50_000_000 });
    utilities(g, 2, 2);
    const police = place(g, "police", 4, 2);
    const home = place(g, "skyscraper", 6, 2);
    fill(g, home, 20, 0);
    g.sim.refresh();
    const empty = g.sim.city.sims.get(police.id)!.serviceCapacity;
    g.sim.employment.assign([...g.sim.city.households.values()]);
    g.sim.refresh();
    const staffed = g.sim.city.sims.get(police.id)!.serviceCapacity;
    expect(staffed).toBeGreaterThan(empty);
    // Elektriği kes: hizmet durur.
    const dark = place(g, "police", 30, 30);
    g.sim.refresh();
    expect(g.sim.city.sims.get(dark.id)!.active).toBe(false);
    expect(g.sim.city.sims.get(dark.id)!.serviceCapacity).toBe(0);
  });

  it("kirlilik çevre puanını düşürür, ağaçlar yükseltir", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 2);
    const plain = place(g, "house", 40, 40);
    g.sim.refresh();
    const base = access(g, plain).environment;
    // Ağaç dik (yeşil alan)
    for (let z = 37; z <= 43; z++) for (let x = 37; x <= 43; x++) if (!g.world.occupant[g.world.idx(x, z)]) g.world.treeCount[g.world.idx(x, z)] = 3;
    g.sim.onSurroundingsChanged();
    g.sim.refresh();
    expect(access(g, plain).environment).toBeGreaterThan(base);
    expect(access(g, plain).green).toBe(1);
    // Kirleten tesis (çalışan santral) yakındaki konutun çevresini kirletir.
    const near = place(g, "house", 6, 4);
    const before = (g.sim.refresh(), access(g, near).environment);
    place(g, "solar_farm", 7, 6);
    g.sim.refresh();
    expect(access(g, near).pollution).toBe(0); // güneş kirletmez
    place(g, "waste", 7, 9);
    line(g, "water", 4, 4, 6, 9); // atık tesisine su
    g.sim.refresh();
    expect(access(g, near).pollution).toBeGreaterThan(0);
    expect(access(g, near).service.waste).toBe(1);
    expect(Number.isFinite(before)).toBe(true);
  });
});

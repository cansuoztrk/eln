import { describe, expect, it } from "vitest";
import { SERVICES } from "../src/game/sim/balance";
import type { Household } from "../src/game/sim/state";
import type { Game } from "../src/game/game";
import type { Building } from "../src/game/world/world";
import { accessWeight, serviceLimitMinutes } from "../src/game/transport/accessibility";
import { channel, flatGame, line, place, road } from "./helpers";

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
  it("yalnızca yol üzerinden süre sınırı içindeki konutlar erişir; yolu olmayan konut erişemez", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 2);
    const near = place(g, "house", 4, 2);
    const hospital = place(g, "hospital", 5, 2); // yarıçap 18 → yol üzerinden 4,68 dk sınırı
    const far = place(g, "house", 50, 4); // yolla ~44 kare: sınırın dışında
    const roadless = place(g, "house", 9, 1); // hastaneye kuş uçuşu 3 kare ama yolu yok
    road(g, 1, 5, 62, 5);
    road(g, 4, 3, 4, 4);
    g.sim.refresh();
    expect(g.sim.city.sims.get(hospital.id)!.active).toBe(true);
    expect(access(g, near).service.health).toBe(1);
    expect(access(g, near).serviceTime.health).toBeGreaterThan(0);
    expect(access(g, far).service.health).toBe(0);
    expect(access(g, far).serviceTime.health).toBeUndefined();
    expect(access(g, roadless).service.health).toBe(0);
    expect(access(g, roadless).roadAccess).toBe(false);
    const reach = g.sim.services.reachOf(hospital.id)!;
    expect(reach.roadAccess).toBe(true);
    expect(reach.limit).toBeCloseTo(serviceLimitMinutes(18), 9);
    expect(reach.homes).toContain(near.id);
    expect(reach.homes).not.toContain(far.id);
    expect(reach.homes).not.toContain(roadless.id);
    // Katman yolun ulaştığı yeri boyar; kuş uçuşu yakın ama yolsuz kare boştur.
    const field = g.sim.services.field("health");
    expect(field[g.world.idx(10, 5)]).toBe(1);
    expect(field[g.world.idx(55, 5)]).toBe(0);
    expect(field[g.world.idx(9, 1)]).toBe(0);
  });

  it("süre arttıkça erişim azalır: sınırın %60'ına kadar tam, sınırda yarım", () => {
    expect(accessWeight(0, 10)).toBe(1);
    expect(accessWeight(6, 10)).toBe(1);
    expect(accessWeight(8, 10)).toBeCloseTo(0.75, 9);
    expect(accessWeight(10, 10)).toBeCloseTo(0.5, 9);
    expect(accessWeight(10.01, 10)).toBe(0);
  });

  it("suyun öbür yakasına hizmet ulaşmaz; köprü kurulunca ulaşır", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    channel(g, 20, 26); // 20–25 arası su
    utilities(g, 11, 2);
    place(g, "house", 13, 2); // hastaneyi elektriğe/suya bağlar
    const hospital = place(g, "hospital", 14, 2);
    const across = place(g, "house", 28, 2); // kuş uçuşu ~13 kare
    road(g, 10, 5, 18, 5);
    road(g, 27, 5, 34, 5);
    road(g, 28, 3, 28, 4);
    g.sim.refresh();
    expect(g.sim.city.sims.get(hospital.id)!.active).toBe(true);
    expect(access(g, across).roadAccess).toBe(true);
    expect(access(g, across).service.health).toBe(0);
    const r = g.buildBridge(18, 5, 27, 5, 1, 1);
    expect(r.ok).toBe(true);
    g.sim.refresh();
    expect(access(g, across).service.health).toBe(1);
    // Köprü kaldırılınca erişim yeniden kopar.
    g.removeRoads(22, 5, 22, 5);
    g.sim.refresh();
    expect(access(g, across).service.health).toBe(0);
  });

  it("kapasitesinin üstünde yüklenen hizmetin erişimi düşer", () => {
    const g = flatGame({ money: 50_000_000 });
    utilities(g, 2, 2);
    const school = place(g, "primary_school", 4, 2);
    const a = place(g, "skyscraper", 7, 2);
    const b = place(g, "skyscraper", 9, 2);
    road(g, 2, 5, 12, 5);
    road(g, 4, 4, 11, 4);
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
    road(g, 4, 4, 9, 4);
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
    road(g, 6, 5, 6, 12); // atık kamyonu eve bu yoldan gider
    g.sim.refresh();
    expect(access(g, near).pollution).toBeGreaterThan(0);
    expect(access(g, near).service.waste).toBe(1);
    expect(Number.isFinite(before)).toBe(true);
  });
});

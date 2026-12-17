import { describe, expect, it } from "vitest";
import { BUILDINGS, CATEGORIES, getBuildingDef, maxLevel, statsAtLevel, TRANSIT_CATEGORIES } from "../src/game/catalog/buildings";
import { Noise2D } from "../src/game/core/noise";
import { BALANCE } from "../src/game/economy/balance";
import { Game } from "../src/game/game";
import { anchorFromCenter, checkPlacement } from "../src/game/rules/placement";
import { deserializeGame, exportSave, importSave, SaveError, serializeGame } from "../src/game/save/serialize";
import { buildableTiles, generateWorld } from "../src/game/world/generator";
import { Terrain } from "../src/game/world/terrain";
import type { World } from "../src/game/world/world";
import { buildingProfile } from "../src/game/sim/profile";
import { statLines, statUse, type ShownStat } from "../src/ui/format";
import { formatNumber } from "../src/game/economy/economy";

function newGame(seed = 12345, difficulty: "balanced" | "creative" = "balanced") {
  return Game.create({ name: "Test", seed, size: "small", difficulty });
}

/** Başlangıç adasında verilen yapı için geçerli bir yer bulur. */
function findSpot(game: Game, defId: string): { x: number; z: number } {
  const w = game.world;
  const def = getBuildingDef(defId);
  const r = w.regions[0];
  const order: { x: number; z: number; d: number }[] = [];
  for (let z = 0; z < w.height; z++) {
    for (let x = 0; x < w.width; x++) order.push({ x, z, d: Math.hypot(x - r.cx, z - r.cz) });
  }
  order.sort((a, b) => a.d - b.d);
  for (const p of order) {
    const c = checkPlacement(w, def, p.x, p.z, 0, game.economy.money, game.economy.unlimited);
    if (c.ok) return { x: p.x, z: p.z };
  }
  throw new Error(`no spot for ${defId}`);
}

function roadSpot(world: World): { x: number; z: number } {
  const r = world.regions[0];
  for (let rad = 0; rad < 30; rad++) {
    for (let dz = -rad; dz <= rad; dz++) {
      for (let dx = -rad; dx <= rad; dx++) {
        const x = Math.floor(r.cx) + dx;
        const z = Math.floor(r.cz) + dz;
        let ok = true;
        for (let k = 0; k < 6 && ok; k++) {
          const tx = x + k;
          if (!world.inBounds(tx, z) || world.tileMin(tx, z) < 0.1 || world.tileSlope(tx, z) > 0.6 || world.occupant[world.idx(tx, z)]) ok = false;
          if (ok && (world.tileMin(tx, z + 1) < 0.15 || world.tileSlope(tx, z + 1) > 0.5)) ok = false;
        }
        if (ok) return { x, z };
      }
    }
  }
  throw new Error("no road spot");
}

describe("noise", () => {
  it("is deterministic and bounded", () => {
    const a = new Noise2D(7);
    const b = new Noise2D(7);
    for (let i = 0; i < 200; i++) {
      const x = i * 0.37;
      const y = i * 0.11 - 3;
      expect(a.noise(x, y)).toBe(b.noise(x, y));
      expect(Math.abs(a.noise(x, y))).toBeLessThanOrEqual(1.0001);
    }
  });
});

describe("world generation", () => {
  it("is deterministic for a seed", () => {
    const a = generateWorld(42, "small").world;
    const b = generateWorld(42, "small").world;
    expect(a.heights).toEqual(b.heights);
    expect(a.terrain).toEqual(b.terrain);
    expect(a.regions.map((r) => r.name)).toEqual(b.regions.map((r) => r.name));
  });

  it("produces a playable archipelago", () => {
    for (const seed of [1, 99, 2024, 777777]) {
      const { world } = generateWorld(seed, "medium");
      expect(world.regions.length).toBeGreaterThanOrEqual(3);
      expect(world.regions[0].unlocked).toBe(true);
      expect(world.regions[0].isStart).toBe(true);
      expect(world.regions.slice(1).every((r) => !r.unlocked && r.unlockCost > 0)).toBe(true);
      expect(buildableTiles(world, 0)).toBeGreaterThanOrEqual(Math.round(160 * 160 * 0.012));
      // Harita kenarları denizdir.
      for (let i = 0; i <= world.width; i++) {
        expect(world.heights[world.vidx(i, 0)]).toBeLessThan(0);
        expect(world.heights[world.vidx(0, i)]).toBeLessThan(0);
      }
      // Her kare bir bölgeye bağlı; adlar tekrar etmez.
      for (let i = 0; i < world.region.length; i++) expect(world.region[i]).toBeLessThan(world.regions.length);
      expect(new Set(world.regions.map((r) => r.name)).size).toBe(world.regions.length);
      // Biyom çeşitliliği
      expect(new Set(world.regions.map((r) => r.biome)).size).toBeGreaterThanOrEqual(2);
    }
  });

  it("keeps trees off water and seabed", () => {
    const { world } = generateWorld(5, "small");
    let trees = 0;
    for (let z = 0; z < world.height; z++) {
      for (let x = 0; x < world.width; x++) {
        const i = world.idx(x, z);
        if (world.treeCount[i]) {
          trees++;
          expect(world.tileAvg(x, z)).toBeGreaterThanOrEqual(0);
          expect(world.terrain[i]).not.toBe(Terrain.Seabed);
        }
      }
    }
    expect(trees).toBeGreaterThan(100);
  });

  it("surfaceHeight matches tile corners", () => {
    const { world } = generateWorld(3, "small");
    for (const [x, z] of [
      [40, 40],
      [60, 70],
      [10, 90],
    ]) {
      const c = world.corners(x, z);
      expect(world.surfaceHeight(x, z)).toBeCloseTo(c[0], 5);
      expect(world.surfaceHeight(x + 0.999999, z)).toBeCloseTo(c[1], 4);
      expect(world.surfaceHeight(x + 0.999999, z + 0.999999)).toBeCloseTo(c[2], 4);
      expect(world.surfaceHeight(x, z + 0.999999)).toBeCloseTo(c[3], 4);
    }
  });
});

describe("catalog", () => {
  it("has distinct, complete building definitions", () => {
    const ids = new Set(BUILDINGS.map((b) => b.id));
    expect(ids.size).toBe(BUILDINGS.length);
    // Asıl kategorilerde en az beş yapı; ulaşım kategorilerinde (yol ve deniz, tramvay, metro,
    // demiryolu, havalimanı) en az bir yapı.
    for (const c of CATEGORIES) expect(BUILDINGS.filter((b) => b.category === c.id).length).toBeGreaterThanOrEqual(TRANSIT_CATEGORIES.has(c.id) ? 1 : 5);
    for (const b of BUILDINGS) {
      expect(b.cost).toBeGreaterThan(0);
      expect(b.upkeep).toBeGreaterThan(0);
      expect(b.size[0]).toBeGreaterThanOrEqual(1);
      expect(b.size[1]).toBeGreaterThanOrEqual(1);
      expect(b.name.length).toBeGreaterThan(2);
      for (const u of b.upgrades) expect(u.cost).toBeGreaterThan(0);
    }
  });

  it("sums upgrade stats", () => {
    const house = getBuildingDef("house");
    expect(statsAtLevel(house, 1).residents).toBe(4);
    expect(statsAtLevel(house, 3).residents).toBe(8);
  });

  it("panellerde yalnızca simülasyonun kullandığı değerler görünür (sahte istatistik yok)", () => {
    for (const def of BUILDINGS) {
      for (let level = 1; level <= maxLevel(def); level++) {
        const p = buildingProfile(def, level);
        // Trafik ataması (TrafficSystem) bu değerleri yalnızca şu rollerde kullanır.
        const shop = p.visitors > 0 && def.id !== "hotel" && p.jobType === "commerce" && p.taxCategory === "commercial";
        const leisure = p.visitors > 0 && (def.category === "social" || p.serviceType === "social");
        const school = p.serviceType === "primary" || p.serviceType === "secondary" || p.serviceType === "university";
        const used: Record<ShownStat, number> = {
          residents: p.residentialCapacity,
          jobs: p.jobsCapacity,
          serviceCapacity: p.serviceCapacity,
          serviceRadius: p.serviceRadius + p.stopRadius,
          visitors: def.id === "hotel" || shop || leisure ? p.visitors : 0,
          students: school ? p.students : 0,
          patients: p.patients,
          power: p.electricityProduction - p.electricityDemand,
          water: p.waterProduction - p.waterDemand,
          waterStorage: p.waterStorage,
        };
        for (const line of statLines(statsAtLevel(def, level), statUse(def, level))) {
          expect(used[line.key], `${def.id} sv${level}: ${line.label}`).not.toBe(0);
        }
      }
    }
    const hospital = statLines(statsAtLevel(getBuildingDef("hospital"), 1), statUse(getBuildingDef("hospital"))).map((l) => `${l.label}: ${l.value}`);
    expect(hospital).toContain(`Hizmet kapasitesi: ${formatNumber(statsAtLevel(getBuildingDef("hospital"), 1).serviceCapacity!)} kişi`);
    // Yarıçap kuş uçuşu uzaklık olarak değil, simülasyonun kullandığı yol süresi olarak görünür.
    expect(hospital.find((l) => l.startsWith("Hizmet alanı"))).toMatch(/^Hizmet alanı: yol üzerinden [\d,]+ dk$/);
    expect(hospital.some((l) => l.startsWith("Hasta kabulü"))).toBe(true);
    // Otobüs durağının katalogdaki ziyaretçi değerini hiçbir yolculuk kullanmaz: görünmez.
    const stop = statLines(statsAtLevel(getBuildingDef("bus_stop"), 1), statUse(getBuildingDef("bus_stop"))).map((l) => `${l.label}: ${l.value}`);
    expect(stop.some((l) => l.startsWith("Ziyaretçi"))).toBe(false);
    expect(stop.find((l) => l.startsWith("Durağa yürüme alanı"))).toMatch(/^Durağa yürüme alanı: yürüyerek [\d,]+ dk$/);
  });
});

describe("building placement", () => {
  it("places, blocks overlaps, upgrades and demolishes with a refund", () => {
    const game = newGame();
    const start = game.economy.money;
    const spot = findSpot(game, "house");
    const check = game.checkBuilding("house", spot.x, spot.z, 0);
    expect(check.ok).toBe(true);
    const res = game.placeBuilding("house", spot.x, spot.z, 0);
    expect(res.ok).toBe(true);
    expect(game.economy.money).toBe(start - check.total);
    const b = res.building!;
    expect(game.world.buildingAt(spot.x, spot.z)?.id).toBe(b.id);
    // Köşeler kilitli ve düz
    const c = game.world.corners(spot.x, spot.z);
    expect(Math.max(...c) - Math.min(...c)).toBeLessThan(1e-6);
    expect(game.world.vertexLock[game.world.vidx(spot.x, spot.z)]).toBeGreaterThan(0);

    const again = game.placeBuilding("house", spot.x, spot.z, 0);
    expect(again.ok).toBe(false);
    expect(again.message).toContain("dolu");

    const up = game.upgradeBuilding(b.id);
    expect(up.ok).toBe(true);
    expect(b.level).toBe(2);
    const spent = b.spent;
    const before = game.economy.money;
    const demo = game.demolishBuilding(b.id);
    expect(demo.ok).toBe(true);
    expect(game.economy.money).toBe(before + Math.round(spent * BALANCE.demolishRefund));
    expect(game.world.buildingAt(spot.x, spot.z)).toBeUndefined();
    expect(game.world.vertexLock[game.world.vidx(spot.x, spot.z)]).toBe(0);
  });

  it("refuses locked islands, water and missing money", () => {
    const game = newGame();
    const w = game.world;
    const other = w.regions[1];
    const res = game.placeBuilding("house", Math.floor(other.cx), Math.floor(other.cz), 0);
    expect(res.ok).toBe(false);
    expect(res.message).toContain("keşfedilmedi");
    const sea = game.placeBuilding("house", 2, 2, 0);
    expect(sea.ok).toBe(false);
    game.economy.money = 100;
    const spot = findSpot(newGame(), "house");
    const poor = game.placeBuilding("house", spot.x, spot.z, 0);
    expect(poor.ok).toBe(false);
    expect(poor.message).toContain("Bütçe");
  });

  it("coast buildings need deep water in front", () => {
    const game = newGame(2024, "creative");
    const def = getBuildingDef("ferry_terminal");
    const w = game.world;
    let found = false;
    for (let z = 0; z < w.height && !found; z++) {
      for (let x = 0; x < w.width && !found; x++) {
        for (const rot of [0, 1, 2, 3] as const) {
          const c = checkPlacement(w, def, x, z, rot, 0, true);
          if (c.ok) {
            for (const t of c.front) expect(w.tileAvg(t.x, t.z)).toBeLessThanOrEqual(-0.25);
            found = true;
            break;
          }
        }
      }
    }
    expect(found).toBe(true);
    // İç kesimde (sudan uzak) olmaz
    const inland = anchorFromCenter(def, 0, Math.floor(w.regions[0].cx), Math.floor(w.regions[0].cz));
    expect(checkPlacement(w, def, inland.x, inland.z, 0, 0, true).ok).toBe(false);
  });
});

describe("roads", () => {
  it("builds an L-shaped road, connects masks and gives road access", () => {
    const game = newGame(12345, "creative");
    const w = game.world;
    const s = roadSpot(w);
    const plan = game.planRoad(s.x, s.z, s.x + 5, s.z);
    expect(plan.ok).toBe(true);
    expect(plan.newTiles).toBe(6);
    const res = game.buildRoad(s.x, s.z, s.x + 5, s.z);
    expect(res.ok).toBe(true);
    expect(w.roadMask(s.x + 2, s.z)).toBe(2 | 8);
    expect(w.roadMask(s.x, s.z)).toBe(2);
    // Yolun güneyine bir ev: yol bağlantısı olmalı
    const check = game.checkBuilding("house", s.x + 2, s.z + 1, 2);
    if (check.ok) expect(check.roadAccess).toBe(true);
    // Yol üzerine yapı olmaz
    expect(game.checkBuilding("house", s.x + 2, s.z, 0).reason).toContain("Yol");
    const removal = game.removeRoads(s.x, s.z, s.x + 5, s.z);
    expect(removal.ok).toBe(true);
    expect(w.hasRoad(s.x + 2, s.z)).toBe(false);
  });
});

describe("terrain tools", () => {
  it("raises land at a cost and never touches building corners", () => {
    const game = newGame();
    const w = game.world;
    const spot = findSpot(game, "house");
    game.placeBuilding("house", spot.x, spot.z, 0);
    const locked = w.heights[w.vidx(spot.x, spot.z)];
    const money = game.economy.money;
    const res = game.applyBrush({ op: "raise", cx: spot.x + 0.5, cz: spot.z + 0.5, radius: 3, strength: 1 }, "Arazi yükseltme");
    expect(res.ok).toBe(true);
    expect(res.cost).toBeGreaterThan(0);
    expect(game.economy.money).toBe(money - res.cost);
    expect(w.heights[w.vidx(spot.x, spot.z)]).toBe(locked);
  });

  it("creates a new islet in the sea", () => {
    const game = newGame(12345, "creative");
    const w = game.world;
    const r = w.regions[0];
    // Başlangıç bölgesinde, karadan uzak bir deniz noktası
    let target: { x: number; z: number } | null = null;
    for (let z = 8; z < w.height - 8 && !target; z++) {
      for (let x = 8; x < w.width - 8 && !target; x++) {
        if (w.region[w.idx(x, z)] !== r.id || w.tileAvg(x, z) > -1) continue;
        // Çevresi deniz ve tamamen başlangıç bölgesinde (kilitli komşu köşeler düzenlenmez).
        let clear = true;
        for (let dz = -7; dz <= 7 && clear; dz++) {
          for (let dx = -7; dx <= 7; dx++) {
            if (w.tileAvg(x + dx, z + dz) >= 0 || w.region[w.idx(x + dx, z + dz)] !== r.id) clear = false;
          }
        }
        if (clear) target = { x, z };
      }
    }
    expect(target).not.toBeNull();
    const res = game.applyBrush({ op: "island", cx: target!.x + 0.5, cz: target!.z + 0.5, radius: 3, strength: 1 }, "Yeni ada");
    expect(res.ok).toBe(true);
    expect(w.tileAvg(target!.x, target!.z)).toBeGreaterThan(0);
    expect(w.terrain[w.idx(target!.x, target!.z)]).not.toBe(Terrain.Seabed);
  });

  it("plants and clears trees", () => {
    const game = newGame(12345, "creative");
    const spot = findSpot(game, "house");
    const w = game.world;
    game.applyBrush({ op: "clear", cx: spot.x + 0.5, cz: spot.z + 0.5, radius: 1, strength: 1 }, "Ağaç kes");
    const planted = game.applyBrush({ op: "plant", cx: spot.x + 0.5, cz: spot.z + 0.5, radius: 1, strength: 1, treeKind: "auto" }, "Ağaç dik");
    expect(planted.ok).toBe(true);
    expect(w.treeCount[w.idx(spot.x, spot.z)]).toBe(1);
  });
});

describe("regions", () => {
  it("splits the map into one connected area per island", () => {
    for (const [seed, size] of [
      [714389180, "medium"],
      [99, "large"],
      [5, "small"],
    ] as const) {
      const { world } = generateWorld(seed, size);
      const W = world.width;
      const H = world.height;
      const seen = new Uint8Array(W * H);
      const patches = new Array(world.regions.length).fill(0);
      for (let start = 0; start < W * H; start++) {
        if (seen[start]) continue;
        const id = world.region[start];
        patches[id]++;
        const stack = [start];
        seen[start] = 1;
        while (stack.length) {
          const cur = stack.pop()!;
          const x = cur % W;
          const z = (cur / W) | 0;
          for (let dz = -1; dz <= 1; dz++) {
            for (let dx = -1; dx <= 1; dx++) {
              const nx = x + dx;
              const nz = z + dz;
              if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
              const ni = nz * W + nx;
              if (!seen[ni] && world.region[ni] === id) {
                seen[ni] = 1;
                stack.push(ni);
              }
            }
          }
        }
      }
      expect(patches).toEqual(world.regions.map(() => 1));
    }
  });

  it("leaves room for coast and beach buildings on the start island", () => {
    for (const seed of [1, 99, 2024, 714389180]) {
      const game = Game.create({ name: "Test", seed, size: "medium", difficulty: "creative" });
      const w = game.world;
      for (const id of ["ferry_terminal", "port", "beach"]) {
        const def = getBuildingDef(id);
        let found = false;
        for (let z = 0; z < w.height && !found; z++) {
          for (let x = 0; x < w.width && !found; x++) {
            if (w.region[w.idx(x, z)] !== 0) continue;
            for (const rot of [0, 1, 2, 3] as const) {
              if (checkPlacement(w, def, x, z, rot, 0, true).ok) {
                found = true;
                break;
              }
            }
          }
        }
        expect(found, `${id} @ ${seed}`).toBe(true);
      }
    }
  });

  it("unlocks an island for its price", () => {
    const game = newGame(12345, "balanced");
    const r = game.world.regions[1];
    const money = game.economy.money;
    const res = game.unlockRegion(r.id);
    expect(res.ok).toBe(true);
    expect(r.unlocked).toBe(true);
    expect(game.economy.money).toBe(money - r.unlockCost);
    expect(game.unlockRegion(r.id).ok).toBe(false);
  });
});

describe("save format", () => {
  it("round-trips a game exactly", () => {
    const game = newGame(777);
    const spot = findSpot(game, "apartment");
    game.placeBuilding("apartment", spot.x, spot.z, 1);
    game.unlockRegion(1);
    const save = serializeGame(game, { x: 10, z: 20, viewSize: 30, azimuth: 1 });
    const { game: loaded, camera } = deserializeGame(save);
    expect(loaded.world.heights).toEqual(game.world.heights);
    expect(loaded.world.terrain).toEqual(game.world.terrain);
    expect([...loaded.world.buildings.values()]).toEqual([...game.world.buildings.values()]);
    expect(loaded.world.vertexLock).toEqual(game.world.vertexLock);
    expect(loaded.world.occupant).toEqual(game.world.occupant);
    expect(loaded.economy.money).toBe(game.economy.money);
    expect(loaded.world.regions[1].unlocked).toBe(true);
    expect(camera).toEqual({ x: 10, z: 20, viewSize: 30, azimuth: 1 });

    const text = exportSave(save);
    const back = deserializeGame(importSave(text)).game;
    expect(back.world.heights).toEqual(game.world.heights);
    expect(back.world.buildings.size).toBe(1);
  });

  it("rejects broken saves with a clear error", () => {
    expect(() => deserializeGame(null)).toThrow(SaveError);
    expect(() => deserializeGame({ format: "x" })).toThrow(SaveError);
    const save = serializeGame(newGame(1), null);
    const broken = { ...save, world: { ...save.world, heights: new Float32Array(10) } };
    expect(() => deserializeGame(broken)).toThrow(SaveError);
    expect(() => importSave("{not json")).toThrow(SaveError);
  });
});

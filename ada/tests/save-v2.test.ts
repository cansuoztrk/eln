import { describe, expect, it } from "vitest";
import { ECONOMY } from "../src/game/sim/balance";
import { deserializeGame, exportSave, importSave, SaveError, SAVE_VERSION, serializeGame } from "../src/game/save/serialize";
import { packHousehold } from "../src/game/sim/serialize";
import type { Game } from "../src/game/game";
import v1Text from "./fixtures/save-v1.json?raw";
import expected from "./fixtures/save-v1.expected.json";
import { flatGame, line, place } from "./helpers";

function town() {
  const g = flatGame({ money: 20_000_000 });
  place(g, "wind_turbine", 2, 1);
  place(g, "water_pump", 2, 2);
  place(g, "water_tower", 4, 1);
  place(g, "apartment", 4, 2);
  place(g, "apartment", 6, 2);
  place(g, "shop", 8, 2);
  line(g, "power", 9, 2, 14, 2);
  line(g, "water", 9, 3, 14, 3);
  place(g, "house", 15, 2);
  place(g, "house", 15, 3);
  return g;
}

const state = (g: Game) => ({
  minutes: g.sim.time.minutes,
  money: g.economy.money,
  households: [...g.sim.city.households.values()].map(packHousehold),
  stored: [...g.sim.city.sims.values()]
    .filter((s) => s.stored > 0)
    .map((s) => [s.id, Math.round(s.stored * 100) / 100])
    .sort((x, y) => x[0] - y[0]),
  reports: g.sim.city.reports,
  rng: g.sim.city.rng.state,
});

describe("kayıt sürümü 2", () => {
  it("sürüm 1 kaydı (Aşama 1) eksiksiz açılır ve simülasyon varsayılanlarla başlar", () => {
    const { game, camera } = deserializeGame(importSave(v1Text));
    expect(game.meta.seed).toBe(expected.seed);
    expect(game.meta.size).toBe(expected.size);
    expect(game.meta.difficulty).toBe(expected.difficulty);
    expect(game.meta.playTimeSec).toBe(expected.playTimeSec);
    expect(game.economy.money).toBe(expected.money);
    expect(game.economy.ledger.length).toBe(expected.ledger);
    expect(camera).toEqual(expected.camera);
    const buildings = [...game.world.buildings.values()].map((b) => ({ id: b.id, defId: b.defId, x: b.x, z: b.z, rot: b.rot, level: b.level }));
    expect(buildings).toEqual(expected.buildings);
    let roads = 0;
    for (const r of game.world.road) roads += r;
    expect(roads).toBe(expected.roadTiles);
    expect(game.world.regions.filter((r) => r.unlocked).map((r) => r.id)).toEqual(expected.unlocked);
    // Aşama 2 alanları güvenli varsayılanlarla
    expect(game.sim.time.minutes).toBe(0);
    expect(game.sim.city.households.size).toBe(0);
    expect(game.sim.city.taxes).toEqual({ residential: ECONOMY.defaultResidentialTax, commercial: ECONOMY.defaultCommercialTax });
    expect(game.world.power.every((v) => v === 0)).toBe(true);
    // Açılan eski şehir hemen simüle edilebilir.
    game.sim.advanceDays(3);
    expect(game.sim.totals.population).toBeGreaterThanOrEqual(0);
    expect(game.world.buildings.size).toBe(expected.buildings.length);
  });

  it("zaman, nüfus, hane, vergi, depo, rapor ve şebekeler kaydedilir; yüklenen oyun aynı biçimde devam eder", () => {
    const a = town();
    a.setTaxes({ residential: 0.14, commercial: 0.08 });
    a.sim.setSpeed(2);
    a.sim.advanceDays(36);
    expect(a.sim.totals.population).toBeGreaterThan(0);
    expect(a.sim.city.reports.length).toBe(1);
    const save = serializeGame(a, { x: 1, z: 2, viewSize: 30, azimuth: 0.5 });
    expect(save.version).toBe(SAVE_VERSION);
    // IndexedDB yolu (yapılandırılmış kopya) ve dosya yolu (JSON) ayrı ayrı denenir.
    const fromDb = deserializeGame(structuredClone(save)).game;
    const fromFile = deserializeGame(importSave(exportSave(save))).game;
    for (const b of [fromDb, fromFile]) {
      expect(state(b)).toEqual(state(a));
      expect(b.sim.city.taxes).toEqual({ residential: 0.14, commercial: 0.08 });
      expect(b.sim.time.speed).toBe(2);
      expect(Array.from(b.world.power)).toEqual(Array.from(a.world.power));
      expect(Array.from(b.world.pipes)).toEqual(Array.from(a.world.pipes));
      expect(b.sim.city.samples).toEqual(a.sim.city.samples);
      expect(b.economy.ledger).toEqual(a.economy.ledger);
    }
    // Kayıttan devam eden oyun, hiç kaydedilmemiş oyunla birebir aynı ilerler.
    a.sim.advanceDays(20);
    fromFile.sim.advanceDays(20);
    expect(state(fromFile)).toEqual(state(a));
    fromFile.sim.refresh();
    a.sim.refresh();
    expect(fromFile.sim.totals).toEqual(a.sim.totals);
  });

  it("bozuk simülasyon bölümü oyunu çökertmez: geçersiz haneler atlanır", () => {
    const a = town();
    a.sim.advanceDays(3);
    const save = structuredClone(serializeGame(a, null)) as unknown as Record<string, unknown>;
    const sim = save.sim as Record<string, unknown>;
    sim.minutes = "dün";
    sim.speed = 9;
    sim.households = [[1, 2], "x", [999, 0, 12345, 3, 1, 0, 0, 2, 0, 50, 0, 0], ...(sim.households as unknown[]).slice(0, 3)];
    sim.taxes = { residential: 7 };
    const { game } = deserializeGame(save);
    expect(game.sim.time.minutes).toBe(0);
    expect(game.sim.time.speed).toBe(1);
    expect(game.sim.city.households.size).toBe(3); // var olmayan konuttaki hane atıldı
    expect(game.sim.city.taxes.residential).toBe(ECONOMY.taxMax);
    game.sim.advanceDays(1);
    expect(game.sim.totals.population).toBeLessThanOrEqual(game.sim.totals.capacity);
  });

  it("sürüm 1 dışa aktarma dosyası (hat/boru katmanı yok) içe aktarılabilir; daha yeni sürüm reddedilir", () => {
    const parsed = JSON.parse(v1Text);
    expect(parsed.world.power).toBeUndefined();
    expect(() => importSave(v1Text)).not.toThrow();
    const future = { ...parsed, version: SAVE_VERSION + 1 };
    expect(() => deserializeGame(importSave(JSON.stringify(future)))).toThrow(SaveError);
    const broken = { ...parsed, world: { ...parsed.world, power: { type: "Uint8Array", data: "AAAA" } } };
    expect(() => deserializeGame(importSave(JSON.stringify(broken)))).toThrow(/elektrik hattı/);
  });
});

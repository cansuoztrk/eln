import { describe, expect, it } from "vitest";
import { BUILDINGS, maxLevel } from "../src/game/catalog/buildings";
import { buildModel, MODELS } from "../src/engine/buildings/models";
import type { Rotation } from "../src/game/core/math";
import { World } from "../src/game/world/world";

/**
 * Oyunun bütün yapı görselleri kodla üretilir: katalogdaki her yapının bir model fonksiyonu
 * vardır ve her seviyede, her yönde boş olmayan bir geometri kurar (hazır model dosyası yok).
 */
describe("yapı modelleri", () => {
  it("katalog ile model listesi birebir eşleşir", () => {
    expect(Object.keys(MODELS).sort()).toEqual(BUILDINGS.map((b) => b.id).sort());
  });

  it("her yapı her seviyede ve her yönde geometri üretir", () => {
    const world = new World(48, 48, 3);
    world.heights.fill(1);
    for (const def of BUILDINGS) {
      for (let level = 1; level <= maxLevel(def); level++) {
        for (const rot of [0, 1, 2, 3] as Rotation[]) {
          const m = buildModel(def, { x: 10, z: 10, rot, level, seed: 1234 + level, baseHeight: 1 }, world);
          const label = `${def.id} seviye ${level} yön ${rot}`;
          expect(m.positions.length, label).toBeGreaterThan(0);
          expect(m.positions.length % 9, label).toBe(0); // üçgen listesi
          expect(m.normals.length, label).toBe(m.positions.length);
          expect(m.positions.every(Number.isFinite), label).toBe(true);
        }
      }
    }
  });

  it("aynı tohum aynı modeli, başka tohum başka ayrıntıyı üretebilir", () => {
    const world = new World(32, 32, 3);
    world.heights.fill(1);
    const house = BUILDINGS.find((b) => b.id === "house")!;
    const a = buildModel(house, { x: 4, z: 4, rot: 0, level: 1, seed: 99, baseHeight: 1 }, world);
    const b = buildModel(house, { x: 4, z: 4, rot: 0, level: 1, seed: 99, baseHeight: 1 }, world);
    expect(b.positions).toEqual(a.positions);
    expect(b.colors).toEqual(a.colors);
  });
});

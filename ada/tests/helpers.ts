import { Economy } from "../src/game/economy/economy";
import { Game } from "../src/game/game";
import type { Rotation } from "../src/game/core/math";
import { Terrain } from "../src/game/world/terrain";
import { World, type Building } from "../src/game/world/world";

/**
 * Testler için düz, tek adalı küçük bir dünya: bütün kareler kuru çimen, tek bölge açık.
 * Üretilmiş haritaların rastlantısallığı olmadan simülasyon kuralları denetlenebilir.
 */
export function flatGame(opts: { size?: number; money?: number; unlimited?: boolean; seed?: number; regions?: number } = {}): Game {
  const size = opts.size ?? 48;
  const world = new World(size, size, opts.seed ?? 7);
  world.heights.fill(1);
  world.terrain.fill(Terrain.Grass);
  const regions = opts.regions ?? 1;
  world.regions = [];
  for (let r = 0; r < regions; r++) {
    world.regions.push({ id: r, name: `Ada ${r + 1}`, biome: 0 as World["regions"][number]["biome"], unlocked: true, unlockCost: 0, cx: size / 2, cz: size / 2, isStart: r === 0 });
  }
  // Birden çok bölge: harita dikey şeritlere bölünür (x ekseni).
  if (regions > 1) {
    for (let z = 0; z < size; z++) for (let x = 0; x < size; x++) world.region[z * size + x] = Math.min(regions - 1, Math.floor((x / size) * regions));
  }
  const economy = new Economy(opts.money ?? 5_000_000, opts.unlimited ?? false);
  return new Game(world, economy, {
    id: "test",
    name: "Test",
    seed: opts.seed ?? 7,
    size: "small",
    difficulty: "balanced",
    createdAt: 0,
    playTimeSec: 0,
  });
}

export function place(game: Game, defId: string, x: number, z: number, rot: Rotation = 0): Building {
  const r = game.placeBuilding(defId, x, z, rot);
  if (!r.ok || !r.building) throw new Error(`${defId} @ ${x},${z}: ${r.message}`);
  return r.building;
}

/** Elektrik hattı ya da su borusu (L biçimli güzergâh). */
export function line(game: Game, kind: "power" | "water", ax: number, az: number, bx: number, bz: number): void {
  const r = game.buildNetwork(kind, ax, az, bx, bz);
  if (!r.ok) throw new Error(`${kind} ${ax},${az} → ${bx},${bz}: ${r.message}`);
}

export function people(game: Game, building: Building): number {
  return game.sim.city.sims.get(building.id)?.occupants ?? 0;
}

import { Terrain } from "./terrain";
import type { World } from "./world";

export interface RegionStats {
  landTiles: number;
  buildableTiles: number;
  forestTiles: number;
  trees: number;
  beachTiles: number;
  rockTiles: number;
  highest: number;
  buildings: number;
  roadTiles: number;
}

/** Bir bölgenin gerçek arazi verisinden hesaplanan özeti (bilgi panelleri için). */
export function regionStats(world: World, regionId: number): RegionStats {
  const s: RegionStats = {
    landTiles: 0,
    buildableTiles: 0,
    forestTiles: 0,
    trees: 0,
    beachTiles: 0,
    rockTiles: 0,
    highest: 0,
    buildings: 0,
    roadTiles: 0,
  };
  const counted = new Set<number>();
  for (let z = 0; z < world.height; z++) {
    for (let x = 0; x < world.width; x++) {
      const i = world.idx(x, z);
      if (world.region[i] !== regionId) continue;
      const avg = world.tileAvg(x, z);
      if (avg < 0) continue;
      s.landTiles++;
      if (world.tileMin(x, z) >= 0.2 && world.tileSlope(x, z) <= 0.6 && !world.occupant[i] && !world.road[i]) s.buildableTiles++;
      if (world.treeCount[i]) {
        s.forestTiles++;
        s.trees += world.treeCount[i];
      }
      const t = world.terrain[i];
      if (t === Terrain.Sand) s.beachTiles++;
      if (t === Terrain.Rock) s.rockTiles++;
      s.highest = Math.max(s.highest, world.tileMax(x, z));
      if (world.road[i]) s.roadTiles++;
      const occ = world.occupant[i];
      if (occ && !counted.has(occ)) {
        counted.add(occ);
        s.buildings++;
      }
    }
  }
  return s;
}

/** Yükseklik birimi → metre (yalnızca gösterim). 1 birim ≈ 10 m. */
export function toMeters(h: number): number {
  return Math.round(h * 10);
}

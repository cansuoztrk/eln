import { getBuildingDef } from "../src/game/catalog/buildings";
import type { Game } from "../src/game/game";
import type { Building } from "../src/game/world/world";
import { flatGame } from "./helpers";

/**
 * Ölçüm ve belirlenimcilik testlerinin ortak kenti. Düz bir haritaya yol ızgarası, apartman,
 * ofis, hizmet ve altyapıdan oluşan bir kent kurulur.
 *
 * Kent düzeni: dört satırlık şeritler (üç satır yapı + bir satır yol); yapıların ön cephesi
 * yola bakar. Her 24 karede bir dikey yol şeritleri birbirine bağlar. Elektrik hattı ve su
 * borusu yolların üstünden/altından geçer. `stops: true` ile her dikey yolun hemen doğusunda,
 * her şeridin yola bakan satırına bir otobüs durağı konur (durak yoksa yerleşim Aşama 3
 * ölçümleriyle birebir aynıdır).
 */
const BAND = 4;
const AVENUE_EVERY = 24;

export interface BenchCity {
  g: Game;
  placed: number;
  roadRows: number[];
  avenues: number[];
  /** Şerit (yol satırı) başına duraklar, batıdan doğuya. */
  stops: Building[][];
}

/** Elektriği, suyu ve temel hizmetleri yeten, yol ızgarasına bağlı bir kent. */
export function roadCity(size: number, apartments: number, opts: { stops?: boolean } = {}): BenchCity {
  const g = flatGame({ size, money: 1e12, unlimited: true });
  const list: string[] = [];
  const offices = Math.round(apartments / 5);
  const demandKw = apartments * 60 + offices * 140 + 2000;
  const water = apartments * 14 + offices * 12 + 500;
  for (let i = 0; i < Math.ceil(demandKw / 8000) + 1; i++) list.push("solar_farm");
  for (let i = 0; i < Math.ceil(water / 6000) + 1; i++) list.push("water_treatment");
  for (let i = 0; i < Math.ceil(apartments / 150); i++) list.push("hospital", "primary_school", "high_school", "police", "fire_station", "park");
  for (let i = 0; i < apartments; i++) {
    list.push("apartment");
    if (i % 5 === 0) list.push("office");
  }
  const x0 = 2;
  const x1 = size - 3;
  const avenues: number[] = [];
  for (let x = x0; x <= x1; x += AVENUE_EVERY) avenues.push(x);
  if (avenues[avenues.length - 1] !== x1) avenues.push(x1);
  const roadRows: number[] = [];
  const stops: Building[][] = [];
  const stopSpots: { row: number; x: number; z: number }[] = [];
  let placed = 0;
  let next = 0;
  for (let roadZ = 2 + BAND - 1; roadZ <= size - 3 && next < list.length; roadZ += BAND) {
    roadRows.push(roadZ);
    stops.push([]);
    let x = x0 + 1;
    while (next < list.length) {
      // Durak yeri ayrılır; durak, önündeki yol çizildikten sonra konur (yol kenarı kuralı).
      if (opts.stops && avenues.includes(x - 1) && x < x1) {
        stopSpots.push({ row: stops.length - 1, x, z: roadZ - 1 });
        x += 1;
        continue;
      }
      const [w, d] = getBuildingDef(list[next]).size;
      const hit = avenues.find((v) => v >= x && v < x + w);
      if (hit !== undefined) {
        x = hit + 1;
        continue;
      }
      if (x + w - 1 >= x1) break;
      if (g.placeBuilding(list[next], x, roadZ - d, 0).ok) placed++;
      x += w;
      next++;
    }
  }
  const first = roadRows[0];
  const last = roadRows[roadRows.length - 1];
  for (const z of roadRows) {
    g.buildRoad(x0, z, x1, z);
    g.buildNetwork("power", x0, z, x1, z);
    g.buildNetwork("water", x0, z, x1, z);
  }
  for (const x of avenues) {
    g.buildRoad(x, first, x, last);
    g.buildNetwork("power", x, first, x, last);
    g.buildNetwork("water", x, first, x, last);
  }
  for (const spot of stopSpots) {
    const r = g.placeBuilding("bus_stop", spot.x, spot.z, 0);
    if (r.ok && r.building) stops[spot.row].push(r.building);
  }
  return { g, placed, roadRows, avenues, stops };
}

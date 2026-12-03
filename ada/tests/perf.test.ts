import { describe, expect, it } from "vitest";
import { getBuildingDef } from "../src/game/catalog/buildings";
import type { Game } from "../src/game/game";
import { flatGame } from "./helpers";

/**
 * Saatlik simülasyon adımının süresi. İsteğe bağlı ölçümdür (`npm run bench`); normal test
 * koşusunda atlanır, çünkü süre makineye bağlıdır. Düz bir haritaya yol ızgarası, apartman,
 * ofis, hizmet ve altyapıdan oluşan bir kent kurulur, kent dolana kadar ilerletilir, sonra
 * 48 saatlik adımın ortanca ve en kötü süresi yazdırılır.
 *
 * Kent düzeni: dört satırlık şeritler (üç satır yapı + bir satır yol); yapıların ön cephesi
 * yola bakar. Her 24 karede bir dikey yol şeritleri birbirine bağlar. Elektrik hattı ve su
 * borusu yolların üstünden/altından geçer.
 */
const enabled = import.meta.env.MODE === "bench";

const BAND = 4;
const AVENUE_EVERY = 24;

export interface BenchCity {
  g: Game;
  placed: number;
  roadRows: number[];
  avenues: number[];
}

/** Elektriği, suyu ve temel hizmetleri yeten, yol ızgarasına bağlı bir kent. */
export function roadCity(size: number, apartments: number): BenchCity {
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
  let placed = 0;
  let next = 0;
  for (let roadZ = 2 + BAND - 1; roadZ <= size - 3 && next < list.length; roadZ += BAND) {
    roadRows.push(roadZ);
    let x = x0 + 1;
    while (next < list.length) {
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
  return { g, placed, roadRows, avenues };
}

const SIZES: readonly [label: string, size: number, apartments: number][] = [
  ["orta kent", 96, 150],
  ["büyük kent", 160, 600],
  ["çok büyük kent", 256, 1500],
];

describe.skipIf(!enabled)("saatlik simülasyon adımı (ölçüm)", () => {
  for (const [label, size, apartments] of SIZES) {
    it(
      label,
      () => {
        const t0 = performance.now();
        const { g, placed } = roadCity(size, apartments);
        const built = performance.now() - t0;
        g.sim.refresh();
        g.sim.advanceDays(20); // kent dolar
        const times: number[] = [];
        for (let i = 0; i < 48; i++) {
          const a = performance.now();
          g.sim.advanceHours(1);
          times.push(performance.now() - a);
        }
        times.sort((a, b) => a - b);
        const t = g.sim.totals;
        expect(t.population).toBeGreaterThan(0);
        console.log(
          `${label}: ${placed} yapı (kurulum ${built.toFixed(0)} ms), ${t.population} kişi, ${t.households} hane, ${t.employed}/${t.jobs} iş · ` +
            `saatlik adım ortanca ${times[24].toFixed(2)} ms, en kötü ${times[47].toFixed(2)} ms`,
        );
      },
      600_000,
    );
  }
});

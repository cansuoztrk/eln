import { describe, expect, it } from "vitest";
import { getBuildingDef } from "../src/game/catalog/buildings";
import type { Game } from "../src/game/game";
import { flatGame } from "./helpers";

/**
 * Saatlik simülasyon adımının süresi. İsteğe bağlı ölçümdür (`npm run bench`); normal test
 * koşusunda atlanır, çünkü süre makineye bağlıdır. Düz bir haritaya apartman, ofis, hizmet
 * ve altyapıdan oluşan bir kent kurulur, kent dolana kadar ilerletilir, sonra 48 saatlik
 * adımın ortanca ve en kötü süresi yazdırılır.
 */
const enabled = import.meta.env.MODE === "bench";

/** Yapıları soldan sağa, satır satır yan yana dizer. */
function pack(g: Game, list: readonly string[], x0: number, z0: number, width: number): number {
  let x = x0;
  let z = z0;
  let rowD = 0;
  let placed = 0;
  for (const id of list) {
    const [w, d] = getBuildingDef(id).size;
    if (x + w > x0 + width) {
      x = x0;
      z += rowD;
      rowD = 0;
    }
    if (g.placeBuilding(id, x, z, 0).ok) placed++;
    x += w;
    rowD = Math.max(rowD, d);
  }
  return placed;
}

/** Elektriği, suyu ve temel hizmetleri yeten bir kent (yapılar bitişik: şebeke yapıdan yapıya geçer). */
function city(size: number, apartments: number): { g: Game; placed: number } {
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
  return { g, placed: pack(g, list, 2, 2, size - 4) };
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
        const { g, placed } = city(size, apartments);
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
          `${label}: ${placed} yapı, ${t.population} kişi, ${t.households} hane, ${t.employed}/${t.jobs} iş · ` +
            `saatlik adım ortanca ${times[24].toFixed(2)} ms, en kötü ${times[47].toFixed(2)} ms`,
        );
      },
      600_000,
    );
  }
});

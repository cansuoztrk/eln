import type { Rotation } from "../game/core/math";
import type { Game } from "../game/game";

/**
 * Ana menünün arkasındaki manzara: sabit tohumla üretilmiş bir takımada ve başlangıç
 * adasında oyunun kendi kurallarıyla kurulmuş küçük bir kasaba. Hiçbir şey kaydedilmez.
 */
export function decorateMenuWorld(game: Game): void {
  const w = game.world;
  for (const r of w.regions) r.unlocked = true;
  const start = w.regions.find((r) => r.isStart) ?? w.regions[0];
  if (!start) return;
  const cx = Math.round(start.cx);
  const cz = Math.round(start.cz);

  // İki ana yol: kasabanın omurgası.
  for (const [ax, az, bx, bz] of [
    [cx - 11, cz, cx + 11, cz],
    [cx, cz - 9, cx, cz + 9],
    [cx - 7, cz - 5, cx + 7, cz - 5],
  ] as const) {
    const steps = Math.max(Math.abs(bx - ax), Math.abs(bz - az));
    for (let i = 0; i < steps; i++) {
      const x0 = ax + Math.sign(bx - ax) * i;
      const z0 = az + Math.sign(bz - az) * i;
      game.buildRoad(x0, z0, x0 + Math.sign(bx - ax), z0 + Math.sign(bz - az));
    }
  }

  const wanted = [
    "town_hall",
    "plaza",
    "apartment",
    "house",
    "house",
    "cafe",
    "shop",
    "office",
    "house",
    "villa",
    "park",
    "restaurant",
    "primary_school",
    "apartment",
    "house",
    "library",
    "wind_turbine",
    "wind_turbine",
    "beach",
    "ferry_terminal",
  ];
  for (const defId of wanted) {
    let done = false;
    for (let r = 1; r < 22 && !done; r++) {
      const n = Math.max(8, r * 8);
      for (let a = 0; a < n && !done; a++) {
        const ang = (a / n) * Math.PI * 2;
        const x = Math.round(cx + Math.cos(ang) * r);
        const z = Math.round(cz + Math.sin(ang) * r);
        for (let rot = 0; rot < 4 && !done; rot++) {
          const check = game.checkBuilding(defId, x, z, rot as Rotation);
          const needsRoad = defId !== "wind_turbine" && defId !== "beach" && defId !== "ferry_terminal";
          if (!check.ok || (needsRoad && !check.roadAccess)) continue;
          done = game.placeBuilding(defId, x, z, rot as Rotation).ok;
        }
      }
    }
  }
}

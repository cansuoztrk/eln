import { describe, expect, it } from "vitest";
import { Rng } from "../src/game/core/rng";
import { sortByKeyThenId } from "../src/game/core/sort";

/** Başvuru: nesne dizisi ve karşılaştırma işleviyle sıralama (erişim listelerinin önceki yolu). */
function reference(keys: number[], ids: number[]): { keys: number[]; ids: number[] } {
  const rows = keys.map((k, i) => [ids[i], k] as const).sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  return { keys: rows.map((r) => r[1]), ids: rows.map((r) => r[0]) };
}

describe("süre ve kimliğe göre sıralama", () => {
  it("her boyda başvuru sıralamasıyla aynı sırayı verir (eşit süreler kimliğe göre)", () => {
    const rng = new Rng(7);
    for (const n of [0, 1, 2, 15, 16, 17, 31, 33, 100, 257, 1000, 4099]) {
      // Kimlikler tekil ve karışık; sürelerin bir kısmı bilerek eşit (çeyrek dakika adımları).
      const ids = Array.from({ length: n }, (_, i) => i * 3 + 1);
      for (let i = n - 1; i > 0; i--) {
        const j = rng.int(0, i);
        [ids[i], ids[j]] = [ids[j], ids[i]];
      }
      const keys = ids.map(() => (rng.chance(0.5) ? rng.int(0, 40) / 4 : rng.float() * 10));
      const want = reference(keys, ids);
      const k = Float64Array.from(keys);
      const d = Int32Array.from(ids);
      sortByKeyThenId(k, d, n, new Float64Array(n), new Int32Array(n));
      expect([...k], `n=${n}`).toEqual(want.keys);
      expect([...d], `n=${n}`).toEqual(want.ids);
    }
  });

  it("yalnızca ilk n öğeye dokunur", () => {
    const k = Float64Array.from([3, 1, 2, 0, -1]);
    const d = Int32Array.from([30, 10, 20, 99, 98]);
    sortByKeyThenId(k, d, 3, new Float64Array(5), new Int32Array(5));
    expect([...k]).toEqual([1, 2, 3, 0, -1]);
    expect([...d]).toEqual([10, 20, 30, 99, 98]);
  });
});

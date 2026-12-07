import { describe, expect, it } from "vitest";
import { Timings } from "../src/game/core/timings";
import { roadCity } from "./cities";

/**
 * Saatlik simülasyon adımının süresi. İsteğe bağlı ölçümdür (`npm run bench`); normal test
 * koşusunda atlanır, çünkü süre makineye bağlıdır. Düz bir haritaya yol ızgarası, apartman,
 * ofis, hizmet ve altyapıdan oluşan bir kent kurulur, kent dolana kadar ilerletilir, sonra
 * 48 saatlik adımın ortanca ve en kötü süresi yazdırılır. Gün sonunu içeren adım (trafik
 * ataması, hat geliri, tıkanıklık çarpanları) ayrıca yazılır; "olağan saat" onun dışındakilerdir.
 *
 * Kent düzeni: dört satırlık şeritler (üç satır yapı + bir satır yol); yapıların ön cephesi
 * yola bakar. Her 24 karede bir dikey yol şeritleri birbirine bağlar. Elektrik hattı ve su
 * borusu yolların üstünden/altından geçer.
 */
const enabled = import.meta.env.MODE === "bench";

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
        const timings = new Timings();
        g.sim.timings = timings;
        const times: number[] = [];
        const hours: number[] = [];
        const dayEnds: number[] = [];
        for (let i = 0; i < 48; i++) {
          const day = Math.floor(g.sim.time.minutes / 1440);
          const a = performance.now();
          g.sim.advanceHours(1);
          const ms = performance.now() - a;
          times.push(ms);
          if (Math.floor(g.sim.time.minutes / 1440) !== day) dayEnds.push(ms);
          else hours.push(ms);
        }
        const sorted = (v: number[]) => [...v].sort((a, b) => a - b);
        const all = sorted(times);
        const usual = sorted(hours);
        const t = g.sim.totals;
        const o = g.sim.traffic.overview(8);
        expect(t.population).toBeGreaterThan(0);
        expect(dayEnds.length).toBe(2);
        console.log(
          `${label}: ${placed} yapı (kurulum ${built.toFixed(0)} ms), ${t.population} kişi, ${t.households} hane, ${t.employed}/${t.jobs} iş, ` +
            `${Math.round(o.trips)} günlük yolculuk · saatlik adım ortanca ${all[24].toFixed(2)} ms, en kötü ${all[47].toFixed(2)} ms · ` +
            `olağan saat ortanca ${usual[Math.floor(usual.length / 2)].toFixed(2)} ms, en kötü ${usual[usual.length - 1].toFixed(2)} ms · ` +
            `gün sonu ${dayEnds.map((v) => v.toFixed(1)).join(" / ")} ms`,
        );
        // Bölüm bölüm döküm (48 saatlik pencere): saat başı bölümleri saat başına, gün sonu bölümleri gün başına ortalama.
        const rows = [...timings.total.keys()].map((k) => {
          const per = k.startsWith("saat:") ? 48 : k.startsWith("gün sonu") || k.startsWith("tıkanıklık") ? dayEnds.length : 1;
          return `  ${k}: ${((timings.total.get(k) ?? 0) / per).toFixed(2)} ms/${per === 48 ? "saat" : per === 1 ? "48 saat" : "gün"} (${timings.count.get(k)} kez)`;
        });
        console.log(`${label} döküm:\n${rows.join("\n")}`);
        g.sim.timings = null;
      },
      600_000,
    );
  }
});

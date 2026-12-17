import { describe, expect, it } from "vitest";
import type { LineModeId } from "../src/game/catalog/transport";
import { Timings } from "../src/game/core/timings";
import type { Game } from "../src/game/game";
import { computeInfoLayer, type InfoLayerId } from "../src/game/sim/overlays";
import { addTransit, roadCity } from "./cities";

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
 *
 * İkinci öbek (Aşama 4) aynı kentleri raylı ve hava ulaşımıyla ölçer (`addTransit`: tramvay, metro,
 * otobüs, banliyö, hızlı tren, havalimanı ve uçuş hatları); ayrıca ulaşım katmanlarının üretim
 * süresini (yedi koşunun ortancası) yazar.
 */
const enabled = import.meta.env.MODE === "bench";

const SIZES: readonly [label: string, size: number, apartments: number][] = [
  ["orta kent", 96, 150],
  ["büyük kent", 160, 600],
  ["çok büyük kent", 256, 1500],
];

const sorted = (v: number[]) => [...v].sort((a, b) => a - b);
const median = (v: number[]) => sorted(v)[Math.floor(v.length / 2)];

/** Kent dolduktan sonra 48 saatlik adımı ölçer, özet ve bölüm dökümünü yazar. */
function measure(label: string, g: Game, placed: number, built: number): void {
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
}

describe.skipIf(!enabled)("saatlik simülasyon adımı (ölçüm)", () => {
  for (const [label, size, apartments] of SIZES) {
    it(
      label,
      () => {
        const t0 = performance.now();
        const { g, placed } = roadCity(size, apartments);
        measure(label, g, placed, performance.now() - t0);
      },
      600_000,
    );
  }
});

const LAYERS: readonly InfoLayerId[] = ["busLines", "tramLines", "metroLines", "underground", "railLines", "hsrLines", "airRoutes", "passengers", "hubs", "traffic"];

describe.skipIf(!enabled)("raylı ve hava ulaşımlı kent (ölçüm)", () => {
  for (const [label, size, apartments] of SIZES) {
    it(
      `${label}, raylı ve hava ulaşımıyla`,
      () => {
        const t0 = performance.now();
        const city = roadCity(size, apartments, { stops: true });
        const transit = addTransit(city);
        const g = city.g;
        const name = `${label} + raylı/hava`;
        measure(name, g, city.placed + transit.buildings.length, performance.now() - t0);
        // Hatlar: her biri sorunsuz ve uyarısız çalışıyor; dünkü taşınan yolcu türe göre.
        const modes = new Map<LineModeId, { lines: number; stops: number; vehicles: number; carried: number }>();
        for (const l of transit.lines) {
          const plan = g.sim.transit.planOf(l.id)!;
          expect(plan.ok, `${l.mode} #${l.id}: ${plan.problems.join("; ")}`).toBe(true);
          expect(plan.warnings, `${l.mode} #${l.id}`).toEqual([]);
          const m = modes.get(l.mode) ?? { lines: 0, stops: 0, vehicles: 0, carried: 0 };
          m.lines++;
          m.stops += l.stops;
          m.vehicles += l.mode === "bus" ? plan.vehicles : l.vehicles;
          m.carried += g.sim.transit.lastDay.get(l.id)?.carried ?? 0;
          modes.set(l.mode, m);
        }
        const summary = [...modes].map(([mode, m]) => `${mode} ${m.lines} hat/${m.stops} durak/${m.vehicles} araç/${Math.round(m.carried)} yolcu`).join(" · ");
        console.log(`${name} hatlar (dünkü taşınan): ${summary}`);
        for (const mode of ["tram", "metro", "rail", "highSpeedRail", "air"] as const) expect(modes.get(mode)!.carried, mode).toBeGreaterThan(0);
        // Katman üretimi: ısınma + yedi koşunun ortancası.
        const layer = LAYERS.map((id) => {
          computeInfoLayer(g.sim, id, "fire");
          const runs: number[] = [];
          for (let k = 0; k < 7; k++) {
            const a = performance.now();
            computeInfoLayer(g.sim, id, "fire");
            runs.push(performance.now() - a);
          }
          return `${id} ${median(runs).toFixed(2)}`;
        });
        console.log(`${name} katmanlar (ortanca ms): ${layer.join(" · ")}`);
      },
      900_000,
    );
  }
});

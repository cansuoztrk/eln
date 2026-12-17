import { describe, expect, it } from "vitest";
import type { Game } from "../src/game/game";
import { addTransit, roadCity } from "./cities";
import expected from "./fixtures/determinism.json";
import { fingerprint, type Fingerprint } from "./fingerprint";
import { ferryStrait } from "./helpers";

/**
 * Öncesi/sonrası karşılaştırması: aynı tohum, dünya, başlangıç durumu ve adım sayısıyla nüfus,
 * bütçe, hane–iş eşleşmeleri, trafik hacimleri, hat yükleri ve kayıt verisi bit düzeyinde
 * `fixtures/determinism.json`'daki değerlerle aynı çıkmalı.
 *
 * Fixture ilk kez Aşama 3 sonunun kodundan, performans iyileştirmelerinden önce üretildi
 * (2026-12-07). 2026-12-08'de (Aşama 4.7) bilerek yeniden üretildi: yolcular artık üç tercih
 * profiline ayrılıyor ve bu, ulaşım biçimi ile güzergâh seçimini değiştiriyor (nüfus, iş ve
 * mutluluk aynı kaldı; değişen trafik, hat yükleri, ücret geliri ve kayıt). Bir iyileştirme bu
 * testi bozuyorsa sonucu değiştiriyor demektir: iyileştirme düzeltilir, fixture değil. Fixture
 * yalnızca simülasyon kuralları bilerek değiştirildiğinde yeniden üretilir
 * (`npx vitest run tests/determinism.test.ts --mode fingerprint` yeni değerleri yazdırır) ve
 * nedeni CHANGELOG'a yazılır.
 */
const printOnly = import.meta.env.MODE === "fingerprint";

type Scenario = { name: string; build: () => Game; checkpoints: number[] };

const SCENARIOS: Scenario[] = [
  {
    name: "otobüslü kent",
    build: () => {
      const { g, stops } = roadCity(96, 150, { stops: true });
      const rows = stops.filter((r) => r.length >= 2);
      // Şerit boyunca giden üç hat ve şeritleri ilk dikey yoldan birbirine bağlayan bir hat.
      for (const k of [0, 2, 4]) {
        if (!rows[k]) continue;
        const r = g.createLine({ mode: "bus", stops: rows[k].map((b) => b.id), loop: false, headway: 10 });
        if (!r.ok) throw new Error(r.message);
      }
      const cross = g.createLine({ mode: "bus", stops: rows.slice(0, 6).map((r) => r[0].id), loop: false, headway: 15 });
      if (!cross.ok) throw new Error(cross.message);
      return g;
    },
    checkpoints: [1, 3],
  },
  {
    name: "feribot boğazı",
    build: () => {
      const { g, west, east } = ferryStrait();
      const r = g.createLine({ mode: "ferry", stops: [west.id, east.id], loop: false, headway: 20 });
      if (!r.ok) throw new Error(r.message);
      return g;
    },
    checkpoints: [1, 2],
  },
  {
    // Aşama 4.9: tramvay, metro, otobüs, banliyö, hızlı tren ve uçuş hatları bir arada (`addTransit`).
    name: "raylı ve hava ulaşımlı kent",
    build: () => {
      const city = roadCity(96, 150, { stops: true });
      addTransit(city);
      return city.g;
    },
    checkpoints: [1, 3],
  },
];

function run(s: Scenario): Fingerprint[] {
  const g = s.build();
  g.sim.refresh();
  const out: Fingerprint[] = [];
  let day = 0;
  for (const c of s.checkpoints) {
    g.sim.advanceDays(c - day);
    day = c;
    out.push(fingerprint(g));
  }
  return out;
}

describe("belirlenimcilik: iyileştirmeler sonucu değiştirmez", () => {
  for (const s of SCENARIOS) {
    it(
      s.name,
      () => {
        const got = run(s);
        if (printOnly) {
          console.log(JSON.stringify({ [s.name]: got }, null, 2));
          return;
        }
        const want = (expected as Record<string, Fingerprint[]>)[s.name];
        expect(want, "fixture'da bu senaryo yok").toBeDefined();
        expect(got).toEqual(want);
        // Aynı koşu iki kez yapılınca da aynı (önbellekler sonucu değiştirmez).
        expect(run(s)).toEqual(got);
      },
      120_000,
    );
  }
});

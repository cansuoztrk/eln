import { describe, expect, it } from "vitest";
import { ECONOMY } from "../src/game/sim/balance";
import { accountExpense, accountIncome } from "../src/game/sim/state";
import { flatGame, place, road } from "./helpers";

/** Küçük kasaba; işe yol üzerinden gidildiği için önünden bir yol geçer (Aşama 3). */
function town(money = 20_000_000, unlimited = false) {
  const g = flatGame({ money, unlimited });
  place(g, "wind_turbine", 2, 1);
  place(g, "water_pump", 2, 2);
  const homes = [place(g, "apartment", 4, 2), place(g, "apartment", 6, 2)];
  const shop = place(g, "shop", 8, 2);
  road(g, 1, 4, 10, 4);
  road(g, 1, 1, 1, 3);
  road(g, 8, 3, 8, 3);
  return { g, homes, shop };
}

describe("ekonomi", () => {
  it("nüfus yoksa konut vergisi yoktur; giderler ay sonunda işlenir", () => {
    const g = flatGame({ money: 1_000_000 });
    place(g, "wind_turbine", 2, 2);
    place(g, "house", 10, 10); // bağlı değil: kimse taşınmaz
    const before = g.economy.money;
    g.sim.advanceToNextMonth();
    expect(g.sim.totals.population).toBe(0);
    const report = g.sim.city.reports.at(-1)!;
    expect(report.account.residentialTax).toBe(0);
    expect(report.account.commercialTax).toBe(0);
    expect(report.income).toBe(0);
    expect(report.expense).toBe(400 + 120); // türbin + ev bakımı
    expect(g.economy.money).toBe(before - report.expense);
    expect(g.economy.ledger.some((t) => t.label.startsWith("Konut vergisi"))).toBe(false);
  });

  it("ay sonu: kalem kalem deftere yazılır, rapor ve bütçe tutarlıdır", () => {
    const { g } = town();
    const months: number[] = [];
    g.events.on("monthEnded", (e) => months.push(e.report.month));
    let money = 0;
    g.events.on("budgetChanged", (e) => (money = e.money));
    g.sim.advanceDays(10);
    const mid = g.sim.monthEstimate();
    expect(accountIncome(mid.soFar)).toBeGreaterThan(0);
    expect(accountIncome(mid.projected)).toBeGreaterThan(accountIncome(mid.soFar));
    const before = g.economy.money;
    g.sim.advanceToNextMonth();
    expect(months).toEqual([0]);
    const r = g.sim.city.reports.at(-1)!;
    expect(r.income).toBe(accountIncome(r.account));
    expect(r.expense).toBe(accountExpense(r.account));
    expect(r.account.residentialTax).toBeGreaterThan(0);
    expect(r.account.commercialTax).toBeGreaterThan(0);
    expect(g.economy.money).toBe(before + r.net);
    expect(money).toBe(g.economy.money);
    expect(r.money).toBe(g.economy.money);
    const entries = g.economy.ledger.filter((t) => t.label.endsWith("Ocak 2026"));
    expect(entries.reduce((a, t) => a + t.amount, 0)).toBe(r.net);
    expect(entries.every((t) => t.gameTime === g.sim.time.minutes)).toBe(true);
    // Yeni ayın birikimi sıfırdan başlar.
    expect(accountIncome(g.sim.city.account) + accountExpense(g.sim.city.account)).toBe(0);
  });

  it("aynı durum her ay aynı tutarı üretir; rastgele para yoktur", () => {
    const a = town();
    const b = town();
    a.g.sim.advanceToNextMonth();
    b.g.sim.advanceToNextMonth();
    expect(a.g.sim.city.reports).toEqual(b.g.sim.city.reports);
  });

  it("vergi oranı sınırlı ve geliri değiştirir", () => {
    const low = town();
    const high = town();
    low.g.setTaxes({ residential: 0.05, commercial: 0.05 });
    high.g.setTaxes({ residential: 0.2, commercial: 0.2 });
    // Aynı nüfus: önce aynı şehirleri kur, sonra karşılaştır.
    low.g.sim.advanceDays(5);
    high.g.sim.advanceDays(5);
    const rl = low.g.sim.finance.rates();
    const rh = high.g.sim.finance.rates();
    const perPersonLow = rl.residentialTax / low.g.sim.totals.population;
    const perPersonHigh = rh.residentialTax / high.g.sim.totals.population;
    expect(perPersonHigh).toBeGreaterThan(perPersonLow * 2);
    expect(ECONOMY.taxMax).toBe(0.25);
  });

  it("bütçe eksiye düşebilir; inşaat parasız yapılamaz; hiçbir yapı silinmez", () => {
    const g = flatGame({ money: 40_000 });
    place(g, "wind_turbine", 2, 2);
    const warnings: boolean[] = [];
    g.events.on("budgetWarning", (e) => warnings.push(e.debt));
    for (let m = 0; m < 30 && g.economy.money >= 0; m++) g.sim.advanceToNextMonth();
    expect(g.economy.money).toBeLessThan(0);
    expect(warnings.length).toBeGreaterThan(0);
    expect(warnings.at(-1)).toBe(true);
    expect(g.world.buildings.size).toBe(1);
    const r = g.placeBuilding("house", 10, 10, 0);
    expect(r.ok).toBe(false);
    expect(r.message).toBe("Bütçe yetersiz.");
    // Aynı ay içinde ikinci uyarı yok.
    const n = warnings.length;
    g.sim.advanceDays(5);
    expect(warnings.length).toBe(n);
  });

  it("sınırsız bütçede kayıtlar tutulur ama para değişmez", () => {
    const { g } = town(0, true);
    g.sim.advanceToNextMonth();
    expect(g.economy.money).toBe(0);
    expect(g.sim.city.reports.length).toBe(1);
    expect(g.economy.ledger.some((t) => t.kind === "tax")).toBe(true);
  });
});

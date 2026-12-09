import { describe, expect, it } from "vitest";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { TRACK_BY_KEY, TRACK_FAMILIES, trackTypeDef, type TrackFamily } from "../src/game/catalog/rail";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, serializeGame } from "../src/game/save/serialize";
import { airportFees } from "../src/game/sim/AirSystem";
import { AIR, TRANSIT } from "../src/game/sim/balance";
import { buildingProfile } from "../src/game/sim/profile";
import { ACCOUNT_LABELS, emptyAccount, ENERGY_KEY, EXPENSE_KEYS, INCOME_KEYS, INFRA_KEY } from "../src/game/sim/state";
import { trackTileUpkeep } from "../src/game/rules/rail";
import { lineEnergyCost } from "../src/game/transport/lines";
import { airField, households, place, railCorridor } from "./helpers";

/**
 * Aşama 4.8a: ulaşım türü başına gelir ve gider. Raylı ve hava altyapısının bakımı ailesine göre ayrı
 * kalemdedir (ray kareleri + o kategorinin yapıları); çekiş elektriği hat türüne göre; havalimanı yolcu
 * geliri yalnızca uçağa binen yolcudan. Otobüs ve feribot durakları eski ortak kalemde kalır. Bölme
 * toplamı değiştirmez; eski kayıttaki ortak kalemler raporda durur.
 */

/** Ailenin ray karelerinin aylık bakımı (köprü ve geçit dahil). */
function trackUpkeepOf(g: Game, family: TrackFamily): number {
  const w = g.world;
  let v = 0;
  for (let i = 0; i < w.track.length; i++) {
    if (trackTypeDef(w.track[i])?.family === family) v += trackTileUpkeep(w, 0, i);
    if (trackTypeDef(w.tunnel[i])?.family === family) v += trackTileUpkeep(w, 1, i);
  }
  return v;
}

/** Kategorideki yapıların aylık bakımı. */
function buildingUpkeepOf(g: Game, category: string): number {
  let v = 0;
  for (const b of g.world.buildings.values()) {
    const def = getBuildingDef(b.defId);
    if (def.category === category) v += buildingProfile(def, b.level).monthlyMaintenance;
  }
  return v;
}

describe("ulaşım türü başına altyapı bakımı", () => {
  it("tramvay ve metro: ray kareleri ve yapıları kendi kaleminde; eski ortak ray kalemi işlenmez", () => {
    const { g } = railCorridor();
    const r = g.sim.finance.rates(30);
    const tram = trackUpkeepOf(g, "tram") + buildingUpkeepOf(g, "tram");
    const metro = trackUpkeepOf(g, "metro") + buildingUpkeepOf(g, "metro");
    expect(trackUpkeepOf(g, "tram")).toBeGreaterThan(0);
    expect(buildingUpkeepOf(g, "metro")).toBeGreaterThan(0);
    expect(r.tramInfra).toBeCloseTo(tram, 6);
    expect(r.metroInfra).toBeCloseTo(metro, 6);
    expect(r.railInfra).toBe(0);
    expect(r.airInfra).toBe(0);
    expect(r.trackUpkeep).toBe(0);
    // Otobüs durakları eski ortak kalemde: koridorun durakları.
    expect(r.stationUpkeep).toBeCloseTo(buildingUpkeepOf(g, "transport"), 6);
    expect(r.transportInfra).toBe(0);
  });

  it("havalimanı: pist ve taksi yolu kareleri, terminal, park yerleri ve kule tek kalemde", () => {
    const { g } = airField();
    const r = g.sim.finance.rates(30);
    const tiles = trackUpkeepOf(g, "air");
    const count = (id: number) => g.world.track.filter((t) => t === id).length;
    // Düz zeminde kare bakımı katalog değeridir: 20 pist karesi ve taksi yolları.
    expect(count(TRACK_BY_KEY.runway.id)).toBe(20);
    expect(count(TRACK_BY_KEY.taxiway.id)).toBeGreaterThan(0);
    expect(tiles).toBe(count(TRACK_BY_KEY.runway.id) * TRACK_BY_KEY.runway.upkeepPerTile + count(TRACK_BY_KEY.taxiway.id) * TRACK_BY_KEY.taxiway.upkeepPerTile);
    expect(r.airInfra).toBeCloseTo(tiles + buildingUpkeepOf(g, "air"), 6);
    expect(r.trackUpkeep).toBe(0);
    expect(r.stationUpkeep).toBe(0);
  });

  it("bölme toplamı değiştirmez: altyapı kalemleri = bütün ray kareleri + bütün ulaşım yapıları", () => {
    // Koridorda üç otobüs durağı, tramvay ve metro kareleri, istasyonlar ve depolar var.
    const { g } = railCorridor();
    const r = g.sim.finance.rates(30);
    const infra = TRACK_FAMILIES.reduce((a, f) => a + r[INFRA_KEY[f]], 0) + r.stationUpkeep + r.transportInfra + r.trackUpkeep;
    const all = TRACK_FAMILIES.reduce((a, f) => a + trackUpkeepOf(g, f), 0) + ["transport", "tram", "metro", "rail", "air"].reduce((a, c) => a + buildingUpkeepOf(g, c), 0);
    expect(infra).toBeCloseTo(all, 6);
  });
});

describe("çekiş elektriği hat türüne göre", () => {
  it("tramvay ve metro hattının elektriği kendi kaleminde; işletme gideri elektriksiz; ortak kalem boş", () => {
    const { g, tramWest, tramEast, metroWest, metroEast } = railCorridor();
    const tram = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 2, headway: 10 });
    const metro = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 2, headway: 10 });
    expect(tram.ok, tram.message).toBe(true);
    expect(metro.ok, metro.message).toBe(true);
    const plans = g.sim.transit.plans();
    const tramEnergy = lineEnergyCost(plans.get(tram.line!.id)!);
    const metroEnergy = lineEnergyCost(plans.get(metro.line!.id)!);
    expect(tramEnergy).toBeGreaterThan(0);
    expect(metroEnergy).toBeGreaterThan(0);
    const est = g.sim.transit.daily();
    expect(est.tramEnergy).toBeCloseTo(tramEnergy, 6);
    expect(est.metroEnergy).toBeCloseTo(metroEnergy, 6);
    expect(est.tractionEnergy).toBe(0);
    const before = { ...g.sim.city.account };
    g.sim.advanceDays(1);
    const acc = g.sim.city.account;
    const tramDay = g.sim.transit.lastDay.get(tram.line!.id)!;
    const metroDay = g.sim.transit.lastDay.get(metro.line!.id)!;
    expect(acc.tramEnergy - before.tramEnergy).toBeCloseTo(tramDay.energy!, 6);
    expect(acc.metroEnergy - before.metroEnergy).toBeCloseTo(metroDay.energy!, 6);
    expect(acc.tramOperating - before.tramOperating).toBeCloseTo(tramDay.cost - tramDay.energy!, 6);
    expect(acc.tractionEnergy).toBe(0);
    for (const k of Object.values(ENERGY_KEY)) expect(EXPENSE_KEYS).toContain(k);
  });

  it("ücretsiz bilet: gelir sıfır, gider sürer; yolcu varsayılan bilettekinden az olmaz", () => {
    const { g, metroWest, metroEast } = railCorridor();
    const metro = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 2, headway: 10 });
    expect(metro.ok, metro.message).toBe(true);
    const riders = () => g.sim.traffic.compute().summary.transitByMode.metro;
    const paid = riders();
    g.setFare("metro", 0);
    expect(g.sim.transit.fares.metro).toBe(0);
    const free = riders();
    expect(free).toBeGreaterThanOrEqual(paid);
    const before = { ...g.sim.city.account };
    g.sim.advanceDays(1);
    const acc = g.sim.city.account;
    const day = g.sim.transit.lastDay.get(metro.line!.id)!;
    expect(day.carried).toBeGreaterThan(0);
    expect(day.revenue).toBe(0);
    expect(acc.metroFares - before.metroFares).toBe(0);
    expect(acc.metroOperating - before.metroOperating).toBeGreaterThan(0);
  });
});

describe("havalimanı yolcu geliri", () => {
  it("yalnızca uçağa binen yolcudan: şehirdeki her uç bir kez; harita dışındaki uç sayılmaz", () => {
    expect(airportFees([])).toBe(0);
    const f = (pax: number, from: number, to: number) => ({ pax, from, to }) as Parameters<typeof airportFees>[0][number];
    expect(airportFees([f(100, 3, -1), f(80, -1, 3)])).toBeCloseTo(180 * AIR.passengerSpend, 9);
    expect(airportFees([f(50, 3, 7)])).toBeCloseTo(100 * AIR.passengerSpend, 9);
    expect(airportFees([f(0, 3, -1)])).toBe(0);
  });

  it("gün sonunda kasaya işlenir; ay tahmini dünkü uçuşlardan", () => {
    const { g, terminal } = airField();
    for (let k = 0; k < 4; k++) households(g, place(g, "apartment", 6 + k * 3, 11, 0), 10, { size: 3, workers: 1 });
    const r = g.createLine({ mode: "air", stops: [terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 });
    expect(r.ok, r.message).toBe(true);
    const before = { ...g.sim.city.account };
    g.sim.advanceDays(1);
    const flights = g.sim.air.lastFlights;
    const pax = flights.reduce((s, x) => s + x.pax, 0);
    expect(pax).toBeGreaterThan(0);
    const acc = g.sim.city.account;
    expect(acc.airportFees - before.airportFees).toBeCloseTo(pax * AIR.passengerSpend, 6);
    expect(g.sim.finance.rates(30).airportFees).toBeCloseTo(30 * pax * AIR.passengerSpend, 6);
    expect(INCOME_KEYS).toContain("airportFees");
    // Bilet geliri ayrı: uçuş hattının kendi kaydında.
    const day = g.sim.transit.lastDay.get(r.line!.id)!;
    expect(acc.airFares - before.airFares).toBeCloseTo(day.revenue, 6);
    expect(TRANSIT.defaultFare.air).toBeGreaterThan(0);
  });
});

describe("rapor ve eski kayıt", () => {
  it("ay sonu raporu tür kalemlerini adıyla yazar; eski kayıttaki ortak kalemler korunur ve işlenir", () => {
    const { g, tramWest, tramEast } = railCorridor();
    const tram = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 2, headway: 10 });
    expect(tram.ok, tram.message).toBe(true);
    // Eski geliştirme kaydı: bu ay ortak kalemlerde birikmiş tutar var.
    g.sim.city.account.trackUpkeep = 1234;
    g.sim.city.account.tractionEnergy = 567;
    const loaded = deserializeGame(importSave(exportSave(serializeGame(g, null))));
    const acc = loaded.game.sim.city.account;
    expect(acc.trackUpkeep).toBe(1234);
    expect(acc.tractionEnergy).toBe(567);
    // Yeni kalemler eksik bir hesapta 0 başlar.
    expect(emptyAccount().tramInfra).toBe(0);
    loaded.game.sim.advanceToNextMonth();
    const report = loaded.game.sim.city.reports.at(-1)!;
    expect(report.account.trackUpkeep).toBe(1234);
    expect(report.account.tractionEnergy).toBe(567);
    expect(report.account.tramInfra).toBeGreaterThan(0);
    expect(report.account.tramEnergy).toBeGreaterThan(0);
    const labels = loaded.game.economy.ledger.map((t) => t.label);
    for (const k of ["tramInfra", "tramEnergy", "trackUpkeep", "tractionEnergy"] as const) {
      expect(labels.some((l) => l.startsWith(`${ACCOUNT_LABELS[k]} · `))).toBe(true);
    }
  });
});

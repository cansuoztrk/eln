import { describe, expect, it } from "vitest";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import { ALL_LINE_MODES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, serializeGame } from "../src/game/save/serialize";
import { TRANSIT, TRAVELERS } from "../src/game/sim/balance";
import { MODE_KEYS, type HubLoad, type TrafficDay } from "../src/game/sim/TrafficSystem";
import { busiestStations, crowdedStationCount, hubRows, journeyStats, riderSeries } from "../src/game/sim/transitStats";
import type { StationDay, TransferHub } from "../src/game/sim/TransitSystem";
import type { Building } from "../src/game/world/world";
import { formatFlow } from "../src/ui/format";
import { airField, busCorridor, households, line, place } from "./helpers";

/**
 * Aşama 4.7b: arayüzün okuduğu ulaşım istatistikleri. Yürüyerek aktarma süreleri yolculuk
 * hesabındaki yürüyüşle aynıdır; kalabalık istasyon uyarısı yalnızca istasyon kapasitesini ilk
 * aştığında gelir; atama, hesaplandığı andaki aktarma merkezlerini taşır (hat değişince arayüz eski
 * sayıyı yeni merkeze yazmaz); istatistik satırları özetle tutarlıdır.
 */

const MODE_COUNT = ALL_LINE_MODES.length;
const mi = (m: (typeof ALL_LINE_MODES)[number]) => ALL_LINE_MODES.indexOf(m);

/** `multimodal.test.ts`'teki metro + otobüs koridoru: metro (13,11 → 27,11), yürüyerek aktarma, otobüs (30,11 → 51,12). */
function metroBus(): { g: Game; homes: Building[]; offices: Building[]; mw: Building; mm: Building; mid: Building; east: Building; metro: number; bus: number } {
  const base = busCorridor();
  const g = base.g;
  for (const kind of ["power", "water"] as const) line(g, kind, 5, 10, 58, 10);
  const mw = place(g, "metro_station", 13, 11, 2);
  const mm = place(g, "metro_station", 27, 11, 2);
  place(g, "metro_depot", 34, 11, 2);
  const r = g.buildTrack(5, 11, 40, 11, TRACK_BY_KEY.metro.id);
  expect(r.ok, r.message).toBe(true);
  g.sim.refresh();
  const metro = g.createLine({ mode: "metro", stops: [mw.id, mm.id], loop: false, vehicles: 2, headway: 10 });
  expect(metro.ok, metro.message).toBe(true);
  const bus = g.createLine({ mode: "bus", stops: [base.mid.id, base.east.id], loop: false, headway: 10 });
  expect(bus.ok, bus.message).toBe(true);
  return { g, homes: base.homes, offices: base.offices, mw, mm, mid: base.mid, east: base.east, metro: metro.line!.id, bus: bus.line!.id };
}

describe("yürüyerek aktarma", () => {
  it("istasyondan durağa yürüme süresi, yolculuktaki aktarma yürüyüşüyle aynı; sınırı aşmaz", () => {
    const { g, homes, offices, mm, mid, mw } = metroBus();
    const transit = g.sim.transit;
    const walks = transit.transferWalks(mm.id);
    const toBus = walks.find((w) => w.id === mid.id);
    expect(toBus, "orta istasyondan otobüs durağına yürünmüyor").toBeDefined();
    expect(toBus!.minutes).toBeGreaterThan(0);
    expect(toBus!.minutes).toBeLessThanOrEqual(TRANSIT.transferWalkMinutes);
    for (let i = 1; i < walks.length; i++) expect(walks[i].minutes).toBeGreaterThanOrEqual(walks[i - 1].minutes);
    // Aynı hattın öbür istasyonu (13,11) yürüme mesafesinde değil.
    expect(walks.some((w) => w.id === mw.id)).toBe(false);
    const j = transit.journey(homes[2].id, offices[2].id, 0)!;
    const tr = transit.trace(j.from, j.to, 0)!;
    expect(tr.rides.length).toBe(2);
    expect(tr.walks).toBe(1);
    expect(tr.walkMinutes).toBeCloseTo(toBus!.minutes, 6);
    // Ağda olmayan yapı için liste boş.
    expect(transit.transferWalks(homes[0].id)).toEqual([]);
  });

  it("havalimanı: terminalden önündeki durağa ve duraktan terminale yürüyüş merkezle birlikte görünür", () => {
    const { g, terminal } = airField();
    const town = place(g, "bus_stop", 18, 11, 2);
    const gate = place(g, "bus_stop", 12, 50, 2);
    g.sim.refresh();
    expect(g.createLine({ mode: "bus", stops: [town.id, gate.id], loop: false, headway: 10 }).ok).toBe(true);
    const flight = g.createLine({ mode: "air", stops: [terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 });
    expect(flight.ok, flight.message).toBe(true);
    const transit = g.sim.transit;
    const fromTerminal = transit.transferWalks(terminal.id);
    const fromGate = transit.transferWalks(gate.id);
    expect(fromTerminal.map((w) => w.id)).toEqual([gate.id]);
    expect(fromGate.some((w) => w.id === terminal.id)).toBe(true);
    expect(fromTerminal[0].minutes).toBeLessThanOrEqual(TRANSIT.transferWalkMinutes);
    // Uzaktaki kasaba durağı terminale yürümez.
    expect(transit.transferWalks(town.id).some((w) => w.id === terminal.id)).toBe(false);
  });
});

describe("kalabalık istasyon uyarısı", () => {
  it("kapasite ilk aşıldığında bir kez gelir; aşım sürerken tekrarlanmaz; düzelip yeniden aşılınca yine gelir", () => {
    const { g, mw, mm } = metroBus();
    for (const h of [...g.world.buildings.values()].filter((b) => b.defId === "apartment")) households(g, h, 10, { size: 3, workers: 1, kind: 0 });
    const station = getBuildingDef("metro_station").station as { capacityPerHour: number };
    const cap = station.capacityPerHour;
    const events: number[][] = [];
    g.events.on("stationsCrowded", (e) => events.push(e.ids));
    try {
      g.sim.refresh();
      station.capacityPerHour = 1;
      g.sim.advanceDays(1);
      expect(events.length, "kapasite 1 iken uyarı gelmedi").toBe(1);
      const ids = events[0];
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        expect([mw.id, mm.id]).toContain(id);
        expect(g.sim.transit.stationDay.get(id)!.ratio).toBeGreaterThan(1);
      }
      expect([...ids].sort((a, b) => a - b)).toEqual(ids);
      // Ertesi gün aşım sürüyor: yeni uyarı yok.
      g.sim.advanceDays(1);
      expect(events.length).toBe(1);
      expect(crowdedStationCount(g.sim.transit.stationDay)).toBe(ids.length);
      // Kapasite eski değerine dönünce aşım biter; yeniden düşünce uyarı yine gelir.
      station.capacityPerHour = cap;
      g.sim.advanceDays(1);
      expect(crowdedStationCount(g.sim.transit.stationDay)).toBe(0);
      expect(events.length).toBe(1);
      station.capacityPerHour = 1;
      g.sim.advanceDays(1);
      expect(events.length).toBe(2);
      expect(g.sim.transit.crowdedToday).toEqual(events[1]);
      // Kaydet → yükle: "dün kapasite aşıldı" bilgisi istasyon kaydından gelir, aşım sürerken uyarı tekrarlanmaz.
      const b = deserializeGame(importSave(exportSave(serializeGame(g, null)))).game;
      expect(b.sim.transit.crowdedToday).toEqual([]);
      const later: number[][] = [];
      b.events.on("stationsCrowded", (e) => later.push(e.ids));
      b.sim.advanceDays(1);
      expect(later).toEqual([]);
      expect(crowdedStationCount(b.sim.transit.stationDay)).toBe(events[1].length);
    } finally {
      station.capacityPerHour = cap;
    }
  });
});

describe("atamanın aktarma merkezleri", () => {
  it("hat silinince durak ağının merkezleri hemen değişir, gösterilen atama kendi merkezleriyle eşli kalır", () => {
    const { g, mm, bus } = metroBus();
    g.sim.refresh();
    const before = g.sim.traffic.assignment();
    expect(before.hubs.length).toBe(1);
    expect(before.hubLoads.length).toBe(before.hubs.length);
    expect(before.stopIds.length).toBe(before.stopTransfers.length);
    expect(before.hubs[0].anchor).toBe(mm.id);
    expect(g.deleteLine(bus).ok).toBe(true);
    expect(g.sim.transit.hubs()).toEqual([]);
    // Yol ağı değişmedi: atama bir sonraki saate kadar aynı ve kendi merkez listesini taşıyor.
    const shown = g.sim.traffic.peek()!;
    expect(shown).toBe(before);
    const rows = hubRows(shown.hubs, shown.hubLoads);
    expect(rows.length).toBe(1);
    expect(rows[0].hub.anchor).toBe(mm.id);
    expect(rows[0].transfers).toBeGreaterThan(0);
    // Durağın bugünkü aktarması kimliğiyle bulunur (dizinler durak ağıyla kayabilir).
    const i = shown.stopIds.indexOf(mm.id);
    expect(i).toBeGreaterThanOrEqual(0);
    expect(shown.stopTransfers[i]).toBeGreaterThan(0);
  });
});

describe("istatistik satırları", () => {
  it("toplam yolculuk: paylar ve profiller özetle tutarlı", () => {
    const { g } = metroBus();
    g.sim.refresh();
    const s = g.sim.traffic.assignment().summary;
    const st = journeyStats(s);
    expect(st.transit).toBe(s.byMode.transit);
    expect(st.transit).toBeGreaterThan(0);
    // Koridorda toplu taşımanın tek yolu metro → yürüme → otobüs: herkes bir kez aktarır.
    expect(st.transferShare).toBeCloseTo(1, 6);
    expect(st.multimodalShare).toBeCloseTo(1, 6);
    expect(st.transfersPerTrip).toBeCloseTo(1, 6);
    expect(st.mainModes.map((r) => r.mode)).toEqual(["bus"]);
    expect(st.mainModes[0].trips).toBeCloseTo(st.transit, 6);
    expect(st.profiles.map((p) => p.profile.id)).toEqual(TRAVELERS.profiles.map((p) => p.id));
    const all = MODE_KEYS.reduce((a, k) => a + s.byMode[k], 0);
    expect(st.profiles.reduce((a, p) => a + p.trips, 0)).toBeCloseTo(all, 6);
    expect(st.purposes.reduce((a, p) => a + p.trips, 0)).toBeCloseTo(all, 6);
    expect(st.purposes.reduce((a, p) => a + p.transit, 0)).toBeCloseTo(s.byMode.transit, 6);
    expect(st.purposes.reduce((a, p) => a + p.unreachable, 0)).toBeCloseTo(s.unreachable, 6);
  });

  it("toplu taşıma yokken paylar sıfır, ana tür listesi boş", () => {
    const { g } = busCorridor();
    g.sim.refresh();
    const st = journeyStats(g.sim.traffic.assignment().summary);
    expect(st.transit).toBe(0);
    expect(st.transferShare).toBe(0);
    expect(st.transfersPerTrip).toBe(0);
    expect(st.multimodalShare).toBe(0);
    expect(st.mainModes).toEqual([]);
  });

  it("merkez satırları: en çok aktarma yapılandan başlar, eşitlikte kimlik; türden türe aktarmalar çoktan aza", () => {
    const hub = (id: number): TransferHub => ({ id, anchor: id, stops: [id], terminals: [], lines: [1, 2], modes: ["bus", "metro"] });
    const load = (transfers: number, air: number, pairs: [string, string, number][]): HubLoad => {
      const p = new Float64Array(MODE_COUNT * MODE_COUNT);
      for (const [a, b, v] of pairs) p[mi(a as never) * MODE_COUNT + mi(b as never)] = v;
      return { transfers, air, pairs: p };
    };
    const rows = hubRows(
      [hub(5), hub(3), hub(9), hub(7)],
      [
        load(10, 0, [["bus", "metro", 4], ["metro", "bus", 6]]),
        load(30, 0, [["tram", "metro", 30]]),
        load(10, 0, []),
        load(0, 12, [["bus", "air", 7], ["air", "bus", 5]]),
      ],
    );
    expect(rows.map((r) => r.hub.id)).toEqual([3, 7, 5, 9]);
    expect(rows[2].pairs).toEqual([
      { from: "metro", to: "bus", persons: 6 },
      { from: "bus", to: "metro", persons: 4 },
    ]);
    expect(rows[1].air).toBe(12);
    expect(rows[1].pairs[0]).toEqual({ from: "bus", to: "air", persons: 7 });
    expect(rows[3].pairs).toEqual([]);
    // Yükü olmayan merkez (eksik dizi) sıfır sayılır.
    expect(hubRows([hub(1)], [])[0]).toMatchObject({ transfers: 0, air: 0, pairs: [] });
  });

  it("en yoğun istasyonlar: orana göre azalan, eşitlikte kimlik; yolcusuz istasyon yok; sınır uygulanır", () => {
    const d = (flow: number, ratio: number): StationDay => ({ flow, peak: ratio * 100, hour: 8, ratio });
    const days = new Map<number, StationDay>([
      [4, d(500, 0.4)],
      [2, d(900, 1.3)],
      [8, d(0, 0)],
      [6, d(700, 1.3)],
      [1, d(100, 0.9)],
    ]);
    const rows = busiestStations(days, new Map([[2, 3.5]]), 3);
    expect(rows.map((r) => r.id)).toEqual([2, 6, 1]);
    expect(rows[0].crowding).toBe(3.5);
    expect(rows[1].crowding).toBe(0);
    expect(busiestStations(days, new Map()).map((r) => r.id)).toEqual([2, 6, 1, 4]);
    expect(crowdedStationCount(days)).toBe(2);
  });

  it("tür başına yolcu geçmişi: yalnızca yolcusu olan türler; eski kayıttaki eksik alan 0", () => {
    const day = (o: Partial<TrafficDay>): TrafficDay =>
      ({ t: 0, walk: 0, car: 0, taxi: 0, transit: 0, vehicleTrips: 0, busRuns: 0, avgMinutes: 0, vehicleKm: 0, avgSpeed: 0, congested: 0, busRiders: 0, ferryRiders: 0, unserved: 0, ...o }) as TrafficDay;
    const series = riderSeries([day({ busRiders: 12 }), day({ busRiders: 10, metroRiders: 40, airPassengers: 0 }), day({ busRiders: 9, metroRiders: 44, airPassengers: 150 })]);
    expect(series.map((s) => s.mode)).toEqual(["bus", "metro", "air"]);
    expect(series[1].values).toEqual([0, 40, 44]);
    expect(series[2].values).toEqual([0, 0, 150]);
    expect(riderSeries([])).toEqual([]);
  });

  it("akış biçimi: sıfır 0, yuvarlanınca sıfıra düşen küçük akış \"1'den az\", öbürleri yuvarlanır", () => {
    expect(formatFlow(0)).toBe("0");
    expect(formatFlow(-1)).toBe("0");
    expect(formatFlow(Number.NaN)).toBe("0");
    expect(formatFlow(0.063)).toBe("1'den az");
    expect(formatFlow(0.5)).toBe("1");
    expect(formatFlow(34.14)).toBe("34");
    expect(formatFlow(1234.6)).toBe("1.235");
  });
});

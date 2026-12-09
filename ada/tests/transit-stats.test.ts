import { describe, expect, it } from "vitest";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import { ALL_LINE_MODES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, serializeGame } from "../src/game/save/serialize";
import { TRANSIT, TRAVELERS } from "../src/game/sim/balance";
import { airportFees, type Flight } from "../src/game/sim/AirSystem";
import { emptyAccount, EXPENSE_KEYS, INCOME_KEYS, PHASE4_ACCOUNT_KEYS } from "../src/game/sim/state";
import { MODE_KEYS, type HubLoad, type TrafficDay } from "../src/game/sim/TrafficSystem";
import {
  airportRows,
  airTotals,
  busiestStations,
  crowdedStationCount,
  hubRows,
  journeyStats,
  MODE_VIEWS,
  modeAccountKeys,
  modeBudget,
  modeLineTotals,
  modeStations,
  riderSeries,
  type ModeView,
} from "../src/game/sim/transitStats";
import type { StationDay, TransferHub } from "../src/game/sim/TransitSystem";
import type { AirportComplex } from "../src/game/transport/airports";
import type { Building } from "../src/game/world/world";
import { formatFlow, formatShare } from "../src/ui/format";
import { airField, busCorridor, households, line, place, railCorridor } from "./helpers";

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
    // Oran: yuvarlanınca %0'a düşen ama sıfırdan büyük doluluk "%0" yazmaz.
    expect(formatShare(0)).toBe("%0");
    expect(formatShare(-0.2)).toBe("%0");
    expect(formatShare(Number.NaN)).toBe("%0");
    expect(formatShare(3 / 1800)).toBe("%1'den az");
    expect(formatShare(0.005)).toBe("%1");
    expect(formatShare(0.426)).toBe("%43");
    expect(formatShare(1.25)).toBe("%125");
  });
});

describe("tür bölümleri (Aşama 4.8)", () => {
  it("ay hesabı kalemleri: her raylı ve hava kalemi tek bir bölümde; banliyö ile hızlı tren demiryolu bakımını paylaşır", () => {
    const owner = new Map<string, ModeView>();
    for (const m of MODE_VIEWS) {
      const k = modeAccountKeys(m);
      for (const key of k.income) expect(INCOME_KEYS as readonly string[]).toContain(key);
      for (const key of k.expense) expect(EXPENSE_KEYS as readonly string[]).toContain(key);
      for (const key of [...k.income, ...k.expense]) {
        expect(owner.get(key), `${key}: ${owner.get(key)} ve ${m}`).toBeUndefined();
        owner.set(key, m);
      }
    }
    expect(modeAccountKeys("tram")).toEqual({ income: ["tramFares"], expense: ["tramOperating", "tramEnergy", "tramInfra"], shared: [] });
    expect(modeAccountKeys("air")).toEqual({ income: ["airFares", "airportFees"], expense: ["airOperating", "airInfra"], shared: [] });
    expect(modeAccountKeys("rail").shared).toEqual([{ key: "railInfra", modes: ["rail", "highSpeedRail"] }]);
    expect(modeAccountKeys("highSpeedRail").shared).toEqual(modeAccountKeys("rail").shared);
    // Eski ortak kalemler (yalnızca eski kayıtlarda dolu) dışında Aşama 4 kalemlerinin hepsi bir bölümde.
    for (const key of PHASE4_ACCOUNT_KEYS) {
      if (key === "trackUpkeep" || key === "tractionEnergy") continue;
      expect(owner.has(key) || key === "railInfra", key).toBe(true);
    }
  });

  it("tür bütçesi: kendi kalemlerinin toplamı; ortak kalem gösterilir ama nete katılmaz", () => {
    const a = emptyAccount();
    Object.assign(a, { railFares: 900, railOperating: 400, railEnergy: 100, railInfra: 700, hsrFares: 50, airFares: 300, airportFees: 120, airOperating: 200, airInfra: 260 });
    const rail = modeBudget(a, "rail");
    expect(rail.incomeTotal).toBe(900);
    expect(rail.expenseTotal).toBe(500);
    expect(rail.net).toBe(400);
    expect(rail.shared).toEqual([{ key: "railInfra", value: 700, modes: ["rail", "highSpeedRail"] }]);
    const air = modeBudget(a, "air");
    expect(air.incomeTotal).toBe(420);
    expect(air.expenseTotal).toBe(460);
    expect(air.net).toBe(-40);
    // Eksik alanı olan eski hesap 0 sayılır.
    const old = { ...a } as Record<string, number>;
    delete old.tramEnergy;
    expect(modeBudget(old as unknown as typeof a, "tram").expense.find((x) => x.key === "tramEnergy")!.value).toBe(0);
  });

  it("hat toplamları ve istasyonlar: dünkü hat kayıtlarının toplamı; istasyonlar türüne göre, yükü çoktan aza", () => {
    const { g, tramWest, tramEast, metroWest, metroEast } = railCorridor();
    const tram = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 2, headway: 10 });
    const metro = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 3, headway: 10 });
    expect(tram.ok && metro.ok).toBe(true);
    const transit = g.sim.transit;
    // İlk gün sonundan önce kayıt yok: istasyonlar listede, yükleri boş.
    const before = modeStations(g.world.buildings.values(), "metro", transit.stationDay, transit.stationCrowding);
    expect(before.map((r) => r.id)).toEqual([metroWest.id, metroEast.id].sort((x, y) => x - y));
    expect(before.every((r) => r.day === null)).toBe(true);
    expect(modeLineTotals(transit.plans().values(), transit.lastDay, "metro")).toEqual({ lines: 1, working: 1, vehicles: 3, carried: 0, unserved: 0, revenue: 0, cost: 0 });
    g.sim.advanceDays(1);
    const day = transit.lastDay.get(tram.line!.id)!;
    expect(day.carried).toBeGreaterThan(0);
    const t = modeLineTotals(transit.plans().values(), transit.lastDay, "tram");
    expect(t).toEqual({ lines: 1, working: 1, vehicles: 2, carried: day.carried, unserved: day.unserved, revenue: day.revenue, cost: day.cost });
    const trams = modeStations(g.world.buildings.values(), "tram", transit.stationDay, transit.stationCrowding);
    expect(new Set(trams.map((r) => r.id))).toEqual(new Set([tramWest.id, tramEast.id]));
    for (let i = 1; i < trams.length; i++) expect(trams[i - 1].day?.flow ?? 0).toBeGreaterThanOrEqual(trams[i].day?.flow ?? 0);
    expect(trams.some((r) => r.day && r.day.flow > 0)).toBe(true);
    // Ortak istasyon iki türde de; durak ve depo istasyon değildir.
    const list = [
      { id: 4, defId: "bus_stop" },
      { id: 3, defId: "hsr_station" },
      { id: 2, defId: "train_station" },
      { id: 1, defId: "intercity_station" },
      { id: 5, defId: "rail_depot" },
    ];
    const none = new Map<number, StationDay>();
    expect(modeStations(list, "rail", none, new Map()).map((r) => r.id)).toEqual([1, 2]);
    expect(modeStations(list, "highSpeedRail", none, new Map()).map((r) => r.id)).toEqual([1, 3]);
  });

  it("havalimanı satırları ve uçuş toplamı: iki ucu şehirdeki uçuş iki havalimanında; gelir yolcu geliriyle aynı", () => {
    const cx = (id: number) => ({ id }) as AirportComplex;
    const f = (pax: number, seats: number, from: number, to: number) => ({ pax, seats, from, to }) as Flight;
    const flights = [f(100, 150, 10, -1), f(80, 150, -1, 10), f(60, 70, 10, 20), f(0, 70, 20, 10)];
    const rows = airportRows([cx(20), cx(10), cx(30)], flights);
    expect(rows.map((r) => r.id)).toEqual([10, 20, 30]);
    expect(rows[0]).toMatchObject({ departures: 2, arrivals: 2, pax: 240, seats: 440 });
    expect(rows[1]).toMatchObject({ departures: 1, arrivals: 1, pax: 60, seats: 140 });
    expect(rows[2]).toMatchObject({ departures: 0, arrivals: 0, pax: 0, seats: 0, fees: 0 });
    expect(rows.reduce((a, r) => a + r.fees, 0)).toBeCloseTo(airportFees(flights), 9);
    expect(airTotals(flights)).toEqual({ flights: 4, pax: 240, seats: 440, loadFactor: 240 / 440, offMap: 2 });
    expect(airTotals([])).toEqual({ flights: 0, pax: 0, seats: 0, loadFactor: null, offMap: 0 });
  });
});

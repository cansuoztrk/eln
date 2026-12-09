import { describe, expect, it } from "vitest";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, SAVE_VERSION, SaveError, serializeGame, type SaveGame } from "../src/game/save/serialize";
import { SimRng } from "../src/game/sim/rng";
import { packHousehold } from "../src/game/sim/serialize";
import type { MonthAccount } from "../src/game/sim/state";
import { headwayChoices, maxLineVehicles } from "../src/game/transport/lines";
import { TRANSIT } from "../src/game/sim/balance";
import v3Text from "./fixtures/save-v3.json?raw";
import expectedV3 from "./fixtures/save-v3.expected.json";
import { transitCity } from "./helpers";

/**
 * Aşama 4 kaydı (sürüm 4) bütün ulaşım türleriyle: gece seferli otobüs, tramvay, girişli metro,
 * banliyö, hızlı tren ve uçuş hattı aynı şehirde (`transitCity`). Kaydet → yükle → ay sonunu
 * geçerek devam, kesintisiz devamla birebir aynıdır; kayda yalnızca yeniden hesaplanamayan durum
 * yazılır; bozuk Aşama 4 alanları ayıklanır, yanlış boyutlu dünya katmanı anlaşılır bir hatayla
 * reddedilir. `fixtures/save-v3.json` Aşama 3 kodunda (00753b2) üretildi: `ferryStrait` boğazı, güneyde
 * ana arter kemer köprüsü, vapur ve köprü otobüsü hatları, değiştirilmiş ücretler ve vergiler, gerçek
 * bütçe; şehir 35 gün oynatıldı (Ocak raporu kayıtta). `save-v3.expected.json` o anki gerçek değerlerdir
 * (Aşama 3 kodunun kendi sayımı).
 */

const layers = (g: Game) => ({
  track: Array.from(g.world.track),
  trackLink: Array.from(g.world.trackLink),
  trackBridge: Array.from(g.world.trackBridge),
  tunnel: Array.from(g.world.tunnel),
  tunnelLink: Array.from(g.world.tunnelLink),
});

/** Kaydedilip yüklenince birebir aynı kalması gereken her şey. */
const state = (g: Game) => ({
  minutes: g.sim.time.minutes,
  money: g.economy.money,
  ledger: g.economy.ledger.length,
  households: [...g.sim.city.households.values()].map(packHousehold),
  account: g.sim.city.account,
  reports: g.sim.city.reports,
  samples: g.sim.city.samples,
  rng: g.sim.city.rng.state,
  transit: g.sim.transit.saveState(),
  traffic: g.sim.traffic.saveState(),
  air: g.sim.air.saveState(),
  routing: Array.from(g.sim.transport.routingFactors()),
});

/** Defter satırları; `at` işlemin gerçek saatidir (oyun durumu değil, karşılaştırılmaz). */
const ledger = (g: Game) => g.economy.ledger.map((e) => ({ ...e, at: 0 }));

/** Türetilen aktarma merkezleri (kayda yazılmaz; yüklemeden sonra aynı çıkmalı). */
const hubs = (g: Game) => g.sim.transit.hubs().map((h) => ({ ...h }));

function build() {
  const c = transitCity();
  const g = c.g;
  const line = (cfg: Parameters<Game["createLine"]>[0]) => {
    const r = g.createLine(cfg);
    expect(r.ok, `${cfg.mode}: ${r.message}`).toBe(true);
    return r.line!.id;
  };
  const ids = {
    bus: line({ mode: "bus", stops: [c.west.id, c.mid.id, c.east.id], loop: false, headway: 10, nightHeadway: 30, name: "Gece otobüsü" }),
    tram: line({ mode: "tram", stops: [c.tramWest.id, c.tramEast.id], loop: false, vehicles: 2, headway: 10 }),
    metro: line({ mode: "metro", stops: [c.metroWest.id, c.metroEast.id], loop: false, vehicles: 2, headway: 10 }),
    // Seyrek ve ucuz banliyö, sık ve pahalı hızlı tren: acelesi olan hızlı treni, tutumlu banliyöyü seçer.
    rail: line({ mode: "rail", stops: [c.trainWest.id, c.trainEast.id], loop: false, vehicles: 1, headway: 30 }),
    hsr: line({ mode: "highSpeedRail", stops: [c.hsrWest.id, c.hsrEast.id], loop: false, vehicles: 2, headway: 10 }),
    air: line({ mode: "air", stops: [c.terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 }),
  };
  g.setFare("metro", 2);
  g.setFare("highSpeedRail", 5.5);
  g.setFare("air", 6);
  return { ...c, ids };
}

describe("Aşama 4 kaydı: bütün ulaşım türleri", () => {
  it("kaydet → yükle → ay sonunu geçerek devam, kesintisiz devamla birebir aynı; ay raporunda her türün kalemleri", () => {
    const { g, ids, trainWest, hsrWest, metroWest, entrance } = build();
    g.sim.setSpeed(2);
    g.sim.advanceDays(3);
    const t = g.sim.transit;
    // Kaydedilecek durum gerçekten dolu: her hat yolcu taşıdı, uçuşlar yapıldı, istasyonlar ölçüldü.
    for (const [mode, id] of Object.entries(ids)) expect(t.lastDay.get(id)?.carried ?? 0, mode).toBeGreaterThan(0);
    expect(g.sim.air.lastFlights.length).toBeGreaterThan(0);
    expect(g.sim.air.lastFlights.some((f) => f.pax > 0)).toBe(true);
    for (const b of [trainWest, hsrWest, metroWest]) expect(t.stationDay.has(b.id), b.defId).toBe(true);
    // Banliyö ile hızlı tren batı ucunda yürüyerek aktarma merkezi; metro girişi metro istasyonuna bağlı.
    expect(hubs(g).some((h) => h.modes.includes("rail") && h.modes.includes("highSpeedRail"))).toBe(true);
    expect(g.world.buildings.has(entrance.id)).toBe(true);

    const save = serializeGame(g, null);
    expect(save.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(4);
    // Kayda yalnızca yeniden hesaplanamayan durum girer: hat planları, yolculuk ağı, trafik ataması,
    // tarife önbelleği ve araç konumları yoktur (yüklemeden sonra dünyadan ve saatten yeniden kurulur).
    const sim = save.sim!;
    expect(Object.keys(sim.transit!).sort()).toEqual(["crowding", "fares", "lastDay", "lines", "nextLineId", "stationCrowding", "stationDay"]);
    expect(Object.keys(sim.air!)).toEqual(["flights"]);
    expect(Object.keys(sim.traffic!).sort()).toEqual(["factors", "history"]);
    const lineKeys = [...new Set(sim.transit!.lines.flatMap((l) => Object.keys(l)))].sort();
    expect(lineKeys).toEqual(["aircraft", "color", "firstHour", "headway", "id", "lastHour", "loop", "mode", "name", "nightHeadway", "stops", "vehicles", "virtual", "waypoints"]);

    const fromDb = deserializeGame(structuredClone(save)).game;
    const fromFile = deserializeGame(importSave(exportSave(save))).game;
    for (const b of [fromDb, fromFile]) {
      expect(layers(b)).toEqual(layers(g));
      expect(state(b)).toEqual(state(g));
      b.sim.ensureFresh();
      for (const [mode, id] of Object.entries(ids)) {
        const p = b.sim.transit.planOf(id)!;
        const q = g.sim.transit.planOf(id)!;
        expect([p.ok, p.headway, p.vehicles, p.fleet, p.meters], mode).toEqual([true, q.headway, q.vehicles, q.fleet, q.meters]);
      }
      expect(hubs(b)).toEqual(hubs(g));
      expect(b.sim.transit.lines.find((l) => l.id === ids.bus)!.nightHeadway).toBe(30);
      expect(b.sim.transit.fares.highSpeedRail).toBe(5.5);
    }

    // Ay sonunu geçerek devam: iki yükleme yolu da kesintisiz devamla aynı.
    const reports = g.sim.city.reports.length;
    for (const x of [g, fromDb, fromFile]) x.sim.advanceToNextMonth();
    expect(g.sim.city.reports.length).toBe(reports + 1);
    for (const b of [fromDb, fromFile]) {
      expect(state(b)).toEqual(state(g));
      expect(ledger(b)).toEqual(ledger(g));
    }
    for (const x of [g, fromFile]) x.sim.refresh();
    expect(fromFile.sim.totals).toEqual(g.sim.totals);
    // Kapanan ayın raporunda her türün geliri ve gideri kendi kaleminde; Aşama 4 geliştirme
    // sürümünün ortak kalemleri (çekiş elektriği, ray bakımı) artık kullanılmaz.
    const account = g.sim.city.reports.at(-1)!.account;
    const filled: (keyof MonthAccount)[] = [
      "busFares",
      "busOperating",
      "tramFares",
      "tramOperating",
      "tramEnergy",
      "tramInfra",
      "metroFares",
      "metroOperating",
      "metroEnergy",
      "metroInfra",
      "railFares",
      "railOperating",
      "railEnergy",
      "railInfra",
      "hsrFares",
      "hsrOperating",
      "hsrEnergy",
      "airFares",
      "airOperating",
      "airInfra",
      "airportFees",
    ];
    for (const k of filled) expect(account[k], k).toBeGreaterThan(0);
    expect(account.tractionEnergy).toBe(0);
    expect(account.trackUpkeep).toBe(0);
  });

  it("bozuk Aşama 4 alanları ayıklanır: hatlar, ücretler, hat ve istasyon günleri, uçuşlar, trafik ve hesap; oyun açılır ve ilerler", () => {
    const { g, ids, trainWest, southHomes, terminal } = build();
    g.sim.advanceDays(1);
    const flight = structuredClone(g.sim.air.lastFlights.find((f) => f.line === ids.air)!);
    expect(flight).toBeTruthy();
    const save = structuredClone(serializeGame(g, null)) as SaveGame;
    const sim = save.sim!;
    const tr = sim.transit!;
    const rail = tr.lines.find((l) => l.id === ids.rail)!;
    Object.assign(rail, { vehicles: 1e9, headway: -3, firstHour: 30, lastHour: -2 });
    const hsr = tr.lines.find((l) => l.id === ids.hsr)!;
    // Var olmayan yapı ve hızlı tren durağı olamayan konut: yalnızca bu hattan çıkarılır.
    hsr.stops = [hsr.stops[0], 999_999, southHomes[0].id, hsr.stops[1]];
    (tr.lines as unknown[]).push(
      null,
      7,
      "hat",
      {},
      { id: -4, mode: "rail" },
      { id: 90, mode: "ışınlanma", stops: [] },
      { id: 91, mode: "rail", stops: "abc", vehicles: "çok", headway: NaN, nightHeadway: -5, waypoints: 7, name: 12 },
      { id: 92, mode: "air", stops: [terminal.id], aircraft: "zeplin", vehicles: 1 },
      { id: ids.tram, mode: "bus", stops: [] },
    );
    const bad = tr as unknown as Record<string, unknown>;
    bad.fares = { rail: "ucuz", highSpeedRail: -5, air: Infinity, metro: 1e9 };
    bad.crowding = [[ids.rail, "x"], "satır", [9999, 5], null];
    bad.lastDay = [[ids.rail, { riders: -4, carried: "x", energy: Infinity }], [ids.hsr, null], "bozuk", [4242, { riders: 5 }]];
    bad.stationCrowding = [[1.5, 2], [trainWest.id, -1], [southHomes[0].id, 3], "x"];
    bad.stationDay = [[trainWest.id, { flow: NaN, peak: -1, hour: 99, ratio: "x" }], [southHomes[0].id, { flow: 3 }], [77, null]];
    (sim as unknown as Record<string, unknown>).air = {
      flights: [null, 5, { no: "X1", line: ids.air, sched: -5 }, { ...flight, line: 4242 }, { ...flight, no: "Ç".repeat(40) }, { ...flight, pax: 1e9 }],
    };
    (sim as unknown as Record<string, unknown>).traffic = { factors: [[-1, 5], [3, "x"], "satır", [2, Infinity]], history: [null, {}, 5] };
    sim.account = { ...sim.account, railFares: "çok", hsrEnergy: -100, airportFees: NaN } as unknown as MonthAccount;

    const b = deserializeGame(save).game;
    const bt = b.sim.transit;
    // Geçerli hatlar kalır (91: durağı ve aracı olmayan banliyö hattı; oyuncu düzeltir ya da siler).
    expect(bt.lines.map((l) => l.id)).toEqual([ids.bus, ids.tram, ids.metro, ids.rail, ids.hsr, ids.air, 91]);
    expect(bt.lines.find((l) => l.id === ids.tram)!.mode).toBe("tram");
    const r = bt.lines.find((l) => l.id === ids.rail)!;
    expect(r.vehicles).toBe(maxLineVehicles("rail"));
    expect(r.headway).toBe(Math.min(...headwayChoices("rail")));
    expect([r.firstHour, r.lastHour]).toEqual([23, 24]);
    expect(bt.lines.find((l) => l.id === ids.hsr)!.stops).toEqual(hsr.stops.filter((id) => id !== 999_999 && id !== southHomes[0].id));
    const l91 = bt.lines.find((l) => l.id === 91)!;
    expect([l91.stops, l91.vehicles, l91.name, l91.nightHeadway]).toEqual([[], 0, "Hat 91", 0]);
    expect(bt.nextLineId).toBeGreaterThan(91);
    expect(bt.fares.rail).toBe(TRANSIT.defaultFare.rail);
    expect(bt.fares.highSpeedRail).toBe(0);
    expect(bt.fares.air).toBe(TRANSIT.defaultFare.air);
    expect(bt.fares.metro).toBe(TRANSIT.maxFare.metro);
    expect(bt.crowding.size).toBe(0);
    expect([...bt.lastDay.keys()]).toEqual([ids.rail]);
    expect(bt.lastDay.get(ids.rail)).toEqual({ riders: 0, carried: 0, unserved: 0, revenue: 0, cost: 0, peak: 0 });
    expect(bt.stationCrowding.size).toBe(0);
    expect([...bt.stationDay.entries()]).toEqual([[trainWest.id, { flow: 0, peak: 0, hour: 0, ratio: 0 }]]);
    // Uçuşlardan yalnızca geçerli olanlar; yolcu koltuktan fazla olamaz.
    expect(b.sim.air.lastFlights.length).toBe(1);
    expect(b.sim.air.lastFlights[0].pax).toBe(flight.seats);
    expect(b.sim.traffic.saveState()).toEqual({ factors: [], history: [] });
    expect([b.sim.city.account.railFares, b.sim.city.account.hsrEnergy, b.sim.city.account.airportFees]).toEqual([0, 0, 0]);

    // Ayıklanmış oyun ilerler ve yeniden kaydedilip açılabilir.
    const before = b.sim.time.minutes;
    b.sim.advanceDays(1);
    expect(b.sim.time.minutes).toBe(before + 1440);
    expect(b.sim.transit.planOf(ids.tram)!.ok).toBe(true);
    expect(b.sim.transit.planOf(ids.hsr)!.ok).toBe(true);
    const again = deserializeGame(importSave(exportSave(serializeGame(b, null)))).game;
    expect(state(again)).toEqual(state(b));
  });

  it("boyutu ya da türü tutmayan ray ve tünel katmanı anlaşılır bir hatayla reddedilir", () => {
    const { g } = build();
    const base = serializeGame(g, null);
    const tiles = g.world.width * g.world.height;
    const cases: [string, unknown][] = [
      ["track", new Uint8Array(5)],
      ["trackLink", [1, 2, 3]],
      ["trackBridge", null],
      ["tunnel", "ray"],
      ["tunnelLink", new Uint16Array(tiles)],
    ];
    for (const [key, value] of cases) {
      const save = structuredClone(base) as SaveGame;
      (save.world as unknown as Record<string, unknown>)[key] = value;
      expect(() => deserializeGame(save), key).toThrow(SaveError);
    }
  });

  it("sabit tohumla rastgele bozulan Aşama 4 alanları oyunu çökertmez (her tur açılır ve bir gün ilerler)", () => {
    const { g } = build();
    g.sim.advanceDays(1);
    const base = serializeGame(g, null);
    const junk: unknown[] = [null, undefined, -1, 0, 0.5, 1e12, NaN, Infinity, -Infinity, "x", "", true, {}, [], [[1, 2]], [null], { id: 1 }];
    // Bozulabilecek yollar: hatlar, ücretler, hat ve istasyon günleri, uçuşlar, trafik, ay hesabı.
    const paths: (string | number)[][] = [];
    const walk = (v: unknown, path: (string | number)[]) => {
      paths.push(path);
      if (Array.isArray(v)) v.forEach((x, i) => walk(x, [...path, i]));
      else if (v && typeof v === "object") for (const k of Object.keys(v)) walk((v as Record<string, unknown>)[k], [...path, k]);
    };
    const root = base.sim as unknown as Record<string, unknown>;
    for (const k of ["transit", "air", "traffic", "account"]) walk(root[k], [k]);
    expect(paths.length).toBeGreaterThan(200);
    const set = (o: unknown, path: (string | number)[], value: unknown) => {
      let cur = o as Record<string | number, unknown>;
      for (let i = 0; i < path.length - 1; i++) {
        const next = cur[path[i]];
        if (!next || typeof next !== "object") return;
        cur = next as Record<string | number, unknown>;
      }
      cur[path[path.length - 1]] = value;
    };
    const rng = new SimRng(20261209);
    const pick = <T,>(a: readonly T[]) => a[Math.floor(rng.float() * a.length)];
    for (let round = 0; round < 40; round++) {
      const save = structuredClone(base);
      for (let n = 0; n < 4; n++) set(save.sim, pick(paths), pick(junk));
      const b = deserializeGame(save).game;
      const before = b.sim.time.minutes;
      b.sim.advanceDays(1);
      expect(b.sim.time.minutes, `tur ${round}`).toBe(before + 1440);
      expect(Number.isFinite(b.economy.money), `tur ${round}`).toBe(true);
    }
  });
});

const count = (a: Uint8Array) => a.reduce((n, v) => n + (v ? 1 : 0), 0);

/** Aşama 4'te eklenen hesap kalemleri (Aşama 3 kaydında yok: 0 okunur). */
const PHASE4_ACCOUNT: (keyof MonthAccount)[] = [
  "tramFares",
  "metroFares",
  "railFares",
  "hsrFares",
  "tramOperating",
  "metroOperating",
  "railOperating",
  "hsrOperating",
  "tractionEnergy",
  "trackUpkeep",
  "airFares",
  "airOperating",
  "tramEnergy",
  "metroEnergy",
  "railEnergy",
  "hsrEnergy",
  "tramInfra",
  "metroInfra",
  "railInfra",
  "airInfra",
  "airportFees",
];

describe("Aşama 3 kodunda üretilmiş kayıt (fixtures/save-v3.json)", () => {
  it("eksiksiz açılır: köprü, yol türleri, hatlar, ücretler, hat günleri, trafik geçmişi, ay raporu; Aşama 4 alanları güvenli varsayılanla", () => {
    const raw = JSON.parse(v3Text);
    expect(raw.version).toBe(3);
    expect(raw.world.track).toBeUndefined();
    expect(raw.sim.air).toBeUndefined();
    const { game, fromVersion } = deserializeGame(importSave(v3Text));
    expect(fromVersion).toBe(3);
    expect(game.sim.time.minutes).toBe(expectedV3.minutes);
    expect(game.economy.money).toBe(expectedV3.money);
    expect(game.world.buildings.size).toBe(expectedV3.buildings);
    expect(game.sim.city.households.size).toBe(expectedV3.households);
    const roadTypes: Record<string, number> = {};
    for (const r of game.world.road) if (r) roadTypes[r] = (roadTypes[r] ?? 0) + 1;
    expect(roadTypes).toEqual(expectedV3.roadTypes);
    expect(count(game.world.bridge)).toBe(expectedV3.bridges);
    for (const a of Object.values(layers(game))) expect(a.every((v) => v === 0)).toBe(true);
    // Hatlar kaydedildiği gibi; Aşama 4 alanları Aşama 3 davranışıyla: 06.00–23.00, gece seferi yok,
    // satın alınmış araç yok (otobüs ve vapur araç satın almaz).
    const t = game.sim.transit;
    expect(t.lines.map((l) => ({ id: l.id, mode: l.mode, name: l.name, stops: l.stops, headway: l.headway, loop: l.loop }))).toEqual(expectedV3.lines);
    for (const l of t.lines) expect([l.firstHour, l.lastHour, l.nightHeadway, l.vehicles], l.name).toEqual([6, 23, 0, 0]);
    expect({ bus: t.fares.bus, ferry: t.fares.ferry }).toEqual(expectedV3.fares);
    for (const m of ["tram", "metro", "rail", "highSpeedRail", "air"] as const) expect(t.fares[m], m).toBe(TRANSIT.defaultFare[m]);
    expect(Object.fromEntries(t.lastDay)).toEqual(expectedV3.lastDay);
    expect(t.stationDay.size).toBe(0);
    expect(game.sim.air.lastFlights).toEqual([]);
    // Trafik geçmişi kaydedildiği gibi; Aşama 4 alanları eski günlerde yok kalır (sıfır yazılmaz).
    const hist = game.sim.traffic.saveState().history;
    expect(hist.length).toBe(expectedV3.trafficDays);
    expect(hist.at(-1)).toEqual(expectedV3.lastTrafficDay);
    // Ay raporu ve süren ayın hesabı: Aşama 3 kalemleri kaydedildiği gibi, Aşama 4 kalemleri 0.
    expect(game.sim.city.reports.length).toBe(expectedV3.reports.length);
    const rep = game.sim.city.reports[0];
    const exp = expectedV3.reports[0];
    expect([rep.year, rep.month, rep.net, rep.population]).toEqual([exp.year, exp.month, exp.net, exp.population]);
    for (const [k, v] of Object.entries(exp.account)) expect(rep.account[k as keyof MonthAccount], k).toBe(v);
    for (const [k, v] of Object.entries(expectedV3.account)) expect(game.sim.city.account[k as keyof MonthAccount], k).toBe(v);
    for (const k of PHASE4_ACCOUNT) {
      expect(rep.account[k], k).toBe(0);
      expect(game.sim.city.account[k], k).toBe(0);
    }
    game.sim.refresh();
    expect(game.sim.totals.population).toBe(expectedV3.population);
  });

  it("Aşama 4 kodunda sürer, sürüm 4 olarak kaydedilir; yeniden açılan oyun birebir aynı ilerler", () => {
    const { game } = deserializeGame(importSave(v3Text));
    game.sim.ensureFresh();
    for (const l of game.sim.transit.lines) expect(game.sim.transit.planOf(l.id)!.ok, l.name).toBe(true);
    game.sim.advanceDays(3);
    // Vapur yolcu taşımayı sürdürür.
    expect(game.sim.transit.lastDay.get(1)!.carried).toBeGreaterThan(0);
    const save = serializeGame(game, null);
    expect(save.version).toBe(4);
    const back = deserializeGame(importSave(exportSave(save))).game;
    expect(state(back)).toEqual(state(game));
    for (const x of [game, back]) x.sim.advanceDays(2);
    expect(state(back)).toEqual(state(game));
    expect(ledger(back)).toEqual(ledger(game));
  });
});

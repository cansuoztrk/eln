import { describe, expect, it } from "vitest";
import { DEFAULT_ROAD_TYPE, LINE_VEHICLES, ROAD_TYPES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { TRAFFIC, TRANSIT } from "../src/game/sim/balance";
import { deserializeGame, exportSave, importSave, SAVE_VERSION, serializeGame, type SaveGame } from "../src/game/save/serialize";
import { packHousehold } from "../src/game/sim/serialize";
import v1Text from "./fixtures/save-v1.json?raw";
import v2Text from "./fixtures/save-v2.json?raw";
import expectedV2 from "./fixtures/save-v2.expected.json";
import { busCorridor } from "./helpers";

/**
 * `fixtures/save-v2.json` Aşama 2 kodunda (3d1263f) üretildi: sürüm 1 kaydı açıldı, eski
 * kasabanın güneyine yollu bir mahalle (yol, 9 konut, dükkânlar, ofis, hat ve boru) kuruldu,
 * vergiler değiştirildi ve şehir 40 gün oynatıldı. `save-v2.expected.json` o anki gerçek
 * değerlerdir (Aşama 2 kodunun kendi sayımı).
 */

const roadTypes = (g: Game) => new Set(Array.from(g.world.road).filter((r) => r !== 0));
const count = (a: Uint8Array) => a.reduce((n, v) => n + (v ? 1 : 0), 0);

/** Kaydedilip yüklenince birebir aynı kalması gereken her şey (ulaşım dahil). */
const state = (g: Game) => ({
  minutes: g.sim.time.minutes,
  money: g.economy.money,
  ledger: g.economy.ledger.length,
  households: [...g.sim.city.households.values()].map(packHousehold),
  account: g.sim.city.account,
  rng: g.sim.city.rng.state,
  transit: g.sim.transit.saveState(),
  traffic: g.sim.traffic.saveState(),
  routing: Array.from(g.sim.transport.routingFactors()),
});

/** Otobüs hatlı koridorda üç gün oynar, kaydeder, iki yoldan yükler ve iki gün daha sürdürür. */
function roundTrip(): void {
  const { g, west, mid, east } = busCorridor();
  const r = g.createLine({ mode: "bus", stops: [west.id, mid.id, east.id], loop: false, headway: 20, name: "Sahil hattı" });
  expect(r.ok, r.message).toBe(true);
  const id = r.line!.id;
  g.setFare("bus", 1.5);
  g.sim.setSpeed(2);
  g.sim.advanceDays(3);
  // Kaydedilecek ulaşım durumu gerçekten dolu.
  expect(g.sim.transit.lastDay.get(id)!.riders).toBeGreaterThan(0);
  expect(g.sim.transit.crowding.size).toBeGreaterThan(0);
  expect(g.sim.traffic.factors.size).toBeGreaterThan(0);
  expect(g.sim.traffic.history.length).toBe(3);
  expect(g.sim.city.account.busFares).toBeGreaterThan(0);
  const save = serializeGame(g, null);
  expect(save.version).toBe(SAVE_VERSION);
  // Biçim Aşama 4'te sürüm 4 oldu (raylar, tüneller, raylı hatlar: tests/save-v4.test.ts); Aşama 3
  // alanları aynen yazılır ve okunur.
  expect(SAVE_VERSION).toBe(4);
  // Geçici veri kayda girmez: yalnızca hatlar, ücretler, kalabalık, son gün, çarpanlar, geçmiş.
  // Sürüm 4 istasyonların ölçülmüş son gününü de yazar (kalabalık ve saatlik akış; yeniden
  // hesaplanamaz, ertesi günün binişini etkiler).
  expect(Object.keys(save.sim!.transit!).sort()).toEqual(["crowding", "fares", "lastDay", "lines", "nextLineId", "stationCrowding", "stationDay"]);
  expect(Object.keys(save.sim!.traffic!).sort()).toEqual(["factors", "history"]);
  const fromDb = deserializeGame(structuredClone(save)).game;
  const fromFile = deserializeGame(importSave(exportSave(save))).game;
  for (const b of [fromDb, fromFile]) {
    expect(state(b)).toEqual(state(g));
    expect(b.sim.transit.lines[0].name).toBe("Sahil hattı");
    expect(b.sim.transit.fares.bus).toBe(1.5);
    // Plan yükleme anında (duraklar henüz çalışmıyorken) sorulsa bile ilk şebeke çözümünden sonra geçerlidir.
    expect(b.sim.transit.planOf(id)!.ok).toBe(false);
    b.sim.ensureFresh();
    expect(b.sim.transit.planOf(id)!.ok).toBe(true);
  }
  // Kayıttan devam eden oyun, hiç kaydedilmemiş oyunla birebir aynı ilerler.
  g.sim.advanceDays(2);
  fromFile.sim.advanceDays(2);
  expect(state(fromFile)).toEqual(state(g));
  expect(fromFile.economy.ledger).toEqual(g.economy.ledger);
  g.sim.refresh();
  fromFile.sim.refresh();
  expect(fromFile.sim.totals).toEqual(g.sim.totals);
  expect(fromFile.sim.traffic.overview(8)).toEqual(g.sim.traffic.overview(8));
}

describe("kayıt sürümü 3", () => {
  it("sürüm 2 kaydı (Aşama 2) eksiksiz açılır: yollar şehir yolu olur; köprü, hat ve tıkanıklık yoktur", () => {
    const raw = JSON.parse(v2Text);
    expect(raw.version).toBe(2);
    expect(raw.world.bridge).toBeUndefined();
    expect(raw.sim.transit).toBeUndefined();
    const { game, camera, fromVersion } = deserializeGame(importSave(v2Text));
    expect(fromVersion).toBe(2);
    expect(game.meta.seed).toBe(expectedV2.seed);
    expect(game.meta.size).toBe(expectedV2.size);
    expect(game.meta.difficulty).toBe(expectedV2.difficulty);
    expect(game.meta.playTimeSec).toBe(expectedV2.playTimeSec);
    expect(game.economy.money).toBe(expectedV2.money);
    expect(game.economy.ledger.length).toBe(expectedV2.ledger);
    expect(camera).toEqual(expectedV2.camera);
    const buildings = [...game.world.buildings.values()].map((b) => ({ id: b.id, defId: b.defId, x: b.x, z: b.z, rot: b.rot, level: b.level }));
    expect(buildings).toEqual(expectedV2.buildings);
    // Aşama 2'de her yol aynıydı: hepsi şehir yolu olarak açılır.
    expect(count(game.world.road)).toBe(expectedV2.roadTiles);
    expect([...roadTypes(game)]).toEqual([DEFAULT_ROAD_TYPE]);
    expect(count(game.world.bridge)).toBe(0);
    expect(count(game.world.power)).toBe(expectedV2.powerTiles);
    expect(count(game.world.pipes)).toBe(expectedV2.pipeTiles);
    // Şehir simülasyonu olduğu gibi.
    expect(game.sim.time.minutes).toBe(expectedV2.minutes);
    expect(game.sim.time.speed).toBe(expectedV2.speed);
    expect(game.sim.city.taxes).toEqual(expectedV2.taxes);
    expect(game.sim.city.rng.state).toBe(expectedV2.rng);
    expect([...game.sim.city.households.values()].map(packHousehold)).toEqual(raw.sim.households);
    expect(game.sim.city.reports.length).toBe(expectedV2.reports);
    expect(game.sim.city.samples).toEqual(raw.sim.samples);
    game.sim.refresh();
    expect(game.sim.totals.population).toBe(expectedV2.population);
    expect(game.sim.totals.households).toBe(expectedV2.households);
    expect(game.sim.totals.employed).toBe(expectedV2.employed);
    // Ulaşım bölümü yok: hatsız, varsayılan ücretlerle, tıkanıklıksız başlar.
    expect(game.sim.transit.lines).toEqual([]);
    expect(game.sim.transit.fares).toEqual(TRANSIT.defaultFare);
    expect(game.sim.traffic.factors.size).toBe(0);
    expect(game.sim.traffic.history).toEqual([]);
    expect(game.sim.transport.routingFactors().every((f) => f === 1)).toBe(true);
  });

  it("Aşama 2 şehri yeni kurallarla sürer: yolu olan mahalle işe gider, yolsuz evlerin çalışanları işe ulaşamaz; yapı ya da hane silinmez", () => {
    const { game } = deserializeGame(importSave(v2Text));
    const net = game.sim.transport;
    // Eski kasabanın konutları (1–5) yola değmez; yeni mahalleninkiler yolun iki yanında.
    const homes = [...game.world.buildings.values()].filter((b) => game.sim.city.profileOf(b).residentialCapacity > 0);
    const oldTown = homes.filter((b) => b.id <= 5);
    const newTown = homes.filter((b) => b.id > 14);
    expect(oldTown.length).toBe(5);
    expect(newTown.length).toBe(13);
    for (const b of oldTown) expect(net.accessOf(b.id)).toBeNull();
    for (const b of newTown) expect(net.accessOf(b.id)).not.toBeNull();
    const oldIds = new Set(oldTown.map((b) => b.id));
    const households = () => [...game.sim.city.households.values()];
    const oldWorkers = households()
      .filter((h) => oldIds.has(h.home))
      .reduce((n, h) => n + h.jobs.length, 0);
    expect(oldWorkers).toBeGreaterThan(0);
    const before = game.sim.city.households.size;
    let lost = 0;
    game.events.on("accessLost", (p) => (lost += p.workers));
    game.sim.advanceHours(1);
    // İlk saatte bağlantısı olmayan işler bırakılır ve bunu bildiren olay gelir.
    expect(lost).toBeGreaterThanOrEqual(oldWorkers);
    for (const h of households()) {
      for (const j of h.jobs) {
        expect(net.accessOf(h.home)).not.toBeNull();
        expect(net.accessOf(j)).not.toBeNull();
      }
    }
    const oldWorkforce = households()
      .filter((h) => oldIds.has(h.home))
      .reduce((n, h) => n + h.workers, 0);
    expect(game.sim.employment.unreachable).toBeGreaterThanOrEqual(oldWorkforce);
    expect(game.sim.totals.employed).toBeGreaterThan(0);
    expect(game.world.buildings.size).toBe(expectedV2.buildings.length);
    expect(game.sim.city.households.size).toBeLessThanOrEqual(before);
    // Gün sonları yeni sistemlerle çalışır: yolculuklar ve trafik geçmişi oluşur.
    game.sim.advanceDays(3);
    const day = game.sim.traffic.history[game.sim.traffic.history.length - 1];
    expect(day).toBeDefined();
    expect(day.walk + day.car + day.taxi + day.transit).toBeGreaterThan(0);
    expect(game.world.buildings.size).toBe(expectedV2.buildings.length);
  });

  it("sürüm 1 kaydı da açılır: yollar şehir yolu, köprü ve hat yok", () => {
    const { game, fromVersion } = deserializeGame(importSave(v1Text));
    expect(fromVersion).toBe(1);
    expect([...roadTypes(game)]).toEqual([DEFAULT_ROAD_TYPE]);
    expect(count(game.world.bridge)).toBe(0);
    expect(game.sim.transit.lines).toEqual([]);
    expect(game.sim.traffic.factors.size).toBe(0);
    game.sim.advanceDays(2);
    expect(game.sim.traffic.history.length).toBe(2);
  });

  it("hat, ücret, kalabalık, hat günü, tıkanıklık çarpanı ve trafik geçmişi kaydedilir; kaydet → yükle → devam birebir aynı", () => {
    // Küçük kasabada tıkanıklık ve otobüs kalabalığı oluşsun diye bu test boyunca şehir yolunun
    // şerit kapasitesi ve otobüs kapasitesi düşürülür (katalog test sonunda geri yüklenir).
    const lane = ROAD_TYPES[DEFAULT_ROAD_TYPE] as { laneCapacity: number };
    const bus = LINE_VEHICLES.bus as { capacity: number };
    const saved = [lane.laneCapacity, bus.capacity];
    lane.laneCapacity = 40;
    // Aşama 4.7: tercih profilleriyle (tutumlu yolcu pahalı bileti daha çok tartar) 3 kişilik
    // otobüs en yoğun saatte dolmuyordu; kalabalığın kayda girdiğini sınamak için 2 kişilik.
    bus.capacity = 2;
    try {
      roundTrip();
    } finally {
      [lane.laneCapacity, bus.capacity] = saved;
    }
  });

  it("bozuk ulaşım bölümü oyunu çökertmez: geçersiz hat, ücret, çarpan, geçmiş, yol türü ve köprü kayıtları ayıklanır", () => {
    const { g, west, east, homes } = busCorridor({ perHome: 4 });
    const r = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false });
    expect(r.ok).toBe(true);
    const id = r.line!.id;
    g.sim.advanceDays(1);
    const save = structuredClone(serializeGame(g, null)) as SaveGame;
    const transit = save.sim!.transit as unknown as Record<string, unknown[] | unknown>;
    const lines = transit.lines as unknown[];
    lines.push({ id, mode: "bus", stops: [east.id, west.id] }); // aynı kimlik
    lines.push({ id: 77, mode: "teleferik", stops: [west.id, east.id] }); // bilinmeyen tür
    lines.push({ id: 78, mode: "bus", stops: [homes[0].id, west.id, east.id], headway: 999 }); // konut durak değildir
    lines.push("hat");
    transit.fares = { bus: -3, ferry: 1e9 };
    transit.crowding = [[id, Number.NaN], [999, 2], "x"];
    transit.lastDay = [[id, { riders: -5, revenue: "çok" }], [999, { riders: 4 }]];
    const traffic = save.sim!.traffic as unknown as Record<string, unknown>;
    traffic.factors = [[-1, 2], [5, Number.NaN], [6, 0.5], [7, 99], "x"];
    traffic.history = [{ t: "dün" }, 5, { t: 1440, car: -4, congested: 7 }];
    const w = g.world;
    const roadTile = 10 * w.width + 20;
    const grass = 30 * w.width + 30;
    expect(w.road[roadTile]).not.toBe(0);
    expect(w.road[grass]).toBe(0);
    save.world.road[roadTile] = 9;
    save.world.bridge![grass] = 1;
    const { game } = deserializeGame(save);
    const t = game.sim.transit;
    expect(t.lines.map((l) => l.id)).toEqual([id, 78]);
    // Durak olmayan yapı hattan çıkarılır, hat kalan duraklarla sürer; aralık sınırlara çekilir.
    const l78 = t.lineOf(78)!;
    expect(l78.stops).toEqual([west.id, east.id]);
    expect(l78.headway).toBe(TRANSIT.headways[TRANSIT.headways.length - 1]);
    // Kayıtta olmayan (raylı) türlerin ücreti varsayılan kalır.
    expect(t.fares).toEqual({ ...TRANSIT.defaultFare, bus: 0, ferry: TRANSIT.maxFare.ferry });
    expect([...t.crowding.keys()]).toEqual([]);
    expect(t.lastDay.get(id)).toEqual({ riders: 0, carried: 0, unserved: 0, revenue: 0, cost: 0, peak: 0 });
    expect(t.lastDay.has(999)).toBe(false);
    expect([...game.sim.traffic.factors.entries()]).toEqual([[7, TRAFFIC.maxFactor]]);
    expect(game.sim.traffic.history).toEqual([
      { t: 1440, walk: 0, car: 0, taxi: 0, transit: 0, vehicleTrips: 0, busRuns: 0, avgMinutes: 0, vehicleKm: 0, avgSpeed: 0, congested: 1, busRiders: 0, ferryRiders: 0, unserved: 0 },
    ]);
    expect(game.world.road[roadTile]).toBe(DEFAULT_ROAD_TYPE);
    expect(game.world.bridge[grass]).toBe(0);
    // Ayıklanan kayıtla oyun sürer.
    game.sim.advanceDays(1);
    expect(t.planOf(id)!.ok).toBe(true);
    expect(t.planOf(78)!.ok).toBe(true);
    // Var olmayan kesimin çarpanı ilk gün sonunda düşer.
    expect(game.sim.traffic.factors.has(7)).toBe(false);
  });
});

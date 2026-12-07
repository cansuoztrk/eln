import { describe, expect, it } from "vitest";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, SAVE_VERSION, serializeGame, type SaveGame } from "../src/game/save/serialize";
import { packHousehold } from "../src/game/sim/serialize";
import { busCorridor, channel, flatGame, railCorridor, road } from "./helpers";

/**
 * Kayıt sürümü 4 (Aşama 4): ray ve tünel katmanları, raylı hatlar (satın alınmış araçlar), raylı
 * ücretler ve istasyonların ölçülmüş son günü kaydedilir; kaydet → yükle → devam kesintisiz
 * devamla birebir aynıdır. Bozuk ray kayıtları ayıklanır, sürüm 3 kayıtları raysız açılır.
 */

const T = TRACK_BY_KEY;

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
  rng: g.sim.city.rng.state,
  transit: g.sim.transit.saveState(),
  traffic: g.sim.traffic.saveState(),
  routing: Array.from(g.sim.transport.routingFactors()),
});

const count = (a: Uint8Array) => a.reduce((n, v) => n + (v ? 1 : 0), 0);

describe("kayıt sürümü 4", () => {
  it("raylar, tüneller, raylı hatlar, ücretler ve istasyon günleri kaydedilir; kaydet → yükle → devam birebir aynı", () => {
    const { g, tramWest, tramEast, metroWest, metroEast } = railCorridor();
    const tram = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 3, headway: 10, name: "Sahil tramvayı" });
    expect(tram.ok, tram.message).toBe(true);
    const metro = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 2, headway: 6 });
    expect(metro.ok, metro.message).toBe(true);
    const tramId = tram.line!.id;
    const metroId = metro.line!.id;
    g.setFare("tram", 1.25);
    g.setFare("metro", 2);
    g.sim.setSpeed(2);
    g.sim.advanceDays(3);
    // Kaydedilecek durum gerçekten dolu: raylı hatlar yolcu taşıdı, istasyonlar ölçüldü.
    const riders = (id: number) => g.sim.transit.lastDay.get(id)?.riders ?? 0;
    expect(riders(tramId) + riders(metroId)).toBeGreaterThan(0);
    expect(g.sim.transit.stationDay.size).toBeGreaterThan(0);
    expect(count(g.world.track)).toBe(54);
    expect(count(g.world.tunnel)).toBe(54);

    const save = serializeGame(g, null);
    expect(save.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(4);
    const fromDb = deserializeGame(structuredClone(save)).game;
    const fromFile = deserializeGame(importSave(exportSave(save))).game;
    for (const b of [fromDb, fromFile]) {
      expect(layers(b)).toEqual(layers(g));
      expect(state(b)).toEqual(state(g));
      const lines = b.sim.transit.lines;
      expect(lines.map((l) => [l.mode, l.vehicles])).toEqual([
        ["tram", 3],
        ["metro", 2],
      ]);
      expect(lines[0].name).toBe("Sahil tramvayı");
      expect(b.sim.transit.fares.tram).toBe(1.25);
      expect(b.sim.transit.fares.metro).toBe(2);
      b.sim.ensureFresh();
      expect(b.sim.transit.planOf(tramId)!.ok).toBe(true);
      expect(b.sim.transit.planOf(metroId)!.ok).toBe(true);
    }
    // Kayıttan devam eden oyun, hiç kaydedilmemiş oyunla birebir aynı ilerler.
    g.sim.advanceDays(2);
    fromFile.sim.advanceDays(2);
    expect(state(fromFile)).toEqual(state(g));
    expect(fromFile.economy.ledger).toEqual(g.economy.ledger);
    g.sim.refresh();
    fromFile.sim.refresh();
    expect(fromFile.sim.totals).toEqual(g.sim.totals);
  });

  it("ray köprüsü ve yol üstü geçit kaydedilir", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    channel(g, 20, 24);
    road(g, 10, 5, 10, 40);
    const r = g.buildTrack(5, 20, 40, 20, T.commuter.id);
    expect(r.ok, r.message).toBe(true);
    const bridged = count(g.world.trackBridge);
    expect(bridged).toBeGreaterThan(0);
    const viaduct = g.world.track[g.world.idx(10, 20)] !== 0 && g.world.road[g.world.idx(10, 20)] !== 0;
    expect(viaduct).toBe(true);
    const back = deserializeGame(importSave(exportSave(serializeGame(g, null)))).game;
    expect(layers(back)).toEqual(layers(g));
    expect(count(back.world.trackBridge)).toBe(bridged);
    expect(back.world.road[back.world.idx(10, 20)]).toBe(g.world.road[g.world.idx(10, 20)]);
  });

  it("bozuk ray ve tünel kayıtları oyunu çökertmez: tanınmayan tür, yanlış düzey, tek yönlü bağlantı ve raysız köprü ayıklanır", () => {
    const g = flatGame({ size: 32, money: 50_000_000 });
    expect(g.buildTrack(4, 10, 20, 10, T.commuter.id).ok).toBe(true);
    expect(g.buildTrack(4, 14, 20, 14, T.metro.id).ok).toBe(true);
    const save = serializeGame(g, null) as SaveGame;
    const w = g.world;
    const i = (x: number, z: number) => w.idx(x, z);
    const sw = save.world;
    // 1) Tanınmayan ray türü: kare ve komşularının ona giden bağlantısı silinir.
    sw.track![i(12, 10)] = 99;
    // 2) Yanlış düzey: tünel katmanında yer üstü türü.
    sw.tunnel![i(8, 14)] = T.tram.id;
    // 3) Tek yönlü bağlantı: kuzeyde ray yok.
    sw.trackLink![i(6, 10)] |= 1 << 0;
    // 4) Raysız köprü kodu.
    sw.trackBridge![i(3, 3)] = 1;
    // 5) Yer üstü katmanında metro türü.
    sw.track![i(2, 2)] = T.metro.id;
    sw.trackLink![i(2, 2)] = 0xff;
    const b = deserializeGame(importSave(exportSave(save))).game;
    const bw = b.world;
    expect(bw.track[i(12, 10)]).toBe(0);
    expect(bw.trackLink[i(12, 10)]).toBe(0);
    expect(bw.trackLink[i(11, 10)] & (1 << 2)).toBe(0);
    expect(bw.trackLink[i(13, 10)] & (1 << 6)).toBe(0);
    expect(bw.tunnel[i(8, 14)]).toBe(0);
    expect(bw.tunnelLink[i(7, 14)] & (1 << 2)).toBe(0);
    expect(bw.tunnelLink[i(9, 14)] & (1 << 6)).toBe(0);
    expect(bw.trackLink[i(6, 10)]).toBe((1 << 2) | (1 << 6));
    expect(bw.trackBridge[i(3, 3)]).toBe(0);
    expect(bw.track[i(2, 2)]).toBe(0);
    expect(bw.trackLink[i(2, 2)]).toBe(0);
    // Sağlam kareler olduğu gibi.
    expect(bw.track[i(5, 10)]).toBe(T.commuter.id);
    expect(bw.tunnel[i(15, 14)]).toBe(T.metro.id);
    // Ayıklanmış dünya yeniden kaydedilip açılabilir.
    const again = deserializeGame(importSave(exportSave(serializeGame(b, null)))).game;
    expect(layers(again)).toEqual(layers(b));
  });

  it("sürüm 3 biçimindeki kayıt raysız açılır; otobüs hattı araç sayısını sefer aralığından hesaplar", () => {
    // Sürüm 3 kodu ray katmanlarını ve hatların araç sayısını yazmazdı: bu alanlar çıkarılır.
    const { g, west, east } = busCorridor();
    const r = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 15 });
    expect(r.ok, r.message).toBe(true);
    g.sim.advanceDays(1);
    const save = JSON.parse(exportSave(serializeGame(g, null)));
    save.version = 3;
    for (const k of ["track", "trackLink", "trackBridge", "tunnel", "tunnelLink"]) delete save.world[k];
    for (const l of save.sim.transit.lines) delete l.vehicles;
    delete save.sim.transit.stationCrowding;
    delete save.sim.transit.stationDay;
    const { game: b, fromVersion } = deserializeGame(importSave(JSON.stringify(save)));
    expect(fromVersion).toBe(3);
    for (const a of Object.values(layers(b))) expect(a.every((v) => v === 0)).toBe(true);
    expect(b.sim.transit.lines[0].vehicles).toBe(0);
    expect(b.sim.transit.stationDay.size).toBe(0);
    b.sim.ensureFresh();
    expect(b.sim.transit.planOf(r.line!.id)!.ok).toBe(true);
    b.sim.advanceDays(1);
    expect(b.sim.transit.lastDay.get(r.line!.id)).toBeDefined();
  });
});

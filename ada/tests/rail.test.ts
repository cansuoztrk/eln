import { describe, expect, it } from "vitest";
import { isBuildingAvailable } from "../src/game/catalog/availability";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { RAIL_MODES, RAIL_VEHICLES, STOP_SPACING_RATIO, TRACK_BY_KEY, VIADUCT_COST_PER_TILE, stepMeters, trainLengthM, vehicleFits } from "../src/game/catalog/rail";
import { BRIDGE_TYPE_ORDER, BRIDGE_TYPES, MODES, bridgeTypeOf } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { applyTrack, planTrack, trackPath } from "../src/game/rules/rail";
import { profileLimitKmh, profilePeakKmh, railState, segmentSeconds, speedProfile, stateTile, stationOf, stationPlatforms } from "../src/game/transport/RailNetwork";
import { planHeadwayAt, planRunsPerDay, vehiclesAt } from "../src/game/transport/lines";
import type { Building } from "../src/game/world/world";
import { channel, flatGame, line, place, road, utilities } from "./helpers";

/**
 * Aşama 4: ortak raylı sistem çekirdeği. Çizim kuralları (viraj, kavşak, kesişme, yol ve su),
 * yönlü rota, gerçek hız profili, peronlar, depolar ve hat planı. Kapalı bir biçimin yapıları
 * inşa menüsünde yoktur ve oyun kurulmalarına izin vermez (son test biçimi geçici olarak kapatır).
 */
const setOpen = (m: "tram", on: boolean) => ((MODES[m] as { available: boolean }).available = on);

const T = TRACK_BY_KEY;

function track(g: Game, type: number, ax: number, az: number, bx: number, bz: number): void {
  const r = g.buildTrack(ax, az, bx, bz, type as never);
  if (!r.ok) throw new Error(`ray ${ax},${az} → ${bx},${bz}: ${r.message}`);
}

function mask(g: Game, level: 0 | 1, x: number, z: number): number {
  return g.world.trackMask(level, g.world.idx(x, z));
}

const E = 1 << 2;
const W = 1 << 6;

describe("ray kataloğu", () => {
  it("araç–ray uyumu veriden gelir: hızlı tren metro ve tramvay rayına giremez", () => {
    const hsr = RAIL_VEHICLES.highSpeedRail;
    for (const k of ["metro", "tram", "tramSingle", "taxiway", "runway"] as const) expect(vehicleFits(hsr, T[k].id), k).toBe(false);
    expect(vehicleFits(hsr, T.highSpeed.id)).toBe(true);
    expect(vehicleFits(RAIL_VEHICLES.metro, T.commuter.id)).toBe(false);
    expect(vehicleFits(RAIL_VEHICLES.tram, T.tramSingle.id)).toBe(true);
    expect(vehicleFits(RAIL_VEHICLES.tram, T.metro.id)).toBe(false);
    // Bir aracın bütün rayları aynı ailede ve aynı düzeyde.
    for (const m of RAIL_MODES) {
      const tracks = RAIL_VEHICLES[m].tracks.map((k) => T[k]);
      expect(new Set(tracks.map((t) => `${t.family}:${t.level}`)).size, m).toBe(1);
    }
  });

  it("her raylı biçimin durak yapıları o biçim için istasyondur ve tren boyu peronlarına sığar", () => {
    for (const m of RAIL_MODES) {
      expect(MODES[m].stopBuildings.length, m).toBeGreaterThan(0);
      for (const id of MODES[m].stopBuildings) {
        const def = getBuildingDef(id);
        expect(def.station?.modes, `${m} → ${id}`).toContain(m);
        // En uzun kenar (ya da alt) peron tren boyunu taşıyabilir.
        expect(Math.max(...def.size) * 100, `${id} peronu`).toBeGreaterThanOrEqual(trainLengthM(RAIL_VEHICLES[m]));
      }
    }
  });
});

describe("ray çizim kuralları", () => {
  it("düz banliyö hattı: kare başına bedel, iki yönlü bağlantılar, uçlar tampon", () => {
    const g = flatGame({ money: 50_000_000 });
    const plan = g.planTrack(5, 10, 15, 10, T.commuter.id);
    expect(plan.ok).toBe(true);
    expect(plan.newTiles).toBe(11);
    expect(plan.cost).toBe(11 * T.commuter.costPerTile);
    const before = g.economy.money;
    track(g, T.commuter.id, 5, 10, 15, 10);
    expect(g.economy.money).toBe(before - plan.cost);
    expect(mask(g, 0, 5, 10)).toBe(E);
    expect(mask(g, 0, 10, 10)).toBe(E | W);
    expect(mask(g, 0, 15, 10)).toBe(W);
    // Aynı güzergâh ikinci kez: yapılacak bir şey yok.
    expect(g.planTrack(5, 10, 15, 10, T.commuter.id).reason).toMatch(/zaten/);
  });

  it("viraj sınırı: banliyö bir karede en çok 45°, tramvay 90° döner", () => {
    const g = flatGame({ money: 50_000_000 });
    track(g, T.commuter.id, 5, 10, 15, 10);
    const sharp = g.planTrack(15, 10, 15, 20, T.commuter.id);
    expect(sharp.ok).toBe(false);
    expect(sharp.reason).toMatch(/Viraj çok keskin: .* en çok 45° döner/);
    // Düz + çapraz (tek 45° kırılma) olur.
    const soft = g.planTrack(5, 30, 20, 35, T.commuter.id);
    expect(soft.ok).toBe(true);
    track(g, T.commuter.id, 5, 30, 20, 35);
    expect(mask(g, 0, 15, 30)).toBe(W | (1 << 3));
    // Tramvay 90° döner.
    track(g, T.tram.id, 5, 20, 12, 20);
    expect(g.planTrack(12, 20, 12, 26, T.tram.id).ok).toBe(true);
  });

  it("pist düz olmalı; taksi yolu piste kavşakla bağlanır", () => {
    const g = flatGame({ money: 50_000_000 });
    const bent = planTrack(g.world, trackPath(5, 10, 20, 14), T.runway.id, 1e9, true);
    expect(bent.ok).toBe(false);
    expect(bent.reason).toMatch(/Pist düz olmalı/);
    const runway = planTrack(g.world, trackPath(5, 10, 20, 10), T.runway.id, 1e9, true);
    expect(runway.ok).toBe(true);
    applyTrack(g.world, runway);
    // Taksi yolu pistin ortasına dik bağlanır (pist karesindeki kavşakta izin taksi yolundan gelir).
    const taxi = planTrack(g.world, trackPath(12, 10, 12, 14), T.taxiway.id, 1e9, true);
    expect(taxi.ok).toBe(true);
  });

  it("çapraz iki ray birbirini kesemez; başka aileden raya bağlanılmaz", () => {
    const g = flatGame({ money: 50_000_000 });
    track(g, T.commuter.id, 20, 20, 23, 23);
    const cross = g.planTrack(23, 20, 20, 23, T.commuter.id);
    expect(cross.ok).toBe(false);
    expect(cross.reason).toBe("Çapraz iki ray birbirini kesemez.");
    track(g, T.tram.id, 5, 5, 10, 5);
    const other = g.planTrack(8, 3, 8, 8, T.commuter.id);
    expect(other.ok).toBe(false);
    expect(other.reason).toMatch(/Burada başka türde bir ray var \(Tramvay hattı\)/);
    // Metro tüneli ayrı düzeydedir: yüzeydeki rayın altından geçer.
    expect(g.planTrack(8, 3, 8, 8, T.metro.id).ok).toBe(true);
  });

  it("ray yapının içinden geçmez, rayın üstüne yapı kurulmaz", () => {
    const g = flatGame({ money: 50_000_000 });
    place(g, "house", 30, 5);
    const r = g.planTrack(28, 5, 33, 5, T.commuter.id);
    expect(r.ok).toBe(false);
    expect(r.reason).toBe("Ray bir yapının içinden geçemez.");
    track(g, T.commuter.id, 28, 9, 33, 9);
    const c = g.checkBuilding("house", 30, 9, 0);
    expect(c.ok).toBe(false);
    expect(c.reason).toBe("Rayın üzerine yapı kurulamaz.");
  });

  it("yol: tramvay yolu paylaşır, demiryolu yolu yalnızca düz bir geçitle aşar, metro altından geçer", () => {
    const g = flatGame({ money: 50_000_000 });
    road(g, 5, 15, 5, 25);
    road(g, 10, 15, 10, 25);
    // Banliyö yolu dik kesen düz geçit: ek geçit bedeli.
    const over = g.planTrack(2, 20, 8, 20, T.commuter.id);
    expect(over.ok).toBe(true);
    expect(over.viaductTiles).toBe(1);
    expect(over.cost).toBe(7 * T.commuter.costPerTile + VIADUCT_COST_PER_TILE);
    track(g, T.commuter.id, 2, 20, 8, 20);
    // Yolda biten ya da yolda dönen demiryolu olmaz.
    expect(g.planTrack(2, 22, 5, 22, T.commuter.id).reason).toMatch(/yalnızca düz bir geçitle/);
    // Tramvay yolun üstünde (aynı kare) gider.
    const tram = g.planTrack(10, 15, 10, 25, T.tram.id);
    expect(tram.ok).toBe(true);
    expect(tram.tiles.every((t) => t.form === "street")).toBe(true);
    expect(tram.cost).toBe(11 * T.tram.costPerTile);
    // Metro tüneli yola bakmaz.
    expect(g.planTrack(2, 24, 8, 24, T.metro.id).ok).toBe(true);
    // Yol, demiryolunun düz kesiminin altından geçer (geçit bedeli yola eklenir), virajın altından geçmez.
    const plain = g.planRoad(14, 30, 14, 32);
    const under = g.planRoad(3, 19, 3, 21);
    expect(under.ok).toBe(true);
    expect(under.cost).toBe(plain.cost + VIADUCT_COST_PER_TILE);
    track(g, T.commuter.id, 20, 30, 30, 35);
    const curve = g.planRoad(25, 28, 25, 32);
    expect(curve.ok).toBe(false);
    expect(curve.reason).toMatch(/yalnızca düz bir kesiminin altından/);
  });

  it("su: ray köprüsü düz ve iki ucu karada; köprü türü açıklığa göre seçilir; kaldırınca bütün açıklık gider", () => {
    const g = flatGame({ money: 50_000_000 });
    channel(g, 20, 23);
    const plan = g.planTrack(16, 30, 27, 30, T.commuter.id);
    expect(plan.ok).toBe(true);
    expect(plan.bridges.length).toBe(1);
    const span = plan.bridgeTiles;
    expect(span).toBeGreaterThanOrEqual(3);
    const type = BRIDGE_TYPE_ORDER.find((b) => BRIDGE_TYPES[b].maxSpan >= span)!;
    expect(plan.bridges[0].type).toBe(type);
    expect(plan.cost).toBe(12 * T.commuter.costPerTile + span * BRIDGE_TYPES[type].costPerTile);
    track(g, T.commuter.id, 16, 30, 27, 30);
    const w = g.world;
    expect(bridgeTypeOf(w.trackBridge[w.idx(21, 30)])).toBe(type);
    // Çapraz geçiş olmaz; metro suyun altından tünelle geçer.
    expect(g.planTrack(14, 32, 26, 44, T.commuter.id).reason).toMatch(/düz bir çizgide/);
    expect(g.planTrack(16, 40, 27, 40, T.metro.id).ok).toBe(true);
    expect(g.planTrack(16, 42, 27, 42, T.metro.id).bridges.length).toBe(0);
    // Ortasından kaldırılan köprünün tamamı kalkar; kıyıdaki rayın köprüye bakan bağlantısı silinir.
    const removal = g.planTrackRemoval(21, 30, 21, 30, 0);
    expect(removal.tiles.length).toBe(span);
    expect(removal.bridgeTiles).toBe(span);
    const r = g.removeTrack(21, 30, 21, 30, 0);
    expect(r.ok).toBe(true);
    expect(w.trackBridge.some((v) => v !== 0)).toBe(false);
    expect(mask(g, 0, 16, 30) & E).toBe(E);
    const shoreEast = plan.tiles.findIndex((t) => t.form === "bridge") - 1;
    const shore = plan.tiles[shoreEast];
    expect(mask(g, 0, shore.x, shore.z) & E).toBe(0);
  });

  it("kaldırma: iade yarı değer, komşu bağlantılar ve zemin kilitleri temizlenir", () => {
    const g = flatGame({ money: 50_000_000 });
    track(g, T.highSpeed.id, 5, 5, 25, 5);
    const value = 21 * T.highSpeed.costPerTile;
    const before = g.economy.money;
    const r = g.removeTrack(5, 5, 25, 5, 0);
    expect(r.ok).toBe(true);
    expect(g.economy.money - before).toBe(Math.round(value * 0.5));
    expect(g.world.track.some((v) => v !== 0)).toBe(false);
    expect(g.world.trackLink.some((v) => v !== 0)).toBe(false);
    expect(g.world.vertexLock.some((v) => v !== 0)).toBe(false);
    expect(g.removeTrack(5, 5, 25, 5, 0).ok).toBe(false);
  });
});

describe("yönlü rota ve hız profili", () => {
  it("kesim süresi kapalı biçimle aynı (üçgen ve yamuk profil)", () => {
    const a = 0.8;
    const b = 0.9;
    // Üçgen: hız sınırına ulaşılmaz.
    const vp = Math.sqrt((2 * a * b * 900) / (a + b));
    expect(segmentSeconds(0, 0, 40, a, b, 900)).toBeCloseTo(vp / a + vp / b, 9);
    // Yamuk: sınıra ulaşılır, arada sabit hız.
    const vm = 120 / 3.6;
    const t = vm / a + vm / b + (2200 - (vm * vm) / (2 * a) - (vm * vm) / (2 * b)) / vm;
    expect(segmentSeconds(0, 0, vm, a, b, 2200)).toBeCloseTo(t, 9);
  });

  it("düz hatta hız profili gerçek uzunluk, ivme ve hız sınırıyla hesaplanır; viraj yavaşlatır", () => {
    const g = flatGame({ money: 50_000_000 });
    track(g, T.commuter.id, 5, 10, 27, 10);
    const w = g.world;
    const veh = RAIL_VEHICLES.rail;
    const states: number[] = [];
    for (let x = 5; x <= 27; x++) states.push(railState(w.idx(x, 10), 2));
    const p = speedProfile(w, 0, veh, states);
    expect(p.meters).toBe(2200);
    const vm = Math.min(veh.maxSpeedKmh, T.commuter.maxSpeedKmh) / 3.6;
    expect(p.total).toBeCloseTo(segmentSeconds(0, 0, vm, veh.accel, veh.decel, 2200), 6);
    // 45° kırılmada düğüm hızı viraj sınırını aşmaz; çapraz adım 141,4 m.
    track(g, T.commuter.id, 5, 30, 20, 35);
    const bend: number[] = [];
    for (let x = 5; x <= 15; x++) bend.push(railState(w.idx(x, 30), 2));
    for (let k = 1; k <= 5; k++) bend.push(railState(w.idx(15 + k, 30 + k), 3));
    const q = speedProfile(w, 0, veh, bend);
    expect(q.meters).toBeCloseTo(1000 + 5 * stepMeters(3), 9);
    expect(q.v[10]).toBeLessThanOrEqual(T.commuter.curveSpeedKmh[0] / 3.6 + 1e-9);
  });

  it("tren yalnızca ileri gider; hızlı tren tramvay rayına giremez", () => {
    const g = flatGame({ money: 50_000_000 });
    track(g, T.commuter.id, 5, 10, 25, 10);
    const w = g.world;
    const rail = g.sim.transport.rail;
    const veh = RAIL_VEHICLES.rail;
    const from = railState(w.idx(10, 10), 2);
    const ahead = railState(w.idx(20, 10), 2);
    const behind = railState(w.idx(6, 10), 6);
    const res = rail.search(0, veh, new Map([[from, 0]]), new Set([ahead, behind]));
    expect([...res.keys()]).toEqual([ahead]);
    expect(res.get(ahead)!.states.map(stateTile)).toEqual(Array.from({ length: 11 }, (_, k) => w.idx(10 + k, 10)));
    track(g, T.tram.id, 5, 20, 25, 20);
    const t0 = railState(w.idx(6, 20), 2);
    const t1 = railState(w.idx(20, 20), 2);
    expect(rail.search(0, RAIL_VEHICLES.highSpeedRail, new Map([[t0, 0]]), new Set([t1])).size).toBe(0);
    expect(rail.search(0, RAIL_VEHICLES.tram, new Map([[t0, 0]]), new Set([t1])).size).toBe(1);
  });
});

/**
 * Banliyö senaryosu: x 6–40 boyunca z = 10'da banliyö rayı; iki tren istasyonu (arka cepheleri
 * raya bakar) ve aralarında bir tren deposu; ön cephelerde yol, yolun üstünde elektrik ve su.
 */
function commuterTown(opts: { depot?: boolean; power?: boolean } = {}): { g: Game; a: Building; b: Building; depot: Building | null } {
  const g = flatGame({ size: 64, money: 100_000_000 });
  utilities(g, 2, 2);
  road(g, 6, 13, 44, 13);
  track(g, T.commuter.id, 6, 10, 40, 10);
  if (opts.power !== false) {
    for (const kind of ["power", "water"] as const) {
      line(g, kind, 2, 5, 5, 5);
      line(g, kind, 5, 5, 5, 13);
      line(g, kind, 5, 13, 44, 13);
    }
  }
  const a = place(g, "train_station", 8, 11);
  const b = place(g, "train_station", 30, 11);
  const depot = opts.depot === false ? null : place(g, "rail_depot", 16, 11);
  g.sim.refresh();
  return { g, a, b, depot };
}

describe("istasyon, depo ve raylı hat planı", () => {
  it("gidiş-dönüş banliyö hattı: süre hız profilinden, araçlar satın alınır, sefer aralığı araçla sınırlı", () => {
    const { g, a, b } = commuterTown();
    const veh = RAIL_VEHICLES.rail;
    const before = g.economy.money;
    const r = g.createLine({ mode: "rail", stops: [a.id, b.id], loop: false, vehicles: 2 });
    expect(r.ok, r.message).toBe(true);
    expect(before - g.economy.money).toBe(2 * veh.price);
    const plan = g.sim.transit.plans().get(r.line!.id)!;
    expect(plan.ok).toBe(true);
    expect(plan.legs.length).toBe(2);
    // Peron: arka cephedeki dört ray karesinin ortası (x = 9 ve 31); 22 kare = 2.200 m.
    expect(plan.meters).toBe(4400);
    const vm = Math.min(veh.maxSpeedKmh, T.commuter.maxSpeedKmh) / 3.6;
    const leg = segmentSeconds(0, 0, vm, veh.accel, veh.decel, 2200) / 60;
    expect(plan.legs[0].minutes).toBeCloseTo(leg, 6);
    expect(plan.cycle).toBeCloseTo(2 * leg + 2 * veh.dwellMinutes, 6);
    expect(plan.rail!.depots.length).toBe(1);
    expect(plan.fleet).toBe(2);
    expect(plan.needed).toBe(1);
    expect(plan.vehicles).toBe(1);
    expect(plan.headway).toBe(15);
    // Uçlarda geri döner: ikinci bacak ters yönde.
    expect(plan.legs[1].tiles[0]).toBe(plan.legs[0].tiles[plan.legs[0].tiles.length - 1]);
    // Günlük gider: araç gideri + çekiş elektriği (sefer × km × kWh bedeli); elektrik banliyönün kendi kaleminde.
    const daily = g.sim.transit.daily();
    expect(daily.railOperating).toBeGreaterThan(0);
    expect(daily.railEnergy).toBeGreaterThan(0);
    expect(daily.tractionEnergy).toBe(0);
    // Ray ve istasyon bakımı demiryolu altyapısı kalemiyle ay hesabına girer.
    const rates = g.sim.finance.rates(30);
    expect(rates.railInfra).toBeGreaterThan(0);
    expect(rates.trackUpkeep).toBe(0);
  });

  it("durak aralığı: yakın istasyonlar arasında tren hızlanamaz; eşik aracın ivme, fren ve hızından doğar", () => {
    const { g, a, b } = commuterTown();
    const c = place(g, "train_station", 12, 11);
    g.sim.refresh();
    const veh = RAIL_VEHICLES.rail;
    const limit = Math.min(veh.maxSpeedKmh, T.commuter.maxSpeedKmh);
    // 2,2 km: tren sınırına çıkar, uyarı yok.
    const far = g.createLine({ mode: "rail", stops: [a.id, b.id], loop: false, vehicles: 1 });
    expect(far.ok, far.message).toBe(true);
    const p1 = g.sim.transit.plans().get(far.line!.id)!;
    expect(profilePeakKmh(p1.legs[0].rail!.profile)).toBeCloseTo(limit, 9);
    expect(profileLimitKmh(p1.legs[0].rail!.profile)).toBeCloseTo(limit, 9);
    expect(p1.warnings.join(" ")).not.toMatch(/İstasyonlar yakın/);
    // 400 m (peron ortaları x = 9 ve 13): duruştan duruşa üçgen profil, tepe √(2ab·d/(a+b)).
    const near = g.createLine({ mode: "rail", stops: [a.id, c.id, b.id], loop: false, vehicles: 1 });
    expect(near.ok, near.message).toBe(true);
    const p2 = g.sim.transit.plans().get(near.line!.id)!;
    expect(p2.ok).toBe(true);
    expect(p2.legs[0].meters).toBe(400);
    const peak = profilePeakKmh(p2.legs[0].rail!.profile);
    expect(peak).toBeCloseTo(Math.sqrt((2 * veh.accel * veh.decel * 400) / (veh.accel + veh.decel)) * 3.6, 6);
    expect(peak).toBeLessThan(STOP_SPACING_RATIO * limit);
    expect(p2.warnings.join(" ")).toMatch(new RegExp(`İstasyonlar yakın: .+ arasında banliyö treni en çok ${Math.round(peak)} km/sa hıza çıkabiliyor \\(sınır ${Math.round(limit)} km/sa\\)`));
    // İkinci bacak (1,8 km) sınıra çıkar; dönüş bacakları sayılmaz: tek bacak uyarısı.
    expect(profilePeakKmh(p2.legs[1].rail!.profile)).toBeCloseTo(limit, 9);
    expect(p2.warnings.join(" ")).not.toMatch(/bacakta/);
  });

  it("araç sayısı aralığı belirler; fazla araç depoda bekler, satılır; hat kalkınca araçlar satılır", () => {
    const { g, a, b } = commuterTown();
    const veh = RAIL_VEHICLES.rail;
    const r = g.createLine({ mode: "rail", stops: [a.id, b.id], loop: false, headway: 5, vehicles: 1 });
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    let plan = g.sim.transit.plans().get(id)!;
    // Hedef 5 dk ama tek tren bir turu ancak `cycle` dakikada tamamlar.
    const needed = Math.ceil(plan.cycle / 5);
    expect(needed).toBeGreaterThan(1);
    expect(plan.needed).toBe(needed);
    expect(plan.headway).toBeCloseTo(plan.cycle, 9);
    expect(plan.warnings.join(" ")).toContain(`${needed} araç gerekiyor, 1 araç çalışıyor`);
    // Gerekenden bir fazla araç: fazlası depoda bekler, aralık hedefe iner.
    expect(g.updateLine(id, { vehicles: needed + 1 }).ok).toBe(true);
    plan = g.sim.transit.plans().get(id)!;
    expect(plan.fleet).toBe(needed + 1);
    expect(plan.vehicles).toBe(needed);
    expect(plan.headway).toBe(5);
    expect(plan.warnings.join(" ")).not.toContain("araç gerekiyor");
    const before = g.economy.money;
    expect(g.updateLine(id, { vehicles: 1 }).ok).toBe(true);
    expect(g.economy.money - before).toBe(Math.round(needed * veh.price * 0.5));
    expect(g.updateLine(id, { vehicles: 0 }).ok).toBe(false);
    const before2 = g.economy.money;
    expect(g.deleteLine(id).ok).toBe(true);
    expect(g.economy.money - before2).toBe(Math.round(veh.price * 0.5));
  });

  it("depo yeri ray bileşeninde paylaşılır; yer yoksa araç satın alınamaz", () => {
    const { g, a, b } = commuterTown();
    const cap = getBuildingDef("rail_depot").depot!.capacity;
    expect(g.createLine({ mode: "rail", stops: [a.id, b.id], loop: false, vehicles: 2 }).ok).toBe(true);
    const tooMany = g.createLine({ mode: "rail", stops: [b.id, a.id], loop: false, vehicles: cap - 1 });
    expect(tooMany.ok).toBe(false);
    expect(tooMany.message).toBe(`Depolarda bu hat için yalnızca ${cap - 2} araçlık yer var: önce depo kur ya da araç sayısını azalt.`);
    // Kalan yer, hattın kendi araç sayısından bağımsızdır (arayüz bunu gösterir).
    expect(g.previewLine({ mode: "rail", stops: [b.id, a.id], loop: false, vehicles: 1 }).rail?.room).toBe(cap - 2);
    expect(g.createLine({ mode: "rail", stops: [b.id, a.id], loop: false, vehicles: cap - 2 }).ok).toBe(true);
  });

  it("depo yoksa, ray kopuksa, peron kısaysa ya da istasyon elektriksizse hat çalışmaz", () => {
    const noDepot = commuterTown({ depot: false });
    const p1 = noDepot.g.previewLine({ mode: "rail", stops: [noDepot.a.id, noDepot.b.id], loop: false, vehicles: 1 });
    expect(p1.ok).toBe(false);
    // Güzergâh çözüldüyse gereken araç depo olmadan da bilinir (oyuncu ne alacağını görür).
    expect(p1.needed).toBeGreaterThan(0);
    expect(p1.rail?.room).toBe(0);
    expect(p1.problems).toContain("Hattın raylarına bağlı, çalışan bir tren deposu yok.");

    const { g, a, b } = commuterTown();
    const r = g.createLine({ mode: "rail", stops: [a.id, b.id], loop: false, vehicles: 1 });
    expect(r.ok).toBe(true);
    // Aradaki bir ray karesi kaldırılınca hat güzergâhını yitirir (bildirilir).
    const cut = g.removeTrack(25, 10, 25, 10, 0);
    expect(cut.warning).toMatch(/güzergâhını yitirdi/);
    const plan = g.sim.transit.plans().get(r.line!.id)!;
    expect(plan.ok).toBe(false);
    expect(plan.problems[0]).toMatch(/aradaki raylar bağlı değil/);
    // Arkasında ray olmayan istasyon: peron yok.
    place(g, "train_station", 50, 11);
    const c = [...g.world.buildings.values()].find((x) => x.x === 50)!;
    const p2 = g.previewLine({ mode: "rail", stops: [a.id, c.id], loop: false, vehicles: 1 });
    expect(p2.problems.join(" ")).toMatch(new RegExp(`en az ${trainLengthM(RAIL_VEHICLES.rail)} m düz ve uygun ray yok`));

    const dark = commuterTown({ power: false });
    const p3 = dark.g.previewLine({ mode: "rail", stops: [dark.a.id, dark.b.id], loop: false, vehicles: 1 });
    expect(p3.ok).toBe(false);
    expect(p3.problems.join(" ")).toMatch(/çalışmıyor \(elektriği ya da suyu yok\)/);
  });

  it("durak türü: tren istasyonu hızlı tren ve metro durağı değildir", () => {
    const { g, a, b } = commuterTown();
    expect(g.stopProblem("highSpeedRail", a.id)).toMatch(/^Hızlı tren hattına yalnızca şu yapılar durak olabilir/);
    expect(g.stopProblem("rail", a.id)).toBeNull();
    expect(g.stopProblem("metro", b.id)).toMatch(/^Metro hattına/);
  });

  it("metro: tünel yapıların ve yolun altından geçer, peron istasyonun altında; elektriksiz metro çalışmaz", () => {
    const g = flatGame({ size: 64, money: 100_000_000 });
    utilities(g, 2, 2);
    road(g, 6, 33, 30, 33);
    for (const kind of ["power", "water"] as const) {
      line(g, kind, 2, 5, 5, 5);
      line(g, kind, 5, 5, 5, 33);
      line(g, kind, 5, 33, 30, 33);
    }
    const a = place(g, "metro_station", 10, 32);
    const b = place(g, "metro_station", 22, 32);
    const depot = place(g, "metro_depot", 14, 31);
    // Tünel istasyonların ve deponun altından geçer (yüzeydeki yapılar engel değil).
    track(g, T.metro.id, 8, 32, 26, 32);
    g.sim.refresh();
    const r = g.createLine({ mode: "metro", stops: [a.id, b.id], loop: false, vehicles: 3 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.plans().get(r.line!.id)!;
    expect(plan.rail!.level).toBe(1);
    expect(plan.rail!.depots).toEqual([depot.id]);
    expect(plan.meters).toBe(2 * 1200);
    // Elektrik kesilince (hat kaldırılır) istasyonlar çalışmaz, metro durur.
    g.removeNetwork("power", 5, 33, 30, 33);
    g.sim.refresh();
    const dark = g.sim.transit.plans().get(r.line!.id)!;
    expect(dark.ok).toBe(false);
    expect(dark.problems.join(" ")).toMatch(/çalışmıyor/);
  });

  it("tek hatlı tramvay: karşılıklı trenler beklediği için en kısa aralık uzar", () => {
    const g = flatGame({ size: 64, money: 100_000_000 });
    utilities(g, 2, 2);
    road(g, 6, 20, 40, 20);
    for (const kind of ["power", "water"] as const) {
      line(g, kind, 2, 5, 5, 5);
      line(g, kind, 5, 5, 5, 20);
      line(g, kind, 5, 20, 40, 20);
    }
    track(g, T.tramSingle.id, 6, 20, 40, 20);
    const a = place(g, "tram_stop", 8, 19);
    const b = place(g, "tram_stop", 36, 19);
    place(g, "tram_depot", 20, 18);
    g.sim.refresh();
    const r = g.createLine({ mode: "tram", stops: [a.id, b.id], loop: false, headway: 5, vehicles: 6 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.plans().get(r.line!.id)!;
    expect(plan.rail!.singleTrackMeters).toBeGreaterThan(0);
    expect(plan.minHeadway).toBeGreaterThan(5);
    expect(plan.headway).toBeGreaterThanOrEqual(plan.minHeadway);
    expect(plan.warnings.join(" ")).toMatch(/Tek hatlı kesim/);
    // Çift hat: sınır yok.
    track(g, T.tram.id, 6, 20, 40, 20);
    const double = g.sim.transit.plans().get(r.line!.id)!;
    expect(double.minHeadway).toBe(0);
    expect(double.headway).toBe(5);
  });

  it("halka tramvay hattı başladığı yönde kapanır", () => {
    const g = flatGame({ size: 64, money: 100_000_000 });
    utilities(g, 2, 2);
    road(g, 10, 40, 30, 40);
    road(g, 30, 40, 30, 50);
    road(g, 30, 50, 10, 50);
    road(g, 10, 50, 10, 40);
    for (const kind of ["power", "water"] as const) {
      line(g, kind, 2, 5, 5, 5);
      line(g, kind, 5, 5, 5, 40);
      line(g, kind, 5, 40, 30, 40);
    }
    track(g, T.tram.id, 10, 40, 30, 40);
    track(g, T.tram.id, 30, 40, 30, 50);
    track(g, T.tram.id, 30, 50, 10, 50);
    track(g, T.tram.id, 10, 50, 10, 40);
    const a = place(g, "tram_stop", 15, 39, 0);
    const b = place(g, "tram_stop", 22, 39, 0);
    const c = place(g, "tram_stop", 26, 39, 0);
    place(g, "tram_depot", 12, 38, 0);
    g.sim.refresh();
    const r = g.createLine({ mode: "tram", stops: [a.id, b.id, c.id], loop: true, vehicles: 2 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.plans().get(r.line!.id)!;
    expect(plan.legs.length).toBe(3);
    // Halka: c → a bacağı bütün dikdörtgeni dolaşır (geri dönüş yok).
    const total = plan.legs.reduce((m, l) => m + l.meters, 0);
    expect(total).toBe(2 * (20 + 10) * 100);
  });
});

/**
 * Metro senaryosu: kuzeyde doğu–batı yolu (z = 20), doğuda kuzey–güney yolu (x = 32); ikisinin
 * üstünde elektrik ve su. A hattı z = 21 tünelinde: A1 (8,21) → aktarma istasyonu T (29..31, 21..23).
 * B hattı x = 31 tünelinde: T → B2 (31, 45..46). Her tünelin üstünde bir metro deposu.
 */
function metroTown(): { g: Game; a1: Building; t: Building; b2: Building; lineA: number; lineB: number } {
  const g = flatGame({ size: 64, money: 200_000_000 });
  utilities(g, 2, 2);
  road(g, 5, 20, 60, 20);
  road(g, 32, 21, 32, 55);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 2, 5, 5, 5);
    line(g, kind, 5, 5, 5, 20);
    line(g, kind, 5, 20, 60, 20);
    line(g, kind, 32, 20, 32, 55);
  }
  const a1 = place(g, "metro_station", 8, 21, 2);
  const t = place(g, "metro_transfer", 29, 21, 2);
  const b2 = place(g, "metro_station", 31, 45, 1);
  place(g, "metro_depot", 14, 21, 2);
  place(g, "metro_depot", 30, 30, 1);
  track(g, T.metro.id, 6, 21, 40, 21);
  track(g, T.metro.id, 31, 22, 31, 50);
  g.sim.refresh();
  const ra = g.createLine({ mode: "metro", stops: [a1.id, t.id], loop: false, vehicles: 4, headway: 5 });
  expect(ra.ok, ra.message).toBe(true);
  const rb = g.createLine({ mode: "metro", stops: [t.id, b2.id], loop: false, vehicles: 4, headway: 5 });
  expect(rb.ok, rb.message).toBe(true);
  return { g, a1, t, b2, lineA: ra.line!.id, lineB: rb.line!.id };
}

describe("istasyonlar durak ağında", () => {
  it("aktarma istasyonunda hat değiştirme süresi yolculuğa eklenir", () => {
    const { g, a1, t, b2, lineA, lineB } = metroTown();
    // Kuzey–güney tüneli istasyonun altında bitiyor: uçtaki kare de perona dahil (2 kare = 200 m).
    const ns = stationPlatforms(g.world, t, stationOf(t)!).filter((p) => p.axis === 1);
    expect(ns.map((p) => p.meters)).toEqual([200]);
    const transit = g.sim.transit;
    const pa = transit.planOf(lineA)!;
    const pb = transit.planOf(lineB)!;
    expect(pa.ok && pb.ok).toBe(true);
    const dwell = RAIL_VEHICLES.metro.dwellMinutes;
    const j = transit.journey(a1.id, b2.id)!;
    expect(j).not.toBeNull();
    const xfer = getBuildingDef("metro_transfer").station!.transferMinutes;
    // Bekleme (aralığın yarısı) + sürüş (bacak + bekleme süresi) iki hatta + aktarma.
    const ride = pa.headway / 2 + pa.legs[0].minutes + dwell + xfer + pb.headway / 2 + pb.legs[0].minutes + dwell;
    expect(j.time).toBeCloseTo(ride, 4);
    // İstasyonun kendisinden binen aktarma süresi ödemez.
    const direct = transit.journey(t.id, b2.id)!;
    expect(direct.time).toBeCloseTo(pb.headway / 2 + pb.legs[0].minutes + dwell, 4);
  });

  it("metro girişi en yakın istasyonun yürüme alanını genişletir", () => {
    const { g, b2 } = metroTown();
    const probe = place(g, "house", 33, 32);
    g.sim.refresh();
    const transit = g.sim.transit;
    const stopOf = (id: number) => transit.stopsNear(id).map((s) => s.stop);
    const b2Stop = () => stopOf(b2.id).find((s) => transit.stopsNear(b2.id).find((x) => x.stop === s)!.time === 0)!;
    expect(stopOf(probe.id)).not.toContain(b2Stop());
    const entrance = place(g, "metro_entrance", 33, 40, 3);
    g.sim.refresh();
    expect(g.sim.city.sims.get(entrance.id)?.active).toBe(true);
    const near = transit.stopsNear(probe.id).find((s) => s.stop === b2Stop());
    expect(near).toBeDefined();
    // Girişten perona yürüme süresi eklenir.
    expect(near!.time).toBeGreaterThanOrEqual(getBuildingDef("metro_entrance").entrance!.walkMinutes);
    // Giriş yıkılınca alan eski hâline döner.
    expect(g.demolishBuilding(entrance.id).ok).toBe(true);
    g.sim.refresh();
    expect(stopOf(probe.id)).not.toContain(b2Stop());
  });

  it("istasyonun saatlik kapasitesi aşılınca kalabalık sayılır ve binişte algılanan süre artar", () => {
    const { g, a1, lineA } = metroTown();
    const transit = g.sim.transit;
    const plans = transit.loadedPlans();
    const i = plans.findIndex((p) => p.line.id === lineA);
    const loads = transit.newLoads();
    const L = plans[i].order.seq.length;
    const cap = getBuildingDef("metro_station").station!.capacityPerHour;
    // A1'de (servis sırasında 0. durak) işe gidiş grubunda günde kapasitenin 20 katı biniş.
    loads[i].board[0 * L + 0] = cap * 20;
    transit.settleDay(plans, loads);
    const day = transit.stationDay.get(a1.id)!;
    expect(day.flow).toBeCloseTo(cap * 20, 3);
    expect(day.ratio).toBeGreaterThan(1);
    expect(transit.stationCrowding.get(a1.id)!).toBeGreaterThan(0);
    // Kayıt → yükleme: istasyon kayıtları korunur.
    const saved = transit.saveState();
    transit.loadState(JSON.parse(JSON.stringify(saved)));
    expect(transit.stationDay.get(a1.id)).toEqual(day);
  });
});

/**
 * Hızlı tren senaryosu (128 karelik harita): z = 10'da x 4–124 boyunca hızlı tren yolu (`commuter`
 * ile banliyö rayı); iki hızlı tren garı (x 6–11 ve 110–115; arka cepheleri raya bakar) ve aralarında
 * bir tren deposu; ön cephelerde yol, yolun üstünde elektrik ve su.
 */
function hsrTown(opts: { commuter?: boolean } = {}): { g: Game; a: Building; b: Building } {
  const g = flatGame({ size: 128, money: 100_000_000 });
  utilities(g, 2, 2);
  road(g, 4, 13, 120, 13);
  track(g, (opts.commuter ? T.commuter : T.highSpeed).id, 4, 10, 124, 10);
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 2, 5, 5, 5);
    line(g, kind, 5, 5, 5, 13);
    line(g, kind, 5, 13, 120, 13);
  }
  const a = place(g, "hsr_station", 6, 11);
  const b = place(g, "hsr_station", 110, 11);
  place(g, "rail_depot", 20, 11);
  g.sim.refresh();
  return { g, a, b };
}

describe("hızlı tren", () => {
  it("hızlı tren yolunda 250 km/sa'e çıkar: süre hız profilinden, saatlik kapasite 450 × sefer, depoda iki yer kaplar", () => {
    const { g, a, b } = hsrTown();
    const veh = RAIL_VEHICLES.highSpeedRail;
    const before = g.economy.money;
    const r = g.createLine({ mode: "highSpeedRail", stops: [a.id, b.id], loop: false, vehicles: 2, headway: 30 });
    expect(r.ok, r.message).toBe(true);
    expect(before - g.economy.money).toBe(2 * veh.price);
    const transit = g.sim.transit;
    const plan = transit.plans().get(r.line!.id)!;
    expect(plan.ok).toBe(true);
    expect(plan.warnings).toEqual([]);
    // Peron: arka cephedeki altı ray karesinin ortası (x = 8 ve 112); 104 kare = 10,4 km.
    expect(plan.meters).toBe(2 * 10_400);
    // Tren hızlı tren yolunun sınırına (250 km/sa; aracın kendi sınırı 280) çıkar.
    const limit = Math.min(veh.maxSpeedKmh, T.highSpeed.maxSpeedKmh);
    expect(limit).toBe(250);
    expect(profileLimitKmh(plan.legs[0].rail!.profile)).toBeCloseTo(limit, 9);
    expect(profilePeakKmh(plan.legs[0].rail!.profile)).toBeCloseTo(limit, 9);
    const leg = segmentSeconds(0, 0, limit / 3.6, veh.accel, veh.decel, 10_400) / 60;
    expect(plan.legs[0].minutes).toBeCloseTo(leg, 6);
    expect(plan.cycle).toBeCloseTo(2 * leg + 2 * veh.dwellMinutes, 6);
    expect(plan.headway).toBe(30);
    // Saatlik kapasite: (60 / sefer aralığı) × 450 yolcu.
    expect(transit.hourlyCapacity(plan, 9)).toBeCloseTo((60 / 30) * veh.capacity, 9);
    // Depo 12 yerlik; hızlı tren iki yer kaplar (banliyö treniyle paylaşım: sonraki test).
    const cap = getBuildingDef("rail_depot").depot!.capacity;
    expect(veh.depotSlots).toBe(2);
    expect(g.previewLine({ mode: "highSpeedRail", stops: [b.id, a.id], loop: false, vehicles: 1 }).rail?.room).toBe((cap - 2 * veh.depotSlots) / veh.depotSlots);
  });

  it("banliyö rayında hızlı tren 120 km/sa ile sınırlı; banliyö treni hızlı tren yolunda kendi sınırında (140); şehirler arası gar iki biçime de durak", () => {
    const slow = hsrTown({ commuter: true });
    const veh = RAIL_VEHICLES.highSpeedRail;
    const r = slow.g.createLine({ mode: "highSpeedRail", stops: [slow.a.id, slow.b.id], loop: false, vehicles: 1 });
    expect(r.ok, r.message).toBe(true);
    const plan = slow.g.sim.transit.plans().get(r.line!.id)!;
    expect(profileLimitKmh(plan.legs[0].rail!.profile)).toBeCloseTo(T.commuter.maxSpeedKmh, 9);
    expect(plan.legs[0].minutes).toBeCloseTo(segmentSeconds(0, 0, T.commuter.maxSpeedKmh / 3.6, veh.accel, veh.decel, 10_400) / 60, 6);

    const { g, a, b } = hsrTown();
    const west = place(g, "intercity_station", 40, 11);
    const east = place(g, "intercity_station", 90, 11);
    g.sim.refresh();
    expect(g.stopProblem("rail", west.id)).toBeNull();
    expect(g.stopProblem("highSpeedRail", west.id)).toBeNull();
    expect(g.stopProblem("rail", a.id)).toMatch(/^Banliyö treni hattına yalnızca şu yapılar durak olabilir/);
    const train = RAIL_VEHICLES.rail;
    const c = g.createLine({ mode: "rail", stops: [west.id, east.id], loop: false, vehicles: 1 });
    expect(c.ok, c.message).toBe(true);
    const cp = g.sim.transit.plans().get(c.line!.id)!;
    expect(profileLimitKmh(cp.legs[0].rail!.profile)).toBeCloseTo(train.maxSpeedKmh, 9);
    expect(profilePeakKmh(cp.legs[0].rail!.profile)).toBeCloseTo(train.maxSpeedKmh, 9);
    expect(cp.legs[0].minutes).toBeCloseTo(segmentSeconds(0, 0, train.maxSpeedKmh / 3.6, train.accel, train.decel, cp.legs[0].meters) / 60, 6);
    // Aynı depo: banliyö treni bir yer kaplar, hızlı tren iki.
    const cap = getBuildingDef("rail_depot").depot!.capacity;
    expect(g.previewLine({ mode: "highSpeedRail", stops: [a.id, b.id], loop: false, vehicles: 1 }).rail?.room).toBe(Math.floor((cap - train.depotSlots) / veh.depotSlots));
  });

  it("sefer çizelgesi: ilk ve son saat dışında hızlı tren ve kapasite yok; banliyöde gece seferi gece aralığıyla", () => {
    const { g, a, b } = hsrTown();
    const r = g.createLine({ mode: "highSpeedRail", stops: [a.id, b.id], loop: false, vehicles: 2, headway: 30 });
    expect(r.ok, r.message).toBe(true);
    expect(g.updateLine(r.line!.id, { firstHour: 7, lastHour: 22 }).ok).toBe(true);
    const transit = g.sim.transit;
    const p = transit.plans().get(r.line!.id)!;
    const cap = RAIL_VEHICLES.highSpeedRail.capacity;
    for (const h of [0, 6, 22, 23]) expect([planHeadwayAt(p, h), transit.hourlyCapacity(p, h), vehiclesAt(p, h)], `saat ${h}`).toEqual([0, 0, 0]);
    for (const h of [7, 12, 21]) expect([planHeadwayAt(p, h), transit.hourlyCapacity(p, h), vehiclesAt(p, h)], `saat ${h}`).toEqual([30, 2 * cap, p.vehicles]);
    expect(planRunsPerDay(p)).toBe(((22 - 7) * 60) / 30);

    const town = commuterTown();
    const c = town.g.createLine({ mode: "rail", stops: [town.a.id, town.b.id], loop: false, vehicles: 2, headway: 15, nightHeadway: 60 });
    expect(c.ok, c.message).toBe(true);
    const q = town.g.sim.transit.plans().get(c.line!.id)!;
    expect(planHeadwayAt(q, 2)).toBe(60);
    expect(vehiclesAt(q, 2)).toBe(1);
    expect(town.g.sim.transit.hourlyCapacity(q, 2)).toBeCloseTo(RAIL_VEHICLES.rail.capacity, 9);
    expect(planHeadwayAt(q, 12)).toBe(15);
  });

  it("yakın garlar arasında hızlı tren hızlanamaz: uyarı aracın ivme ve fren değerlerinden", () => {
    const { g, a } = hsrTown();
    // Peron ortaları x = 8 ve 38: 3 km.
    const near = place(g, "hsr_station", 36, 11);
    g.sim.refresh();
    const veh = RAIL_VEHICLES.highSpeedRail;
    const r = g.createLine({ mode: "highSpeedRail", stops: [a.id, near.id], loop: false, vehicles: 1 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.plans().get(r.line!.id)!;
    expect(plan.legs[0].meters).toBe(3_000);
    const peak = profilePeakKmh(plan.legs[0].rail!.profile);
    expect(peak).toBeCloseTo(Math.sqrt((2 * veh.accel * veh.decel * 3_000) / (veh.accel + veh.decel)) * 3.6, 6);
    expect(peak).toBeLessThan(STOP_SPACING_RATIO * 250);
    expect(plan.warnings.join(" ")).toMatch(new RegExp(`İstasyonlar yakın: .+ arasında hızlı tren en çok ${Math.round(peak)} km/sa hıza çıkabiliyor \\(sınır 250 km/sa\\)`));
  });
});

describe("kapalı ulaşım biçimi", () => {
  it("biçimi kapalı yapı kurulamaz, ray döşenemez, hat açılamaz", () => {
    setOpen("tram", false);
    try {
      expect(isBuildingAvailable(getBuildingDef("tram_stop"))).toBe(false);
      const g = flatGame({ money: 50_000_000 });
      const c = g.checkBuilding("tram_stop", 10, 10, 0);
      expect(c.ok).toBe(false);
      expect(c.reason).toBe("Tramvay durağı bu sürümde henüz kurulamaz.");
      expect(g.placeBuilding("tram_stop", 10, 10, 0).ok).toBe(false);
      expect(g.planTrack(5, 5, 10, 5, T.tram.id).reason).toBe("Tramvay hattı bu sürümde henüz döşenemez.");
      expect(g.createLine({ mode: "tram", stops: [], loop: false }).message).toBe("Tramvay hattı bu sürümde henüz kurulamaz.");
    } finally {
      setOpen("tram", true);
    }
  });
});

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AIRCRAFT, AIRCRAFT_IDS, runwayFits, taxiMover, takeoffRollM, VIRTUAL_DESTINATIONS } from "../src/game/catalog/air";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { RAIL_VEHICLES, TRACK_BY_KEY, vehicleFits } from "../src/game/catalog/rail";
import { MODES } from "../src/game/catalog/transport";
import { complexOfBuilding, complexStatus, linkHeadings, runwayThreshold, taxiPath } from "../src/game/transport/airports";
import { airField, flatGame, place } from "./helpers";

/**
 * Aşama 4.6: havacılık kataloğu ve havalimanı kompleksleri. Pist ve taksi yolu ray katmanındadır;
 * park yerleri taksi yoluna, terminal park yerlerine ya da taksi yoluna, kule pistlere bağlanınca bir
 * kompleks oluşur. Hazır bölgesel havalimanı tek başına bir komplekstir.
 */
const air = MODES.air as { available: boolean };
let wasOpen = false;
beforeAll(() => {
  wasOpen = air.available;
  air.available = true;
});
afterAll(() => {
  air.available = wasOpen;
});

const T = TRACK_BY_KEY;

describe("havacılık kataloğu", () => {
  it("büyük uçak daha uzun pist, daha çok koltuk ve menzil ister; hazır havalimanının pisti yalnızca pervaneliye yeter", () => {
    for (let k = 1; k < AIRCRAFT_IDS.length; k++) {
      const a = AIRCRAFT[AIRCRAFT_IDS[k - 1]];
      const b = AIRCRAFT[AIRCRAFT_IDS[k]];
      expect(b.minRunwayM).toBeGreaterThan(a.minRunwayM);
      expect(b.seats).toBeGreaterThan(a.seats);
      expect(b.rangeKm).toBeGreaterThan(a.rangeKm);
      expect(b.price).toBeGreaterThan(a.price);
    }
    for (const a of Object.values(AIRCRAFT)) expect(takeoffRollM(a)).toBeLessThan(a.minRunwayM);
    const regional = getBuildingDef("airport").air!;
    expect(regional.kind).toBe("regional");
    expect(runwayFits(AIRCRAFT.turboprop, regional.runwayM!)).toBe(true);
    expect(runwayFits(AIRCRAFT.narrowbody, regional.runwayM!)).toBe(false);
  });

  it("harita dışı varışlar: kimlikler tekil, ağırlık ve uzaklık pozitif; en uzağına geniş gövdeli uçak uçabilir", () => {
    expect(new Set(VIRTUAL_DESTINATIONS.map((d) => d.id)).size).toBe(VIRTUAL_DESTINATIONS.length);
    for (const d of VIRTUAL_DESTINATIONS) {
      expect(d.km, d.id).toBeGreaterThan(0);
      expect(d.weight, d.id).toBeGreaterThan(0);
      expect(d.bearing, d.id).toBeGreaterThanOrEqual(0);
      expect(d.bearing, d.id).toBeLessThan(360);
      expect(d.km, d.id).toBeLessThanOrEqual(AIRCRAFT.widebody.rangeKm);
    }
    // Pervaneli uçağın gidebildiği en az bir varış var, gidemediği de var (menzil gerçekten sınırlar).
    expect(VIRTUAL_DESTINATIONS.some((d) => d.km <= AIRCRAFT.turboprop.rangeKm)).toBe(true);
    expect(VIRTUAL_DESTINATIONS.some((d) => d.km > AIRCRAFT.turboprop.rangeKm)).toBe(true);
  });

  it("havalimanı yapıları hava yolu biçimine bağlıdır; uçak taksi yolu ve piste, tren hava rayına giremez", () => {
    for (const id of ["air_terminal", "aircraft_stand", "atc_tower"]) expect(getBuildingDef(id).requiresMode, id).toBe("air");
    const mover = taxiMover(AIRCRAFT.narrowbody);
    expect(vehicleFits(mover, T.taxiway.id)).toBe(true);
    expect(vehicleFits(mover, T.runway.id)).toBe(true);
    expect(vehicleFits(mover, T.commuter.id)).toBe(false);
    for (const v of Object.values(RAIL_VEHICLES)) {
      expect(vehicleFits(v, T.taxiway.id), v.mode).toBe(false);
      expect(vehicleFits(v, T.runway.id), v.mode).toBe(false);
    }
  });
});

describe("havalimanı kompleksi", () => {
  it("pist, taksi yolu, park yerleri, terminal ve kule tek bir kompleks olur; kapasiteler çalışan yapılardan", () => {
    const { g, terminal, stands, tower } = airField();
    const list = g.sim.transport.airports();
    expect(list).toHaveLength(1);
    const cx = list[0];
    expect(cx.id).toBe(terminal.id);
    expect(cx.regional).toBe(false);
    expect(cx.terminals).toEqual([terminal.id]);
    expect(cx.towers).toEqual([tower.id]);
    expect(cx.runways).toHaveLength(1);
    expect(cx.runways[0].meters).toBe(2_000);
    expect(cx.longestRunwayM).toBe(2_000);
    const W = g.world.width;
    expect(cx.stands.map((s) => [s.id, s.entry % W, Math.floor(s.entry / W), s.contact])).toEqual([
      [stands[0].id, 12, 44, true],
      [stands[1].id, 14, 44, true],
    ]);
    const isActive = (id: number) => !!g.sim.city.sims.get(id)?.active;
    const st = complexStatus(g.world, cx, isActive);
    expect(st.problems).toEqual([]);
    expect(st.passengersPerHour).toBe(getBuildingDef("air_terminal").air!.passengersPerHour);
    expect(st.movementsPerHour).toBe(getBuildingDef("atc_tower").air!.movementsPerHour);
    expect(st.stands).toBe(2);
    expect(st.contactStands).toBe(2);
    // Kompleksin her yapısı bulunabilir.
    for (const b of [terminal, tower, ...stands]) expect(complexOfBuilding(list, b.id)?.id, b.defId).toBe(cx.id);
    // Elektriği kesilen kule: pistler yönetilemez.
    const st2 = complexStatus(g.world, cx, (id) => id !== tower.id && isActive(id));
    expect(st2.movementsPerHour).toBe(0);
    expect(st2.problems.join(" ")).toMatch(/kule/i);
  });

  it("pistin ortasına bağlanan taksi yolu pisti bölmez; pist boyunca sürüklemek türünü değiştirir", () => {
    const { g } = airField();
    const at = (x: number, z: number) => g.world.track[g.world.idx(x, z)];
    expect(at(10, 40)).toBe(T.runway.id);
    expect(at(25, 40)).toBe(T.runway.id);
    // Pist boyunca taksi yolu sürüklemek pist karelerini taksi yoluna çevirir (tür değişimi).
    const plan = g.planTrack(14, 40, 18, 40, T.taxiway.id);
    expect(plan.changedTiles).toBe(5);
  });

  it("eksik parçalar: taksi yoluna bakmayan park yeri, hava tarafına değmeyen terminal ve uzaktaki kule", () => {
    const g = flatGame({ size: 64, money: 200_000_000, unlimited: true });
    const ok = (r: { ok: boolean; message?: string }) => {
      if (!r.ok) throw new Error(r.message);
    };
    ok(g.buildTrack(5, 10, 24, 10, T.runway.id));
    ok(g.buildTrack(6, 10, 6, 13, T.taxiway.id));
    ok(g.buildTrack(6, 13, 20, 13, T.taxiway.id));
    // Önü güneye (taksi yolunun tersine) bakan park yeri bağlanmaz; terminal taksi yoluna arka cephesiyle değer.
    const loose = place(g, "aircraft_stand", 8, 14, 0);
    const term = place(g, "air_terminal", 12, 14, 0);
    expect(term).toBeDefined();
    // Arka cephe z = 13 (taksi yolu): terminal kompleks kurar ama park yeri ve kule yok.
    let cx = g.sim.transport.airports()[0];
    expect(cx.terminals).toEqual([term.id]);
    expect(cx.stands).toEqual([]);
    const st = complexStatus(g.world, cx, () => true);
    expect(st.problems.join(" ")).toMatch(/park yeri/);
    expect(st.problems.join(" ")).toMatch(/kule/);
    expect(complexOfBuilding(g.sim.transport.airports(), loose.id)).toBeNull();
    // Pistten 13 kare uzaktaki kule bağlanmaz, 12 karedeki bağlanır.
    const far = place(g, "atc_tower", 30, 23);
    expect(g.sim.transport.airports()[0].towers).toEqual([]);
    const near = place(g, "atc_tower", 30, 22);
    cx = g.sim.transport.airports()[0];
    expect(cx.towers).toEqual([near.id]);
    expect(far.id).not.toBe(near.id);
  });

  it("hazır bölgesel havalimanı kendi başına bir komplekstir", () => {
    const g = flatGame({ size: 64, money: 200_000_000, unlimited: true });
    const ap = place(g, "airport", 10, 10);
    const [cx] = g.sim.transport.airports();
    expect(cx.id).toBe(ap.id);
    expect(cx.regional).toBe(true);
    expect(cx.longestRunwayM).toBe(800);
    expect(cx.regionalStands).toBe(2);
    const st = complexStatus(g.world, cx, () => true);
    expect(st.problems).toEqual([]);
    expect(st.stands).toBe(2);
    expect(complexStatus(g.world, cx, () => false).problems.join(" ")).toMatch(/çalışmıyor/);
  });

  it("taksi: park yerinden pist başına taksi yolu boyunca yönlü rota; süre gerçek hız profilinden", () => {
    const { g } = airField();
    const [cx] = g.sim.transport.airports();
    const mover = taxiMover(AIRCRAFT.narrowbody);
    const stand = cx.stands[0];
    const th = runwayThreshold(cx.runways[0], false);
    const path = taxiPath(g.world, g.sim.transport.rail, mover, stand.entry, linkHeadings(g.world, stand.entry), th.tile);
    expect(path).not.toBeNull();
    // (12,44) → (10,44) → (10,40) → pistte batı ucuna (8,40): 2 + 4 + 2 kare = 800 m.
    expect(path!.profile.meters).toBeCloseTo(800, 6);
    // Duruştan duruşa ve iki 90° dönüşle: serbest taksi hızından uzun sürer.
    expect(path!.profile.total).toBeGreaterThan(800 / (mover.maxSpeedKmh / 3.6));
    expect(path!.states.every((s) => g.world.track[Math.floor(s / 8)] !== 0)).toBe(true);
    // Tren taksi yoluna giremez: aynı arama raylı araçla sonuç vermez.
    expect(taxiPath(g.world, g.sim.transport.rail, RAIL_VEHICLES.rail, stand.entry, linkHeadings(g.world, stand.entry), th.tile)).toBeNull();
  });
});

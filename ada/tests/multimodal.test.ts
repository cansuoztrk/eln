import { describe, expect, it } from "vitest";
import { ALL_LINE_MODES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { MODE_CHOICE, TRANSIT, TRAVELERS } from "../src/game/sim/balance";
import { transferMinutesAt } from "../src/game/transport/stations";
import { roadCity } from "./cities";
import { PURPOSES } from "../src/game/sim/TrafficSystem";
import type { Building } from "../src/game/world/world";
import { airField, busCorridor, households, line, place, railCorridor, road } from "./helpers";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";

/**
 * Aşama 4.7: çok biçimli yolculuk. Yolcular tercih profillerine bölünür ve her profil toplu
 * taşımada kendi en iyi yolunu seçer; bir yolculuk birden çok türü aktarmayla kullanabilir; aktarma
 * yalnızca yaya bağlantısı varsa yapılır ve süresi yolculuğa eklenir; aktarma merkezleri durak
 * ağından bulunur, aktarmalar bugünkü atamadan sayılır.
 */

const HURRIED = TRAVELERS.profiles.findIndex((p) => p.id === "hurried");
const THRIFTY = TRAVELERS.profiles.findIndex((p) => p.id === "thrifty");
const MODE_COUNT = ALL_LINE_MODES.length;
const mi = (m: (typeof ALL_LINE_MODES)[number]) => ALL_LINE_MODES.indexOf(m);

/**
 * Metro + otobüs koridoru (`busCorridor` kasabası): konutların önünde batı metro istasyonu (13,11),
 * yolun ortasında orta metro istasyonu (27,11), aralarında metro hattı; orta otobüs durağından (30,11)
 * doğu durağına (51,12) otobüs hattı. Konuttan ofise toplu taşımayla tek yol: metro → yürüyerek
 * aktarma → otobüs. `gap`: istasyonla otobüs durağı arasındaki yol karesi (29,10) yok.
 */
function metroBus(gap = false): { g: Game; homes: Building[]; offices: Building[]; mw: Building; mm: Building; mid: Building; east: Building; metro: number; bus: number } {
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
  if (gap) expect(g.removeRoads(29, 10, 29, 10).ok).toBe(true);
  return { g, homes: base.homes, offices: base.offices, mw, mm, mid: base.mid, east: base.east, metro: metro.line!.id, bus: bus.line!.id };
}

describe("tercih profilleri", () => {
  it("payları her amaç için 1; zaman değeri pozitif; her amaç bir pay tablosuna bağlı", () => {
    for (const [group, shares] of Object.entries(TRAVELERS.shares)) {
      expect(shares.length, group).toBe(TRAVELERS.profiles.length);
      expect(shares.reduce((a, b) => a + b, 0), group).toBeCloseTo(1, 12);
    }
    for (const p of TRAVELERS.profiles) expect(p.valueOfTime).toBeGreaterThan(0);
    expect(HURRIED).toBeGreaterThanOrEqual(0);
    expect(THRIFTY).toBeGreaterThanOrEqual(0);
    expect(PURPOSES.length).toBe(7);
  });

  it("acelesi olan hızlı ve pahalı metroyu, tutumlu ucuz ve yavaş otobüsü seçer; iki hat da yolcu alır", () => {
    const { g, homes, offices, west, east, metroWest, metroEast } = railCorridor();
    // Saatte bir otobüs (bekleme 30 dk) ve 5 dakikada bir metro; metro bileti otobüsün 3,5 katı.
    const bus = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 60 });
    expect(bus.ok, bus.message).toBe(true);
    const metro = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 4, headway: 5 });
    expect(metro.ok, metro.message).toBe(true);
    g.setFare("metro", 3.5);
    const transit = g.sim.transit;
    const modeOf = (pf: number) => {
      const j = transit.journey(homes[2].id, offices[2].id, pf)!;
      expect(j, `profil ${pf}`).not.toBeNull();
      const tr = transit.trace(j.from, j.to, pf)!;
      expect(tr.rides.length).toBe(1);
      return { mode: transit.loadedPlans()[tr.rides[0].plan].line.mode, time: j.time };
    };
    const fast = modeOf(HURRIED);
    const cheap = modeOf(THRIFTY);
    expect(fast.mode).toBe("metro");
    expect(cheap.mode).toBe("bus");
    // Tutumlunun yolu daha uzun sürer: zaman yerine para kazanır.
    expect(cheap.time).toBeGreaterThan(fast.time);
    // Atamada profil başına biçimlerin toplamı biçim toplamına eşit.
    const s = g.sim.traffic.compute().summary;
    for (const k of ["walk", "car", "taxi", "transit"] as const) {
      expect(s.byProfile.reduce((a, p) => a + p[k], 0)).toBeCloseTo(s.byMode[k], 6);
    }
    const byMain = Object.values(s.transitByMode).reduce((a, b) => a + b, 0);
    expect(byMain).toBeCloseTo(s.byMode.transit, 6);
  });

  it("aktarmada bilet iki kez ödenir: tutumlu aktarmasız seyrek hatta, acelesi olan aktarmalı sık hatlarda; atama hat yüklerine böyle yansır", () => {
    const { g, homes, offices, west, mid, east } = busCorridor();
    const direct = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 60 });
    const first = g.createLine({ mode: "bus", stops: [west.id, mid.id], loop: false, headway: 5 });
    const second = g.createLine({ mode: "bus", stops: [mid.id, east.id], loop: false, headway: 5 });
    for (const r of [direct, first, second]) expect(r.ok, r.message).toBe(true);
    g.setFare("bus", 3);
    const transit = g.sim.transit;
    const lineIds = (pf: number) => {
      const j = transit.journey(homes[2].id, offices[2].id, pf)!;
      expect(j, `profil ${pf}`).not.toBeNull();
      return transit.trace(j.from, j.to, pf)!.rides.map((r) => transit.loadedPlans()[r.plan].line.id);
    };
    expect(lineIds(THRIFTY)).toEqual([direct.line!.id]);
    expect(lineIds(HURRIED)).toEqual([first.line!.id, second.line!.id]);
    const asg = g.sim.traffic.compute();
    const s = asg.summary;
    const boardings = (id: number) => {
      const i = asg.plans.findIndex((p) => p.line.id === id);
      return asg.loads[i].board.reduce((a, b) => a + b, 0);
    };
    expect(boardings(direct.line!.id)).toBeGreaterThan(0);
    expect(boardings(first.line!.id)).toBeGreaterThan(0);
    // Aktarmalı yolculuklar sık hatlarda: ikinci hattın binişi birincininkine eşit (gidiş + dönüş).
    expect(boardings(second.line!.id)).toBeCloseTo(boardings(first.line!.id), 6);
    expect(s.transferTrips).toBeGreaterThan(0);
    expect(s.transferTrips).toBeLessThan(s.byMode.transit);
    expect(s.transfers).toBeCloseTo(2 * s.transferTrips, 6);
    expect(s.multimodal).toBe(0);
    expect(s.transitByMode.bus).toBeCloseTo(s.byMode.transit, 6);
  });

  it("bilet pahalanınca toplu taşımayı en çok tutumlu yolcu bırakır", () => {
    const { g, metroWest, metroEast } = railCorridor();
    const metro = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 4, headway: 5 });
    expect(metro.ok, metro.message).toBe(true);
    const share = () => {
      const s = g.sim.traffic.compute().summary;
      return s.byProfile.map((p) => p.transit / (p.walk + p.car + p.taxi + p.transit));
    };
    const before = share();
    g.setFare("metro", 6);
    const after = share();
    for (let pf = 0; pf < before.length; pf++) expect(after[pf]).toBeLessThan(before[pf]);
    const drop = (pf: number) => 1 - after[pf] / before[pf];
    expect(drop(THRIFTY)).toBeGreaterThan(drop(HURRIED));
  });
});

describe("çok biçimli yolculuk ve aktarma", () => {
  it("metro → yürüyerek aktarma → otobüs: süre bacakların, beklemelerin ve aktarma yürüyüşünün toplamı", () => {
    const { g, homes, offices, mm, mid, metro, bus } = metroBus();
    const transit = g.sim.transit;
    const home = homes[2];
    const office = offices[2];
    for (let pf = 0; pf < TRAVELERS.profiles.length; pf++) {
      const j = transit.journey(home.id, office.id, pf)!;
      expect(j, `profil ${pf}`).not.toBeNull();
      const tr = transit.trace(j.from, j.to, pf)!;
      const plans = transit.loadedPlans();
      expect(tr.rides.map((r) => plans[r.plan].line.id)).toEqual([metro, bus]);
      expect(tr.walks).toBe(1);
      // Aktarma: metro orta istasyonda iner, otobüs orta durakta biner.
      expect(transit.stopIdAt(transit.alightStop(tr.rides[0]))).toBe(mm.id);
      expect(transit.stopIdAt(transit.boardStop(tr.rides[1]))).toBe(mid.id);
      const walkIn = transit.stopsNear(home.id).find((x) => x.stop === j.from)!.time;
      const walkOut = transit.stopsNear(office.id).find((x) => x.stop === j.to)!.time;
      const transfer = transit.stopsNear(mid.id).find((x) => transit.stopIdAt(x.stop) === mm.id)!.time;
      expect(transfer).toBeGreaterThan(0);
      expect(transfer).toBeLessThanOrEqual(TRANSIT.transferWalkMinutes);
      const pm = transit.planOf(metro)!;
      const pb = transit.planOf(bus)!;
      const expected = walkIn + pm.headway / 2 + tr.rides[0].minutes + transfer + pb.headway / 2 + tr.rides[1].minutes + walkOut;
      expect(j.time).toBeCloseTo(expected, 4);
    }
    // Atama: işe gidenlerin bir kısmı iki türü kullanır, her biri bir aktarma yapar.
    const asg = g.sim.traffic.compute();
    const s = asg.summary;
    expect(s.byMode.transit).toBeGreaterThan(0);
    expect(s.multimodal).toBeCloseTo(s.byMode.transit, 6);
    expect(s.transferTrips).toBeCloseTo(s.byMode.transit, 6);
    // Aktarma iki yönde sayılır: dönüşte de otobüsten metroya bir aktarma.
    expect(s.transfers).toBeCloseTo(2 * s.byMode.transit, 6);
    // Ana tür en uzun binilen tür: otobüs 21 kare, metro 14 kare (daha hızlı).
    expect(s.transitByMode.bus).toBeCloseTo(s.byMode.transit, 6);
  });

  it("gün sonu geçmişi: tür başına yolcu ve aktarma; eski kayıttaki günde bu alanlar yok kalır", () => {
    const { g } = metroBus();
    g.sim.refresh();
    g.sim.advanceDays(1);
    const day = g.sim.traffic.history[g.sim.traffic.history.length - 1];
    const lines = [...g.sim.transit.lastDay.entries()].map(([id, d]) => ({ mode: g.sim.transit.lineOf(id)!.mode, carried: d.carried }));
    const carried = (m: string) => lines.filter((l) => l.mode === m).reduce((a, l) => a + l.carried, 0);
    expect(day.metroRiders).toBeGreaterThan(0);
    expect(day.metroRiders).toBeCloseTo(Math.round(carried("metro") * 10) / 10, 6);
    expect(day.busRiders).toBeCloseTo(Math.round(carried("bus") * 10) / 10, 6);
    // Raylı hatların yolcusu artık feribota yazılmaz.
    expect(day.ferryRiders).toBe(0);
    expect(day.tramRiders).toBe(0);
    expect(day.airPassengers).toBe(0);
    expect(day.transfers).toBeGreaterThan(0);
    const old = { ...day } as Record<string, unknown>;
    for (const k of ["tramRiders", "metroRiders", "railRiders", "hsrRiders", "airPassengers", "transfers"]) delete old[k];
    g.sim.traffic.loadState({ factors: [], history: [old] } as never);
    const back = g.sim.traffic.history[0];
    expect(back.metroRiders).toBeUndefined();
    expect(back.transfers).toBeUndefined();
    expect(back.busRiders).toBe(day.busRiders);
  });

  it("aynı yerde olmak yetmez: yaya bağlantısı yoksa aktarma ve merkez yok, yolculuk yapılamaz diye sayılır", () => {
    const open = metroBus();
    const transit = open.g.sim.transit;
    expect(transit.hubs().length).toBe(1);
    const { g, homes, offices } = metroBus(true);
    expect(g.sim.transit.hubs()).toEqual([]);
    for (let pf = 0; pf < TRAVELERS.profiles.length; pf++) expect(g.sim.transit.journey(homes[2].id, offices[2].id, pf)).toBeNull();
    // İşe gidiş: yol da kesik, yürümek uzak: yapılamayan yolculuk amaca göre de sayılır.
    const s = g.sim.traffic.compute().summary;
    expect(s.unreachable).toBeGreaterThan(0);
    expect(s.unreachableByPurpose[0]).toBeCloseTo(s.unreachable, 6);
    expect(s.unreachableByPurpose.reduce((a, b) => a + b, 0)).toBeCloseTo(s.unreachable, 6);
    // Yol tamamlanınca aktarma yapılır, merkez oluşur, yolculuklar yapılır.
    road(g, 28, 10, 30, 10);
    g.sim.refresh();
    expect(g.sim.transit.hubs().length).toBe(1);
    expect(g.sim.transit.journey(homes[2].id, offices[2].id, 0)).not.toBeNull();
    expect(g.sim.traffic.compute().summary.unreachable).toBe(0);
  });

  it("aktarma merkezi: türler, hatlar ve duraklar; aktarmalar binilen durakta, iki yönde sayılır", () => {
    const { g, mm, mid, mw, east, metro, bus } = metroBus();
    const transit = g.sim.transit;
    const [hub] = transit.hubs();
    expect(hub.modes).toEqual(["bus", "metro"]);
    expect(hub.lines).toEqual([metro, bus].sort((a, b) => a - b));
    expect(hub.stops).toEqual([mm.id, mid.id].sort((a, b) => a - b));
    expect(hub.anchor).toBe(mm.id);
    expect(hub.terminals).toEqual([]);
    expect(transit.hubOfBuilding(mid.id)?.hub).toBe(hub);
    expect(transit.hubOfBuilding(mw.id)).toBeNull();
    expect(transit.hubOfBuilding(east.id)).toBeNull();
    const asg = g.sim.traffic.compute();
    const persons = asg.summary.byMode.transit;
    expect(persons).toBeGreaterThan(0);
    const load = asg.hubLoads[0];
    // Gidişte orta durakta otobüse, dönüşte orta istasyonda metroya binilir.
    expect(load.transfers).toBeCloseTo(2 * persons, 6);
    expect(load.pairs[mi("metro") * MODE_COUNT + mi("bus")]).toBeCloseTo(persons, 6);
    expect(load.pairs[mi("bus") * MODE_COUNT + mi("metro")]).toBeCloseTo(persons, 6);
    expect(load.air).toBe(0);
    const at = (id: number) => asg.stopTransfers[[...Array(transit.stopCount()).keys()].find((i) => transit.stopIdAt(i) === id)!];
    expect(at(mid.id)).toBeCloseTo(persons, 6);
    expect(at(mm.id)).toBeCloseTo(persons, 6);
  });

  it("aynı hattın komşu durakları birleşmez; yalnız otobüs hatlarının buluştuğu durak merkez değildir", () => {
    const { g, west, mid, east } = busCorridor();
    expect(g.createLine({ mode: "bus", stops: [west.id, mid.id], loop: false, headway: 10 }).ok).toBe(true);
    expect(g.createLine({ mode: "bus", stops: [mid.id, east.id], loop: false, headway: 10 }).ok).toBe(true);
    expect(g.sim.transit.hubs()).toEqual([]);
    // Otobüsten otobüse aktarma yine yapılır ve sayılır (merkez dışı).
    const s = g.sim.traffic.compute().summary;
    expect(s.byMode.transit).toBeGreaterThan(0);
    expect(s.transferTrips).toBeCloseTo(s.byMode.transit, 6);
    expect(s.multimodal).toBe(0);
  });
});

describe("durak ağı", () => {
  it("her ulaşılabilir durak çifti ve profil için aşamalar kurulur; izden süre ve maliyet tabloyla aynı", () => {
    const { g, stops } = roadCity(96, 150, { stops: true });
    const rows = stops.filter((r) => r.length >= 2);
    // Şerit hatları (biri halka), dikey bağlantı hattı ve aynı durakları farklı aralıkla dolaşan bir hat.
    const made = [
      g.createLine({ mode: "bus", stops: rows[0].map((b) => b.id), loop: false, headway: 10 }),
      g.createLine({ mode: "bus", stops: rows[2].map((b) => b.id), loop: rows[2].length >= 3, headway: 15 }),
      g.createLine({ mode: "bus", stops: rows.slice(0, 6).map((r) => r[0].id), loop: false, headway: 15 }),
      g.createLine({ mode: "bus", stops: rows.slice(0, 4).map((r) => r[r.length - 1].id), loop: false, headway: 20 }),
      g.createLine({ mode: "bus", stops: [...rows[0]].reverse().map((b) => b.id), loop: false, headway: 5 }),
    ];
    for (const r of made) expect(r.ok, r.message).toBe(true);
    const transit = g.sim.transit;
    const plans = transit.loadedPlans();
    const S = transit.stopCount();
    expect(S).toBeGreaterThan(10);
    const xferOf = (i: number) => transferMinutesAt(g.world.buildings.get(transit.stopIdAt(i)));
    let checked = 0;
    for (let pf = 0; pf < TRAVELERS.profiles.length; pf++) {
      const tp = TRAVELERS.profiles[pf];
      for (let a = 0; a < S; a++) {
        for (let b = 0; b < S; b++) {
          if (a === b) continue;
          const exists = transit.journeyExists(a, b, pf);
          const tr = transit.trace(a, b, pf);
          expect(!!tr, `${a}→${b} profil ${pf}`).toBe(exists);
          if (!tr) continue;
          checked++;
          expect(transit.boardStop(tr.rides[0])).toBe(a);
          let cost = 0;
          let time = 0;
          tr.rides.forEach((r, k) => {
            const plan = plans[r.plan];
            const wait = plan.headway / 2;
            const at = transit.boardStop(r);
            if (k > 0) {
              cost += tp.transfer * MODE_CHOICE.transferPenalty + tp.walk * xferOf(at);
              time += xferOf(at);
            }
            cost += tp.wait * wait + MODE_CHOICE.boardingPenalty + transit.fares[plan.line.mode] / tp.valueOfTime;
            cost += r.minutes * (1 + (MODE_CHOICE.rideComfort[plan.line.mode] - 1) * tp.comfort + MODE_CHOICE.rideReliability[plan.line.mode] * tp.reliability);
            time += wait + r.minutes;
          });
          cost += tr.walkMinutes * tp.walk + tr.walks * tp.transfer * MODE_CHOICE.transferPenalty;
          time += tr.walkMinutes;
          expect(tr.waitMinutes + tr.rideMinutes + tr.walkMinutes + tr.changeMinutes).toBeCloseTo(time, 6);
          const net = transit as unknown as { stopNet(): { cost: Float32Array[]; time: Float32Array[] } };
          expect(net.stopNet().time[pf][a * S + b]).toBeCloseTo(time, 3);
          expect(net.stopNet().cost[pf][a * S + b]).toBeCloseTo(cost, 3);
        }
      }
    }
    expect(checked).toBeGreaterThan(S);
  });
});

describe("havalimanı aktarması", () => {
  it("terminalin önündeki otobüs durağı merkez olur; havalimanı yolcusunun otobüsle gelişi ve dönüşü uçağa aktarma sayılır", () => {
    const { g, terminal } = airField();
    const homes: Building[] = [];
    for (let k = 0; k < 4; k++) homes.push(place(g, "apartment", 6 + k * 3, 11, 0));
    for (const h of homes) households(g, h, 10, { size: 3, workers: 1, kind: 0 });
    const town = place(g, "bus_stop", 18, 11, 2);
    const gate = place(g, "bus_stop", 12, 50, 2);
    g.sim.refresh();
    const bus = g.createLine({ mode: "bus", stops: [town.id, gate.id], loop: false, headway: 10 });
    expect(bus.ok, bus.message).toBe(true);
    const flight = g.createLine({ mode: "air", stops: [terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 });
    expect(flight.ok, flight.message).toBe(true);
    const transit = g.sim.transit;
    const found = transit.hubOfBuilding(terminal.id);
    expect(found).not.toBeNull();
    expect(found!.hub.modes).toEqual(["bus", "air"]);
    expect(found!.hub.terminals).toEqual([terminal.id]);
    expect(found!.hub.stops).toEqual([gate.id]);
    expect(transit.hubOfBuilding(gate.id)?.index).toBe(found!.index);
    const asg = g.sim.traffic.compute();
    const byBus = asg.summary.purposeModes[6].transit;
    expect(byBus).toBeGreaterThan(0);
    const load = asg.hubLoads[found!.index];
    expect(load.air).toBeCloseTo(2 * byBus, 6);
    expect(load.pairs[mi("bus") * MODE_COUNT + mi("air")]).toBeCloseTo(byBus, 6);
    expect(load.pairs[mi("air") * MODE_COUNT + mi("bus")]).toBeCloseTo(byBus, 6);
    expect(load.transfers).toBe(0);
  });
});

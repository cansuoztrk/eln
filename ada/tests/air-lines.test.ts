import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AIRCRAFT, AIRPORT } from "../src/game/catalog/air";
import { MODES } from "../src/game/catalog/transport";
import { BALANCE } from "../src/game/economy/balance";
import type { Game } from "../src/game/game";
import { deserializeGame, exportSave, importSave, serializeGame, type SaveGame } from "../src/game/save/serialize";
import { airDemand, airFareFactor, airFrequencyFactor, type AirMarketLine } from "../src/game/sim/airDemand";
import { AIR, TRANSIT } from "../src/game/sim/balance";
import { packHousehold } from "../src/game/sim/serialize";
import { airborneMinutes, airRotations, airTicket, rollMinutes } from "../src/game/transport/airLines";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import { railState } from "../src/game/transport/RailNetwork";
import type { Building } from "../src/game/world/world";
import { airField, households, place, road } from "./helpers";

/**
 * Aşama 4.6b: uçuş hatları. Hat çözümü (uçlar, pist, menzil, taksi yolları, park yeri havuzu), günlük
 * tarife ve pist kuyruğu, nüfustan gelen talep, koltuk ve terminal kapasitesi, gün sonu hesabı ve kayıt.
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

/** Kuzeydeki yolun kenarında dört apartman, her birinde on hane (üçer kişi). */
function town(g: Game): Building[] {
  const homes: Building[] = [];
  for (let k = 0; k < 4; k++) homes.push(place(g, "apartment", 6 + k * 3, 11, 0));
  for (const h of homes) households(g, h, 10, { size: 3, workers: 1 });
  return homes;
}

/** Hazır bölgesel havalimanı (40,20; 8×5), önünde yol, yanında elektrik ve su. */
function regional(g: Game): Building {
  const b = place(g, "airport", 40, 20, 0);
  place(g, "wind_turbine", 48, 20);
  place(g, "water_pump", 48, 21);
  road(g, 30, 25, 47, 25);
  g.sim.refresh();
  if (!g.sim.city.sims.get(b.id)?.active) throw new Error("bölgesel havalimanı çalışmıyor");
  return b;
}

/**
 * İkinci modüler havalimanı (doğuda, 2 km'lik pist): taksi yolu, `stands` kadar köprülü park yeri, terminal,
 * kule, elektrik ve su; terminalin önündeki yol batıdaki ana yola bağlanır. İlk havalimanına uzaklık 3,2 km.
 */
function eastField(g: Game, stands = 1): { terminal: Building; stands: Building[] } {
  const T = TRACK_BY_KEY;
  const track = (type: number, ax: number, az: number, bx: number, bz: number) => {
    const r = g.buildTrack(ax, az, bx, bz, type as never);
    if (!r.ok) throw new Error(`ray ${ax},${az} → ${bx},${bz}: ${r.message}`);
  };
  track(T.runway.id, 40, 35, 59, 35);
  track(T.taxiway.id, 42, 35, 42, 39);
  track(T.taxiway.id, 42, 39, 57, 39);
  track(T.taxiway.id, 57, 39, 57, 35);
  const list: Building[] = [];
  for (let k = 0; k < stands; k++) list.push(place(g, "aircraft_stand", 44 + k * 2, 40, 2));
  const terminal = place(g, "air_terminal", 44, 42, 0);
  place(g, "wind_turbine", 48, 42);
  place(g, "wind_turbine", 48, 43);
  place(g, "atc_tower", 48, 41);
  place(g, "water_pump", 49, 41);
  road(g, 31, 44, 50, 44);
  g.sim.refresh();
  if (!g.sim.city.sims.get(terminal.id)?.active) throw new Error("doğu terminali çalışmıyor");
  return { terminal, stands: list };
}

const anakent = (terminal: Building, extra: Record<string, unknown> = {}) => ({ mode: "air" as const, stops: [terminal.id], loop: false, aircraft: "narrowbody" as const, virtual: "anakent", vehicles: 1, headway: 180, ...extra });

describe("uçuş hattı çözümü", () => {
  it("harita dışı varış: süreler gerçek taksi yollarından ve uçağın değerlerinden; tarife tam dakika", () => {
    const { g, terminal, stands } = airField();
    const plan = g.previewLine(anakent(terminal));
    expect(plan.problems).toEqual([]);
    expect(plan.ok).toBe(true);
    const a = plan.air!;
    const jet = AIRCRAFT.narrowbody;
    expect(a.km).toBe(180);
    expect(a.virtual).toBe("anakent");
    expect(a.away).toBeNull();
    // Köprülü kapılar önce, kimlik sırasıyla: hattın ilk park yeri ilk park yeri.
    expect(a.home.stand).toBe(stands[0].id);
    expect(a.home.contact).toBe(true);
    expect(a.stands).toEqual([stands[0].id]);
    expect(a.room).toBe(2);
    // Taksi: park yerinin önündeki taksi yolundan pistin batı ucuna (8,40); iniş koşusundan sonra park yerine.
    const W = g.world.width;
    const out = a.home.taxiOut!.states;
    expect(out[out.length - 1] >> 3).toBe(40 * W + 8);
    expect(out[0] >> 3).toBe(44 * W + 12);
    const back = a.home.taxiIn!.states;
    const exit = Math.ceil((jet.minRunwayM * 0.6) / 100 - 1e-9);
    expect(back[0]).toBe(railState(40 * W + 8 + exit, 2));
    expect(back[back.length - 1] >> 3).toBe(44 * W + 12);
    expect(a.home.taxiOutMinutes).toBeCloseTo(a.home.taxiOut!.profile.total / 60, 9);
    // Blok süresi: taksi + hizalanma + koşu + uçuş + koşu + harita dışı taksi.
    expect(a.rollMinutes).toBeCloseTo(rollMinutes(jet), 9);
    expect(a.airMinutes).toBeCloseTo(airborneMinutes(jet, 180), 9);
    expect(a.airMinutes).toBeCloseTo((180 / jet.cruiseKmh) * 60 + jet.climbDescentMinutes * (180 / AIR.fullClimbKm), 9);
    const half = AIRPORT.virtualTaxiMinutes / 2;
    expect(a.blockOut).toBeCloseTo(a.home.taxiOutMinutes + AIR.lineUpMinutes + 2 * a.rollMinutes + a.airMinutes + half, 9);
    expect(a.blockBack).toBeCloseTo(half + AIR.lineUpMinutes + 2 * a.rollMinutes + a.airMinutes + a.home.taxiInMinutes, 9);
    // Tarife adımları: dönüş kalkışı 5'in katı, tur 5'in katı ve gerçek süreden kısa değil.
    expect(a.backDepOffset % AIR.scheduleStep).toBe(0);
    expect(a.backDepOffset).toBeGreaterThanOrEqual(a.blockOut + jet.turnaroundMinutes);
    expect(a.backArrOffset).toBeGreaterThanOrEqual(a.backDepOffset + a.blockBack);
    expect(plan.cycle % AIR.scheduleStep).toBe(0);
    expect(plan.cycle).toBeGreaterThanOrEqual(a.backArrOffset + a.home.turnMinutes);
    expect(plan.needed).toBe(Math.ceil(plan.cycle / 180));
    expect(plan.headway).toBe(180);
  });

  it("pist, menzil, uçak ve varış denetimleri", () => {
    const { g, terminal } = airField();
    const wide = g.previewLine(anakent(terminal, { aircraft: "widebody" }));
    expect(wide.ok).toBe(false);
    expect(wide.problems.join(" ")).toContain(`en az ${AIRCRAFT.widebody.minRunwayM.toLocaleString("tr-TR")} m pist`);
    const far = g.previewLine(anakent(terminal, { virtual: "uzakdogu" }));
    expect(far.ok).toBe(false);
    expect(far.problems.join(" ")).toContain("menzilinin dışında");
    expect(g.previewLine(anakent(terminal, { vehicles: 0 })).problems).toContain("Hatta hiç uçak yok: uçak satın al.");
    expect(g.previewLine(anakent(terminal, { virtual: "yok-böyle-bir-yer" })).problems).toContain("Hattın varış noktası artık yok.");
    expect(g.createLine(anakent(terminal, { aircraft: undefined })).message).toBe("Uçak türünü seç.");
    // Park yeri durak olamaz; iki havalimanı yoksa varışsız hat kurulamaz.
    const stand = [...g.world.buildings.values()].find((b) => b.defId === "aircraft_stand")!;
    expect(g.stopProblem("air", stand.id)).toContain("yalnızca bölgesel havalimanı ya da yolcu terminali");
    expect(g.previewLine(anakent(terminal, { virtual: null })).problems[0]).toContain("iki havalimanı arasında");
  });

  it("kule elektriksiz kalınca hat durur ve sorunu yazılır", () => {
    const { g, terminal, tower } = airField();
    const r = g.createLine(anakent(terminal));
    expect(r.ok, r.message).toBe(true);
    // Kulenin elektriği kesilir: rüzgâr türbinleri yıkılır.
    for (const b of [...g.world.buildings.values()].filter((x) => x.defId === "wind_turbine")) expect(g.demolishBuilding(b.id).ok).toBe(true);
    g.sim.refresh();
    expect(g.sim.city.sims.get(tower.id)?.active).toBe(false);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    expect(plan.ok).toBe(false);
    expect(plan.problems.join(" ")).toContain("Ana üs: kontrol kulesi çalışmıyor");
    expect(g.sim.air.day().flights).toEqual([]);
  });

  it("iki havalimanı arası: bölgesel havalimanının kısa pisti yalnızca pervaneliye yeter, kısa uçuşta tırmanış kısalır", () => {
    const { g, terminal } = airField();
    const port = regional(g);
    const prop = g.previewLine({ mode: "air", stops: [terminal.id, port.id], loop: false, aircraft: "turboprop", vehicles: 1, headway: 120 });
    expect(prop.problems).toEqual([]);
    const a = prop.air!;
    const km = Math.hypot(44 - 14, 22.5 - 48) / 10;
    expect(a.km).toBeCloseTo(km, 9);
    expect(a.away!.regional).toBe(true);
    expect(a.away!.complex).toBe(port.id);
    expect(a.away!.taxiInMinutes).toBe(AIRPORT.regionalTaxiMinutes);
    expect(a.airMinutes).toBeCloseTo((km / AIRCRAFT.turboprop.cruiseKmh) * 60 + AIRCRAFT.turboprop.climbDescentMinutes * AIR.minClimbShare, 9);
    expect(a.blockOut).toBeCloseTo(a.home.taxiOutMinutes + AIR.lineUpMinutes + 2 * a.rollMinutes + a.airMinutes + AIRPORT.regionalTaxiMinutes, 9);
    const jet = g.previewLine({ mode: "air", stops: [terminal.id, port.id], loop: false, aircraft: "narrowbody", vehicles: 1, headway: 120 });
    expect(jet.ok).toBe(false);
    expect(jet.problems.join(" ")).toContain(`Varış havalimanı: dar gövdeli jet için en az ${AIRCRAFT.narrowbody.minRunwayM.toLocaleString("tr-TR")} m pist`);
    const same = g.previewLine({ mode: "air", stops: [terminal.id, terminal.id], loop: false, aircraft: "turboprop", vehicles: 1, headway: 120 });
    expect(same.problems.join(" ")).toContain("aynı havalimanında");
  });
});

describe("uçak filosu", () => {
  it("uçaklar satın alınır, apron park yeri kadar uçar; tür değişince eskiler satılır; hat silinince iade", () => {
    const { g, terminal } = airField();
    const price = AIRCRAFT.narrowbody.price;
    const tooMany = g.createLine(anakent(terminal, { vehicles: 3 }));
    expect(tooMany.ok).toBe(false);
    expect(tooMany.message).toContain("2 uçaklık park yeri");
    const r = g.createLine(anakent(terminal, { vehicles: 2, headway: 60 }));
    expect(r.ok, r.message).toBe(true);
    expect(r.cost).toBe(2 * price);
    const id = r.line!.id;
    const plan = g.sim.transit.planOf(id)!;
    expect(plan.fleet).toBe(2);
    expect(plan.air!.stands.length).toBe(2);
    // Park yerleri doldu: ikinci hat uçamaz.
    const second = g.previewLine(anakent(terminal, { virtual: "kuzey" }));
    expect(second.ok).toBe(false);
    expect(second.problems).toContain("Ana üsteki apronda yer kalmadı: park yeri ekle ya da başka hatların uçaklarını azalt.");
    // Tür değişimi: iki pervaneli alınır, iki jet alış fiyatının iade payıyla satılır.
    const change = g.updateLine(id, { aircraft: "turboprop" });
    expect(change.ok, change.message).toBe(true);
    expect(change.cost).toBe(2 * AIRCRAFT.turboprop.price - Math.round(2 * price * BALANCE.vehicleRefund));
    expect(g.sim.transit.lineOf(id)!.aircraft).toBe("turboprop");
    expect(g.updateLine(id, { vehicles: 0 }).ok).toBe(false);
    const del = g.deleteLine(id);
    expect(del.ok).toBe(true);
    expect(del.cost).toBe(-Math.round(2 * AIRCRAFT.turboprop.price * BALANCE.vehicleRefund));
  });
});

describe("tarife ve pist kuyruğu", () => {
  it("seferler ilk saatten etkin aralıkla; uçuş numaraları gidişte tek, dönüşte çift; kuyruk yoksa gecikme yok", () => {
    const { g, terminal } = airField();
    const r = g.createLine(anakent(terminal));
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    const day = g.sim.air.day();
    const rotations = airRotations(plan);
    expect(rotations).toBe(Math.ceil(((23 - 6) * 60) / 180));
    expect(day.flights.length).toBe(2 * rotations);
    const code = `U${r.line!.id}`;
    day.flights.forEach((f, i) => {
      const k = Math.floor(i / 2);
      expect(f.no).toBe(`${code}${String(i + 1).padStart(2, "0")}`);
      expect(f.out).toBe(i % 2 === 0);
      expect(f.sched).toBe(360 + k * 180 + (f.out ? 0 : plan.air!.backDepOffset));
      expect(f.dep).toBe(f.sched);
      expect(f.takeoff).toBeGreaterThan(f.dep);
      expect(f.landing).toBeGreaterThan(f.takeoff);
      expect(f.arr).toBeLessThanOrEqual(f.schedArr + 1e-9);
      expect(f.seats).toBe(AIRCRAFT.narrowbody.seats);
    });
  });

  it("aynı anda kalkmak isteyen uçaklar pistte sıra bekler; gecikme uçağın sonraki seferine yayılır", () => {
    const { g, terminal } = airField();
    const port = regional(g);
    // Bölgesel havalimanından iki hat aynı saatte kalkar: pist saatte 12 hareket (5 dk ara).
    const a = g.createLine({ mode: "air", stops: [port.id], loop: false, aircraft: "turboprop", virtual: "anakent", vehicles: 1, headway: 30 });
    const b = g.createLine({ mode: "air", stops: [port.id], loop: false, aircraft: "turboprop", virtual: "kuzey", vehicles: 1, headway: 30 });
    expect(a.ok && b.ok, `${a.message} ${b.message}`).toBe(true);
    void terminal;
    const day = g.sim.air.day();
    const first = (line: number) => day.flights.find((f) => f.line === line && f.out)!;
    const fa = first(a.line!.id);
    const fb = first(b.line!.id);
    expect(fa.sched).toBe(fb.sched);
    const sep = 60 / getMovements();
    expect(Math.abs(fb.takeoff - fa.takeoff)).toBeCloseTo(sep, 9);
    function getMovements() {
      return day.capacity.get(port.id)!.movements;
    }
    expect(getMovements()).toBe(12);
    // Zincir kuralı: bir uçağın sonraki seferi, uçak dönüp hazırlanmadan ve tarifesinden önce kalkmaz.
    let delayed = 0;
    for (const id of [a.line!.id, b.line!.id]) {
      const plan = g.sim.transit.planOf(id)!;
      const fl = day.flights.filter((f) => f.line === id);
      for (let i = 1; i < fl.length; i++) {
        const turn = fl[i].out ? plan.air!.home.turnMinutes : AIRCRAFT.turboprop.turnaroundMinutes;
        expect(fl[i].dep).toBeCloseTo(Math.max(fl[i].sched, fl[i - 1].arr + turn), 9);
        if (fl[i].dep > fl[i].sched + 1e-9) delayed++;
      }
    }
    // Sıkı tarifeli hatta (etkin aralık = tur) pist beklemesi sonraki seferleri de geciktirir.
    expect(delayed).toBeGreaterThan(0);
    // Pist aralığı hiçbir zaman ihlal edilmez.
    const moves = day.flights.flatMap((f) => [...(f.from === port.id ? [f.takeoff] : []), ...(f.to === port.id ? [f.landing] : [])]).sort((x, y) => x - y);
    for (let i = 1; i < moves.length; i++) expect(moves[i] - moves[i - 1]).toBeGreaterThanOrEqual(sep - 1e-9);
  });
});

describe("park yerleri", () => {
  it("uçak her uçuşta kendi park yerinden kalkar ve ona döner; hazır havalimanında yerleşik park yerleri sırayla", () => {
    const { g, terminal } = airField();
    const port = regional(g);
    const r = g.createLine({ mode: "air", stops: [port.id, terminal.id], loop: false, aircraft: "turboprop", vehicles: 2, headway: 30 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    // Hazır havalimanında park yerleri sırayla (0, 1); karşı uçta modüler havalimanının ilk park yeri.
    expect(plan.air!.stands).toEqual([0, 1]);
    const first = [...g.world.buildings.values()].filter((b) => b.defId === "aircraft_stand").sort((a, b) => a.id - b.id)[0];
    expect(plan.air!.awayStands).toEqual([first.id]);
    for (const f of g.sim.air.day().flights) {
      const home = plan.air!.stands[f.plane];
      expect(f.out ? f.fromStand : f.toStand).toBe(home);
      expect(f.out ? f.toStand : f.fromStand).toBe(first.id);
    }
  });

  it("karşı uçta park yeri ayrılır: oraya bağlı hatlar kalanı kullanır; yer yoksa hat kurulamaz", () => {
    const { g, terminal } = airField();
    const east = eastField(g, 1);
    // Batıdan doğuya: doğudaki tek park yeri bu hattın uçaklarına ayrılır.
    const r = g.createLine({ mode: "air", stops: [terminal.id, east.terminal.id], loop: false, aircraft: "narrowbody", vehicles: 1, headway: 120 });
    expect(r.ok, r.message).toBe(true);
    expect(g.sim.transit.planOf(r.line!.id)!.air!.awayStands).toEqual([east.stands[0].id]);
    // Doğudan kalkan bir hat için apronda yer kalmadı.
    const based = g.previewLine({ mode: "air", stops: [east.terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 });
    expect(based.problems).toContain("Ana üsteki apronda yer kalmadı: park yeri ekle ya da başka hatların uçaklarını azalt.");
    // Doğuya ikinci bir hat da inemez.
    const again = g.previewLine({ mode: "air", stops: [terminal.id, east.terminal.id], loop: false, aircraft: "narrowbody", vehicles: 1, headway: 120 });
    expect(again.problems.join(" ")).toContain("Varış havalimanının apronunda bu hattın uçaklarına yer kalmadı");
  });

  it("karşı uçta park yeri yetmezse uçak kapı bekler: bir park yerinde aynı anda tek uçak, gecikme dönüşe yayılır", () => {
    const { g, terminal } = airField();
    place(g, "aircraft_stand", 18, 45, 2);
    g.sim.refresh();
    const east = eastField(g, 1);
    const r = g.createLine({ mode: "air", stops: [terminal.id, east.terminal.id], loop: false, aircraft: "narrowbody", vehicles: 3, headway: 30 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    expect(plan.vehicles).toBe(3);
    expect(plan.air!.awayStands).toEqual([east.stands[0].id]);
    expect(plan.warnings.join(" ")).toMatch(/Varış havalimanında 2 park yeri gerekiyor, 1 ayrılabildi/);
    const day = g.sim.air.day();
    const flights = day.flights.filter((f) => f.line === r.line!.id);
    let waited = 0;
    const visits: [number, number][] = [];
    for (const f of flights) {
      if (!f.out) continue;
      // Uçağın bir sonraki uçuşu (dönüş) bu park yerinden kalkar.
      const next = flights.find((x) => x.plane === f.plane && !x.out && x.dep >= f.arr)!;
      expect(f.toStand).toBe(east.stands[0].id);
      expect(next.fromStand).toBe(f.toStand);
      expect(next.dep).toBeGreaterThanOrEqual(f.arr + plan.air!.away!.turnMinutes - 1e-9);
      visits.push([f.arr, next.dep]);
      const atGate = f.landing + plan.air!.rollMinutes + plan.air!.away!.taxiInMinutes;
      if (f.arr > atGate + 1e-9) waited++;
      expect(f.arr).toBeGreaterThanOrEqual(atGate - 1e-9);
    }
    expect(waited).toBeGreaterThan(0);
    visits.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < visits.length; i++) expect(visits[i][0]).toBeGreaterThanOrEqual(visits[i - 1][1] - 1e-9);
  });
});

describe("uçuş talebi", () => {
  it("talep nüfustan gelir: havalimanına kara yolculuğu atanır; gün sonunda gelir = yolcu × bilet, gider = uçak + km", () => {
    const { g, terminal } = airField();
    town(g);
    const r = g.createLine(anakent(terminal));
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    const asg = g.sim.traffic.compute();
    const load = asg.air!;
    const demand = load.demand.get(id)!;
    expect(demand).toBeGreaterThan(0);
    // Gidiş ve dönüş seferlerinin talebi hattın günlük talebine eşit (her yönde).
    const outDemand = load.flights.filter((f) => f.out).reduce((s, f) => s + f.demand, 0);
    const backDemand = load.flights.filter((f) => !f.out).reduce((s, f) => s + f.demand, 0);
    expect(outDemand).toBeCloseTo(demand, 9);
    expect(backDemand).toBeCloseTo(demand, 9);
    for (const f of load.flights) expect(f.pax).toBeLessThanOrEqual(f.seats);
    // Koltuk yeterli: herkes uçar; havalimanına giden kara yolculukları "Havalimanı" amacıyla sayılır.
    expect(load.ratio.get(id)).toBe(1);
    expect(asg.summary.byPurpose[6]).toBeCloseTo(demand, 6);
    expect(asg.summary.byPurpose.slice(0, 6).every((v) => v === 0)).toBe(true);

    const before = { ...g.sim.city.account };
    g.sim.advanceDays(1);
    const d = g.sim.transit.lastDay.get(id)!;
    const flights = g.sim.air.lastFlights.filter((f) => f.line === id);
    expect(flights.length).toBe(2 * airRotations(g.sim.transit.planOf(id)!));
    const carried = flights.reduce((s, f) => s + f.pax, 0);
    expect(d.carried).toBeCloseTo(carried, 9);
    expect(d.riders).toBeCloseTo(2 * demand, 6);
    expect(d.revenue).toBeCloseTo(carried * airTicket(TRANSIT.defaultFare.air, 180), 6);
    const jet = AIRCRAFT.narrowbody;
    expect(d.cost).toBeCloseTo(jet.dailyCost + flights.length * 180 * jet.costPerKm, 6);
    const acc = g.sim.city.account;
    expect(acc.airFares - before.airFares).toBeCloseTo(d.revenue, 6);
    expect(acc.airOperating - before.airOperating).toBeCloseTo(d.cost, 6);
  });

  it("bilet pahalanınca ve sefer seyrekleşince talep azalır", () => {
    const { g, terminal } = airField();
    town(g);
    const r = g.createLine(anakent(terminal));
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    // Bilet değişikliği atamayı acil yenilenecek diye işaretler; burada hemen hesaplatılır.
    const demand = () => g.sim.traffic.compute().air!.demand.get(id)!;
    const base = demand();
    g.setFare("air", TRANSIT.defaultFare.air * 2);
    expect(demand()).toBeCloseTo(base / 2, 9);
    g.setFare("air", 0);
    expect(demand()).toBeCloseTo(base * AIR.maxFareBoost, 9);
    g.setFare("air", TRANSIT.defaultFare.air);
    const flightsBefore = airRotations(g.sim.transit.planOf(id)!);
    expect(g.updateLine(id, { headway: 480 }).ok).toBe(true);
    const flightsAfter = airRotations(g.sim.transit.planOf(id)!);
    expect(flightsAfter).toBeLessThan(flightsBefore);
    expect(demand()).toBeCloseTo((base * airFrequencyFactor(flightsAfter)) / airFrequencyFactor(flightsBefore), 9);
  });

  it("koltuk ve terminalin saatlik yolcu kapasitesi aşılmaz", () => {
    const { g, terminal } = airField();
    const r = g.createLine(anakent(terminal));
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    const many = g.sim.air.allocate(new Map([[id, 10_000]]));
    for (const f of many.flights) expect(f.pax).toBe(AIRCRAFT.narrowbody.seats);
    expect(many.ratio.get(id)).toBeCloseTo((many.flights.length * AIRCRAFT.narrowbody.seats) / 20_000, 9);
    // Terminal saatte 100 yolcu işleyebilseydi: her saatte kalkan + inen yolcu 100'ü geçmez.
    const day = g.sim.air.day();
    const cx = day.flights[0].from;
    day.capacity.set(cx, { ...day.capacity.get(cx)!, passengers: 100 });
    const capped = g.sim.air.allocate(new Map([[id, 10_000]]));
    const perHour = new Map<number, number>();
    for (const f of capped.flights) {
      if (f.from === cx) perHour.set(Math.floor(f.dep / 60), (perHour.get(Math.floor(f.dep / 60)) ?? 0) + f.pax);
      if (f.to === cx) perHour.set(Math.floor(f.arr / 60), (perHour.get(Math.floor(f.arr / 60)) ?? 0) + f.pax);
    }
    for (const v of perHour.values()) expect(v).toBeLessThanOrEqual(100 + 1e-9);
    expect(capped.ratio.get(id)!).toBeLessThan(many.ratio.get(id)!);
  });
});

describe("talep işlevi", () => {
  const line = (over: Partial<AirMarketLine> = {}): AirMarketLine => ({ id: 1, home: { complex: 10, terminal: 10 }, away: null, virtual: "anakent", flights: 6, blockOut: 30, blockBack: 30, headway: 180, ...over });
  const origin = (id: number, gen: number) => ({ id, people: gen * 100, gen, own: 0.5 });

  it("erişim süresi talebi üstel azaltır, sınırın ötesinde talep yok; varış payı ağırlıkla", () => {
    const near = airDemand([origin(1, 100)], [[{ id: 10, time: 10 }]], [line()], new Map([[10, 10]]), TRANSIT.defaultFare.air);
    const far = airDemand([origin(1, 100)], [[{ id: 10, time: 40 }]], [line()], new Map([[10, 10]]), TRANSIT.defaultFare.air);
    const none = airDemand([origin(1, 100)], [[{ id: 10, time: AIR.accessMaxMinutes + 1 }]], [line()], new Map([[10, 10]]), TRANSIT.defaultFare.air);
    expect(far.lineDemand.get(1)! / near.lineDemand.get(1)!).toBeCloseTo(Math.exp(-AIR.accessBeta * 30), 9);
    expect(none.lineDemand.get(1)).toBe(0);
    const total = 12 + 8 + 4 + 2 + 6 + 5 + 3;
    expect(near.lineDemand.get(1)).toBeCloseTo(100 * (12 / total) * Math.exp(-AIR.accessBeta * 10) * airFrequencyFactor(6), 9);
    expect(near.trips).toEqual([{ origin: 1, terminal: 10, line: 1, persons: near.lineDemand.get(1)!, own: near.lineDemand.get(1)! * 0.5 }]);
    expect(airFareFactor(TRANSIT.defaultFare.air)).toBe(1);
  });

  it("haritadaki iki havalimanı arasında kara yolculuğu kısa ise uçan azalır; kendi havalimanına uçulmaz", () => {
    const p2p = line({ virtual: null, away: { complex: 20, terminal: 20 } });
    const complexes = new Map([
      [10, 10],
      [20, 20],
    ]);
    const origins = [origin(1, 100), origin(2, 100)];
    // Köken 1 havalimanı 10'a yakın; köken 2 havalimanı 20'ye yakın. Kara yolu yoksa (20'ye erişim listede yok):
    const isolated = airDemand(origins, [[{ id: 10, time: 5 }], [{ id: 20, time: 5 }]], [p2p], complexes, TRANSIT.defaultFare.air);
    // Kara yolu kısa (köken 1 → 20: 20 dk):
    const bridged = airDemand(
      origins,
      [
        [
          { id: 10, time: 5 },
          { id: 20, time: 20 },
        ],
        [{ id: 20, time: 5 }],
      ],
      [p2p],
      complexes,
      TRANSIT.defaultFare.air,
    );
    const from1 = (r: typeof isolated) => r.trips.filter((t) => t.origin === 1).reduce((s, t) => s + t.persons, 0);
    expect(from1(isolated)).toBeGreaterThan(0);
    expect(from1(bridged)).toBeLessThan(from1(isolated) * 0.1);
    // Köken 1'in yolcuları 10'dan, köken 2'ninkiler 20'den uçar.
    expect(new Set(isolated.trips.filter((t) => t.origin === 1).map((t) => t.terminal))).toEqual(new Set([10]));
    expect(new Set(isolated.trips.filter((t) => t.origin === 2).map((t) => t.terminal))).toEqual(new Set([20]));
  });
});

describe("kayıt", () => {
  const state = (g: Game) => ({
    minutes: g.sim.time.minutes,
    money: g.economy.money,
    households: [...g.sim.city.households.values()].map(packHousehold),
    account: g.sim.city.account,
    rng: g.sim.city.rng.state,
    transit: g.sim.transit.saveState(),
    air: g.sim.air.saveState(),
  });

  it("uçuş hatları ve son günün uçuşları kaydedilir; kaydet → yükle → devam birebir aynı", () => {
    const { g, terminal } = airField();
    town(g);
    const r = g.createLine(anakent(terminal, { name: "Anakent seferi" }));
    expect(r.ok, r.message).toBe(true);
    g.setFare("air", 6.5);
    g.sim.advanceDays(2);
    expect(g.sim.air.lastFlights.length).toBeGreaterThan(0);
    const back = deserializeGame(importSave(exportSave(serializeGame(g, null)))).game;
    expect(state(back)).toEqual(state(g));
    const line = back.sim.transit.lines[0];
    expect([line.mode, line.aircraft, line.virtual, line.vehicles, line.name]).toEqual(["air", "narrowbody", "anakent", 1, "Anakent seferi"]);
    expect(back.sim.transit.fares.air).toBe(6.5);
    g.sim.advanceDays(1);
    back.sim.advanceDays(1);
    expect(state(back)).toEqual(state(g));
    expect(back.economy.ledger).toEqual(g.economy.ledger);
  });

  it("bozuk uçuş kayıtları ayıklanır; uçak türü olmayan uçuş hattı ve sürüm 3 kayıttaki uçuş hattı yok sayılır", () => {
    const { g, terminal } = airField();
    const r = g.createLine(anakent(terminal));
    expect(r.ok, r.message).toBe(true);
    g.sim.advanceDays(1);
    const save = serializeGame(g, null) as SaveGame;
    const sim = save.sim as unknown as { transit: { lines: Record<string, unknown>[] }; air: { flights: Record<string, unknown>[] } };
    const good = sim.air.flights.length;
    expect(good).toBeGreaterThan(0);
    sim.air.flights.push({ ...sim.air.flights[0], sched: "dün" }, { ...sim.air.flights[0], line: 999 }, { ...sim.air.flights[0], arr: -5 });
    const loaded = deserializeGame(structuredClone(save)).game;
    expect(loaded.sim.air.lastFlights.length).toBe(good);
    // Uçak türü bozuk hat atlanır (uçakların değeri bilinmez).
    const broken = structuredClone(save);
    (broken.sim as unknown as typeof sim).transit.lines[0].aircraft = "zeplin";
    expect(deserializeGame(broken).game.sim.transit.lines.length).toBe(0);
    // Sürüm 3 kayıtta uçuş hattı olamaz.
    const old = structuredClone(save);
    old.version = 3;
    expect(deserializeGame(old).game.sim.transit.lines.length).toBe(0);
  });
});

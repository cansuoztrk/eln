import { describe, expect, it } from "vitest";
import { AIRCRAFT } from "../src/game/catalog/air";
import { BALANCE } from "../src/game/economy/balance";
import { airportBoard, boardClock, BOARD_KEEP_MINUTES, flightPhase } from "../src/game/sim/airBoard";
import type { Flight } from "../src/game/sim/AirSystem";
import { airportName, complexOfBuilding } from "../src/game/transport/airports";
import { airStopProblem } from "../src/game/transport/lineDraft";
import { fleetChangeCost, lineFleetCost } from "../src/game/transport/lines";
import { airField, place, road } from "./helpers";

/**
 * Aşama 4.6d: uçuş hattı aracının durak kuralı, filo bedeli, havalimanı adı ve kalkış/varış panosu.
 * Pano satırları tarifeden ve ayrık olaylı benzetimin saatlerinden gelir; burada hem elle kurulan
 * uçuşlarla hem de gerçek bir hattın günüyle denetlenir.
 */

const flight = (o: Partial<Flight>): Flight => ({
  no: "U101",
  line: 1,
  out: true,
  plane: 0,
  from: 10,
  to: -1,
  fromStand: -1,
  toStand: -1,
  virtual: "anakent",
  sched: 360,
  schedArr: 420,
  dep: 360,
  takeoff: 370,
  landing: 410,
  arr: 420,
  seats: 70,
  demand: 0,
  pax: 0,
  ...o,
});

describe("uçuş hattı taslağı", () => {
  it("ilk havalimanı ana üs, ikincisi varış; harita dışı varışta tek havalimanı", () => {
    expect(airStopProblem({ stops: [], virtual: null }, 5)).toBeNull();
    expect(airStopProblem({ stops: [5], virtual: null }, 5)).toContain("ana üssü");
    expect(airStopProblem({ stops: [5], virtual: null }, 6)).toBeNull();
    expect(airStopProblem({ stops: [5, 6], virtual: null }, 6)).toContain("varışı");
    expect(airStopProblem({ stops: [5, 6], virtual: null }, 7)).toContain("iki ucu da seçili");
    expect(airStopProblem({ stops: [], virtual: "anakent" }, 6)).toBeNull();
    expect(airStopProblem({ stops: [5], virtual: "anakent" }, 6)).toContain("harita dışındaki");
  });

  it("filo bedeli: fark alınır ya da satılır; uçak türü değişirse hepsi satılıp yenisi alınır", () => {
    const tp = AIRCRAFT.turboprop.price;
    const nb = AIRCRAFT.narrowbody.price;
    expect(lineFleetCost("air", { vehicles: 1, aircraft: "turboprop" }, { vehicles: 3, aircraft: "turboprop" })).toBe(2 * tp);
    expect(lineFleetCost("air", { vehicles: 3, aircraft: "turboprop" }, { vehicles: 1, aircraft: "turboprop" })).toBe(-Math.round(2 * tp * BALANCE.vehicleRefund));
    expect(lineFleetCost("air", { vehicles: 2, aircraft: "turboprop" }, { vehicles: 2, aircraft: "narrowbody" })).toBe(2 * nb - Math.round(2 * tp * BALANCE.vehicleRefund));
    // Yeni hat: önceki filo yok.
    expect(lineFleetCost("air", { vehicles: 0 }, { vehicles: 1, aircraft: "widebody" })).toBe(AIRCRAFT.widebody.price);
    // Raylı hatta tür yok: yalnızca fark.
    expect(lineFleetCost("tram", { vehicles: 2 }, { vehicles: 5 })).toBe(fleetChangeCost("tram", 2, 5));
  });
});

describe("kalkış ve varış panosu", () => {
  it("evre ayrık olay saatlerinden: kapıda, taksi, havada, inişten sonra taksi, park yerinde", () => {
    const f = flight({});
    expect(flightPhase(f, 359)).toBe("gate");
    expect(flightPhase(f, 360)).toBe("taxiOut");
    expect(flightPhase(f, 370)).toBe("airborne");
    expect(flightPhase(f, 409)).toBe("airborne");
    expect(flightPhase(f, 410)).toBe("taxiIn");
    expect(flightPhase(f, 420)).toBe("arrived");
  });

  it("kalkış panosu: yalnızca bu havalimanından kalkanlar, saat sırasıyla; rötar tarife ile gerçekleşenin farkı", () => {
    const late = flight({ no: "U101", sched: 360, dep: 365, takeoff: 380, landing: 420, arr: 430 });
    const next = flight({ no: "U103", sched: 540, dep: 540, takeoff: 550, landing: 590, arr: 600 });
    const other = flight({ no: "U201", line: 2, from: 11, sched: 300 });
    const back = flight({ no: "U102", out: false, from: -1, to: 10, sched: 450, schedArr: 500, dep: 450, takeoff: 460, landing: 510, arr: 520 });
    const today = [next, other, back, late];
    let b = airportBoard(today, [], 10, "dep", 300);
    expect(b.rows.map((r) => r.flight.no)).toEqual(["U101", "U103"]);
    expect(b.rows[0].delay).toBe(5);
    expect(b.rows[0].expected).toBe(365);
    expect(b.rows[0].phase).toBe("gate");
    // Kalkıştan sonra satır `BOARD_KEEP_MINUTES` daha kalır, sonra iner.
    b = airportBoard(today, [], 10, "dep", 380 + BOARD_KEEP_MINUTES - 1);
    expect(b.rows[0].flight.no).toBe("U101");
    expect(b.rows[0].phase).toBe("airborne");
    b = airportBoard(today, [], 10, "dep", 380 + BOARD_KEEP_MINUTES);
    expect(b.rows.map((r) => r.flight.no)).toEqual(["U103"]);
    // Varış panosu: bu havalimanına inenler; rötar varış saatlerinden.
    const arr = airportBoard(today, [], 10, "arr", 515);
    expect(arr.rows.map((r) => r.flight.no)).toEqual(["U102"]);
    expect(arr.rows[0].delay).toBe(20);
    expect(arr.rows[0].phase).toBe("taxiIn");
    expect(airportBoard(today, [], 10, "arr", 520 + BOARD_KEEP_MINUTES).rows).toEqual([]);
  });

  it("dünden sarkan uçuş gece yarısından sonra panoda; saatleri bugünün dakikasına çevrilir", () => {
    const night = flight({ no: "U108", out: false, from: -1, to: 10, sched: 1330, schedArr: 1450, dep: 1330, takeoff: 1340, landing: 1450, arr: 1460 });
    let b = airportBoard([], [night], 10, "arr", 5);
    expect(b.rows).toHaveLength(1);
    expect(b.rows[0].yesterday).toBe(true);
    expect(b.rows[0].sched).toBe(10);
    expect(b.rows[0].expected).toBe(20);
    expect(b.rows[0].phase).toBe("airborne");
    b = airportBoard([], [night], 10, "arr", 25);
    expect(b.rows[0].phase).toBe("arrived");
    expect(airportBoard([], [night], 10, "arr", 20 + BOARD_KEEP_MINUTES).rows).toEqual([]);
    // Dünün kalkışı (gece yarısından önce kalkmış) bugünün kalkış panosuna girmez.
    expect(airportBoard([], [flight({ sched: 1300, dep: 1300, takeoff: 1310 })], 10, "dep", 5).rows).toEqual([]);
  });

  it("satır sınırı: fazlası sayılır", () => {
    const many = Array.from({ length: 10 }, (_, k) => flight({ no: `U1${String(2 * k + 1).padStart(2, "0")}`, sched: 360 + k * 60, dep: 360 + k * 60, takeoff: 370 + k * 60 }));
    const b = airportBoard(many, [], 10, "dep", 0);
    expect(b.rows).toHaveLength(8);
    expect(b.more).toBe(2);
    expect(b.rows[0].flight.no).toBe("U101");
  });

  it("panodaki saat: ertesi gün (+1), dün (dün)", () => {
    expect(boardClock(455)).toBe("07.35");
    expect(boardClock(0)).toBe("00.00");
    expect(boardClock(1510)).toBe("01.10 (+1)");
    expect(boardClock(-10)).toBe("23.50 (dün)");
  });

  it("gerçek hat: pano satırları günün tarifesindeki uçuşlar, durumları DES saatlerinden", () => {
    const { g, terminal } = airField();
    const r = g.createLine({ mode: "air", stops: [terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 });
    expect(r.ok).toBe(true);
    const cx = complexOfBuilding(g.sim.transport.airports(), terminal.id)!;
    const day = g.sim.air.day();
    const out = day.flights.filter((f) => f.out);
    const back = day.flights.filter((f) => !f.out);
    expect(out.length).toBeGreaterThan(0);
    const first = out[0];
    const dep = airportBoard(day.flights, [], cx.id, "dep", first.sched - 10);
    expect(dep.rows.length).toBe(Math.min(8, out.length));
    expect(dep.rows.every((row) => row.flight.out && row.flight.from === cx.id)).toBe(true);
    expect(dep.rows[0].flight.no).toBe(first.no);
    expect(dep.rows[0].phase).toBe("gate");
    const flying = airportBoard(day.flights, [], cx.id, "dep", first.takeoff + 1);
    expect(flying.rows[0].flight.no).toBe(first.no);
    expect(flying.rows[0].phase).toBe("airborne");
    const arr = airportBoard(day.flights, [], cx.id, "arr", 0);
    expect(arr.rows.every((row) => !row.flight.out && row.flight.to === cx.id)).toBe(true);
    expect(arr.rows.length).toBe(Math.min(8, back.length));
  });
});

describe("havalimanı adı", () => {
  it("bölgenin adı; aynı bölgede ikinci havalimanı numaralanır", () => {
    const { g, terminal } = airField();
    const regional = place(g, "airport", 40, 20, 0);
    road(g, 30, 25, 47, 25);
    g.sim.refresh();
    const list = g.sim.transport.airports();
    const a = complexOfBuilding(list, terminal.id)!;
    const b = complexOfBuilding(list, regional.id)!;
    expect(airportName(g.world, list, a)).toBe("Ada 1 Havalimanı");
    expect(airportName(g.world, list, b)).toBe("Ada 1 Havalimanı 2");
  });
});

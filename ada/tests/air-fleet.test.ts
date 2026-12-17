import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AirFleet, type AirPlane } from "../src/engine/air/airFleet";
import { aircraftLength, REGIONAL_LAYOUT, STAND_LAYOUT } from "../src/engine/air/layout";
import { GAME_MINUTES_PER_SECOND } from "../src/engine/vehicles/fleet";
import { AIRCRAFT } from "../src/game/catalog/air";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import { MODES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import type { AirLoad, Flight } from "../src/game/sim/AirSystem";
import { AIR } from "../src/game/sim/balance";
import type { Building } from "../src/game/world/world";
import { airField, place, road } from "./helpers";

/**
 * Aşama 4.6c: görsel uçaklar (çizimden bağımsız mantık). Uçak günün tarifesini ağır çekimde oynatır:
 * ilk kalkıştan önce ve son varıştan sonra kendi park yerindedir, hizmet saatleri dışında hep oradadır;
 * itme, taksi, bekleme, hizalanma ve kalkış koşusu taksi yolu ve pist karelerinin üstündedir, piste girmeden
 * önce pistin dışında bekler; kalkış koşusu pist boyunca kalkış yönündedir; harita dışına uçarken kaybolur,
 * dönüşte yaklaşma çizgisinde belirir ve park yerine döner. Hareket hiçbir anda sıçramaz; aynı durumdan
 * aynı görünüş çıkar; görsel saat duraklatılınca durur.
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
const hourOf = (m: number) => ((Math.floor(m / 60) % 24) + 24) % 24;

function westLine(vehicles = 1) {
  const f = airField();
  const r = f.g.createLine({ mode: "air", stops: [f.terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles, headway: 180 });
  expect(r.ok, r.message).toBe(true);
  const plan = f.g.sim.transit.planOf(r.line!.id)!;
  const flights = f.g.sim.air.day().flights.filter((x) => x.line === r.line!.id);
  expect(flights.length).toBeGreaterThan(1);
  return { ...f, line: r.line!, plan, flights };
}

/** Hazır bölgesel havalimanı (40,20; 8×5, döndürülmemiş), önünde yol, yanında elektrik ve su. */
function regional(g: Game): Building {
  const b = place(g, "airport", 40, 20, 0);
  place(g, "wind_turbine", 48, 20);
  place(g, "water_pump", 48, 21);
  road(g, 30, 25, 47, 25);
  g.sim.refresh();
  if (!g.sim.city.sims.get(b.id)?.active) throw new Error("bölgesel havalimanı çalışmıyor");
  return b;
}

const one = (planes: AirPlane[]): AirPlane => {
  expect(planes).toHaveLength(1);
  return { ...planes[0] };
};

/** Modüler park yerindeki duruş: burun arka kenara dönük, duruş çubuğunda. */
function standPose(b: Building, L: number): { x: number; z: number; yaw: number } {
  const front = [
    [0, 1],
    [1, 0],
    [0, -1],
    [-1, 0],
  ][b.rot];
  const off = L / 2 - STAND_LAYOUT.stopBar;
  return { x: b.x + b.w / 2 + front[0] * off, z: b.z + b.d / 2 + front[1] * off, yaw: Math.atan2(-front[0], -front[1]) };
}

const angle = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

/** [m0, m1] aralığını `step` adımlarla örnekler (oyun saati `hour` hizmet içinde). */
function sweep(fleet: AirFleet, g: Game, m0: number, m1: number, step: number, hour: number): AirPlane[][] {
  const out: AirPlane[][] = [];
  for (let m = m0; m <= m1 + 1e-9; m += step) out.push(fleet.sample(g, m, hour).map((p) => ({ ...p })));
  return out;
}

describe("uçak park yerinde", () => {
  it("ilk kalkıştan önce, son varıştan sonra ve hizmet saatleri dışında kendi park yerinde, ışıkları sönük", () => {
    const { g, stands, plan, flights } = westLine();
    const fleet = new AirFleet();
    const L = aircraftLength("narrowbody");
    const home = standPose(stands[0], L);
    const inService = hourOf(flights[0].dep);
    const check = (p: AirPlane) => {
      expect(p.ground).toBe(true);
      expect(p.fade).toBe(1);
      expect(p.flight).toBe("");
      expect(p.nav).toBe(0);
      expect(p.lamps).toBe(0);
      expect(p.x).toBeCloseTo(home.x, 6);
      expect(p.z).toBeCloseTo(home.z, 6);
      expect(angle(p.yaw, home.yaw)).toBeLessThan(1e-6);
      expect(p.y).toBeCloseTo(stands[0].baseHeight + STAND_LAYOUT.surface, 6);
    };
    check(one(fleet.sample(g, flights[0].dep - 1, inService)));
    const last = flights[flights.length - 1];
    check(one(fleet.sample(g, last.arr + 2, inService)));
    // Hizmet saatleri dışında (oyun saati) uçuşun ortasında bile park yerinde.
    const off = (plan.line.firstHour + 23) % 24;
    check(one(fleet.sample(g, flights[0].takeoff, off)));
  });
});

describe("kalkış", () => {
  it("itme, taksi, bekleme, hizalanma ve koşu taksi yolu ve pistin üstünde; piste girmeden pistin dışında beklenir", () => {
    const { g, plan, flights } = westLine();
    const fleet = new AirFleet();
    const f = flights[0];
    const hour = hourOf(f.dep);
    const W = g.world.width;
    const a = plan.air!;
    const push = Math.min(1.2, 0.35 * a.home.taxiOutMinutes);
    const tileTrack = (p: AirPlane) => g.world.track[Math.floor(p.z) * W + Math.floor(p.x)];
    // İtmeden sonra kalkış koşusunun sonuna kadar uçak hep taksi yolu ya da pist karesinde.
    const ground = sweep(fleet, g, f.dep + push, f.takeoff + a.rollMinutes - 1e-6, 0.01, hour);
    for (const s of ground) {
      const p = one(s);
      expect(p.ground).toBe(true);
      expect([T.taxiway.id, T.runway.id]).toContain(tileTrack(p));
      expect(p.flight).toBe(f.no);
      expect(p.nav).toBe(1);
    }
    // Kalkış koşusu: pist boyunca doğuya (kalkış yönü), hızlanarak; sonunda burun kalkar.
    const roll = sweep(fleet, g, f.takeoff, f.takeoff + a.rollMinutes, a.rollMinutes / 20, hour).map(one);
    for (const p of roll) {
      expect(tileTrack(p)).toBe(T.runway.id);
      expect(angle(p.yaw, Math.PI / 2)).toBeLessThan(1e-3);
      expect(p.z).toBeCloseTo(40.5, 3);
    }
    for (let k = 2; k < roll.length; k++) expect(roll[k].x - roll[k - 1].x).toBeGreaterThan(roll[k - 1].x - roll[k - 2].x - 1e-9);
    expect(roll[0].pitch).toBe(0);
    expect(roll[roll.length - 1].pitch).toBeGreaterThan(0.1);
    // Koşunun uzunluğu uçağın kalkış koşusu (m → kare).
    expect(roll[roll.length - 1].x - roll[0].x).toBeCloseTo((AIRCRAFT.narrowbody.minRunwayM * 0.6) / 100, 2);
  });

  it("pist kuyruğunda bekleyen uçak pistin dışında, öndekinin arkasında bekler", () => {
    const { g, terminal } = airField();
    const mk = (virtual: string) => g.createLine({ mode: "air", stops: [terminal.id], loop: false, aircraft: "narrowbody", virtual, vehicles: 1, headway: 180 });
    const a = mk("anakent");
    const b = mk("kuzey");
    expect(a.ok && b.ok, `${a.message} ${b.message}`).toBe(true);
    const day = g.sim.air.day();
    const first = (line: number) => day.flights.find((x) => x.line === line && x.out)!;
    const fa = first(a.line!.id);
    const fb = first(b.line!.id);
    // Aynı anda kalkmak isterler; ikincisi pistin boşalmasını bekler.
    expect(fa.sched).toBe(fb.sched);
    const [lead, late] = fa.takeoff < fb.takeoff ? [fa, fb] : [fb, fa];
    const taxiOut = g.sim.transit.planOf(late.line)!.air!.home.taxiOutMinutes;
    const atHold = late.dep + taxiOut;
    expect(late.takeoff - AIR.lineUpMinutes - atHold).toBeGreaterThan(1);
    const fleet = new AirFleet();
    const hour = hourOf(late.dep);
    const W = g.world.width;
    const L = aircraftLength("narrowbody");
    // Sıradaki uçak, kendi hizalanması başlayana kadar (en geç kalkışından 1,5 dk önce) yerinde bekler.
    let prev: AirPlane | null = null;
    let near = 0;
    for (let m = atHold + 0.01; m <= late.takeoff - 1.5; m += 0.05) {
      const planes = fleet.sample(g, m, hour).map((p) => ({ ...p }));
      const p = planes.find((x) => x.line === late.line)!;
      const q = planes.find((x) => x.line === lead.line);
      // Bekleyen uçak duruyor, taksi yolu karesinde; burnu pistin kenarının dışında.
      expect(g.world.track[Math.floor(p.z) * W + Math.floor(p.x)]).toBe(T.taxiway.id);
      const noseZ = p.z + Math.cos(p.yaw) * (L / 2);
      expect(Math.abs(noseZ - 40.5)).toBeGreaterThan(0.3);
      if (prev) expect(Math.hypot(p.x - prev.x, p.z - prev.z)).toBeLessThan(1e-9);
      prev = p;
      // Öndeki uçakla (yerdeyken) üst üste değil.
      if (q?.ground) {
        expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(L);
        near++;
      }
    }
    expect(prev).not.toBeNull();
    expect(near).toBeGreaterThan(0);
  });

  it("taksi yolu pistin yanına bağlıyken pistte geri gidilir ve pist başında 180° dönülür; hareket sıçramaz", () => {
    const { g, flights } = westLine();
    const fleet = new AirFleet();
    const f = flights[0];
    const hour = hourOf(f.dep);
    const path = sweep(fleet, g, f.dep, f.takeoff + 1.5, 0.004, hour).map(one);
    let minX = Infinity;
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1];
      const b = path[k];
      // Sıçrama yok: 0,004 dk'da en çok kalkış hızı kadar yol.
      expect(Math.hypot(b.x - a.x, b.z - a.z)).toBeLessThan(0.3);
      if (a.ground && b.ground) expect(angle(a.yaw, b.yaw)).toBeLessThan(0.5);
      if (b.ground) minX = Math.min(minX, b.x);
    }
    // Pist batıda 8. karede biter; dönüş pist başı karesinin içinde kalır.
    expect(minX).toBeGreaterThan(8);
    expect(minX).toBeLessThan(8.5);
    // Koşu başlarken burun doğuya.
    const start = one(fleet.sample(g, f.takeoff, hour));
    expect(angle(start.yaw, Math.PI / 2)).toBeLessThan(1e-3);
  });
});

describe("uçuş ve iniş", () => {
  it("harita dışına uçarken küçülerek kaybolur; dönüşte yaklaşma çizgisinde belirir, piste iner ve park yerine döner", () => {
    const { g, stands, plan, flights } = westLine();
    const fleet = new AirFleet();
    const a = plan.air!;
    const out = flights[0];
    const back = flights.find((x) => !x.out && x.plane === out.plane)!;
    const hour = hourOf(out.dep);
    const legMin = Math.min(1.2, a.airMinutes / 2);
    // Kalkıştan hemen sonra havada, yükseliyor (harita kenarını geçince kaybolabilir).
    const t1 = out.takeoff + a.rollMinutes;
    const climb = sweep(fleet, g, t1 + 0.05, t1 + legMin * 0.5, 0.05, hour).filter((x) => x.length).map(one);
    expect(climb.length).toBeGreaterThan(3);
    for (let k = 1; k < climb.length; k++) {
      expect(climb[k].ground).toBe(false);
      expect(climb[k].y).toBeGreaterThan(climb[k - 1].y);
    }
    // Bacağın sonunda kaybolur; havadaki sürenin geri kalanında çizilmez.
    expect(fleet.sample(g, t1 + legMin + 0.01, hour)).toHaveLength(0);
    expect(fleet.sample(g, (t1 + legMin + back.landing - legMin) / 2, hour)).toHaveLength(0);
    // Dönüş: teker koymadan önce havada alçalır; belirerek gelir (harita dışındayken kenardan uzaklaştıkça
    // silik), son yaklaşmada hep görünür.
    const seen = sweep(fleet, g, back.landing - legMin + 0.02, back.landing - 0.01, 0.02, hour).filter((x) => x.length).map(one);
    expect(seen.length).toBeGreaterThan(10);
    for (let k = 1; k < seen.length; k++) {
      expect(seen[k].ground).toBe(false);
      expect(seen[k].y).toBeLessThanOrEqual(seen[k - 1].y + 1e-9);
    }
    const app = sweep(fleet, g, back.landing - legMin * 0.2, back.landing - 0.01, 0.02, hour).map(one);
    for (let k = 1; k < app.length; k++) expect(app[k].fade).toBeGreaterThanOrEqual(app[k - 1].fade - 1e-9);
    expect(app[app.length - 1].fade).toBe(1);
    expect(app[app.length - 1].lamps).toBe(1);
    // Teker koyma pist başında, iniş koşusu pistte.
    const W = g.world.width;
    const td = one(fleet.sample(g, back.landing + a.rollMinutes / 2, hour));
    expect(td.ground).toBe(true);
    expect(g.world.track[Math.floor(td.z) * W + Math.floor(td.x)]).toBe(T.runway.id);
    // Varıştan sonra kendi park yerinde.
    const home = standPose(stands[0], aircraftLength("narrowbody"));
    const parked = one(fleet.sample(g, back.arr + 0.5, hour));
    expect(parked.x).toBeCloseTo(home.x, 6);
    expect(parked.z).toBeCloseTo(home.z, 6);
  });

  it("pencere doluluğu o uçuşun yolcusundan; parktaki uçakta yok", () => {
    const { g, flights } = westLine();
    const fleet = new AirFleet();
    const f = flights[0];
    const load = { flights: [{ ...f, pax: 45, seats: 180 } as Flight], demand: new Map(), ratio: new Map(), lines: new Map() } as AirLoad;
    const hour = hourOf(f.dep);
    expect(one(fleet.sample(g, f.takeoff, hour, load)).fill).toBeCloseTo(0.25, 9);
    expect(Number.isNaN(one(fleet.sample(g, f.dep - 1, hour, load)).fill)).toBe(true);
  });
});

describe("bölgesel havalimanı ve iki havalimanı arası", () => {
  it("hazır havalimanında kapıdan kalkar, kendi pistinde koşar; karşı uçta ayrılan park yerine girer", () => {
    const { g, terminal } = airField();
    const port = regional(g);
    const r = g.createLine({ mode: "air", stops: [port.id, terminal.id], loop: false, aircraft: "turboprop", vehicles: 1, headway: 120 });
    expect(r.ok, r.message).toBe(true);
    const plan = g.sim.transit.planOf(r.line!.id)!;
    const flights = g.sim.air.day().flights.filter((x) => x.line === r.line!.id);
    const out = flights.find((x) => x.out)!;
    const hour = hourOf(out.dep);
    const fleet = new AirFleet();
    const R = REGIONAL_LAYOUT;
    const L = aircraftLength("turboprop");
    const cx = port.x + port.w / 2;
    const cz = port.z + port.d / 2;
    // Kapıda: burun terminale (+z), ekseni kapının x'inde.
    const gate = one(fleet.sample(g, out.dep - 1, hour));
    expect(gate.x).toBeCloseTo(cx + R.gates[plan.air!.stands[0]], 6);
    expect(gate.z).toBeCloseTo(cz + R.gateNoseZ - L / 2, 6);
    expect(angle(gate.yaw, 0)).toBeLessThan(1e-6);
    expect(gate.y).toBeCloseTo(port.baseHeight + R.ground, 6);
    // Kalkış koşusu pistin üstünde, +x yönünde.
    const roll = sweep(fleet, g, out.takeoff, out.takeoff + plan.air!.rollMinutes - 1e-6, plan.air!.rollMinutes / 10, hour).map(one);
    for (const p of roll) {
      expect(Math.abs(p.z - (cz + R.runwayZ))).toBeLessThan(1e-6);
      expect(p.x).toBeGreaterThan(cx + R.runwayEnds[0]);
      expect(p.x).toBeLessThan(cx + R.runwayEnds[1]);
      expect(angle(p.yaw, Math.PI / 2)).toBeLessThan(1e-3);
    }
    // Varış: karşı uçta bu hatta ayrılan park yerinde bekler (dönüş uçuşuna kadar).
    const away = g.world.buildings.get(plan.air!.awayStands[0])!;
    const ret = flights.find((x) => !x.out && x.plane === out.plane)!;
    const there = one(fleet.sample(g, (out.arr + ret.dep) / 2, hour));
    const pose = standPose(away, L);
    expect(there.x).toBeCloseTo(pose.x, 6);
    expect(there.z).toBeCloseTo(pose.z, 6);
    expect(there.flight).toBe("");
    void terminal;
  });
});

describe("görsel saat", () => {
  it("duraklatılınca durur, hızla orantılı ilerler; aynı durumdan aynı görünüş", () => {
    const { g, flights } = westLine(2);
    const a = new AirFleet();
    const b = new AirFleet();
    a.update(g, 0, 1, null);
    const m0 = a.minute;
    const [w0, w1] = a.window;
    expect(w0).toBeLessThan(flights[0].dep);
    expect(w1).toBeGreaterThan(flights[flights.length - 1].arr);
    expect(m0).toBeGreaterThanOrEqual(w0);
    expect(m0).toBeLessThanOrEqual(w1);
    // Duraklatılmış: görsel saniye 0 → dakika aynı.
    a.update(g, 0, 1, null);
    expect(a.minute).toBe(m0);
    // 10 görsel saniye → GAME_MINUTES_PER_SECOND × 10 oyun dakikası (pencere döngüsünde).
    a.update(g, 10, 1, null);
    const L = w1 - w0;
    const expected = w0 + ((((m0 - w0 + 10 * GAME_MINUTES_PER_SECOND) % L) + L) % L);
    expect(a.minute).toBeCloseTo(expected, 9);
    // Test kancasının atlaması: oynatım istenen dakikaya gelir ve oradan aynı hızla sürer; pencerenin
    // dışındaki dakika reddedilir, oynatım yerinde kalır.
    expect(a.seek(g, flights[0].takeoff - 0.5)).toBe(true);
    expect(a.minute).toBeCloseTo(flights[0].takeoff - 0.5, 9);
    a.update(g, 2, 1, null);
    expect(a.minute).toBeCloseTo(flights[0].takeoff - 0.5 + 2 * GAME_MINUTES_PER_SECOND, 9);
    const kept = a.minute;
    expect(a.seek(g, w1 + 5)).toBe(false);
    expect(a.seek(g, w0 - 5)).toBe(false);
    expect(a.minute).toBe(kept);
    // Aynı dakika ve saatte iki filo aynı görünüşü verir.
    const hour = hourOf(flights[0].dep);
    for (const m of [flights[0].dep + 0.5, flights[0].takeoff + 0.2, flights[1].landing - 0.3, flights[1].arr + 0.1]) {
      const pa = a.sample(g, m, hour).map((p) => ({ ...p }));
      const pb = b.sample(g, m, hour).map((p) => ({ ...p }));
      expect(pb).toEqual(pa);
    }
  });
});

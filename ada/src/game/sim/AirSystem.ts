import { AIRCRAFT, AIRPORT, type AircraftId } from "../catalog/air";
import { MinHeap } from "../core/heap";
import { airRotations, airTicket } from "../transport/airLines";
import { complexStatus, type AirportComplex } from "../transport/airports";
import { lineCode, type LinePlan } from "../transport/lines";
import type { TransportNetwork } from "../transport/TransportNetwork";
import type { AirMarketLine } from "./airDemand";
import { AIR, TRANSIT } from "./balance";
import type { CityState } from "./CityState";
import { emptyDaily, type TransitDaily } from "./EconomySystem";
import type { LineDay, TransitSystem } from "./TransitSystem";

/**
 * Uçuşlar (Aşama 4.6): uçuş hatlarının günlük tarifesi, pist kuyruğu, yolcuların seferlere dağılımı ve
 * gün sonu hesabı.
 *
 * Tarife hat çözümünden gelir: ilk saatten başlayarak etkin sefer aralığıyla ana üsten bir gidiş, karşı
 * uçtaki dönüş süresinden sonra bir dönüş uçuşu (bir tur). Turlar hattın çalışan uçaklarına sırayla
 * verilir. Gün, ayrık olaylarla oynatılır: her kalkış ve iniş havalimanının pistini `60 ÷ saatlik hareket
 * kapasitesi` dakika kullanır; pist doluysa uçak bekler. Geç kalan uçağın sonraki seferi de, uçak dönüp
 * hazırlanmadan kalkamaz (gecikme yayılır). Harita dışındaki varışın pisti sınırsız sayılır.
 *
 * Yolcular trafik atamasında hesaplanan talepten gelir (`airDemand`): hattın talebi seferlere kalkış
 * saati tercihine göre bölünür; koltuk ve terminalin saatlik yolcu kapasitesi aşılmaz.
 */

/** Bir uçuş (günün dakikasıyla; gece yarısını geçen varış 1440'tan büyüktür). */
export interface Flight {
  /** Uçuş numarası: hat kodu + iki haneli sıra (gidiş tek, dönüş çift), örneğin "U301". */
  no: string;
  line: number;
  /** Ana üsten kalkan (gidiş) uçuş mu. */
  out: boolean;
  /** Hattın kaçıncı uçağı (0'dan). */
  plane: number;
  /** Kalkış ve varış havalimanı (kompleks kimliği; harita dışındaki varışta −1). */
  from: number;
  to: number;
  /**
   * Uçağın ayrıldığı ve girdiği park yeri: modüler havalimanında park yeri yapısının kimliği, hazır
   * havalimanında yerleşik park yerinin sırası (0'dan); harita dışında −1. Karşı uçtaki park yerini
   * gün oynatılırken iniş anında boş olanlardan alır.
   */
  fromStand: number;
  toStand: number;
  /** Harita dışındaki varış (yoksa ""). */
  virtual: string;
  /** Tarife: park yerinden ayrılış ve park yerine varış. */
  sched: number;
  schedArr: number;
  /** Gerçekleşen: park yerinden ayrılış, kalkış koşusunun başı, teker koyma, park yerine varış. */
  dep: number;
  takeoff: number;
  landing: number;
  arr: number;
  seats: number;
  /** Bu sefere binmek isteyen ve binebilen yolcu (trafik atamasından). */
  demand: number;
  pax: number;
}

/** Bir günün tarifesi (hatların çözümünden; kayda yazılmaz, yeniden hesaplanır). */
export interface AirDay {
  flights: Flight[];
  /** Hat → çözüm (tarifenin kurulduğu an). */
  plans: Map<number, LinePlan>;
  /** Havalimanı → saatlik hareket kapasitesi ve saatlik yolcu kapasitesi. */
  capacity: Map<number, { movements: number; passengers: number }>;
}

/** Gün sonu hesabı için hattın çözümünden gerekenler (atama anındaki). */
export interface AirLineSnapshot {
  /** Çalışan uçak, uçuş uzaklığı (km), uçak türü ve uçuş saatleri (saat). */
  vehicles: number;
  km: number;
  aircraft: AircraftId;
  hours: number;
}

/** Trafik atamasının uçuş sonucu: seferlerin yolcuları ve hatların taşıma payı. */
export interface AirLoad {
  flights: Flight[];
  /** Hat → günlük talep (her yönde) ve taşınan payı (0–1). */
  demand: Map<number, number>;
  ratio: Map<number, number>;
  lines: Map<number, AirLineSnapshot>;
}

export interface AirSaveState {
  /** Son tamamlanan günün uçuşları. */
  flights: Flight[];
}

/** Günün dakikasından saat (0–23). */
function hourOf(min: number): number {
  return ((Math.floor(min / 60) % 24) + 24) % 24;
}

/** Hat kodu + iki haneli sıra. */
/**
 * Havalimanı yolcu geliri (₺): her uçuşun gerçekten binen yolcusu × şehirdeki uç sayısı (kalkış ve
 * varış havalimanı haritadaysa ikisi de; harita dışındaki uç sayılmaz) × yolcu başına harcama.
 */
export function airportFees(flights: readonly Flight[]): number {
  let v = 0;
  for (const f of flights) v += f.pax * ((f.from >= 0 ? 1 : 0) + (f.to >= 0 ? 1 : 0));
  return v * AIR.passengerSpend;
}

export function flightNumber(code: string, n: number): string {
  return `${code}${String(n).padStart(2, "0")}`;
}

export class AirSystem {
  /** Son tamamlanan günün uçuşları (kayda yazılır). */
  lastFlights: Flight[] = [];
  private cache: { version: number; day: AirDay } | null = null;
  private readonly heap = new MinHeap(64);

  constructor(
    private readonly city: CityState,
    private readonly net: TransportNetwork,
    private readonly transit: TransitSystem,
  ) {}

  private isActive = (id: number): boolean => !!this.city.sims.get(id)?.active;

  /** Geçerli uçuş hatlarının çözümleri (kimlik sırasıyla). */
  plans(): LinePlan[] {
    return [...this.transit.plans().values()].filter((p) => p.ok && p.line.mode === "air" && p.air && p.vehicles > 0).sort((a, b) => a.line.id - b.line.id);
  }

  /** Talep hesabı için hatlar ve havalimanlarının terminalleri. */
  markets(): { lines: AirMarketLine[]; terminals: number[]; terminalComplex: Map<number, number> } {
    const lines: AirMarketLine[] = [];
    const complexes = new Set<number>();
    for (const p of this.plans()) {
      const air = p.air!;
      lines.push({
        id: p.line.id,
        home: { complex: air.home.complex, terminal: air.home.terminal },
        away: air.away ? { complex: air.away.complex, terminal: air.away.terminal } : null,
        virtual: air.virtual,
        flights: airRotations(p),
        blockOut: air.blockOut,
        blockBack: air.blockBack,
        headway: p.headway,
      });
      complexes.add(air.home.complex);
      if (air.away) complexes.add(air.away.complex);
    }
    const terminalComplex = new Map<number, number>();
    for (const cx of this.net.airports()) {
      if (!complexes.has(cx.id)) continue;
      for (const t of cx.terminals) if (this.isActive(t)) terminalComplex.set(t, cx.id);
    }
    // Hatların seçtiği terminaller her zaman listede (çalışmayan terminalli hat zaten geçersizdir).
    for (const l of lines) {
      terminalComplex.set(l.home.terminal, l.home.complex);
      if (l.away) terminalComplex.set(l.away.terminal, l.away.complex);
    }
    return { lines, terminals: [...terminalComplex.keys()].sort((a, b) => a - b), terminalComplex };
  }

  /** Bugünün tarifesi: uçuşlar, gerçekleşen (pist kuyruğu ve uçak dönüşüyle) saatler. */
  day(): AirDay {
    const v = this.transit.version;
    if (this.cache && this.cache.version === v) return this.cache.day;
    const day = this.buildDay();
    this.cache = { version: v, day };
    return day;
  }

  private buildDay(): AirDay {
    const world = this.city.world;
    const plans = this.plans();
    const byId = new Map<number, AirportComplex>(this.net.airports().map((c) => [c.id, c]));
    const capacity = new Map<number, { movements: number; passengers: number }>();
    const flights: Flight[] = [];
    /** Uçak zincirleri: her uçağın uçuşları sırayla (dizinler). */
    const chains: number[][] = [];
    const info: { taxiOut: number; taxiIn: number; turn: number }[][] = [];
    for (const p of plans) {
      const air = p.air!;
      for (const end of [air.home, air.away]) {
        if (!end || capacity.has(end.complex)) continue;
        const cx = byId.get(end.complex);
        const st = cx ? complexStatus(world, cx, this.isActive) : null;
        capacity.set(end.complex, { movements: st?.movementsPerHour ?? 0, passengers: st?.passengersPerHour ?? 0 });
      }
      const a = AIRCRAFT[air.aircraft];
      const code = lineCode(p.line);
      const first = p.line.firstHour * 60;
      const rotations = airRotations(p);
      const n = Math.max(1, p.vehicles);
      const base = chains.length;
      for (let j = 0; j < Math.min(n, rotations); j++) chains.push([]);
      const away = air.away ? air.away.complex : -1;
      const outArr = Math.ceil(air.blockOut - 1e-9);
      for (let k = 0; k < rotations; k++) {
        const d = first + k * p.headway;
        const plane = k % n;
        const common = { line: p.line.id, plane, virtual: air.virtual ?? "", seats: a.seats, demand: 0, pax: 0 };
        const homeStand = air.stands[plane] ?? -1;
        const out: Flight = {
          ...common,
          no: flightNumber(code, 2 * k + 1),
          out: true,
          from: air.home.complex,
          to: away,
          fromStand: homeStand,
          toStand: -1,
          sched: d,
          schedArr: d + outArr,
          dep: d,
          takeoff: d,
          landing: d,
          arr: d,
        };
        const back: Flight = {
          ...common,
          no: flightNumber(code, 2 * k + 2),
          out: false,
          from: away,
          to: air.home.complex,
          fromStand: -1,
          toStand: homeStand,
          sched: d + air.backDepOffset,
          schedArr: d + air.backArrOffset,
          dep: d,
          takeoff: d,
          landing: d,
          arr: d,
        };
        chains[base + plane].push(flights.length, flights.length + 1);
        flights.push(out, back);
      }
      const virtualTaxi = AIRPORT.virtualTaxiMinutes / 2;
      const homeEnd = { taxiOut: air.home.taxiOutMinutes, taxiIn: air.home.taxiInMinutes, turn: air.home.turnMinutes };
      const awayEnd = air.away ? { taxiOut: air.away.taxiOutMinutes, taxiIn: air.away.taxiInMinutes, turn: air.away.turnMinutes } : { taxiOut: virtualTaxi, taxiIn: virtualTaxi, turn: a.turnaroundMinutes };
      for (let j = base; j < chains.length; j++) info[j] = [homeEnd, awayEnd];
    }
    this.simulate(flights, chains, info, plans, capacity);
    return { flights, plans: new Map(plans.map((p) => [p.line.id, p])), capacity };
  }

  /**
   * Günü ayrık olaylarla oynatır: kalkış ve iniş istekleri zaman sırasıyla pistten yer alır. Her uçak
   * zinciri sırayla ilerler; bir sonraki uçuş, uçak dönüp hazırlanmadan ve tarifesinden önce kalkmaz.
   * Karşı uçtaki havalimanında uçak, hattına ayrılan park yerlerinden ilk boşalanına girer; hepsi doluysa
   * taksi yolunda kapı bekler (dönüşü de o kadar gecikir).
   */
  private simulate(flights: Flight[], chains: number[][], info: { taxiOut: number; taxiIn: number; turn: number }[][], plans: LinePlan[], capacity: Map<number, { movements: number; passengers: number }>): void {
    const byLine = new Map(plans.map((p) => [p.line.id, p]));
    const runwayFree = new Map<number, number>();
    /** Hat → karşı uçtaki park yerlerinin boşalacağı an (park yeri sırasıyla). */
    const gateFree = new Map<number, Float64Array>();
    for (const p of plans) if (p.air!.awayStands.length) gateFree.set(p.line.id, new Float64Array(p.air!.awayStands.length).fill(-Infinity));
    const grant = (complex: number, t: number): number => {
      if (complex < 0) return t;
      const mph = capacity.get(complex)?.movements ?? 0;
      const sep = mph > 0 ? 60 / mph : 0;
      const free = runwayFree.get(complex) ?? -Infinity;
      const s = Math.max(t, free);
      runwayFree.set(complex, s + sep);
      return s;
    };
    // Olay: (zaman, sıra) → zincir × 2 + tür (0: kalkış isteği, 1: iniş isteği); zincirdeki konum ayrı tutulur.
    const pos = new Int32Array(chains.length);
    const heap = this.heap;
    heap.clear();
    let seq = 0;
    const push = (t: number, chain: number, kind: 0 | 1) => heap.push(t, seq++, chain * 2 + kind);
    const timing = (f: Flight) => {
      const p = byLine.get(f.line)!;
      const air = p.air!;
      return { roll: air.rollMinutes, air: air.airMinutes };
    };
    /** Uçağın zincirdeki uçuşunun kalkış isteği: hazır olduğu an ile tarifenin büyüğü + taksi + hizalanma. */
    const requestTakeoff = (c: number, ready: number) => {
      const f = flights[chains[c][pos[c]]];
      const end = info[c][f.out ? 0 : 1];
      f.dep = Math.max(f.sched, ready);
      push(f.dep + end.taxiOut + AIR.lineUpMinutes, c, 0);
    };
    for (let c = 0; c < chains.length; c++) if (chains[c].length) requestTakeoff(c, -Infinity);
    const out = { key: 0 };
    while (heap.size) {
      const v = heap.pop(out);
      const t = out.key;
      const c = v >> 1;
      const kind = v & 1;
      const f = flights[chains[c][pos[c]]];
      const tm = timing(f);
      if (kind === 0) {
        f.takeoff = grant(f.from, t);
        push(f.takeoff + tm.roll + tm.air, c, 1);
      } else {
        f.landing = grant(f.to, t);
        const end = info[c][f.out ? 1 : 0];
        f.arr = f.landing + tm.roll + end.taxiIn;
        // Karşı uçta: ilk boşalan park yeri (eşitlikte sıradaki ilk); doluysa kapı beklenir.
        const free = f.out ? gateFree.get(f.line) : undefined;
        let gate = -1;
        if (free) {
          gate = 0;
          for (let s = 1; s < free.length; s++) if (free[s] < free[gate]) gate = s;
          f.arr = Math.max(f.arr, free[gate]);
          f.toStand = byLine.get(f.line)!.air!.awayStands[gate];
        }
        pos[c]++;
        if (pos[c] < chains[c].length) {
          requestTakeoff(c, f.arr + end.turn);
          if (free && gate >= 0) {
            const next = flights[chains[c][pos[c]]];
            next.fromStand = f.toStand;
            free[gate] = next.dep;
          }
        } else if (free && gate >= 0) free[gate] = Infinity;
      }
    }
  }

  /**
   * Hatların günlük talebini (her yönde kişi) seferlere dağıtır: kalkış saati tercihine göre, koltuk ve
   * terminallerin saatlik yolcu kapasitesiyle sınırlı. Dönüş: seferlerin yolcuları ve hatların taşıma payı.
   */
  allocate(demand: ReadonlyMap<number, number>): AirLoad {
    const day = this.day();
    const flights = day.flights.map((f) => ({ ...f, demand: 0, pax: 0 }));
    const profile = AIR.departureProfile;
    // Hat ve yön başına tercih ağırlıklarının toplamı.
    const sums = new Map<string, number>();
    for (const f of flights) {
      const k = `${f.line}:${f.out ? 1 : 0}`;
      sums.set(k, (sums.get(k) ?? 0) + profile[hourOf(f.sched)]);
    }
    for (const f of flights) {
      const d = demand.get(f.line) ?? 0;
      const sum = sums.get(`${f.line}:${f.out ? 1 : 0}`) ?? 0;
      f.demand = sum > 0 ? (d * profile[hourOf(f.sched)]) / sum : 0;
      f.pax = Math.min(f.seats, f.demand);
    }
    // Terminal kapasitesi: havalimanında bir saatte kalkan ve inen yolcu.
    const load = new Map<string, number>();
    const add = (cx: number, min: number, v: number) => {
      if (cx < 0 || v <= 0) return;
      const k = `${cx}:${hourOf(min)}`;
      load.set(k, (load.get(k) ?? 0) + v);
    };
    for (const f of flights) {
      add(f.from, f.dep, f.pax);
      add(f.to, f.arr, f.pax);
    }
    const scale = (cx: number, min: number) => {
      if (cx < 0) return 1;
      const cap = day.capacity.get(cx)?.passengers ?? 0;
      const v = load.get(`${cx}:${hourOf(min)}`) ?? 0;
      return v > cap ? (cap > 0 ? cap / v : 0) : 1;
    };
    for (const f of flights) f.pax *= Math.min(scale(f.from, f.dep), scale(f.to, f.arr));
    const ratio = new Map<number, number>();
    const wanted = new Map<number, number>();
    const carried = new Map<number, number>();
    for (const f of flights) {
      wanted.set(f.line, (wanted.get(f.line) ?? 0) + f.demand);
      carried.set(f.line, (carried.get(f.line) ?? 0) + f.pax);
    }
    for (const [id, w] of wanted) ratio.set(id, w > 0 ? Math.min(1, (carried.get(id) ?? 0) / w) : 0);
    const lines = new Map<number, AirLineSnapshot>();
    for (const [id, p] of day.plans) lines.set(id, { vehicles: p.vehicles, km: p.air!.km, aircraft: p.air!.aircraft, hours: p.line.lastHour - p.line.firstHour });
    return { flights, demand: new Map(demand), ratio, lines };
  }

  /**
   * Gün sonu: biten günün uçuşlarından her hattın yolcusu, geliri ve gideri hesaplanır ve hattın son
   * gün kaydına yazılır (`TransitSystem.lastDay`). Dönüş: kasaya işlenecek günlük tutarlar.
   */
  settleDay(load: AirLoad | null): TransitDaily {
    const out = emptyDaily();
    if (!load) {
      this.lastFlights = [];
      return out;
    }
    const fare = this.transit.fares.air;
    const days = new Map<number, LineDay>();
    for (const [id, l] of load.lines) {
      const a = AIRCRAFT[l.aircraft];
      days.set(id, { riders: 0, carried: 0, unserved: 0, revenue: 0, cost: l.vehicles * a.dailyCost * (l.hours / TRANSIT.referenceServiceHours), peak: 0 });
    }
    for (const f of load.flights) {
      const d = days.get(f.line);
      const l = load.lines.get(f.line);
      if (!d || !l) continue;
      d.riders += f.demand;
      d.carried += f.pax;
      d.revenue += f.pax * airTicket(fare, l.km);
      d.cost += l.km * AIRCRAFT[l.aircraft].costPerKm;
      if (f.seats > 0) d.peak = Math.max(d.peak, f.pax / f.seats);
    }
    for (const [id, d] of days) {
      d.unserved = Math.max(0, d.riders - d.carried);
      this.transit.lastDay.set(id, d);
      out.airFares += d.revenue;
      out.airOperating += d.cost;
    }
    this.lastFlights = load.flights.map((f) => ({ ...f }));
    out.airportFees = airportFees(this.lastFlights);
    return out;
  }

  /** Dünkü uçuşların havalimanı yolcu geliri (ay tahmini için; gün sonunda gerçekleşen kasaya işlenir). */
  dailyFees(): number {
    return airportFees(this.lastFlights);
  }

  // ───────────── Kayıt ─────────────

  saveState(): AirSaveState {
    return { flights: this.lastFlights.map((f) => ({ ...f })) };
  }

  loadState(raw: Partial<AirSaveState> | undefined): void {
    this.lastFlights = [];
    this.cache = null;
    if (!raw || !Array.isArray(raw.flights)) return;
    const lineIds = new Set(this.transit.lines.filter((l) => l.mode === "air").map((l) => l.id));
    for (const v of raw.flights.slice(0, TRANSIT.maxLines * 2 * 48)) {
      const f = readFlight(v);
      if (f && lineIds.has(f.line)) this.lastFlights.push(f);
    }
  }

  /** Tarife önbelleği (hatlar ya da havalimanları değişince `TransitSystem.version` zaten artar). */
  invalidate(): void {
    this.cache = null;
  }
}

/** Kayıttaki bir uçuşu doğrular; bozuksa null. */
function readFlight(v: unknown): Flight | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<Flight>;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : NaN);
  const times = [o.sched, o.schedArr, o.dep, o.takeoff, o.landing, o.arr].map(num);
  if (times.some((t) => Number.isNaN(t) || t < 0 || t > 3 * 1440)) return null;
  if (!Number.isInteger(o.line) || (o.line as number) <= 0 || typeof o.no !== "string" || o.no.length > 12) return null;
  const nonneg = (x: unknown) => Math.max(0, Number.isNaN(num(x)) ? 0 : num(x));
  return {
    no: o.no,
    line: o.line as number,
    out: o.out === true,
    plane: Number.isInteger(o.plane) ? Math.max(0, o.plane as number) : 0,
    from: Number.isInteger(o.from) ? (o.from as number) : -1,
    to: Number.isInteger(o.to) ? (o.to as number) : -1,
    fromStand: Number.isInteger(o.fromStand) ? Math.max(-1, o.fromStand as number) : -1,
    toStand: Number.isInteger(o.toStand) ? Math.max(-1, o.toStand as number) : -1,
    virtual: typeof o.virtual === "string" ? o.virtual.slice(0, 40) : "",
    sched: times[0],
    schedArr: times[1],
    dep: times[2],
    takeoff: times[3],
    landing: times[4],
    arr: times[5],
    seats: nonneg(o.seats),
    demand: nonneg(o.demand),
    pax: Math.min(nonneg(o.pax), nonneg(o.seats)),
  };
}

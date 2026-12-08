import { isAircraftId } from "../catalog/air";
import { ALL_LINE_MODES, isRailMode, LINE_VEHICLES, type LineModeId } from "../catalog/transport";
import { MinHeap } from "../core/heap";
import { reachFrom, stopWalkMinutes, type ReachEntry } from "../transport/accessibility";
import {
  DEFAULT_SCHEDULE,
  forwardLegCount,
  isStopFor,
  lineDailyCost,
  lineEnergyCost,
  lineNightHeadway,
  normalizeHeadway,
  normalizeServiceHours,
  normalizeVehicles,
  planHeadwayAt,
  planLine,
  type LinePlan,
  type ScheduledPlan,
  type TransitLine,
} from "../transport/lines";
import { SeaGrid } from "../transport/sea";
import { entranceLinks, entranceOf, stationCapacityOf, transferMinutesAt } from "../transport/stations";
import type { TransportNetwork } from "../transport/TransportNetwork";
import type { Building } from "../world/world";
import { MODE_CHOICE, PROFILES, TRAFFIC, TRANSIT, TRANSPORT } from "./balance";
import type { CityState } from "./CityState";
import { emptyDaily, type TransitDaily } from "./EconomySystem";
import { FARE_KEY, OPERATING_KEY } from "./state";
import type { TransitAccess } from "./EmploymentSystem";

/**
 * Yolculuk profil grupları. Hat yükleri (ve yol trafiği) günlük toplamlardan bu grupların
 * saatlik dağılımlarıyla saatlere bölünür; dönüş yolculuğu ayrı bir gruptur.
 */
export const GROUPS = ["commuteOut", "commuteBack", "schoolOut", "schoolBack", "otherOut", "otherBack"] as const;
export type GroupName = (typeof GROUPS)[number];
export const GROUP_COUNT = GROUPS.length;

const shareCache = new Map<string, Float64Array>();

/** Bir profilin saatlik payları (toplamı 1). */
export function profileShares(name: keyof typeof PROFILES): Float64Array {
  let hit = shareCache.get(name);
  if (!hit) {
    const raw = PROFILES[name];
    const sum = raw.reduce((a, b) => a + b, 0);
    hit = Float64Array.from(raw, (v) => (sum > 0 ? v / sum : 1 / 24));
    shareCache.set(name, hit);
  }
  return hit;
}

/** Varsayılan sefer saatleri içinde mi (hat başına saatler: `headwayAt`). */
export function inService(hour: number): boolean {
  return hour >= TRANSIT.serviceStartHour && hour < TRANSIT.serviceEndHour;
}

/** Bir hattın günlük yolcu yükü: grup × bacak (`g * L + k`). */
export interface LineLoad {
  /** Bacak k'yi süren yolcu. */
  ride: Float64Array;
  /** Servis sırasındaki k. durakta binen. */
  board: Float64Array;
  /** k. durakta inen. */
  alight: Float64Array;
}

export function emptyLoad(L: number): LineLoad {
  return { ride: new Float64Array(GROUP_COUNT * L), board: new Float64Array(GROUP_COUNT * L), alight: new Float64Array(GROUP_COUNT * L) };
}

/** Bir hattın bir günü (gün sonunda hesaplanır, kayda yazılır). */
export interface LineDay {
  /** Binmek isteyen yolcu (biniş). */
  riders: number;
  /** Taşınan (kapasite ve sefer saatleri içinde). */
  carried: number;
  /** Kapasite ya da sefer saati dışı yüzünden binemeyen. */
  unserved: number;
  revenue: number;
  /** İşletme gideri (raylı hatta çekiş elektriği dahil). */
  cost: number;
  /** En yoğun saatte en yoğun bacakta yük / kapasite. */
  peak: number;
  /** Raylı hat: giderin çekiş elektriği payı (₺; diğer hatlarda yok). */
  energy?: number;
}

/** Bir saatlik hat yükü değerlendirmesi. */
export interface HourLoad {
  boardings: number;
  carried: number;
  unserved: number;
  /** Saatlik kapasite (sefer saati dışında 0). */
  capacity: number;
  /** Bacak başına yük (yolcu/sa). */
  legLoad: Float64Array;
}

/** Duraklar ağı: yürüme alanları ve durak→durak en iyi yolculuklar (önbellek). */
interface StopNet {
  stops: number[];
  index: Map<number, number>;
  /** Yapı → yürüme mesafesindeki duraklar (süreye göre). */
  near: Map<number, { stop: number; time: number }[]>;
  /** Durak → yürüme mesafesindeki yapılar (kimlik sırasıyla). */
  around: ReachEntry[][];
  plans: LinePlan[];
  platBase: number[];
  S: number;
  N: number;
  /** Genelleştirilmiş maliyet (dk; bekleme, biniş cezası, bilet, kalabalık dahil). */
  cost: Float32Array;
  /** Gerçek süre (dk; bekleme + yolculuk + aktarma yürüyüşü). */
  time: Float32Array;
  pred: Int32Array[];
  /** Platform → (hat dizini, servis sırası konumu). */
  platPlan: Int32Array;
  platPos: Int32Array;
}

export interface Journey {
  /** Genelleştirilmiş maliyet (dk): kapıdan kapıya. */
  cost: number;
  /** Gerçek süre (dk): yürüme + bekleme + yolculuk + aktarma. */
  time: number;
  /** Biniş ve iniş durakları (durak ağı dizinleri). */
  from: number;
  to: number;
}

/** Bir istasyonun bir günü (gün sonunda hesaplanır, kayda yazılır). */
export interface StationDay {
  /** Günlük biniş + iniş (bütün hatlar). */
  flow: number;
  /** En yoğun saatteki biniş + iniş ve o saat. */
  peak: number;
  hour: number;
  /** En yoğun saatin istasyon kapasitesine oranı (1'in üstü kalabalık). */
  ratio: number;
}

export interface TransitSaveState {
  lines: TransitLine[];
  nextLineId: number;
  fares: Record<LineModeId, number>;
  /** Hat kimliği → kalabalık cezası (dk). */
  crowding: [number, number][];
  /** Hat kimliği → son günün değerleri. */
  lastDay: [number, LineDay][];
  /** Aşama 4: istasyon kimliği → kalabalık cezası (dk; biniş). Eski kayıtlarda yok. */
  stationCrowding?: [number, number][];
  /** Aşama 4: istasyon kimliği → son günün değerleri. */
  stationDay?: [number, StationDay][];
}

/**
 * Toplu taşıma: otobüs ve feribot hatları. Oyuncunun tanımladığı hatlar (kayda yazılır)
 * o anki dünyada çözülür (`planLine`); geçerli hatların duraklarından bir yolculuk ağı kurulur:
 * durakta bekleme (sefer aralığının yarısı), biniş, bacak bacak yolculuk, inme ve yürüyerek
 * aktarma. Kapıdan kapıya süre = eve en yakın duraklardan birine yürüme + ağdaki en iyi
 * yolculuk + hedefe yürüme. İş eşleştirmesi (`TransitAccess`) ve ulaşım biçimi seçimi bu
 * süreleri kullanır. Feribot acil hizmet erişimine hiçbir zaman sayılmaz.
 *
 * Gelir ve gider gün sonunda o günün yolcularından hesaplanır: kapasite (araç × sefer) ve
 * sefer saatleri aşılmaz, binemeyen yolcu ayrı sayılır.
 */
export class TransitSystem implements TransitAccess {
  lines: TransitLine[] = [];
  nextLineId = 1;
  fares: Record<LineModeId, number> = { ...TRANSIT.defaultFare };
  /** Hat kimliği → kalabalık cezası (dk), günlük yumuşatılmış. */
  readonly crowding = new Map<number, number>();
  /** Hat kimliği → son tamamlanan günün değerleri. */
  readonly lastDay = new Map<number, LineDay>();
  /** İstasyon kimliği → kalabalık cezası (dk), günlük yumuşatılmış; istasyonda binen herkese eklenir. */
  readonly stationCrowding = new Map<number, number>();
  /** İstasyon kimliği → son tamamlanan günün yükü. */
  readonly stationDay = new Map<number, StationDay>();
  /** Hatlar ya da sonuçları her değiştiğinde artar (arayüz). */
  version = 0;

  private planCache: Map<number, LinePlan> | null = null;
  private seaCache: SeaGrid | null = null;
  private stopCache: StopNet | null = null;
  private readonly homeLists = new Map<number, { ids: Int32Array; times: Float32Array }>();
  private readonly heap = new MinHeap(256);

  constructor(
    private readonly city: CityState,
    private readonly net: TransportNetwork,
  ) {}

  // ───────────── Önbellekler ─────────────

  /** Hatların çözümü değişmiş olabilir (yol, yapı, hat, tıkanıklık…). `sea`: deniz ızgarası da. */
  invalidate(sea = false): void {
    this.planCache = null;
    this.stopCache = null;
    this.homeLists.clear();
    if (sea) this.seaCache = null;
    this.version++;
  }

  get sea(): SeaGrid {
    if (!this.seaCache) this.seaCache = new SeaGrid(this.city.world, LINE_VEHICLES.ferry.airDraft);
    return this.seaCache;
  }

  private isActive = (id: number): boolean => !!this.city.sims.get(id)?.active;

  /** Hatların o anki çözümleri (kimlik sırasıyla; raylı hatlar depo yerini bu sırayla paylaşır). */
  plans(): Map<number, LinePlan> {
    if (this.planCache) return this.planCache;
    const out = new Map<number, LinePlan>();
    const ctx = { world: this.city.world, net: this.net, sea: () => this.sea, isActive: this.isActive, depotUse: new Map<string, number>(), standUse: new Map<number, number>() };
    for (const line of [...this.lines].sort((a, b) => a.id - b.id)) out.set(line.id, planLine(line, ctx));
    this.planCache = out;
    return out;
  }

  /**
   * Kaydedilmemiş bir hat taslağının çözümü (önizleme). Depo yerinden önce mevcut hatların
   * (düzenlenen hat hariç) kullandığı düşülür.
   */
  planDraft(line: TransitLine): LinePlan {
    const depotUse = new Map<string, number>();
    const ctx = { world: this.city.world, net: this.net, sea: () => this.sea, isActive: this.isActive, depotUse, standUse: new Map<number, number>() };
    for (const l of [...this.lines].sort((a, b) => a.id - b.id)) if (l.id !== line.id) planLine(l, ctx);
    return planLine(line, ctx);
  }

  planOf(id: number): LinePlan | null {
    return this.plans().get(id) ?? null;
  }

  /** İstasyona bağlı çalışan metro girişleri (kimlik sırasıyla; durak ağının kullandığıyla aynı). */
  entrancesOf(stationId: number): Building[] {
    return entranceLinks(this.city.world, this.isActive).get(stationId) ?? [];
  }

  lineOf(id: number): TransitLine | null {
    return this.lines.find((l) => l.id === id) ?? null;
  }

  /** Bir durağın yürüme alanı (dk). */
  walkLimitOf(b: Building): number {
    return stopWalkMinutes(this.city.profileOf(b).stopRadius);
  }

  // ───────────── Durak ağı ─────────────

  private stopNet(): StopNet {
    if (this.stopCache) return this.stopCache;
    const world = this.city.world;
    // Uçuş hatları şehir içi yolculuk ağına girmez: yolcuları ve seferleri `AirSystem` hesaplar.
    const plans = [...this.plans().values()].filter((p) => p.ok && p.line.mode !== "air");
    const stopSet = new Set<number>();
    for (const p of plans) for (const id of p.order.seq) stopSet.add(id);
    const stops = [...stopSet].sort((a, b) => a - b);
    const index = new Map(stops.map((id, i) => [id, i]));
    const S = stops.length;
    // Yürüme alanları (istasyonda bağlı metro girişleri dahil).
    const around: ReachEntry[][] = [];
    const near = new Map<number, { stop: number; time: number }[]>();
    const links = entranceLinks(world, this.isActive);
    stops.forEach((id, i) => {
      const b = world.buildings.get(id)!;
      const entries = this.walkArea(b, links.get(id) ?? null);
      around.push(entries);
      for (const e of entries) {
        let list = near.get(e.id);
        if (!list) near.set(e.id, (list = []));
        list.push({ stop: i, time: e.time });
      }
    });
    for (const list of near.values()) list.sort((a, b) => a.time - b.time || a.stop - b.stop);
    // Platformlar.
    const platBase: number[] = [];
    let P = 0;
    for (const p of plans) {
      platBase.push(P);
      P += p.order.seq.length;
    }
    const N = S + P;
    const platPlan = new Int32Array(P);
    const platPos = new Int32Array(P);
    plans.forEach((p, pi) => {
      for (let k = 0; k < p.order.seq.length; k++) {
        platPlan[platBase[pi] + k] = pi;
        platPos[platBase[pi] + k] = k;
      }
    });
    // Duraktaki biniş noktaları ve yürüyerek aktarma komşuları.
    const boardAt: number[][] = Array.from({ length: S }, () => []);
    plans.forEach((p, pi) => p.order.seq.forEach((id, k) => boardAt[index.get(id)!].push(S + platBase[pi] + k)));
    const walkTo: { to: number; time: number }[][] = Array.from({ length: S }, () => []);
    around.forEach((entries, i) => {
      for (const e of entries) {
        const j = index.get(e.id);
        if (j !== undefined && j !== i && e.time <= TRANSIT.transferWalkMinutes) walkTo[i].push({ to: j, time: e.time });
      }
    });
    const boardCost = plans.map((p) => {
      const wait = p.headway / 2;
      return { wait, cost: wait + MODE_CHOICE.boardingPenalty + this.fares[p.line.mode] / MODE_CHOICE.valueOfTimePerMinute + (this.crowding.get(p.line.id) ?? 0) };
    });
    // İstasyonda hat değiştirme süresi (peronlar arası) ve istasyon kalabalığı; otobüs durağında 0.
    const xfer = stops.map((id) => transferMinutesAt(world.buildings.get(id)));
    const crowdAt = stops.map((id) => this.stationCrowding.get(id) ?? 0);
    const rideTime = plans.map((p) => p.legs.map((l) => l.minutes + LINE_VEHICLES[p.line.mode].dwellMinutes));

    const cost = new Float32Array(S * S).fill(Infinity);
    const time = new Float32Array(S * S).fill(Infinity);
    const pred: Int32Array[] = [];
    const dist = new Float64Array(N);
    const tim = new Float64Array(N);
    const done = new Uint8Array(N);
    const heap = this.heap;
    const limit = MODE_CHOICE.maxTransitMinutes;
    for (let s0 = 0; s0 < S; s0++) {
      dist.fill(Infinity);
      done.fill(0);
      const pr = new Int32Array(N).fill(-1);
      heap.clear();
      dist[s0] = 0;
      tim[s0] = 0;
      heap.push(0, s0, s0);
      const out = { key: 0 };
      const relax = (u: number, v: number, c: number, t: number) => {
        const nc = dist[u] + c;
        if (nc < dist[v] && nc <= limit) {
          dist[v] = nc;
          tim[v] = tim[u] + t;
          pr[v] = u;
          heap.push(nc, v, v);
        }
      };
      while (heap.size) {
        const u = heap.pop(out);
        if (done[u] || out.key > dist[u]) continue;
        done[u] = 1;
        if (u < S) {
          const again = u !== s0;
          const transfer = again ? MODE_CHOICE.transferPenalty + xfer[u] : 0;
          const walkIn = again ? xfer[u] : 0;
          for (const v of boardAt[u]) {
            const bc = boardCost[platPlan[v - S]];
            relax(u, v, bc.cost + transfer + crowdAt[u], bc.wait + walkIn);
          }
          // Yürüyerek aktarma yalnızca bir hattan indikten sonra (ilk durakta yürümek, kapıdan kapıya yürümektir).
          if (u !== s0) for (const w of walkTo[u]) relax(u, w.to, w.time + MODE_CHOICE.transferPenalty, w.time);
        } else {
          const pi = platPlan[u - S];
          const k = platPos[u - S];
          const L = plans[pi].order.seq.length;
          const next = S + platBase[pi] + ((k + 1) % L);
          const ride = rideTime[pi][k];
          relax(u, next, ride, ride);
          relax(u, index.get(plans[pi].order.seq[k])!, 0, 0);
        }
      }
      for (let v = 0; v < S; v++) {
        if (v === s0 || !(dist[v] < Infinity)) continue;
        cost[s0 * S + v] = dist[v];
        time[s0 * S + v] = tim[v];
      }
      pred.push(pr);
    }
    this.stopCache = { stops, index, near, around, plans, platBase, S, N, cost, time, pred, platPlan, platPos };
    return this.stopCache;
  }

  /**
   * Durağın yürüme alanı (kimlik sırasıyla): kendi kapısından ve, istasyonsa, bağlı metro
   * girişlerinden (girişten perona yürüme süresi eklenir). Durağın kendisi 0 dk'dadır.
   */
  private walkArea(b: Building, entrances: readonly Building[] | null): ReachEntry[] {
    const net = this.net;
    const root = net.access(b);
    let entries = root ? reachFrom(net, root, net.walk, this.walkLimitOf(b), () => true).entries : [];
    if (entrances?.length) {
      const best = new Map<number, ReachEntry>();
      for (const e of entries) best.set(e.id, e);
      for (const en of entrances) {
        const r = net.access(en);
        if (!r) continue;
        const extra = entranceOf(en)!.walkMinutes;
        for (const e of reachFrom(net, r, net.walk, this.walkLimitOf(en), () => true).entries) {
          const t = e.time + extra;
          const prev = best.get(e.id);
          if (!prev || t < prev.time) best.set(e.id, { id: e.id, time: t, meters: e.meters });
        }
      }
      entries = [...best.values()];
    }
    // Durağın kendisi de alanındadır (0 dk).
    if (!entries.some((e) => e.id === b.id)) entries.unshift({ id: b.id, time: 0, meters: 0 });
    entries.sort((a, c) => a.id - c.id);
    return entries;
  }

  /** Bir yapıya yürüme mesafesindeki duraklar (dizin, süre). */
  stopsNear(id: number): readonly { stop: number; time: number }[] {
    return this.stopNet().near.get(id) ?? [];
  }

  /** Toplu taşımayla en iyi kapıdan kapıya yolculuk (yoksa null). */
  journey(from: number, to: number): Journey | null {
    const sn = this.stopNet();
    const a = sn.near.get(from);
    const b = sn.near.get(to);
    if (!a || !b) return null;
    let best: Journey | null = null;
    for (const x of a) {
      for (const y of b) {
        if (x.stop === y.stop) continue;
        const k = x.stop * sn.S + y.stop;
        const c = sn.cost[k];
        if (!(c < Infinity)) continue;
        const total = x.time + c + y.time;
        if (!best || total < best.cost) best = { cost: total, time: x.time + sn.time[k] + y.time, from: x.stop, to: y.stop };
      }
    }
    return best;
  }

  /** İki durak arasında (dizinler) bir yolculuk var mı. */
  journeyExists(from: number, to: number): boolean {
    const sn = this.stopNet();
    return from !== to && sn.cost[from * sn.S + to] < Infinity;
  }

  /**
   * Bir durak çiftinin yolculuğunu hat yüklerine işler (`loads`: geçerli hat dizini → yük).
   * Yolculuğun her binişi, bacağı ve inişi `persons` kadar artar.
   */
  loadJourney(loads: LineLoad[], from: number, to: number, persons: number, group: number): void {
    const sn = this.stopNet();
    const pr = sn.pred[from];
    const S = sn.S;
    let v = to;
    let guard = sn.N + 2;
    while (v !== from && v >= 0 && guard-- > 0) {
      const u = pr[v];
      if (u < 0) return;
      if (u < S && v >= S) {
        const p = v - S;
        const L = sn.plans[sn.platPlan[p]].order.seq.length;
        loads[sn.platPlan[p]].board[group * L + sn.platPos[p]] += persons;
      } else if (u >= S && v >= S) {
        const p = u - S;
        const L = sn.plans[sn.platPlan[p]].order.seq.length;
        loads[sn.platPlan[p]].ride[group * L + sn.platPos[p]] += persons;
      } else if (u >= S && v < S) {
        const p = u - S;
        const L = sn.plans[sn.platPlan[p]].order.seq.length;
        loads[sn.platPlan[p]].alight[group * L + sn.platPos[p]] += persons;
      }
      v = u;
    }
  }

  /** Yük dizisi için boş yükler (geçerli hatlar sırasıyla). */
  newLoads(): LineLoad[] {
    return this.stopNet().plans.map((p) => emptyLoad(p.order.seq.length));
  }

  /** Yük dizisinin hatları (aynı sırayla). */
  loadedPlans(): readonly LinePlan[] {
    return this.stopNet().plans;
  }

  // ───────────── TransitAccess (iş eşleştirmesi) ─────────────

  candidates(home: Building, limit: number, isTarget: (id: number) => boolean): { id: number; time: number }[] {
    const cacheable = limit === TRANSPORT.maxCommuteMinutes;
    let list = cacheable ? this.homeLists.get(home.id) : undefined;
    if (!list) {
      list = this.reachList(home.id, limit);
      if (cacheable) this.homeLists.set(home.id, list);
    }
    const out: { id: number; time: number }[] = [];
    for (let i = 0; i < list.ids.length; i++) if (isTarget(list.ids[i])) out.push({ id: list.ids[i], time: list.times[i] });
    return out;
  }

  private reachList(homeId: number, limit: number): { ids: Int32Array; times: Float32Array } {
    const sn = this.stopNet();
    const best = new Map<number, number>();
    for (const x of sn.near.get(homeId) ?? []) {
      for (let y = 0; y < sn.S; y++) {
        if (y === x.stop) continue;
        const t0 = x.time + sn.time[x.stop * sn.S + y];
        if (!(t0 <= limit)) continue;
        for (const e of sn.around[y]) {
          const t = t0 + e.time;
          if (t <= limit && t < (best.get(e.id) ?? Infinity)) best.set(e.id, t);
        }
      }
    }
    best.delete(homeId);
    const rows = [...best.entries()].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
    return { ids: Int32Array.from(rows, (r) => r[0]), times: Float32Array.from(rows, (r) => r[1]) };
  }

  connects(a: Building, b: Building): boolean {
    const sn = this.stopNet();
    const na = sn.near.get(a.id);
    const nb = sn.near.get(b.id);
    if (!na || !nb) return false;
    for (const x of na) for (const y of nb) if (x.stop !== y.stop && sn.cost[x.stop * sn.S + y.stop] < Infinity) return true;
    return false;
  }

  // ───────────── Yük, kapasite, gelir ─────────────

  /**
   * Hattın saatlik kapasitesi (yolcu/sa): (60 / o saatin etkin sefer aralığı) × araç kapasitesi;
   * sefer olmayan saatte 0 (gündüz saatleri ve gece seferi hat başınadır; raylı hatta araç sayısı
   * aralığı uzatabilir).
   */
  hourlyCapacity(plan: ScheduledPlan, hour: number): number {
    const hw = planHeadwayAt(plan, hour);
    return hw > 0 ? (60 / hw) * LINE_VEHICLES[plan.line.mode].capacity : 0;
  }

  /** Bir saatlik yük: binen, taşınan, binemeyen ve bacak yükleri. */
  hourLoad(plan: LinePlan, load: LineLoad, hour: number): HourLoad {
    const L = plan.order.seq.length;
    const legLoad = new Float64Array(L);
    let boardings = 0;
    for (let g = 0; g < GROUP_COUNT; g++) {
      const share = profileShares(GROUPS[g])[hour];
      if (!share) continue;
      for (let k = 0; k < L; k++) {
        legLoad[k] += load.ride[g * L + k] * share;
        boardings += load.board[g * L + k] * share;
      }
    }
    const capacity = this.hourlyCapacity(plan, hour);
    if (capacity <= 0) return { boardings, carried: 0, unserved: boardings, capacity, legLoad };
    let over = 0;
    for (let k = 0; k < L; k++) over = Math.max(over, legLoad[k] - capacity);
    const unserved = Math.min(boardings, over);
    return { boardings, carried: boardings - unserved, unserved, capacity, legLoad };
  }

  /** Bir günün hat değerleri (yük ve çözümden). */
  dayOf(plan: LinePlan, load: LineLoad): LineDay {
    let riders = 0;
    let carried = 0;
    let unserved = 0;
    let peak = 0;
    for (let h = 0; h < 24; h++) {
      const r = this.hourLoad(plan, load, h);
      riders += r.boardings;
      carried += r.carried;
      unserved += r.unserved;
      if (r.capacity > 0) for (let k = 0; k < r.legLoad.length; k++) peak = Math.max(peak, r.legLoad[k] / r.capacity);
    }
    const revenue = carried * this.fares[plan.line.mode];
    const cost = lineDailyCost(plan);
    const energy = lineEnergyCost(plan);
    return energy > 0 ? { riders, carried, unserved, revenue, cost, peak, energy } : { riders, carried, unserved, revenue, cost, peak };
  }

  /**
   * Gün sonu: günün yüklerinden her hattın yolcusu, geliri ve gideri hesaplanır; kalabalık
   * cezası güncellenir. Dönüş: kasaya işlenecek günlük tutarlar.
   */
  settleDay(plans: readonly LinePlan[], loads: readonly LineLoad[]): TransitDaily {
    const out = emptyDaily();
    this.lastDay.clear();
    const crowdingBefore = new Map(this.crowding);
    this.crowding.clear();
    plans.forEach((plan, i) => {
      const day = this.dayOf(plan, loads[i] ?? emptyLoad(plan.order.seq.length));
      const id = plan.line.id;
      this.lastDay.set(id, day);
      const mode = plan.line.mode;
      out[FARE_KEY[mode]] += day.revenue;
      if (day.energy) {
        out[OPERATING_KEY[mode]] += day.cost - day.energy;
        out.tractionEnergy += day.energy;
      } else out[OPERATING_KEY[mode]] += day.cost;
      const target = MODE_CHOICE.crowdingMinutes * Math.max(0, day.peak - 1);
      const prev = crowdingBefore.get(id) ?? 0;
      const next = prev + TRAFFIC.smoothing * (target - prev);
      if (next > 0.01) this.crowding.set(id, Math.round(next * 100) / 100);
    });
    this.settleStations(plans, loads);
    this.invalidate();
    return out;
  }

  /**
   * İstasyonların günü: bütün hatların o istasyondaki binişi ve inişi saatlere bölünür; en yoğun
   * saat istasyonun saatlik kapasitesiyle karşılaştırılır. Kapasite aşılırsa istasyonda binenlerin
   * algıladığı süre artar (hat kalabalığı gibi, günlük yumuşatılmış). Otobüs durağının sınırı yoktur.
   */
  private settleStations(plans: readonly LinePlan[], loads: readonly LineLoad[]): void {
    const world = this.city.world;
    const flows = new Map<number, Float64Array>();
    plans.forEach((plan, i) => {
      const load = loads[i];
      if (!load) return;
      const L = plan.order.seq.length;
      for (let k = 0; k < L; k++) {
        const id = plan.order.seq[k];
        if (stationCapacityOf(world.buildings.get(id)) <= 0) continue;
        let arr = flows.get(id);
        if (!arr) flows.set(id, (arr = new Float64Array(24)));
        for (let g = 0; g < GROUP_COUNT; g++) {
          const v = load.board[g * L + k] + load.alight[g * L + k];
          if (!v) continue;
          const share = profileShares(GROUPS[g]);
          for (let h = 0; h < 24; h++) arr[h] += v * share[h];
        }
      }
    });
    const before = new Map(this.stationCrowding);
    this.stationCrowding.clear();
    this.stationDay.clear();
    const ids = [...new Set([...flows.keys(), ...before.keys()])].sort((a, b) => a - b);
    for (const id of ids) {
      const cap = stationCapacityOf(world.buildings.get(id));
      if (cap <= 0) continue;
      const arr = flows.get(id);
      let peak = 0;
      let hour = 0;
      let flow = 0;
      if (arr) {
        for (let h = 0; h < 24; h++) {
          flow += arr[h];
          if (arr[h] > peak) {
            peak = arr[h];
            hour = h;
          }
        }
        this.stationDay.set(id, { flow, peak, hour, ratio: peak / cap });
      }
      const target = MODE_CHOICE.crowdingMinutes * Math.max(0, peak / cap - 1);
      const prev = before.get(id) ?? 0;
      const next = prev + TRAFFIC.smoothing * (target - prev);
      if (next > 0.01) this.stationCrowding.set(id, Math.round(next * 100) / 100);
    }
  }

  /**
   * Ay tahmini için günlük tutarlar: gelir dünkü gerçekleşen, gider bugünkü araç sayısı.
   * Yalnızca kaydedilmiş ve kayıttan türetilen değerler kullanılır (belirlenimci).
   */
  daily(): TransitDaily {
    const out = emptyDaily();
    for (const plan of this.plans().values()) {
      const mode = plan.line.mode;
      const day = this.lastDay.get(plan.line.id);
      out[FARE_KEY[mode]] += day?.revenue ?? 0;
      if (!plan.ok) continue;
      const cost = lineDailyCost(plan);
      const energy = lineEnergyCost(plan);
      if (energy > 0) {
        out[OPERATING_KEY[mode]] += cost - energy;
        out.tractionEnergy += energy;
      } else out[OPERATING_KEY[mode]] += cost;
    }
    return out;
  }

  // ───────────── Hat yönetimi (doğrulama Game'de) ─────────────

  addLine(line: Omit<TransitLine, "id">): TransitLine {
    const l: TransitLine = {
      ...line,
      id: this.nextLineId++,
      stops: [...line.stops],
      waypoints: line.waypoints.map((w) => [...w]),
      vehicles: normalizeVehicles(line.vehicles, line.mode),
      nightHeadway: lineNightHeadway(line.mode, line.nightHeadway),
    };
    airFields(l);
    this.lines.push(l);
    this.invalidate();
    return l;
  }

  updateLine(id: number, patch: Partial<Omit<TransitLine, "id" | "mode">>): TransitLine | null {
    const l = this.lineOf(id);
    if (!l) return null;
    if (patch.name !== undefined) l.name = patch.name;
    if (patch.stops !== undefined) l.stops = [...patch.stops];
    if (patch.loop !== undefined) l.loop = patch.loop;
    if (patch.headway !== undefined) l.headway = normalizeHeadway(patch.headway, l.mode);
    if (patch.waypoints !== undefined) l.waypoints = patch.waypoints.map((w) => [...w]);
    if (patch.color !== undefined) l.color = patch.color;
    if (patch.firstHour !== undefined || patch.lastHour !== undefined) {
      const h = normalizeServiceHours(patch.firstHour ?? l.firstHour, patch.lastHour ?? l.lastHour);
      l.firstHour = h.firstHour;
      l.lastHour = h.lastHour;
    }
    if (patch.nightHeadway !== undefined) l.nightHeadway = lineNightHeadway(l.mode, patch.nightHeadway);
    if (patch.vehicles !== undefined) l.vehicles = normalizeVehicles(patch.vehicles, l.mode);
    if ("aircraft" in patch) l.aircraft = patch.aircraft;
    if ("virtual" in patch) l.virtual = patch.virtual;
    airFields(l);
    fitWaypoints(l);
    this.invalidate();
    return l;
  }

  removeLine(id: number): boolean {
    const i = this.lines.findIndex((l) => l.id === id);
    if (i < 0) return false;
    this.lines.splice(i, 1);
    this.crowding.delete(id);
    this.lastDay.delete(id);
    this.invalidate();
    return true;
  }

  /**
   * Yıkılan bir yapı hatlardan çıkarılır (art arda gelen aynı duraklar birleşir). Dönüş:
   * değişen hatların kimlikleri.
   */
  onBuildingRemoved(id: number): number[] {
    const changed: number[] = [];
    for (const l of this.lines) if (removeStop(l, id)) changed.push(l.id);
    if (changed.length) this.invalidate();
    return changed;
  }

  setFare(mode: LineModeId, fare: number): void {
    if (!Number.isFinite(fare)) return;
    const step = TRANSIT.fareStep;
    this.fares[mode] = Math.max(0, Math.min(TRANSIT.maxFare[mode], Math.round(fare / step) * step));
    this.invalidate();
  }

  // ───────────── Kayıt ─────────────

  saveState(): TransitSaveState {
    return {
      lines: this.lines.map((l) => ({ ...l, stops: [...l.stops], waypoints: l.waypoints.map((w) => [...w]) })),
      nextLineId: this.nextLineId,
      fares: { ...this.fares },
      crowding: [...this.crowding.entries()].sort((a, b) => a[0] - b[0]),
      lastDay: [...this.lastDay.entries()].sort((a, b) => a[0] - b[0]).map(([id, d]) => [id, { ...d }]),
      stationCrowding: [...this.stationCrowding.entries()].sort((a, b) => a[0] - b[0]),
      stationDay: [...this.stationDay.entries()].sort((a, b) => a[0] - b[0]).map(([id, d]) => [id, { ...d }]),
    };
  }

  /** `version`: kaydın sürümü; raylı hat türleri ve uçuş hatları sürüm 4'ten önce yoktur (eski kayıtta bozuk veri sayılır). */
  loadState(raw: Partial<TransitSaveState> | undefined, version = Infinity): void {
    this.lines = [];
    this.crowding.clear();
    this.lastDay.clear();
    this.stationCrowding.clear();
    this.stationDay.clear();
    this.fares = { ...TRANSIT.defaultFare };
    this.nextLineId = 1;
    if (raw) {
      const ids = new Set<number>();
      for (const l of Array.isArray(raw.lines) ? raw.lines : []) {
        const line = readLine(l, version);
        if (!line || ids.has(line.id) || this.lines.length >= TRANSIT.maxLines) continue;
        ids.add(line.id);
        this.lines.push(line);
      }
      const maxId = this.lines.reduce((m, l) => Math.max(m, l.id), 0);
      this.nextLineId = Math.max(maxId + 1, Number.isInteger(raw.nextLineId) ? raw.nextLineId! : 1);
      for (const mode of ALL_LINE_MODES) {
        const f = raw.fares?.[mode];
        if (typeof f === "number" && Number.isFinite(f)) this.fares[mode] = Math.max(0, Math.min(TRANSIT.maxFare[mode], f));
      }
      for (const row of Array.isArray(raw.crowding) ? raw.crowding : []) {
        if (Array.isArray(row) && ids.has(row[0]) && typeof row[1] === "number" && row[1] > 0 && Number.isFinite(row[1])) this.crowding.set(row[0], row[1]);
      }
      for (const row of Array.isArray(raw.lastDay) ? raw.lastDay : []) {
        if (!Array.isArray(row) || !ids.has(row[0]) || typeof row[1] !== "object" || !row[1]) continue;
        const d = row[1] as Partial<LineDay>;
        const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
        const day: LineDay = { riders: n(d.riders), carried: n(d.carried), unserved: n(d.unserved), revenue: n(d.revenue), cost: n(d.cost), peak: n(d.peak) };
        if (n(d.energy) > 0) day.energy = n(d.energy);
        this.lastDay.set(row[0], day);
      }
      // İstasyon kayıtları (sürüm 4): yapı kimliği; geçersiz satırlar atlanır (yapı yüklemeden sonra
      // `sanitize` ile denetlenir).
      const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? Math.max(0, v) : 0);
      for (const row of Array.isArray(raw.stationCrowding) ? raw.stationCrowding : []) {
        if (Array.isArray(row) && Number.isInteger(row[0]) && num(row[1]) > 0) this.stationCrowding.set(row[0], num(row[1]));
      }
      for (const row of Array.isArray(raw.stationDay) ? raw.stationDay : []) {
        if (!Array.isArray(row) || !Number.isInteger(row[0]) || typeof row[1] !== "object" || !row[1]) continue;
        const d = row[1] as Partial<StationDay>;
        const hour = Number.isInteger(d.hour) && (d.hour as number) >= 0 && (d.hour as number) < 24 ? (d.hour as number) : 0;
        this.stationDay.set(row[0], { flow: num(d.flow), peak: num(d.peak), hour, ratio: num(d.ratio) });
      }
    }
    this.invalidate(true);
  }

  /**
   * Kayıttan sonra: artık durak olamayan yapılar (yıkılmış ya da bu hat türüne uymayan) yalnızca o
   * hattan çıkarılır (aynı yapı başka türde bir hatta geçerli bir durak olabilir).
   */
  sanitize(): void {
    const world = this.city.world;
    for (const l of this.lines) {
      for (const id of [...new Set(l.stops)]) {
        const b = world.buildings.get(id);
        if (!b || !isStopFor(l.mode, b.defId)) removeStop(l, id);
      }
    }
    // İstasyon kayıtları yalnızca var olan istasyonlar için tutulur.
    for (const map of [this.stationCrowding, this.stationDay]) {
      for (const id of [...map.keys()]) if (stationCapacityOf(world.buildings.get(id)) <= 0) map.delete(id);
    }
    this.invalidate(true);
  }
}

/** Bir durağı hattan çıkarır (gelen ve çıkan bacak birleşir; art arda aynı duraklar teklenir). */
function removeStop(l: TransitLine, id: number): boolean {
  if (!l.stops.includes(id)) return false;
  const fwd = forwardLegCount(l);
  const stops: number[] = [];
  const waypoints: number[][] = [];
  for (let k = 0; k < l.stops.length; k++) {
    if (l.stops[k] === id) {
      // Bu durağa gelen bacakla çıkan bacak birleşir.
      if (waypoints.length) waypoints[waypoints.length - 1].push(...(k < fwd ? (l.waypoints[k] ?? []) : []));
      continue;
    }
    if (stops.length && stops[stops.length - 1] === l.stops[k]) continue;
    stops.push(l.stops[k]);
    waypoints.push(k < fwd ? [...(l.waypoints[k] ?? [])] : []);
  }
  l.stops = stops;
  l.waypoints = waypoints;
  fitWaypoints(l);
  return true;
}

/** Uçuş alanları yalnızca uçuş hatlarında durur (uçak türü geçerli olmalı; varış kimliği metin). */
function airFields(l: TransitLine): void {
  if (l.mode !== "air") {
    delete l.aircraft;
    delete l.virtual;
    return;
  }
  if (!isAircraftId(l.aircraft)) delete l.aircraft;
  if (typeof l.virtual !== "string" || !l.virtual) delete l.virtual;
  else l.virtual = l.virtual.slice(0, 40);
}

/** Ara nokta dizisini ileri bacak sayısına uydurur. */
export function fitWaypoints(l: TransitLine): void {
  const n = forwardLegCount(l);
  const w = l.waypoints.slice(0, n);
  while (w.length < n) w.push([]);
  l.waypoints = l.mode === "ferry" ? w : w.map(() => []);
}

function readLine(v: unknown, version: number): TransitLine | null {
  if (!v || typeof v !== "object") return null;
  const o = v as Partial<TransitLine>;
  if (!Number.isInteger(o.id) || (o.id as number) <= 0) return null;
  if (typeof o.mode !== "string" || !(ALL_LINE_MODES as readonly string[]).includes(o.mode)) return null;
  // Sürüm 4 öncesinde yalnızca otobüs ve feribot hattı vardı.
  if (version < 4 && (isRailMode(o.mode) || o.mode === "air")) return null;
  // Uçuş hattının uçak türü geçerli olmalı (uçakların değeri ve satışı ona bağlı).
  if (o.mode === "air" && !isAircraftId(o.aircraft)) return null;
  const ints = (a: unknown) => (Array.isArray(a) ? a.filter((x) => Number.isInteger(x) && x >= 0) : []);
  const stops = ints(o.stops).slice(0, TRANSIT.maxStops);
  const line: TransitLine = {
    id: o.id as number,
    mode: o.mode,
    name: typeof o.name === "string" && o.name.trim() ? o.name.trim().slice(0, 40) : `Hat ${o.id}`,
    stops,
    loop: o.loop === true,
    headway: normalizeHeadway(typeof o.headway === "number" ? o.headway : NaN, o.mode),
    waypoints: Array.isArray(o.waypoints) ? o.waypoints.map(ints) : [],
    color: Number.isInteger(o.color) ? Math.abs(o.color as number) % 64 : 0,
    // Sürüm 3 ve öncesi kayıtlarda sefer saatleri yok: Aşama 3 düzeni (06.00–23.00, gece yok).
    ...(o.firstHour === undefined && o.lastHour === undefined ? { firstHour: DEFAULT_SCHEDULE.firstHour, lastHour: DEFAULT_SCHEDULE.lastHour } : normalizeServiceHours(o.firstHour, o.lastHour)),
    nightHeadway: lineNightHeadway(o.mode, o.nightHeadway),
    // Sürüm 4 öncesinde araç alanı yok (otobüs ve feribot araç satın almaz).
    vehicles: normalizeVehicles(o.vehicles, o.mode),
  };
  if (o.mode === "air") {
    line.aircraft = o.aircraft;
    if (typeof o.virtual === "string") line.virtual = o.virtual;
  }
  airFields(line);
  fitWaypoints(line);
  return line;
}

import { AIRCRAFT, isAircraftId, type AircraftId } from "../catalog/air";
import { getBuildingDef } from "../catalog/buildings";
import { RAIL_VEHICLES } from "../catalog/rail";
import { isRailMode, LINE_VEHICLES, MODES, type LineModeId } from "../catalog/transport";
import { BALANCE } from "../economy/balance";
import { AIR, TRANSIT } from "../sim/balance";
import { airDailyCost, planAirLine, type AirPlanInfo } from "./airLines";
import type { World } from "../world/world";
import type { SpeedProfile } from "./RailNetwork";
import { planRailLine, type RailPlanInfo } from "./railLines";
import { ROUTE_FAILURE_TEXT, type RouteLeg } from "./routing";
import { berthOf, pathMeters, type SeaGrid } from "./sea";
import type { TransportNetwork } from "./TransportNetwork";

/**
 * Toplu taşıma hattı (otobüs ya da feribot). Oyuncu durakları sırayla seçer; hat ya halka
 * (son duraktan ilk durağa döner) ya da gidiş-dönüş çalışır. Kayda bu tanım yazılır; güzergâh,
 * süre ve araç sayısı her zaman tanımdan ve o anki dünyadan yeniden hesaplanır.
 */
export interface TransitLine {
  id: number;
  mode: LineModeId;
  name: string;
  /** Durak yapılarının kimlikleri, oyuncunun seçtiği sırayla. */
  stops: number[];
  /** true: halka hat; false: gidiş-dönüş (son duraktan aynı yoldan geri döner). */
  loop: boolean;
  /** Sefer aralığı (dk). */
  headway: number;
  /**
   * Feribot: oyuncunun çizdiği ara deniz noktaları (kare numaraları), ileri bacak başına.
   * Bacak k, `stops[k]`'dan bir sonraki durağa (halkada son bacak ilk durağa) gider; gidiş-
   * dönüşte dönüş bacağı gidişin tersidir. Otobüste boş diziler.
   */
  waypoints: number[][];
  /** Haritadaki renk sırası. */
  color: number;
  /** İlk seferin saati (0–23). */
  firstHour: number;
  /** Gündüz seferlerinin bittiği saat (`firstHour`'dan büyük, en çok 24). */
  lastHour: number;
  /**
   * Gece seferi aralığı (dk); 0: gece seferi yok. Gece, `lastHour`'dan ertesi günün `firstHour`'una
   * kadardır.
   */
  nightHeadway: number;
  /**
   * Raylı hat: satın alınmış araç sayısı (depoda yer bulduğu kadarı çalışır). Uçuş hattında satın
   * alınmış uçak (ana üsteki apronda yer bulduğu kadarı uçar). Otobüs ve feribotta 0: araç sayısı sefer
   * aralığından hesaplanır.
   */
  vehicles: number;
  /** Uçuş hattı: uçak türü (yalnızca uçuş hatlarında). */
  aircraft?: AircraftId;
  /**
   * Uçuş hattı: harita dışındaki varışın kimliği (`VIRTUAL_DESTINATIONS`); bu durumda `stops` tek
   * havalimanıdır. Yoksa hat `stops`'taki iki havalimanı arasında çalışır.
   */
  virtual?: string;
}

/** Hattın sefer düzeni (gündüz saatleri, aralıklar). */
export type LineSchedule = Pick<TransitLine, "headway" | "firstHour" | "lastHour" | "nightHeadway">;

/** Sefer düzeni hesapları için hat çözümünün gereken kısmı. */
export interface ScheduledPlan {
  cycle: number;
  /** Gündüz çalışan araç. */
  vehicles: number;
  /** Etkin gündüz sefer aralığı (dk); yoksa hattın aralığı. */
  headway?: number;
  /** Raylı hat: kullanılabilen (satın alınmış ve depoda yeri olan) araç; gece de aşılamaz. */
  fleet?: number;
  /** Bir turun uzunluğu (m; elektrik gideri için). */
  meters?: number;
  line: LineSchedule & { mode: LineModeId };
  /** Uçuş hattı bilgileri (gider hesabı: uçak türü, uzaklık). */
  air?: AirPlanInfo | null;
}

/** Varsayılan sefer düzeni: 06.00–23.00, gece seferi yok (Aşama 3 kurallarıyla aynı). */
export const DEFAULT_SCHEDULE: Omit<LineSchedule, "headway"> = {
  firstHour: TRANSIT.serviceStartHour,
  lastHour: TRANSIT.serviceEndHour,
  nightHeadway: 0,
};

/** Sefer düzeni varsayılan mı (06.00–23.00, gece seferi yok). */
export function isDefaultSchedule(l: Omit<LineSchedule, "headway">): boolean {
  return l.firstHour === DEFAULT_SCHEDULE.firstHour && l.lastHour === DEFAULT_SCHEDULE.lastHour && l.nightHeadway <= 0;
}

/** Saatin sefer aralığı (dk); 0: o saatte sefer yok. */
export function headwayAt(line: LineSchedule, hour: number): number {
  if (hour >= line.firstHour && hour < line.lastHour) return line.headway;
  return line.nightHeadway;
}

/** Gündüz ve gece seferlerinin süresi (saat). Gece seferi yoksa gece 0'dır. */
export function serviceHours(line: LineSchedule): { day: number; night: number } {
  const day = line.lastHour - line.firstHour;
  return { day, night: line.nightHeadway > 0 ? 24 - day : 0 };
}

/** Bir günde her yönde kalkan sefer sayısı. */
export function runsPerDay(line: LineSchedule): number {
  const h = serviceHours(line);
  const day = (h.day * 60) / line.headway;
  return h.night > 0 ? day + (h.night * 60) / line.nightHeadway : day;
}

/** Gece aralığını tutturmak için gereken araç (gece seferi yoksa 0); raylı hatta eldeki araçla sınırlı. */
export function nightVehicles(plan: Pick<ScheduledPlan, "cycle" | "line" | "fleet">): number {
  const hw = plan.line.nightHeadway;
  if (hw <= 0) return 0;
  const n = Math.max(1, Math.ceil(plan.cycle / hw - 1e-9));
  return plan.fleet === undefined ? n : Math.min(n, plan.fleet);
}

/**
 * Hattın o saatteki etkin sefer aralığı (dk); 0: sefer yok. Otobüs ve feribotta hattın
 * aralıklarıdır (`headwayAt`); raylı hatta araç sayısı ve tek hat sınırı aralığı uzatabilir.
 */
export function planHeadwayAt(plan: ScheduledPlan, hour: number): number {
  const l = plan.line;
  if (hour >= l.firstHour && hour < l.lastHour) return plan.headway ?? l.headway;
  if (l.nightHeadway <= 0) return 0;
  if (plan.fleet === undefined) return l.nightHeadway;
  const n = nightVehicles(plan);
  return n > 0 ? Math.max(l.nightHeadway, plan.cycle / n) : 0;
}

/** Bir günde her yönde kalkan sefer (etkin aralıklarla). */
export function planRunsPerDay(plan: ScheduledPlan): number {
  if (plan.headway === undefined && plan.fleet === undefined) return runsPerDay(plan.line);
  let runs = 0;
  for (let h = 0; h < 24; h++) {
    const hw = planHeadwayAt(plan, h);
    if (hw > 0) runs += 60 / hw;
  }
  return runs;
}

/** Raylı hattın günlük elektrik gideri (₺): araç-km × aracın km başına elektrik gideri. */
export function lineEnergyCost(plan: ScheduledPlan): number {
  if (!isRailMode(plan.line.mode) || !plan.meters) return 0;
  return planRunsPerDay(plan) * (plan.meters / 1000) * RAIL_VEHICLES[plan.line.mode].energyPerKm;
}

/** Hattın bir aracının alış fiyatı (₺): raylı araç ya da hattın uçak türü; otobüs ve feribotta 0. */
export function vehiclePrice(mode: LineModeId, aircraft?: AircraftId): number {
  if (isRailMode(mode)) return RAIL_VEHICLES[mode].price;
  if (mode === "air") return isAircraftId(aircraft) ? AIRCRAFT[aircraft].price : 0;
  return 0;
}

/**
 * Raylı ya da uçuş hattının araç sayısı `from`'dan `to`'ya değişince ödenen (+) ya da geri alınan (−)
 * tutar (₺): alınan araç başına alış fiyatı, satılan araç başına alış fiyatının `BALANCE.vehicleRefund`
 * payı. Otobüs ve feribotta araç satın alınmaz (0). Uçuş hattında fiyat uçak türünden gelir.
 */
export function fleetChangeCost(mode: LineModeId, from: number, to: number, aircraft?: AircraftId): number {
  const price = vehiclePrice(mode, aircraft);
  if (price <= 0) return 0;
  const d = to - from;
  return d >= 0 ? d * price : -Math.round(-d * price * BALANCE.vehicleRefund);
}

/**
 * Hattın filosunu değiştirmenin bedeli (₺; eksi: iade). Uçuş hattında uçak türü değişirse eski uçakların
 * hepsi satılır, yeni türden istenen sayı alınır; değilse yalnızca fark alınır ya da satılır.
 */
export function lineFleetCost(mode: LineModeId, from: { vehicles: number; aircraft?: AircraftId }, to: { vehicles: number; aircraft?: AircraftId }): number {
  if (mode === "air" && to.aircraft !== from.aircraft) return fleetChangeCost(mode, 0, to.vehicles, to.aircraft) + fleetChangeCost(mode, from.vehicles, 0, from.aircraft);
  return fleetChangeCost(mode, from.vehicles, to.vehicles, from.aircraft);
}

/** Saatte çalışan araç sayısı (sefer yoksa 0). */
export function vehiclesAt(plan: ScheduledPlan, hour: number): number {
  const l = plan.line;
  if (hour >= l.firstHour && hour < l.lastHour) return plan.vehicles;
  return nightVehicles(plan);
}

/**
 * Hattın günlük işletme gideri (₺): araç başına günlük gider, `TRANSIT.referenceServiceHours`
 * saatlik bir sefer günü içindir; gündüz ve gece araçları çalıştıkları saat kadar öder.
 */
export function lineDailyCost(plan: ScheduledPlan): number {
  if (plan.line.mode === "air") return airDailyCost(plan);
  const daily = LINE_VEHICLES[plan.line.mode].dailyCost;
  const h = serviceHours(plan.line);
  const day = plan.vehicles * daily * (h.day / TRANSIT.referenceServiceHours);
  const energy = lineEnergyCost(plan);
  if (h.night <= 0) return energy ? day + energy : day;
  const total = day + nightVehicles(plan) * daily * (h.night / TRANSIT.referenceServiceHours);
  return energy ? total + energy : total;
}

/** Sefer saatlerini geçerli aralığa getirir (tam saat; ilk < son). */
export function normalizeServiceHours(first: unknown, last: unknown): { firstHour: number; lastHour: number } {
  const f = typeof first === "number" && Number.isFinite(first) ? Math.max(0, Math.min(23, Math.round(first))) : DEFAULT_SCHEDULE.firstHour;
  const l = typeof last === "number" && Number.isFinite(last) ? Math.max(f + 1, Math.min(24, Math.round(last))) : Math.max(f + 1, DEFAULT_SCHEDULE.lastHour);
  return { firstHour: f, lastHour: l };
}

/** Gece aralığını seçilebilen değerlerden birine getirir; 0 ya da geçersiz: gece seferi yok. */
export function normalizeNightHeadway(v: unknown): number {
  if (typeof v !== "number" || !Number.isFinite(v) || v <= 0) return 0;
  let best = TRANSIT.nightHeadways[0];
  for (const h of TRANSIT.nightHeadways) if (Math.abs(h - v) < Math.abs(best - v)) best = h;
  return best;
}

/** Hat renkleri (harita ve paneller). */
export const LINE_COLORS: readonly string[] = ["#4fb3e8", "#e8834f", "#7fd16a", "#c87ae0", "#f2c94c", "#e85a7a", "#5ad1c4", "#9aa6f0"];

/** Hat renklerinin adları (renk seçicinin erişilebilir etiketleri), `LINE_COLORS` ile aynı sırada. */
export const LINE_COLOR_NAMES: readonly string[] = ["Mavi", "Turuncu", "Yeşil", "Mor", "Sarı", "Pembe", "Turkuaz", "Lavanta"];

/** Renk dizinini `LINE_COLORS` aralığına getirir (geçersizse ilk renk). */
export function lineColorIndex(c: unknown): number {
  const n = LINE_COLORS.length;
  return typeof c === "number" && Number.isInteger(c) ? ((c % n) + n) % n : 0;
}

/** Oyuncu renk seçmezse yeni hattın rengi: hat numarasına göre sırayla. */
export function nextLineColor(nextLineId: number): number {
  return lineColorIndex(nextLineId - 1);
}

/** Hat taslağının rengi: oyuncu seçtiyse o, değilse düzenlenen hattın ya da sıradaki yeni hattın rengi. */
export function draftColor(
  d: { color: number | null; editing: number | null },
  transit: { lineOf(id: number): { color: number } | null | undefined; nextLineId: number },
): number {
  if (d.color !== null) return lineColorIndex(d.color);
  const cur = d.editing !== null ? transit.lineOf(d.editing) : null;
  return cur ? lineColorIndex(cur.color) : nextLineColor(transit.nextLineId);
}

/** Bir hattın servis sırası: duraklar, aracın gerçekte uğradığı sırayla (döngüsel). */
export interface ServiceOrder {
  /** Uğranan durakların kimlikleri; son elemandan sonra ilk elemana dönülür. */
  seq: number[];
  /** Her bacağın (seq[k] → seq[k+1]) karşılık geldiği ileri bacak ve ters mi. */
  forward: number[];
  reversed: boolean[];
}

/**
 * Hattın kısa kodu (araç tabelası ve etiketler): biçimin öneki ve hat kimliği, örneğin "M3".
 * Varsayılan hat adındaki numarayla aynıdır ("Metro hattı 3"); hat silinse de değişmez.
 */
export function lineCode(line: Pick<TransitLine, "id" | "mode">): string {
  return `${MODES[line.mode].code}${line.id}`;
}

/** Halka hat en az üç durak ister; iki duraklı hat her zaman gidiş-dönüştür. */
export function isLoop(line: Pick<TransitLine, "loop" | "stops">): boolean {
  return line.loop && line.stops.length >= 3;
}

/** İleri bacak sayısı (oyuncunun çizdiği bacaklar). */
export function forwardLegCount(line: Pick<TransitLine, "loop" | "stops">): number {
  const n = line.stops.length;
  if (n < 2) return 0;
  return isLoop(line) ? n : n - 1;
}

export function serviceOrder(line: Pick<TransitLine, "loop" | "stops">): ServiceOrder {
  const s = line.stops;
  const n = s.length;
  if (n < 2) return { seq: [...s], forward: [], reversed: [] };
  if (isLoop(line)) return { seq: [...s], forward: s.map((_, k) => k), reversed: s.map(() => false) };
  const seq = [...s];
  for (let k = n - 2; k >= 1; k--) seq.push(s[k]);
  const L = seq.length;
  const forward: number[] = [];
  const reversed: boolean[] = [];
  for (let k = 0; k < L; k++) {
    const rev = k >= n - 1;
    forward.push(rev ? L - 1 - k : k);
    reversed.push(rev);
  }
  return { seq, forward, reversed };
}

/** Hattın bir bacağı: bir duraktan servis sırasındaki sonrakine. */
export interface LineLeg {
  from: number;
  to: number;
  /** Geçilen kareler (araç hareketi ve çizim; uçlar dahil). */
  tiles: number[];
  /** Otobüs: yol kesimleri (trafik yükü için). Feribotta boş. */
  roadLegs: RouteLeg[];
  /** Metre. */
  meters: number;
  /** Sürüş süresi (dk), duraktaki bekleme hariç. */
  minutes: number;
  /** Raylı hat: yönlü durumlar (kare × 8 + yön) ve gerçek hız profili. */
  rail?: { states: number[]; profile: SpeedProfile };
}

/** Hattın o anki dünyadaki karşılığı: geçerli mi, güzergâh, tur süresi, araç sayısı. */
export interface LinePlan {
  line: TransitLine;
  ok: boolean;
  /** Hattın çalışmasını engelleyen sorunlar (oyuncuya gösterilir). */
  problems: string[];
  order: ServiceOrder;
  legs: LineLeg[];
  /** Bir turun süresi (dk): sürüş + duraklarda bekleme. */
  cycle: number;
  /** Gündüz çalışan araç (otobüs/feribotta sefer aralığını tutturmak için gereken araç). */
  vehicles: number;
  /** Hattın toplam uzunluğu (bir tur, m). */
  meters: number;
  /** Etkin gündüz sefer aralığı (dk): otobüs ve feribotta hattın aralığı. */
  headway: number;
  /** Hedef aralık için gereken araç. */
  needed: number;
  /** Raylı hat: kullanılabilen araç (satın alınan ve depoda yeri olan); diğerlerinde yok. */
  fleet?: number;
  /** Tek hatlı kesimler yüzünden en kısa sefer aralığı (dk); yoksa 0. */
  minHeadway: number;
  /** Hattı durdurmayan uyarılar (araç eksik, depo dolu …). */
  warnings: string[];
  /** Raylı hat bilgileri (diğerlerinde null). */
  rail: RailPlanInfo | null;
  /** Uçuş hattı bilgileri (diğerlerinde null). */
  air: AirPlanInfo | null;
}

/** Durağın adı (iletiler için): hattaki sırası ve yapı adı. */
export function stopLabel(world: World, line: TransitLine, k: number): string {
  const b = world.buildings.get(line.stops[k]);
  const name = b ? getBuildingDef(b.defId).name : "Durak";
  return `${k + 1}. durak (${name})`;
}

/** Durak listesinin tek başına geçerliliği (dünyaya bakmadan önceki denetimler). */
export function stopListProblems(line: Pick<TransitLine, "loop" | "stops">): string[] {
  const out: string[] = [];
  const n = line.stops.length;
  if (n < 2) out.push("Hatta en az iki durak olmalı.");
  if (n > TRANSIT.maxStops) out.push(`Bir hatta en fazla ${TRANSIT.maxStops} durak olabilir.`);
  if (line.loop && n === 2) out.push("Halka hat en az üç durak ister; iki duraklı hat gidiş-dönüş çalışır.");
  for (let k = 0; k + 1 < n; k++) if (line.stops[k] === line.stops[k + 1]) out.push("Aynı durak art arda iki kez seçilemez.");
  if (line.loop && n >= 3 && line.stops[0] === line.stops[n - 1]) out.push("Halka hatta ilk ve son durak aynı olamaz: hat zaten başa döner.");
  return [...new Set(out)];
}

/** Bu yapı bu hat türüne durak olabilir mi. */
export function isStopFor(mode: LineModeId, defId: string): boolean {
  return MODES[mode].stopBuildings.includes(defId);
}

export interface PlanContext {
  world: World;
  net: TransportNetwork;
  /** Feribot için deniz ızgarası (tembel). */
  sea: () => SeaGrid;
  /** Yapı çalışıyor mu (elektrik/su). */
  isActive: (id: number) => boolean;
  /**
   * Raylı hatlar: ray bileşeni başına önceki hatların kullandığı depo yeri. Hatlar kimlik sırasıyla
   * çözülür; verilmezse boş havuzla başlanır.
   */
  depotUse?: Map<string, number>;
  /** Uçuş hatları: havalimanı (kompleks kimliği) başına önceki hatların kullandığı park yeri. */
  standUse?: Map<number, number>;
}

/**
 * Hattı o anki dünyada çözer. Bütün durakların var olması, doğru türde olması, çalışması ve
 * yola bağlı olması gerekir; her bacak için otobüste yol üzerinden (otobüs süre modeliyle),
 * feribotta deniz üzerinden (ara noktalardan geçerek) bir güzergâh bulunmalıdır. Bir sorun
 * varsa hat çalışmaz (araç yok, gider yok) ve sorun oyuncuya yazılır.
 */
export function planLine(line: TransitLine, ctx: PlanContext): LinePlan {
  const { world, net } = ctx;
  const vehicle = LINE_VEHICLES[line.mode];
  const order = serviceOrder(line);
  const air = line.mode === "air";
  const problems = air ? [] : stopListProblems(line);
  const plan: LinePlan = { line, ok: false, problems, order, legs: [], cycle: 0, vehicles: 0, meters: 0, headway: line.headway, needed: 0, minHeadway: 0, warnings: [], rail: null, air: null };
  if (air) {
    planAirLine(line, ctx, plan, ctx.standUse ?? new Map());
    return plan;
  }
  if (isRailMode(line.mode)) {
    if (!problems.length) planRailLine(line, ctx, plan, ctx.depotUse ?? new Map());
    if (!plan.ok) plan.legs = [];
    return plan;
  }
  const berths: (number | null)[] = [];
  line.stops.forEach((id, k) => {
    const b = world.buildings.get(id);
    if (!b) {
      problems.push(`${k + 1}. durak artık yok.`);
      berths.push(null);
      return;
    }
    const label = stopLabel(world, line, k);
    if (!isStopFor(line.mode, b.defId)) problems.push(`${label} bu hat türüne durak olamaz.`);
    if (!ctx.isActive(id)) problems.push(`${label} çalışmıyor (elektriği ya da suyu yok).`);
    if (!net.access(b)) problems.push(`${label} yola bağlı değil: yolcular durağa yürüyemez.`);
    if (line.mode === "ferry") {
      const berth = berthOf(ctx.sea(), b);
      if (berth === null) problems.push(`${label}: iskelenin önünde feribotun yanaşabileceği derin su yok.`);
      berths.push(berth);
    } else berths.push(null);
  });
  if (problems.length) return plan;

  // İleri bacaklar (feribotta oyuncunun ara noktalarıyla).
  const forwardCount = forwardLegCount(line);
  const seaLegs: (number[] | null)[] = [];
  if (line.mode === "ferry") {
    const sea = ctx.sea();
    for (let k = 0; k < forwardCount; k++) {
      const a = k;
      const b = (k + 1) % line.stops.length;
      const points = [berths[a]!, ...(line.waypoints[k] ?? []), berths[b]!];
      let tiles: number[] = [points[0]];
      for (let p = 1; p < points.length; p++) {
        if (!sea.isNavigable(points[p])) {
          problems.push(`${stopLabel(world, line, a)} → ${stopLabel(world, line, b)}: ${p}. ara nokta denizde değil ya da feribot oradan geçemez.`);
          tiles = [];
          break;
        }
        const part = sea.path(points[p - 1], points[p], net.heap);
        if (!part) {
          problems.push(`${stopLabel(world, line, a)} → ${stopLabel(world, line, b)}: deniz yolu bulunamadı (kara, sığ su ya da alçak bir köprü engelliyor).`);
          tiles = [];
          break;
        }
        tiles.push(...part.slice(1));
      }
      seaLegs.push(tiles.length ? tiles : null);
    }
    if (problems.length) return plan;
  }

  const L = order.seq.length;
  const metersPerMinute = (vehicle.speedKmh * 1000) / 60;
  for (let k = 0; k < L; k++) {
    const from = order.seq[k];
    const to = order.seq[(k + 1) % L];
    if (line.mode === "bus") {
      const r = net.routePoints(net.accessOf(from), net.accessOf(to), net.bus, net.free);
      if (!r.found) {
        const fi = line.stops.indexOf(from);
        const ti = line.stops.indexOf(to);
        problems.push(`${stopLabel(world, line, fi)} → ${stopLabel(world, line, ti)}: ${ROUTE_FAILURE_TEXT[r.reason ?? "noPath"]}`);
        continue;
      }
      plan.legs.push({ from, to, tiles: r.tiles, roadLegs: r.legs, meters: r.distance, minutes: r.time });
    } else {
      const base = seaLegs[order.forward[k]]!;
      const tiles = order.reversed[k] ? [...base].reverse() : base;
      const meters = pathMeters(world.width, tiles);
      plan.legs.push({ from, to, tiles, roadLegs: [], meters, minutes: meters / metersPerMinute });
    }
  }
  if (problems.length) {
    plan.legs = [];
    return plan;
  }
  plan.ok = true;
  plan.meters = plan.legs.reduce((m, l) => m + l.meters, 0);
  plan.cycle = plan.legs.reduce((m, l) => m + l.minutes + vehicle.dwellMinutes, 0);
  plan.vehicles = Math.max(1, Math.ceil(plan.cycle / Math.max(1, line.headway) - 1e-9));
  plan.needed = plan.vehicles;
  return plan;
}

/** Bu hat biçiminde seçilebilen sefer aralıkları (dk): hızlı trende seyrek seferler de var; uçuşlar saatlerle. */
export function headwayChoices(mode: LineModeId): readonly number[] {
  if (mode === "air") return AIR.headways;
  return mode === "highSpeedRail" ? [...TRANSIT.headways, ...TRANSIT.longHeadways] : TRANSIT.headways;
}

/** Sefer aralığı seçeneklerinden en yakını (bozuk kayda karşı). */
export function normalizeHeadway(v: number, mode: LineModeId): number {
  if (!Number.isFinite(v)) return TRANSIT.defaultHeadway[mode];
  const choices = headwayChoices(mode);
  let best = choices[0];
  for (const h of choices) if (Math.abs(h - v) < Math.abs(best - v)) best = h;
  return best;
}

/** Raylı hat için satın alınabilecek en fazla araç. */
export const MAX_LINE_VEHICLES = 40;

/** Hat biçiminde satın alınabilecek en fazla araç (uçuş hattında uçak). */
export function maxLineVehicles(mode: LineModeId): number {
  return mode === "air" ? AIR.maxAircraft : isRailMode(mode) ? MAX_LINE_VEHICLES : 0;
}

/** Araç sayısını geçerli aralığa getirir (otobüs/feribotta her zaman 0). */
export function normalizeVehicles(v: unknown, mode: LineModeId): number {
  const max = maxLineVehicles(mode);
  if (max <= 0) return 0;
  return typeof v === "number" && Number.isFinite(v) ? Math.max(0, Math.min(max, Math.round(v))) : 0;
}

/** Gece seferi aralığı: uçuş hatlarında gece seferi yoktur (uçuş saatleri ilk ve son saatle seçilir). */
export function lineNightHeadway(mode: LineModeId, v: unknown): number {
  return mode === "air" ? 0 : normalizeNightHeadway(v);
}

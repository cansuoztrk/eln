import { getBuildingDef } from "../catalog/buildings";
import { LINE_VEHICLES, MODES, type LineModeId } from "../catalog/transport";
import { TRANSIT } from "../sim/balance";
import type { World } from "../world/world";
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
}

/** Hat renkleri (harita ve paneller). */
export const LINE_COLORS: readonly string[] = ["#4fb3e8", "#e8834f", "#7fd16a", "#c87ae0", "#f2c94c", "#e85a7a", "#5ad1c4", "#9aa6f0"];

/** Bir hattın servis sırası: duraklar, aracın gerçekte uğradığı sırayla (döngüsel). */
export interface ServiceOrder {
  /** Uğranan durakların kimlikleri; son elemandan sonra ilk elemana dönülür. */
  seq: number[];
  /** Her bacağın (seq[k] → seq[k+1]) karşılık geldiği ileri bacak ve ters mi. */
  forward: number[];
  reversed: boolean[];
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
  /** Sefer aralığını tutturmak için gereken araç. */
  vehicles: number;
  /** Hattın toplam uzunluğu (bir tur, m). */
  meters: number;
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
  const problems = stopListProblems(line);
  const plan: LinePlan = { line, ok: false, problems, order, legs: [], cycle: 0, vehicles: 0, meters: 0 };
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
  return plan;
}

/** Sefer aralığı seçeneklerinden en yakını (bozuk kayda karşı). */
export function normalizeHeadway(v: number, mode: LineModeId): number {
  if (!Number.isFinite(v)) return TRANSIT.defaultHeadway[mode];
  let best = TRANSIT.headways[0];
  for (const h of TRANSIT.headways) if (Math.abs(h - v) < Math.abs(best - v)) best = h;
  return best;
}

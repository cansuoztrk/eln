import { getBuildingDef } from "../catalog/buildings";
import { axisDirs, oppositeDir, RAIL_VEHICLES, railFamilyOf, railLevelOf, STOP_SPACING_RATIO, trackTypeDef, trainLengthM, type RailModeId } from "../catalog/rail";
import type { Building, World } from "../world/world";
import type { LinePlan, PlanContext, TransitLine } from "./lines";
import { isLoop, stopLabel } from "./lines";
import { stationName } from "./stations";
import {
  depotOf,
  depotTiles,
  platformFits,
  profileLimitKmh,
  profilePeakKmh,
  railState,
  speedProfile,
  stateHeading,
  stateTile,
  stationOf,
  stationPlatforms,
  type ReachedState,
} from "./RailNetwork";

/** Raylı hattın çözümüne eklenen bilgiler. */
export interface RailPlanInfo {
  /** Yer düzeyi (metro: 1). */
  level: 0 | 1;
  /** Servis sırasındaki her durakta trenin kalkış durumu (kare × 8 + yön). */
  stopStates: number[];
  /** Hattın raylarına bağlı, çalışan depolar. */
  depots: number[];
  /** Depoda yer bulunan araç (satın alınanlardan). */
  stabled: number;
  /** Bu hattın araçları için depolarda kalan yer (araç; önceki hatların kullandığı yer düşülür). */
  room: number;
  /** Tek hatlı kesimlerin bir turdaki toplam uzunluğu (m). */
  singleTrackMeters: number;
}

/** Peron tarafının okunur adı (iletiler). */
function sideText(side: "front" | "back" | "under"): string {
  return side === "front" ? "ön cephesi boyunca" : side === "back" ? "arka cephesi boyunca" : "altından geçen tünelde";
}

/** Bileşen anahtarı (depo yeri havuzu). */
const poolKey = (level: number, comp: number) => `${level}:${comp}`;

/**
 * Raylı hattı o anki dünyada çözer (otobüs/feribot `planLine`'ın raylı karşılığı). Her durak bu
 * araca uygun bir istasyon olmalı, çalışmalı (elektrik), yola bağlı olmalı ve aracın sığdığı bir
 * peronu olmalı. Güzergâh: her bacak için yönlü en kısa yol (`RailNetwork.search`); tren yalnızca
 * gidiş-dönüş hattının uç istasyonlarında geri döner, halkada tur başladığı yönde kapanmalıdır.
 * Süre gerçek hız profilinden (ivme, fren, viraj ve ray sınırları) gelir. Hattın raylarına bağlı
 * çalışan bir depo olmalı; satın alınan araçlar depo yerine sığdığı kadar çalışır.
 *
 * `depotUse`: aynı ray bileşenindeki önceki hatların kullandığı depo yeri (hatlar kimlik sırasıyla
 * çözülür); çözüm bunu günceller.
 */
export function planRailLine(line: TransitLine, ctx: PlanContext, plan: LinePlan, depotUse: Map<string, number>): void {
  const { world, net } = ctx;
  const mode = line.mode as RailModeId;
  const veh = RAIL_VEHICLES[mode];
  const level = railLevelOf(mode);
  const family = railFamilyOf(mode);
  const rail = net.rail;
  const problems = plan.problems;
  const states: number[][] = [];
  line.stops.forEach((id, k) => {
    const b = world.buildings.get(id);
    if (!b) {
      problems.push(`${k + 1}. durak artık yok.`);
      states.push([]);
      return;
    }
    const label = stopLabel(world, line, k);
    const st = stationOf(b);
    if (!st || !st.modes.includes(mode)) {
      problems.push(`${label} bu hat türüne durak olamaz.`);
      states.push([]);
      return;
    }
    if (!ctx.isActive(id)) problems.push(`${label} çalışmıyor (elektriği ya da suyu yok).`);
    if (!net.access(b)) problems.push(`${label} yola bağlı değil: yolcular istasyona yürüyemez.`);
    const fit = stationPlatforms(world, b, st).filter((p) => platformFits(world, p, veh));
    if (!fit.length) problems.push(`${label}: ${sideText(st.platform)} ${veh.name.toLocaleLowerCase("tr")} için en az ${trainLengthM(veh)} m düz ve uygun ray yok.`);
    const list: number[] = [];
    for (const p of fit) for (const h of axisDirs(p.axis)) list.push(railState(p.stop, h));
    states.push(list.sort((a, c) => a - c));
  });
  if (problems.length) return;

  const order = plan.order;
  const L = order.seq.length;
  const n = line.stops.length;
  const loop = isLoop(line);
  const stateIdx = new Map(line.stops.map((id, k) => [id, k]));
  const candidates = (pos: number) => states[stateIdx.get(order.seq[pos])!];
  /** `pos` konumuna varınca tren geri döner mi (gidiş-dönüşün uç durakları). */
  const turns = (pos: number) => !loop && (pos === n - 1 || pos === 0);

  let best: { total: number; legs: ReachedState[]; deps: number[] } | null = null;
  let furthest = -1;
  for (const s0 of candidates(0)) {
    let cur = new Map<number, number>([[s0, 0]]);
    const legRes: Map<number, ReachedState>[] = [];
    const depToArr: Map<number, number>[] = [];
    let ok = true;
    for (let k = 0; k < L; k++) {
      const pos = (k + 1) % L;
      const res = rail.search(level, veh, cur, new Set(candidates(pos)));
      if (!res.size) {
        ok = false;
        furthest = Math.max(furthest, k);
        break;
      }
      legRes.push(res);
      const next = new Map<number, number>();
      const back = new Map<number, number>();
      for (const [arr, r] of [...res.entries()].sort((a, c) => a[0] - c[0])) {
        const dep = turns(pos) ? railState(stateTile(arr), oppositeDir(stateHeading(arr))) : arr;
        const prev = next.get(dep);
        if (prev === undefined || r.cost < prev) {
          next.set(dep, r.cost);
          back.set(dep, arr);
        }
      }
      depToArr.push(back);
      cur = next;
    }
    if (!ok) continue;
    furthest = L;
    const total = cur.get(s0);
    if (total === undefined) continue;
    if (best && best.total <= total) continue;
    // Geriye doğru izle: son bacağın varışından ilk bacağın kalkışına.
    const legs: ReachedState[] = new Array(L);
    const deps: number[] = new Array(L);
    let dep = s0;
    for (let k = L - 1; k >= 0; k--) {
      const arr = depToArr[k].get(dep)!;
      const r = legRes[k].get(arr)!;
      legs[k] = r;
      deps[k] = r.source;
      dep = r.source;
    }
    best = { total, legs, deps };
  }
  if (!best) {
    if (furthest >= 0 && furthest < L) {
      const from = order.seq[furthest];
      const to = order.seq[(furthest + 1) % L];
      problems.push(`${stopLabel(world, line, line.stops.indexOf(from))} → ${stopLabel(world, line, line.stops.indexOf(to))}: aradaki raylar bağlı değil ya da tren bir virajı dönemiyor.`);
    } else problems.push(loop ? "Halka kapanamıyor: tren ilk istasyona başladığı yönde dönemiyor." : "Hat kurulamıyor: tren uç istasyonlarda geri dönemiyor.");
    return;
  }

  // Bacaklar: gerçek hız profiliyle süre ve uzunluk.
  let singleMeters = 0;
  let worstSingleMinutes = 0;
  const { type } = world.trackLayer(level);
  for (let k = 0; k < L; k++) {
    const r = best.legs[k];
    const prof = speedProfile(world, level, veh, r.states);
    const tiles = r.states.map(stateTile);
    // Tek hatlı kesimler: karşılıklı trenler birbirini bekler.
    let run = 0;
    for (let s = 0; s < prof.len.length; s++) {
      const single = trackTypeDef(type[tiles[s]])?.tracks === 1 || trackTypeDef(type[tiles[s + 1]])?.tracks === 1;
      if (single) {
        singleMeters += prof.len[s];
        run += prof.time[s];
      }
      if (!single || s === prof.len.length - 1) {
        worstSingleMinutes = Math.max(worstSingleMinutes, run / 60);
        if (!single) run = 0;
      }
    }
    plan.legs.push({
      from: order.seq[k],
      to: order.seq[(k + 1) % L],
      tiles,
      roadLegs: [],
      meters: prof.meters,
      minutes: prof.total / 60,
      rail: { states: r.states, profile: prof },
    });
  }
  plan.meters = plan.legs.reduce((m, l) => m + l.meters, 0);
  plan.cycle = plan.legs.reduce((m, l) => m + l.minutes + veh.dwellMinutes, 0);
  // Tek hatta iki yönlü işletme: bir tren kesimi geçmeden karşıdan gelen giremez.
  plan.minHeadway = loop || worstSingleMinutes <= 0 ? 0 : Math.ceil(2 * worstSingleMinutes + 0.5);
  // Hedef aralık için gereken araç: depo ve filo denetimlerinden önce (oyuncu ne alacağını görür).
  plan.needed = Math.max(1, Math.ceil(plan.cycle / Math.max(1, line.headway) - 1e-9));

  // Depo: hattın raylarına bağlı, çalışan, aynı aileden depolar; yer havuzu bileşen başına.
  const comp = rail.components(level);
  const c = comp[stateTile(best.deps[0])];
  const depots: Building[] = [];
  let capacity = 0;
  for (const b of [...world.buildings.values()].sort((a, q) => a.id - q.id)) {
    const d = depotOf(b);
    if (!d || d.family !== family) continue;
    if (!depotTiles(world, b, d).some((i) => comp[i] === c)) continue;
    if (!ctx.isActive(b.id)) continue;
    depots.push(b);
    capacity += d.capacity;
  }
  const key = poolKey(level, c);
  const used = depotUse.get(key) ?? 0;
  const freeSlots = Math.max(0, capacity - used);
  const room = Math.floor(freeSlots / veh.depotSlots);
  const stabled = Math.min(line.vehicles, room);
  plan.rail = { level, stopStates: best.deps, depots: depots.map((b) => b.id), stabled, room, singleTrackMeters: singleMeters };
  const depotName = getDepotName(family);
  if (!depots.length) {
    problems.push(`Hattın raylarına bağlı, çalışan bir ${depotName} yok.`);
    return;
  }
  if (line.vehicles <= 0) {
    problems.push("Hatta hiç araç yok: araç satın al.");
    return;
  }
  if (stabled <= 0) {
    problems.push(`Depolarda yer kalmadı: yeni bir ${depotName} kur ya da başka hatların araçlarını azalt.`);
    return;
  }
  depotUse.set(key, used + stabled * veh.depotSlots);
  const needed = plan.needed;
  const operating = Math.min(stabled, needed);
  plan.vehicles = operating;
  plan.fleet = stabled;
  plan.headway = Math.max(line.headway, plan.cycle / operating, plan.minHeadway);
  if (stabled < line.vehicles) plan.warnings.push(idleVehiclesWarning(stabled, line.vehicles));
  if (operating < needed) plan.warnings.push(`${needed} araç gerekiyor, ${operating} araç çalışıyor: sefer aralığı uzadı.`);
  if (plan.minHeadway > line.headway) plan.warnings.push(`Tek hatlı kesim yüzünden sefer aralığı en az ${plan.minHeadway} dk.`);
  const spacing = stopSpacingWarning(plan, world, veh.name);
  if (spacing) plan.warnings.push(spacing);
  plan.ok = true;
}

/**
 * Durak aralığı uyarısı: gidiş yönündeki bacaklardan, trenin sınırın `STOP_SPACING_RATIO`'suna bile
 * çıkamadığı (istasyonlar arası hızlanıp yeniden durmaya yetmeyen) olanlar. Hız gerçek profilden gelir.
 */
function stopSpacingWarning(plan: LinePlan, world: World, vehicleName: string): string | null {
  let count = 0;
  let w: { from: number; to: number; peak: number; limit: number } | null = null;
  for (let k = 0; k < plan.legs.length; k++) {
    const leg = plan.legs[k];
    if (plan.order.reversed[k] || !leg.rail) continue;
    const limit = profileLimitKmh(leg.rail.profile);
    const peak = profilePeakKmh(leg.rail.profile);
    if (limit <= 0 || peak >= STOP_SPACING_RATIO * limit) continue;
    count++;
    if (!w || peak / limit < w.peak / w.limit) w = { from: leg.from, to: leg.to, peak, limit };
  }
  if (!w) return null;
  const name = (id: number) => {
    const b = world.buildings.get(id);
    return b ? stationName(world, b) : "?";
  };
  const what = vehicleName.toLocaleLowerCase("tr");
  const where = `${name(w.from)} → ${name(w.to)}`;
  const speed = `en çok ${Math.round(w.peak)} km/sa hıza çıkabiliyor (sınır ${Math.round(w.limit)} km/sa)`;
  return count > 1
    ? `İstasyonlar yakın: ${count} bacakta ${what} hızlanamadan fren yapıyor; en yavaşı ${where}, ${speed}.`
    : `İstasyonlar yakın: ${where} arasında ${what} ${speed}.`;
}

/** Depoda yer bulamayan araçların uyarısı (arayüz, araç alımını engelleyen iletiyle yinelenmesin diye bunu tanır). */
export function idleVehiclesWarning(stabled: number, vehicles: number): string {
  return `Depoda ${stabled} araçlık yer var; ${vehicles - stabled} araç çalışamıyor.`;
}

function getDepotName(family: string): string {
  return family === "tram" ? getBuildingDef("tram_depot").name.toLocaleLowerCase("tr") : family === "metro" ? getBuildingDef("metro_depot").name.toLocaleLowerCase("tr") : getBuildingDef("rail_depot").name.toLocaleLowerCase("tr");
}

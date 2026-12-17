import { AIRCRAFT, AIRPORT, isAircraftId, runwayFits, takeoffRollM, taxiMover, virtualDestination, type AircraftDef, type AircraftId } from "../catalog/air";
import { getBuildingDef } from "../catalog/buildings";
import { stepMeters } from "../catalog/rail";
import { AIR, TRANSIT } from "../sim/balance";
import type { Building, World } from "../world/world";
import { complexOfBuilding, complexStatus, linkHeadings, runwayThreshold, taxiPath, type AirportComplex, type Runway, type Stand, type TaxiPath } from "./airports";
import type { LinePlan, PlanContext, ScheduledPlan, TransitLine } from "./lines";
import { railState, speedProfile, type RailNetwork } from "./RailNetwork";

/**
 * Uçuş hatları (Aşama 4.6). Bir uçuş hattı ya iki havalimanı arasında ya da bir havalimanından harita
 * dışındaki bir varışa (`VIRTUAL_DESTINATIONS`) çalışır. Hattın uçakları satın alınır ve ana üssün
 * (ilk havalimanı) apron park yerlerinde durur; park yerleri havalimanı başına bir havuzdur, hatlar
 * kimlik sırasıyla paylaşır.
 *
 * Süreler gerçek yollardan gelir: park yerinden pistin kalkış ucuna taksi (taksi yolu ağında yönlü en
 * kısa yol ve hız profili), hizalanma, kalkış koşusu, uçuş (uzaklık ÷ seyir hızı + tırmanış ve
 * alçalma), iniş koşusu, pistten çıkıp park yerine taksi. Pist her havalimanında tek yönde kullanılır:
 * kalkış ve iniş aynı yönde, kalkış ucu park yerlerine daha yakın olan uç.
 */

/** Uçuş hattının uçlarının adları (iletiler). */
const END_LABEL = ["Ana üs", "Varış havalimanı"] as const;

/** Hattın bir ucu: oyuncunun havalimanı. */
export interface AirEnd {
  /** Kompleks kimliği ve hattın seçtiği terminal (yolcuların gittiği yapı). */
  complex: number;
  terminal: number;
  /** Hazır bölgesel havalimanı mı (yerleşik pist ve park yerleri; taksi süresi sabit). */
  regional: boolean;
  /** Kullanılan pist ve kalkış yönü (`reverse`: pist karelerinin son ucundan kalkılır); hazır havalimanında null. */
  runway: Runway | null;
  reverse: boolean;
  /** Süre hesabındaki park yeri (hazır havalimanında −1) ve köprülü kapı mı. */
  stand: number;
  contact: boolean;
  /** Park yerinden kalkış ucuna ve inişte pistten park yerine taksi (hazır havalimanında null). */
  taxiOut: TaxiPath | null;
  taxiIn: TaxiPath | null;
  /** Taksi süreleri (dk). */
  taxiOutMinutes: number;
  taxiInMinutes: number;
  /** Uçağın bu uçtaki yer hizmeti (dk): dönüş süresi; uzak park yerinde yolcular otobüsle taşınır. */
  turnMinutes: number;
}

/** Uçuş hattının çözümüne eklenen bilgiler. */
export interface AirPlanInfo {
  aircraft: AircraftId;
  /** Uçuş uzaklığı (km, tek yön). */
  km: number;
  /** Ana üs ve karşı uç (harita dışı varışta null). */
  home: AirEnd;
  away: AirEnd | null;
  /** Harita dışı varışın kimliği (yoksa null). */
  virtual: string | null;
  /** Kalkış ya da iniş koşusu (dk) ve havada geçen süre (dk). */
  rollMinutes: number;
  airMinutes: number;
  /** Blok süreleri (park yerinden park yerine, dk): gidiş (ana üsten) ve dönüş. */
  blockOut: number;
  blockBack: number;
  /** Tarife: dönüş kalkışı ve dönüş varışı gidiş kalkışından kaç dakika sonra; bir turun tarife süresi. */
  backDepOffset: number;
  backArrOffset: number;
  /**
   * Ana üste bu hattın uçaklarına ayrılan park yerleri: uçak `j` her zaman `stands[j]`'ye döner. Modüler
   * havalimanında park yeri yapılarının kimliği, hazır havalimanında yerleşik park yerinin sırası (0'dan).
   */
  stands: number[];
  /**
   * Karşı uçta (iki havalimanı arası hatta) bu hattın uçaklarına ayrılan park yerleri (aynı biçimde);
   * dönüş uçuşuna kadar uçak bunlardan birinde bekler. Harita dışı varışta boş.
   */
  awayStands: number[];
  /** Ana üste bu hat için kalan park yeri (önceki hatların kullandığı düşülür). */
  room: number;
  /** Park yeri bulan uçak (satın alınanlardan). */
  based: number;
}

/** Bir havalimanında hatların paylaştığı park yerleri: modülerde yapı kimlikleri, hazır havalimanında sıra. */
function standPool(cx: AirportComplex): { ids: number[]; stands: Stand[] } {
  if (cx.regional) return { ids: Array.from({ length: cx.regionalStands }, (_, k) => k), stands: [] };
  const stands = orderedStands(cx);
  return { ids: stands.map((s) => s.id), stands };
}

/** Hattın bilet ücreti (₺): ücret 100 km başınadır, en az 100 km sayılır. */
export function airTicket(fare: number, km: number): number {
  return fare * Math.max(1, km / 100);
}

/** `v`'yi `step`'in katına yukarı yuvarlar. */
function ceilTo(v: number, step: number): number {
  return Math.ceil(v / step - 1e-9) * step;
}

/** Bir günde kalkan tur (gidiş + dönüş uçuşu) sayısı: ilk saatten itibaren etkin aralıkla, son saatten önce. */
export function airRotations(plan: Pick<ScheduledPlan, "headway" | "line">): number {
  const hw = plan.headway ?? plan.line.headway;
  if (!(hw > 0)) return 0;
  return Math.max(0, Math.ceil(((plan.line.lastHour - plan.line.firstHour) * 60) / hw - 1e-9));
}

/**
 * Uçuş hattının günlük gideri (₺): çalışan uçak başına günlük gider (mürettebat, bakım; sefer günü
 * `TRANSIT.referenceServiceHours` saate göre) ve uçuş başına km gideri (yakıt, harçlar).
 */
export function airDailyCost(plan: ScheduledPlan): number {
  const air = plan.air;
  if (!air) return 0;
  const a = AIRCRAFT[air.aircraft];
  const hours = plan.line.lastHour - plan.line.firstHour;
  return plan.vehicles * a.dailyCost * (hours / TRANSIT.referenceServiceHours) + 2 * airRotations(plan) * air.km * a.costPerKm;
}

/** Havada geçen süre (dk): seyir + tırmanış ve alçalma (kısa uçuşta kısalır). */
export function airborneMinutes(a: AircraftDef, km: number): number {
  const climb = a.climbDescentMinutes * Math.min(1, Math.max(AIR.minClimbShare, km / AIR.fullClimbKm));
  return (km / a.cruiseKmh) * 60 + climb;
}

/** Kalkış ya da iniş koşusu (dk): koşu mesafesi düzgün ivmeyle (ortalama hız kalkış hızının yarısı). */
export function rollMinutes(a: AircraftDef): number {
  return takeoffRollM(a) / (a.rotateKmh / 3.6 / 2) / 60;
}

/** Park yerleri, önce köprülü kapılar (kimlik sırasıyla). Hatlar uçaklarını bu sırayla yerleştirir. */
export function orderedStands(cx: AirportComplex): Stand[] {
  return [...cx.stands].sort((a, b) => Number(b.contact) - Number(a.contact) || a.id - b.id);
}

/** Pistin kalkış yönündeki kareleri (eşikten öbür uca). */
export function runwaySequence(r: Runway, reverse: boolean): number[] {
  return reverse ? [...r.tiles].reverse() : r.tiles;
}

/** Park yerinden pistin kalkış ucuna taksi. */
function taxiToThreshold(world: World, rail: RailNetwork, a: AircraftDef, stand: Stand, r: Runway, reverse: boolean): TaxiPath | null {
  return taxiPath(world, rail, taxiMover(a), stand.entry, linkHeadings(world, stand.entry), runwayThreshold(r, reverse).tile);
}

/**
 * İnişten sonra pistten park yerine: uçak eşikte teker koyar, koşu boyunca yavaşlar; koşu bitiminden
 * sonraki pist karelerinden birinde (taksi hızıyla oraya kadar sürerek) taksi yoluna çıkar ve park
 * yerine gider. Yollar koşunun bittiği kareden başlar.
 */
export function landingPath(world: World, rail: RailNetwork, a: AircraftDef, stand: Stand, r: Runway, reverse: boolean): TaxiPath | null {
  const seq = runwaySequence(r, reverse);
  const dir = runwayThreshold(r, reverse).dir;
  const step = stepMeters(dir);
  const exit = Math.min(seq.length - 1, Math.ceil(takeoffRollM(a) / step - 1e-9));
  const speed = a.taxiKmh / 3.6;
  const sources = new Map<number, number>();
  for (let k = exit; k < seq.length; k++) sources.set(railState(seq[k], dir), ((k - exit) * step) / speed);
  const targets = new Set<number>();
  for (let h = 0; h < 8; h++) targets.add(railState(stand.entry, h));
  const mover = taxiMover(a);
  let best: { cost: number; source: number; states: number[] } | null = null;
  for (const [, res] of [...rail.search(0, mover, sources, targets).entries()].sort((x, y) => x[0] - y[0])) {
    if (!best || res.cost < best.cost) best = res;
  }
  if (!best) return null;
  // Koşunun bittiği kareden çıkış karesine kadar pist boyunca.
  const source = best.source;
  const k0 = seq.findIndex((t) => railState(t, dir) === source);
  const states = [...seq.slice(exit, k0).map((t) => railState(t, dir)), ...best.states];
  return { states, profile: speedProfile(world, 0, mover, states) };
}

/**
 * Havalimanının işletme yönü: en uzun pistin, ilk park yerinden (köprülü kapılar önce) taksiyle daha
 * kısa yoldan ulaşılan ucu kalkış ucudur. Bütün hatlar aynı yönü kullanır (pist kuyruğu tektir).
 * Hiçbir uca taksi yolu yoksa null.
 */
export function operatingDirection(world: World, rail: RailNetwork, cx: AirportComplex): { runway: Runway; reverse: boolean } | null {
  const r = cx.runways[0];
  const stand = orderedStands(cx)[0];
  if (!r || !stand) return null;
  // Yön uçak türünden bağımsız olsun: taksi yolunun uzunluğuyla karşılaştırılır.
  const ref = AIRCRAFT.narrowbody;
  const fwd = taxiToThreshold(world, rail, ref, stand, r, false);
  const rev = taxiToThreshold(world, rail, ref, stand, r, true);
  if (!fwd && !rev) return null;
  if (fwd && (!rev || fwd.profile.meters <= rev.profile.meters)) return { runway: r, reverse: false };
  return { runway: r, reverse: true };
}

/** Bir ucun süreleri: taksi yolları (modüler havalimanı) ya da sabit taksi (hazır havalimanı). */
function resolveEnd(world: World, rail: RailNetwork, a: AircraftDef, cx: AirportComplex, terminal: number, stand: Stand | null, label: string, problems: string[]): AirEnd | null {
  const turn = a.turnaroundMinutes;
  if (cx.regional) {
    const t = AIRPORT.regionalTaxiMinutes;
    return { complex: cx.id, terminal, regional: true, runway: null, reverse: false, stand: -1, contact: true, taxiOut: null, taxiIn: null, taxiOutMinutes: t, taxiInMinutes: t, turnMinutes: turn };
  }
  const op = operatingDirection(world, rail, cx);
  if (!op || !stand) {
    problems.push(`${label}: park yerlerinden pistin bir ucuna taksi yolu yok.`);
    return null;
  }
  const out = taxiToThreshold(world, rail, a, stand, op.runway, op.reverse);
  if (!out) {
    problems.push(`${label}: uçağın park yerinden pistin kalkış ucuna taksi yolu yok.`);
    return null;
  }
  const back = landingPath(world, rail, a, stand, op.runway, op.reverse);
  if (!back) {
    problems.push(`${label}: inen uçak pistten çıkıp park yerine dönemiyor (pistin kalkış yönündeki ucunu taksi yoluna bağla).`);
    return null;
  }
  return {
    complex: cx.id,
    terminal,
    regional: false,
    runway: op.runway,
    reverse: op.reverse,
    stand: stand.id,
    contact: stand.contact,
    taxiOut: out,
    taxiIn: back,
    taxiOutMinutes: out.profile.total / 60,
    taxiInMinutes: back.profile.total / 60,
    turnMinutes: turn + (stand.contact ? 0 : AIRPORT.remoteStandMinutes),
  };
}

/** İletilerde ilk harfi küçültür ("Terminal çalışmıyor" → "terminal çalışmıyor"). */
function lowerFirst(s: string): string {
  return s ? s[0].toLocaleLowerCase("tr") + s.slice(1) : s;
}

/** İki yapının merkezleri arasındaki uzaklık (km). */
function centerKm(a: Building, b: Building): number {
  const dx = a.x + a.w / 2 - (b.x + b.w / 2);
  const dz = a.z + a.d / 2 - (b.z + b.d / 2);
  return Math.hypot(dx, dz) / 10;
}

/** Uzaklığın okunur hâli (km). */
function kmText(km: number): string {
  return km >= 10 ? `${Math.round(km)} km` : `${Math.round(km * 10) / 10} km`.replace(".", ",");
}

/**
 * Uçuş hattını o anki dünyada çözer (`planLine`'ın uçuş karşılığı). Uçlar çalışan bir havalimanı
 * kompleksinin terminali (ya da hazır havalimanı) olmalı, yola bağlı olmalı, en uzun pisti uçağa
 * yetmeli; uzaklık uçağın menzilinde olmalı. Uçaklar ana üste park yeri bulduğu kadar uçar.
 *
 * `standUse`: havalimanı (kompleks kimliği) başına önceki hatların kullandığı park yeri; çözüm bunu
 * günceller.
 */
export function planAirLine(line: TransitLine, ctx: PlanContext, plan: LinePlan, standUse: Map<number, number>): void {
  const { world, net } = ctx;
  const problems = plan.problems;
  const a = isAircraftId(line.aircraft) ? AIRCRAFT[line.aircraft] : null;
  if (!a) {
    problems.push("Hattın uçak türü seçilmemiş.");
    return;
  }
  const dest = line.virtual !== undefined ? virtualDestination(line.virtual) : null;
  if (line.virtual !== undefined && !dest) {
    problems.push("Hattın varış noktası artık yok.");
    return;
  }
  if (line.stops.length !== (dest ? 1 : 2)) {
    problems.push(dest ? "Harita dışındaki bir varışa giden hat tek bir havalimanından kalkar." : "Uçuş hattı iki havalimanı arasında ya da bir havalimanından harita dışındaki bir varışa kurulur.");
    return;
  }
  const airports = net.airports();
  const ends: { cx: AirportComplex; b: Building }[] = [];
  line.stops.forEach((id, k) => {
    const label = END_LABEL[k];
    const b = world.buildings.get(id);
    if (!b) {
      problems.push(`${label} artık yok.`);
      return;
    }
    const kind = getBuildingDef(b.defId).air?.kind;
    if (kind !== "terminal" && kind !== "regional") {
      problems.push(`${label} bir yolcu terminali ya da hazır havalimanı olmalı.`);
      return;
    }
    const cx = complexOfBuilding(airports, id);
    if (!cx) {
      problems.push(`${label}: terminal bir havalimanına bağlı değil (arka cephesi apron park yerine ya da taksi yoluna değmeli).`);
      return;
    }
    for (const p of complexStatus(world, cx, ctx.isActive).problems) problems.push(`${label}: ${lowerFirst(p)}`);
    if (!net.access(b)) problems.push(`${label} yola bağlı değil: yolcular terminale ulaşamaz.`);
    if (!runwayFits(a, cx.longestRunwayM)) {
      problems.push(`${label}: ${a.name.toLocaleLowerCase("tr")} için en az ${a.minRunwayM.toLocaleString("tr-TR")} m pist gerekir (en uzun pist ${Math.round(cx.longestRunwayM).toLocaleString("tr-TR")} m).`);
    }
    ends.push({ cx, b });
  });
  if (problems.length) return;
  if (ends.length === 2 && ends[0].cx.id === ends[1].cx.id) {
    problems.push("İki uç aynı havalimanında: uçuş başka bir havalimanına ya da harita dışındaki bir varışa olmalı.");
    return;
  }
  const km = dest ? dest.km : centerKm(ends[0].b, ends[1].b);
  if (!dest && km < AIRPORT.minRouteKm) {
    problems.push(`İki havalimanı çok yakın (${kmText(km)}): uçuş için en az ${AIRPORT.minRouteKm} km gerekir.`);
    return;
  }
  if (km > a.rangeKm) {
    problems.push(`${dest ? dest.name : "Varış havalimanı"} ${a.name.toLocaleLowerCase("tr")} menzilinin dışında (${kmText(km)}; menzil ${a.rangeKm.toLocaleString("tr-TR")} km).`);
    return;
  }

  // Park yerleri havalimanı başına bir havuzdur: hatlar kimlik sırasıyla alır (köprülü kapılar önce). Ana
  // üste hattın uçakları, karşı uçta dönüşü bekleyen uçakları için yer ayrılır.
  const home = ends[0].cx;
  const pool = standPool(home);
  const used = standUse.get(home.id) ?? 0;
  const room = Math.max(0, pool.ids.length - used);
  const based = Math.min(line.vehicles, room);
  // Süre hesabındaki park yeri: hattın ilk park yeri (yer yoksa havuzun ilki).
  const homeStand = pool.stands.length ? pool.stands[Math.min(used, pool.stands.length - 1)] : null;
  const awayCx = ends[1]?.cx ?? null;
  const awayPool = awayCx ? standPool(awayCx) : null;
  const awayUsed = awayCx ? (standUse.get(awayCx.id) ?? 0) : 0;
  const awayRoom = awayPool ? Math.max(0, awayPool.ids.length - awayUsed) : 0;
  const awayStand = awayPool?.stands.length ? awayPool.stands[Math.min(awayUsed, awayPool.stands.length - 1)] : null;
  const rail = net.rail;
  const homeEnd = resolveEnd(world, rail, a, home, ends[0].b.id, homeStand, END_LABEL[0], problems);
  const awayEnd = awayCx ? resolveEnd(world, rail, a, awayCx, ends[1].b.id, awayStand, END_LABEL[1], problems) : null;
  if (!homeEnd || (awayCx && !awayEnd)) return;

  const roll = rollMinutes(a);
  const airMin = airborneMinutes(a, km);
  const virtualTaxi = AIRPORT.virtualTaxiMinutes / 2;
  const flying = AIR.lineUpMinutes + roll + airMin + roll;
  const blockOut = homeEnd.taxiOutMinutes + flying + (awayEnd ? awayEnd.taxiInMinutes : virtualTaxi);
  const blockBack = (awayEnd ? awayEnd.taxiOutMinutes : virtualTaxi) + flying + homeEnd.taxiInMinutes;
  const turnAway = awayEnd ? awayEnd.turnMinutes : a.turnaroundMinutes;
  // Tarife tam dakikalarla: dönüş kalkışı tarife adımına yuvarlanır, varışlar yukarı yuvarlanır.
  const step = AIR.scheduleStep;
  const backDepOffset = ceilTo(blockOut + turnAway, step);
  const backArrOffset = backDepOffset + Math.ceil(blockBack - 1e-9);
  const cycle = ceilTo(backArrOffset + homeEnd.turnMinutes, step);

  plan.cycle = cycle;
  plan.meters = 2 * km * 1000;
  plan.needed = Math.max(1, Math.ceil(cycle / Math.max(1, line.headway) - 1e-9));
  plan.air = {
    aircraft: a.id,
    km,
    home: homeEnd,
    away: awayEnd,
    virtual: dest ? dest.id : null,
    rollMinutes: roll,
    airMinutes: airMin,
    blockOut,
    blockBack,
    backDepOffset,
    backArrOffset,
    stands: pool.ids.slice(used, used + based),
    awayStands: [],
    room,
    based,
  };
  if (line.vehicles <= 0) {
    problems.push("Hatta hiç uçak yok: uçak satın al.");
    return;
  }
  if (based <= 0) {
    problems.push("Ana üsteki apronda yer kalmadı: park yeri ekle ya da başka hatların uçaklarını azalt.");
    return;
  }
  if (awayCx && awayRoom <= 0) {
    problems.push("Varış havalimanının apronunda bu hattın uçaklarına yer kalmadı: orada park yeri ekle ya da oraya uçan hatları azalt.");
    return;
  }
  standUse.set(home.id, used + based);
  const operating = Math.min(based, plan.needed);
  plan.vehicles = operating;
  plan.fleet = based;
  plan.headway = Math.max(line.headway, ceilTo(cycle / operating, step));
  if (awayCx && awayPool) {
    // Karşı uçta aynı anda bekleyen uçak: tarifedeki iniş ile dönüş kalkışı arası ÷ sefer aralığı.
    const occupy = backDepOffset - Math.ceil(blockOut - 1e-9);
    const want = Math.min(operating, Math.max(1, Math.ceil(occupy / plan.headway - 1e-9)));
    const got = Math.min(want, awayRoom);
    plan.air.awayStands = awayPool.ids.slice(awayUsed, awayUsed + got);
    standUse.set(awayCx.id, awayUsed + got);
    if (got < want) plan.warnings.push(`Varış havalimanında ${want} park yeri gerekiyor, ${got} ayrılabildi: uçaklar kapı bekleyebilir.`);
  }
  if (based < line.vehicles) plan.warnings.push(idleAircraftWarning(based, line.vehicles));
  if (operating < plan.needed) plan.warnings.push(`${plan.needed} uçak gerekiyor, ${operating} uçak uçuyor: sefer aralığı uzadı.`);
  plan.ok = true;
}

/** Park yeri bulamayan uçakların uyarısı. */
export function idleAircraftWarning(based: number, vehicles: number): string {
  return `Apronda ${based} uçaklık yer var; ${vehicles - based} uçak yerde bekliyor.`;
}

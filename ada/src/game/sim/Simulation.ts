import { BRIDGE_TYPES, bridgeTypeOf, roadTypeDef } from "../catalog/transport";
import { trackTypeDef } from "../catalog/rail";
import type { Timings } from "../core/timings";
import type { Economy } from "../economy/economy";
import { trackTileUpkeep } from "../rules/rail";
import { TransportNetwork } from "../transport/TransportNetwork";
import type { Building, World } from "../world/world";
import { AirSystem } from "./AirSystem";
import { ECONOMY, TIME } from "./balance";
import { dateParts, dayIndex, minutesToMonthEnd, monthIndex } from "./calendar";
import { CitizenSystem, seniorsOf } from "./CitizenSystem";
import { CityState } from "./CityState";
import { EconomySystem, emptyTrackUpkeep, type NetworkTiles } from "./EconomySystem";
import { ElectricitySystem } from "./ElectricitySystem";
import { EmploymentSystem } from "./EmploymentSystem";
import type { SimEmit } from "./events";
import { attractionOf, cityContext, HappinessSystem, type Attraction } from "./HappinessSystem";
import type { NetworkKind } from "./networks";
import { PopulationSystem } from "./PopulationSystem";
import { ServiceCoverageSystem } from "./ServiceCoverageSystem";
import { TrafficSystem } from "./TrafficSystem";
import { TransitSystem } from "./TransitSystem";
import { emptyNetworkTotals } from "./NetworkSystem";
import { accountExpense, type CityTotals, type DaySample, type EducationLevel, type HouseholdKind, type MonthAccount, type NetworkTotals, type WaterTotals } from "./state";
import { TimeSystem, type Speed } from "./TimeSystem";
import { WaterSystem } from "./WaterSystem";

/**
 * Şehir simülasyonunun yöneticisi. Zamanı sabit adımlarla ilerletir ve sistemleri belirli
 * bir sırayla çalıştırır:
 *
 * - Her adım (10 oyun dakikası) yalnızca saati ilerletir.
 * - Her oyun saatinde: su deposu akışı → elektrik/su dağıtımı → hizmet kapsamı → istihdam →
 *   mutluluk (ve memnuniyetsiz hanelerin ayrılması) → göç → gelir/gider birikimi → özet.
 * - Gün dönümünde: günlük örnek → (ay bittiyse) ay sonu hesabı, MonthEnded → MonthStarted → DayChanged.
 *
 * Bir yapı kurulunca, yıkılınca ya da hat/boru değişince elektrik, su ve kapsam hemen
 * yeniden hesaplanır (oyun duraklatılmış olsa bile); ama zaman geçmediği sürece kimse
 * taşınmaz, para işlemez.
 */
export class Simulation {
  readonly time = new TimeSystem();
  readonly city: CityState;
  readonly power = new ElectricitySystem();
  readonly water = new WaterSystem();
  /** Yol ağı: grafik, girişler, rota ağaçları (yalnızca yol/köprü değişince yeniden kurulur). */
  readonly transport: TransportNetwork;
  readonly services: ServiceCoverageSystem;
  /** Otobüs ve feribot hatları. */
  readonly transit: TransitSystem;
  /** Uçuşlar: tarife, pist kuyruğu, seferlerin yolcuları ve gün sonu hesabı. */
  readonly air: AirSystem;
  /** Yolculuklar, trafik ataması, tıkanıklık. */
  readonly traffic: TrafficSystem;
  readonly citizens: CitizenSystem;
  readonly population: PopulationSystem;
  readonly employment: EmploymentSystem;
  readonly happiness: HappinessSystem;
  readonly finance: EconomySystem;
  totals: CityTotals;
  attraction: Attraction = { value: 0, happiness: 0, jobs: 0, tax: 0 };
  /** Özet her yeniden hesaplandığında artar (arayüz bu sayaca bakar). */
  version = 0;
  /** Çalışan üreticiler ve su depoları. */
  readonly working = new Set<number>();
  private timingsRef: Timings | null = null;

  private powerTotals: NetworkTotals = emptyNetworkTotals();
  private waterTotals: WaterTotals = { ...emptyNetworkTotals(), stored: 0, storageCapacity: 0 };
  private dirty = true;
  private quiet = true;
  private readonly prev = new Map<number, { powered: boolean; watered: boolean; active: boolean }>();

  constructor(
    readonly world: World,
    private readonly economy: Economy,
    seed: number,
    private readonly emit: SimEmit,
  ) {
    this.city = new CityState(world, seed);
    this.transport = new TransportNetwork(world);
    this.services = new ServiceCoverageSystem(this.city, this.transport);
    this.citizens = new CitizenSystem(this.city);
    this.population = new PopulationSystem(this.city, this.citizens);
    this.employment = new EmploymentSystem(this.city, this.transport);
    this.transit = new TransitSystem(this.city, this.transport);
    this.employment.transit = this.transit;
    this.traffic = new TrafficSystem(this.city, this.transport, this.transit, this.services);
    this.air = new AirSystem(this.city, this.transport, this.transit);
    this.traffic.air = this.air;
    this.happiness = new HappinessSystem(this.city);
    this.finance = new EconomySystem(this.city);
    this.finance.transitDaily = () => {
      const d = this.transit.daily();
      d.airportFees += this.air.dailyFees();
      return d;
    };
    this.totals = this.computeTotals();
    economy.clock = () => this.time.minutes;
  }

  /** İsteğe bağlı süre ölçümü (yalnızca ölçüm koşuları; sonucu etkilemez). */
  get timings(): Timings | null {
    return this.timingsRef;
  }

  set timings(t: Timings | null) {
    this.timingsRef = t;
    this.traffic.timings = t;
    this.transport.timings = t;
  }

  // ───────────── Zaman ─────────────

  get speed(): Speed {
    return this.time.speed;
  }

  setSpeed(speed: Speed): void {
    if (speed === this.time.speed) return;
    this.time.setSpeed(speed);
    this.emit("speedChanged", speed);
  }

  /** Gerçek kare süresine göre ilerler. İşlenen adım sayısını döndürür. */
  frame(realSeconds: number): number {
    if (this.dirty) this.refresh();
    const steps = this.time.consume(realSeconds);
    for (let i = 0; i < steps; i++) this.step();
    return steps;
  }

  /** Belirli sayıda adımı hemen işler (testler ve test kancası için). */
  advanceSteps(steps: number): void {
    if (this.dirty) this.refresh();
    for (let i = 0; i < steps; i++) this.step();
  }

  advanceHours(hours: number): void {
    this.advanceSteps(Math.round((hours * 60) / TIME.stepMinutes));
  }

  advanceDays(days: number): void {
    this.advanceHours(days * 24);
  }

  /** Bir sonraki ayın başına kadar ilerler (ay sonu hesabı dahil). */
  advanceToNextMonth(): void {
    this.advanceSteps(Math.ceil(minutesToMonthEnd(this.time.minutes) / TIME.stepMinutes));
  }

  private step(): void {
    const before = this.time.minutes;
    const after = before + TIME.stepMinutes;
    this.time.minutes = after;
    if (Math.floor(after / 60) !== Math.floor(before / 60)) this.hourTick(after);
    if (dayIndex(after) !== dayIndex(before)) this.dayTick(before, after);
  }

  private hourTick(minutes: number): void {
    const T = this.timings;
    if (this.dirty) this.refresh();
    const city = this.city;
    // Biten saat hangi aya aitse birikim o aya yazılır.
    const last = dateParts(minutes - TIME.stepMinutes);

    // 1. Su deposu akışı (geçen saatin dağıtımına göre), sonra yeni dağıtım.
    T?.start("saat: su ve elektrik");
    const net = (b: Building) => this.water.netOf(this.world, b);
    this.water.flowHour(city, this.storageList(), net, this.working);
    this.solveUtilities();
    T?.stop();

    // 2. Hizmet kapsamı ve istihdam (eşleştirme yalnızca bir şey değiştiyse yapılır).
    T?.start("saat: hizmet kapsamı");
    this.services.update();
    T?.stop();
    T?.start("saat: iş eşleştirmesi");
    const jobs = this.employment.update(() => this.sortedHouseholds());
    T?.stop();
    if (jobs.released > 0) this.emit("accessLost", { workers: jobs.released });
    if (jobs.released > 0 || jobs.hired > 0) this.traffic.markDirty();
    let emp = this.employment.totals();

    // 3. Mutluluk ve memnuniyetsiz hanelerin ayrılması.
    T?.start("saat: mutluluk");
    this.happiness.setContext(cityContext(city, emp, this.economy.money, this.economy.unlimited));
    const before = this.happiness.city;
    const { leaving } = this.happiness.update(1);
    T?.stop();
    if (leaving.length) {
      const gone = this.population.depart(leaving);
      this.employment.markChanged();
      this.traffic.markDirty();
      this.recordDepartures(gone.people);
      this.emit("citizenDeparted", { people: gone.people, households: gone.households, reason: "unhappy" });
      emp = this.employment.totals();
    }

    // 4. Göç.
    T?.start("saat: göç");
    const housing = this.population.totals();
    this.attraction = attractionOf(city, this.happiness.city, emp, housing.vacantReady);
    const arrived = this.population.arrivals(
      this.attraction.value,
      1,
      minutes,
      (home) => city.sims.get(home.id)?.access?.service.university ?? 0,
      (h) => {
        this.employment.assign([h]);
        h.happiness = this.happiness.targetOf(h);
      },
    );
    if (arrived.households > 0) {
      this.traffic.markDirty();
      this.recordArrivals(arrived.people);
      this.emit("citizenArrived", arrived);
    }

    T?.stop();
    // 5. Gelir ve gider birikimi.
    T?.start("saat: gelir-gider birikimi");
    this.finance.accrue(1, last.year, last.month);
    T?.stop();

    // 6. Trafik (gösterilen atama gerekiyorsa yenilenir) ve özet.
    T?.start("saat: trafik");
    this.traffic.hourly(Math.floor(minutes / 60) % 24, minutes);
    T?.stop();
    T?.start("saat: özet");
    if (leaving.length || arrived.households) this.happiness.update(0);
    this.publish();
    T?.stop();
    this.emit("hour", minutes);
    const now = this.happiness.city;
    if (roundOrNull(now) !== roundOrNull(before)) this.emit("happinessChanged", { value: now, previous: before });
  }

  /**
   * Gün dönümü (saatlik işlerden sonra çalışır). Sıra: önce ay sonu hesabı, sonra günlük
   * örnek (kasa hesaptan sonraki değeriyle), en sonda özet yeniden yayımlanır; böylece rapor
   * ve grafikler bir sonraki saati beklemeden, oyun duraklatılsa bile arayüze yansır.
   */
  private dayTick(before: number, after: number): void {
    const city = this.city;
    // Biten günün yolculukları: hat gelir/gideri biten günün ayına yazılır, tıkanıklık çarpanları güncellenir.
    const T = this.timings;
    const dayStart = after - 24 * 60;
    const end = this.traffic.endOfDay(dayStart);
    T?.start("gün sonu: hat ve sefer hesabı");
    this.finance.accrueDaily(this.transit.settleDay(end.assignment.plans, end.assignment.loads));
    // Uçuşlar: hatların son gün kaydı (`transit.settleDay` kayıtları sıfırladıktan sonra yazılır).
    this.finance.accrueDaily(this.air.settleDay(end.assignment.air));
    T?.stop();
    this.employment.markChanged();
    if (end.routingChanged) {
      this.transit.invalidateRouting();
      this.traffic.markDirty();
    }
    this.emit("trafficDay", end.day);
    if (this.transit.crowdedToday.length) this.emit("stationsCrowded", { ids: [...this.transit.crowdedToday] });
    T?.start("gün sonu: ay sonu ekonomi");
    if (monthIndex(after) !== monthIndex(before)) {
      const ended = dateParts(before);
      const t = this.totals;
      const report = this.finance.settle(this.economy, ended.year, ended.month, {
        population: t.population,
        happiness: t.happiness,
        employed: t.employed,
        workforce: t.workforce,
      });
      this.emit("monthEnded", { report });
      if (report.income !== 0 || report.expense !== 0) {
        this.emit("budgetChanged", { money: this.economy.money, delta: report.net, label: "Ay sonu hesabı" });
      }
      this.checkBudget(after);
      const started = dateParts(after);
      this.emit("monthStarted", { year: started.year, month: started.month });
    }
    T?.stop();
    T?.start("gün sonu: istatistik geçmişi ve özet");
    this.pushSample(after);
    city.arrivalsByDay.push(0);
    city.departuresByDay.push(0);
    if (city.arrivalsByDay.length > 30) city.arrivalsByDay.shift();
    if (city.departuresByDay.length > 30) city.departuresByDay.shift();
    this.publish();
    T?.stop();
    this.emit("dayChanged", { minutes: after, date: dateParts(after) });
  }

  private checkBudget(minutes: number): void {
    if (this.economy.unlimited) return;
    const monthlyExpense = accountExpense(this.finance.rates());
    const money = this.economy.money;
    const debt = money < 0;
    const low = monthlyExpense > 0 && money < monthlyExpense * ECONOMY.lowBudgetMonths;
    const mi = monthIndex(minutes);
    if ((debt || low) && this.city.lastBudgetWarningMonth !== mi) {
      this.city.lastBudgetWarningMonth = mi;
      this.emit("budgetWarning", { money, monthlyExpense, debt });
    }
  }

  private recordArrivals(people: number): void {
    const a = this.city.arrivalsByDay;
    a[a.length - 1] += people;
  }

  private recordDepartures(people: number): void {
    const d = this.city.departuresByDay;
    d[d.length - 1] += people;
  }

  private pushSample(t: number): void {
    const x = this.totals;
    const city = this.city;
    const s: DaySample = {
      t,
      population: x.population,
      capacity: x.capacity,
      households: x.households,
      happiness: x.happiness,
      workforce: x.workforce,
      employed: x.employed,
      jobs: x.jobs,
      money: this.economy.money,
      powerCapacity: x.power.capacity,
      powerUse: x.power.use,
      powerDemand: x.power.demand,
      waterCapacity: x.water.capacity,
      waterUse: x.water.use,
      waterDemand: x.water.demand,
      stored: x.water.stored,
      arrivals: city.arrivalsByDay[city.arrivalsByDay.length - 1] ?? 0,
      departures: city.departuresByDay[city.departuresByDay.length - 1] ?? 0,
    };
    city.samples.push(s);
    if (city.samples.length > ECONOMY.dailySamples) city.samples.splice(0, city.samples.length - ECONOMY.dailySamples);
  }

  // ───────────── Dünya değişiklikleri ─────────────

  /** Yapı kuruldu. */
  onBuildingAdded(): void {
    this.transport.onBuildingsChanged();
    this.employment.markChanged();
    this.transit.invalidate(true);
    this.traffic.markDirty(true);
    this.invalidateAll();
  }

  /**
   * Yapı yıkıldı (dünyadan çıkarıldıktan sonra çağrılır). Sakinler aynı adadaki boş
   * konutlara taşınır, yer yoksa şehirden ayrılır; çalışanlar işsiz kalır.
   */
  onBuildingRemoved(b: Building): { moved: number; departed: number } {
    const city = this.city;
    city.invalidateIndex();
    const residents = city.householdsIn(b.id);
    let moved = 0;
    let departedPeople = 0;
    if (residents.length) {
      const people = residents.reduce((n, h) => n + h.size, 0);
      const region = this.world.region[this.world.idx(b.x, b.z)];
      const { departed } = this.population.relocate(residents, region, b.id);
      departedPeople = departed.people;
      moved = people - departed.people;
      if (departed.households) {
        this.recordDepartures(departed.people);
        this.emit("citizenDeparted", { people: departed.people, households: departed.households, reason: "demolished" });
      }
    }
    this.employment.release(b.id);
    this.employment.markReach();
    city.dropSim(b.id);
    this.prev.delete(b.id);
    this.transport.onBuildingsChanged(b.id);
    const lines = this.transit.onBuildingRemoved(b.id);
    this.transit.invalidate(true);
    this.traffic.markDirty(true);
    if (lines.length) this.emit("linesChanged", { ids: lines, reason: "stopRemoved" });
    this.invalidateAll();
    return { moved, departed: departedPeople };
  }

  /** Yapı yükseltildi: kapasiteler değişmiş olabilir. */
  onBuildingChanged(b: Building): void {
    this.city.invalidateIndex();
    const { departed } = this.population.enforceCapacity(b);
    if (departed.households) {
      this.recordDepartures(departed.people);
      this.emit("citizenDeparted", { people: departed.people, households: departed.households, reason: "capacity" });
    }
    this.employment.enforceCapacity(b);
    this.traffic.markDirty(true);
    this.invalidateAll();
  }

  onNetworkChanged(kind: NetworkKind): void {
    if (kind === "power") this.power.invalidate();
    else this.water.invalidate();
    this.dirty = true;
  }

  /** Ağaç ya da zemin değişti (çevre). */
  onSurroundingsChanged(): void {
    this.services.invalidateSurroundings();
    // Zemin değişince deniz yolu (feribot) değişebilir.
    this.transit.invalidate(true);
    this.employment.markReach();
    this.traffic.markDirty(true);
    this.dirty = true;
  }

  /**
   * Yol ya da köprü değişti: yol grafiği, girişler ve rotalar yeniden kurulur; hizmet erişimi
   * yeniden hesaplanır, bağlantısı kopan işler bir sonraki saatte bırakılır.
   */
  onRoadsChanged(): void {
    this.transport.onRoadsChanged();
    this.services.invalidateReach();
    this.employment.markReach();
    this.transit.invalidate(true);
    this.traffic.markDirty(true);
    this.dirty = true;
  }

  /**
   * Ray ya da tünel değişti: ray ağı ve raylı hatlar yeniden çözülür (yollar etkilenmez; yol üstü
   * geçitler yolu kesmez). Ray ağaç kestiyse çevre de yeniden hesaplanır.
   */
  onTracksChanged(treesCleared = false): void {
    this.transport.rail.invalidate();
    this.transit.invalidate();
    if (treesCleared) this.services.invalidateSurroundings();
    this.employment.markReach();
    this.traffic.markDirty(true);
    this.dirty = true;
  }

  /** Hat ya da bilet ücreti değişti: yolculuklar ve işe erişim yeniden hesaplanır. */
  onLinesChanged(): void {
    this.transit.invalidate();
    this.employment.markReach();
    this.traffic.markDirty(true);
    this.dirty = true;
  }

  private invalidateAll(): void {
    this.city.invalidateIndex();
    this.power.invalidate();
    this.water.invalidate();
    this.services.invalidateSurroundings();
    this.services.invalidateReach();
    this.dirty = true;
  }

  /** Bekleyen değişiklik varsa türetilmiş durumu hemen yeniden hesaplar. */
  ensureFresh(): void {
    if (this.dirty) this.refresh();
  }

  /**
   * Zaman geçmeden türetilmiş durumu yeniden hesaplar: şebekeler, çalışan yapılar, kapsam,
   * mutluluk özeti ve göç çekiciliği. Kimse taşınmaz, para işlemez.
   */
  refresh(): void {
    this.dirty = false;
    this.finance.tiles = this.countTiles();
    this.solveUtilities();
    this.services.update();
    const emp = this.employment.totals();
    this.happiness.setContext(cityContext(this.city, emp, this.economy.money, this.economy.unlimited));
    this.happiness.update(0);
    this.attraction = attractionOf(this.city, this.happiness.city, emp, this.population.totals().vacantReady);
    this.publish();
    this.quiet = false;
  }

  private publish(): void {
    this.totals = this.computeTotals();
    this.version++;
    this.emit("simUpdated", this.version);
  }

  private countTiles(): NetworkTiles {
    const w = this.world;
    let road = 0;
    let power = 0;
    let pipes = 0;
    let roadUpkeep = 0;
    let bridgeUpkeep = 0;
    const trackUpkeep = emptyTrackUpkeep();
    for (let i = 0; i < w.road.length; i++) {
      if (w.road[i]) {
        road++;
        roadUpkeep += roadTypeDef(w.road[i]).upkeepPerTile;
        const bt = bridgeTypeOf(w.bridge[i]);
        if (bt) bridgeUpkeep += BRIDGE_TYPES[bt].upkeepPerTile;
      }
      if (w.power[i]) power++;
      if (w.pipes[i]) pipes++;
      const surface = w.track[i] ? trackTypeDef(w.track[i]) : null;
      if (surface) trackUpkeep[surface.family] += trackTileUpkeep(w, 0, i);
      const under = w.tunnel[i] ? trackTypeDef(w.tunnel[i]) : null;
      if (under) trackUpkeep[under.family] += trackTileUpkeep(w, 1, i);
    }
    return { road, power, pipes, roadUpkeep, bridgeUpkeep, trackUpkeep };
  }

  private sortedHouseholds() {
    return this.city.householdsById();
  }

  private storageList(): Building[] {
    return this.city.index().all.filter((b) => this.city.profileOf(b).waterStorage > 0);
  }

  // ───────────── Elektrik ve su ─────────────

  /**
   * Elektrik ve su birbirine bağlıdır (santral su, arıtma elektrik ister). İyimser bir
   * başlangıçla (bütün tesisler çalışıyor) iki şebeke sırayla dağıtılır; ihtiyacı
   * karşılanmayan tesis durdurulur ve dağıtım, değişiklik kalmayana kadar yinelenir.
   * Tesisler yalnızca durabildiği için yineleme her zaman biter.
   */
  solveUtilities(): void {
    const city = this.city;
    const world = this.world;
    const all = city.index().all;
    const pNet = (b: Building) => this.power.netOf(world, b);
    const wNet = (b: Building) => this.water.netOf(world, b);
    const working = this.working;
    working.clear();
    const sources: Building[] = [];
    for (const b of all) {
      const p = city.profileOf(b);
      if (p.electricityProduction > 0 || p.waterProduction > 0 || p.waterStorage > 0) {
        working.add(b.id);
        sources.push(b);
      }
    }
    const pConsumers = this.power.consumers(city, all, pNet);
    const wConsumers = this.water.consumers(city, all, wNet);
    this.power.markSources(city, all, pNet);
    this.water.markSources(city, all, wNet);
    const storage = sources.filter((b) => city.profileOf(b).waterStorage > 0);
    for (let iter = 0; iter <= sources.length; iter++) {
      const pAlloc = this.power.run(pConsumers, this.power.producers(city, sources, pNet, working));
      const wAlloc = this.water.run(wConsumers, this.water.producers(city, sources, wNet, working), this.water.storageSupply(city, storage, wNet, working));
      let changed = false;
      for (const b of sources) {
        if (!working.has(b.id)) continue;
        const req = city.profileOf(b).operationalRequirements;
        if ((req.power && !pAlloc.served.has(b.id)) || (req.water && !wAlloc.served.has(b.id))) {
          working.delete(b.id);
          changed = true;
        }
      }
      if (!changed) break;
    }
    const pAlloc = this.power.allocation!;
    const wAlloc = this.water.allocation!;
    const connected: number[] = [];
    const outage: number[] = [];
    const wConnected: number[] = [];
    const shortage: number[] = [];
    const activated: number[] = [];
    const disabled: number[] = [];
    let stopFlip = false;
    for (const b of all) {
      const p = city.profileOf(b);
      const s = city.sim(b.id);
      s.powerNet = pNet(b);
      s.waterNet = wNet(b);
      s.powered = !p.operationalRequirements.power || pAlloc.served.has(b.id);
      s.watered = !p.operationalRequirements.water || wAlloc.served.has(b.id);
      s.active = s.powered && s.watered;
      s.producing = working.has(b.id);
      s.output = p.electricityProduction > 0 ? (pAlloc.output.get(b.id) ?? 0) : p.waterProduction > 0 ? (wAlloc.output.get(b.id) ?? 0) : 0;
      const before = this.prev.get(b.id);
      if (!this.quiet) {
        if (p.operationalRequirements.power) {
          if (s.powered && before && !before.powered) connected.push(b.id);
          if (!s.powered && (!before || before.powered) && this.power.sourceNets.has(s.powerNet)) outage.push(b.id);
        }
        if (p.operationalRequirements.water) {
          if (s.watered && before && !before.watered) wConnected.push(b.id);
          if (!s.watered && (!before || before.watered) && this.water.sourceNets.has(s.waterNet)) shortage.push(b.id);
        }
        if (before && before.active !== s.active) (s.active ? activated : disabled).push(b.id);
      }
      if (s.active && !before?.active && p.jobsCapacity > 0) this.employment.markChanged();
      // İlk çözümde (yeni yapı ya da kayıt yüklendikten sonra) önceki durum yoktur: o ana kadar
      // "çalışmıyor" sayılan yapı çalışıyorsa bu da bir değişikliktir (ör. hat planları yenilenir).
      if (before ? before.active !== s.active : s.active) {
        this.traffic.markDirty(true);
        if (p.stopRadius > 0 || p.railFacility) stopFlip = true;
      }
      this.prev.set(b.id, { powered: s.powered, watered: s.watered, active: s.active });
    }
    if (stopFlip) {
      this.transit.invalidate();
      this.employment.markReach();
    }
    if (connected.length) this.emit("electricityConnected", { ids: connected });
    if (outage.length) this.emit("electricityOutage", { ids: outage });
    if (wConnected.length) this.emit("waterConnected", { ids: wConnected });
    if (shortage.length) this.emit("waterShortage", { ids: shortage });
    if (activated.length) this.emit("buildingActivated", { ids: activated });
    if (disabled.length) this.emit("buildingDisabled", { ids: disabled });
    this.powerTotals = this.power.summarize(city, all, pNet, working);
    this.waterTotals = this.water.summarizeWater(city, all, wNet, working);
  }

  // ───────────── Özet ─────────────

  private computeTotals(): CityTotals {
    const city = this.city;
    const housing = this.population.totals();
    const emp = this.employment.totals();
    const kinds: Record<HouseholdKind, number> = { 0: 0, 1: 0, 2: 0, 3: 0 };
    const education: Record<EducationLevel, number> = { 0: 0, 1: 0, 2: 0 };
    const ageGroups = { kids: 0, teens: 0, students: 0, adults: 0, seniors: 0 };
    for (const h of city.households.values()) {
      kinds[h.kind] += h.size;
      education[h.education] += h.size - h.kids - h.teens;
      ageGroups.kids += h.kids;
      ageGroups.teens += h.teens;
      ageGroups.students += h.students;
      ageGroups.adults += h.workers;
      ageGroups.seniors += seniorsOf(h);
    }
    let inactive = 0;
    for (const b of city.index().all) if (city.sims.get(b.id)?.active === false) inactive++;
    const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
    return {
      population: housing.population,
      households: housing.households,
      capacity: housing.capacity,
      vacant: housing.vacant,
      emptyHomes: housing.emptyHomes,
      homes: housing.homes,
      settled: housing.settled,
      occupancy: housing.occupancy,
      arrivalsToday: city.arrivalsByDay[city.arrivalsByDay.length - 1] ?? 0,
      departuresToday: city.departuresByDay[city.departuresByDay.length - 1] ?? 0,
      arrivals30: sum(city.arrivalsByDay),
      departures30: sum(city.departuresByDay),
      workforce: emp.workforce,
      employed: emp.employed,
      unemployed: emp.unemployed,
      unemploymentRate: emp.unemploymentRate,
      jobs: emp.jobs,
      jobsFilled: emp.jobsFilled,
      openJobs: emp.openJobs,
      understaffed: emp.understaffed,
      unreachable: emp.unreachable,
      happiness: this.happiness.city,
      happinessTarget: this.happiness.target,
      attraction: this.attraction.value,
      attractionParts: { happiness: this.attraction.happiness, jobs: this.attraction.jobs, tax: this.attraction.tax },
      factors: this.happiness.factors,
      power: this.powerTotals,
      water: this.waterTotals,
      services: this.services.totals,
      kinds,
      education,
      ageGroups,
      inactive,
    };
  }

  /** Bu ayın birikimi ve ay sonu tahmini. */
  monthEstimate(): { soFar: MonthAccount; projected: MonthAccount; rates: MonthAccount } {
    const p = dateParts(this.time.minutes);
    return this.finance.estimate(p.year, p.month, minutesToMonthEnd(this.time.minutes));
  }

  setTaxes(t: { residential?: number; commercial?: number }): void {
    const clamp = (v: number) => Math.max(ECONOMY.taxMin, Math.min(ECONOMY.taxMax, Math.round(v * 100) / 100));
    if (t.residential !== undefined && Number.isFinite(t.residential)) this.city.taxes.residential = clamp(t.residential);
    if (t.commercial !== undefined && Number.isFinite(t.commercial)) this.city.taxes.commercial = clamp(t.commercial);
    this.dirty = true;
  }

  /** Kayıttan yüklendikten sonra: türetilmiş sayaçlar ve kapasite sınırları. */
  afterLoad(): void {
    const city = this.city;
    city.invalidateIndex();
    // Var olmayan konutlardaki haneler kaldırılır; kapasite aşılmışsa fazlası taşınır.
    for (const h of [...city.households.values()]) {
      const home = this.world.buildings.get(h.home);
      if (!home || city.profileOf(home).residentialCapacity <= 0) city.households.delete(h.id);
    }
    this.employment.sanitize();
    this.transit.sanitize();
    city.rebuildCounters();
    for (const home of city.index().homes) this.population.enforceCapacity(home);
    for (const b of city.index().workplaces) this.employment.enforceCapacity(b);
    this.quiet = true;
    this.traffic.markDirty(true);
    this.invalidateAll();
  }
}

function roundOrNull(v: number | null): number | null {
  return v === null ? null : Math.round(v);
}

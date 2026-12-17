import { VIRTUAL_DESTINATIONS, virtualDestination } from "../catalog/air";
import { AIR, TRANSIT } from "./balance";

/**
 * Uçuş talebi (Aşama 4.6): durumun saf işlevi, trafik atamasının içinden çağrılır. Talep yalnızca nüfus
 * modelinden gelir; uydurma yolcu yoktur.
 *
 * 1. Her kaynak yapı (konut, otel, ofis/ticaret iş yeri) günde `gen` kişilik uçuş üretir (tek yön kalkış;
 *    herkes döner, dönüşü aynı hattın karşı yönündeki seferdedir).
 * 2. Bu kişiler varışlara ağırlıklarıyla dağılır: harita dışı varışların katalogdaki ağırlıkları ve
 *    haritadaki havalimanlarının çevresindeki nüfus (`AIR.peoplePerWeight` kişi başına 1). Kaynağın kendi
 *    (en yakın) havalimanı varış sayılmaz.
 * 3. Bir varışa hizmet eden en yakın havalimanı kullanılır; kara yolculuğu süresi talebi azaltır
 *    (e^(−β t), en çok `AIR.accessMaxMinutes`). Bilet ücreti ve o havalimanından o varışa günlük sefer
 *    sayısı talebi değiştirir. Haritadaki iki havalimanı arasında uçmak kara yolculuğuyla yarışır (logit).
 * 4. Hizmet edilmeyen varışa giden talep uçamaz (kaybolur); hattın talebi koltuk ve terminal kapasitesine
 *    `AirSystem.allocate`'te göre bölünür.
 */

/** Uçuş talebi üreten yapı. */
export interface AirOrigin {
  id: number;
  /** Varış ağırlığı için kişi (sakin, misafir ya da çalışan). */
  people: number;
  /** Günlük uçuş (kişi, tek yön kalkış). */
  gen: number;
  /** Otomobil sahibi payı (havalimanına gidişte biçim seçimi). */
  own: number;
}

/** Talep hesabının bir uçuş hattından gördüğü. */
export interface AirMarketLine {
  id: number;
  /** Ana üs: kompleks ve terminal. */
  home: { complex: number; terminal: number };
  /** Karşı uç (harita dışı varışta null). */
  away: { complex: number; terminal: number } | null;
  /** Harita dışı varış (yoksa null). */
  virtual: string | null;
  /** Günlük sefer (her yönde). */
  flights: number;
  /** Blok süreleri (dk) ve etkin sefer aralığı (kara yolculuğuyla karşılaştırma). */
  blockOut: number;
  blockBack: number;
  headway: number;
}

/** Havalimanına gidecek yolcular: köken yapı → hattın o uçtaki terminali. */
export interface AirTrip {
  origin: number;
  terminal: number;
  line: number;
  persons: number;
  own: number;
}

export interface AirDemandResult {
  trips: AirTrip[];
  /** Hat → günlük talep (her yönde kişi). */
  lineDemand: Map<number, number>;
  /** Kaynakların ürettiği toplam uçuş isteği (kişi/gün) ve hatlara yönelen talep. */
  generated: number;
  captured: number;
}

/** Bir varış: harita dışı ("v:kimlik") ya da haritadaki bir havalimanı ("c:kompleks"). */
interface Market {
  key: string;
  weight: number;
  /** Hizmet eden havalimanı → oradan bu varışa uçan hatlar. */
  servers: Map<number, { line: AirMarketLine; terminal: number }[]>;
  /** Haritadaki havalimanı ise kompleks kimliği ve terminalleri (kara yolculuğu süresi için). */
  complex: number;
  terminals: number[];
}

/** Bilet çarpanı: (varsayılan ÷ ücret)^e, en çok `AIR.maxFareBoost`; bedava uçuşta en çok. */
export function airFareFactor(fare: number): number {
  const d = TRANSIT.defaultFare.air;
  if (!(fare > 0)) return AIR.maxFareBoost;
  return Math.min(AIR.maxFareBoost, Math.pow(d / fare, AIR.fareElasticity));
}

/** Sefer sıklığı çarpanı: 1 − e^(−günlük sefer ÷ ölçek). */
export function airFrequencyFactor(flights: number): number {
  return flights > 0 ? 1 - Math.exp(-flights / AIR.frequencyScale) : 0;
}

/**
 * Uçuş talebi. `access[i]`: `origins[i]`'nin ulaşabildiği terminaller ve kara yolculuğu süreleri (dk).
 * `terminalComplex`: terminal → kompleks. Sonuç kaynakların ve hatların kimlik sırasıyla belirlenimcidir.
 */
export function airDemand(
  origins: readonly AirOrigin[],
  access: readonly (readonly { id: number; time: number }[])[],
  lines: readonly AirMarketLine[],
  terminalComplex: ReadonlyMap<number, number>,
  fare: number,
): AirDemandResult {
  const beta = AIR.accessBeta;
  const result: AirDemandResult = { trips: [], lineDemand: new Map(), generated: 0, captured: 0 };
  const sorted = [...lines].sort((a, b) => a.id - b.id);
  for (const l of sorted) result.lineDemand.set(l.id, 0);

  // Haritadaki havalimanları (hatların uçları) ve terminalleri.
  const complexTerminals = new Map<number, Set<number>>();
  for (const l of sorted) {
    for (const end of [l.home, l.away]) {
      if (!end) continue;
      let set = complexTerminals.get(end.complex);
      if (!set) complexTerminals.set(end.complex, (set = new Set()));
      set.add(end.terminal);
    }
  }
  for (const [t, c] of terminalComplex) complexTerminals.get(c)?.add(t);

  // Her kaynağın en yakın havalimanı ve havalimanlarının çevresindeki nüfus.
  const nearest: number[] = [];
  const catchment = new Map<number, number>();
  origins.forEach((o, i) => {
    let best = -1;
    let bestTime = Infinity;
    for (const c of access[i]) {
      const cx = terminalComplex.get(c.id);
      if (cx === undefined || c.time > AIR.accessMaxMinutes) continue;
      if (c.time < bestTime || (c.time === bestTime && cx < best)) {
        best = cx;
        bestTime = c.time;
      }
    }
    nearest.push(best);
    if (best >= 0) catchment.set(best, (catchment.get(best) ?? 0) + o.people * Math.exp(-beta * bestTime));
  });

  // Varışlar ve onlara hizmet eden havalimanları.
  const markets = new Map<string, Market>();
  const market = (key: string, weight: number, complex: number): Market => {
    let m = markets.get(key);
    if (!m) markets.set(key, (m = { key, weight, servers: new Map(), complex, terminals: complex >= 0 ? [...(complexTerminals.get(complex) ?? [])].sort((a, b) => a - b) : [] }));
    return m;
  };
  const serve = (m: Market, from: { complex: number; terminal: number }, line: AirMarketLine) => {
    let list = m.servers.get(from.complex);
    if (!list) m.servers.set(from.complex, (list = []));
    list.push({ line, terminal: from.terminal });
  };
  const weightOf = (complex: number) => (catchment.get(complex) ?? 0) / AIR.peoplePerWeight;
  for (const l of sorted) {
    if (l.flights <= 0) continue;
    if (l.virtual !== null) {
      const v = virtualDestination(l.virtual);
      if (v) serve(market(`v:${v.id}`, v.weight, -1), l.home, l);
    } else if (l.away) {
      serve(market(`c:${l.away.complex}`, weightOf(l.away.complex), l.away.complex), l.home, l);
      serve(market(`c:${l.home.complex}`, weightOf(l.home.complex), l.home.complex), l.away, l);
    }
  }
  const marketList = [...markets.values()].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));

  // Varış ağırlıklarının toplamı: bütün harita dışı varışlar + haritadaki havalimanları (kaynağın kendisininki hariç).
  const virtualWeight = VIRTUAL_DESTINATIONS.reduce((s, v) => s + v.weight, 0);
  let complexWeight = 0;
  for (const c of [...complexTerminals.keys()].sort((a, b) => a - b)) complexWeight += weightOf(c);
  const fareF = airFareFactor(fare);

  origins.forEach((o, i) => {
    if (o.gen <= 0) return;
    result.generated += o.gen;
    const own = nearest[i];
    const W = virtualWeight + complexWeight - (own >= 0 ? weightOf(own) : 0);
    if (!(W > 0)) return;
    const times = new Map<number, number>();
    for (const c of access[i]) if (c.time <= AIR.accessMaxMinutes && (times.get(c.id) ?? Infinity) > c.time) times.set(c.id, c.time);
    for (const m of marketList) {
      if (m.complex >= 0 && m.complex === own) continue;
      if (!(m.weight > 0)) continue;
      // Bu varışa uçan en yakın havalimanı (terminalin kara süresiyle).
      let server = -1;
      let t = Infinity;
      for (const [cx, list] of m.servers) {
        for (const s of list) {
          const tt = times.get(s.terminal);
          if (tt === undefined) continue;
          if (tt < t || (tt === t && cx < server)) {
            t = tt;
            server = cx;
          }
        }
      }
      if (server < 0) continue;
      const usable = m.servers.get(server)!.filter((s) => times.has(s.terminal));
      const flights = usable.reduce((n, s) => n + s.line.flights, 0);
      let persons = o.gen * (m.weight / W) * Math.exp(-beta * t) * fareF * airFrequencyFactor(flights);
      if (m.complex >= 0) {
        // Haritadaki havalimanına uçuş kara yolculuğuyla yarışır: kapıdan kapıya süreler (dk).
        let ground = Infinity;
        for (const term of m.terminals) ground = Math.min(ground, times.get(term) ?? Infinity);
        if (ground < Infinity) {
          let air = Infinity;
          for (const s of usable) {
            const block = s.line.home.complex === server ? s.line.blockOut : s.line.blockBack;
            air = Math.min(air, t + AIR.processMinutes + s.line.headway / 2 + block);
          }
          persons *= 1 / (1 + Math.exp((air - ground) / AIR.groundTau));
        }
      }
      if (!(persons > 0)) continue;
      result.captured += persons;
      for (const s of usable) {
        const p = (persons * s.line.flights) / flights;
        result.trips.push({ origin: o.id, terminal: s.terminal, line: s.line.id, persons: p, own: p * o.own });
        result.lineDemand.set(s.line.id, (result.lineDemand.get(s.line.id) ?? 0) + p);
      }
    }
  });
  return result;
}

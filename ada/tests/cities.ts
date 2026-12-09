import type { AircraftId } from "../src/game/catalog/air";
import { getBuildingDef } from "../src/game/catalog/buildings";
import { RAIL_VEHICLES, TRACK_BY_KEY, type TrackTypeId } from "../src/game/catalog/rail";
import type { LineModeId } from "../src/game/catalog/transport";
import type { Rotation } from "../src/game/core/math";
import type { Game, LineDraft } from "../src/game/game";
import type { Building } from "../src/game/world/world";
import { flatGame } from "./helpers";

/**
 * Ölçüm ve belirlenimcilik testlerinin ortak kenti. Düz bir haritaya yol ızgarası, apartman,
 * ofis, hizmet ve altyapıdan oluşan bir kent kurulur.
 *
 * Kent düzeni: dört satırlık şeritler (üç satır yapı + bir satır yol); yapıların ön cephesi
 * yola bakar. Her 24 karede bir dikey yol şeritleri birbirine bağlar. Elektrik hattı ve su
 * borusu yolların üstünden/altından geçer. `stops: true` ile her dikey yolun hemen doğusunda,
 * her şeridin yola bakan satırına bir otobüs durağı konur (durak yoksa yerleşim Aşama 3
 * ölçümleriyle birebir aynıdır).
 */
const BAND = 4;
const AVENUE_EVERY = 24;

export interface BenchCity {
  g: Game;
  placed: number;
  roadRows: number[];
  avenues: number[];
  /** Şerit (yol satırı) başına duraklar, batıdan doğuya. */
  stops: Building[][];
}

/** Elektriği, suyu ve temel hizmetleri yeten, yol ızgarasına bağlı bir kent. */
export function roadCity(size: number, apartments: number, opts: { stops?: boolean } = {}): BenchCity {
  const g = flatGame({ size, money: 1e12, unlimited: true });
  const list: string[] = [];
  const offices = Math.round(apartments / 5);
  const demandKw = apartments * 60 + offices * 140 + 2000;
  const water = apartments * 14 + offices * 12 + 500;
  for (let i = 0; i < Math.ceil(demandKw / 8000) + 1; i++) list.push("solar_farm");
  for (let i = 0; i < Math.ceil(water / 6000) + 1; i++) list.push("water_treatment");
  for (let i = 0; i < Math.ceil(apartments / 150); i++) list.push("hospital", "primary_school", "high_school", "police", "fire_station", "park");
  for (let i = 0; i < apartments; i++) {
    list.push("apartment");
    if (i % 5 === 0) list.push("office");
  }
  const x0 = 2;
  const x1 = size - 3;
  const avenues: number[] = [];
  for (let x = x0; x <= x1; x += AVENUE_EVERY) avenues.push(x);
  if (avenues[avenues.length - 1] !== x1) avenues.push(x1);
  const roadRows: number[] = [];
  const stops: Building[][] = [];
  const stopSpots: { row: number; x: number; z: number }[] = [];
  let placed = 0;
  let next = 0;
  for (let roadZ = 2 + BAND - 1; roadZ <= size - 3 && next < list.length; roadZ += BAND) {
    roadRows.push(roadZ);
    stops.push([]);
    let x = x0 + 1;
    while (next < list.length) {
      // Durak yeri ayrılır; durak, önündeki yol çizildikten sonra konur (yol kenarı kuralı).
      if (opts.stops && avenues.includes(x - 1) && x < x1) {
        stopSpots.push({ row: stops.length - 1, x, z: roadZ - 1 });
        x += 1;
        continue;
      }
      const [w, d] = getBuildingDef(list[next]).size;
      const hit = avenues.find((v) => v >= x && v < x + w);
      if (hit !== undefined) {
        x = hit + 1;
        continue;
      }
      if (x + w - 1 >= x1) break;
      if (g.placeBuilding(list[next], x, roadZ - d, 0).ok) placed++;
      x += w;
      next++;
    }
  }
  const first = roadRows[0];
  const last = roadRows[roadRows.length - 1];
  for (const z of roadRows) {
    g.buildRoad(x0, z, x1, z);
    g.buildNetwork("power", x0, z, x1, z);
    g.buildNetwork("water", x0, z, x1, z);
  }
  for (const x of avenues) {
    g.buildRoad(x, first, x, last);
    g.buildNetwork("power", x, first, x, last);
    g.buildNetwork("water", x, first, x, last);
  }
  for (const spot of stopSpots) {
    const r = g.placeBuilding("bus_stop", spot.x, spot.z, 0);
    if (r.ok && r.building) stops[spot.row].push(r.building);
  }
  return { g, placed, roadRows, avenues, stops };
}

/** `addTransit` sonucu: kurulan hatlar ve yapılar. */
export interface TransitBench {
  lines: { id: number; mode: LineModeId; stops: number; vehicles: number }[];
  /** Raylı ve hava ulaşımı yapıları (durak, istasyon, depo, terminal, park yeri, kule). */
  buildings: Building[];
}

/**
 * Raylı ve hava ulaşımlı ölçüm kenti (Aşama 4). `roadCity(size, apartments, { stops: true })` kentine
 * eklenir; konutların, ofislerin ve hizmetlerin yerleşimi değişmez. Her yol satırının hemen güneyindeki
 * satır boştur (yapılar 2 kare derinliğinde); duraklar ve istasyonlar bu şeride konur.
 *
 * - Yol satırları sırayla: `i % 4 == 1` tramvay satırı (ray yolla paylaşılır, duraklar güney şeritte),
 *   `i % 4 == 3` metro satırı (tünel güney şeridin altında, istasyonlar şeritte), diğerleri otobüs hattı
 *   (kuzey kenardaki otobüs durakları).
 * - Tramvay satırları batı caddesi boyunca bir tramvay rayıyla son yol satırına bağlanır; tramvay depoları
 *   son satırın güneyinde, batıda. Metro tünelleri doğu uçlarında ortak, 45°'lik bir çapraz tünele katılır;
 *   o tünel son satırın güneyindeki metro depolarının altından geçer.
 * - Güney bölge (L: son yol satırı): caddeler L + 7'ye uzar; banliyö rayı L + 4, banliyö garları ve depo
 *   L + 5..6 (arka cephe raya), istasyon yolu L + 7, hızlı tren garları ve depo L + 8..9, hızlı tren rayı
 *   L + 10. En güneyde 2.800 m pistli havalimanı: iki taksi yolu bağlantısı, on dört park yeri, yedi terminal,
 *   kule ve önlerinden geçen yol; güneş tarlaları yeni yapıların elektriğini karşılar.
 * - Her raylı hat önizlemenin istediği araç sayısıyla kurulur; depolar o sayıya göre yerleştirilir.
 *   Uçuş hatları sanal varış noktalarınadır.
 */
export function addTransit(city: BenchCity): TransitBench {
  const { g, roadRows: rows, avenues } = city;
  const S = g.world.width;
  const x0 = 2;
  const x1 = S - 3;
  const L = rows[rows.length - 1];
  const T = TRACK_BY_KEY;
  const buildings: Building[] = [];
  const isAvenue = (x: number) => avenues.includes(x);
  const clear = (x: number, w: number) => {
    for (let k = 0; k < w; k++) if (isAvenue(x + k)) return false;
    return true;
  };
  const track = (type: TrackTypeId, ax: number, az: number, bx: number, bz: number) => {
    const r = g.buildTrack(ax, az, bx, bz, type);
    if (!r.ok) throw new Error(`ray ${ax},${az} → ${bx},${bz}: ${r.message}`);
  };
  const put = (defId: string, x: number, z: number, rot: Rotation) => {
    const r = g.placeBuilding(defId, x, z, rot);
    if (!r.ok || !r.building) throw new Error(`${defId} @ ${x},${z}: ${r.message}`);
    buildings.push(r.building);
    return r.building;
  };
  const road = (ax: number, az: number, bx: number, bz: number) => {
    const r = g.buildRoad(ax, az, bx, bz);
    if (!r.ok) throw new Error(`yol ${ax},${az} → ${bx},${bz}: ${r.message}`);
    g.buildNetwork("power", ax, az, bx, bz);
    g.buildNetwork("water", ax, az, bx, bz);
  };
  /** `from`'dan başlayıp `step` yönünde, caddeye denk gelmeyen `count` yer (genişlik `w`). */
  const spots = (from: number, count: number, w: number, step: 1 | -1, gap = 0) => {
    const out: number[] = [];
    for (let x = from; out.length < count; x += step) {
      if (x < x0 + 1 || x + w - 1 > x1 - 1) throw new Error(`yer kalmadı: ${count} × ${w}`);
      if (!clear(x, w)) continue;
      out.push(x);
      x += step * (w - 1 + gap);
    }
    return out.sort((a, b) => a - b);
  };
  /** Bir satır boyunca, caddelere denk gelmeyen, eşit aralıklı en çok `max` yer. */
  const along = (from: number, to: number, max: number, w: number) => {
    const step = Math.max(w + 2, Math.ceil((to - from) / (max - 1)));
    const out: number[] = [];
    for (let x = from; x + w - 1 <= to && out.length < max; x += step) {
      let p = x;
      while (!clear(p, w)) p++;
      if (p + w - 1 <= to && (out.length === 0 || p > out[out.length - 1] + w)) out.push(p);
    }
    return out;
  };
  const drafts: { draft: LineDraft; family: "tram" | "metro" | "rail" | "hsr" | null }[] = [];

  // Tramvay: satırlar, batı caddesi bağlantısı, son satırda depo kolu.
  const tramRows = rows.filter((_, i) => i % 4 === 1);
  for (const R of tramRows) {
    track(T.tram.id, x0, R, x1, R);
    const stops = along(x0 + 3, x1 - 2, 20, 1).map((x) => put("tram_stop", x, R + 1, 2).id);
    drafts.push({ draft: { mode: "tram", stops, loop: false, headway: 10 }, family: "tram" });
  }
  // Metro: satır tünelleri ve doğudaki ortak çapraz tünel (depolar sonra).
  const metroRows = rows.filter((_, i) => i % 4 === 3);
  // Metro hattı başına bir depo (14 yer; hatlar en çok 12 araç istiyor). Depolar tünelin geometrisini belirler.
  const metroDepotCount = Math.max(1, metroRows.length);
  const metroDepots = spots(x1 - 4, metroDepotCount, 4, -1);
  const xt = metroDepots[0] - 1;
  for (const R of metroRows) {
    const xe = xt - (L - R);
    track(T.metro.id, x0 + 2, R + 1, xe, R + 1);
    const stops = along(x0 + 4, xe - 3, 16, 2).map((x) => put("metro_station", x, R + 1, 2).id);
    drafts.push({ draft: { mode: "metro", stops, loop: false, headway: 5 }, family: "metro" });
  }
  if (metroRows.length) {
    const top = metroRows[0];
    track(T.metro.id, xt - (L - top), top + 1, xt, L + 1);
    track(T.metro.id, xt, L + 1, metroDepots[metroDepots.length - 1] + 3, L + 1);
  }
  // Otobüs: kalan satırların kuzey kenarındaki duraklar.
  rows.forEach((_, i) => {
    if (i % 4 === 1 || i % 4 === 3) return;
    const stops = city.stops[i].map((b) => b.id);
    if (stops.length >= 2) drafts.push({ draft: { mode: "bus", stops, loop: false, headway: 10 }, family: null });
  });

  // Güney bölge: caddeler, istasyon yolu, banliyö ve hızlı tren rayları ve garları.
  for (const x of avenues) road(x, L, x, L + 7);
  road(x0, L + 7, x1, L + 7);
  track(T.commuter.id, x0 + 1, L + 4, x1 - 1, L + 4);
  track(T.highSpeed.id, x0 + 1, L + 10, x1 - 1, L + 10);
  const blocks = avenues.slice(0, -1).map((a, k) => [a + 1, avenues[k + 1] - 1] as const).filter(([a, b]) => b - a + 1 >= 12);
  const trainStops = blocks.slice(0, 24).map(([a]) => put("train_station", a + 1, L + 5, 0).id);
  drafts.push({ draft: { mode: "rail", stops: trainStops, loop: false, headway: 15 }, family: "rail" });
  // Hızlı tren garları: kısa koridorda iki uç, uzunda ortada bir gar daha (garlar arası hız sınırına çıkabilecek kadar uzak).
  const hsrAt = S >= 128 ? [blocks[0], blocks[Math.floor(blocks.length / 2)], blocks[blocks.length - 1]] : [blocks[0], blocks[blocks.length - 1]];
  const hsrStops = hsrAt.map(([a]) => put("hsr_station", a + 1, L + 8, 2).id);
  drafts.push({ draft: { mode: "highSpeedRail", stops: hsrStops, loop: false, headway: 30 }, family: "hsr" });

  // Havalimanı: pist (28 kare), taksi yolları, park yerleri, terminaller, kule, yol.
  const A = L + 14;
  const ra = x1 - 34;
  track(T.runway.id, ra, A, ra + 27, A);
  track(T.taxiway.id, ra + 2, A, ra + 2, A + 4);
  const STANDS = 14;
  track(T.taxiway.id, ra + 2, A + 4, ra + 3 + 2 * STANDS, A + 4);
  track(T.taxiway.id, ra + 25, A + 4, ra + 25, A);
  for (let k = 0; k < STANDS; k++) put("aircraft_stand", ra + 4 + 2 * k, A + 5, 2);
  const terminals = Array.from({ length: STANDS / 2 }, (_, k) => put("air_terminal", ra + 4 + 4 * k, A + 7, 0));
  put("atc_tower", ra + 4 + 2 * STANDS, A + 8, 0);
  road(x1, L + 7, x1, A + 9);
  road(x0, A + 9, x1, A + 9);
  const flights: [string, AircraftId, number][] = [
    ["anakent", "narrowbody", 120],
    ["baskent", "narrowbody", 180],
    ["kuzey", "turboprop", 120],
    ["dogu", "narrowbody", 240],
  ];
  if (S >= 200) flights.push(["bati", "narrowbody", 360], ["uzakdogu", "widebody", 720]);
  for (const [virtual, aircraft, headway] of flights) {
    drafts.push({ draft: { mode: "air", stops: [terminals[0].id], loop: false, aircraft, virtual, headway }, family: null });
  }

  // Yeni yapıların elektriği: güneş tarlaları havalimanı yolunun kuzeyinde, batıdan doğuya.
  const farmPower = getBuildingDef("solar_farm").stats.power ?? 1;
  let farmX = x0 + 1;
  let supplied = 0;
  const power = () => {
    const draw = buildings.reduce((m, b) => m - Math.min(0, getBuildingDef(b.defId).stats.power ?? 0), 0);
    const want = Math.ceil(draw / farmPower) + 1 - supplied;
    if (want <= 0) return;
    for (const x of spots(farmX, want, 3, 1, 1)) {
      put("solar_farm", x, A + 6, 0);
      farmX = x + 4;
    }
    supplied += want;
  };
  power();

  // Araç sayıları önizlemeden; depolar o sayıya göre (tramvay batıda, banliyö ve hızlı tren güney bölgede).
  g.sim.refresh();
  const needed = drafts.map(({ draft }) => (draft.mode === "bus" ? 0 : Math.max(1, g.previewLine({ ...draft, vehicles: 1 }).needed)));
  const aircraft = drafts.reduce((m, d, k) => m + (d.draft.mode === "air" ? needed[k] : 0), 0);
  if (aircraft > STANDS) throw new Error(`park yeri yetmiyor: ${aircraft} uçak (${needed.filter((_, k) => drafts[k].draft.mode === "air").join(", ")})`);
  // Depo yeri: araç başına `depotSlots` (hızlı tren takımı iki yer kaplar).
  const sum = (family: string) => drafts.reduce((m, d, k) => m + (d.family === family ? needed[k] * RAIL_VEHICLES[d.draft.mode as "tram"].depotSlots : 0), 0);
  const tramDepots = spots(x0 + 1, Math.ceil(sum("tram") / getBuildingDef("tram_depot").depot!.capacity), 3, 1);
  if (tramRows.length) {
    track(T.tram.id, x0, tramRows[0], x0, L);
    track(T.tram.id, x0, L, tramDepots[tramDepots.length - 1] + 2, L);
  }
  for (const x of tramDepots) put("tram_depot", x, L + 1, 2);
  const metroCap = getBuildingDef("metro_depot").depot!.capacity;
  if (sum("metro") > metroDepots.length * metroCap) throw new Error(`metro deposu yetmiyor: ${sum("metro")} araç`);
  if (metroRows.length) for (const x of metroDepots) put("metro_depot", x, L + 1, 2);
  const railDepots = Math.ceil(sum("rail") / getBuildingDef("rail_depot").depot!.capacity);
  if (railDepots > blocks.length) throw new Error(`banliyö deposuna yer yok: ${railDepots}`);
  for (let k = 0; k < railDepots; k++) {
    put("rail_depot", blocks[k][1] - 5, L + 5, 0);
  }
  const railCap = getBuildingDef("rail_depot").depot!.capacity;
  if (sum("hsr") > railCap) throw new Error(`hızlı tren deposu yetmiyor: ${sum("hsr")} yer`);
  put("rail_depot", hsrAt[0][0] + 9, L + 8, 2);
  power();
  g.sim.refresh();

  const lines: TransitBench["lines"] = [];
  drafts.forEach(({ draft }, k) => {
    const r = g.createLine(draft.mode === "bus" ? draft : { ...draft, vehicles: needed[k] });
    if (!r.ok || !r.line) throw new Error(`${draft.mode} hattı: ${r.message}`);
    lines.push({ id: r.line.id, mode: draft.mode, stops: draft.stops.length, vehicles: needed[k] });
  });
  return { lines, buildings };
}

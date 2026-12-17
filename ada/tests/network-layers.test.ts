import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { virtualDestination } from "../src/game/catalog/air";
import { TRACK_BY_KEY } from "../src/game/catalog/rail";
import { MODES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { distinctPlaceLabels, HUB_EDGES, NETWORK_COLORS, PASSENGER_EDGES } from "../src/game/sim/networkLayers";
import { buildingColor, computeInfoLayer, hexToRgb, INFO_LAYERS, LAYER_COLORS, type InfoLayerData, type InfoLayerId } from "../src/game/sim/overlays";
import { RAIL_LAYER_COLORS } from "../src/game/sim/railLayers";
import { GROUP_COUNT } from "../src/game/sim/TransitSystem";
import { LINE_COLORS } from "../src/game/transport/lines";
import type { Building } from "../src/game/world/world";
import { airField, flatGame, households, line, place, railCorridor, road, utilities } from "./helpers";

/**
 * Aşama 4.8c: toplu taşıma ağı katmanları. Raylı türlerin ağları (raylar, güzergâhlar, istasyonlar,
 * yürüme alanı), havalimanları ve uçuş rotaları, yolcu yoğunluğu (bugünkü atamadan) ve aktarma
 * merkezleri. Her katmanda haritadaki yapı renkleri lejanttaki sayılı öğelerle çelişmez.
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
const count = (d: InfoLayerData, label: string) => d.legend.find((i) => i.label === label)?.count;
const layer = (g: Game, id: InfoLayerId) => computeInfoLayer(g.sim, id, "health")!;
const tileHex = (g: Game, d: InfoLayerData, x: number, z: number): string | null => {
  const i = g.world.idx(x, z) * 4;
  if (!d.tiles[i + 3]) return null;
  return `#${((1 << 24) | (d.tiles[i] << 16) | (d.tiles[i + 1] << 8) | d.tiles[i + 2]).toString(16).slice(1)}`;
};
const tilesOf = (g: Game, id: number, level: 0 | 1 = 0) => (level === 0 ? g.world.track : g.world.tunnel).filter((t) => t === id).length;
const km = (tiles: number) => Math.round(tiles) / 10;

/** Harita ile lejant çelişmez: her yapı rengi sayılı bir öğede, birimsiz sayıların toplamı boyalı yapı sayısı. */
function consistent(g: Game, d: InfoLayerData): void {
  expect(d.tiles.length).toBe(g.world.width * g.world.height * 4);
  expect(d.note.length).toBeGreaterThan(20);
  expect(d.legend.length).toBeGreaterThan(0);
  const keys = new Set<string>();
  for (const i of d.legend) {
    expect(i.label.length).toBeGreaterThan(2);
    expect(i.color).toMatch(/^#[0-9a-f]{6}$/);
    // Lejant satırları etiket + renkle anahtarlanır: aynısı iki kez olmaz.
    expect(keys.has(`${i.label}-${i.color}`), `${d.id}: ${i.label} iki kez`).toBe(false);
    keys.add(`${i.label}-${i.color}`);
  }
  const colors = new Set(d.legend.filter((i) => (i.count ?? 0) > 0 && i.unit === undefined).map((i) => i.color));
  for (const b of g.world.buildings.values()) {
    const c = buildingColor(d, b);
    if (c) expect(colors, `${d.id}: ${b.defId} rengi ${c} lejantta yok`).toContain(c);
  }
  const counted = d.legend.filter((i) => i.unit === undefined).reduce((sum, i) => sum + (i.count ?? 0), 0);
  expect(counted, `${d.id} lejant toplamı`).toBe(d.buildings.size);
}

const NEW_LAYERS: InfoLayerId[] = ["tramLines", "metroLines", "railLines", "hsrLines", "airRoutes", "passengers", "hubs"];

/**
 * Banliyö ve hızlı tren: z = 10'da banliyö rayı (x 6–40), z = 30'da hızlı tren yolu (x 6–40); banliyö
 * rayının güneyinde iki tren istasyonu ve tren deposu, önlerinde yol (z = 13), yolun kuzeyinde konutlar.
 */
function trainTown(): { g: Game; a: Building; b: Building; depot: Building; homes: Building[] } {
  const g = flatGame({ size: 64, money: 100_000_000, unlimited: true });
  utilities(g, 2, 2);
  road(g, 6, 13, 44, 13);
  for (const [type, z] of [
    [T.commuter.id, 10],
    [T.highSpeed.id, 30],
  ] as const) {
    const r = g.buildTrack(6, z, 40, z, type);
    if (!r.ok) throw new Error(`ray z=${z}: ${r.message}`);
  }
  for (const kind of ["power", "water"] as const) {
    line(g, kind, 2, 5, 5, 5);
    line(g, kind, 5, 5, 5, 13);
    line(g, kind, 5, 13, 44, 13);
  }
  const a = place(g, "train_station", 8, 11);
  const b = place(g, "train_station", 30, 11);
  const depot = place(g, "rail_depot", 16, 11);
  const homes = [8, 14, 20, 26, 34].map((x) => place(g, "apartment", x, 14, 2));
  g.sim.refresh();
  for (const h of homes) households(g, h, 6, { size: 2, workers: 1 });
  return { g, a, b, depot, homes };
}

describe("toplu taşıma ağı katmanları (Aşama 4.8)", () => {
  it("katman menüsü: toplu taşıma öbeği otobüsten havalimanına bütün ağları, yolcu yoğunluğunu ve aktarma merkezlerini taşır", () => {
    const transit = INFO_LAYERS.filter((l) => l.group === "transit").map((l) => [l.id, l.name]);
    expect(transit).toEqual([
      ["busLines", "Otobüs hatları"],
      ["ferryLines", "Feribot hatları"],
      ["tramLines", "Tramvay ağı"],
      ["metroLines", "Metro ağı"],
      ["underground", "Yer altı görünümü"],
      ["railLines", "Banliyö ağı"],
      ["hsrLines", "Hızlı tren ağı"],
      ["airRoutes", "Havalimanı ve uçuş rotaları"],
      ["passengers", "Yolcu yoğunluğu"],
      ["hubs", "Aktarma merkezleri"],
    ]);
    // Boş şehirde de her yeni katman not ve lejant üretir.
    const g = flatGame();
    place(g, "house", 10, 10);
    for (const id of NEW_LAYERS) {
      const d = layer(g, id);
      expect(d.id).toBe(id);
      consistent(g, d);
    }
    expect(count(layer(g, "tramLines"), "Henüz tramvay hattı yok")).toBeNull();
    expect(count(layer(g, "airRoutes"), "Henüz havalimanı yok")).toBeNull();
    expect(count(layer(g, "passengers"), "Henüz çalışan toplu taşıma hattı yok")).toBeNull();
    expect(count(layer(g, "hubs"), "Henüz aktarma merkezi yok")).toBeNull();
    // Hat yokken notlar "0/0 hat" demez.
    for (const id of [...NEW_LAYERS, "underground" as const]) expect(layer(g, id).note).not.toMatch(/\b0\/0\b/);
  });

  it("tramvay ve metro ağı: raylar km olarak, hat güzergâhı hat rengiyle; hat uğramayan istasyon ve depo ayrı", () => {
    const { g, homes, tramWest, tramEast, metroWest, metroEast } = railCorridor();
    let tram = layer(g, "tramLines");
    expect(count(tram, "Tramvay hattı")).toBe(km(tilesOf(g, T.tram.id)));
    expect(count(tram, "Durak: çalışan hat uğramıyor")).toBe(2);
    expect(buildingColor(tram, tramWest)).toBe(NETWORK_COLORS.idleStation);
    expect(count(tram, "Depo")).toBe(1);
    // Metro istasyonları tramvay ağında yok; tünel metro ağında.
    expect(buildingColor(tram, metroWest)).toBeNull();
    let metro = layer(g, "metroLines");
    expect(count(metro, "Metro tüneli")).toBe(km(tilesOf(g, T.metro.id, 1)));
    expect(count(metro, "İstasyon: çalışan hat uğramıyor")).toBe(2);
    // Yer altı görünümü tüneli aynı birimle (km) gösterir.
    const under = layer(g, "underground");
    expect(count(under, "Metro tüneli")).toBe(count(metro, "Metro tüneli"));
    expect(under.legend.find((i) => i.label === "Metro tüneli")?.unit).toBe("km");
    expect(buildingColor(metro, tramWest)).toBeNull();
    consistent(g, tram);
    consistent(g, metro);
    // Metro girişi: istasyona bağlanır, kendi rengiyle; yürüme alanı girişten de genişler.
    const before = count(metro, "Konut: istasyona yürüme mesafesinde") ?? 0;
    const entrance = place(g, "metro_entrance", 16, 9, 0);
    g.sim.refresh();
    expect(g.sim.transit.entrancesOf(metroWest.id).map((b) => b.id)).toContain(entrance.id);
    metro = layer(g, "metroLines");
    expect(buildingColor(metro, entrance)).toBe(RAIL_LAYER_COLORS.entrance);
    expect(count(metro, "Metro girişi")).toBe(1);
    expect(count(metro, "Konut: istasyona yürüme mesafesinde") ?? 0).toBeGreaterThanOrEqual(before);
    expect(buildingColor(tram, entrance)).toBeNull();
    consistent(g, metro);

    const t = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 2, headway: 10 });
    const m = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 3, headway: 10 });
    expect(t.ok && m.ok).toBe(true);
    g.sim.advanceDays(1);
    tram = layer(g, "tramLines");
    metro = layer(g, "metroLines");
    consistent(g, tram);
    consistent(g, metro);
    const tramColor = LINE_COLORS[t.line!.color % LINE_COLORS.length];
    const metroColor = LINE_COLORS[m.line!.color % LINE_COLORS.length];
    const tramPlan = g.sim.transit.planOf(t.line!.id)!;
    const metroPlan = g.sim.transit.planOf(m.line!.id)!;
    for (const tile of tramPlan.legs[0].tiles) expect(tileHex(g, tram, tile % g.world.width, Math.floor(tile / g.world.width))).toBe(tramColor);
    for (const tile of metroPlan.legs[0].tiles) expect(tileHex(g, metro, tile % g.world.width, Math.floor(tile / g.world.width))).toBe(metroColor);
    // Lejantta hat: dünkü taşınan yolcu.
    const entry = tram.legend.find((i) => i.label === t.line!.name)!;
    expect(entry.unit).toBe("yolcu/gün");
    expect(entry.count).toBe(Math.round(g.sim.transit.lastDay.get(t.line!.id)!.carried));
    // Her durağa bir tramvay hattı uğrar: aktarma durağı değil.
    expect(buildingColor(tram, tramWest)).toBe(RAIL_LAYER_COLORS.station);
    expect(count(tram, "Durak ya da istasyon")).toBe(2);
    expect(count(tram, "Durak: çalışan hat uğramıyor")).toBeUndefined();
    // Konutlar: istasyona yürüme mesafesinde olan ve olmayan, toplamı bütün konutlar.
    const served = count(tram, "Konut: istasyona yürüme mesafesinde") ?? 0;
    const unserved = count(tram, "Konut: yürüme mesafesinde istasyon yok") ?? 0;
    expect(served).toBeGreaterThan(0);
    expect(served + unserved).toBe(homes.length);
    // Hattın geçmediği ray karesi rayın renginde kalır.
    expect(tileHex(g, tram, 8, 10)).toBe(NETWORK_COLORS.track);
  });

  it("banliyö ve hızlı tren ağı: iki tür birbirinin rayını kullanabilir; istasyonlar türlerine göre", () => {
    const { g, a, b, depot } = trainTown();
    let rail = layer(g, "railLines");
    let hsr = layer(g, "hsrLines");
    // Banliyö ağında kendi rayı önce, hızlı tren yolu ikinci; hızlı tren ağında tersi.
    const railTracks = rail.legend.filter((i) => i.unit === "km").map((i) => [i.label, i.color, i.count]);
    expect(railTracks).toEqual([
      ["Banliyö demiryolu", NETWORK_COLORS.track, km(tilesOf(g, T.commuter.id))],
      ["Hızlı tren yolu", NETWORK_COLORS.trackAlt, km(tilesOf(g, T.highSpeed.id))],
    ]);
    expect(hsr.legend.filter((i) => i.unit === "km").map((i) => i.label)).toEqual(["Hızlı tren yolu", "Banliyö demiryolu"]);
    expect(tileHex(g, rail, 20, 30)).toBe(NETWORK_COLORS.trackAlt);
    expect(tileHex(g, hsr, 20, 30)).toBe(NETWORK_COLORS.track);
    // Tren istasyonu yalnızca banliyö istasyonudur; depo iki türün ortak deposu.
    expect(buildingColor(rail, a)).toBe(NETWORK_COLORS.idleStation);
    expect(buildingColor(hsr, a)).toBeNull();
    expect(buildingColor(rail, depot)).toBe(NETWORK_COLORS.depot);
    expect(buildingColor(hsr, depot)).toBe(NETWORK_COLORS.depot);
    expect(count(hsr, "Henüz hızlı tren hattı yok")).toBeNull();
    const r = g.createLine({ mode: "rail", stops: [a.id, b.id], loop: false, vehicles: 2 });
    expect(r.ok, r.message).toBe(true);
    g.sim.advanceDays(1);
    rail = layer(g, "railLines");
    hsr = layer(g, "hsrLines");
    consistent(g, rail);
    consistent(g, hsr);
    const color = LINE_COLORS[r.line!.color % LINE_COLORS.length];
    expect(tileHex(g, rail, 20, 10)).toBe(color);
    // Banliyö hattı hızlı tren ağında görünmez; ray rengi kalır.
    expect(tileHex(g, hsr, 20, 10)).toBe(NETWORK_COLORS.trackAlt);
    expect(hsr.legend.some((i) => i.label === r.line!.name)).toBe(false);
    expect(buildingColor(rail, a)).toBe(RAIL_LAYER_COLORS.station);
  });

  it("havalimanı ve uçuş rotaları: pist ve taksi yolu km olarak; harita dışı varışın rotası varış yönünde kenara uzanır", () => {
    const { g, terminal, stands, tower } = airField();
    let d = layer(g, "airRoutes");
    expect(count(d, "Pist")).toBe(km(tilesOf(g, T.runway.id)));
    expect(count(d, "Taksi yolu")).toBe(km(tilesOf(g, T.taxiway.id)));
    expect(buildingColor(d, terminal)).toBe(NETWORK_COLORS.idleStation);
    expect(count(d, "Henüz uçuş hattı yok")).toBeNull();
    consistent(g, d);
    const r = g.createLine({ mode: "air", stops: [terminal.id], loop: false, aircraft: "narrowbody", virtual: "anakent", vehicles: 1, headway: 180 });
    expect(r.ok, r.message).toBe(true);
    g.sim.advanceDays(1);
    d = layer(g, "airRoutes");
    consistent(g, d);
    expect(buildingColor(d, terminal)).toBe(NETWORK_COLORS.airport);
    for (const b of [...stands, tower]) expect(buildingColor(d, b)).toBe(NETWORK_COLORS.airSide);
    const entry = d.legend.find((i) => i.label === r.line!.name)!;
    expect(entry.unit).toBe("yolcu/gün");
    expect(entry.count).toBe(Math.round(g.sim.transit.lastDay.get(r.line!.id)?.carried ?? 0));
    // Pist kendi renginde kalır; rota pistin ortasından kuzeye (Anakent 10°) haritanın kenarına gider.
    expect(tileHex(g, d, 8, 40)).toBe(NETWORK_COLORS.runway);
    const color = LINE_COLORS[r.line!.color % LINE_COLORS.length];
    const W = g.world.width;
    const painted: [number, number][] = [];
    for (let i = 0; i < W * g.world.height; i++) if (tileHex(g, d, i % W, Math.floor(i / W)) === color) painted.push([i % W, Math.floor(i / W)]);
    expect(painted.some(([, z]) => z === 0)).toBe(true);
    expect(painted.every(([, z]) => z < 40)).toBe(true);
    // Yön: kuzeyde doğuya kayar (10°), batıya gitmez.
    const dest = virtualDestination("anakent")!;
    expect(dest.bearing).toBe(10);
    const north = painted.filter(([, z]) => z === 0).map(([x]) => x);
    expect(Math.min(...north)).toBeGreaterThan(17);
  });

  it("yolcu yoğunluğu: güzergâh karesi ve durak, bugünkü atamadaki yolcuyla aynı dilimde", () => {
    const { g, tramWest, tramEast, metroWest, metroEast } = railCorridor();
    expect(count(layer(g, "passengers"), "Henüz çalışan toplu taşıma hattı yok")).toBeNull();
    const t = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 2, headway: 10 });
    const m = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 3, headway: 10 });
    expect(t.ok && m.ok).toBe(true);
    g.sim.advanceDays(1);
    const d = layer(g, "passengers");
    consistent(g, d);
    const a = g.sim.traffic.assignment();
    const band = (v: number) => {
      for (let k = 0; k < PASSENGER_EDGES.length; k++) if (v <= PASSENGER_EDGES[k]) return k;
      return PASSENGER_EDGES.length;
    };
    const expectBand = (v: number) => (v > 0 ? LAYER_COLORS.density[band(v)] : LAYER_COLORS.empty);
    const pi = a.plans.findIndex((p) => p.line.id === t.line!.id);
    const plan = a.plans[pi];
    const load = a.loads[pi];
    const L = plan.order.seq.length;
    // Gidiş-dönüş hattın ortasındaki kare iki bacakta da var: iki yönün toplamı.
    let ride = 0;
    for (let g2 = 0; g2 < GROUP_COUNT; g2++) for (let k = 0; k < L; k++) ride += load.ride[g2 * L + k];
    expect(ride).toBeGreaterThan(0);
    const mid = plan.legs[0].tiles[Math.floor(plan.legs[0].tiles.length / 2)];
    expect(plan.legs[1].tiles).toContain(mid);
    expect(tileHex(g, d, mid % g.world.width, Math.floor(mid / g.world.width))).toBe(expectBand(ride));
    // Durak: bütün hatlardaki biniş + iniş.
    let flow = 0;
    a.plans.forEach((p, i) => {
      const n = p.order.seq.length;
      p.order.seq.forEach((id, k) => {
        if (id !== tramWest.id) return;
        for (let g2 = 0; g2 < GROUP_COUNT; g2++) flow += a.loads[i].board[g2 * n + k] + a.loads[i].alight[g2 * n + k];
      });
    });
    expect(buildingColor(d, tramWest)).toBe(expectBand(flow));
    // Konutlar bu katmanda boyanmaz; yalnızca hatların durakları.
    expect(d.buildings.size).toBe(4);
  });

  it("aktarma merkezleri: merkezin yapıları bugünkü aktarmasının diliminde; merkezde olmayan durak ayrı", () => {
    const { g, west, mid, east, tramWest, tramEast, metroWest, metroEast } = railCorridor();
    const bus = g.createLine({ mode: "bus", stops: [west.id, mid.id, east.id], loop: false, headway: 10 });
    const t = g.createLine({ mode: "tram", stops: [tramWest.id, tramEast.id], loop: false, vehicles: 2, headway: 10 });
    const m = g.createLine({ mode: "metro", stops: [metroWest.id, metroEast.id], loop: false, vehicles: 3, headway: 10 });
    expect(bus.ok && t.ok && m.ok).toBe(true);
    g.sim.advanceDays(1);
    const d = layer(g, "hubs");
    consistent(g, d);
    const hubs = g.sim.transit.hubs();
    expect(hubs.length).toBeGreaterThan(0);
    const a = g.sim.traffic.assignment();
    const members = new Set<number>();
    for (const h of hubs) {
      const i = a.hubs.findIndex((x) => x.id === h.id);
      const load = i >= 0 ? a.hubLoads[i].transfers + a.hubLoads[i].air : 0;
      const k = load <= HUB_EDGES[0] ? 0 : load <= HUB_EDGES[1] ? 1 : 2;
      for (const id of [...h.stops, ...h.terminals]) {
        members.add(id);
        expect(buildingColor(d, g.world.buildings.get(id)!)).toBe(NETWORK_COLORS.hub[k]);
      }
    }
    // Ortadaki otobüs durağı hiçbir merkeze yürüme mesafesinde değil; merkezde olmayan bütün duraklar ayrı sayılır.
    expect(members.has(mid.id)).toBe(false);
    expect(buildingColor(d, mid)).toBe(NETWORK_COLORS.plainStop);
    const plain = new Set<number>();
    for (const p of g.sim.transit.plans().values()) if (p.ok) for (const id of p.order.seq) if (!members.has(id)) plain.add(id);
    expect(plain.has(mid.id)).toBe(true);
    expect(count(d, "Durak ya da istasyon: merkezde değil")).toBe(plain.size);
    for (const id of plain) expect(buildingColor(d, g.world.buildings.get(id)!)).toBe(NETWORK_COLORS.plainStop);
    // En yoğun merkez lejantta adıyla ve bugünkü aktarmasıyla.
    const top = d.legend.find((i) => i.unit === "aktarma/gün")!;
    expect(top.icon).toBe("star");
    expect(top.count).toBeGreaterThanOrEqual(0);
    // Yürüyerek aktarma alanı boyanır.
    let area = 0;
    for (let i = 3; i < d.tiles.length; i += 4) if (d.tiles[i]) area++;
    expect(area).toBeGreaterThan(0);
    expect(tileHex(g, d, 12, 10)).toBe(NETWORK_COLORS.hubArea);
    expect(hexToRgb(NETWORK_COLORS.hubArea)).toEqual(hexToRgb("#b48cff"));
  });

  it("aynı adı taşıyan merkezler lejantta yapı türüyle ayrılır; adı tek olan olduğu gibi kalır", () => {
    expect(
      distinctPlaceLabels([
        { name: "Kumsal 1", kind: "Metro istasyonu" },
        { name: "Kumsal 2", kind: "Metro istasyonu" },
        { name: "Kumsal 1", kind: "Tramvay durağı" },
        { name: "Kumsal Havalimanı", kind: "Yolcu terminali" },
      ]),
    ).toEqual(["Kumsal 1 · metro istasyonu", "Kumsal 2", "Kumsal 1 · tramvay durağı", "Kumsal Havalimanı"]);
    // Bölgesi olmayan yapının adı türünün adıdır: ek yazılmaz.
    expect(distinctPlaceLabels([{ name: "Tramvay durağı", kind: "Tramvay durağı" }, { name: "Tramvay durağı", kind: "Tramvay durağı" }])).toEqual(["Tramvay durağı", "Tramvay durağı"]);
  });
});

import { describe, expect, it } from "vitest";
import { ROAD_TYPES } from "../src/game/catalog/transport";
import type { Game } from "../src/game/game";
import { buildingColor, computeInfoLayer, hexToRgb, LAYER_COLORS, type InfoLayerData } from "../src/game/sim/overlays";
import { levelOf } from "../src/game/sim/TrafficSystem";
import { TRAFFIC_COLORS } from "../src/game/sim/transportLayers";
import { LINE_COLORS } from "../src/game/transport/lines";
import { busCorridor, flatGame, place, road, utilities } from "./helpers";

const count = (d: InfoLayerData, label: string) => d.legend.find((i) => i.label === label)?.count;
const tileHex = (g: Game, d: InfoLayerData, x: number, z: number): string | null => {
  const i = g.world.idx(x, z) * 4;
  if (!d.tiles[i + 3]) return null;
  return `#${((1 << 24) | (d.tiles[i] << 16) | (d.tiles[i + 1] << 8) | d.tiles[i + 2]).toString(16).slice(1)}`;
};
const paintedRoadTiles = (g: Game, d: InfoLayerData) => {
  let n = 0;
  for (let i = 0; i < g.world.road.length; i++) if (g.world.road[i] && d.tiles[i * 4 + 3]) n++;
  return n;
};
const roadTiles = (g: Game) => g.world.road.reduce((n, t) => n + (t ? 1 : 0), 0);

describe("ulaşım bilgi katmanları", () => {
  it("yol ağı: her yol karesi türünün rengiyle, uzunluklar kare sayısından (1 kare = 100 m)", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    road(g, 2, 10, 21, 10); // 20 kare sokak
    road(g, 2, 20, 11, 20, 3); // 10 kare bulvar
    const d = computeInfoLayer(g.sim, "roads", "health")!;
    expect(tileHex(g, d, 10, 10)).toBe(ROAD_TYPES[1].color);
    expect(tileHex(g, d, 5, 20)).toBe(ROAD_TYPES[3].color);
    expect(tileHex(g, d, 10, 11)).toBeNull();
    expect(count(d, ROAD_TYPES[1].name)).toBe(2);
    expect(count(d, ROAD_TYPES[3].name)).toBe(1);
    expect(d.legend.every((i) => i.unit === "km")).toBe(true);
    expect(paintedRoadTiles(g, d)).toBe(roadTiles(g));
  });

  it("yol bağlantıları: ana ağ, ana ağa bağlı olmayan parça ve yol girişi olmayan yapı ayrı sayılır", () => {
    const g = flatGame({ size: 48, money: 50_000_000 });
    road(g, 2, 10, 21, 10); // 20 kare: ana ağ
    road(g, 30, 30, 37, 30); // 8 kare: ayrı parça
    const onMain = place(g, "house", 6, 9);
    const onPiece = place(g, "house", 33, 29);
    const none = place(g, "house", 40, 2);
    const d = computeInfoLayer(g.sim, "roadLinks", "health")!;
    expect(buildingColor(d, onMain)).toBe(LAYER_COLORS.good);
    expect(buildingColor(d, onPiece)).toBe(LAYER_COLORS.mid);
    expect(buildingColor(d, none)).toBe(LAYER_COLORS.bad);
    expect(count(d, "Ana yol ağı")).toBe(2);
    expect(count(d, "Ana ağa bağlı olmayan yol (1 parça)")).toBe(0.8);
    expect(count(d, "Yapı: ana ağa bağlı")).toBe(1);
    expect(count(d, "Yapı: ayrı bir yol parçasına bağlı")).toBe(1);
    expect(count(d, "Yapı: yol girişi yok")).toBe(1);
    // İki parça birleşince ayrı parça kalmaz.
    road(g, 21, 10, 21, 30);
    road(g, 21, 30, 30, 30);
    const e = computeInfoLayer(g.sim, "roadLinks", "health")!;
    expect(buildingColor(e, onPiece)).toBe(LAYER_COLORS.good);
    expect(e.legend.some((i) => i.label.startsWith("Ana ağa bağlı olmayan yol"))).toBe(false);
  });

  it("trafik yoğunluğu: kare rengi o saatteki akım/kapasite düzeyidir; dört düzey hep lejantta", () => {
    const { g } = busCorridor({ perHome: 30 });
    g.sim.advanceDays(1);
    const hour = 8;
    const d = computeInfoLayer(g.sim, "traffic", "health", { hour })!;
    expect(d.legend.map((i) => i.label)).toEqual(["Akıcı", "Yoğun", "Sıkışık", "Tıkalı"]);
    expect(paintedRoadTiles(g, d)).toBe(roadTiles(g));
    const total = d.legend.reduce((s, i) => s + (i.count ?? 0), 0);
    expect(total).toBeCloseTo(roadTiles(g) / 10, 5);
    // Ana yolun ortasındaki karenin rengi, yol panelinin gösterdiği düzeyle aynı.
    const detail = g.sim.traffic.roadDetail(g.world.idx(30, 10), hour)!;
    expect(detail.dirs[0].flow + detail.dirs[1].flow).toBeGreaterThan(0);
    const level = levelOf(Math.max(detail.dirs[0].ratio, detail.dirs[1].ratio));
    expect(tileHex(g, d, 30, 10)).toBe(TRAFFIC_COLORS[level]);
    // Gece akım düşer: yoğun saatteki düzeyden yüksek olamaz.
    const night = computeInfoLayer(g.sim, "traffic", "health", { hour: 3 })!;
    const n = g.sim.traffic.roadDetail(g.world.idx(30, 10), 3)!;
    expect(n.dirs[0].flow + n.dirs[1].flow).toBeLessThan(detail.dirs[0].flow + detail.dirs[1].flow);
    expect(tileHex(g, night, 30, 10)).toBe(TRAFFIC_COLORS[levelOf(Math.max(n.dirs[0].ratio, n.dirs[1].ratio))]);
  });

  it("yol erişilebilirliği: işe yerleşen konutlar sınırın içinde; yolu olmayan konut ayrı sayılır", () => {
    const { g, homes } = busCorridor({ perHome: 4 });
    const roadless = place(g, "house", 30, 30);
    g.sim.refresh();
    const d = computeInfoLayer(g.sim, "roadAccess", "health")!;
    expect(buildingColor(d, roadless)).toBe(LAYER_COLORS.bad);
    expect(count(d, "Konutun yol girişi yok")).toBe(1);
    for (const h of homes) {
      const c = buildingColor(d, h);
      expect(c).not.toBe(LAYER_COLORS.bad);
      expect(c).not.toBe(LAYER_COLORS.empty);
    }
    // İş yerlerine yakın konut, uzaktakinden daha kötü bir dilimde olamaz.
    const band = (c: string | null) => ["#2fb67c", "#a3d977", "#ffd166", "#ff8f3d"].indexOf(c ?? "");
    expect(band(buildingColor(d, homes[4]))).toBeLessThanOrEqual(band(buildingColor(d, homes[0])));
    // İş yeri yoksa hiçbir konut sınırın içinde görünmez.
    const lone = flatGame({ size: 32, money: 50_000_000 });
    road(lone, 2, 10, 20, 10);
    const h = place(lone, "house", 5, 9);
    const e = computeInfoLayer(lone.sim, "roadAccess", "health")!;
    expect(buildingColor(e, h)).toBe(LAYER_COLORS.empty);
    expect(e.legend.some((i) => i.label === "Çalışan iş yeri yok")).toBe(true);
  });

  it("otobüs hatları: güzergâh hat rengiyle; durağa yürüme mesafesindeki konutlar ve günlük yolcu", () => {
    const { g, homes, west, east } = busCorridor({ perHome: 10 });
    let d = computeInfoLayer(g.sim, "busLines", "health")!;
    expect(d.legend.some((i) => i.label === "Henüz otobüs hattı yok")).toBe(true);
    expect(count(d, "Otobüs durağı")).toBe(3);
    const r = g.createLine({ mode: "bus", stops: [west.id, east.id], loop: false, headway: 10 });
    expect(r.ok).toBe(true);
    g.sim.advanceDays(1);
    const lineObj = [...g.sim.transit.plans().values()][0].line;
    d = computeInfoLayer(g.sim, "busLines", "health")!;
    const color = LINE_COLORS[lineObj.color % LINE_COLORS.length];
    expect(tileHex(g, d, 30, 10)).toBe(color);
    const entry = d.legend.find((i) => i.label === lineObj.name)!;
    expect(entry.unit).toBe("yolcu/gün");
    expect(entry.count).toBe(Math.round(g.sim.transit.lastDay.get(lineObj.id)!.carried));
    expect(entry.count).toBeGreaterThan(0);
    const served = count(d, "Konut: durağa yürüme mesafesinde") ?? 0;
    const unserved = count(d, "Konut: yürüme mesafesinde durak yok") ?? 0;
    expect(served).toBeGreaterThan(0);
    expect(served + unserved).toBe(homes.length);
    // Feribot katmanı otobüs hattını göstermez.
    const f = computeInfoLayer(g.sim, "ferryLines", "health")!;
    expect(f.legend.some((i) => i.label === "Henüz feribot hattı yok")).toBe(true);
    expect(tileHex(g, f, 30, 10)).toBeNull();
  });

  it("hizmet erişim süreleri: konutlar hizmet kapsamının süresiyle; seçili hastane yalnızca ulaştıklarını gösterir", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 2); // türbinler x 2–4; konut ve hastane yan yana dizilerek şebekeye bağlanır
    const near = place(g, "house", 5, 2);
    const hospital = place(g, "hospital", 6, 2);
    const far = place(g, "house", 50, 4);
    const roadless = place(g, "house", 12, 12);
    road(g, 1, 5, 62, 5);
    road(g, 5, 3, 5, 4);
    g.sim.refresh();
    expect(g.sim.city.sims.get(hospital.id)!.active).toBe(true);
    const all = computeInfoLayer(g.sim, "serviceTime", "health")!;
    expect(buildingColor(all, hospital)).toBe(LAYER_COLORS.service);
    expect(buildingColor(all, roadless)).toBe(LAYER_COLORS.bad);
    expect(buildingColor(all, far)).toBe(LAYER_COLORS.empty);
    const nearColor = buildingColor(all, near);
    expect([LAYER_COLORS.empty, LAYER_COLORS.bad]).not.toContain(nearColor);
    expect(g.sim.city.sims.get(near.id)!.access!.serviceTime.health).toBeGreaterThan(0);
    // Hastaneye yoldan ulaşılan kareler boyalı; sınırın ötesindeki yol boyasız.
    expect(tileHex(g, all, 9, 5)).not.toBeNull();
    expect(tileHex(g, all, 60, 5)).toBeNull();

    const focus = computeInfoLayer(g.sim, "serviceTime", "health", { selected: hospital.id })!;
    const reach = g.sim.services.reachOf(hospital.id)!;
    expect(focus.note).toContain("Seçili Hastane");
    expect(reach.homes).toContain(near.id);
    expect(buildingColor(focus, near)).toBe(nearColor);
    expect(buildingColor(focus, far)).toBe(LAYER_COLORS.empty);
    expect(count(focus, "Konut: bu yapının alanı dışında")).toBe(2);
    // Başka türde bir yapı seçiliyse bütün yapılar gösterilir.
    const other = computeInfoLayer(g.sim, "serviceTime", "health", { selected: near.id })!;
    expect(other.note).not.toContain("Seçili");
    expect(hexToRgb(LAYER_COLORS.service)).toHaveLength(3);
  });
});

import { describe, expect, it } from "vitest";
import { BRIDGE_TYPES, minutesPerTile, ROAD_TYPES, roadTypeDef } from "../src/game/catalog/transport";
import { TRANSPORT } from "../src/game/sim/balance";
import { chooseAccess, pointAt } from "../src/game/transport/access";
import { RoadGraph } from "../src/game/transport/RoadGraph";
import { buildTree, carCost, findRoute, legsToRoot, timeToRoot, walkCost } from "../src/game/transport/routing";
import type { Game } from "../src/game/game";
import { channel, flatGame, place, road } from "./helpers";

function graphOf(game: Game): RoadGraph {
  return new RoadGraph(game.world);
}

describe("yol türleri", () => {
  it("beş tür veri tablosundan gelir; kapasite, hız ve bedel artan sırada", () => {
    const order = [2, 1, 3, 4, 5].map((id) => roadTypeDef(id));
    expect(order.map((d) => d.key)).toEqual(["local", "street", "arterial", "boulevard", "highway"]);
    for (let i = 1; i < order.length; i++) {
      expect(order[i].costPerTile).toBeGreaterThan(order[i - 1].costPerTile);
      expect(order[i].speedKmh).toBeGreaterThan(order[i - 1].speedKmh);
      expect(order[i].lanes * order[i].laneCapacity).toBeGreaterThanOrEqual(order[i - 1].lanes * order[i - 1].laneCapacity);
    }
    expect(ROAD_TYPES[5].entrances).toBe(false);
    expect(ROAD_TYPES[5].pedestrians).toBe(false);
    // Eski kayıtlardaki yol (1) şehir yoludur ve Aşama 1 bedelini korur.
    expect(ROAD_TYPES[1].costPerTile).toBe(400);
  });

  it("türüne göre bedel öder; üstünden geçince tür değişir, yükseltme farkı ödenir", () => {
    const g = flatGame({ money: 1_000_000 });
    const start = g.economy.money;
    road(g, 5, 10, 14, 10, 2);
    expect(start - g.economy.money).toBe(10 * ROAD_TYPES[2].costPerTile);
    expect(g.world.road[g.world.idx(8, 10)]).toBe(2);
    const plan = g.planRoad(5, 10, 14, 10, 3);
    expect(plan.ok).toBe(true);
    expect(plan.newTiles).toBe(0);
    expect(plan.changedTiles).toBe(10);
    expect(plan.cost).toBe(10 * (ROAD_TYPES[3].costPerTile - ROAD_TYPES[2].costPerTile));
    road(g, 5, 10, 14, 10, 3);
    expect(g.world.road[g.world.idx(8, 10)]).toBe(3);
    // Küçültme ücretsiz; aynı türü yeniden çizmek reddedilir.
    expect(g.planRoad(5, 10, 14, 10, 2).cost).toBe(0);
    expect(g.planRoad(5, 10, 14, 10, 3).ok).toBe(false);
  });
});

describe("yol grafiği", () => {
  it("kavşakları düğüm, aralarını kesim yapar; uzunluk ve süre karelerden gelir", () => {
    const g = flatGame();
    road(g, 4, 10, 20, 10); // yatay
    road(g, 12, 4, 12, 18); // dikey: (12,10)'da dörtlü kavşak
    const graph = graphOf(g);
    const W = g.world.width;
    const center = graph.nodeAt[10 * W + 12];
    expect(center).toBeGreaterThanOrEqual(0);
    expect(graph.nodeDegree[center]).toBe(4);
    expect(graph.nodeDelay[center]).toBeGreaterThan(0);
    // 4 çıkmaz uç + 1 kavşak, 4 kesim
    expect(graph.nodeCount).toBe(5);
    expect(graph.sectionCount).toBe(4);
    expect(graph.compCount).toBe(1);
    const s = graph.secAt[10 * W + 6];
    expect(s).toBeGreaterThanOrEqual(0);
    expect(graph.secLength[s]).toBe(800); // (4..12) 8 adım × 100 m
    expect(graph.secTime[s]).toBeCloseTo(8 * (6 / 50), 5); // 50 km/sa'te kare 0,12 dk
    expect(graph.secCapacity[s]).toBe(900);
    // Kavşak olmayan iç kareler düğüm değildir
    expect(graph.nodeAt[10 * W + 6]).toBe(-1);
  });

  it("tür sınırında düğüm oluşur; kapalı halka da grafiğe girer", () => {
    const g = flatGame();
    road(g, 4, 10, 10, 10, 1);
    road(g, 11, 10, 16, 10, 3);
    const graph = graphOf(g);
    const W = g.world.width;
    expect(graph.nodeAt[10 * W + 10]).toBeGreaterThanOrEqual(0);
    expect(graph.nodeAt[10 * W + 11]).toBeGreaterThanOrEqual(0);
    const arterial = graph.secAt[10 * W + 14];
    expect(graph.secType[arterial]).toBe(3);
    expect(graph.secCapacity[arterial]).toBe(1800);
    // Halka: 4×4 çerçeve (12 kare) tek düğümlü tek kesimdir.
    const h = flatGame();
    road(h, 5, 5, 8, 5);
    road(h, 8, 5, 8, 8);
    road(h, 8, 8, 5, 8);
    road(h, 5, 8, 5, 5);
    const ring = graphOf(h);
    expect(ring.nodeCount).toBe(1);
    expect(ring.sectionCount).toBe(1);
    expect(ring.secA[0]).toBe(ring.secB[0]);
    expect(ring.chainLength(0)).toBe(13); // 12 kare + başa dönüş
    // 5×5 çerçeve (16 kare) en fazla 12 adımlık kesimlere bölünür: iki eşit parça.
    const h2 = flatGame();
    road(h2, 5, 5, 9, 5);
    road(h2, 9, 5, 9, 9);
    road(h2, 9, 9, 5, 9);
    road(h2, 5, 9, 5, 5);
    const ring2 = graphOf(h2);
    expect(ring2.nodeCount).toBe(2);
    expect(ring2.sectionCount).toBe(2);
    expect([ring2.chainLength(0), ring2.chainLength(1)]).toEqual([9, 9]);
  });

  it("kavşaksız uzun yol eşit kesimlere bölünür; ara düğümde bekleme yok, süre değişmez", () => {
    const g = flatGame({ size: 64 });
    road(g, 2, 10, 32, 10); // 30 adım → 3 × 10
    const graph = graphOf(g);
    expect(graph.sectionCount).toBe(3);
    expect(graph.nodeCount).toBe(4);
    for (let s = 0; s < 3; s++) {
      expect(graph.secLength[s]).toBe(1000);
      expect(TRANSPORT.maxSectionTiles).toBeGreaterThanOrEqual(graph.chainLength(s) - 1);
    }
    for (let n = 0; n < graph.nodeCount; n++) expect(graph.nodeDelay[n]).toBe(0);
    const r = findRoute(graph, pointAt(graph, g.world.idx(2, 10)), pointAt(graph, g.world.idx(32, 10)), carCost(graph));
    expect(r.found).toBe(true);
    expect(r.distance).toBe(3000);
    expect(r.time).toBeCloseTo(30 * minutesPerTile(ROAD_TYPES[1].speedKmh), 4);
  });

  it("silinen yol ağı ikiye böler; ayrı ağlar ayrı bileşendir", () => {
    const g = flatGame();
    road(g, 4, 10, 20, 10);
    expect(graphOf(g).compCount).toBe(1);
    expect(g.removeRoads(12, 10, 12, 10).ok).toBe(true);
    const graph = graphOf(g);
    expect(graph.compCount).toBe(2);
    const W = g.world.width;
    expect(graph.compOfTile(10 * W + 5)).not.toBe(graph.compOfTile(10 * W + 18));
  });

  it("yan yana iki yol kare kare bağlanır; çizim maskesi grafikle aynı kuraldır", () => {
    const g = flatGame();
    road(g, 4, 10, 10, 10);
    road(g, 4, 11, 10, 11);
    const w = g.world;
    expect(w.roadMask(6, 10) & 4).toBe(4);
    const graph = graphOf(g);
    expect(graph.compCount).toBe(1);
    for (let i = 0; i < w.road.length; i++) if (w.road[i]) expect(graph.mask[i]).toBe(w.roadMask(i % w.width, Math.floor(i / w.width)));
  });
});

describe("köprüler", () => {
  it("iki kıyıyı bağlar, grafiğe girer ve rotalarca kullanılır", () => {
    const g = flatGame({ size: 48 });
    channel(g, 20, 26); // 20..25 kareleri su
    road(g, 6, 10, 18, 10);
    road(g, 27, 10, 40, 10);
    expect(graphOf(g).compCount).toBe(2);
    // Su üzerine yol yapılamaz
    expect(g.planRoad(19, 10, 26, 10).ok).toBe(false);
    // Uçtan öteye, karanın üstüne uzanan köprü tabliyesi araziye çarpar
    expect(g.planBridge(18, 10, 28, 10, 1).ok).toBe(false);
    const plan = g.planBridge(18, 10, 27, 10, 1);
    expect(plan.ok).toBe(true);
    expect(plan.span).toBe(8);
    expect(plan.cost).toBe(8 * (BRIDGE_TYPES[1].costPerTile + ROAD_TYPES[1].costPerTile));
    expect(g.buildBridge(18, 10, 27, 10, 1).ok).toBe(true);
    const w = g.world;
    expect(w.bridge[w.idx(22, 10)]).not.toBe(0);
    const graph = graphOf(g);
    expect(graph.compCount).toBe(1);
    const a = pointAt(graph, w.idx(8, 10))!;
    const b = pointAt(graph, w.idx(38, 10))!;
    const r = findRoute(graph, a, b, carCost(graph));
    expect(r.found).toBe(true);
    expect(r.tiles).toContain(w.idx(22, 10));
    expect(r.distance).toBe(30 * 100);
  });

  it("geçersiz köprüleri reddeder: su yok, uç suda, açıklık uzun, düz değil", () => {
    const g = flatGame({ size: 64 });
    channel(g, 20, 26);
    expect(g.planBridge(4, 10, 12, 10, 1).reason).toContain("su yok");
    expect(g.planBridge(22, 10, 30, 10, 1).reason).toContain("karada");
    channel(g, 34, 50); // 33..50 arası kıyı ve 16 karelik boğaz
    expect(g.planBridge(32, 20, 51, 20, 1).reason).toContain("en fazla");
    expect(g.planBridge(32, 20, 51, 20, 3).ok).toBe(true);
    expect(g.planBridge(18, 14, 18, 15, 1).ok).toBe(false);
    // Çapraz sürükleme ana eksene izdüşer: köprü hep düz bir çizgidir
    const diag = g.planBridge(18, 14, 27, 16, 1);
    expect(diag.ok).toBe(true);
    expect(new Set(diag.tiles.map((t) => t.z)).size).toBe(1);
  });

  it("köprü yalnızca kendi ekseninde bağlanır; kaldırılınca bütün açıklık gider", () => {
    const g = flatGame({ size: 48 });
    channel(g, 20, 26);
    road(g, 6, 10, 18, 10);
    road(g, 27, 10, 40, 10);
    expect(g.buildBridge(18, 10, 27, 10, 2).ok).toBe(true);
    const w = g.world;
    expect(w.roadMask(22, 10)).toBe(2 | 8);
    // Köprünün yanındaki kıyı yolu köprüye bağlanmaz
    road(g, 16, 11, 18, 11);
    expect(w.roadMask(18, 11) & 1).toBe(1); // kara ucuyla bağlı
    const before = g.economy.money;
    const r = g.removeRoads(23, 10, 23, 10);
    expect(r.ok).toBe(true);
    for (let x = 19; x <= 26; x++) expect(w.bridge[w.idx(x, 10)]).toBe(0);
    for (let x = 19; x <= 26; x++) expect(w.road[w.idx(x, 10)]).toBe(0);
    // Uçlardaki kara yolları yerinde kalır
    expect(w.road[w.idx(18, 10)]).not.toBe(0);
    expect(w.road[w.idx(27, 10)]).not.toBe(0);
    expect(g.economy.money).toBeGreaterThan(before);
    expect(graphOf(g).compCount).toBe(2);
  });
});

describe("girişler", () => {
  it("yapı ön cephesindeki yoldan giriş alır; otoyol ve köprü giriş vermez", () => {
    const g = flatGame();
    road(g, 4, 10, 20, 10);
    const house = place(g, "house", 8, 9, 0); // ön cephe güneyde (z+1 = 10)
    const graph = graphOf(g);
    const acc = chooseAccess(g.world, graph, house)!;
    expect(acc).not.toBeNull();
    expect(acc.tile).toBe(g.world.idx(8, 10));
    // Otoyol: giriş yok
    const h = flatGame();
    road(h, 4, 10, 20, 10, 5);
    expect(h.checkBuilding("house", 8, 9, 0).roadAccess).toBe(false);
    expect(h.checkBuilding("bus_stop", 8, 9, 0).ok).toBe(false);
  });

  it("köşedeki yapı kopuk bir yol parçası yerine ana ağa bağlanır", () => {
    const g = flatGame();
    road(g, 2, 12, 30, 12); // ana yol (uzun)
    road(g, 9, 8, 9, 9); // kopuk kısa parça, evin önünde (doğu)
    const house = place(g, "house", 8, 11, 1); // ön cephe doğuda: (9,11) — yol yok; arkası/yanı...
    const graph = graphOf(g);
    const acc = chooseAccess(g.world, graph, house)!;
    expect(acc).not.toBeNull();
    expect(graph.compTiles[acc.comp]).toBeGreaterThan(10);
  });
});

describe("rota motoru", () => {
  /** 3×3 bloklu ızgara: yollar x = 4, 12, 20 ve z = 4, 12, 20. */
  function grid(): Game {
    const g = flatGame();
    for (const v of [4, 12, 20]) {
      road(g, 4, v, 20, v);
      road(g, v, 4, v, 20);
    }
    return g;
  }

  it("A* en kısa yolu bulur; süre, mesafe ve kavşak sayısı tutarlıdır", () => {
    const g = grid();
    const graph = graphOf(g);
    const W = g.world.width;
    const a = pointAt(graph, 4 * W + 8)!; // (8,4)
    const b = pointAt(graph, 20 * W + 16)!; // (16,20)
    const r = findRoute(graph, a, b, carCost(graph));
    expect(r.found).toBe(true);
    // Manhattan: |16−8| + |20−4| = 24 adım
    expect(r.distance).toBe(2400);
    expect(r.tiles[0]).toBe(a.tile);
    expect(r.tiles[r.tiles.length - 1]).toBe(b.tile);
    expect(r.tiles.length).toBe(25);
    for (let i = 1; i < r.tiles.length; i++) {
      const p = r.tiles[i - 1];
      const q = r.tiles[i];
      expect(Math.abs((p % W) - (q % W)) + Math.abs(Math.floor(p / W) - Math.floor(q / W))).toBe(1);
    }
    expect(r.junctions).toBeGreaterThanOrEqual(1);
    expect(r.time).toBeGreaterThan(24 * 0.12);
    expect(r.delay).toBe(0);
  });

  it("ağaç süreleri A* süreleriyle aynıdır (her yönden)", () => {
    const g = grid();
    const graph = graphOf(g);
    const W = g.world.width;
    const cost = carCost(graph);
    const root = pointAt(graph, 12 * W + 15)!;
    const tree = buildTree(graph, root, cost);
    for (const t of [4 * W + 5, 20 * W + 4, 9 * W + 12, 12 * W + 13, 4 * W + 20]) {
      const from = pointAt(graph, t)!;
      const r = findRoute(graph, from, root, cost);
      expect(timeToRoot(graph, tree, cost, from)).toBeCloseTo(r.time, 4);
      const legs = legsToRoot(graph, tree, cost, from)!;
      let steps = 0;
      for (const l of legs) steps += Math.abs(l.to - l.from);
      expect(steps * 100).toBe(r.distance);
    }
  });

  it("yol kapanınca alternatif rotayı bulur; bağlantı yoksa nedenini söyler", () => {
    const g = grid();
    const W = g.world.width;
    let graph = graphOf(g);
    const a = () => pointAt(graph, 8 * W + 4)!; // (4,8)
    const b = () => pointAt(graph, 8 * W + 20)!; // (20,8)
    const first = findRoute(graph, a(), b(), carCost(graph));
    expect(first.found).toBe(true);
    // Ortadaki yatay yolu (12,12)–(20,12) ve üst (12,4)–(20,4) kapat: alt yoldan dolanır
    g.removeRoads(16, 12, 16, 12);
    g.removeRoads(16, 4, 16, 4);
    graph = graphOf(g);
    const second = findRoute(graph, a(), b(), carCost(graph));
    expect(second.found).toBe(true);
    expect(second.distance).toBeGreaterThan(first.distance);
    expect(second.tiles).toContain(20 * W + 16);
    // Alt yolu da kapat: hedef artık ayrı bir ağda
    g.removeRoads(16, 20, 16, 20);
    graph = graphOf(g);
    const third = findRoute(graph, a(), b(), carCost(graph));
    expect(third.found).toBe(false);
    expect(third.reason).toBe("differentNetwork");
    expect(findRoute(graph, null, b(), carCost(graph)).reason).toBe("noAccessFrom");
  });

  it("yürüme otoyolu kullanamaz; otomobil kullanır", () => {
    const g = flatGame();
    road(g, 4, 10, 10, 10, 1);
    road(g, 11, 10, 20, 10, 5);
    road(g, 21, 10, 26, 10, 1);
    const graph = graphOf(g);
    const W = g.world.width;
    const a = pointAt(graph, 10 * W + 5)!;
    const b = pointAt(graph, 10 * W + 25)!;
    expect(findRoute(graph, a, b, carCost(graph)).found).toBe(true);
    const walk = findRoute(graph, a, b, walkCost(graph));
    expect(walk.found).toBe(false);
    expect(walk.reason).toBe("noPath");
  });

  it("tıkanıklık çarpanı süreyi uzatır, gecikme ayrıca raporlanır", () => {
    const g = flatGame();
    road(g, 4, 10, 20, 10);
    const graph = graphOf(g);
    const W = g.world.width;
    const factors = new Float32Array(graph.sectionCount * 2).fill(2);
    const a = pointAt(graph, 10 * W + 5)!;
    const b = pointAt(graph, 10 * W + 18)!;
    const free = findRoute(graph, a, b, carCost(graph));
    const slow = findRoute(graph, a, b, carCost(graph, factors), { free: carCost(graph) });
    expect(slow.time).toBeCloseTo(free.time * 2, 5);
    expect(slow.delay).toBeCloseTo(free.time, 5);
  });
});

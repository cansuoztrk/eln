import { describe, expect, it } from "vitest";
import { deserializeGame, exportSave, importSave, serializeGame } from "../src/game/save/serialize";
import { addDraftStop, beginDraftInsert, moveDraftStop, reverseDraft, settleDraft, undoDraftStep, type DraftStops } from "../src/game/transport/lineDraft";
import { draftColor, LINE_COLOR_NAMES, LINE_COLORS, lineColorIndex, nextLineColor } from "../src/game/transport/lines";
import { busCorridor, place, railCorridor } from "./helpers";

/**
 * Hat düzenleyicisi (Aşama 4, §9): durak sırasını değiştirme (oklar ve sürükleme aynı `moveDraftStop`'u
 * çağırır), hattın başına durak ekleme, yönü çevirme ve hat rengi. Araya ekleme ve gece seferleri
 * `line-schedule.test.ts`'te.
 */

function apply(d: DraftStops, patch: Partial<DraftStops> | null): DraftStops {
  expect(patch).not.toBeNull();
  return settleDraft({ ...d, ...patch! });
}

function move(d: DraftStops, from: number, to: number): DraftStops {
  const r = moveDraftStop(d, from, to);
  expect(r.ok, r.ok ? "" : r.message).toBe(true);
  return apply(d, r.ok ? r.patch : null);
}

function add(d: DraftStops, id: number): DraftStops {
  const r = addDraftStop(d, id);
  expect(r.ok, r.message).toBe(true);
  return apply(d, r.ok ? r.patch : null);
}

const draft = (stops: number[], extra: Partial<DraftStops> = {}): DraftStops => ({ stops, waypoints: stops.map(() => []), loop: false, insert: null, ...extra });

describe("hat düzenleyicisi: durak sırası", () => {
  it("durak herhangi bir sıraya taşınır; ilk ya da son sıraya taşımak hattın uçlarını değiştirir", () => {
    let d = draft([1, 2, 3, 4]);
    d = move(d, 0, 2);
    expect(d.stops).toEqual([2, 3, 1, 4]);
    d = move(d, 3, 0);
    expect(d.stops).toEqual([4, 2, 3, 1]);
    // Bir sıra yukarı ve aşağı (okların yaptığı).
    d = move(d, 2, 1);
    expect(d.stops).toEqual([4, 3, 2, 1]);
    d = move(d, 0, 1);
    expect(d.stops).toEqual([3, 4, 2, 1]);
    // Aynı yere taşımak bir şey değiştirmez; olmayan sıra reddedilir.
    expect(move(d, 2, 2).stops).toEqual([3, 4, 2, 1]);
    expect(moveDraftStop(d, -1, 0).ok).toBe(false);
    expect(moveDraftStop(d, 0, 4).ok).toBe(false);
    expect(moveDraftStop(d, 0.5, 1).ok).toBe(false);
  });

  it("taşıma aynı durağı art arda getiremez (halkada son ile ilk durak da komşudur)", () => {
    const d = draft([1, 2, 1, 3]);
    const r = moveDraftStop(d, 1, 3);
    expect(r.ok).toBe(false);
    expect(r.ok ? "" : r.message).toContain("art arda");
    const loop = draft([1, 2, 1, 3], { loop: true });
    expect(moveDraftStop(loop, 3, 1).ok).toBe(false);
    // Geçerli taşıma: aradaki tekrar komşu olmaz.
    expect(moveDraftStop(d, 3, 1).ok).toBe(true);
  });

  it("taşıma araya eklemeyi bitirir; halka halka kalır", () => {
    let d = draft([1, 2, 3, 4], { loop: true });
    d = apply(d, beginDraftInsert(d, 1));
    expect(d.insert).not.toBeNull();
    d = move(d, 0, 3);
    expect(d.insert).toBeNull();
    expect(d.loop).toBe(true);
    expect(d.stops).toEqual([2, 3, 4, 1]);
  });

  it("feribot: iki ucu aynı kalan bacak ara noktalarını korur, yeni bacak ara noktasızdır", () => {
    // Halkayı döndürmek bütün bacakları korur.
    let loop: DraftStops = { stops: [1, 2, 3], waypoints: [[120, 121], [230], [310]], loop: true, insert: null };
    loop = move(loop, 2, 0);
    expect(loop.stops).toEqual([3, 1, 2]);
    expect(loop.waypoints).toEqual([[310], [120, 121], [230]]);
    // Gidiş-dönüş: 1 sona taşınınca 4 → 1 yeni bacaktır.
    let line: DraftStops = { stops: [1, 2, 3, 4], waypoints: [[12], [23], [34], [99]], loop: false, insert: null };
    line = move(line, 0, 3);
    expect(line.stops).toEqual([2, 3, 4, 1]);
    expect(line.waypoints).toEqual([[23], [34], [], []]);
    // Ters yönde geçilen bacağın ara noktaları ters sırayla gelir.
    let swap: DraftStops = { stops: [1, 2, 3], waypoints: [[120, 121], [230, 231], []], loop: false, insert: null };
    swap = move(swap, 1, 0);
    expect(swap.stops).toEqual([2, 1, 3]);
    expect(swap.waypoints).toEqual([[121, 120], [], []]);
  });
});

describe("hat düzenleyicisi: başa ekleme ve yön", () => {
  it("gidiş-dönüşte hattın başına durak eklenir; geri al sırayla geri alır", () => {
    let d: DraftStops = { stops: [1, 2, 3], waypoints: [[12], [23], []], loop: false, insert: null };
    d = apply(d, beginDraftInsert(d, -1));
    expect(d.insert).toEqual({ at: 0, added: 0 });
    // İlk durak başa eklenemez (art arda gelir).
    expect(addDraftStop(d, 1).ok).toBe(false);
    d = add(d, 9);
    expect(d.stops).toEqual([9, 1, 2, 3]);
    expect(d.waypoints).toEqual([[], [12], [23], []]);
    expect(d.insert).toEqual({ at: 1, added: 1 });
    // Sıradaki seçim yeni ilk duraktan sonra girer.
    d = add(d, 8);
    expect(d.stops).toEqual([9, 8, 1, 2, 3]);
    d = apply(d, undoDraftStep(d));
    expect(d.stops).toEqual([9, 1, 2, 3]);
    d = apply(d, undoDraftStep(d));
    expect(d.stops).toEqual([1, 2, 3]);
    expect(d.waypoints).toEqual([[12], [23], []]);
    expect(d.insert).toEqual({ at: 0, added: 0 });
    d = apply(d, undoDraftStep(d));
    expect(d.insert).toBeNull();
    // Tek duraklı taslakta da başa eklenir.
    let one = draft([5]);
    one = apply(one, beginDraftInsert(one, -1));
    one = add(one, 6);
    expect(one.stops).toEqual([6, 5]);
  });

  it("halkada başa ekleme yoktur (son ile ilk durağın arası aynı yerdir); hat halka olursa başa ekleme biter", () => {
    expect(beginDraftInsert(draft([1, 2, 3], { loop: true }), -1)).toBeNull();
    expect(beginDraftInsert(draft([]), -1)).toBeNull();
    let d = draft([1, 2, 3]);
    d = apply(d, beginDraftInsert(d, -1));
    d = apply(d, { loop: true });
    expect(d.insert).toBeNull();
  });

  it("yönü çevirmek durakları ve ara noktaları ters sıraya koyar", () => {
    expect(reverseDraft(draft([1]))).toBeNull();
    let d: DraftStops = { stops: [1, 2, 3], waypoints: [[120, 121], [230, 231], [999]], loop: false, insert: { at: 1, added: 0 } };
    d = apply(d, reverseDraft(d));
    expect(d.stops).toEqual([3, 2, 1]);
    expect(d.waypoints).toEqual([[231, 230], [121, 120], []]);
    expect(d.insert).toBeNull();
    let loop: DraftStops = { stops: [1, 2, 3, 4], waypoints: [[120, 121], [230, 231], [340, 341], [410, 411]], loop: true, insert: null };
    loop = apply(loop, reverseDraft(loop));
    expect(loop.stops).toEqual([4, 3, 2, 1]);
    expect(loop.waypoints).toEqual([[341, 340], [231, 230], [121, 120], [411, 410]]);
    // İki kez çevirmek ilk hâline döndürür.
    loop = apply(loop, reverseDraft(loop));
    expect(loop.stops).toEqual([1, 2, 3, 4]);
    expect(loop.waypoints).toEqual([[120, 121], [230, 231], [340, 341], [410, 411]]);
  });
});

describe("hat düzenleyicisi: hat rengi", () => {
  it("renk dizini aralıkta tutulur; seçilmeyen renk hat numarasına göre sıradadır", () => {
    expect(LINE_COLOR_NAMES.length).toBe(LINE_COLORS.length);
    expect(lineColorIndex(3)).toBe(3);
    expect(lineColorIndex(LINE_COLORS.length + 2)).toBe(2);
    expect(lineColorIndex(-1)).toBe(LINE_COLORS.length - 1);
    expect(lineColorIndex(1.5)).toBe(0);
    expect(lineColorIndex("2")).toBe(0);
    expect(nextLineColor(1)).toBe(0);
    expect(nextLineColor(LINE_COLORS.length + 1)).toBe(0);
    const transit = { nextLineId: 4, lineOf: (id: number) => (id === 7 ? { color: 5 } : null) };
    expect(draftColor({ color: null, editing: null }, transit)).toBe(3);
    expect(draftColor({ color: 6, editing: null }, transit)).toBe(6);
    expect(draftColor({ color: null, editing: 7 }, transit)).toBe(5);
  });

  it("hat seçilen renkle kurulur, düzenlemede rengi değişir, renk kayıtla korunur", () => {
    const c = busCorridor();
    const g = c.g;
    const auto = g.createLine({ mode: "bus", stops: [c.west.id, c.east.id], loop: false });
    expect(auto.ok, auto.message).toBe(true);
    expect(auto.line!.color).toBe(nextLineColor(auto.line!.id));
    const r = g.createLine({ mode: "bus", stops: [c.east.id, c.west.id], loop: false, color: 5 });
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    expect(g.sim.transit.lineOf(id)!.color).toBe(5);
    const money = g.economy.money;
    const v = g.sim.transit.version;
    const u = g.updateLine(id, { color: 2 });
    expect(u.ok, u.message).toBe(true);
    expect(g.sim.transit.lineOf(id)!.color).toBe(2);
    expect(g.sim.transit.version).toBeGreaterThan(v);
    expect(g.economy.money).toBe(money);
    // Yalnızca renk değişti: duraklar, ad ve sefer aralığı aynı.
    expect(g.sim.transit.lineOf(id)!.stops).toEqual([c.east.id, c.west.id]);
    // Kayıt: renk korunur.
    const back = deserializeGame(importSave(exportSave(serializeGame(g, null)))).game;
    expect(back.sim.transit.lineOf(id)!.color).toBe(2);
    expect(back.sim.transit.lineOf(auto.line!.id)!.color).toBe(auto.line!.color);
  });
});

describe("hat düzenleyicisi: gerçek tramvay hattında", () => {
  it("yön çevrilince ve durak başa taşınınca hat yeni sırayla çalışır", () => {
    const c = railCorridor();
    const { g, tramWest: W, tramEast: E } = c;
    const M = place(g, "tram_stop", 27, 11, 2);
    g.sim.refresh();
    const r = g.createLine({ mode: "tram", stops: [W.id, M.id, E.id], loop: false, vehicles: 2, headway: 10 });
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    g.sim.ensureFresh();
    const before = g.sim.transit.planOf(id)!;
    expect(before.ok).toBe(true);

    // Oturumun yaptığı gibi: taslakta yön çevrilir, hat güncellenir.
    let d = draft([W.id, M.id, E.id]);
    d = apply(d, reverseDraft(d));
    expect(g.updateLine(id, { stops: d.stops, waypoints: d.waypoints, loop: d.loop }).ok).toBe(true);
    g.sim.ensureFresh();
    const rev = g.sim.transit.planOf(id)!;
    expect(rev.ok).toBe(true);
    expect(rev.legs.map((l) => [l.from, l.to])).toEqual([
      [E.id, M.id],
      [M.id, W.id],
      [W.id, M.id],
      [M.id, E.id],
    ]);
    // Aynı raylar, aynı duraklar: tur süresi değişmez.
    expect(rev.cycle).toBeCloseTo(before.cycle, 6);

    // Raylı hatta tren ara durakta geri dönemez: düz hatta M'yi başa taşımak (M → E → W) E'de geri
    // dönmeyi gerektirir. Düzenleme reddedilir, hat eski sırasıyla çalışmayı sürdürür.
    const bad = move(d, 1, 0);
    expect(bad.stops).toEqual([M.id, E.id, W.id]);
    const um = g.updateLine(id, { stops: bad.stops, waypoints: bad.waypoints, loop: bad.loop });
    expect(um.ok).toBe(false);
    expect(um.message).toContain("tren bir virajı dönemiyor");
    g.sim.ensureFresh();
    expect(g.sim.transit.lineOf(id)!.stops).toEqual([E.id, M.id, W.id]);
    expect(g.sim.transit.planOf(id)!.ok).toBe(true);
  });

  it("otobüs hattında son durak başa taşınınca hat yeni başlangıçtan kalkar", () => {
    const c = busCorridor();
    const g = c.g;
    const r = g.createLine({ mode: "bus", stops: [c.west.id, c.mid.id, c.east.id], loop: false });
    expect(r.ok, r.message).toBe(true);
    const id = r.line!.id;
    let d = draft([c.west.id, c.mid.id, c.east.id]);
    d = move(d, 2, 0);
    expect(d.stops).toEqual([c.east.id, c.west.id, c.mid.id]);
    const u = g.updateLine(id, { stops: d.stops, waypoints: d.waypoints, loop: d.loop });
    expect(u.ok, u.message).toBe(true);
    g.sim.ensureFresh();
    const plan = g.sim.transit.planOf(id)!;
    expect(plan.ok).toBe(true);
    expect(plan.order.seq[0]).toBe(c.east.id);
    expect(plan.legs.map((l) => [l.from, l.to])).toEqual([
      [c.east.id, c.west.id],
      [c.west.id, c.mid.id],
      [c.mid.id, c.west.id],
      [c.west.id, c.east.id],
    ]);
  });
});

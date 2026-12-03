import { describe, expect, it } from "vitest";
import { buildingColor, computeInfoLayer, hexToRgb, INFO_LAYERS, LAYER_COLORS, type InfoLayerData } from "../src/game/sim/overlays";
import type { Game } from "../src/game/game";
import type { Building } from "../src/game/world/world";
import { flatGame, line, people, place, road } from "./helpers";

/** Lejanttaki bir öğenin sayısı (öğe yoksa undefined: sıfır sayılı durumlar gösterilmez). */
const count = (d: InfoLayerData, label: string) => d.legend.find((i) => i.label === label)?.count;
const tileRgb = (g: Game, d: InfoLayerData, x: number, z: number) => {
  const i = g.world.idx(x, z) * 4;
  return [d.tiles[i], d.tiles[i + 1], d.tiles[i + 2]];
};
const tileAlpha = (g: Game, d: InfoLayerData, x: number, z: number) => d.tiles[g.world.idx(x, z) * 4 + 3];

/** Elektrik ve su: iki türbin ve bitişik pompa (yapılar şebekeyi birbirine taşır). */
function utilities(g: Game, x: number, z: number) {
  place(g, "wind_turbine", x, z);
  place(g, "wind_turbine", x + 1, z);
  place(g, "water_pump", x, z + 1);
}

const happinessStep = (g: Game, b: Building) => {
  const h = Math.round(g.sim.city.sims.get(b.id)!.happiness!);
  return h < 35 ? 0 : h < 55 ? 1 : h < 75 ? 2 : 3;
};

describe("bilgi katmanları", () => {
  it("normal görünümün verisi yoktur; her katman tam boy kare dizisi, not ve simgeli lejant üretir", () => {
    const g = flatGame();
    place(g, "house", 10, 10);
    expect(computeInfoLayer(g.sim, "none", "health")).toBeNull();
    for (const l of INFO_LAYERS) {
      const d = computeInfoLayer(g.sim, l.id, "health")!;
      expect(d.id).toBe(l.id);
      expect(d.tiles.length).toBe(g.world.width * g.world.height * 4);
      expect(d.note.length).toBeGreaterThan(20);
      expect(d.legend.length).toBeGreaterThan(0);
      // Renk tek başına anlam taşımaz: her öğenin metni ve simgesi var.
      for (const i of d.legend) {
        expect(i.label.length).toBeGreaterThan(2);
        expect(i.icon).toBeTruthy();
        expect(i.color).toMatch(/^#[0-9a-f]{6}$/);
      }
    }
  });

  it("elektrik katmanı: bağsız, bağlı ve kesintideki yapıları ve hat karelerini gerçek durumdan sayar", () => {
    const g = flatGame({ money: 50_000_000 });
    const house = place(g, "house", 10, 2);
    let d = computeInfoLayer(g.sim, "power", "health")!;
    expect(count(d, "Şebekeye bağlı değil")).toBe(1);
    expect(count(d, "Elektriği var")).toBeUndefined();
    expect(buildingColor(d, house)).toBe(LAYER_COLORS.unconnected);

    const turbine = place(g, "wind_turbine", 2, 2);
    line(g, "power", 3, 2, 9, 2);
    d = computeInfoLayer(g.sim, "power", "health")!;
    expect(count(d, "Elektriği var")).toBe(1);
    expect(count(d, "Şebekeye bağlı değil")).toBeUndefined();
    expect(count(d, "Santral (çalışıyor)")).toBe(1);
    expect(buildingColor(d, turbine)).toBe(LAYER_COLORS.producer);
    expect(buildingColor(d, house)).toBe(LAYER_COLORS.served);
    expect(count(d, "Hat (santrale bağlı)")).toBe(7);
    expect(count(d, "Hat (santrale ulaşmıyor)")).toBe(0);
    expect(tileRgb(g, d, 5, 2)).toEqual(hexToRgb(LAYER_COLORS.line));
    expect(tileAlpha(g, d, 5, 5)).toBe(0); // hat olmayan kare boyanmaz

    // Santrale ulaşmayan kopuk hat ayrı renkte sayılır.
    line(g, "power", 20, 20, 23, 20);
    d = computeInfoLayer(g.sim, "power", "health")!;
    expect(count(d, "Hat (santrale ulaşmıyor)")).toBe(4);
    expect(tileRgb(g, d, 21, 20)).toEqual(hexToRgb(LAYER_COLORS.lineDim));
  });

  it("elektrik katmanı: üretim yetmeyince kesilen yapılar 'kesinti' olarak sayılır", () => {
    const g = flatGame({ money: 50_000_000 });
    place(g, "wind_turbine", 2, 2);
    const towers: Building[] = [];
    for (let i = 0; i < 6; i++) towers.push(place(g, "skyscraper", 3 + i * 2, 2));
    const d = computeInfoLayer(g.sim, "power", "health")!;
    // 2500 kW altı gökdelenin 2520 kW talebine yetmez: en yeni gökdelen kesilir.
    expect(count(d, "Kesinti: üretim yetmiyor")).toBe(1);
    expect(count(d, "Elektriği var")).toBe(5);
    expect(buildingColor(d, towers[5])).toBe(LAYER_COLORS.outage);
  });

  it("su katmanı: elektriksiz pompa durmuş görünür; elektrik gelince çalışır ve konutu besler", () => {
    const g = flatGame({ money: 50_000_000 });
    const pump = place(g, "water_pump", 2, 2); // 2×2: x 2–3
    const house = place(g, "house", 4, 2); // pompaya bitişik
    let d = computeInfoLayer(g.sim, "water", "health")!;
    expect(buildingColor(d, pump)).toBe(LAYER_COLORS.stopped);
    expect(count(d, "Tesis durdu (elektriği yok)")).toBe(1);
    expect(count(d, "Su tesisi (çalışıyor)")).toBeUndefined();
    expect(count(d, "Su yetmiyor")).toBe(1); // tesise bağlı ama tesis su vermiyor

    place(g, "wind_turbine", 1, 2); // pompaya bitişik türbin
    d = computeInfoLayer(g.sim, "water", "health")!;
    expect(buildingColor(d, pump)).toBe(LAYER_COLORS.waterProducer);
    expect(count(d, "Su tesisi (çalışıyor)")).toBe(1);
    expect(count(d, "Suyu var")).toBe(1);
    expect(buildingColor(d, house)).toBe(LAYER_COLORS.watered);

    // Borular yalnızca bu katmanda görünür; tesise bağlı olanlar ayrı sayılır.
    line(g, "water", 5, 2, 8, 2);
    d = computeInfoLayer(g.sim, "water", "health")!;
    expect(count(d, "Boru (tesise bağlı)")).toBe(4);
    expect(tileRgb(g, d, 6, 2)).toEqual(hexToRgb(LAYER_COLORS.pipe));
  });

  it("kapsam katmanı: yolla süre sınırı içindeki konut iyi, dışındaki kapsam dışında; süre yol üzerinden ölçülür", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 2);
    const near = place(g, "house", 4, 2);
    const hospital = place(g, "hospital", 5, 2); // yarıçap 18 → yol üzerinden 4,68 dk
    const far = place(g, "house", 50, 4); // yolla ~44 kare
    road(g, 1, 5, 62, 5);
    road(g, 4, 3, 4, 4);
    const d = computeInfoLayer(g.sim, "coverage", "health")!;
    expect(d.note).toContain("yol üzerinden");
    expect(d.smooth).toBe(true);
    expect(buildingColor(d, hospital)).toBe(LAYER_COLORS.service);
    expect(count(d, "Hizmet yapısı")).toBe(1);
    expect(count(d, "Konut: kapsam iyi")).toBe(1);
    expect(count(d, "Konut: kapsam dışında")).toBe(1);
    expect(buildingColor(d, near)).toBe(LAYER_COLORS.good);
    expect(buildingColor(d, far)).toBe(LAYER_COLORS.empty);
    expect(tileAlpha(g, d, 10, 5)).toBeGreaterThan(0);
    expect(tileAlpha(g, d, 55, 5)).toBe(0);
    // Yolun geçmediği kare, hastaneye kuş uçuşu yakın olsa da boyanmaz.
    expect(tileAlpha(g, d, 10, 3)).toBe(0);

    // Başka bir hizmet seçilince bu hastane sayılmaz.
    const school = computeInfoLayer(g.sim, "coverage", "primary")!;
    expect(count(school, "Hizmet yapısı")).toBeUndefined();
    expect(count(school, "Konut: kapsam dışında")).toBe(2);
  });

  it("doluluk, yoğunluk ve mutluluk katmanları yalnızca konutları boyar; boş konut ayrı sayılır", () => {
    const g = flatGame({ money: 50_000_000 });
    utilities(g, 2, 2);
    const home = place(g, "house", 4, 2); // türbine bitişik
    const dark = place(g, "house", 30, 30); // elektriği ve suyu yok
    g.sim.advanceDays(3);
    const n = people(g, home);
    expect(n).toBeGreaterThan(0);
    expect(people(g, dark)).toBe(0);

    const occ = computeInfoLayer(g.sim, "occupancy", "health")!;
    expect(occ.buildings.size).toBe(2); // türbin ve pompa boyanmaz
    expect(buildingColor(occ, dark)).toBe(LAYER_COLORS.outage);
    expect(count(occ, "Kullanılamıyor (elektrik ya da su yok)")).toBe(1);
    const ratio = n / 4;
    const label = ratio >= 0.95 ? "Dolu (%95 ve üstü)" : ratio >= 0.5 ? "Doluyor (%50–94)" : "Az dolu (%50'nin altı)";
    expect(count(occ, label)).toBe(1);

    const den = computeInfoLayer(g.sim, "density", "health")!;
    expect(count(den, "Seyrek (kare başına 5 kişiye kadar)")).toBe(1); // 1 karede en çok 4 kişi
    expect(count(den, "Boş konut")).toBe(1);
    expect(buildingColor(den, home)).toBe(LAYER_COLORS.density[0]);

    const hap = computeInfoLayer(g.sim, "happiness", "health")!;
    expect(count(hap, "Boş konut")).toBe(1);
    expect(buildingColor(hap, dark)).toBe(LAYER_COLORS.empty);
    expect(buildingColor(hap, home)).toBe(LAYER_COLORS.happiness[happinessStep(g, home)]);
    const counted = hap.legend.reduce((sum, i) => sum + (i.count ?? 0), 0);
    expect(counted).toBe(2);
  });

  it("haritadaki her yapı rengi lejantta sayılı bir öğenin rengidir (harita ile lejant çelişmez)", () => {
    const g = flatGame({ size: 64, money: 50_000_000 });
    utilities(g, 2, 2);
    place(g, "house", 4, 2);
    place(g, "hospital", 5, 2);
    place(g, "primary_school", 9, 2);
    place(g, "house", 30, 3);
    place(g, "apartment", 40, 40);
    line(g, "power", 20, 20, 25, 20);
    g.sim.advanceDays(2);
    for (const l of INFO_LAYERS) {
      for (const service of ["health", "primary"] as const) {
        const d = computeInfoLayer(g.sim, l.id, service)!;
        const legendColors = new Set(d.legend.filter((i) => (i.count ?? 0) > 0 && i.unit === undefined).map((i) => i.color));
        for (const b of g.world.buildings.values()) {
          const c = buildingColor(d, b);
          if (!c) continue;
          expect(legendColors, `${l.id}/${service}: ${b.defId} rengi ${c} lejantta yok`).toContain(c);
        }
        // Lejanttaki yapı sayıları haritadaki boyalı yapıların sayısıyla aynı.
        const counted = d.legend.filter((i) => i.unit === undefined).reduce((sum, i) => sum + (i.count ?? 0), 0);
        expect(counted, `${l.id}/${service} lejant toplamı`).toBe(d.buildings.size);
      }
    }
  });

  it("nüfus yokken mutluluk katmanı hiçbir konutu mutlu göstermez", () => {
    const g = flatGame();
    const a = place(g, "house", 4, 4);
    const b = place(g, "house", 8, 4);
    const d = computeInfoLayer(g.sim, "happiness", "health")!;
    expect(d.legend.map((i) => i.label)).toEqual(["Boş konut"]);
    expect(count(d, "Boş konut")).toBe(2);
    expect(buildingColor(d, a)).toBe(LAYER_COLORS.empty);
    expect(buildingColor(d, b)).toBe(LAYER_COLORS.empty);
  });
});

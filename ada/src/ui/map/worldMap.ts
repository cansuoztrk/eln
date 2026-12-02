import { TERRAIN_HEX, WATER } from "../../engine/palette";
import { BUILDINGS_BY_ID, CATEGORIES, type CategoryId } from "../../game/catalog/buildings";
import { SEA_LEVEL, type World } from "../../game/world/world";

/**
 * Dünyanın 2B haritası: mini harita, kayıt önizlemesi ve yeni oyun önizlemesi aynı
 * çizimi kullanır. Her kare bir piksel; renkler oyunun kendi paletinden gelir.
 */

type RGB8 = [number, number, number];

function hex8(h: string): RGB8 {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const TERRAIN8 = TERRAIN_HEX.map((row) => row.map(hex8));
const DEEP = hex8(WATER.deep);
const MID = hex8(WATER.mid);
const SHALLOW = hex8(WATER.shallow);
const LAGOON = hex8(WATER.lagoon);
const ROAD = hex8("#41454c");
const FOREST_TINT = hex8("#2f6b2c");
const CATEGORY8 = new Map<CategoryId, RGB8>(CATEGORIES.map((c) => [c.id, hex8(c.color)]));
export const MAP_OCEAN = "#0a3554";

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

function mixInto(out: number[], a: RGB8 | number[], b: RGB8, t: number): void {
  out[0] = a[0] + (b[0] - a[0]) * t;
  out[1] = a[1] + (b[1] - a[1]) * t;
  out[2] = a[2] + (b[2] - a[2]) * t;
}

/** Dünyayı RGBA piksellerine çizer (genişlik × yükseklik). */
export function renderWorldPixels(world: World, data: Uint8ClampedArray): void {
  const W = world.width;
  const H = world.height;
  const c = [0, 0, 0];
  const tmp = [0, 0, 0];
  const catOf = new Map<number, RGB8>();
  for (const b of world.buildings.values()) {
    const def = BUILDINGS_BY_ID.get(b.defId);
    const base = (def && CATEGORY8.get(def.category)) ?? ([200, 200, 200] as RGB8);
    // Yapılar zeminden ayrılsın diye biraz koyulaştırılır.
    catOf.set(b.id, [base[0] * 0.82, base[1] * 0.82, base[2] * 0.82]);
  }
  for (let z = 0; z < H; z++) {
    for (let x = 0; x < W; x++) {
      const i = z * W + x;
      const avg = world.tileAvg(x, z);
      if (avg < SEA_LEVEL) {
        const d = -avg;
        mixInto(c, LAGOON, SHALLOW, smooth(0, 0.7, d));
        mixInto(tmp, c, MID, smooth(0.7, 2.4, d));
        mixInto(c, tmp, DEEP, smooth(2.4, 6, d));
      } else {
        const region = world.regions[world.region[i]];
        const base = TERRAIN8[region?.biome ?? 0][world.terrain[i]] ?? TERRAIN8[0][1];
        c[0] = base[0];
        c[1] = base[1];
        c[2] = base[2];
        if (world.treeCount[i]) mixInto(c, c, FOREST_TINT, Math.min(0.55, world.treeCount[i] * 0.2));
        // Kuzeybatıdan aydınlatma: yamaçlar haritada da okunur.
        const hx = world.tileAvg(Math.max(0, x - 1), Math.max(0, z - 1));
        const hy = world.tileAvg(Math.min(W - 1, x + 1), Math.min(H - 1, z + 1));
        const shade = Math.min(1.28, Math.max(0.68, 1 + (hx - hy) * 0.35 + avg * 0.012));
        c[0] *= shade;
        c[1] *= shade;
        c[2] *= shade;
        if (avg < 0.08) mixInto(c, c, LAGOON, 0.25);
      }
      const occ = world.occupant[i];
      if (occ) {
        const col = catOf.get(occ);
        if (col) {
          c[0] = col[0];
          c[1] = col[1];
          c[2] = col[2];
        }
      } else if (world.road[i]) {
        c[0] = ROAD[0];
        c[1] = ROAD[1];
        c[2] = ROAD[2];
      }
      if (!world.regions[world.region[i]]?.unlocked) {
        const l = c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114;
        c[0] = c[0] * 0.45 + (l * 0.9 + 22) * 0.55;
        c[1] = c[1] * 0.45 + (l * 0.95 + 28) * 0.55;
        c[2] = c[2] * 0.45 + (l + 40) * 0.55;
      }
      const o = i * 4;
      data[o] = c[0];
      data[o + 1] = c[1];
      data[o + 2] = c[2];
      data[o + 3] = 255;
    }
  }
}

/** Kare başına bir piksellik harita görüntüsü (tuvalde tutulur, gerektiğinde yenilenir). */
export class WorldMapImage {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly image: ImageData;

  constructor(readonly world: World) {
    this.canvas = document.createElement("canvas");
    this.canvas.width = world.width;
    this.canvas.height = world.height;
    const ctx = this.canvas.getContext("2d");
    if (!ctx) throw new Error("2B çizim bağlamı alınamadı");
    this.ctx = ctx;
    this.image = ctx.createImageData(world.width, world.height);
    this.redraw();
  }

  redraw(): void {
    renderWorldPixels(this.world, this.image.data);
    this.ctx.putImageData(this.image, 0, 0);
  }
}

/** Döndürülmüş harita ile dünya koordinatı arasındaki dönüşüm. */
export interface MapTransform {
  size: number;
  k: number;
  cos: number;
  sin: number;
  cx: number;
  cz: number;
}

/**
 * Haritayı kameranın baktığı yöne göre döndürür: ekranda yukarısı neresiyse mini
 * haritada da orası yukarıdadır.
 */
export function mapTransform(world: World, size: number, azimuth: number, fill = 0.98): MapTransform {
  const k = (size * fill) / (Math.max(world.width, world.height) * Math.SQRT2);
  return { size, k, cos: Math.cos(azimuth), sin: Math.sin(azimuth), cx: world.width / 2, cz: world.height / 2 };
}

export function worldToMap(t: MapTransform, x: number, z: number): [number, number] {
  const dx = x - t.cx;
  const dz = z - t.cz;
  return [t.size / 2 + t.k * (dx * t.cos - dz * t.sin), t.size / 2 + t.k * (dx * t.sin + dz * t.cos)];
}

export function mapToWorld(t: MapTransform, mx: number, my: number): [number, number] {
  const dx = (mx - t.size / 2) / t.k;
  const dy = (my - t.size / 2) / t.k;
  return [t.cx + dx * t.cos + dy * t.sin, t.cz - dx * t.sin + dy * t.cos];
}

/** Görüntüyü dönüşümle çizer (bağlamın mevcut ölçeği korunur). */
export function drawMap(ctx: CanvasRenderingContext2D, image: CanvasImageSource, t: MapTransform): void {
  ctx.save();
  ctx.fillStyle = MAP_OCEAN;
  ctx.fillRect(0, 0, t.size, t.size);
  ctx.transform(t.k * t.cos, t.k * t.sin, -t.k * t.sin, t.k * t.cos, t.size / 2 - t.k * (t.cx * t.cos - t.cz * t.sin), t.size / 2 - t.k * (t.cx * t.sin + t.cz * t.cos));
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0);
  ctx.restore();
}

/** Kayıt listesinde gösterilen küçük önizleme (JPEG veri adresi). */
export function previewDataUrl(world: World, azimuth: number, size = 176): string {
  try {
    const img = new WorldMapImage(world);
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    drawMap(ctx, img.canvas, mapTransform(world, size, azimuth, 1.02));
    return canvas.toDataURL("image/jpeg", 0.84);
  } catch {
    return "";
  }
}

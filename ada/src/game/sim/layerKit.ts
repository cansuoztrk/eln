/**
 * Bilgi katmanlarının ortak yapı taşları: lejant öğeleri, renkler ve kare boyama. Şehir
 * katmanları (`overlays.ts`) ve ulaşım katmanları (`transportLayers.ts`) aynı parçaları kullanır.
 */
import type { InfoLayerId } from "./overlays";

/** Lejant simgesi: renk körlüğünde de ayırt edilebilsin diye her durumun bir işareti var. */
export type LegendIcon = "check" | "cross" | "dash" | "bolt" | "drop" | "tank" | "pause" | "line" | "pipe" | "dot" | "star" | "home";

export interface LegendItem {
  color: string;
  label: string;
  icon: LegendIcon;
  /** O durumdaki yapı (ya da kare) sayısı; sayılamayan öğelerde null. */
  count: number | null;
  unit?: string;
}

export interface InfoLayerData {
  id: InfoLayerId;
  /** Kare başına RGBA (sRGB, 0–255). Alfa 0: kare boyanmaz (yalnızca soluklaşır). */
  tiles: Uint8Array;
  /** Yapı kimliği → [r, g, b, a] (sRGB, 0–255). Listede olmayan yapı soluk görünür. */
  buildings: Map<number, [number, number, number, number]>;
  legend: LegendItem[];
  /** Kareler yumuşak geçişle çizilsin mi (kapsam ve yoğunluk). */
  smooth: boolean;
  /** Katmanın neyi gösterdiğine dair kısa not. */
  note: string;
}

export const LAYER_COLORS = {
  producer: "#ffd166",
  stopped: "#c9733a",
  served: "#58d68d",
  outage: "#ff5d5d",
  unconnected: "#9aa3ad",
  line: "#4cc9f0",
  lineDim: "#2f6f80",
  waterProducer: "#3a86ff",
  tower: "#8ecae6",
  watered: "#2ec4b6",
  pipe: "#3a86ff",
  pipeDim: "#2d5a7a",
  service: "#b48cff",
  good: "#58d68d",
  mid: "#ffd166",
  bad: "#ff5d5d",
  empty: "#9aa3ad",
  density: ["#ffe8a3", "#ffc15e", "#ff8f3d", "#e8553a"],
  occupancy: ["#ffd166", "#8bd17c", "#2fb67c"],
  happiness: ["#ff5d5d", "#ffd166", "#a3d977", "#2fb67c"],
} as const;

export type RGBA = [number, number, number, number];

export function hexToRgb(hex: string): [number, number, number] {
  const v = parseInt(hex.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}

export function rgba(hex: string, alpha = 1): RGBA {
  const [r, g, b] = hexToRgb(hex);
  return [r, g, b, Math.round(alpha * 255)];
}

export function mixHex(a: string, b: string, t: number): [number, number, number] {
  const x = hexToRgb(a);
  const y = hexToRgb(b);
  return [0, 1, 2].map((i) => Math.round(x[i] + (y[i] - x[i]) * t)) as [number, number, number];
}

/** 0–1 değerini kırmızı → sarı → yeşil rampasına çevirir. */
export function rampColor(v: number): [number, number, number] {
  const t = Math.max(0, Math.min(1, v));
  return t < 0.5 ? mixHex(LAYER_COLORS.bad, LAYER_COLORS.mid, t / 0.5) : mixHex(LAYER_COLORS.mid, LAYER_COLORS.good, (t - 0.5) / 0.5);
}

export class Counter {
  private readonly counts = new Map<string, number>();
  add(key: string, n = 1): void {
    this.counts.set(key, (this.counts.get(key) ?? 0) + n);
  }
  get(key: string): number {
    return this.counts.get(key) ?? 0;
  }
}

export function paintTile(tiles: Uint8Array, i: number, c: readonly number[], alpha: number): void {
  tiles[i * 4] = c[0];
  tiles[i * 4 + 1] = c[1];
  tiles[i * 4 + 2] = c[2];
  tiles[i * 4 + 3] = Math.round(alpha * 255);
}

export function item(color: string, label: string, icon: LegendIcon, count: number | null, unit?: string): LegendItem {
  return unit ? { color, label, icon, count, unit } : { color, label, icon, count };
}

/** Sayısı sıfır olan yapı durumları lejantta gösterilmez (ama hat/boru öğeleri hep durur). */
export function visible(items: LegendItem[]): LegendItem[] {
  return items.filter((i) => i.count === null || i.count > 0);
}


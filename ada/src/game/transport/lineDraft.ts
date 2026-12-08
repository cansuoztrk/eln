import { TRANSIT } from "../sim/balance";

/**
 * Hat taslağında durak ve ara nokta düzenleme (hat aracı ve panel aynı kuralları kullanır).
 * Saf işlevler: taslağı değiştirmez, uygulanacak değişikliği döndürür. Dünyaya bakan denetimler
 * (yapı bu hatta durak olabilir mi, deniz geçilebilir mi) çağıranda yapılır.
 */
export interface DraftStops {
  stops: number[];
  /** İleri bacak başına ara deniz noktaları (bacak k: `stops[k]` → sonraki durak). */
  waypoints: number[][];
  loop: boolean;
  /**
   * Araya ekleme: seçilen durak `at` sırasına girer (`at−1`. duraktan sonra); `added` bu eklemede
   * kaç durak girdiğini sayar. null: sona ekleme.
   */
  insert: { at: number; added: number } | null;
}

export type DraftStep = { ok: true; patch: Partial<DraftStops>; message: string } | { ok: false; message: string };

/** Bacak dizisinin kopyası, durak sayısı kadar uzun (eksik bacaklar boş). */
function legs(d: DraftStops, n = d.stops.length): number[][] {
  return Array.from({ length: n }, (_, i) => [...(d.waypoints[i] ?? [])]);
}

/** Araya ekleme yapılabilecek en büyük sıra: iki durağın arası (halkada son ile ilk durağın arası da). */
export function maxInsertAt(d: Pick<DraftStops, "stops" | "loop">): number {
  return d.stops.length - (d.loop ? 0 : 1);
}

/** Taslağa durak ekler: araya ekleme açıksa oraya, değilse sona (ilk durağa dönmek halkayı kapatır). */
export function addDraftStop(d: DraftStops, id: number): DraftStep {
  const n = d.stops.length;
  const ins = d.insert;
  if (ins) {
    // `at−1` ile `at` arasındaki bacak ikiye bölünür. Eski bacağın ara deniz noktaları eski
    // sonraki durağa varan bacakta kalır; yeni duraktan önceki bacak ara noktasızdır.
    if (d.stops[ins.at - 1] === id || d.stops[ins.at % n] === id) return { ok: false, message: "Aynı durak art arda gelemez." };
    if (n >= TRANSIT.maxStops) return { ok: false, message: `Bir hatta en fazla ${TRANSIT.maxStops} durak olabilir.` };
    const stops = [...d.stops];
    stops.splice(ins.at, 0, id);
    const waypoints = legs(d);
    waypoints.splice(ins.at - 1, 0, []);
    return { ok: true, patch: { stops, waypoints, insert: { at: ins.at + 1, added: ins.added + 1 } }, message: "" };
  }
  if (d.stops[n - 1] === id) return { ok: false, message: "Bu durak zaten son durak." };
  if (n >= 3 && d.stops[0] === id && !d.loop) return { ok: true, patch: { loop: true }, message: "Hat halka oldu: son duraktan ilk durağa döner." };
  if (n >= TRANSIT.maxStops) return { ok: false, message: `Bir hatta en fazla ${TRANSIT.maxStops} durak olabilir.` };
  return { ok: true, patch: { stops: [...d.stops, id] }, message: "" };
}

/** Son duraktan sonraki bacağa ara deniz noktası ekler (araya eklerken eklenmez). */
export function addDraftWaypoint(d: DraftStops, tile: number): DraftStep {
  if (d.insert) return { ok: false, message: "Araya durak eklerken ara nokta eklenmez: önce eklemeyi bitir." };
  if (!d.stops.length) return { ok: false, message: "Önce ilk feribot terminalini seç." };
  const leg = d.stops.length - 1;
  const waypoints = legs(d, Math.max(d.waypoints.length, leg + 1));
  waypoints[leg].push(tile);
  return { ok: true, patch: { waypoints }, message: "" };
}

/** `k`. durağı çıkarır; iki yanındaki bacakların ara noktaları birleşir; araya ekleme biter. */
export function removeDraftStop(d: DraftStops, k: number): Partial<DraftStops> | null {
  if (k < 0 || k >= d.stops.length) return null;
  const w = legs(d);
  if (k === 0) {
    const head = w.shift()!;
    if (d.loop && w.length) w[w.length - 1] = [...w[w.length - 1], ...head];
  } else {
    w.splice(k - 1, 2, [...w[k - 1], ...w[k]]);
  }
  return { stops: d.stops.filter((_, i) => i !== k), waypoints: w, insert: null };
}

/** Araya eklemeyi `k`. duraktan (0'dan) sonra başlatır; geçersiz sırada null. */
export function beginDraftInsert(d: DraftStops, k: number): Partial<DraftStops> | null {
  const at = k + 1;
  if (at < 1 || at > maxInsertAt(d)) return null;
  return { insert: { at, added: 0 } };
}

/**
 * Son adımı geri alır: araya eklerken önce araya eklenen son durak, sonra eklemenin kendisi;
 * değilse önce son ara nokta, sonra son durak. Geri alınacak bir şey yoksa null.
 */
export function undoDraftStep(d: DraftStops): Partial<DraftStops> | null {
  const ins = d.insert;
  if (ins) {
    if (ins.added <= 0) return { insert: null };
    const k = ins.at - 1;
    const w = legs(d);
    w.splice(k - 1, 2, [...w[k - 1], ...w[k]]);
    return { stops: d.stops.filter((_, i) => i !== k), waypoints: w, insert: { at: k, added: ins.added - 1 } };
  }
  const n = d.stops.length;
  const pending = d.waypoints[n - 1];
  if (n && pending?.length) {
    const waypoints = d.waypoints.map((w) => [...w]);
    waypoints[n - 1].pop();
    return { waypoints };
  }
  if (!n) return null;
  return { stops: d.stops.slice(0, -1), waypoints: d.waypoints.slice(0, n - 1).map((w) => [...w]) };
}

/** Değişiklik sonrası tutarlılık: halka en az üç durak ister; araya ekleme sırası geçerli kalmalı. */
export function settleDraft<T extends DraftStops>(next: T): T {
  if (next.stops.length < 3) next.loop = false;
  const ins = next.insert;
  if (ins && (ins.at < 1 || ins.at > maxInsertAt(next))) next.insert = null;
  return next;
}

/**
 * Uçuş hattı taslağı: ilk seçilen havalimanı ana üstür (uçaklar orada park eder), ikincisi varış.
 * Harita dışındaki bir şehre giden hat (`virtual`) tek havalimanından kalkar. Eklenebilirse null.
 */
export function airStopProblem(d: Pick<DraftStops, "stops"> & { virtual: string | null }, id: number): string | null {
  const k = d.stops.indexOf(id);
  if (k >= 0) return k === 0 ? "Bu havalimanı zaten hattın ana üssü." : "Bu havalimanı zaten hattın varışı.";
  if (d.virtual !== null && d.stops.length >= 1) return "Hat harita dışındaki bir şehre uçuyor: haritadaki bir havalimanına uçmak için önce varışı “Haritadaki havalimanı” yap.";
  if (d.stops.length >= 2) return "Hattın iki ucu da seçili: değiştirmek istediğin havalimanını önce listeden çıkar.";
  return null;
}

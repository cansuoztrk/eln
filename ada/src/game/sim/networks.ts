import type { World } from "../world/world";

/** Şebeke türü: elektrik hattı ya da su borusu. */
export type NetworkKind = "power" | "water";

export const NETWORK_NAMES: Record<NetworkKind, string> = { power: "Elektrik hattı", water: "Su borusu" };

/**
 * Bağlı bileşenler. İletkenler: hat/boru kareleri ve yapıların kapladığı kareler.
 * - Hat kareleri dört komşusuyla bağlanır.
 * - Bir yapı hattın değdiği her yere bağlanır (alanının içinde ya da kenarında).
 * - Bitişik iki yapı şebekeyi birbirine taşır (`buildingsConduct`).
 * Çapraz komşuluk bağlantı sayılmaz.
 */
export interface Components {
  /** Kare başına bileşen numarası (−1: iletken değil). */
  tile: Int32Array;
  count: number;
}

export function computeComponents(world: World, layer: Uint8Array, buildingsConduct: boolean): Components {
  const W = world.width;
  const H = world.height;
  const occ = world.occupant;
  const tile = new Int32Array(W * H).fill(-1);
  const stack = new Int32Array(W * H);
  let count = 0;
  const conductor = (i: number) => layer[i] !== 0 || occ[i] !== 0;
  for (let start = 0; start < W * H; start++) {
    if (tile[start] !== -1 || !conductor(start)) continue;
    const id = count++;
    let sp = 0;
    stack[sp++] = start;
    tile[start] = id;
    while (sp > 0) {
      const cur = stack[--sp];
      const x = cur % W;
      const z = (cur / W) | 0;
      const ca = occ[cur];
      for (let k = 0; k < 4; k++) {
        const nx = k === 0 ? x + 1 : k === 1 ? x - 1 : x;
        const nz = k === 2 ? z + 1 : k === 3 ? z - 1 : z;
        if (nx < 0 || nz < 0 || nx >= W || nz >= H) continue;
        const ni = nz * W + nx;
        if (tile[ni] !== -1 || !conductor(ni)) continue;
        const nb = occ[ni];
        // İki farklı yapının kareleri: yalnızca yapılar iletiyorsa bağlanır.
        if (ca !== 0 && nb !== 0 && ca !== nb && !buildingsConduct) continue;
        // Yapı karesi ile hat karesi: hat kendi karesinde olmalı (yapının içindeki eski hat sayılmaz).
        tile[ni] = id;
        stack[sp++] = ni;
      }
    }
  }
  return { tile, count };
}

export interface Consumer {
  id: number;
  demand: number;
  priority: number;
  serial: number;
  net: number;
}

export interface Producer {
  id: number;
  capacity: number;
  /** Birim üretim gideri (merit sırası: ucuz olan önce çalışır). */
  cost: number;
  serial: number;
  net: number;
}

export interface NetResult {
  supply: number;
  demand: number;
  served: number;
}

export interface Allocation {
  /** Beslenen tüketiciler. */
  served: Set<number>;
  /** Ağa bağlı ama beslenemeyen tüketiciler. */
  unserved: Set<number>;
  /** Üretici başına fiili üretim. */
  output: Map<number, number>;
  nets: Map<number, NetResult>;
}

/**
 * Öncelikli dağıtım. Her bileşende tüketiciler önceliğe (küçük sayı önce), sonra kuruluş
 * sırasına göre dizilir ve sırayla tam talepleriyle beslenir. Sıradaki yapının talebi
 * kalan üretimi aşarsa o ve ondan sonrakiler beslenmez: böylece kesinti hiçbir zaman
 * rastgele değildir, en düşük öncelikli ve en son kurulan yapılar önce kesilir.
 * `extra`: bileşene eklenen geçici kaynak (su deposu), üretim birimiyle.
 */
export function allocate(consumers: readonly Consumer[], producers: readonly Producer[], extra?: ReadonlyMap<number, number>): Allocation {
  const nets = new Map<number, NetResult>();
  const production = new Map<number, number>();
  for (const p of producers) {
    if (p.net < 0) continue;
    production.set(p.net, (production.get(p.net) ?? 0) + p.capacity);
  }
  const supply = new Map(production);
  if (extra) for (const [net, v] of extra) supply.set(net, (supply.get(net) ?? 0) + v);
  const byNet = new Map<number, Consumer[]>();
  for (const c of consumers) {
    if (c.net < 0) continue;
    let list = byNet.get(c.net);
    if (!list) byNet.set(c.net, (list = []));
    list.push(c);
  }
  const served = new Set<number>();
  const unserved = new Set<number>();
  const usedByNet = new Map<number, number>();
  for (const [net, list] of byNet) {
    list.sort((a, b) => a.priority - b.priority || a.serial - b.serial || a.id - b.id);
    let left = supply.get(net) ?? 0;
    let demand = 0;
    let used = 0;
    let blocked = false;
    for (const c of list) {
      demand += c.demand;
      if (!blocked && c.demand <= left + 1e-9) {
        left -= c.demand;
        used += c.demand;
        served.add(c.id);
      } else {
        blocked = true;
        unserved.add(c.id);
      }
    }
    usedByNet.set(net, used);
    nets.set(net, { supply: supply.get(net) ?? 0, demand, served: used });
  }
  for (const [net, s] of supply) if (!nets.has(net)) nets.set(net, { supply: s, demand: 0, served: 0 });

  // Üretimi merit sırasıyla üreticilere dağıt (değişken gideri düşük olan önce).
  const output = new Map<number, number>();
  const prodByNet = new Map<number, Producer[]>();
  for (const p of producers) {
    output.set(p.id, 0);
    if (p.net < 0) continue;
    let list = prodByNet.get(p.net);
    if (!list) prodByNet.set(p.net, (list = []));
    list.push(p);
  }
  for (const [net, list] of prodByNet) {
    list.sort((a, b) => a.cost - b.cost || a.serial - b.serial || a.id - b.id);
    // Önce üretim kullanılır; depodan yalnızca üretimin yetmediği kısım çekilir.
    let need = Math.min(production.get(net) ?? 0, usedByNet.get(net) ?? 0);
    for (const p of list) {
      const o = Math.min(p.capacity, need);
      output.set(p.id, o);
      need -= o;
    }
  }
  return { served, unserved, output, nets };
}

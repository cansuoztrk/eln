import { getBuildingDef, type EntranceDef, type StationDef } from "../catalog/buildings";
import type { Building, World } from "../world/world";

/**
 * Raylı istasyonların durak ağına katılan özellikleri (Aşama 4): metro girişlerinin bağlandığı
 * istasyon, istasyonda hat değiştirme süresi. Hepsi dünyanın saf işlevidir; durak ağı her
 * kuruluşunda yeniden hesaplanır (kayda yazılmaz).
 */

type Rect = Pick<Building, "x" | "z" | "w" | "d">;

/**
 * İki yapının ayak izleri arasındaki boş kare sayısı (köşegen dahil en kısa: Chebyshev).
 * Bitişik yapılar arasında 0, üst üste binenlerde −1.
 */
export function footprintGap(a: Rect, b: Rect): number {
  const dx = Math.max(b.x - (a.x + a.w), a.x - (b.x + b.w));
  const dz = Math.max(b.z - (a.z + a.d), a.z - (b.z + b.d));
  if (dx < 0 && dz < 0) return -1;
  return Math.max(dx, dz, 0);
}

export function entranceOf(b: Building): EntranceDef | null {
  return getBuildingDef(b.defId).entrance ?? null;
}

function stationDefOf(b: Building): StationDef | null {
  return getBuildingDef(b.defId).station ?? null;
}

/** Bir girişin bağlanabileceği en yakın istasyon (girişin biçimlerinden birine hizmet eden). */
export function entranceTarget(world: World, entrance: Building): { station: Building; gap: number } | null {
  const e = entranceOf(entrance);
  if (!e) return null;
  let best: { station: Building; gap: number } | null = null;
  for (const b of world.buildings.values()) {
    const st = stationDefOf(b);
    if (!st || !st.modes.some((m) => e.modes.includes(m))) continue;
    const gap = footprintGap(entrance, b);
    if (gap > e.range) continue;
    if (!best || gap < best.gap || (gap === best.gap && b.id < best.station.id)) best = { station: b, gap };
  }
  return best;
}

/**
 * Çalışan girişler ve bağlandıkları istasyonlar: istasyon kimliği → girişler (kimlik sırasıyla).
 * Bir giriş yalnızca bir istasyona (en yakınına) bağlanır.
 */
export function entranceLinks(world: World, isActive: (id: number) => boolean): Map<number, Building[]> {
  const out = new Map<number, Building[]>();
  const entrances = [...world.buildings.values()].filter((b) => entranceOf(b) && isActive(b.id)).sort((a, b) => a.id - b.id);
  for (const en of entrances) {
    const t = entranceTarget(world, en);
    if (!t) continue;
    let list = out.get(t.station.id);
    if (!list) out.set(t.station.id, (list = []));
    list.push(en);
  }
  return out;
}

/** Aynı istasyonda bir hattan inip başka bir hatta binme süresi (dk); istasyon değilse 0. */
export function transferMinutesAt(b: Building | undefined): number {
  return b ? (stationDefOf(b)?.transferMinutes ?? 0) : 0;
}

/** İstasyonun saatlik rahat geçiş kapasitesi (biniş + iniş); istasyon değilse 0 (sınır yok). */
export function stationCapacityOf(b: Building | undefined): number {
  return b ? (stationDefOf(b)?.capacityPerHour ?? 0) : 0;
}

/**
 * İstasyonun haritada ve panellerde görünen adı: bulunduğu adanın adı ve o adadaki aynı biçimden
 * istasyonlar arasındaki kuruluş sırası ("Mavi Koy 2"). Ad kayda yazılmaz; her zaman buradan türer.
 */
export function stationName(world: World, b: Building): string {
  const def = getBuildingDef(b.defId);
  const mode = def.station?.modes[0];
  const region = world.regionAt(b.x, b.z);
  if (!mode || !region) return def.name;
  let n = 1;
  for (const o of world.buildings.values()) {
    if (o.id === b.id || o.serial > b.serial) continue;
    if (!getBuildingDef(o.defId).station?.modes.includes(mode)) continue;
    if (world.regionAt(o.x, o.z)?.id === region.id) n++;
  }
  return `${region.name} ${n}`;
}

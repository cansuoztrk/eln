import { buildingsInCategory, CATEGORIES, type BuildingDef, type CategoryId } from "./buildings";
import { railModesOfFamily, TRACK_TYPES, trackTypeDef, type TrackFamily, type TrackTypeDef, type TrackTypeId } from "./rail";
import { MODES } from "./transport";

/**
 * Yapı bu sürümde kurulabilir mi: bir ulaşım biçimine bağlı yapılar (`requiresMode`) yalnızca o
 * biçim açıkken (`MODES[..].available`) inşa menüsünde görünür ve kurulabilir.
 */
export function isBuildingAvailable(def: BuildingDef): boolean {
  return !def.requiresMode || MODES[def.requiresMode].available;
}

/** Kategorideki kurulabilir yapılar (katalog sırasıyla). */
export function availableBuildingsInCategory(category: CategoryId): BuildingDef[] {
  return buildingsInCategory(category).filter(isBuildingAvailable);
}

/** Kategori kısayolu: 1–9, onuncu kategori 0. */
export function categoryKey(index: number): string {
  return index === 9 ? "0" : String(index + 1);
}

/** Ray türü bu sürümde döşenebilir mi: ailesindeki ulaşım biçimlerinden biri açık olmalı. */
export function isTrackAvailable(type: TrackTypeId): boolean {
  const def = trackTypeDef(type);
  if (!def) return false;
  if (def.family === "air") return MODES.air.available;
  return railModesOfFamily(def.family).some((m) => MODES[m].available);
}

/** Ray ailesinin inşa menüsündeki kategorisi (ray kartları o kategoride görünür). */
export const TRACK_FAMILY_CATEGORY: Readonly<Record<TrackFamily, CategoryId>> = { tram: "tram", metro: "metro", rail: "rail", air: "air" };

/** Kategoride döşenebilir ray türleri (katalog sırasıyla). */
export function availableTracksInCategory(category: CategoryId): TrackTypeDef[] {
  return Object.values(TRACK_TYPES).filter((t) => TRACK_FAMILY_CATEGORY[t.family] === category && isTrackAvailable(t.id));
}

/** İnşa menüsünde görünen kategoriler: içinde kurulabilir en az bir yapı ya da döşenebilir ray olanlar. */
export const VISIBLE_CATEGORIES = CATEGORIES.filter((c) => availableBuildingsInCategory(c.id).length > 0 || availableTracksInCategory(c.id).length > 0);

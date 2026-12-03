import type { CameraState, Game } from "../game/game";
import { deserializeGame, exportSave, importSave, SaveError, serializeGame, type SaveGame } from "../game/save/serialize";
import { previewDataUrl } from "../ui/map/worldMap";
import { deleteSave, listSaves, loadSave, writeSave, type SaveSummary } from "./db";

export type { SaveSummary };
export { deleteSave, listSaves };

function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `g-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/** Listede gösterilecek özet; değerler kayıttaki gerçek veriden hesaplanır. */
export function summarize(save: SaveGame, game: Game, preview: string): SaveSummary {
  const regions = game.world.regions;
  // Yüklenen ya da içe aktarılan oyunda özet değerler henüz hesaplanmamış olabilir.
  game.sim.ensureFresh();
  return {
    id: save.meta.id,
    name: save.meta.name,
    savedAt: save.savedAt,
    createdAt: save.meta.createdAt,
    playTimeSec: Math.round(save.meta.playTimeSec),
    money: save.economy.money,
    unlimited: save.economy.unlimited,
    buildings: save.world.buildings.length,
    regionsUnlocked: regions.filter((r) => r.unlocked).length,
    regionsTotal: regions.length,
    seed: save.meta.seed,
    size: save.meta.size,
    difficulty: save.meta.difficulty,
    preview,
    population: game.sim.totals.population,
    gameMinutes: game.sim.time.minutes,
  };
}

/** Oyunu kalıcı depoya yazar ve özetini döndürür. */
export async function persistGame(game: Game, camera: CameraState | null): Promise<SaveSummary> {
  const save = serializeGame(game, camera);
  const summary = summarize(save, game, previewDataUrl(game.world, camera?.azimuth ?? Math.PI / 4));
  await writeSave(save, summary);
  return summary;
}

/** Oyunun bir kopyasını yeni bir adla, ayrı bir kayıt olarak yazar. */
export async function persistCopy(game: Game, camera: CameraState | null, name: string): Promise<SaveSummary> {
  const save = serializeGame(game, camera);
  save.meta = { ...save.meta, id: newId(), name: name.trim() || `${game.meta.name} (kopya)` };
  const summary = summarize(save, game, previewDataUrl(game.world, camera?.azimuth ?? Math.PI / 4));
  await writeSave(save, summary);
  return summary;
}

export async function restoreGame(id: string): Promise<{ game: Game; camera: CameraState | null; fromVersion: number }> {
  const data = await loadSave(id);
  if (!data) throw new SaveError("Kayıt bulunamadı; silinmiş olabilir.");
  return deserializeGame(data);
}

function slug(name: string): string {
  const map: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u", Ç: "c", Ğ: "g", İ: "i", Ö: "o", Ş: "s", Ü: "u" };
  return (
    name
      .replace(/[çğıöşüÇĞİÖŞÜ]/g, (ch) => map[ch] ?? ch)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "takimada"
  );
}

/** Kaydı bir JSON dosyası olarak indirir (yedek ya da başka cihaza taşıma). */
export async function downloadSave(id: string): Promise<string> {
  const data = await loadSave(id);
  if (!data) throw new SaveError("Kayıt bulunamadı.");
  const text = exportSave(data);
  const date = new Date(data.savedAt);
  const stamp = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
  const fileName = `ada-${slug(data.meta.name)}-${stamp}.json`;
  const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
  return fileName;
}

/**
 * Dosyadan kayıt alır: önce tam doğrulama (oyun kurulabiliyor mu), sonra yeni bir
 * kimlikle yazılır; böylece mevcut bir kaydın üzerine asla yazılmaz.
 */
export async function importSaveFile(file: File): Promise<SaveSummary> {
  if (file.size > 40 * 1024 * 1024) throw new SaveError("Dosya çok büyük; bir ADA kaydı olamaz.");
  const text = await file.text();
  const parsed = importSave(text);
  const { game, camera } = deserializeGame(parsed);
  game.meta.id = newId();
  return persistGame(game, camera);
}

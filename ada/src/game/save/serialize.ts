import { BUILDINGS_BY_ID } from "../catalog/buildings";
import { bridgeTypeOf, DEFAULT_ROAD_TYPE, isBridgeTypeId, isRoadTypeId } from "../catalog/transport";
import { DIR8_DX, DIR8_DZ, oppositeDir, trackTypeDef, tracksConnect } from "../catalog/rail";
import { DIFFICULTIES } from "../economy/balance";
import { Economy, type EconomyState } from "../economy/economy";
import { Game, type CameraState, type GameMeta } from "../game";
import { simFromState, simToState, type SimSaveState } from "../sim/serialize";
import { MAP_SIZES } from "../world/generator";
import { World, type Building, type Region } from "../world/world";

export const SAVE_FORMAT = "ada-save";
/**
 * Kayıt sürümü.
 * 1: Aşama 1 (harita, yapılar, yollar, bütçe, kamera).
 * 2: Aşama 2 — elektrik hattı ve su borusu katmanları, şehir simülasyonu (`sim`).
 * 3: Aşama 3 — yol türleri (`road` artık 1–5), köprüler (`world.bridge`), hatlar, bilet
 *    ücretleri, tıkanıklık çarpanları ve trafik geçmişi (`sim.transit`, `sim.traffic`).
 * 4: Aşama 4 — raylar ve metro tünelleri (`world.track`, `trackLink`, `trackBridge`, `tunnel`,
 *    `tunnelLink`), raylı hatlar ve satın alınmış araçları (`lines[].vehicles`), sefer saatleri,
 *    yeni ay hesabı kalemleri.
 * Eski sürümler güvenli varsayılanlarla açılır; hiçbir kayıt sessizce silinmez.
 */
export const SAVE_VERSION = 4;

export interface SaveWorld {
  width: number;
  height: number;
  seed: number;
  heights: Float32Array;
  terrain: Uint8Array;
  treeCount: Uint8Array;
  treeKind: Uint8Array;
  road: Uint8Array;
  /** Sürüm 2. */
  power?: Uint8Array;
  pipes?: Uint8Array;
  /** Sürüm 3: köprüler (`World.bridge`). */
  bridge?: Uint8Array;
  /** Sürüm 4: yüzey rayları (tür, 8 yönlü bağlantı maskesi, ray köprüsü kodu). */
  track?: Uint8Array;
  trackLink?: Uint8Array;
  trackBridge?: Uint8Array;
  /** Sürüm 4: metro tünelleri (tür, bağlantı maskesi). */
  tunnel?: Uint8Array;
  tunnelLink?: Uint8Array;
  region: Uint8Array;
  regions: Region[];
  buildings: Building[];
  nextBuildingId: number;
  buildSerial: number;
}

export interface SaveGame {
  format: typeof SAVE_FORMAT;
  version: number;
  savedAt: number;
  meta: GameMeta;
  world: SaveWorld;
  economy: EconomyState;
  camera: CameraState | null;
  /** Sürüm 2: şehir simülasyonu. */
  sim?: SimSaveState;
}

export class SaveError extends Error {}

/** Oyunun tam kopyası (tipli diziler kopyalanır; kayıt sonrası oyun değişse de kayıt bozulmaz). */
export function serializeGame(game: Game, camera: CameraState | null): SaveGame {
  const w = game.world;
  return {
    format: SAVE_FORMAT,
    version: SAVE_VERSION,
    savedAt: Date.now(),
    meta: { ...game.meta },
    world: {
      width: w.width,
      height: w.height,
      seed: w.seed,
      heights: w.heights.slice(),
      terrain: w.terrain.slice(),
      treeCount: w.treeCount.slice(),
      treeKind: w.treeKind.slice(),
      road: w.road.slice(),
      power: w.power.slice(),
      pipes: w.pipes.slice(),
      bridge: w.bridge.slice(),
      track: w.track.slice(),
      trackLink: w.trackLink.slice(),
      trackBridge: w.trackBridge.slice(),
      tunnel: w.tunnel.slice(),
      tunnelLink: w.tunnelLink.slice(),
      region: w.region.slice(),
      regions: w.regions.map((r) => ({ ...r })),
      buildings: [...w.buildings.values()].map((b) => ({ ...b })),
      nextBuildingId: w.nextBuildingId,
      buildSerial: w.buildSerial,
    },
    economy: game.economy.toState(),
    camera: camera ? { ...camera } : null,
    sim: simToState(game.sim),
  };
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null;
const isNum = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);

function expectArray<T extends ArrayBufferView>(
  v: unknown,
  ctor: { new (n: number): T; name: string },
  length: number,
  name: string,
): T {
  if (!(v instanceof (ctor as unknown as typeof Uint8Array)) || (v as unknown as Uint8Array).length !== length) {
    throw new SaveError(`Kayıt bozuk: ${name} alanı beklenen boyutta değil.`);
  }
  return v as unknown as T;
}

/**
 * Kaydı doğrular ve oyunu kurar. Bozuk ya da başka bir sürümden gelen kayıt oyunu
 * çökertmez; anlaşılır bir SaveError fırlatır. `fromVersion`: kaydın yapıldığı sürüm
 * (arayüz, eski bir kayıt açılınca yeni kuralları bildirmek için kullanır).
 */
export function deserializeGame(data: unknown): { game: Game; camera: CameraState | null; fromVersion: number } {
  if (!isObj(data) || data.format !== SAVE_FORMAT) throw new SaveError("Bu bir ADA kaydı değil.");
  if (!isNum(data.version) || data.version > SAVE_VERSION) {
    throw new SaveError("Bu kayıt oyunun daha yeni bir sürümüyle yapılmış.");
  }
  const meta = data.meta;
  const sw = data.world;
  const econ = data.economy;
  if (!isObj(meta) || !isObj(sw) || !isObj(econ)) throw new SaveError("Kayıt eksik.");
  const width = sw.width;
  const height = sw.height;
  if (!isNum(width) || !isNum(height) || width < 32 || height < 32 || width > 512 || height > 512) {
    throw new SaveError("Kayıttaki harita boyutu geçersiz.");
  }
  const world = new World(width, height, isNum(sw.seed) ? sw.seed : 0);
  const tiles = width * height;
  const verts = (width + 1) * (height + 1);
  world.heights.set(expectArray(sw.heights, Float32Array, verts, "yükseklik"));
  world.terrain.set(expectArray(sw.terrain, Uint8Array, tiles, "zemin"));
  world.treeCount.set(expectArray(sw.treeCount, Uint8Array, tiles, "ağaç"));
  world.treeKind.set(expectArray(sw.treeKind, Uint8Array, tiles, "ağaç türü"));
  world.road.set(expectArray(sw.road, Uint8Array, tiles, "yol"));
  // Sürüm 1 kayıtlarında hat ve boru yoktur: boş başlar.
  if (sw.power !== undefined) world.power.set(expectArray(sw.power, Uint8Array, tiles, "elektrik hattı"));
  if (sw.pipes !== undefined) world.pipes.set(expectArray(sw.pipes, Uint8Array, tiles, "su borusu"));
  // Sürüm 3 öncesinde köprü yoktur.
  if (sw.bridge !== undefined) world.bridge.set(expectArray(sw.bridge, Uint8Array, tiles, "köprü"));
  // Sürüm 4 öncesinde ray ve tünel yoktur.
  if (sw.track !== undefined) world.track.set(expectArray(sw.track, Uint8Array, tiles, "ray"));
  if (sw.trackLink !== undefined) world.trackLink.set(expectArray(sw.trackLink, Uint8Array, tiles, "ray bağlantısı"));
  if (sw.trackBridge !== undefined) world.trackBridge.set(expectArray(sw.trackBridge, Uint8Array, tiles, "ray köprüsü"));
  if (sw.tunnel !== undefined) world.tunnel.set(expectArray(sw.tunnel, Uint8Array, tiles, "metro tüneli"));
  if (sw.tunnelLink !== undefined) world.tunnelLink.set(expectArray(sw.tunnelLink, Uint8Array, tiles, "tünel bağlantısı"));
  world.region.set(expectArray(sw.region, Uint8Array, tiles, "bölge"));
  for (let i = 0; i < world.heights.length; i++) {
    if (!Number.isFinite(world.heights[i])) throw new SaveError("Kayıt bozuk: geçersiz yükseklik.");
  }

  if (!Array.isArray(sw.regions) || sw.regions.length === 0) throw new SaveError("Kayıtta ada bilgisi yok.");
  world.regions = sw.regions.map((r, idx): Region => {
    if (!isObj(r) || typeof r.name !== "string") throw new SaveError("Kayıttaki ada bilgisi bozuk.");
    return {
      id: idx,
      name: r.name,
      biome: (isNum(r.biome) ? r.biome : 0) as Region["biome"],
      unlocked: r.unlocked === true,
      unlockCost: isNum(r.unlockCost) ? r.unlockCost : 100_000,
      cx: isNum(r.cx) ? r.cx : width / 2,
      cz: isNum(r.cz) ? r.cz : height / 2,
      isStart: r.isStart === true,
    };
  });
  for (let i = 0; i < tiles; i++) {
    if (world.region[i] >= world.regions.length) throw new SaveError("Kayıt bozuk: bilinmeyen bölge.");
  }

  // Yapılar: bilinmeyen ya da sınır dışı olanlar atlanır, çakışanlar alınmaz.
  const occupied = new Uint8Array(tiles);
  if (!Array.isArray(sw.buildings)) throw new SaveError("Kayıtta yapı listesi yok.");
  let maxId = 0;
  let maxSerial = 0;
  for (const raw of sw.buildings) {
    if (!isObj(raw) || typeof raw.defId !== "string" || !BUILDINGS_BY_ID.has(raw.defId)) continue;
    const b: Building = {
      id: Number(raw.id),
      defId: raw.defId,
      x: Number(raw.x),
      z: Number(raw.z),
      rot: (Number(raw.rot) & 3) as Building["rot"],
      w: Number(raw.w),
      d: Number(raw.d),
      level: Math.max(1, Math.floor(Number(raw.level) || 1)),
      baseHeight: Number(raw.baseHeight),
      seed: Number(raw.seed) >>> 0,
      spent: Math.max(0, Number(raw.spent) || 0),
      serial: Number(raw.serial) || 0,
    };
    const valid =
      [b.id, b.x, b.z, b.w, b.d, b.baseHeight].every(Number.isFinite) &&
      b.id > 0 &&
      b.w > 0 &&
      b.d > 0 &&
      b.x >= 0 &&
      b.z >= 0 &&
      b.x + b.w <= width &&
      b.z + b.d <= height;
    if (!valid || world.buildings.has(b.id)) continue;
    let clash = false;
    for (let z = b.z; z < b.z + b.d && !clash; z++) {
      for (let x = b.x; x < b.x + b.w; x++) if (occupied[z * width + x]) clash = true;
    }
    if (clash) continue;
    for (let z = b.z; z < b.z + b.d; z++) for (let x = b.x; x < b.x + b.w; x++) occupied[z * width + x] = 1;
    world.buildings.set(b.id, b);
    maxId = Math.max(maxId, b.id);
    maxSerial = Math.max(maxSerial, b.serial);
  }
  world.nextBuildingId = Math.max(isNum(sw.nextBuildingId) ? sw.nextBuildingId : 1, maxId + 1);
  world.buildSerial = Math.max(isNum(sw.buildSerial) ? sw.buildSerial : 0, maxSerial);
  // Yapıların altındaki yollar, köprüler, hatlar ve borular (eski/bozuk kayıt) temizlenir.
  for (let i = 0; i < tiles; i++) {
    if (!occupied[i]) continue;
    world.road[i] = 0;
    world.bridge[i] = 0;
    world.power[i] = 0;
    world.pipes[i] = 0;
    world.track[i] = 0;
    world.trackLink[i] = 0;
    world.trackBridge[i] = 0;
  }
  // Yol türleri ve köprü kodları doğrulanır: bilinmeyen yol türü şehir yolu olur (sürüm 1–2'de
  // her yol 1 = şehir yoludur), yolsuz ya da bilinmeyen türdeki köprü kaydı silinir.
  for (let i = 0; i < tiles; i++) {
    if (world.road[i] !== 0 && !isRoadTypeId(world.road[i])) world.road[i] = DEFAULT_ROAD_TYPE;
    const code = world.bridge[i];
    if (code !== 0 && (world.road[i] === 0 || !isBridgeTypeId(bridgeTypeOf(code)))) world.bridge[i] = 0;
  }
  sanitizeTracks(world);
  world.rebuildDerived();

  if (!isNum(econ.money) || !Array.isArray(econ.ledger)) throw new SaveError("Kayıttaki bütçe bilgisi bozuk.");
  const economy = Economy.fromState({
    money: econ.money,
    unlimited: econ.unlimited === true,
    ledger: (econ.ledger as unknown[]).filter(isObj).map((t, i) => {
      const tx: EconomyState["ledger"][number] = {
        id: isNum(t.id) ? t.id : i + 1,
        at: isNum(t.at) ? t.at : 0,
        amount: isNum(t.amount) ? t.amount : 0,
        label: typeof t.label === "string" ? t.label : "",
        kind: (typeof t.kind === "string" ? t.kind : "build") as EconomyState["ledger"][number]["kind"],
      };
      if (isNum(t.gameTime)) tx.gameTime = t.gameTime;
      return tx;
    }),
    spent: isNum(econ.spent) ? econ.spent : 0,
    refunded: isNum(econ.refunded) ? econ.refunded : 0,
    nextTxId: isNum(econ.nextTxId) ? econ.nextTxId : 1,
    income: isNum(econ.income) ? econ.income : 0,
    expense: isNum(econ.expense) ? econ.expense : 0,
  });

  const size = typeof meta.size === "string" && meta.size in MAP_SIZES ? (meta.size as GameMeta["size"]) : "medium";
  const difficulty =
    typeof meta.difficulty === "string" && meta.difficulty in DIFFICULTIES
      ? (meta.difficulty as GameMeta["difficulty"])
      : "balanced";
  const gameMeta: GameMeta = {
    id: typeof meta.id === "string" && meta.id ? meta.id : `g-${Date.now().toString(36)}`,
    name: typeof meta.name === "string" ? meta.name : "Takımadam",
    seed: isNum(meta.seed) ? meta.seed : world.seed,
    size,
    difficulty,
    createdAt: isNum(meta.createdAt) ? meta.createdAt : Date.now(),
    playTimeSec: isNum(meta.playTimeSec) ? meta.playTimeSec : 0,
  };

  let camera: CameraState | null = null;
  const cam = data.camera;
  if (isObj(cam) && isNum(cam.x) && isNum(cam.z) && isNum(cam.viewSize) && isNum(cam.azimuth)) {
    camera = { x: cam.x, z: cam.z, viewSize: cam.viewSize, azimuth: cam.azimuth };
  }
  const game = new Game(world, economy, gameMeta);
  // Sürüm 1'de `sim` yoktur: 01.01.2026, boş nüfus, varsayılan vergiler.
  simFromState(game.sim, data.version >= 2 ? data.sim : undefined, data.version);
  return { game, camera, fromVersion: data.version };
}

/**
 * Ray ve tünel katmanlarını doğrular (bozuk kayıt oyunu çökertmez): bilinmeyen ya da yanlış
 * düzeydeki tür silinir; yolla bir arada olamayan ray kaldırılır (yol kalır); ray köprüsü kodu
 * yalnızca ray varken ve tanınan bir köprü türüyse kalır; bağlantı biti yalnızca iki yönlü ve
 * birbirine bağlanabilen iki ray arasında kalır.
 */
function sanitizeTracks(world: World): void {
  const n = world.width * world.height;
  for (let i = 0; i < n; i++) {
    const t = trackTypeDef(world.track[i]);
    if (!t || t.level !== 0 || (world.road[i] && t.road === "none")) {
      world.track[i] = 0;
      world.trackLink[i] = 0;
    }
    if (world.trackBridge[i] && (!world.track[i] || !isBridgeTypeId(bridgeTypeOf(world.trackBridge[i])))) world.trackBridge[i] = 0;
    const u = trackTypeDef(world.tunnel[i]);
    if (!u || u.level !== 1) {
      world.tunnel[i] = 0;
      world.tunnelLink[i] = 0;
    }
  }
  for (const [type, link] of [
    [world.track, world.trackLink],
    [world.tunnel, world.tunnelLink],
  ] as const) {
    for (let z = 0; z < world.height; z++) {
      for (let x = 0; x < world.width; x++) {
        const i = world.idx(x, z);
        let m = link[i];
        if (!m) continue;
        for (let d = 0; d < 8; d++) {
          if (!(m & (1 << d))) continue;
          const nx = x + DIR8_DX[d];
          const nz = z + DIR8_DZ[d];
          const j = nx >= 0 && nz >= 0 && nx < world.width && nz < world.height ? world.idx(nx, nz) : -1;
          if (j < 0 || !type[j] || !(link[j] & (1 << oppositeDir(d))) || !tracksConnect(type[i], type[j])) m &= ~(1 << d);
        }
        link[i] = m;
      }
    }
  }
}

// ───────────── Dosyaya aktarma (taşınabilir JSON) ─────────────

function toBase64(bytes: Uint8Array): string {
  let s = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    s += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(s);
}

function fromBase64(text: string): Uint8Array {
  const bin = atob(text);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const TYPED_KEYS = ["heights", "terrain", "treeCount", "treeKind", "road", "region"] as const;
/** Sürüm 2 (hat, boru), sürüm 3 (köprü) ve sürüm 4 (ray, tünel) ile gelen katmanlar: eski dosyalarda yoktur. */
const OPTIONAL_TYPED_KEYS = ["power", "pipes", "bridge", "track", "trackLink", "trackBridge", "tunnel", "tunnelLink"] as const;

/** Kaydı tek bir JSON metnine çevirir (yedek almak ya da başka cihaza taşımak için). */
export function exportSave(save: SaveGame): string {
  const world: Record<string, unknown> = { ...save.world };
  for (const key of [...TYPED_KEYS, ...OPTIONAL_TYPED_KEYS]) {
    const arr = save.world[key];
    if (!arr) continue;
    world[key] = { type: arr.constructor.name, data: toBase64(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength)) };
  }
  return JSON.stringify({ ...save, world });
}

export function importSave(text: string): SaveGame {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new SaveError("Dosya okunamadı: geçerli bir ADA kaydı değil.");
  }
  if (!isObj(parsed) || !isObj(parsed.world)) throw new SaveError("Dosya okunamadı: geçerli bir ADA kaydı değil.");
  const world = { ...parsed.world } as Record<string, unknown>;
  const unpack = (packed: Record<string, unknown>) => {
    let bytes: Uint8Array;
    try {
      bytes = fromBase64(packed.data as string);
    } catch {
      throw new SaveError("Dosyadaki harita verisi bozuk.");
    }
    if (packed.type === "Float32Array") {
      if (bytes.byteLength % 4 !== 0) throw new SaveError("Dosyadaki harita verisi bozuk.");
      return new Float32Array(bytes.buffer, 0, bytes.byteLength / 4);
    }
    return bytes;
  };
  for (const key of TYPED_KEYS) {
    const packed = world[key];
    if (!isObj(packed) || typeof packed.data !== "string") throw new SaveError("Dosyadaki harita verisi eksik.");
    world[key] = unpack(packed);
  }
  for (const key of OPTIONAL_TYPED_KEYS) {
    const packed = world[key];
    if (packed === undefined) continue;
    if (!isObj(packed) || typeof packed.data !== "string") throw new SaveError("Dosyadaki şebeke verisi bozuk.");
    world[key] = unpack(packed);
  }
  return { ...(parsed as unknown as SaveGame), world: world as unknown as SaveWorld };
}

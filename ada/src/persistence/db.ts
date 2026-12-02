import type { SaveGame } from "../game/save/serialize";

/**
 * Kayıtlar tarayıcının IndexedDB deposunda tutulur (sunucu yok). İki depo:
 * - summaries: listede gösterilen küçük özetler (hızlı listeleme)
 * - games: oyunun tam verisi (tipli diziler olduğu gibi saklanır)
 * İkisi her zaman tek bir işlemde birlikte yazılır/silinir; yarım kayıt oluşmaz.
 */

export interface SaveSummary {
  id: string;
  name: string;
  savedAt: number;
  createdAt: number;
  playTimeSec: number;
  money: number;
  unlimited: boolean;
  buildings: number;
  regionsUnlocked: number;
  regionsTotal: number;
  seed: number;
  size: string;
  difficulty: string;
  /** Küçük harita önizlemesi (PNG veri adresi). */
  preview: string;
  /** Sürüm 2 kayıtlarında: nüfus ve oyun saati (1 Ocak 2026'dan beri dakika). Eski özetlerde yoktur. */
  population?: number;
  gameMinutes?: number;
}

const DB_NAME = "ada";
const DB_VERSION = 1;
const GAMES = "games";
const SUMMARIES = "summaries";

let dbPromise: Promise<IDBDatabase> | null = null;
/** IndexedDB kullanılamıyorsa (ör. bazı gizli pencereler) bellek içi yedek. */
let memory: { games: Map<string, SaveGame>; summaries: Map<string, SaveSummary> } | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB yok"));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(GAMES)) db.createObjectStore(GAMES, { keyPath: "id" });
      if (!db.objectStoreNames.contains(SUMMARIES)) db.createObjectStore(SUMMARIES, { keyPath: "id" });
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error("Kayıt deposu açılamadı"));
    req.onblocked = () => reject(new Error("Kayıt deposu başka bir sekmede kilitli"));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>, fallback: () => T): Promise<T> {
  if (memory) return fallback();
  try {
    const db = await openDb();
    return await fn(db);
  } catch (err) {
    if (!memory && (err as Error)?.message === "IndexedDB yok") {
      memory = { games: new Map(), summaries: new Map() };
      return fallback();
    }
    throw err;
  }
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error("Kayıt işlemi başarısız"));
    tx.onabort = () => reject(tx.error ?? new Error("Kayıt işlemi iptal edildi"));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("Okuma başarısız"));
  });
}

/** Depo kalıcı mı yoksa geçici (bellek) mi? */
export function isMemoryOnly(): boolean {
  return memory !== null;
}

export async function listSaves(): Promise<SaveSummary[]> {
  const list = await withDb(
    async (db) => {
      const tx = db.transaction(SUMMARIES, "readonly");
      const all = await request(tx.objectStore(SUMMARIES).getAll() as IDBRequest<SaveSummary[]>);
      return all;
    },
    () => [...(memory?.summaries.values() ?? [])],
  );
  return list.sort((a, b) => b.savedAt - a.savedAt);
}

export async function loadSave(id: string): Promise<SaveGame | null> {
  return withDb(
    async (db) => {
      const tx = db.transaction(GAMES, "readonly");
      const rec = await request(tx.objectStore(GAMES).get(id) as IDBRequest<{ id: string; data: SaveGame } | undefined>);
      return rec?.data ?? null;
    },
    () => memory?.games.get(id) ?? null,
  );
}

export async function writeSave(save: SaveGame, summary: SaveSummary): Promise<void> {
  await withDb(
    async (db) => {
      const tx = db.transaction([GAMES, SUMMARIES], "readwrite");
      tx.objectStore(GAMES).put({ id: summary.id, data: save });
      tx.objectStore(SUMMARIES).put(summary);
      await done(tx);
    },
    () => {
      memory?.games.set(summary.id, save);
      memory?.summaries.set(summary.id, summary);
    },
  );
}

export async function deleteSave(id: string): Promise<void> {
  await withDb(
    async (db) => {
      const tx = db.transaction([GAMES, SUMMARIES], "readwrite");
      tx.objectStore(GAMES).delete(id);
      tx.objectStore(SUMMARIES).delete(id);
      await done(tx);
    },
    () => {
      memory?.games.delete(id);
      memory?.summaries.delete(id);
    },
  );
}

export async function deleteAllSaves(): Promise<void> {
  await withDb(
    async (db) => {
      const tx = db.transaction([GAMES, SUMMARIES], "readwrite");
      tx.objectStore(GAMES).clear();
      tx.objectStore(SUMMARIES).clear();
      await done(tx);
    },
    () => {
      memory?.games.clear();
      memory?.summaries.clear();
    },
  );
}

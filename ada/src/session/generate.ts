import { Game, type NewGameOptions } from "../game/game";
import { deserializeGame, type SaveGame } from "../game/save/serialize";

type Pending = { resolve: (g: Game) => void; reject: (e: Error) => void };

let worker: Worker | null = null;
let workerBroken = false;
let seq = 1;
const pending = new Map<number, Pending>();

function getWorker(): Worker | null {
  if (workerBroken) return null;
  if (worker) return worker;
  try {
    worker = new Worker(new URL("./generate.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (e: MessageEvent<{ id: number; save?: SaveGame; error?: string }>) => {
      const p = pending.get(e.data.id);
      if (!p) return;
      pending.delete(e.data.id);
      if (e.data.error || !e.data.save) {
        p.reject(new Error(e.data.error ?? "Harita üretilemedi."));
        return;
      }
      try {
        p.resolve(deserializeGame(e.data.save).game);
      } catch (err) {
        p.reject(err as Error);
      }
    };
    worker.onerror = () => {
      // İşçi açılamadıysa (eski tarayıcı, güvenlik ayarı) aynı iş ana iş parçacığında yapılır.
      workerBroken = true;
      worker?.terminate();
      worker = null;
      for (const [id, p] of pending) {
        pending.delete(id);
        p.reject(new Error("worker"));
      }
    };
    return worker;
  } catch {
    workerBroken = true;
    return null;
  }
}

function generateHere(opts: NewGameOptions): Promise<Game> {
  return new Promise((resolve, reject) => {
    // Bir kare bekle: "hazırlanıyor" yazısı ekrana çıksın.
    setTimeout(() => {
      try {
        resolve(Game.create(opts));
      } catch (err) {
        reject(err as Error);
      }
    }, 30);
  });
}

/** Yeni oyunu üretir (mümkünse ayrı iş parçacığında). */
export async function generateGame(opts: NewGameOptions): Promise<Game> {
  const w = getWorker();
  if (!w) return generateHere(opts);
  const id = seq++;
  try {
    return await new Promise<Game>((resolve, reject) => {
      pending.set(id, { resolve, reject });
      w.postMessage({ id, opts });
    });
  } catch (err) {
    if ((err as Error).message === "worker") return generateHere(opts);
    throw err;
  }
}

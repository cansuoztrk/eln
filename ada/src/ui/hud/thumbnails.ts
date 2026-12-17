import { useEffect, useState } from "react";
import { session } from "../../session/GameSession";

/**
 * Yapı küçük resimleri çizim motorunda üretilir (ayrı bir sahnede). Bir anda hepsini
 * çizmek kareyi dondurur; bu yüzden istekler sıraya girer ve her karede biri işlenir.
 */
const cache = new Map<string, string>();
const waiting = new Map<string, Set<(url: string) => void>>();
const queue: string[] = [];
let scheduled = false;

async function pump(): Promise<void> {
  const id = queue.shift();
  if (!id) {
    scheduled = false;
    return;
  }
  const engine = session.engine;
  let url = "";
  if (engine) {
    try {
      url = await engine.thumbnail(id, 144);
    } catch {
      url = "";
    }
  }
  scheduled = false;
  cache.set(id, url);
  const subs = waiting.get(id);
  waiting.delete(id);
  subs?.forEach((fn) => fn(url));
  if (queue.length) schedule();
}

function schedule(): void {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => setTimeout(() => void pump(), 0));
}

function request(id: string, fn: (url: string) => void): () => void {
  const hit = cache.get(id);
  if (hit !== undefined) {
    fn(hit);
    return () => undefined;
  }
  let subs = waiting.get(id);
  if (!subs) {
    subs = new Set();
    waiting.set(id, subs);
    queue.push(id);
    schedule();
  }
  subs.add(fn);
  return () => subs.delete(fn);
}

export function useThumbnail(defId: string): string | null {
  const [url, setUrl] = useState<string | null>(() => cache.get(defId) ?? null);
  useEffect(() => request(defId, setUrl), [defId]);
  return url;
}

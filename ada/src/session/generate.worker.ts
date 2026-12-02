import { Game, type NewGameOptions } from "../game/game";
import { serializeGame } from "../game/save/serialize";

/**
 * Harita üretimi ayrı bir iş parçacığında: büyük haritalar yüzlerce milisaniye sürer,
 * arayüz bu sırada donmasın. Sonuç kayıt biçiminde (tipli diziler aktarılarak) döner.
 */
interface Request {
  id: number;
  opts: NewGameOptions;
}

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<Request>) => void) | null;
  postMessage(message: unknown, transfer?: Transferable[]): void;
};

scope.onmessage = (e) => {
  const { id, opts } = e.data;
  try {
    const save = serializeGame(Game.create(opts), null);
    const w = save.world;
    scope.postMessage({ id, save }, [w.heights.buffer, w.terrain.buffer, w.treeCount.buffer, w.treeKind.buffer, w.road.buffer, w.region.buffer]);
  } catch (err) {
    scope.postMessage({ id, error: err instanceof Error ? err.message : String(err) });
  }
};

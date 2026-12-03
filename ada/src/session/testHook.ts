import { getBuildingDef } from "../game/catalog/buildings";
import { isBridgeTypeId, type BridgeTypeId } from "../game/catalog/transport";
import type { Rotation } from "../game/core/math";
import type { Game } from "../game/game";
import { anchorFromCenter, autoRotation } from "../game/rules/placement";
import { networkTileProblem } from "../game/rules/networks";
import { deserializeGame, serializeGame } from "../game/save/serialize";
import type { NetworkKind } from "../game/sim/networks";
import { useUI } from "../store/ui";
import type { GameSession } from "./GameSession";

/**
 * Uçtan uca testler için küçük bir kanca. Yalnızca adres `?test` içerdiğinde kurulur;
 * normal oyunda `window.__adaTest` yoktur. Zamanı oyunun kendi sabit adımlarıyla hızlıca
 * ilerletir, kareleri ekran koordinatına çevirir ve inşa aracının yapacağı denetimi önceden
 * sorar. Yapılar, hatlar ve borular testte yine fare ile, oyuncunun kullandığı araçlarla kurulur.
 */
export interface AdaTestHook {
  advanceHours(hours: number): void;
  advanceDays(days: number): void;
  advanceToNextMonth(): void;
  /** Kare merkezinin ekrandaki yeri (CSS pikseli, tuvale göre). */
  tileToScreen(x: number, z: number): { x: number; y: number; visible: boolean } | null;
  /**
   * İnşa aracının bu kareye gelince yapacağı yerleşim: aynı yönlendirme (otomatik ya da
   * seçili), aynı merkez → köşe hesabı ve aynı denetim.
   */
  placement(defId: string, cx: number, cz: number): Placement;
  /**
   * Yapıları oyunun bir kopyasında sırayla kurar (asıl oyuna dokunmaz) ve her birinin denetimini
   * döndürür. Bitişik yapılar zemin köşelerini paylaşır: önce kurulanın tabanı kilitlenir, sonraki
   * ona uymak zorundadır. Bu yüzden tek tek denetim yetmez. İlk başarısız yerleşimde durur.
   */
  tryPlacements(list: { defId: string; cx: number; cz: number }[]): Placement[];
  /** Hat ya da boru bu kareye döşenebilir mi (null: evet). */
  networkProblem(kind: NetworkKind, x: number, z: number): string | null;
  /** Karedeki yapının kimliği (0: yok). */
  buildingAt(x: number, z: number): number;
  /** Kameranın baktığı kare. */
  cameraTile(): { x: number; z: number } | null;
  /** Kamerayı bir kareye götürür. */
  look(x: number, z: number, viewSize?: number): void;
  /**
   * Kameraya en yakın kurulabilir düz köprü: iki kara karesi arasında en az `minWater` su karesi
   * (köprü aracının kendi planlamasıyla denetlenir; oyuna dokunmaz).
   */
  findBridge(bridgeType: number, minWater?: number): { ax: number; az: number; bx: number; bz: number; span: number } | null;
  state(): Record<string, unknown> | null;
}

export interface Placement {
  ok: boolean;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: Rotation;
  earthwork: number;
  trees: number;
  reason: string | null;
}

declare global {
  interface Window {
    __adaTest?: AdaTestHook;
  }
}

function noGame(x: number, z: number): Placement {
  return { ok: false, x, z, w: 0, d: 0, rot: 0, earthwork: 0, trees: 0, reason: "oyun yok" };
}

/** İnşa aracının bu kareye gelince yapacağı yerleşim: aynı yönlendirme, aynı köşe hesabı, aynı denetim. */
function placementOf(g: Game, defId: string, cx: number, cz: number): Placement {
  const def = getBuildingDef(defId);
  const ui = useUI.getState();
  const rot = ui.settings.autoRotate ? autoRotation(g.world, def, cx, cz, ui.buildRot) : ui.buildRot;
  const { x, z } = anchorFromCenter(def, rot, cx, cz);
  const c = g.checkBuilding(defId, x, z, rot);
  return { ok: c.ok, x, z, w: c.w, d: c.d, rot, earthwork: c.earthworkCost, trees: c.treesCleared, reason: c.reason ?? null };
}

export function installTestHook(session: GameSession): void {
  if (typeof window === "undefined" || !new URLSearchParams(window.location.search).has("test")) return;
  window.__adaTest = {
    advanceHours: (h) => session.game?.sim.advanceHours(h),
    advanceDays: (d) => session.game?.sim.advanceDays(d),
    advanceToNextMonth: () => session.game?.sim.advanceToNextMonth(),
    tileToScreen(x, z) {
      const g = session.game;
      const e = session.engine;
      if (!g || !e) return null;
      const y = Math.max(0, g.world.surfaceHeight(x + 0.5, z + 0.5));
      return e.project(x + 0.5, y, z + 0.5);
    },
    placement(defId, cx, cz) {
      const g = session.game;
      return g ? placementOf(g, defId, cx, cz) : noGame(cx, cz);
    },
    tryPlacements(list) {
      const g = session.game;
      if (!g) return list.slice(0, 1).map((p) => noGame(p.cx, p.cz));
      const copy = deserializeGame(serializeGame(g, null)).game;
      const out: Placement[] = [];
      for (const item of list) {
        const p = placementOf(copy, item.defId, item.cx, item.cz);
        out.push(p);
        if (!p.ok || !copy.placeBuilding(item.defId, p.x, p.z, p.rot).ok) break;
      }
      return out;
    },
    networkProblem(kind, x, z) {
      const g = session.game;
      return g ? networkTileProblem(g.world, kind, x, z) : "oyun yok";
    },
    buildingAt(x, z) {
      const g = session.game;
      return g && g.world.inBounds(x, z) ? g.world.occupant[g.world.idx(x, z)] : 0;
    },
    cameraTile() {
      const e = session.engine;
      if (!e) return null;
      const t = e.camera.target;
      return { x: Math.floor(t.x), z: Math.floor(t.z) };
    },
    look(x, z, viewSize) {
      const e = session.engine;
      if (!e) return;
      const st = e.camera.getState();
      e.camera.setState({ ...st, x, z, viewSize: viewSize ?? st.viewSize });
    },
    findBridge(bridgeType, minWater = 2) {
      const g = session.game;
      const e = session.engine;
      if (!g || !e || !isBridgeTypeId(bridgeType)) return null;
      const type = bridgeType as BridgeTypeId;
      const w = g.world;
      const t = e.camera.target;
      const cx = Math.floor(t.x);
      const cz = Math.floor(t.z);
      for (let r = 0; r <= 60; r++) {
        for (let dz = -r; dz <= r; dz++) {
          for (let dx = -r; dx <= r; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
            const ax = cx + dx;
            const az = cz + dz;
            if (!w.inBounds(ax, az) || w.isWater(ax, az)) continue;
            for (const [sx, sz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
              let water = 0;
              for (let k = 1; k <= 30; k++) {
                const bx = ax + sx * k;
                const bz = az + sz * k;
                if (!w.inBounds(bx, bz)) break;
                if (w.isWater(bx, bz)) {
                  water++;
                  continue;
                }
                if (water >= minWater && g.planBridge(ax, az, bx, bz, type).ok) return { ax, az, bx, bz, span: k - 1 };
                break;
              }
            }
          }
        }
      }
      return null;
    },
    state() {
      const g = session.game;
      if (!g) return null;
      const t = g.sim.totals;
      return {
        minutes: g.sim.time.minutes,
        speed: g.sim.speed,
        money: g.economy.money,
        population: t.population,
        capacity: t.capacity,
        employed: t.employed,
        workforce: t.workforce,
        happiness: t.happiness,
        powerUse: t.power.use,
        waterUse: t.water.use,
        reports: g.sim.city.reports.length,
        lastReport: (() => {
          const r = g.sim.city.reports[g.sim.city.reports.length - 1];
          return r ? { year: r.year, month: r.month, income: r.income, expense: r.expense, net: r.net, money: r.money } : null;
        })(),
        households: t.households,
        jobs: t.jobs,
        buildings: g.world.buildings.size,
        powerTiles: g.world.power.reduce((n, v) => n + (v ? 1 : 0), 0),
        pipeTiles: g.world.pipes.reduce((n, v) => n + (v ? 1 : 0), 0),
        roadTiles: g.world.road.reduce((n, v) => n + (v ? 1 : 0), 0),
        roadTypes: g.world.road.reduce((acc, v) => (v ? { ...acc, [v]: (acc[v] ?? 0) + 1 } : acc), {} as Record<number, number>),
        bridgeTiles: g.world.bridge.reduce((n, v) => n + (v ? 1 : 0), 0),
      };
    },
  };
}

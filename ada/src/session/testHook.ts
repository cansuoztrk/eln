import { isBridgeTypeId, type BridgeTypeId } from "../game/catalog/transport";
import type { Game } from "../game/game";
import { networkTileProblem } from "../game/rules/networks";
import { roadTileProblem } from "../game/rules/roads";
import { deserializeGame, serializeGame } from "../game/save/serialize";
import type { NetworkKind } from "../game/sim/networks";
import { useUI } from "../store/ui";
import type { GameSession } from "./GameSession";
import { planTown, toolPlacement, type Placement, type TownPlan } from "./townPlan";

export type { Placement, TownPlan, TownSegment, TownSpot } from "./townPlan";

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
  /** Bu kareye yol kurulabilir mi (null: evet); yol aracının kare denetimiyle aynı. */
  roadProblem(x: number, z: number): string | null;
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
  /**
   * Ulaşım (simülasyondan): hatlar ve çözümleri, son günün yolcuları, o saatin yolculuk ve trafik
   * özeti, hizmet yapılarının yol üzerinden ulaştığı konutlar, trafik geçmişinin uzunluğu.
   */
  transport(): Record<string, unknown> | null;
  /** Görsel araçlar: türlere göre sayı, otobüs ve feribot konumları (çizim yoksa null). */
  vehicles(): Record<string, unknown> | null;
  /** Trenler: sayılar, biçim başına tren, örnek konumlar, çizilen vagon ve etiket. */
  trains(): Record<string, unknown> | null;
  /** Uçaklar: sayılar (yerde, havada, çizilen), oynatılan tarife dakikası, örnek konumlar. */
  aircraft(): Record<string, unknown> | null;
  /** Ekrandaki gece payı (0 gündüz, 1 gece; yalnızca görünüm). */
  night(): number;
  /**
   * Uçtan uca ulaşım senaryosu için kameraya en yakın kıyı yerleşimi: kıyıya paralel ana yol,
   * arkasında konutlar, enerji/su, ikinci sırada bağlantı yoluyla bağlanan ofis ve hastane, kıyı
   * tarafında iki otobüs durağı ve iki uçta birer feribot terminali. Bütün adımlar oyunun bir
   * kopyasında testteki sırayla denenir (yerleşim, yol, hat, çalışırlık, iki hattın çözümü);
   * asıl oyuna dokunmaz. Test aynı adımları fare ya da dokunmayla, oyuncunun araçlarıyla yapar.
   */
  planTransportTown(): TownPlan | null;
  /** Kare su mu (feribotun denizde olduğunu denetlemek için). */
  isWater(x: number, z: number): boolean;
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
  const ui = useUI.getState();
  return toolPlacement(g, defId, cx, cz, ui.settings.autoRotate, ui.buildRot);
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
    roadProblem(x, z) {
      const g = session.game;
      return g ? roadTileProblem(g.world, x, z) : "oyun yok";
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
        unreachable: t.unreachable,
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
    transport() {
      const g = session.game;
      if (!g) return null;
      const sim = g.sim;
      const hour = Math.floor(sim.time.minutes / 60) % 24;
      const o = sim.traffic.overview(hour);
      const lines = sim.transit.lines.map((l) => {
        const p = sim.transit.planOf(l.id);
        const d = sim.transit.lastDay.get(l.id);
        return {
          id: l.id,
          mode: l.mode,
          stops: l.stops.length,
          ok: !!p?.ok,
          vehicles: p?.vehicles ?? 0,
          cycle: p?.cycle ?? 0,
          problems: p?.problems ?? [],
          lastDay: d ? { riders: d.riders, carried: d.carried, revenue: d.revenue, cost: d.cost } : null,
        };
      });
      const services: { id: number; defId: string; homes: number }[] = [];
      for (const b of g.world.buildings.values()) {
        if (!sim.city.profileOf(b).serviceType) continue;
        services.push({ id: b.id, defId: b.defId, homes: sim.services.reachOf(b.id)?.homes.length ?? 0 });
      }
      const last = sim.traffic.history[sim.traffic.history.length - 1] ?? null;
      return {
        hour,
        lines,
        trips: o.trips,
        byMode: o.byMode,
        avgMinutes: o.avgMinutes,
        vehicleTrips: o.vehicleTrips,
        flow: o.current.flow,
        vehicleKm: o.current.vehicleKm,
        congested: o.current.congested,
        unreachable: o.unreachable,
        commuteTrips: o.summary.byPurpose[0] * 2,
        services,
        history: sim.traffic.history.length,
        lastDay: last,
      };
    },
    planTransportTown() {
      const g = session.game;
      const e = session.engine;
      if (!g || !e) return null;
      const ui = useUI.getState();
      return planTown(g, Math.floor(e.camera.target.x), Math.floor(e.camera.target.z), { autoRotate: ui.settings.autoRotate, buildRot: ui.buildRot });
    },
    isWater(x, z) {
      const w = session.game?.world;
      return !!w && w.inBounds(x, z) && w.isWater(x, z);
    },
    vehicles() {
      return (session.engine?.vehicleStats() as Record<string, unknown> | null | undefined) ?? null;
    },
    trains() {
      return (session.engine?.trainStats() as Record<string, unknown> | null | undefined) ?? null;
    },
    aircraft() {
      return (session.engine?.aircraftStats() as Record<string, unknown> | null | undefined) ?? null;
    },
    night() {
      return session.engine?.nightAmount ?? 0;
    },
  };
}

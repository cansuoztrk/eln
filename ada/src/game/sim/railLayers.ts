import { getBuildingDef } from "../catalog/buildings";
import { TILE_METERS } from "../catalog/units";
import { LINE_COLORS } from "../transport/lines";
import { hexToRgb, item, paintTile, rgba, visible, type InfoLayerData, type LegendItem, type RGBA } from "./layerKit";
import type { Simulation } from "./Simulation";

/**
 * Raylı sistem bilgi katmanları (Aşama 4). Yer altı görünümü metro ağını gösterir: tünel kareleri,
 * çalışan hatların güzergâhı (hat rengiyle), istasyonlar, iki ya da daha çok hattın uğradığı
 * aktarma istasyonları, metro girişleri ve depolar. Yüzeydeki diğer her şey soluklaşır; çizim
 * motoru tünelleri ve istasyon adlarını bu katman açıkken ayrıca çizer.
 */

export const RAIL_LAYER_COLORS = {
  tunnel: "#7d88a6",
  station: "#c25bd6",
  transfer: "#ffd166",
  entrance: "#e3a8ff",
  depot: "#9aa3ad",
} as const;

export function undergroundLayer(sim: Simulation): InfoLayerData {
  const world = sim.world;
  const W = world.width;
  const tiles = new Uint8Array(W * world.height * 4);
  const buildings = new Map<number, RGBA>();
  let tunnelTiles = 0;
  const tunnelRgb = hexToRgb(RAIL_LAYER_COLORS.tunnel);
  for (let i = 0; i < world.tunnel.length; i++) {
    if (!world.tunnel[i]) continue;
    paintTile(tiles, i, tunnelRgb, 0.55);
    tunnelTiles++;
  }
  const plans = [...sim.transit.plans().values()].filter((p) => p.line.mode === "metro");
  const lineItems: LegendItem[] = [];
  const linesAt = new Map<number, number>();
  let working = 0;
  for (const p of plans) {
    const color = LINE_COLORS[p.line.color % LINE_COLORS.length];
    if (p.ok) {
      working++;
      const rgb = hexToRgb(color);
      for (const leg of p.legs) for (const t of leg.tiles) paintTile(tiles, t, rgb, 0.9);
      for (const id of new Set(p.order.seq)) linesAt.set(id, (linesAt.get(id) ?? 0) + 1);
    }
    const day = sim.transit.lastDay.get(p.line.id);
    lineItems.push(item(color, p.ok ? p.line.name : `${p.line.name} (çalışmıyor)`, p.ok ? "line" : "cross", p.ok ? Math.round(day?.carried ?? 0) : null, p.ok ? "yolcu/gün" : undefined));
  }
  let stations = 0;
  let transfers = 0;
  let entrances = 0;
  let depots = 0;
  for (const b of world.buildings.values()) {
    const def = getBuildingDef(b.defId);
    if (def.station?.modes.includes("metro")) {
      const hub = (linesAt.get(b.id) ?? 0) >= 2;
      buildings.set(b.id, rgba(hub ? RAIL_LAYER_COLORS.transfer : RAIL_LAYER_COLORS.station));
      if (hub) transfers++;
      else stations++;
    } else if (def.entrance?.modes.includes("metro")) {
      buildings.set(b.id, rgba(RAIL_LAYER_COLORS.entrance));
      entrances++;
    } else if (def.depot?.family === "metro") {
      buildings.set(b.id, rgba(RAIL_LAYER_COLORS.depot));
      depots++;
    }
  }
  const km = Math.round((tunnelTiles * TILE_METERS) / 100) / 10;
  return {
    id: "underground",
    tiles,
    buildings,
    smooth: false,
    note: `Metro tünelleri ve hatları yer altında çizilir${plans.length ? `; ${working}/${plans.length} hat çalışıyor` : ""}. Yüzeyde yalnızca metro yapıları vurgulu kalır; girişler bağlandıkları istasyona çizgiyle gösterilir.`,
    legend: [
      ...lineItems,
      item(RAIL_LAYER_COLORS.tunnel, "Metro tüneli", "line", km, "km"),
      ...visible([
        item(RAIL_LAYER_COLORS.station, "İstasyon", "dot", stations),
        item(RAIL_LAYER_COLORS.transfer, "Aktarma istasyonu (2+ hat)", "star", transfers),
        item(RAIL_LAYER_COLORS.entrance, "Metro girişi", "dot", entrances),
        item(RAIL_LAYER_COLORS.depot, "Depo", "dot", depots),
      ]),
    ],
  };
}

import { getBuildingDef } from "../../game/catalog/buildings";
import { formatMoney } from "../../game/economy/economy";
import { BALANCE } from "../../game/economy/balance";
import { networkTileCost } from "../../game/rules/networks";
import { NETWORK_NAMES, type NetworkKind } from "../../game/sim/networks";
import type { TerrainOp } from "../../game/rules/terrainTools";
import { BIOME_NAMES, PAINTABLE_TERRAINS, TERRAIN_INFO, TREE_NAMES, TreeKind, type TreeKindId } from "../../game/world/terrain";
import { session } from "../../session/GameSession";
import { TERRAIN_OP_LABEL } from "../../session/tools";
import { useUI, type ToolId } from "../../store/ui";
import { Icon } from "../common/icons";

const DIR_NAMES = ["güneye", "doğuya", "kuzeye", "batıya"];

function BuildOptions() {
  const defId = useUI((s) => s.buildDefId);
  const rot = useUI((s) => s.buildRot);
  const touch = useUI((s) => s.touchUI);
  if (!defId) return null;
  const def = getBuildingDef(defId);
  return (
    <div className="tool-options">
      <div className="to-title">
        <strong>{def.name}</strong>
        <span className="muted small">Ön cephe {DIR_NAMES[rot]} bakıyor</span>
      </div>
      <div className="row">
        <button type="button" className="btn" onClick={() => session.rotateBuilding()} title="Döndür (R)">
          <Icon name="rotateRight" />
          Döndür
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => session.setTool("select")} title="İptal (Esc / sağ tık)">
          Bitir
        </button>
      </div>
      <p className="muted small">{touch ? "Yerini seçmek için dokun, sonra Kur'a bas." : "Tıklayarak kur · R döndür · sağ tık ya da Esc bitir."}</p>
    </div>
  );
}

function RoadOptions() {
  const remove = useUI((s) => s.roadRemove);
  return (
    <div className="tool-options">
      <div className="segmented" role="group" aria-label="Yol aracı">
        <button type="button" className={!remove ? "on" : ""} aria-pressed={!remove} onClick={() => session.setRoadRemove(false)}>
          Yol yap
        </button>
        <button type="button" className={remove ? "on" : ""} aria-pressed={remove} onClick={() => session.setRoadRemove(true)}>
          Yol kaldır
        </button>
      </div>
      <p className="muted small">
        {remove
          ? `Sürükleyerek güzergâhı kaldır; bedelin yarısı iade edilir.`
          : `Basılı tutup sürükle. Kare başına ${formatMoney(BALANCE.roadPerTile)}. Shift ile geçici olarak kaldırma moduna geçilir.`}
      </p>
    </div>
  );
}

const NETWORK_TIPS: Record<NetworkKind, string> = {
  power:
    "Santralden tüketicilere hat çek. Hattın değdiği yapılar ve birbirine bitişik yapılar aynı şebekeye katılır. Yol üstüne de dikilir.",
  water:
    "Pompadan tüketicilere boru döşe. Borular yer altındadır, yalnızca su katmanında ya da bu araç açıkken görünür. Bitişik yapılar suyu birbirine taşır.",
};

function NetworkOptions() {
  const kind = useUI((s) => s.networkKind);
  const remove = useUI((s) => s.networkRemove);
  const kinds: NetworkKind[] = ["power", "water"];
  return (
    <div className="tool-options">
      <div className="segmented" role="group" aria-label="Şebeke türü">
        {kinds.map((k) => (
          <button key={k} type="button" className={kind === k ? "on" : ""} aria-pressed={kind === k} onClick={() => session.setNetworkKind(k)} data-testid={`network-${k}`}>
            <Icon name={k === "power" ? "pylon" : "drop"} size={18} />
            {NETWORK_NAMES[k]}
          </button>
        ))}
      </div>
      <div className="segmented" role="group" aria-label="Şebeke işlemi">
        <button type="button" className={!remove ? "on" : ""} aria-pressed={!remove} onClick={() => session.setNetworkRemove(false)}>
          Döşe
        </button>
        <button type="button" className={remove ? "on" : ""} aria-pressed={remove} onClick={() => session.setNetworkRemove(true)} data-testid="network-remove">
          Kaldır
        </button>
      </div>
      <p className="muted small">
        {remove
          ? "Sürükleyerek kaldır; bedelin yarısı iade edilir."
          : `${NETWORK_TIPS[kind]} Kare başına ${formatMoney(networkTileCost(kind))}. Basılı tutup sürükle; Shift ile geçici olarak kaldırma moduna geçilir.`}
      </p>
      <button type="button" className="link-btn" onClick={() => session.setLayer(kind)}>
        {kind === "power" ? "Elektrik katmanını aç" : "Su katmanını aç"}
      </button>
    </div>
  );
}

const OPS: TerrainOp[] = ["raise", "lower", "flatten", "smooth", "plant", "clear", "paint", "island"];
const OP_HELP: Record<TerrainOp, string> = {
  raise: "Basılı tuttukça zemin yükselir.",
  lower: "Basılı tuttukça zemin alçalır; kıyıda koy açılır.",
  flatten: "Tıkladığın yerin yüksekliğine düzler.",
  smooth: "Sert eğimleri yumuşatır.",
  plant: "Ağaç diker (aynı kareye üç ağaca kadar).",
  clear: "Ağaçları keser.",
  paint: "Zeminin türünü değiştirir.",
  island: "Denize tıkla: yeni bir ada yükselir.",
};

const TREE_CHOICES: (TreeKindId | "auto")[] = ["auto", TreeKind.Broadleaf, TreeKind.Pine, TreeKind.Palm, TreeKind.Cypress, TreeKind.Olive, TreeKind.Bush];

function TerrainOptions() {
  const t = useUI((s) => s.terrain);
  const set = session.setTerrainOptions.bind(session);
  return (
    <div className="tool-options terrain-options">
      <div className="op-grid" role="group" aria-label="Arazi işlemi">
        {OPS.map((op) => (
          <button key={op} type="button" className={t.op === op ? "on" : ""} aria-pressed={t.op === op} onClick={() => set({ op })}>
            {TERRAIN_OP_LABEL[op]}
          </button>
        ))}
      </div>
      <p className="muted small">{OP_HELP[t.op]}</p>
      <label className="slider">
        <span>Fırça yarıçapı</span>
        <input type="range" min={1} max={7} step={0.5} value={t.radius} onChange={(e) => set({ radius: Number(e.target.value) })} />
        <output>{t.radius.toLocaleString("tr-TR")}</output>
      </label>
      {(t.op === "raise" || t.op === "lower" || t.op === "flatten" || t.op === "smooth") && (
        <label className="slider">
          <span>Güç</span>
          <input type="range" min={0.2} max={1} step={0.1} value={t.strength} onChange={(e) => set({ strength: Number(e.target.value) })} />
          <output>{Math.round(t.strength * 100)}%</output>
        </label>
      )}
      {t.op === "paint" && (
        <div className="chips choose">
          {PAINTABLE_TERRAINS.map((id) => (
            <button key={id} type="button" className={`chip${t.paint === id ? " on" : ""}`} onClick={() => set({ paint: id })} aria-pressed={t.paint === id}>
              {TERRAIN_INFO[id].name}
            </button>
          ))}
        </div>
      )}
      {t.op === "plant" && (
        <div className="chips choose">
          {TREE_CHOICES.map((k) => (
            <button key={String(k)} type="button" className={`chip${t.treeKind === k ? " on" : ""}`} onClick={() => set({ treeKind: k })} aria-pressed={t.treeKind === k}>
              {k === "auto" ? "İklime göre" : TREE_NAMES[k]}
            </button>
          ))}
        </div>
      )}
      <p className="muted small">Yapıların ve yolların altı, kıyı sınırı ve keşfedilmemiş adalar değişmez.</p>
    </div>
  );
}

function RegionList() {
  useUI((s) => s.worldRevision);
  const selected = useUI((s) => s.selectedRegionId);
  const regions = session.game?.world.regions ?? [];
  return (
    <div className="tool-options">
      <p className="muted small">Haritada bir adaya tıkla ya da listeden seç. Keşfettiğin adalara yapı kurabilirsin.</p>
      <ul className="region-list">
        {regions.map((r) => (
          <li key={r.id}>
            <button
              type="button"
              className={selected === r.id ? "on" : ""}
              onClick={() => {
                session.selectRegion(r.id);
                session.focusRegion(r.id);
              }}
            >
              <Icon name={r.unlocked ? "unlock" : "lock"} size={16} />
              <span className="grow">
                <strong>{r.name}</strong>
                <small className="muted">{BIOME_NAMES[r.biome]}</small>
              </span>
              <span className="small">{r.unlocked ? (r.isStart ? "başlangıç" : "senin") : formatMoney(r.unlockCost)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

const TOOL_TITLES: Partial<Record<ToolId, string>> = {
  build: "Yerleştir",
  road: "Yol",
  network: "Şebeke",
  bulldoze: "Yıkım",
  terrain: "Arazi",
  regions: "Adalar",
};

function ToolBody({ tool }: { tool: ToolId }) {
  switch (tool) {
    case "build":
      return <BuildOptions />;
    case "road":
      return <RoadOptions />;
    case "network":
      return <NetworkOptions />;
    case "bulldoze":
      return (
        <div className="tool-options">
          <p className="muted small">Bir yapıya tıkla: yıkılır, harcananın yarısı iade edilir. Yolda sürükle: yol kaldırılır.</p>
        </div>
      );
    case "terrain":
      return <TerrainOptions />;
    case "regions":
      return <RegionList />;
    default:
      return null;
  }
}

/** Etkin aracın seçenekleri (araç çubuğunun yanında). */
export function ToolOptions() {
  const tool = useUI((s) => s.tool);
  const category = useUI((s) => s.category);
  // Dokunmatikte yer seçilince alttaki onay çubuğu (Döndür · Kur · İptal) aynı işi görür;
  // panel açık kalırsa çubuğun altında kalıp ekranı kapatır.
  const touchPending = useUI((s) => s.touchUI && s.tool === "build" && s.pending !== null);
  const title = TOOL_TITLES[tool];
  if (category || !title || touchPending) return null;
  return (
    <section className="panel tool-panel" aria-label={`${title} seçenekleri`}>
      <header className="panel-head">
        <h3>{title}</h3>
        <button type="button" className="icon-btn" onClick={() => session.setTool("select")} aria-label="Aracı kapat" title="Kapat (Esc)">
          <Icon name="close" />
        </button>
      </header>
      <ToolBody tool={tool} />
    </section>
  );
}

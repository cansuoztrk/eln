import { useEffect, useRef } from "react";
import type { ServiceType } from "../../game/catalog/buildings";
import { formatNumber } from "../../game/economy/economy";
import { INFO_LAYER_NAMES, INFO_LAYERS, SERVICE_LAYERS, type InfoLayerGroup, type InfoLayerId, type LegendIcon } from "../../game/sim/overlays";
import { SERVICE_NAMES, SERVICE_TYPES } from "../../game/sim/ServiceCoverageSystem";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon, type IconName } from "../common/icons";

const LAYER_ICON: Record<InfoLayerId, IconName> = {
  none: "map",
  power: "bolt",
  water: "drop",
  coverage: "heart",
  density: "people",
  occupancy: "build",
  happiness: "smile",
  roads: "road",
  roadLinks: "route",
  traffic: "car",
  roadAccess: "briefcase",
  busLines: "bus",
  ferryLines: "ferry",
  serviceTime: "clock",
  underground: "layers",
  tramLines: "tram",
  metroLines: "metro",
  railLines: "train",
  hsrLines: "hsr",
  airRoutes: "plane",
  passengers: "people",
  hubs: "focus",
};

const GROUPS: readonly { id: InfoLayerGroup; title: string; eyebrow: string }[] = [
  { id: "city", title: "Şehir", eyebrow: "City" },
  { id: "transport", title: "Yol ulaşımı", eyebrow: "Roads" },
  { id: "transit", title: "Toplu taşıma", eyebrow: "Transit" },
];

/** Lejant sayısı: uzunluklar bir ondalıkla, diğerleri tam sayı. */
function legendCount(count: number, unit: string | undefined): string {
  return `${formatNumber(count, unit === "km" ? 1 : 0)}${unit ? ` ${unit}` : ""}`;
}

/** Lejant işaretleri: renk körlüğünde de durumlar ayırt edilebilsin. */
function Glyph({ icon }: { icon: LegendIcon }) {
  const common = { stroke: "#0b1d2e", strokeWidth: 2.2, fill: "none", strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  switch (icon) {
    case "check":
      return <path d="M6 12.5l4 4L18 8" {...common} />;
    case "cross":
      return <path d="M7.5 7.5l9 9M16.5 7.5l-9 9" {...common} />;
    case "dash":
      return <path d="M7 12h10" {...common} />;
    case "bolt":
      return <path d="M13 5l-5 8h4l-1 6 5-8h-4z" {...common} strokeWidth={1.8} />;
    case "drop":
      return <path d="M12 6c-2 2.8-4 4.8-4 7a4 4 0 008 0c0-2.2-2-4.2-4-7z" {...common} strokeWidth={1.8} />;
    case "tank":
      return <path d="M8 7h8v5a4 2.5 0 01-8 0zM10 15l-1 3M14 15l1 3" {...common} strokeWidth={1.8} />;
    case "pause":
      return <path d="M9.5 7.5v9M14.5 7.5v9" {...common} />;
    case "line":
      return <path d="M5 15c4-5 10-5 14 0M7 9v6M17 9v6" {...common} strokeWidth={1.8} />;
    case "pipe":
      return <path d="M5 12h14M8 9v6M16 9v6" {...common} strokeWidth={2.4} />;
    case "star":
      return <path d="M12 6l1.8 3.7 4 .6-2.9 2.8.7 4L12 15.2 8.4 17l.7-4-2.9-2.8 4-.6z" {...common} strokeWidth={1.6} />;
    case "home":
      return <path d="M6 12l6-5 6 5v6H6z" {...common} strokeWidth={1.8} />;
    default:
      return <circle cx="12" cy="12" r="2.6" fill="#0b1d2e" />;
  }
}

function Swatch({ color, icon }: { color: string; icon: LegendIcon }) {
  return (
    <svg className="swatch" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true">
      <rect x="1.5" y="1.5" width="21" height="21" rx="6" fill={color} />
      <Glyph icon={icon} />
    </svg>
  );
}

function LayerOption({ id, on, onChoose }: { id: InfoLayerId; on: boolean; onChoose: (id: InfoLayerId) => void }) {
  return (
    <button type="button" className={`layer-opt${on ? " on" : ""}`} aria-pressed={on} onClick={() => onChoose(id)} data-testid={`layer-${id}`}>
      <Icon name={LAYER_ICON[id]} size={18} />
      <span>{INFO_LAYER_NAMES[id]}</span>
    </button>
  );
}

/** Bilgi katmanı seçimi (üst çubuktaki katman düğmesinden açılır). */
export function LayerMenu() {
  const open = useUI((s) => s.layerMenu);
  const layer = useUI((s) => s.layer);
  const service = useUI((s) => s.layerService);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const el = e.target as HTMLElement;
      if (ref.current && !ref.current.contains(el) && !el.closest?.("[data-layer-toggle]")) useUI.setState({ layerMenu: false });
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [open]);
  if (!open) return null;
  const choose = (id: InfoLayerId) => {
    if (id === "none") {
      if (layer !== "none") session.setLayer(layer);
    } else if (layer !== id) {
      session.setLayer(id);
    }
  };
  return (
    <div ref={ref} className="panel layer-menu" role="dialog" aria-label="Bilgi katmanları" data-testid="layer-menu">
      <div className="layer-menu-head">
        <span className="eyebrow" lang="en">
          Info layers
        </span>
        <h3>Bilgi katmanları</h3>
      </div>
      <ul>
        <li>
          <LayerOption id="none" on={layer === "none"} onChoose={choose} />
        </li>
      </ul>
      {GROUPS.map((group) => (
        <section key={group.id} className="layer-group" aria-label={group.title}>
          <h4>
            <span className="eyebrow" lang="en">
              {group.eyebrow}
            </span>
            {group.title}
          </h4>
          <ul>
            {INFO_LAYERS.filter((l) => l.group === group.id).map((l) => (
              <li key={l.id}>
                <LayerOption id={l.id} on={layer === l.id} onChoose={choose} />
                {SERVICE_LAYERS.includes(l.id) && layer === l.id && (
                  <div className="chips choose svc-chips" role="group" aria-label="Hizmet türü">
                    {SERVICE_TYPES.map((t: ServiceType) => (
                      <button key={t} type="button" className={`chip${service === t ? " on" : ""}`} aria-pressed={service === t} onClick={() => session.setLayerService(t)}>
                        {SERVICE_NAMES[t]}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      ))}
      <small className="muted">Kısayol: L katmanlar arasında geçer.</small>
    </div>
  );
}

/** Açık katmanın lejantı: renk + işaret + açıklama + o durumdaki yapı sayısı. */
export function Legend() {
  const legend = useUI((s) => s.legend);
  const layer = useUI((s) => s.layer);
  const service = useUI((s) => s.layerService);
  if (!legend || layer === "none") return null;
  return (
    <aside className="panel legend" aria-label="Lejant" data-testid="legend">
      <div className="legend-head">
        <Icon name={LAYER_ICON[layer]} size={18} />
        <strong>
          {INFO_LAYER_NAMES[layer]}
          {SERVICE_LAYERS.includes(layer) ? ` · ${SERVICE_NAMES[service]}` : ""}
        </strong>
        <button type="button" className="icon-btn small" aria-label="Katmanı kapat" title="Katmanı kapat" onClick={() => session.setLayer(layer)}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <ul>
        {legend.items.map((it, i) => (
          <li key={`${i}-${it.label}-${it.color}`}>
            <Swatch color={it.color} icon={it.icon} />
            <span className="legend-label">{it.label}</span>
            {it.count !== null && (
              <span className="legend-count">{legendCount(it.count, it.unit)}</span>
            )}
          </li>
        ))}
        {legend.items.length === 0 && <li className="muted small">Bu katmanda gösterilecek yapı yok.</li>}
      </ul>
      <p className="muted small">{legend.note}</p>
    </aside>
  );
}

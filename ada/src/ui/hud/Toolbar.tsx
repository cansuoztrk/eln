import { VISIBLE_CATEGORIES } from "../../game/catalog/availability";
import { session } from "../../session/GameSession";
import { useUI, type ToolId } from "../../store/ui";
import { Icon, type IconName } from "../common/icons";

const TOOLS: { id: ToolId | "buildMenu"; icon: IconName; label: string; key: string }[] = [
  { id: "select", icon: "cursor", label: "Seç", key: "V" },
  { id: "buildMenu", icon: "build", label: "İnşa", key: "B" },
  { id: "road", icon: "road", label: "Yol", key: "Y" },
  { id: "line", icon: "route", label: "Hat", key: "O" },
  { id: "network", icon: "pylon", label: "Şebeke", key: "N" },
  { id: "bulldoze", icon: "bulldoze", label: "Yık", key: "X" },
  { id: "terrain", icon: "terrain", label: "Arazi", key: "T" },
  { id: "regions", icon: "islands", label: "Adalar", key: "I" },
];

/** Sol araç çubuğu (dar ekranda altta yatay). */
export function Toolbar() {
  const tool = useUI((s) => s.tool);
  const category = useUI((s) => s.category);
  return (
    <nav className="toolbar" aria-label="Araçlar">
      {TOOLS.map((t) => {
        const active = t.id === "buildMenu" ? tool === "build" || category !== null : tool === t.id && category === null;
        return (
          <button
            key={t.id}
            type="button"
            className={`tool-btn${active ? " on" : ""}`}
            aria-pressed={active}
            title={`${t.label} (${t.key})`}
            data-testid={`tool-${t.id}`}
            onClick={() => {
              if (t.id === "buildMenu") {
                useUI.setState((s) => ({ category: s.category ? null : (VISIBLE_CATEGORIES[0]?.id ?? null) }));
              } else if (t.id === "line") {
                useUI.setState({ category: null });
                session.openLineTool();
              } else {
                useUI.setState({ category: null });
                session.setTool(t.id);
              }
            }}
          >
            <Icon name={t.icon} size={22} />
            <span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

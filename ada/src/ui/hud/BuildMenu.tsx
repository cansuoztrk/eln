import { useState } from "react";
import { buildingsInCategory, CATEGORIES, getBuildingDef, maxLevel, type BuildingDef, type PlacementKind } from "../../game/catalog/buildings";
import { formatMoney } from "../../game/economy/economy";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { statLines } from "../format";
import { useThumbnail } from "./thumbnails";

export const PLACEMENT_LABEL: Record<PlacementKind, string | null> = {
  land: null,
  coast: "Kıyıya, ön cephesi denize bakar",
  beach: "Kumsala, denize değerek",
  nearWater: "Denize en fazla 3 kare",
  roadside: "Ön cephesi yola bakar",
};

function Thumb({ id, size = 64 }: { id: string; size?: number }) {
  const url = useThumbnail(id);
  return url ? <img src={url} alt="" width={size} height={size} className="thumb" draggable={false} /> : <span className="thumb thumb-empty" style={{ width: size, height: size }} />;
}

function Card({ def, active, affordable, onFocus }: { def: BuildingDef; active: boolean; affordable: boolean; onFocus: (id: string | null) => void }) {
  const main = statLines(def.stats)[0];
  return (
    <button
      type="button"
      className={`build-card${active ? " on" : ""}`}
      onClick={() => session.chooseBuilding(def.id)}
      // Ayrıntılar yalnızca fare üzerine gelince ya da klavyeyle odaklanınca açılır. Dokunmatikte
      // parmak değer değmez açılsaydı, alttan açılan panel uzayıp kartı parmağın altından kaydırırdı.
      onPointerEnter={(e) => e.pointerType === "mouse" && onFocus(def.id)}
      onPointerLeave={(e) => e.pointerType === "mouse" && onFocus(null)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && onFocus(def.id)}
      onBlur={() => onFocus(null)}
      aria-pressed={active}
      data-testid={`build-${def.id}`}
    >
      <Thumb id={def.id} />
      <span className="build-card-text">
        <strong>{def.name}</strong>
        <span className={affordable ? "cost" : "cost short"}>{formatMoney(def.cost)}</span>
        <small className="muted">
          {def.size[0]}×{def.size[1]}
          {main ? ` · ${main.value}` : ""}
        </small>
      </span>
    </button>
  );
}

function Details({ def }: { def: BuildingDef }) {
  const lines = statLines(def.stats);
  const where = PLACEMENT_LABEL[def.placement];
  return (
    <div className="build-details">
      <p>{def.description}</p>
      <div className="chips">
        {where && <span className="chip">{where}</span>}
        <span className="chip">{maxLevel(def) > 1 ? `${maxLevel(def)} seviye` : "Tek seviye"}</span>
        <span className="chip" title="Bakım gideri zaman akışıyla birlikte Aşama 2'de kesilmeye başlayacak.">
          Bakım {formatMoney(def.upkeep)}/ay (Aşama 2)
        </span>
      </div>
      {lines.length > 0 && (
        <ul className="stat-lines compact">
          {lines.map((l) => (
            <li key={l.key}>
              <span>{l.label}</span>
              <strong className={l.tone}>{l.value}</strong>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** İnşa menüsü: kategoriler ve her yapının küçük resmi, bedeli, kapasitesi. */
export function BuildMenu() {
  const category = useUI((s) => s.category);
  const buildDefId = useUI((s) => s.buildDefId);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const [focus, setFocus] = useState<string | null>(null);
  if (!category) return null;
  const cat = CATEGORIES.find((c) => c.id === category);
  const defs = buildingsInCategory(category);
  const shown = focus ?? buildDefId;
  const shownDef = shown ? getBuildingDef(shown) : null;
  return (
    <section className="panel build-menu" aria-label="İnşa menüsü">
      <div className="cat-tabs" role="tablist">
        {CATEGORIES.map((c, i) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === category}
            className={c.id === category ? "on" : ""}
            style={{ ["--cat" as string]: c.color }}
            onClick={() => useUI.setState({ category: c.id })}
            title={`${c.name} (${i + 1})`}
          >
            <span className="cat-dot" />
            {c.name}
          </button>
        ))}
      </div>
      <header className="panel-head">
        <div>
          <div className="eyebrow" style={{ color: cat?.color }}>
            {cat?.eyebrow}
          </div>
          <h3>{cat?.name}</h3>
        </div>
        <button type="button" className="icon-btn" onClick={() => useUI.setState({ category: null })} aria-label="İnşa menüsünü kapat" title="Kapat (Esc)">
          <Icon name="close" />
        </button>
      </header>
      <div className="build-grid">
        {defs.map((d) => (
          <Card key={d.id} def={d} active={d.id === buildDefId} affordable={unlimited || money >= d.cost} onFocus={setFocus} />
        ))}
      </div>
      {shownDef && shownDef.category === category && <Details def={shownDef} />}
    </section>
  );
}

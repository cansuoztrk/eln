import { useState } from "react";
import { availableBuildingsInCategory, categoryKey, VISIBLE_CATEGORIES } from "../../game/catalog/availability";
import { CATEGORIES, getBuildingDef, maxLevel, type BuildingDef, type PlacementKind } from "../../game/catalog/buildings";
import { formatMoney } from "../../game/economy/economy";
import { buildingProfile } from "../../game/sim/profile";
import { SERVICE_NAMES } from "../../game/sim/ServiceCoverageSystem";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { statLines, statUse } from "../format";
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
  const main = statLines(def.stats, statUse(def))[0];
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

/** Çalışma şartı: simülasyonun kullandığı profilden. */
function needsText(power: boolean, water: boolean): string | null {
  if (power && water) return "Elektrik ve su gerekir";
  if (power) return "Elektrik gerekir";
  if (water) return "Su gerekir";
  return null;
}

function Details({ def }: { def: BuildingDef }) {
  const profile = buildingProfile(def);
  const lines = statLines(def.stats, statUse(def));
  const where = PLACEMENT_LABEL[def.placement];
  const needs = needsText(profile.operationalRequirements.power, profile.operationalRequirements.water);
  return (
    <div className="build-details">
      <p>{def.description}</p>
      <div className="chips">
        {where && <span className="chip">{where}</span>}
        <span className="chip">{maxLevel(def) > 1 ? `${maxLevel(def)} seviye` : "Tek seviye"}</span>
        <span className="chip" title="Ay sonunda kasadan düşülür.">
          Bakım {formatMoney(profile.monthlyMaintenance)}/ay
        </span>
        {needs && <span className="chip">{needs}</span>}
        {profile.serviceType && <span className="chip">Hizmet: {SERVICE_NAMES[profile.serviceType]}</span>}
        {profile.productionCost > 0 && (
          <span className="chip" title="Gerçekte üretilen miktarla orantılıdır; ay sonunda kasadan düşülür.">
            Üretim gideri tam kapasitede {formatMoney((profile.electricityProduction + profile.waterProduction) * profile.productionCost)}/ay
          </span>
        )}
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
  const defs = availableBuildingsInCategory(category);
  const shown = focus ?? buildDefId;
  const shownDef = shown ? getBuildingDef(shown) : null;
  return (
    <section className="panel build-menu" aria-label="İnşa menüsü">
      <div className="cat-tabs" role="tablist">
        {VISIBLE_CATEGORIES.map((c, i) => (
          <button
            key={c.id}
            type="button"
            role="tab"
            aria-selected={c.id === category}
            className={c.id === category ? "on" : ""}
            style={{ ["--cat" as string]: c.color }}
            onClick={() => useUI.setState({ category: c.id })}
            title={`${c.name} (${categoryKey(i)})`}
          >
            <span className="cat-dot" />
            {c.name}
          </button>
        ))}
      </div>
      <header className="panel-head">
        <div>
          <div className="eyebrow" lang="en" style={{ color: cat?.color }}>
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

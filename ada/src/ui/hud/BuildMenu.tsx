import { useState } from "react";
import { availableBuildingsInCategory, availableTracksInCategory, categoryKey, VISIBLE_CATEGORIES } from "../../game/catalog/availability";
import { CATEGORIES, getBuildingDef, maxLevel, type BuildingDef, type PlacementKind } from "../../game/catalog/buildings";
import { TRACK_BY_KEY, type TrackTypeDef, type TrackTypeKey } from "../../game/catalog/rail";
import { formatMoney } from "../../game/economy/economy";
import { buildingProfile } from "../../game/sim/profile";
import { SERVICE_NAMES } from "../../game/sim/ServiceCoverageSystem";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { statLines, statUse, TRACK_ROAD_TEXT } from "../format";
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

/**
 * Ray türünün küçük resmi, kodla çizilir: balast, traversler ve raylar (çift hatta iki hat);
 * metro tünelinde kemerli bir tünel ağzı, pistte orta çizgi.
 */
function TrackThumb({ def, size = 64 }: { def: TrackTypeDef; size?: number }) {
  const runway = def.key === "runway" || def.key === "taxiway";
  const offsets = def.tracks === 2 ? [-8, 8] : [0];
  const sleepers: number[] = [];
  for (let x = -6; x <= 70; x += 6) sleepers.push(x);
  return (
    <svg className="thumb" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="10" fill={def.level === 1 ? "#1c2130" : "#2b3a30"} />
      {def.level === 1 && <path d="M6 64 V34 A26 26 0 0 1 58 34 V64 Z" fill="#283044" stroke={def.color} strokeWidth="2.5" />}
      <g transform="rotate(-28 32 34) translate(0 2)">
        {runway ? (
          <>
            <rect x="-8" y={def.key === "runway" ? 22 : 26} width="80" height={def.key === "runway" ? 20 : 12} fill="#4d545d" />
            <line x1="-8" x2="72" y1="32" y2="32" stroke={def.key === "runway" ? "#f1f3f5" : "#f4c15d"} strokeWidth="1.6" strokeDasharray={def.key === "runway" ? "6 5" : undefined} />
          </>
        ) : (
          offsets.map((o) => (
            <g key={o}>
              <rect x="-8" y={32 + o - 6.5} width="80" height="13" fill={def.family === "tram" ? "#5d6168" : "#8b8173"} />
              {sleepers.map((x) => (
                <rect key={x} x={x} y={32 + o - 5.5} width="2.6" height="11" fill="#6a5644" />
              ))}
              <line x1="-8" x2="72" y1={32 + o - 3.2} y2={32 + o - 3.2} stroke="#dfe4ea" strokeWidth="1.5" />
              <line x1="-8" x2="72" y1={32 + o + 3.2} y2={32 + o + 3.2} stroke="#dfe4ea" strokeWidth="1.5" />
            </g>
          ))
        )}
      </g>
      <rect x="4" y="56" width="56" height="4" rx="2" fill={def.color} />
    </svg>
  );
}

function TrackCard({ def, active, affordable, onFocus }: { def: TrackTypeDef; active: boolean; affordable: boolean; onFocus: (id: string | null) => void }) {
  const focusId = `track:${def.key}`;
  return (
    <button
      type="button"
      className={`build-card${active ? " on" : ""}`}
      onClick={() => session.chooseTrack(def.id)}
      onPointerEnter={(e) => e.pointerType === "mouse" && onFocus(focusId)}
      onPointerLeave={(e) => e.pointerType === "mouse" && onFocus(null)}
      onFocus={(e) => e.currentTarget.matches(":focus-visible") && onFocus(focusId)}
      onBlur={() => onFocus(null)}
      aria-pressed={active}
      data-testid={`track-${def.key}`}
    >
      <TrackThumb def={def} />
      <span className="build-card-text">
        <strong>{def.name}</strong>
        <span className={affordable ? "cost" : "cost short"}>{formatMoney(def.costPerTile)}/kare</span>
        <small className="muted">
          {def.maxSpeedKmh} km/sa · {def.tracks === 2 ? "çift hat" : "tek hat"}
        </small>
      </span>
    </button>
  );
}

/** Ray türünün ayrıntısı: yalnızca çizim kurallarının ve hız profilinin kullandığı katalog değerleri. */
function TrackDetails({ def }: { def: TrackTypeDef }) {
  return (
    <div className="build-details">
      <p>{def.description}</p>
      <div className="chips">
        <span className="chip">{def.level === 1 ? "Yer altında" : TRACK_ROAD_TEXT[def.road]}</span>
        {def.level === 0 && <span className="chip">{def.bridges ? "Suyu ray köprüsüyle geçer" : "Suya kurulamaz"}</span>}
        <span className="chip">{def.maxTurn === 0 ? "Dönemez" : `Bir karede en çok ${def.maxTurn * 45}° döner`}</span>
        <span className="chip" title="Ay sonunda kasadan düşülür.">
          Bakım kare başına {formatMoney(def.upkeepPerTile)}/ay
        </span>
      </div>
      <ul className="stat-lines compact">
        <li>
          <span>Hız sınırı</span>
          <strong>{def.maxSpeedKmh} km/sa</strong>
        </li>
        {def.maxTurn >= 1 && def.curveSpeedKmh[0] > 0 && (
          <li>
            <span>45° virajda</span>
            <strong>{def.curveSpeedKmh[0]} km/sa</strong>
          </li>
        )}
        {def.maxTurn >= 2 && def.curveSpeedKmh[1] > 0 && (
          <li>
            <span>90° virajda</span>
            <strong>{def.curveSpeedKmh[1]} km/sa</strong>
          </li>
        )}
      </ul>
    </div>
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
  const trackOn = useUI((s) => (s.tool === "track" && !s.trackRemove ? s.trackType : null));
  const [focus, setFocus] = useState<string | null>(null);
  if (!category) return null;
  const cat = CATEGORIES.find((c) => c.id === category);
  const defs = availableBuildingsInCategory(category);
  const tracks = availableTracksInCategory(category);
  const shown = focus ?? buildDefId;
  const shownTrack = shown?.startsWith("track:") ? TRACK_BY_KEY[shown.slice(6) as TrackTypeKey] : null;
  const shownDef = shown && !shownTrack ? getBuildingDef(shown) : null;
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
        {tracks.map((t) => (
          <TrackCard key={t.id} def={t} active={trackOn === t.id} affordable={unlimited || money >= t.costPerTile} onFocus={setFocus} />
        ))}
        {defs.map((d) => (
          <Card key={d.id} def={d} active={d.id === buildDefId} affordable={unlimited || money >= d.cost} onFocus={setFocus} />
        ))}
      </div>
      {shownTrack && tracks.includes(shownTrack) && <TrackDetails def={shownTrack} />}
      {shownDef && shownDef.category === category && <Details def={shownDef} />}
    </section>
  );
}

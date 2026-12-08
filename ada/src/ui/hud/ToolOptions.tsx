import { Fragment } from "react";
import { availableTracksInCategory, TRACK_FAMILY_CATEGORY } from "../../game/catalog/availability";
import { CATEGORIES, getBuildingDef } from "../../game/catalog/buildings";
import { TRACK_TYPES } from "../../game/catalog/rail";
import { BRIDGE_TYPE_ORDER, BRIDGE_TYPES, isRailMode, LINE_MODES, LINE_VEHICLES, MODES, ROAD_TYPE_ORDER, ROAD_TYPES, roadCapacity } from "../../game/catalog/transport";
import { fleetChangeCost, headwayChoices, isStopFor, LINE_COLORS, lineDailyCost, MAX_LINE_VEHICLES } from "../../game/transport/lines";
import { idleVehiclesWarning } from "../../game/transport/railLines";
import { stationName } from "../../game/transport/stations";
import { formatKm, formatMinutes, TRACK_ROAD_TEXT } from "../format";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import { networkTileCost } from "../../game/rules/networks";
import { NETWORK_NAMES, type NetworkKind } from "../../game/sim/networks";
import type { TerrainOp } from "../../game/rules/terrainTools";
import { BIOME_NAMES, PAINTABLE_TERRAINS, TERRAIN_INFO, TREE_NAMES, TreeKind, type TreeKindId } from "../../game/world/terrain";
import { session } from "../../session/GameSession";
import { TERRAIN_OP_LABEL } from "../../session/tools";
import { useUI, type RoadMode, type ToolId } from "../../store/ui";
import { Icon } from "../common/icons";
import { MODE_ICON, MODE_TIPS, STOP_WORDS } from "../modes";
import { AirLineFields } from "./AirLineOptions";
import { FleetStepper, fleetPriceText } from "./LineFleet";
import { ScheduleFields } from "./ScheduleFields";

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

const ROAD_MODES: { id: RoadMode; label: string }[] = [
  { id: "build", label: "Yol" },
  { id: "bridge", label: "Köprü" },
  { id: "remove", label: "Kaldır" },
];

function RoadOptions() {
  const mode = useUI((s) => s.roadMode);
  const roadType = useUI((s) => s.roadType);
  const bridgeType = useUI((s) => s.bridgeType);
  const road = ROAD_TYPES[roadType];
  const bridge = BRIDGE_TYPES[bridgeType];
  return (
    <div className="tool-options">
      <div className="segmented" role="group" aria-label="Yol aracı">
        {ROAD_MODES.map((m) => (
          <button key={m.id} type="button" className={mode === m.id ? "on" : ""} aria-pressed={mode === m.id} onClick={() => session.setRoadMode(m.id)} data-testid={`road-mode-${m.id}`}>
            {m.label}
          </button>
        ))}
      </div>
      {mode !== "remove" && (
        <>
          <div className="type-list" role="group" aria-label={mode === "bridge" ? "Köprünün üstündeki yol" : "Yol türü"}>
            {ROAD_TYPE_ORDER.map((id) => {
              const d = ROAD_TYPES[id];
              const on = roadType === id;
              return (
                <button key={id} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => session.setRoadType(id)} data-testid={`road-type-${d.key}`}>
                  <span className="type-swatch" style={{ background: d.color }} aria-hidden="true" />
                  <span className="grow">
                    <strong>{d.name}</strong>
                    <small className="muted">
                      {d.speedKmh} km/sa · {d.lanes}+{d.lanes} şerit
                    </small>
                  </span>
                  <span className="small">{formatMoney(d.costPerTile)}</span>
                </button>
              );
            })}
          </div>
          <p className="muted small">
            {road.description} Yön başına saatte {formatNumber(roadCapacity(road))} araç; bakım kare başına {formatMoney(road.upkeepPerTile)}/ay.
          </p>
        </>
      )}
      {mode === "bridge" && (
        <>
          <div className="type-list" role="group" aria-label="Köprü türü">
            {BRIDGE_TYPE_ORDER.map((id) => {
              const d = BRIDGE_TYPES[id];
              const on = bridgeType === id;
              return (
                <button key={id} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => session.setBridgeType(id)} data-testid={`bridge-type-${d.key}`}>
                  <span className="grow">
                    <strong>{d.name}</strong>
                    <small className="muted">en fazla {d.maxSpan} kare açıklık</small>
                  </span>
                  <span className="small">{formatMoney(d.costPerTile)}/kare</span>
                </button>
              );
            })}
          </div>
          <p className="muted small">
            {bridge.description} Kıyıdaki bir uçtan karşı kıyıya düz sürükle; köprü karesi başına üstündeki yolun bedeli de eklenir, bakımı {formatMoney(bridge.upkeepPerTile)}/ay.
          </p>
        </>
      )}
      {mode === "remove" && <p className="muted small">Sürükleyerek güzergâhı kaldır; bedelin yarısı iade edilir. Köprüye değen kaldırma bütün açıklığı kaldırır. Ağ bölünecekse önizleme söyler.</p>}
      {mode === "build" && <p className="muted small">Mevcut bir yolun üstünden sürüklersen türü değişir (yükseltmede fark ödenir). Shift ile geçici olarak kaldırma moduna geçilir.</p>}
    </div>
  );
}

/** Ray aracı: aynı ailedeki ray türleri (tramvay: çift ya da tek hat; demiryolu: banliyö ya da hızlı tren), döşe ya da kaldır. */
function TrackOptions() {
  const type = useUI((s) => s.trackType);
  const remove = useUI((s) => s.trackRemove);
  const touch = useUI((s) => s.touchUI);
  const def = TRACK_TYPES[type];
  const category = TRACK_FAMILY_CATEGORY[def.family];
  const family = availableTracksInCategory(category);
  const cat = CATEGORIES.find((c) => c.id === category);
  return (
    <div className="tool-options">
      <div className="segmented" role="group" aria-label="Ray aracı">
        <button type="button" className={remove ? "" : "on"} aria-pressed={!remove} onClick={() => session.setTrackRemove(false)} data-testid="track-mode-build">
          Döşe
        </button>
        <button type="button" className={remove ? "on" : ""} aria-pressed={remove} onClick={() => session.setTrackRemove(true)} data-testid="track-mode-remove">
          Kaldır
        </button>
      </div>
      {!remove && (
        <>
          <div className="type-list" role="group" aria-label="Ray türü">
            {family.map((d) => {
              const on = type === d.id;
              return (
                <button key={d.id} type="button" className={on ? "on" : ""} aria-pressed={on} onClick={() => session.chooseTrack(d.id)} data-testid={`track-type-${d.key}`}>
                  <span className="type-swatch" style={{ background: d.color }} aria-hidden="true" />
                  <span className="grow">
                    <strong>{d.name}</strong>
                    <small className="muted">
                      {d.maxSpeedKmh} km/sa · {d.tracks === 2 ? "çift hat" : "tek hat"}
                    </small>
                  </span>
                  <span className="small">{formatMoney(d.costPerTile)}/kare</span>
                </button>
              );
            })}
          </div>
          <p className="muted small">
            {def.description} {def.level === 1 ? "" : `${TRACK_ROAD_TEXT[def.road]} ${def.bridges ? "Suyu ray köprüsüyle geçer." : "Suya kurulamaz."}`} {def.maxTurn === 0 ? "Dönemez." : `Bir karede en çok ${def.maxTurn * 45}° döner.`} Bakım kare başına {formatMoney(def.upkeepPerTile)}/ay.
          </p>
        </>
      )}
      <p className="muted small">
        {remove
          ? `Sürükleyerek güzergâhı kaldır; bedelin yarısı iade edilir. ${def.level === 1 ? "Yalnızca metro tünelleri kaldırılır." : "Köprüye değen kaldırma bütün açıklığı kaldırır."}`
          : `Mevcut raya değen uçlar ona bağlanır; aynı ailedeki bir rayın boyunca sürüklersen türü değişir, kesişme ve kavşakta mevcut ray türünü korur.${touch ? "" : " Shift ile geçici olarak kaldırma moduna geçilir."}`}
      </p>
      {cat && (
        <button type="button" className="btn btn-ghost" onClick={() => session.openCategory(category)} data-testid="track-category">
          {cat.name} yapıları
        </button>
      )}
    </div>
  );
}

function LineOptions() {
  const d = useUI((s) => s.lineDraft);
  // Taslağın çözümü dünyaya ve çalışan yapılara bağlıdır.
  useUI((s) => s.worldRevision);
  useUI((s) => s.sim?.version);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const game = session.game;
  if (!d || !game) return null;
  const plan = session.linePreview();
  const mode = d.mode;
  const v = LINE_VEHICLES[mode];
  const words = STOP_WORDS[mode];
  const transit = game.sim.transit;
  const cur = d.editing !== null ? transit.lineOf(d.editing) : null;
  const color = LINE_COLORS[(d.editing !== null ? (cur?.color ?? 0) : transit.nextLineId - 1) % LINE_COLORS.length];
  const nameOf = (id: number) => {
    const b = game.world.buildings.get(id);
    return b ? stationName(game.world, b) : "Yıkılmış durak";
  };
  const placeholder = d.editing !== null ? (cur?.name ?? "") : `${MODES[mode].name} hattı ${transit.nextLineId}`;
  // Raylı hat: araçlar satın alınır; bedel taslağın sayısıyla düzenlenen hattın sayısı arasındaki farktır.
  const rail = isRailMode(mode);
  const owned = cur?.vehicles ?? 0;
  const fleetCost = rail ? fleetChangeCost(mode, owned, d.vehicles) : 0;
  const fleetBlock = rail && plan?.ok && d.vehicles > owned ? game.fleetProblem(plan, d.vehicles) : null;
  const short = fleetCost > 0 && !unlimited && fleetCost > money;
  const headway = plan?.ok ? plan.headway : d.headway;
  const capacity = (60 / headway) * v.capacity;
  const noStopBuildings = !d.stops.length && ![...game.world.buildings.values()].some((b) => isStopFor(mode, b.defId));
  const stopCategory = getBuildingDef(MODES[mode].stopBuildings[0]).category;
  const vname = v.name.toLocaleLowerCase("tr");
  const head = (
    <>
      <div className="mode-grid" role="group" aria-label="Hat türü">
        {LINE_MODES.map((m) => {
          const locked = d.editing !== null || (d.stops.length > 0 && m !== mode);
          return (
            <button key={m} type="button" className={mode === m ? "on" : ""} aria-pressed={mode === m} disabled={locked} onClick={() => m !== mode && session.startLine(m)} data-testid={`line-mode-${m}`}>
              <Icon name={MODE_ICON[m]} size={18} />
              <span>{MODES[m].name}</span>
            </button>
          );
        })}
      </div>
      <label className="field">
        <span className="muted small">Hat adı</span>
        <input type="text" value={d.name} placeholder={placeholder} maxLength={40} onChange={(e) => session.updateLineDraft({ name: e.target.value })} data-testid="line-name" />
      </label>
    </>
  );
  // Uçuş hattının alanları ayrıdır: uçak türü, ana üs ve varış (haritadaki havalimanı ya da harita dışı şehir).
  if (mode === "air") {
    return (
      <div className="tool-options">
        {head}
        <AirLineFields d={d} plan={plan} color={color} />
      </div>
    );
  }
  return (
    <div className="tool-options">
      {head}
      {d.stops.length ? (
        <ol className="stop-list" aria-label="Duraklar">
          {d.stops.map((id, k) => {
            const via = mode === "ferry" ? (d.waypoints[k]?.length ?? 0) : 0;
            // Araya ekleme: iki durağın arasına (halkada son ile ilk durağın arasına da).
            const between = k < d.stops.length - 1 || (d.loop && d.stops.length >= 3);
            const here = d.insert?.at === k + 1;
            return (
              <Fragment key={`${id}-${k}`}>
                <li>
                  <span className="stop-num" style={{ background: color }}>
                    {k + 1}
                  </span>
                  <span className="grow">
                    {nameOf(id)}
                    {via > 0 && <small className="muted"> · sonra {via} ara nokta</small>}
                  </span>
                  {between && (
                    <button
                      type="button"
                      className={`icon-btn small${here ? " on" : ""}`}
                      aria-label={`${k + 1}. duraktan sonra araya durak ekle`}
                      aria-pressed={here}
                      title="Bu duraktan sonra araya durak ekle"
                      onClick={() => (here ? session.endLineInsert() : session.beginLineInsert(k))}
                      data-testid={`line-insert-${k}`}
                    >
                      <Icon name="plus" size={14} />
                    </button>
                  )}
                  <button type="button" className="icon-btn small" aria-label={`${k + 1}. durağı çıkar`} title="Durağı çıkar" onClick={() => session.removeLineStop(k)}>
                    <Icon name="close" size={14} />
                  </button>
                </li>
                {here && (
                  <li className="stop-insert" data-testid="line-insert-slot">
                    <span className="stop-num" aria-hidden="true">
                      +
                    </span>
                    <span className="grow">Araya eklenecek {words.acc} haritada seç.</span>
                    <button type="button" className="btn btn-ghost small" onClick={() => session.endLineInsert()}>
                      Bitti
                    </button>
                  </li>
                )}
              </Fragment>
            );
          })}
        </ol>
      ) : (
        <>
          <p className="muted small" data-testid="line-tip">
            Haritada sırayla {words.dat} tıkla. {MODE_TIPS[mode]}
          </p>
          {noStopBuildings && (
            <p className="muted small" data-testid="line-no-stops">
              Haritada henüz {words.kind} yok.{" "}
              <button type="button" className="link-btn" onClick={() => session.openCategory(stopCategory)}>
                Kurmak için yapılara bak
              </button>
            </p>
          )}
        </>
      )}
      <div className="segmented" role="group" aria-label="Hat düzeni">
        <button type="button" className={!d.loop ? "on" : ""} aria-pressed={!d.loop} onClick={() => session.updateLineDraft({ loop: false })}>
          Gidiş-dönüş
        </button>
        <button type="button" className={d.loop ? "on" : ""} aria-pressed={d.loop} disabled={d.stops.length < 3} onClick={() => session.updateLineDraft({ loop: true })} title="En az üç durak gerekir">
          Halka
        </button>
      </div>
      <div>
        <span className="muted small">Sefer aralığı</span>
        <div className="chips choose" role="group" aria-label="Sefer aralığı">
          {headwayChoices(mode).map((h) => (
            <button key={h} type="button" className={`chip${d.headway === h ? " on" : ""}`} aria-pressed={d.headway === h} onClick={() => session.updateLineDraft({ headway: h })} data-testid={`draft-headway-${h}`}>
              {h} dk
            </button>
          ))}
        </div>
      </div>
      <ScheduleFields value={d} onChange={(patch) => session.updateLineDraft(patch)} testPrefix="draft" />
      {rail && (
        <div className="fleet-fields">
          <FleetStepper mode={mode} value={d.vehicles} onChange={(n) => session.updateLineDraft({ vehicles: n })} testPrefix="draft" />
          <button
            type="button"
            className="btn btn-ghost small"
            disabled={!plan?.needed || plan.needed === d.vehicles}
            onClick={() => plan?.needed && session.updateLineDraft({ vehicles: Math.min(MAX_LINE_VEHICLES, plan.needed) })}
            data-testid="draft-vehicles-needed"
          >
            Sefer aralığı için gereken kadar{plan?.needed ? ` (${plan.needed})` : ""}
          </button>
          <p className="muted small">
            {fleetPriceText(mode)}
            {plan?.rail ? ` Depolarda bu hat için ${plan.rail.room} araçlık yer var.` : ""}
          </p>
        </div>
      )}
      {plan?.ok ? (
        <ul className="stat-lines" data-testid="line-preview">
          <li>
            <span>Bir tur</span>
            <strong>
              {formatMinutes(plan.cycle)} · {formatKm(plan.meters)}
            </strong>
          </li>
          {rail ? (
            <>
              <li>
                <span>Çalışan araç</span>
                <strong data-testid="line-preview-operating">
                  {plan.vehicles} / gereken {plan.needed}
                </strong>
              </li>
              <li>
                <span>Etkin sefer aralığı</span>
                <strong data-testid="line-preview-headway">{formatNumber(Math.round(plan.headway * 10) / 10, 1)} dk</strong>
              </li>
            </>
          ) : (
            <li>
              <span>Gereken araç</span>
              <strong>
                {plan.vehicles} {vname}
              </strong>
            </li>
          )}
          <li>
            <span>Kapasite</span>
            <strong>saatte {formatNumber(capacity)} yolcu</strong>
          </li>
          <li>
            <span>İşletme gideri</span>
            <strong>{formatMoney(Math.round(lineDailyCost(plan)))}/gün</strong>
          </li>
          {fleetCost !== 0 && (
            <li>
              <span>
                {Math.abs(d.vehicles - owned)} araç {fleetCost > 0 ? "alınacak" : "satılacak"}
              </span>
              <strong className={fleetCost > 0 ? "minus" : "plus"} data-testid="line-preview-fleet-cost">
                {fleetCost > 0 ? "−" : "+"}
                {formatMoney(Math.abs(fleetCost))}
              </strong>
            </li>
          )}
        </ul>
      ) : (
        plan &&
        d.stops.length >= 2 && (
          <ul className="problems" data-testid="line-problems">
            {plan.problems.map((p) => (
              <li key={p}>
                <Icon name="alert" size={14} />
                {p}
              </li>
            ))}
          </ul>
        )
      )}
      {plan?.ok && (plan.warnings.length > 0 || fleetBlock || short) && (
        <ul className="problems warn" data-testid="line-warnings">
          {[
            ...(fleetBlock ? [fleetBlock] : []),
            ...(short ? ["Bütçe yetersiz: araçları almaya para yetmiyor."] : []),
            // Araç alımı engellendiyse "depoda yer yok" uyarısı aynı şeyi yineler.
            ...plan.warnings.filter((w) => !fleetBlock || w !== idleVehiclesWarning(plan.fleet ?? 0, d.vehicles)),
          ].map((p) => (
            <li key={p}>
              <Icon name="alert" size={14} />
              {p}
            </li>
          ))}
        </ul>
      )}
      <div className="row wrap">
        <button type="button" className="btn btn-primary" disabled={!plan?.ok || !!fleetBlock || short} onClick={() => session.commitLine()} data-testid="line-commit">
          <Icon name="check" />
          {d.editing !== null ? "Kaydet" : "Hattı kur"}
        </button>
        <button type="button" className="btn" disabled={!d.stops.length} onClick={() => session.undoLineStep()} title="Son adımı geri al (Esc)">
          Geri al
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => session.discardLine()}>
          Vazgeç
        </button>
      </div>
      <p className="muted small">Bilet ücreti ve hat listesi Ulaşım panelinde.</p>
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
  line: "Toplu taşıma hattı",
  track: "Ray",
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
    case "line":
      return <LineOptions />;
    case "track":
      return <TrackOptions />;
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
  const trackLevel = useUI((s) => TRACK_TYPES[s.trackType].level);
  const airLine = useUI((s) => s.lineDraft?.mode === "air");
  const title = tool === "track" && trackLevel === 1 ? "Metro tüneli" : tool === "line" && airLine ? "Uçuş hattı" : TOOL_TITLES[tool];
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

import { useState } from "react";
import { CATEGORIES, getBuildingDef, maxLevel, statsAtLevel } from "../../game/catalog/buildings";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import { SERVICE_NAMES, SERVICE_TYPES } from "../../game/sim/ServiceCoverageSystem";
import { HOUSEHOLD_KIND_NAMES, HOUSEHOLD_KINDS } from "../../game/sim/state";
import { buildingHasRoadAccess } from "../../game/rules/placement";
import { toMeters } from "../../game/world/regions";
import { BIOME_DESCRIPTIONS, BIOME_NAMES } from "../../game/world/terrain";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { formatMinutes, statLines, statUse } from "../format";
import { serviceLimitMinutes } from "../../game/transport/accessibility";
import { PLACEMENT_LABEL } from "./BuildMenu";
import { kw, m3, pct } from "./Panels";
import { useThumbnail } from "./thumbnails";
import { SheetCollapse, useRevealMap } from "./sheet";
import { LineDetails, RoadDetails, StopInfo } from "./TransportPanels";

const FACING = ["Güney", "Doğu", "Kuzey", "Batı"];

type Tone = "plus" | "minus" | "warn" | undefined;

function Fact({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: Tone; testId?: string }) {
  return (
    <li>
      <span>{label}</span>
      <strong className={tone} data-testid={testId}>
        {value}
      </strong>
    </li>
  );
}

/** Hizmet yapısının yol üzerinden ulaştığı konutlar (hizmet kapsamının kullandığı süre sınırıyla). */
function ServiceReachFacts({ id, radius }: { id: number; radius: number }) {
  const layer = useUI((s) => s.layer);
  const reach = session.game?.sim.services.reachOf(id) ?? null;
  const limit = reach?.limit ?? serviceLimitMinutes(radius);
  const showing = layer === "serviceTime";
  const revealMap = useRevealMap();
  return (
    <>
      <Fact label="Hizmet alanı" value={`yol üzerinden ${formatNumber(limit, 1)} dk`} />
      {reach && !reach.roadAccess ? (
        <Fact label="Ulaştığı konut" value="yol girişi yok: hiçbir konuta ulaşmıyor" tone="minus" testId="service-reach" />
      ) : (
        <Fact label="Ulaştığı konut" value={reach ? formatNumber(reach.homes.length) : "çalışmıyor"} testId="service-reach" />
      )}
      <li className="fact-action">
        <button
          type="button"
          className={`btn small${showing ? " on" : ""}`}
          onClick={() => {
            session.showServiceReach(id);
            revealMap();
          }}
          aria-pressed={showing}
          data-testid="service-reach-show"
        >
          <Icon name="clock" size={16} /> Ulaştığı konutları haritada göster
        </button>
      </li>
    </>
  );
}

/**
 * Yapının simülasyondaki o anki durumu: çalışıyor mu, elektrik ve su, sakinler, çalışanlar,
 * hizmet yükü ve aylık para. Değerler simülasyonun kendi kayıtlarından okunur.
 */
function BuildingStatus({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  const game = session.game;
  const b = game?.world.buildings.get(id);
  if (!game || !b) return null;
  const sim = game.sim;
  const city = sim.city;
  const p = city.profileOf(b);
  const s = city.sim(b.id);
  const money = sim.finance.buildingMoney(b);
  const needsPower = p.operationalRequirements.power;
  const needsWater = p.operationalRequirements.water;
  const missing = [needsPower && !s.powered ? "elektrik" : "", needsWater && !s.watered ? "su" : ""].filter(Boolean);
  const isProducer = p.electricityProduction > 0 || p.waterProduction > 0 || p.waterStorage > 0;
  const status = !needsPower && !needsWater ? "Elektrik ve su gerekmiyor" : missing.length === 0 ? "Çalışıyor" : `Çalışmıyor: ${missing.join(" ve ")} yok`;
  const supply = (kind: "power" | "water") => {
    const served = kind === "power" ? s.powered : s.watered;
    const net = kind === "power" ? s.powerNet : s.waterNet;
    const sources = kind === "power" ? sim.power.sourceNets : sim.water.sourceNets;
    if (served) return { text: "karşılanıyor", tone: "plus" as Tone };
    // Yapının alanı da şebekenin bir parçasıdır; önemli olan bu parçada bir üretici olup olmadığı.
    if (net < 0 || !sources.has(net)) return { text: kind === "power" ? "hiçbir santrale bağlı değil" : "hiçbir su tesisine bağlı değil", tone: "minus" as Tone };
    return { text: kind === "power" ? "kesik: üretim yetmiyor" : "kesik: su yetmiyor", tone: "minus" as Tone };
  };
  const households = p.residentialCapacity > 0 ? city.householdsIn(b.id) : [];
  const kinds = HOUSEHOLD_KINDS.map((k) => ({ k, n: households.filter((h) => h.kind === k).length })).filter((x) => x.n > 0);
  const monthlyIn = money.tax + money.operating;
  const monthlyOut = money.maintenance + money.production;
  return (
    <>
      <h4>Durum</h4>
      <ul className="facts" data-testid="building-status">
        <Fact label="Durum" value={status} tone={missing.length ? "minus" : needsPower || needsWater ? "plus" : undefined} testId="building-state" />
        {needsPower && <Fact label="Elektrik" value={`${kw(p.electricityDemand)} · ${supply("power").text}`} tone={supply("power").tone} testId="building-power" />}
        {needsWater && <Fact label="Su" value={`${m3(p.waterDemand)} · ${supply("water").text}`} tone={supply("water").tone} testId="building-water" />}
        {p.electricityProduction > 0 && (
          <Fact label="Elektrik üretimi" value={`${kw(s.output)} / ${kw(p.electricityProduction)}${s.producing ? "" : " · durdu"}`} tone={s.producing ? undefined : "minus"} />
        )}
        {p.waterProduction > 0 && <Fact label="Su üretimi" value={`${m3(s.output)} / ${m3(p.waterProduction)}${s.producing ? "" : " · durdu"}`} tone={s.producing ? undefined : "minus"} />}
        {p.waterStorage > 0 && <Fact label="Depodaki su" value={`${formatNumber(Math.round(s.stored))} / ${formatNumber(p.waterStorage)} m³`} />}
        {isProducer && !s.producing && <Fact label="Neden" value={missing.length ? `${missing.join(" ve ")} gerekiyor` : "girdi yetmiyor"} tone="warn" />}
        {p.residentialCapacity > 0 && (
          <>
            <Fact label="Sakinler" value={`${formatNumber(s.occupants)} / ${formatNumber(p.residentialCapacity)} kişi`} testId="building-residents" />
            <Fact label="Hane" value={households.length ? `${households.length} · ${kinds.map((x) => `${x.n} ${HOUSEHOLD_KIND_NAMES[x.k].toLocaleLowerCase("tr")}`).join(", ")}` : "boş"} />
            <Fact
              label="Mutluluk"
              value={s.happiness === null ? "— (kimse yaşamıyor)" : `${Math.round(s.happiness)} / 100`}
              tone={s.happiness === null ? undefined : s.happiness < 35 ? "minus" : s.happiness < 55 ? "warn" : "plus"}
              testId="building-happiness"
            />
          </>
        )}
        {p.jobsCapacity > 0 && <Fact label="Çalışan" value={`${formatNumber(s.employees)} / ${formatNumber(p.jobsCapacity)} kişi`} tone={s.employees < p.jobsCapacity && s.active ? "warn" : undefined} testId="building-staff" />}
        {p.serviceType && (
          <>
            <Fact label="Hizmet" value={SERVICE_NAMES[p.serviceType]} />
            <Fact
              label="Yük / etkin kapasite"
              value={`${formatNumber(Math.round(s.serviceLoad))} / ${formatNumber(Math.round(s.serviceCapacity))} kişi`}
              tone={s.serviceCapacity > 0 && s.serviceLoad > s.serviceCapacity ? "warn" : undefined}
            />
            <ServiceReachFacts id={b.id} radius={p.serviceRadius} />
          </>
        )}
      </ul>
      {s.access && (
        <>
          <h4>Konumun sunduğu</h4>
          <div className="chips access-chips">
            {SERVICE_TYPES.map((t) => {
              const time = s.access!.serviceTime[t];
              return (
                <span
                  key={t}
                  className={`chip ${s.access!.service[t] >= 0.5 ? "plus" : s.access!.service[t] > 0 ? "" : "minus"}`}
                  title={`${SERVICE_NAMES[t]} erişimi: ${time === undefined ? "süre sınırı içinde ulaşılan yapı yok" : `en yakını yol üzerinden ${formatMinutes(time)}`}`}
                >
                  {SERVICE_NAMES[t]} {pct(s.access!.service[t])}
                </span>
              );
            })}
            <span className="chip" title="Ağaçlar, park ve kirlilikten">
              Çevre {pct(s.access.environment)}
            </span>
            {s.access.pollution > 0.01 && <span className="chip minus">Kirlilik {pct(s.access.pollution)}</span>}
          </div>
        </>
      )}
      <h4>Aylık</h4>
      <ul className="facts">
        <Fact label="Bakım gideri" value={`−${formatMoney(Math.round(money.maintenance))}`} tone="minus" />
        {money.production > 0 && <Fact label="Üretim gideri" value={`−${formatMoney(Math.round(money.production))}`} tone="minus" />}
        {money.revenue > 0 && <Fact label="Ciro" value={formatMoney(Math.round(money.revenue))} />}
        {money.tax > 0 && <Fact label="Ticari vergi" value={`+${formatMoney(Math.round(money.tax))}`} tone="plus" />}
        {money.operating > 0 && <Fact label="İşletme geliri" value={`+${formatMoney(Math.round(money.operating))}`} tone="plus" />}
        {monthlyIn > 0 && <Fact label="Net" value={`${monthlyIn - monthlyOut >= 0 ? "+" : "−"}${formatMoney(Math.round(Math.abs(monthlyIn - monthlyOut)))}`} tone={monthlyIn >= monthlyOut ? "plus" : "minus"} />}
      </ul>
      <p className="muted small">Şu anki duruma göre bir aylık tutarlar; ay sonunda kasaya işlenir. Konut vergisi sakinlerin gelirinden şehir genelinde hesaplanır.</p>
    </>
  );
}

function BuildingDetails({ id }: { id: number }) {
  useUI((s) => s.worldRevision);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const confirm = useUI((s) => s.confirmDemolish);
  const game = session.game;
  const b = game?.world.buildings.get(id);
  const thumb = useThumbnail(b?.defId ?? "house");
  if (!game || !b) return null;
  const def = getBuildingDef(b.defId);
  const cat = CATEGORIES.find((c) => c.id === def.category);
  const levels = maxLevel(def);
  const use = statUse(def, b.level);
  const stats = statLines(statsAtLevel(def, b.level), use);
  const next = b.level < levels ? def.upgrades[b.level - 1] : null;
  const nextLines = next ? statLines(next.stats, statUse(def, b.level + 1)) : [];
  const affordable = !next || unlimited || money >= next.cost;
  const refund = game.demolishRefund(b);
  const road = buildingHasRoadAccess(game.world, b);
  return (
    <>
      <header className="panel-head">
        <div className="head-with-thumb">
          {thumb && <img src={thumb} alt="" width={52} height={52} className="thumb" />}
          <div>
            <div className="eyebrow" style={{ color: cat?.color }}>
              {cat?.name}
            </div>
            <h3 data-testid="details-title">{def.name}</h3>
            <span className="level">
              Seviye {b.level}/{levels}
            </span>
          </div>
        </div>
        <button type="button" className="icon-btn" onClick={() => session.selectBuilding(null)} aria-label="Kapat" title="Kapat (Esc)">
          <Icon name="close" />
        </button>
      </header>
      <p className="desc">{def.description}</p>
      <ul className="facts">
        <li>
          <span>Alan</span>
          <strong>
            {b.w}×{b.d} kare · ön cephe {FACING[b.rot].toLowerCase()}
          </strong>
        </li>
        <li>
          <span>Yol bağlantısı</span>
          <strong className={road ? "plus" : "minus"} data-testid="building-road">
            {road ? "Var" : "Yok"}
          </strong>
        </li>
        <li>
          <span>Bugüne kadar harcanan</span>
          <strong>{formatMoney(b.spent)}</strong>
        </li>
        {PLACEMENT_LABEL[def.placement] && (
          <li>
            <span>Yer şartı</span>
            <strong>{PLACEMENT_LABEL[def.placement]}</strong>
          </li>
        )}
      </ul>

      {stats.length > 0 && (
        <>
          <h4>Kapasite</h4>
          <ul className="stat-lines">
            {stats.map((l) => (
              <li key={l.key}>
                <span>{l.label}</span>
                <strong className={l.tone}>{l.value}</strong>
              </li>
            ))}
          </ul>
        </>
      )}
      <StopInfo id={b.id} />
      <BuildingStatus id={b.id} />

      <h4>Yükseltme</h4>
      {next ? (
        <div className="upgrade">
          <div className="upgrade-head">
            <strong>{next.name}</strong>
            <span className={affordable ? "cost" : "cost short"}>{formatMoney(next.cost)}</span>
          </div>
          <p className="small">{next.description}</p>
          {nextLines.length > 0 && (
            <div className="chips">
              {nextLines.map((l) => (
                <span key={l.key} className={`chip ${l.tone}`}>
                  {l.label}: {l.value.startsWith("+") || l.value.startsWith("−") ? l.value : `+${l.value}`}
                </span>
              ))}
            </div>
          )}
          <button type="button" className="btn btn-primary" disabled={!affordable} onClick={() => session.upgradeSelected()} data-testid="upgrade-btn">
            <Icon name="upgrade" />
            {affordable ? `Yükselt · seviye ${b.level + 1}` : "Bütçe yetersiz"}
          </button>
        </div>
      ) : (
        <p className="muted small">{levels > 1 ? "Bu yapı en üst seviyede." : "Bu yapının yükseltmesi yok."}</p>
      )}

      <div className="panel-actions">
        <button type="button" className="btn" onClick={() => session.focusBuilding(b.id)} title="Kamerayı yapıya getir (F)">
          <Icon name="focus" />
          Odaklan
        </button>
        {confirm ? (
          <>
            <button type="button" className="btn btn-danger" onClick={() => session.demolishSelected()} data-testid="demolish-confirm">
              <Icon name="trash" />
              Evet, yık (+{formatMoney(refund)})
            </button>
            <button type="button" className="btn btn-ghost" onClick={() => useUI.setState({ confirmDemolish: false })}>
              Vazgeç
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost danger" onClick={() => useUI.setState({ confirmDemolish: true })} title="Yık (Delete)">
            <Icon name="trash" />
            Yık
          </button>
        )}
      </div>
    </>
  );
}

function RegionDetails({ id }: { id: number }) {
  // Dünya değiştikçe yeniden çizilir; özet yalnızca bu panel açıkken ve bir değişiklikten sonra hesaplanır.
  useUI((s) => s.worldRevision);
  const money = useUI((s) => s.money);
  const unlimited = useUI((s) => s.unlimited);
  const game = session.game;
  const region = game?.world.regions[id];
  const stats = game && region ? game.regionStats(region.id) : null;
  if (!game || !region || !stats) return null;
  const affordable = unlimited || money >= region.unlockCost;
  return (
    <>
      <header className="panel-head">
        <div>
          <div className="eyebrow">{region.unlocked ? (region.isStart ? "Başlangıç adası" : "Keşfedildi") : "Keşfedilmedi"}</div>
          <h3 data-testid="details-title">{region.name}</h3>
          <span className="level">{BIOME_NAMES[region.biome]} iklim</span>
        </div>
        <button type="button" className="icon-btn" onClick={() => session.selectRegion(null)} aria-label="Kapat" title="Kapat (Esc)">
          <Icon name="close" />
        </button>
      </header>
      <p className="desc">{BIOME_DESCRIPTIONS[region.biome]}</p>
      <ul className="facts">
        <li>
          <span>Kara</span>
          <strong>{formatNumber(stats.landTiles)} kare</strong>
        </li>
        <li>
          <span>Yapıya uygun düzlük</span>
          <strong>{formatNumber(stats.buildableTiles)} kare</strong>
        </li>
        <li>
          <span>Kumsal</span>
          <strong>{formatNumber(stats.beachTiles)} kare</strong>
        </li>
        <li>
          <span>Ağaç</span>
          <strong>{formatNumber(stats.trees)}</strong>
        </li>
        <li>
          <span>En yüksek nokta</span>
          <strong>{toMeters(stats.highest)} m</strong>
        </li>
        {region.unlocked && (
          <>
            <li>
              <span>Yapı</span>
              <strong>{stats.buildings}</strong>
            </li>
            <li>
              <span>Yol</span>
              <strong>{stats.roadTiles} kare</strong>
            </li>
          </>
        )}
      </ul>
      <div className="panel-actions">
        <button type="button" className="btn" onClick={() => session.focusRegion(region.id)}>
          <Icon name="focus" />
          Adaya git
        </button>
        {!region.unlocked && (
          <button type="button" className="btn btn-primary" disabled={!affordable} onClick={() => session.unlockRegion(region.id)} data-testid="unlock-btn">
            <Icon name="unlock" />
            {affordable ? `Keşfet · ${formatMoney(region.unlockCost)}` : `Gerekli: ${formatMoney(region.unlockCost)}`}
          </button>
        )}
      </div>
    </>
  );
}

/** Sağ panel: seçili yapının, yol kesiminin, hattın ya da adanın ayrıntıları. */
export function DetailsPanel() {
  const buildingId = useUI((s) => s.selectedBuildingId);
  const regionId = useUI((s) => s.selectedRegionId);
  const roadTile = useUI((s) => s.selectedRoadTile);
  const lineId = useUI((s) => s.selectedLineId);
  const key = `${buildingId}|${regionId}|${roadTile}|${lineId}`;
  const [collapsed, setCollapsed] = useState<string | null>(null);
  if (!buildingId && regionId === null && roadTile === null && lineId === null) return null;
  // Telefonda panel alttan açılır; tutamaç onu başlığına kadar küçültür (harita görünür kalır).
  const small = collapsed === key;
  return (
    <aside className={`panel details${small ? " collapsed" : ""}`} aria-label="Ayrıntılar">
      <button type="button" className="sheet-handle" onClick={() => setCollapsed(small ? null : key)} aria-label={small ? "Paneli aç" : "Paneli küçült"} aria-expanded={!small} data-testid="details-handle">
        <span aria-hidden="true" />
      </button>
      <SheetCollapse.Provider value={() => setCollapsed(key)}>
        {buildingId ? (
          <BuildingDetails id={buildingId} />
        ) : lineId !== null ? (
          <LineDetails id={lineId} />
        ) : roadTile !== null ? (
          <RoadDetails tile={roadTile} />
        ) : regionId !== null ? (
          <RegionDetails id={regionId} />
        ) : null}
      </SheetCollapse.Provider>
    </aside>
  );
}

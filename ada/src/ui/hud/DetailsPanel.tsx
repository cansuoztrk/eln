import { CATEGORIES, getBuildingDef, maxLevel, statsAtLevel, upkeepAtLevel } from "../../game/catalog/buildings";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import { buildingHasRoadAccess } from "../../game/rules/placement";
import { toMeters } from "../../game/world/regions";
import { BIOME_DESCRIPTIONS, BIOME_NAMES } from "../../game/world/terrain";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { statLines } from "../format";
import { PLACEMENT_LABEL } from "./BuildMenu";
import { useThumbnail } from "./thumbnails";

const FACING = ["Güney", "Doğu", "Kuzey", "Batı"];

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
  const stats = statLines(statsAtLevel(def, b.level));
  const next = b.level < levels ? def.upgrades[b.level - 1] : null;
  const nextLines = next ? statLines(next.stats) : [];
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
          <strong className={road ? "plus" : "minus"}>{road ? "Var" : "Yok"}</strong>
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
      <p className="muted small">
        Bakım gideri {formatMoney(upkeepAtLevel(def, b.level))}/ay. Gider, vatandaşlar ve kapasitenin kullanımı zaman akışıyla birlikte Aşama 2'de işlemeye başlayacak.
      </p>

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

/** Sağ panel: seçili yapının ya da adanın ayrıntıları. */
export function DetailsPanel() {
  const buildingId = useUI((s) => s.selectedBuildingId);
  const regionId = useUI((s) => s.selectedRegionId);
  if (!buildingId && regionId === null) return null;
  return (
    <aside className="panel details" aria-label="Ayrıntılar">
      {buildingId ? <BuildingDetails id={buildingId} /> : regionId !== null ? <RegionDetails id={regionId} /> : null}
    </aside>
  );
}

import { useState } from "react";
import { getBuildingDef } from "../../game/catalog/buildings";
import { RAIL_VEHICLES } from "../../game/catalog/rail";
import { BRIDGE_TYPES, isRailMode, LINE_MODES, LINE_VEHICLES, MODES, roadTypeDef, TILE_METERS, type LineModeId } from "../../game/catalog/transport";
import { formatFare, formatMoney, formatNumber } from "../../game/economy/economy";
import { bridgeSpanAt } from "../../game/rules/bridges";
import { TRANSIT } from "../../game/sim/balance";
import { LEVEL_NAMES, MODE_KEYS, MODE_NAMES, type TrafficLevel } from "../../game/sim/TrafficSystem";
import { crowdedStationCount, journeyStats, MODE_VIEWS } from "../../game/sim/transitStats";
import { TRAFFIC_COLORS } from "../../game/sim/transportLayers";
import { fleetChangeCost, headwayChoices, isLoop, isStopFor, LINE_COLORS, lineCode, lineDailyCost, nightVehicles, planHeadwayAt, planRunsPerDay, serviceHours, type LinePlan } from "../../game/transport/lines";
import type { Game } from "../../game/game";
import { entranceTarget, stationName } from "../../game/transport/stations";
import { profilePeakKmh } from "../../game/transport/RailNetwork";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { formatKm, formatMinutes } from "../format";
import { MODE_ICON, MODE_VIEW_LABELS, modeLineTitle, STOP_WORDS } from "../modes";
import { AirLineDetails, AirportInfo } from "./AirPanels";
import { HubInfo } from "./HubInfo";
import { FleetEditor } from "./LineFleet";
import { Meter, pct, Row } from "./Panels";
import { ScheduleFields, scheduleSummary } from "./ScheduleFields";
import { useRevealMap } from "./sheet";

/**
 * Ulaşım panelleri: yol kesimi, otobüs/feribot hattı ve şehrin ulaşım özeti. Bütün değerler
 * simülasyonun o anki durumundan (yol grafiği, trafik ataması, hat çözümü) ya da son tamamlanan
 * günün kayıtlarından okunur; tahmin olanlar öyle yazılır.
 */

function useHour(): number {
  const clock = useUI((s) => s.clock);
  return Math.floor(clock / 60) % 24;
}

function Fact({ label, value, tone, testId }: { label: string; value: React.ReactNode; tone?: "plus" | "minus" | "warn"; testId?: string }) {
  return (
    <li>
      <span>{label}</span>
      <strong className={tone} data-testid={testId}>
        {value}
      </strong>
    </li>
  );
}

function LevelBadge({ level }: { level: TrafficLevel }) {
  return (
    <span className="level-badge">
      <span className="dot" style={{ background: TRAFFIC_COLORS[level] }} aria-hidden="true" />
      {LEVEL_NAMES[level]}
    </span>
  );
}

/** Bir kareden ötekine baskın yön (+x doğu, +z güney). */
function heading(W: number, from: number, to: number): string | null {
  const dx = (to % W) - (from % W);
  const dz = Math.floor(to / W) - Math.floor(from / W);
  if (dx === 0 && dz === 0) return null;
  if (Math.abs(dx) >= Math.abs(dz)) return dx > 0 ? "Doğuya" : "Batıya";
  return dz > 0 ? "Güneye" : "Kuzeye";
}

const lineColor = (plan: LinePlan) => LINE_COLORS[plan.line.color % LINE_COLORS.length];

function LineChip({ plan }: { plan: LinePlan }) {
  return (
    <button type="button" className="chip line-chip" onClick={() => session.selectLine(plan.line.id)} title="Hattın ayrıntıları">
      <span className="dot" style={{ background: lineColor(plan) }} aria-hidden="true" />
      {plan.line.name}
    </button>
  );
}

// ───────────────────────── Yol kesimi ─────────────────────────

/** Köprü açıklığının bilgileri ve kaldırılırsa ne olacağı (ağın şeklinden hesaplanır). */
function BridgeInfo({ game, tiles, lines }: { game: Game; tiles: Int32Array; lines: LinePlan[] }) {
  const [confirm, setConfirm] = useState(false);
  const world = game.world;
  const W = world.width;
  const first = tiles.find((t) => world.bridge[t] !== 0);
  const span = first !== undefined ? bridgeSpanAt(world, first % W, Math.floor(first / W)) : null;
  if (!span) return null;
  const bdef = BRIDGE_TYPES[span.type];
  const rdef = roadTypeDef(world.road[span.tiles[0]]);
  const n = span.tiles.length;
  const regionOf = (t: number) => (t >= 0 ? world.regionAt(t % W, Math.floor(t / W)) : undefined);
  const ra = regionOf(span.abutA);
  const rb = regionOf(span.abutB);
  const x = span.tiles[0] % W;
  const z = Math.floor(span.tiles[0] / W);
  const removal = game.planRoadRemoval(x, z, x, z);
  const sea = game.sim.transit.sea;
  const passable = span.tiles.filter((t) => sea.isNavigable(t)).length;
  const crossing = lines.filter((p) => p.ok && p.line.mode === "bus");
  return (
    <>
      <h4>Köprü</h4>
      <ul className="facts" data-testid="bridge-info">
        <Fact label="Tür" value={bdef.name} />
        <Fact label="Açıklık" value={`${n} kare · ${formatKm(n * TILE_METERS)} (en fazla ${bdef.maxSpan})`} />
        <Fact label="Bağladığı yer" value={ra && rb ? (ra.id !== rb.id ? `${ra.name} ↔ ${rb.name}` : `${ra.name}: iki kıyı`) : "—"} />
        <Fact label="Açıklığın yapım bedeli (bugünkü fiyat)" value={formatMoney(n * (bdef.costPerTile + rdef.costPerTile))} />
        <Fact label="Aylık bakım" value={`−${formatMoney(n * (bdef.upkeepPerTile + rdef.upkeepPerTile))}`} tone="minus" />
        <Fact label="Altından feribot geçişi" value={passable ? `${passable} karesinin altından geçilir` : "geçilmez (tabliye alçak)"} />
      </ul>
      <h4>Kaldırılırsa</h4>
      <ul className="facts" data-testid="bridge-removal">
        <Fact
          label="Yol ağından kopacak"
          value={
            removal.cut.buildings
              ? `${removal.cut.buildings} yapı${removal.cut.residents ? ` · ${formatNumber(removal.cut.residents)} sakin` : ""}${removal.cut.employees ? ` · ${formatNumber(removal.cut.employees)} çalışan` : ""}`
              : "kopan yapı yok"
          }
          tone={removal.cut.buildings ? "minus" : "plus"}
          testId="bridge-cut"
        />
        {crossing.length > 0 && <Fact label="Güzergâhı köprüden geçen hat" value={crossing.map((p) => p.line.name).join(", ")} tone="warn" />}
        <Fact label="Geri ödeme" value={`+${formatMoney(removal.refund)}`} tone="plus" />
      </ul>
      <p className="muted small">Kopacak yapılar yol ağının şeklinden hesaplanır. Hatlar kaldırmadan sonra yeni ağda yeniden aranır; yol bulamayan hat durur ve bildirilir.</p>
      <div className="panel-actions">
        {confirm ? (
          <>
            <button type="button" className="btn btn-danger" onClick={() => session.removeRoadAt(span.tiles[0])} data-testid="bridge-remove-confirm">
              <Icon name="trash" /> Evet, kaldır
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>
              Vazgeç
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setConfirm(true)} data-testid="bridge-remove">
            <Icon name="trash" /> Köprüyü kaldır
          </button>
        )}
      </div>
    </>
  );
}

export function RoadDetails({ tile }: { tile: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const hour = useHour();
  const layer = useUI((s) => s.layer);
  const revealMap = useRevealMap();
  const game = session.game;
  if (!game || !game.world.road[tile]) return null;
  const world = game.world;
  const W = world.width;
  const d = game.sim.traffic.roadDetail(tile, hour);
  const def = roadTypeDef(d ? d.type : world.road[tile]);
  const head = (
    <header className="panel-head" data-testid="road-details">
      <div>
        <div className="eyebrow">
          <span className="type-swatch inline" style={{ background: def.color }} aria-hidden="true" /> {d?.bridge ? `${def.name} · köprü` : def.name}
        </div>
        <h3 data-testid="details-title">{d ? d.label : def.name}</h3>
        <span className="level">
          {def.lanes} şerit/yön · {def.speedKmh} km/sa
        </span>
      </div>
      <button type="button" className="icon-btn" onClick={() => session.selectRoad(null)} aria-label="Kapat" title="Kapat (Esc)">
        <Icon name="close" />
      </button>
    </header>
  );
  if (!d) {
    return (
      <>
        {head}
        <p className="desc">Bu yol karesi başka bir yola bağlı değil: üzerinden yolculuk geçmez. Yol aracıyla bir yola bağla.</p>
      </>
    );
  }
  const g = game.sim.transport.graph;
  const tiles = g.tilesOf(d.section);
  const a = g.nodeTile[g.secA[d.section]];
  const b = g.nodeTile[g.secB[d.section]];
  const h0 = heading(W, a, b);
  const names = h0 ? [h0, heading(W, b, a)!] : ["1. yön", "2. yön"];
  const lines = [...game.sim.transit.plans().values()].filter((p) => p.line.mode === "bus" && p.legs.some((leg) => leg.roadLegs.some((r) => r.section === d.section)));
  const hh = `${String(hour).padStart(2, "0")}.00`;
  return (
    <>
      {head}
      <p className="desc">{def.description}</p>
      <ul className="facts">
        <Fact label="Uzunluk" value={formatKm(d.length)} />
        <Fact label="Kapasite" value={`${formatNumber(d.capacity)} araç/sa her yönde`} />
        <Fact label="Serbest akışta geçiş" value={formatMinutes(d.freeMinutes)} />
      </ul>
      <h4>Saat {hh} trafiği</h4>
      <table className="dir-table" data-testid="road-traffic">
        <thead>
          <tr>
            <th scope="col">
              <span className="sr-only">Değer</span>
            </th>
            {names.map((n) => (
              <th key={n} scope="col">
                {n}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row">Akım</th>
            {d.dirs.map((x, i) => (
              <td key={i}>{formatNumber(Math.round(x.flow))} araç/sa</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Doluluk (akım/kapasite)</th>
            {d.dirs.map((x, i) => (
              <td key={i}>{pct(x.ratio)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Hız</th>
            {d.dirs.map((x, i) => (
              <td key={i}>{formatNumber(x.speed, 0)} km/sa</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Geçiş süresi</th>
            {d.dirs.map((x, i) => (
              <td key={i}>{formatMinutes(x.minutes)}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Gecikme</th>
            {d.dirs.map((x, i) => (
              <td key={i}>{x.delay < 0.05 ? "yok" : `+${formatNumber(x.delay * 60, 0)} sn`}</td>
            ))}
          </tr>
          <tr>
            <th scope="row">Durum</th>
            {d.dirs.map((x, i) => (
              <td key={i}>
                <LevelBadge level={x.level} />
              </td>
            ))}
          </tr>
          <tr>
            <th scope="row">Günlük araç</th>
            {d.dirs.map((x, i) => (
              <td key={i}>{formatNumber(Math.round(x.daily))}</td>
            ))}
          </tr>
        </tbody>
      </table>
      <p className="muted small">
        Akım, şehrin bugünkü yolculuk talebinin yol ağına atanmasından bu saate düşen paydır. Sürücüler rotayı önceki günlerin tıkanıklığına göre seçer (bu yolda süre çarpanı {formatNumber(d.routing[0], 2)} / {formatNumber(d.routing[1], 2)}).
      </p>
      {lines.length > 0 && (
        <>
          <h4>Bu yoldan geçen hatlar</h4>
          <div className="chips">
            {lines.map((p) => (
              <LineChip key={p.line.id} plan={p} />
            ))}
          </div>
        </>
      )}
      {d.bridge && <BridgeInfo key={d.section} game={game} tiles={tiles} lines={lines} />}
      <div className="panel-actions">
        <button
          type="button"
          className={`btn${layer === "traffic" ? " on" : ""}`}
          onClick={() => {
            const opening = layer !== "traffic";
            session.setLayer("traffic");
            if (opening) revealMap();
          }}
          aria-pressed={layer === "traffic"}
          data-testid="road-traffic-layer"
        >
          <Icon name="car" /> Trafik katmanı
        </button>
      </div>
    </>
  );
}

// ───────────────────────── Hat ─────────────────────────

function stopName(game: Game, id: number): string {
  const b = game.world.buildings.get(id);
  return b ? stationName(game.world, b) : "Durak";
}

/**
 * Durak, istasyon, metro girişi ya da depo seçilince yapı ayrıntısına eklenen bölüm: uğrayan
 * hatlar, istasyonun kapasitesi ve dünkü yoğunluğu, girişin bağlandığı istasyon, depo yeri.
 * Hepsi hat çözümünden ve son tamamlanan günün kayıtlarından okunur.
 */
export function StopInfo({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const game = session.game;
  const b = game?.world.buildings.get(id);
  if (!game || !b) return null;
  const world = game.world;
  const def = getBuildingDef(b.defId);
  // Havalimanı yapıları (hazır havalimanı, terminal, park yeri, kule): kompleksin bilgisi ve uçuş panosu.
  if (def.air) return <AirportInfo id={id} />;
  const transit = game.sim.transit;
  const modes = LINE_MODES.filter((m) => isStopFor(m, b.defId));
  const st = def.station ?? null;
  const entrance = def.entrance ?? null;
  const depot = def.depot ?? null;
  if (!modes.length && !entrance && !depot) return null;
  const plans = [...transit.plans().values()];
  if (entrance) {
    const target = entranceTarget(world, b);
    return (
      <>
        <h4>Giriş</h4>
        <ul className="facts" data-testid="entrance-info">
          <Fact label="Bağlı istasyon" value={target ? stationName(world, target.station) : `yok: ${entrance.range} kare içinde istasyon yok`} tone={target ? undefined : "warn"} />
          <Fact label="Girişten perona" value={formatMinutes(entrance.walkMinutes)} />
        </ul>
        <p className="muted small">Giriş, bağlandığı istasyonun yürüme alanını kendi çevresine genişletir.</p>
      </>
    );
  }
  if (depot) {
    const using = plans.filter((p) => p.rail?.depots.includes(id));
    const capOf = (d: number) => {
      const o = world.buildings.get(d);
      return o ? (getBuildingDef(o.defId).depot?.capacity ?? 0) : 0;
    };
    const total = using[0]?.rail?.depots.reduce((sum, d) => sum + capOf(d), 0) ?? depot.capacity;
    const used = using.reduce((sum, p) => sum + (p.rail?.stabled ?? 0) * (isRailMode(p.line.mode) ? RAIL_VEHICLES[p.line.mode].depotSlots : 1), 0);
    return (
      <>
        <h4>Depo</h4>
        <ul className="facts" data-testid="depot-info">
          <Fact label="Bu deponun yeri" value={`${depot.capacity} araç`} />
          <Fact label="Bağlı ray ağındaki bütün depolar" value={`${used} / ${total} yer dolu`} tone={used >= total && total > 0 ? "warn" : undefined} testId="depot-used" />
        </ul>
        {using.length > 0 ? (
          <div className="chips">
            {using.map((p) => (
              <LineChip key={p.line.id} plan={p} />
            ))}
          </div>
        ) : (
          <p className="muted small">Bu depoyu kullanan hat yok. Hat, raylarına bağlı çalışan bir depo ister.</p>
        )}
      </>
    );
  }
  const serving = plans.filter((p) => p.line.stops.includes(id));
  const day = transit.stationDay.get(id);
  const crowd = transit.stationCrowding.get(id) ?? 0;
  const entrances = st ? transit.entrancesOf(id) : [];
  return (
    <>
      <h4>{st ? "İstasyon" : "Durak"}</h4>
      {st && (
        <ul className="facts" data-testid="station-info">
          <Fact label="Ad" value={stationName(world, b)} />
          <Fact label="Saatlik kapasite" value={`${formatNumber(st.capacityPerHour)} yolcu (biniş + iniş)`} />
          {st.transferMinutes > 0 && <Fact label="Hat değiştirme" value={formatMinutes(st.transferMinutes)} />}
          {entrances.length > 0 && <Fact label="Bağlı giriş" value={`${entrances.length}`} />}
          {day ? (
            <>
              <Fact label="Dün biniş + iniş" value={formatNumber(Math.round(day.flow))} testId="station-flow" />
              {day.flow >= 0.5 && (
                <Fact label="En yoğun saat" value={`${String(day.hour).padStart(2, "0")}.00 · kapasitenin ${pct(day.ratio)}`} tone={day.ratio > 1 ? "warn" : undefined} testId="station-peak" />
              )}
            </>
          ) : (
            <Fact label="Yoğunluk" value="ilk gün sonunda hesaplanır" />
          )}
          {crowd > 0 && <Fact label="Kalabalık" value={`+${formatNumber(crowd, 1)} dk algılanan süre`} tone="warn" testId="station-crowding" />}
        </ul>
      )}
      {serving.length > 0 ? (
        <div className="chips" data-testid="stop-lines">
          {serving.map((p) => (
            <LineChip key={p.line.id} plan={p} />
          ))}
        </div>
      ) : (
        <p className="muted small">Buradan geçen hat yok.</p>
      )}
      <HubInfo id={id} />
      <div className="row wrap">
        {modes.map((m) => (
          <button
            key={m}
            type="button"
            className="btn btn-ghost small"
            onClick={() => {
              session.startLine(m);
              session.addLineStop(id);
            }}
            data-testid={`stop-new-line-${m}`}
          >
            <Icon name={MODE_ICON[m]} size={16} /> Buradan {MODES[m].name.toLocaleLowerCase("tr")} hattı
          </button>
        ))}
      </div>
    </>
  );
}

export function LineDetails({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const [confirm, setConfirm] = useState(false);
  const game = session.game;
  const plan = game?.sim.transit.planOf(id);
  if (!game || !plan) return null;
  // Uçuş hattının ayrıntısı ayrıdır: uçak türü, uçuş süreleri, bugünkü uçuşlar.
  if (plan.line.mode === "air") return <AirLineDetails id={id} />;
  const transit = game.sim.transit;
  const line = plan.line;
  const mode = line.mode;
  const v = LINE_VEHICLES[mode];
  const rail = isRailMode(mode);
  const words = STOP_WORDS[mode];
  const day = transit.lastDay.get(id) ?? null;
  const crowd = transit.crowding.get(id) ?? 0;
  const fare = transit.fares[mode];
  // Etkin aralık: raylı hatta araç sayısı ya da tek hatlı kesim aralığı uzatabilir (otobüste hattın aralığı).
  const headway = plan.ok ? plan.headway : line.headway;
  const runs = planRunsPerDay(plan);
  const hourly = (60 / headway) * v.capacity;
  const night = serviceHours(line).night > 0;
  const nightCount = nightVehicles(plan);
  const nightHeadway = night ? planHeadwayAt(plan, line.lastHour % 24) : 0;
  const ferry = mode === "ferry";
  const loop = isLoop(line);
  const stopNo = new Map(line.stops.map((s, k) => [s, k + 1]));
  const forward = plan.legs.filter((_, k) => !plan.order.reversed[k]);
  const profit = day ? day.revenue - day.cost : 0;
  const code = MODES[mode].code ? lineCode(line) : null;
  const refund = -fleetChangeCost(mode, line.vehicles, 0);
  return (
    <>
      <header className="panel-head" data-testid="line-details">
        <div>
          <div className="eyebrow">
            <span className="type-swatch inline" style={{ background: lineColor(plan) }} aria-hidden="true" /> {code && <strong data-testid="line-code">{code} · </strong>}
            {modeLineTitle(mode)}
          </div>
          <h3 data-testid="details-title">{line.name}</h3>
          <span className="level">
            {line.stops.length} {words.count} · {loop ? "halka" : "gidiş-dönüş"}
          </span>
        </div>
        <button type="button" className="icon-btn" onClick={() => session.selectLine(null)} aria-label="Kapat" title="Kapat (Esc)">
          <Icon name="close" />
        </button>
      </header>
      {plan.ok ? (
        <p className="desc">
          <span className="plus">Çalışıyor.</span> Seferler: {scheduleSummary(line)}.
        </p>
      ) : (
        <ul className="problems" data-testid="line-problems">
          {plan.problems.map((p) => (
            <li key={p}>
              <Icon name="alert" size={15} /> {p}
            </li>
          ))}
        </ul>
      )}
      {plan.ok && plan.warnings.length > 0 && (
        <ul className="problems warn" data-testid="line-warnings">
          {plan.warnings.map((p) => (
            <li key={p}>
              <Icon name="alert" size={15} /> {p}
            </li>
          ))}
        </ul>
      )}
      <ul className="facts" data-testid="line-facts">
        {(ferry || rail) && <Fact label={ferry ? "Terminaller" : "İstasyonlar"} value={line.stops.map((s) => stopName(game, s)).join(loop ? " → " : " ↔ ")} />}
        <Fact label="Hat uzunluğu (bir tur)" value={formatKm(plan.meters)} />
        <Fact label="Bir tur" value={formatMinutes(plan.cycle)} testId="line-cycle" />
        <Fact
          label="Araç"
          value={
            rail
              ? `${plan.vehicles} çalışıyor · ${line.vehicles} satın alınmış${night ? ` · gece ${nightCount}` : ""}`
              : `${plan.vehicles} ${v.name.toLocaleLowerCase("tr")}${night ? ` · gece ${nightCount}` : ""}`
          }
          testId="line-vehicles"
        />
        {rail && plan.ok && <Fact label="Etkin sefer aralığı" value={`${formatNumber(Math.round(headway * 10) / 10, 1)} dk`} tone={headway > line.headway ? "warn" : undefined} testId="line-headway" />}
        <Fact label="Günlük sefer" value={formatNumber(runs, 1)} testId="line-runs" />
        <Fact label="Kapasite" value={`${v.capacity} yolcu/araç · saatte ${formatNumber(hourly)} yolcu`} />
        {night && nightHeadway > 0 && <Fact label="Gece kapasitesi" value={`saatte ${formatNumber((60 / nightHeadway) * v.capacity)} yolcu`} testId="line-night-capacity" />}
        <Fact label={ferry ? "Ortalama bekleme" : rail ? "Peronda ortalama bekleme" : "Durakta ortalama bekleme"} value={formatMinutes(headway / 2)} />
        {crowd > 0 && <Fact label="Kalabalık" value={`+${formatNumber(crowd, 1)} dk algılanan süre (araçlar dolu)`} tone="warn" />}
        <Fact label="Bilet" value={formatFare(fare)} />
      </ul>
      <h4>Sefer aralığı</h4>
      <div className="chips choose" role="group" aria-label="Sefer aralığı">
        {headwayChoices(mode).map((h) => (
          <button key={h} type="button" className={`chip${line.headway === h ? " on" : ""}`} aria-pressed={line.headway === h} onClick={() => session.setLineHeadway(id, h)} data-testid={`line-headway-${h}`}>
            {h} dk
          </button>
        ))}
      </div>
      {plan.minHeadway > 0 && <p className="muted small">Tek hatlı kesim yüzünden bu hatta sefer aralığı en az {plan.minHeadway} dk.</p>}
      <ScheduleFields value={line} onChange={(patch) => session.setLineSchedule(id, patch)} testPrefix="line" />
      {rail && (
        <>
          <h4>Araçlar</h4>
          <FleetEditor key={line.vehicles} id={id} plan={plan} />
        </>
      )}
      {plan.ok && forward.length > 0 && (
        <details className="fold">
          <summary>
            <span className="muted small">{ferry || rail ? "Yolculuk süreleri" : "Duraklar arası"}</span>
            <strong>{forward.length} bacak</strong>
          </summary>
          <ul className="facts legs fold-body" data-testid="line-legs">
            {forward.map((leg, k) => (
              <Fact
                key={k}
                label={`${stopNo.get(leg.from) ?? "?"} → ${stopNo.get(leg.to) ?? "?"}${ferry || rail ? ` · ${stopName(game, leg.from)} → ${stopName(game, leg.to)}` : ""}`}
                value={`${formatMinutes(leg.minutes)} · ${formatKm(leg.meters)}${leg.rail ? ` · en çok ${Math.round(profilePeakKmh(leg.rail.profile))} km/sa` : ""}`}
              />
            ))}
          </ul>
        </details>
      )}
      <h4>Dün</h4>
      {day ? (
        <>
          <ul className="facts" data-testid="line-day">
            <Fact label="Yolcu (binen)" value={formatNumber(Math.round(day.riders))} testId="line-riders" />
            <Fact label="Taşınan" value={formatNumber(Math.round(day.carried))} />
            {day.unserved >= 0.5 && <Fact label="Binemeyen (kapasite ya da sefer saati)" value={formatNumber(Math.round(day.unserved))} tone="warn" />}
            <Fact label="En yoğun saatte doluluk" value={pct(day.peak)} tone={day.peak > 1 ? "warn" : undefined} />
            <Fact label="Bilet geliri" value={`+${formatMoney(Math.round(day.revenue))}`} tone="plus" />
            <Fact label="İşletme gideri" value={`−${formatMoney(Math.round(day.cost))}`} tone="minus" />
            <Fact label="Kâr / zarar" value={`${profit >= 0 ? "+" : "−"}${formatMoney(Math.round(Math.abs(profit)))}`} tone={profit >= 0 ? "plus" : "minus"} testId="line-profit" />
          </ul>
          <Meter value={Math.min(1, day.peak)} tone={day.peak > 1 ? "bad" : day.peak > 0.85 ? "warn" : "info"} />
        </>
      ) : (
        <p className="muted small" data-testid="line-day-empty">
          Yolcu, gelir ve gider ilk gün sonunda hesaplanır. Bugünkü araç sayısı ve sefer saatleriyle işletme gideri günde {formatMoney(plan.ok ? Math.round(lineDailyCost(plan)) : 0)}.
        </p>
      )}
      <div className="panel-actions">
        <button type="button" className="btn" onClick={() => session.focusLine(id)}>
          <Icon name="focus" /> Göster
        </button>
        <button type="button" className="btn" onClick={() => session.editLine(id)} data-testid="line-edit">
          <Icon name="edit" /> Düzenle
        </button>
        {confirm ? (
          <>
            <button type="button" className="btn btn-danger" onClick={() => session.deleteLine(id)} data-testid="line-delete-confirm">
              <Icon name="trash" /> {refund > 0 ? `Evet, sil (araçlar satılır: +${formatMoney(refund)})` : "Evet, sil"}
            </button>
            <button type="button" className="btn" onClick={() => setConfirm(false)}>
              Vazgeç
            </button>
          </>
        ) : (
          <button type="button" className="btn" onClick={() => setConfirm(true)} data-testid="line-delete">
            <Icon name="trash" /> Sil
          </button>
        )}
      </div>
    </>
  );
}

// ───────────────────────── Şehrin ulaşımı (üst çubuk) ─────────────────────────

/** Üst çubuktaki ulaşım düğmesi: bugünkü ortalama yolculuk süresi. */
export function TransportStat({ open }: { open: boolean }) {
  useUI((s) => s.sim?.version);
  const hour = useHour();
  const game = session.game;
  const o = game ? game.sim.traffic.overview(hour) : null;
  const has = !!o && o.trips > 0;
  const label = has
    ? `Ulaşım: ortalama yolculuk ${formatMinutes(o.avgMinutes)}, toplu taşıma payı ${pct(o.transitShare)}, şu an tıkalı yol payı ${pct(o.current.congested)}`
    : "Ulaşım: henüz yolculuk yok";
  return (
    <button
      type="button"
      className={`stat transport-stat${open ? " on" : ""}`}
      onClick={() => session.togglePanel("transport")}
      aria-expanded={open}
      title={label}
      aria-label={label}
      data-testid="transport-stat"
      data-panel-toggle
    >
      <Icon name="car" />
      <span className="stat-value">{has ? formatMinutes(o.avgMinutes) : "—"}</span>
    </button>
  );
}

function FareControl({ mode }: { mode: LineModeId }) {
  useUI((s) => s.sim?.version);
  const [, force] = useState(0);
  const fare = session.game?.sim.transit.fares[mode] ?? 0;
  const set = (v: number) => {
    session.setFare(mode, v);
    force((n) => n + 1);
  };
  const max = TRANSIT.maxFare[mode];
  return (
    <div className="kv fare">
      <span className="kv-label">
        {MODES[mode].name} bileti{mode === "air" && <small className="muted"> · 100 km başına</small>}
      </span>
      <span className="stepper">
        <button type="button" className="icon-btn small" aria-label="Bileti düşür" disabled={fare <= 0} onClick={() => set(fare - TRANSIT.fareStep)} data-testid={`fare-${mode}-down`}>
          −
        </button>
        <strong data-testid={`fare-${mode}`}>{formatFare(fare)}</strong>
        <button type="button" className="icon-btn small" aria-label="Bileti artır" disabled={fare >= max} onClick={() => set(fare + TRANSIT.fareStep)} data-testid={`fare-${mode}-up`}>
          +
        </button>
      </span>
    </div>
  );
}

/** Ulaşım özeti: bugünkü yolculuklar, şu anki trafik, hatlar ve bilet ücretleri. */
export function TransportPanel() {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const hour = useHour();
  const game = session.game;
  if (!game) return null;
  const o = game.sim.traffic.overview(hour);
  const plans = [...game.sim.transit.plans().values()];
  const transit = game.sim.transit;
  const hh = `${String(hour).padStart(2, "0")}.00`;
  const st = journeyStats(o.summary);
  const hubCount = transit.hubs().length;
  const crowded = crowdedStationCount(transit.stationDay);
  // İstatistik ekranında kendi bölümü olan ve en az bir hattı bulunan türler.
  const statViews = MODE_VIEWS.filter((m) => plans.some((p) => p.line.mode === m));
  return (
    <div className="pp" data-testid="transport-panel">
      <div className="pp-head">
        <span className="pp-icon">
          <Icon name="car" />
        </span>
        <div>
          <span className="eyebrow" lang="en">
            Transport
          </span>
          <h3>Ulaşım</h3>
        </div>
        <button type="button" className="icon-btn small" aria-label="Kapat" onClick={() => useUI.setState({ panel: null })}>
          <Icon name="close" size={16} />
        </button>
      </div>
      <section>
        <h4>Bugünkü yolculuklar</h4>
        {o.trips > 0 ? (
          <>
            <Row label="Kişi yolculuğu (gidiş + dönüş)" value={formatNumber(Math.round(o.trips))} testId="transport-trips" />
            <Row label="Ortalama süre (kapıdan kapıya)" value={formatMinutes(o.avgMinutes)} />
            <Row label="Toplu taşıma payı" value={pct(o.transitShare, 1)} />
            <details className="fold">
              <summary>
                <span className="muted small">Ulaşım biçimine göre</span>
              </summary>
              <div className="fold-body">
                {MODE_KEYS.map((m) => (
                  <Row key={m} label={MODE_NAMES[m]} value={formatNumber(Math.round(o.byMode[m]))} tone="muted" />
                ))}
              </div>
            </details>
            <Row label="Yol araç seferi" value={formatNumber(Math.round(o.vehicleTrips))} testId="transport-vehicle-trips" />
            {o.unreachable > 0 && <Row label="Yapılamayan yolculuk (yol ya da hat yok)" value={formatNumber(Math.round(o.unreachable))} tone="warn" />}
          </>
        ) : (
          <p className="muted small">Henüz yolculuk yok: konutlarda yaşayan ve işe, okula, alışverişe giden olunca hesaplanır.</p>
        )}
      </section>
      <section>
        <h4>Şu an (saat {hh})</h4>
        <Row label="Yoldaki araç" value={`${formatNumber(Math.round(o.current.flow))} araç/sa`} testId="transport-flow" />
        <Row label="Ortalama hız" value={o.current.vehicleKm > 0 ? `${formatNumber(o.current.avgSpeed, 0)} km/sa` : "—"} />
        <Row label="Tıkalı yolda geçen araç-km" value={pct(o.current.congested)} tone={o.current.congested > 0.2 ? "warn" : undefined} />
        <Meter value={o.current.congested} tone={o.current.congested > 0.2 ? "bad" : o.current.congested > 0.05 ? "warn" : "good"} />
      </section>
      {(st.transit > 0 || hubCount > 0 || crowded > 0) && (
        <section data-testid="transport-transfers">
          <h4>Aktarma</h4>
          {st.transit > 0 && (
            <>
              <Row label="Aktarmalı toplu taşıma yolculuğu" value={pct(st.transferShare, 1)} testId="transport-transfer-share" />
              <Row label="Birden çok tür kullanan" value={pct(st.multimodalShare, 1)} />
            </>
          )}
          <Row label="Aktarma merkezi" value={formatNumber(hubCount)} testId="transport-hubs" />
          {crowded > 0 && <Row label="Kapasitesini aşan istasyon (dün)" value={formatNumber(crowded)} tone="warn" testId="transport-crowded" />}
          <div className="row wrap">
            <button type="button" className="link-btn" onClick={() => session.openStats("transport", "journeys")} data-testid="open-journeys">
              Toplam yolculuk
            </button>
            <button type="button" className="link-btn" onClick={() => session.openStats("transport", "hubs")} data-testid="open-hubs">
              Aktarma merkezleri
            </button>
          </div>
        </section>
      )}
      <section>
        <h4>Hatlar</h4>
        {plans.length === 0 ? (
          <p className="muted small">Henüz hat yok. Durak, terminal ya da istasyon kur; sonra aşağıdan hat türünü seçip duraklarını haritada sırayla işaretle.</p>
        ) : (
          <ul className="line-list" data-testid="line-list">
            {plans.map((p) => {
              const day = transit.lastDay.get(p.line.id);
              return (
                <li key={p.line.id}>
                  <button
                    type="button"
                    onClick={() => {
                      session.selectLine(p.line.id);
                      // Telefonda panel ekranı kaplar; hattın ayrıntısı alttan açılır, panel kapanır.
                      if (matchMedia("(max-width: 760px)").matches) useUI.setState({ panel: null });
                    }}
                    data-testid={`line-row-${p.line.id}`}
                  >
                    <span className="dot" style={{ background: lineColor(p) }} aria-hidden="true" />
                    <Icon name={MODE_ICON[p.line.mode]} size={16} />
                    <span className="grow">
                      {MODES[p.line.mode].code && <strong className="line-code">{lineCode(p.line)} </strong>}
                      {p.line.name}
                    </span>
                    <span className={p.ok ? "muted small" : "minus small"}>{p.ok ? (day ? `${formatNumber(Math.round(day.carried))} yolcu/gün` : "ilk gün bekleniyor") : "çalışmıyor"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        {statViews.length > 0 && (
          <div className="row wrap" data-testid="open-mode-stats">
            <span className="muted small">Türün istatistikleri:</span>
            {statViews.map((m) => (
              <button key={m} type="button" className="link-btn" onClick={() => session.openStats("transport", m)} data-testid={`open-mode-${m}`}>
                {MODE_VIEW_LABELS[m]}
              </button>
            ))}
          </div>
        )}
      </section>
      <section>
        <h4>Yeni hat</h4>
        <div className="mode-grid" role="group" aria-label="Yeni hat türü">
          {LINE_MODES.map((m) => (
            <button key={m} type="button" onClick={() => session.startLine(m)} data-testid={`new-${m}-line`}>
              <Icon name={MODE_ICON[m]} size={18} />
              <span>{MODES[m].name}</span>
            </button>
          ))}
        </div>
      </section>
      <section>
        <h4>Bilet ücretleri</h4>
        {LINE_MODES.map((m) => (
          <FareControl key={m} mode={m} />
        ))}
        <small className="muted">
          Bilet geliri taşınan yolcudan gün sonunda kasaya girer. Pahalı bilet bazı yolcuları otomobile ya da yürümeye yöneltir.
          {LINE_MODES.includes("air") && " Uçuş bileti 100 km başınadır (en az 100 km sayılır); pahalı bilet uçmak isteyen yolcuyu azaltır."}
        </small>
      </section>
      <div className="pp-actions">
        <button type="button" className="btn" onClick={() => session.openStats("transport")}>
          <Icon name="chart" size={18} /> Ayrıntılar
        </button>
      </div>
    </div>
  );
}

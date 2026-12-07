import { useState } from "react";
import { getBuildingDef } from "../../game/catalog/buildings";
import { BRIDGE_TYPES, LINE_VEHICLES, roadTypeDef, TILE_METERS, type LineModeId } from "../../game/catalog/transport";
import { formatMoney, formatNumber } from "../../game/economy/economy";
import { bridgeSpanAt } from "../../game/rules/bridges";
import { TRANSIT } from "../../game/sim/balance";
import { LEVEL_NAMES, MODE_KEYS, MODE_NAMES, type TrafficLevel } from "../../game/sim/TrafficSystem";
import { TRAFFIC_COLORS } from "../../game/sim/transportLayers";
import { isLoop, LINE_COLORS, lineDailyCost, nightVehicles, runsPerDay, serviceHours, type LinePlan } from "../../game/transport/lines";
import type { Game } from "../../game/game";
import { session } from "../../session/GameSession";
import { useUI } from "../../store/ui";
import { Icon } from "../common/icons";
import { formatKm, formatMinutes } from "../format";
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
  return b ? getBuildingDef(b.defId).name : "Durak";
}

export function LineDetails({ id }: { id: number }) {
  useUI((s) => s.sim?.version);
  useUI((s) => s.worldRevision);
  const [confirm, setConfirm] = useState(false);
  const game = session.game;
  const plan = game?.sim.transit.planOf(id);
  if (!game || !plan) return null;
  const transit = game.sim.transit;
  const line = plan.line;
  const mode = line.mode;
  const v = LINE_VEHICLES[mode];
  const day = transit.lastDay.get(id) ?? null;
  const crowd = transit.crowding.get(id) ?? 0;
  const fare = transit.fares[mode];
  const runs = runsPerDay(line);
  const hourly = (60 / line.headway) * v.capacity;
  const night = serviceHours(line).night > 0;
  const nightCount = nightVehicles(plan);
  const ferry = mode === "ferry";
  const loop = isLoop(line);
  const stopNo = new Map(line.stops.map((s, k) => [s, k + 1]));
  const forward = plan.legs.filter((_, k) => !plan.order.reversed[k]);
  const profit = day ? day.revenue - day.cost : 0;
  return (
    <>
      <header className="panel-head" data-testid="line-details">
        <div>
          <div className="eyebrow">
            <span className="type-swatch inline" style={{ background: lineColor(plan) }} aria-hidden="true" /> {ferry ? "Feribot hattı" : "Otobüs hattı"}
          </div>
          <h3 data-testid="details-title">{line.name}</h3>
          <span className="level">
            {line.stops.length} {ferry ? "terminal" : "durak"} · {loop ? "halka" : "gidiş-dönüş"}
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
      <ul className="facts" data-testid="line-facts">
        {ferry && <Fact label="Terminaller" value={line.stops.map((s) => stopName(game, s)).join(loop ? " → " : " ↔ ")} />}
        <Fact label="Hat uzunluğu (bir tur)" value={formatKm(plan.meters)} />
        <Fact label="Bir tur" value={formatMinutes(plan.cycle)} testId="line-cycle" />
        <Fact label="Araç" value={`${plan.vehicles} ${v.name.toLocaleLowerCase("tr")}${night ? ` · gece ${nightCount}` : ""}`} testId="line-vehicles" />
        <Fact label="Günlük sefer" value={formatNumber(runs, 1)} testId="line-runs" />
        <Fact label="Kapasite" value={`${v.capacity} yolcu/araç · saatte ${formatNumber(hourly)} yolcu`} />
        {night && <Fact label="Gece kapasitesi" value={`saatte ${formatNumber((60 / line.nightHeadway) * v.capacity)} yolcu`} testId="line-night-capacity" />}
        <Fact label={ferry ? "Ortalama bekleme" : "Durakta ortalama bekleme"} value={formatMinutes(line.headway / 2)} />
        {crowd > 0 && <Fact label="Kalabalık" value={`+${formatNumber(crowd, 1)} dk algılanan süre (araçlar dolu)`} tone="warn" />}
        <Fact label="Bilet" value={formatMoney(fare)} />
      </ul>
      <h4>Sefer aralığı</h4>
      <div className="chips choose" role="group" aria-label="Sefer aralığı">
        {TRANSIT.headways.map((h) => (
          <button key={h} type="button" className={`chip${line.headway === h ? " on" : ""}`} aria-pressed={line.headway === h} onClick={() => session.setLineHeadway(id, h)} data-testid={`line-headway-${h}`}>
            {h} dk
          </button>
        ))}
      </div>
      <ScheduleFields value={line} onChange={(patch) => session.setLineSchedule(id, patch)} testPrefix="line" />
      {plan.ok && forward.length > 0 && (
        <details className="fold">
          <summary>
            <span className="muted small">{ferry ? "Yolculuk süreleri" : "Duraklar arası"}</span>
            <strong>{forward.length} bacak</strong>
          </summary>
          <ul className="facts legs fold-body" data-testid="line-legs">
            {forward.map((leg, k) => (
              <Fact
                key={k}
                label={`${stopNo.get(leg.from) ?? "?"} → ${stopNo.get(leg.to) ?? "?"}${ferry ? ` · ${stopName(game, leg.from)} → ${stopName(game, leg.to)}` : ""}`}
                value={`${formatMinutes(leg.minutes)} · ${formatKm(leg.meters)}`}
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
              <Icon name="trash" /> Evet, sil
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
      <span className="kv-label">{mode === "bus" ? "Otobüs bileti" : "Feribot bileti"}</span>
      <span className="stepper">
        <button type="button" className="icon-btn small" aria-label="Bileti düşür" disabled={fare <= 0} onClick={() => set(fare - TRANSIT.fareStep)} data-testid={`fare-${mode}-down`}>
          −
        </button>
        <strong data-testid={`fare-${mode}`}>{formatMoney(fare)}</strong>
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
      <section>
        <h4>Hatlar</h4>
        {plans.length === 0 ? (
          <p className="muted small">Henüz hat yok. Otobüs durakları ya da feribot terminalleri kur, sonra Hat aracıyla sırayla seç.</p>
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
                    <Icon name={p.line.mode === "bus" ? "bus" : "ferry"} size={16} />
                    <span className="grow">{p.line.name}</span>
                    <span className={p.ok ? "muted small" : "minus small"}>{p.ok ? (day ? `${formatNumber(Math.round(day.carried))} yolcu/gün` : "ilk gün bekleniyor") : "çalışmıyor"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
      <section>
        <h4>Bilet ücretleri</h4>
        <FareControl mode="bus" />
        <FareControl mode="ferry" />
        <small className="muted">Bilet geliri taşınan yolcudan gün sonunda kasaya girer. Pahalı bilet bazı yolcuları otomobile ya da yürümeye yöneltir.</small>
      </section>
      <div className="pp-actions">
        <button type="button" className="btn" onClick={() => session.startLine("bus")} data-testid="new-bus-line">
          <Icon name="bus" size={18} /> Otobüs hattı
        </button>
        <button type="button" className="btn" onClick={() => session.startLine("ferry")} data-testid="new-ferry-line">
          <Icon name="ferry" size={18} /> Feribot hattı
        </button>
        <button type="button" className="btn" onClick={() => session.openStats("transport")}>
          <Icon name="chart" size={18} /> Ayrıntılar
        </button>
      </div>
    </div>
  );
}
